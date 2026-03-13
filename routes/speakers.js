const express = require('express');
const router = express.Router();
const { getDb, saveDb } = require('../db/schema');
const { authMiddleware, requirePermission, requireCommittee, PERMISSIONS } = require('../middleware/auth');

// SSE clients (keyed by committee)
const sseClients = new Map();

function broadcastSpeakers(committee, data) {
    const clients = sseClients.get(committee) || new Set();
    clients.forEach(client => {
        client.write(`data: ${JSON.stringify(data)}\n\n`);
    });
}

// GET /api/speakers/stream — SSE
router.get('/stream', authMiddleware, (req, res) => {
    const committee = req.user.assigned_committee || req.user.committee || 'General';
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    if (!sseClients.has(committee)) sseClients.set(committee, new Set());
    sseClients.get(committee).add(res);
    req.on('close', () => {
        const clients = sseClients.get(committee);
        if (clients) clients.delete(res);
    });
});

// GET /api/speakers — list speakers (committee-scoped)
router.get('/', authMiddleware, requireCommittee(), async (req, res) => {
    try {
        const db = await getDb();
        let query, params;

        if (req.committeeScope) {
            query = `SELECT s.*, c.name as country_name, c.flag_emoji, c.bloc
                     FROM speakers_list s JOIN countries c ON s.country_id = c.id
                     WHERE s.committee_id = ? ORDER BY s.position ASC`;
            params = [req.committeeScope];
        } else {
            query = `SELECT s.*, c.name as country_name, c.flag_emoji, c.bloc
                     FROM speakers_list s JOIN countries c ON s.country_id = c.id
                     ORDER BY s.committee_id, s.position ASC`;
            params = [];
        }

        const result = db.exec(query, params);
        if (result.length === 0) return res.json([]);
        const cols = result[0].columns;
        res.json(result[0].values.map(row => {
            const obj = {}; cols.forEach((col, i) => obj[col] = row[i]); return obj;
        }));
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/speakers — add to list (Chair/Admin)
router.post('/', authMiddleware, requirePermission(PERMISSIONS.SPEAKERS_MANAGE), async (req, res) => {
    try {
        const { country_id, topic, committee_id } = req.body;
        const committee = committee_id || req.user.assigned_committee || req.user.committee;
        if (!committee) return res.status(400).json({ error: 'Committee required' });

        const db = await getDb();
        const posResult = db.exec(
            "SELECT COALESCE(MAX(position), 0) + 1 as next_pos FROM speakers_list WHERE committee_id = ? AND status != 'done'",
            [committee]
        );
        const nextPos = posResult[0].values[0][0];

        db.run(
            "INSERT INTO speakers_list (country_id, committee_id, topic, position, added_by) VALUES (?, ?, ?, ?, ?)",
            [country_id, committee, topic || 'General Debate', nextPos, req.user.id]
        );
        saveDb();

        // Update attendance speech count
        db.run("INSERT OR IGNORE INTO attendance_log (country_id) VALUES (?)", [country_id]);
        db.run("UPDATE attendance_log SET total_speeches = total_speeches + 1 WHERE country_id = ?", [country_id]);
        saveDb();

        broadcastSpeakers(committee, { type: 'update' });
        res.json({ message: 'Speaker added', position: nextPos });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// PATCH /api/speakers/:id/status
router.patch('/:id/status', authMiddleware, requirePermission(PERMISSIONS.SPEAKERS_MANAGE), async (req, res) => {
    try {
        const { status } = req.body;
        const db = await getDb();
        db.run("UPDATE speakers_list SET status = ? WHERE id = ?", [status, req.params.id]);
        saveDb();

        // Get committee for broadcast
        const info = db.exec("SELECT committee_id FROM speakers_list WHERE id = ?", [req.params.id]);
        const committee = info.length > 0 ? info[0].values[0][0] : 'General';
        broadcastSpeakers(committee, { type: 'update' });

        res.json({ message: 'Status updated' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// DELETE /api/speakers/:id
router.delete('/:id', authMiddleware, requirePermission(PERMISSIONS.SPEAKERS_MANAGE), async (req, res) => {
    try {
        const db = await getDb();
        const info = db.exec("SELECT committee_id FROM speakers_list WHERE id = ?", [req.params.id]);
        db.run("DELETE FROM speakers_list WHERE id = ?", [req.params.id]);
        saveDb();
        const committee = info.length > 0 ? info[0].values[0][0] : 'General';
        broadcastSpeakers(committee, { type: 'update' });
        res.json({ message: 'Speaker removed' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// ═══ SPEAKER TIMER ═══

// GET /api/speakers/timer/:committee — poll timer state
router.get('/timer/:committee', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const result = db.exec("SELECT * FROM speaker_timer WHERE committee_id = ?", [req.params.committee]);
        if (result.length === 0 || result[0].values.length === 0) {
            return res.json({ seconds_remaining: 90, is_running: 0, auto_next: 1 });
        }
        const cols = result[0].columns;
        const timer = {};
        cols.forEach((col, i) => timer[col] = result[0].values[0][i]);

        // Calculate remaining time if running
        if (timer.is_running && timer.started_at) {
            const elapsed = Math.floor((Date.now() - new Date(timer.started_at).getTime()) / 1000);
            timer.seconds_remaining = Math.max(0, timer.seconds_remaining - elapsed);

            // Auto-next if time expired
            if (timer.seconds_remaining <= 0 && timer.auto_next && timer.current_speaker_id) {
                db.run("UPDATE speakers_list SET status = 'done' WHERE country_id = ? AND committee_id = ? AND status = 'speaking'",
                    [timer.current_speaker_id, req.params.committee]);
                db.run("UPDATE speaker_timer SET is_running = 0, seconds_remaining = 90, current_speaker_id = NULL, started_at = NULL WHERE committee_id = ?",
                    [req.params.committee]);

                // Auto-start next speaker
                const next = db.exec(
                    "SELECT id, country_id FROM speakers_list WHERE committee_id = ? AND status = 'waiting' ORDER BY position ASC LIMIT 1",
                    [req.params.committee]
                );
                if (next.length > 0 && next[0].values.length > 0) {
                    const nextId = next[0].values[0][0];
                    const nextCountryId = next[0].values[0][1];
                    db.run("UPDATE speakers_list SET status = 'speaking' WHERE id = ?", [nextId]);
                    db.run("UPDATE speaker_timer SET current_speaker_id = ?, seconds_remaining = 90, is_running = 1, started_at = datetime('now') WHERE committee_id = ?",
                        [nextCountryId, req.params.committee]);
                }
                saveDb();
                timer.seconds_remaining = 0;
                timer.is_running = 0;
            }
        }

        res.json(timer);
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/speakers/timer/:committee — control timer (start/stop/reset)
router.post('/timer/:committee', authMiddleware, requirePermission(PERMISSIONS.SPEAKERS_TIMER), async (req, res) => {
    try {
        const { action, speaker_id, seconds } = req.body;
        const db = await getDb();
        const committee = req.params.committee;

        if (action === 'start') {
            db.run(
                "UPDATE speaker_timer SET is_running = 1, started_at = datetime('now'), current_speaker_id = ? WHERE committee_id = ?",
                [speaker_id || null, committee]
            );
        } else if (action === 'stop') {
            // Calculate remaining time and freeze it
            const timer = db.exec("SELECT * FROM speaker_timer WHERE committee_id = ?", [committee]);
            if (timer.length > 0 && timer[0].values.length > 0) {
                const cols = timer[0].columns;
                const t = {}; cols.forEach((col, i) => t[col] = timer[0].values[0][i]);
                if (t.is_running && t.started_at) {
                    const elapsed = Math.floor((Date.now() - new Date(t.started_at).getTime()) / 1000);
                    const remaining = Math.max(0, t.seconds_remaining - elapsed);
                    db.run("UPDATE speaker_timer SET is_running = 0, seconds_remaining = ?, started_at = NULL WHERE committee_id = ?",
                        [remaining, committee]);
                } else {
                    db.run("UPDATE speaker_timer SET is_running = 0, started_at = NULL WHERE committee_id = ?", [committee]);
                }
            }
        } else if (action === 'reset') {
            db.run("UPDATE speaker_timer SET seconds_remaining = ?, is_running = 0, started_at = NULL WHERE committee_id = ?",
                [seconds || 90, committee]);
        } else if (action === 'toggle_auto_next') {
            db.run("UPDATE speaker_timer SET auto_next = CASE WHEN auto_next = 1 THEN 0 ELSE 1 END WHERE committee_id = ?",
                [committee]);
        }

        saveDb();
        res.json({ message: `Timer ${action}` });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
