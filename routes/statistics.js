const express = require('express');
const router = express.Router();
const { getDb } = require('../db/schema');
const { authMiddleware, requirePermission, PERMISSIONS } = require('../middleware/auth');

// GET /api/statistics — delegate stats (HR_RESEARCHER, MAIN_ADMIN)
router.get('/', authMiddleware, requirePermission(PERMISSIONS.STATISTICS), async (req, res) => {
    try {
        const db = await getDb();

        // Attendance + activity stats per delegate
        const result = db.exec(`
            SELECT
              c.id, c.name, c.flag_emoji, c.committee, c.bloc,
              a.first_login,
              COALESCE(a.total_sustains, 0) as total_sustains,
              COALESCE(a.total_speeches, 0) as total_speeches,
              COALESCE(a.total_amendments, 0) as total_amendments,
              (SELECT COUNT(*) FROM messages WHERE sender_id = c.id) as chat_messages,
              (SELECT COUNT(*) FROM resolutions WHERE author_id = c.id) as resolutions_authored,
              (SELECT COUNT(*) FROM sponsors WHERE country_id = c.id) as resolutions_sponsored,
              (SELECT COUNT(*) FROM votes WHERE country_id = c.id) as votes_cast
            FROM countries c
            LEFT JOIN attendance_log a ON c.id = a.country_id
            WHERE c.role = 'delegate'
            ORDER BY c.committee, c.name
        `);

        if (result.length === 0) return res.json([]);
        const cols = result[0].columns;
        const delegates = result[0].values.map(row => {
            const obj = {}; cols.forEach((col, i) => obj[col] = row[i]); return obj;
        });

        res.json(delegates);
    } catch (err) {
        console.error('Statistics error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/statistics/overview — bird's-eye view for manager dashboard
router.get('/overview', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const committees = ['Global Warming', 'Water Issues', 'Deforestation', 'Air Pollution', 'Soil Pollution'];
        const overview = {};

        for (const c of committees) {
            const delegateCount = db.exec("SELECT COUNT(*) FROM countries WHERE (committee = ? OR assigned_committee = ?) AND role = 'delegate'", [c, c]);
            const resCount = db.exec("SELECT COUNT(*) FROM resolutions WHERE committee_id = ?", [c]);
            const waitingCount = db.exec("SELECT COUNT(*) FROM speakers_list WHERE committee_id = ? AND status = 'waiting'", [c]);
            const activeSpeaker = db.exec(
                `SELECT cn.name as country_name, cn.flag_emoji
                 FROM speakers_list s JOIN countries cn ON s.country_id = cn.id
                 WHERE s.committee_id = ? AND s.status = 'speaking' LIMIT 1`, [c]
            );

            let current_speaker = null;
            if (activeSpeaker.length > 0 && activeSpeaker[0].values.length > 0) {
                const cols = activeSpeaker[0].columns;
                const row = activeSpeaker[0].values[0];
                current_speaker = `${row[1]} ${row[0]}`;
            }

            overview[c] = {
                delegates: delegateCount[0].values[0][0],
                resolutions: resCount[0].values[0][0],
                speakers: waitingCount[0].values[0][0],
                current_speaker,
            };
        }

        res.json(overview);
    } catch (err) {
        console.error('Overview error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/statistics/committees — detailed committee status
router.get('/committees', authMiddleware, requirePermission(PERMISSIONS.STATISTICS), async (req, res) => {
    try {
        const db = await getDb();
        const committees = ['Global Warming', 'Water Issues', 'Deforestation', 'Air Pollution', 'Soil Pollution'];
        const result = [];

        for (const c of committees) {
            const delegateCount = db.exec("SELECT COUNT(*) FROM countries WHERE (committee = ? OR assigned_committee = ?) AND role = 'delegate'", [c, c]);
            const resCount = db.exec("SELECT COUNT(*) FROM resolutions WHERE committee_id = ?", [c]);
            const adoptedCount = db.exec("SELECT COUNT(*) FROM resolutions WHERE committee_id = ? AND status = 'adopted'", [c]);
            const activeSpeaker = db.exec(
                `SELECT s.*, cn.name as country_name, cn.flag_emoji
                 FROM speakers_list s JOIN countries cn ON s.country_id = cn.id
                 WHERE s.committee_id = ? AND s.status = 'speaking' LIMIT 1`, [c]
            );
            const waitingCount = db.exec("SELECT COUNT(*) FROM speakers_list WHERE committee_id = ? AND status = 'waiting'", [c]);
            const pendingAmendments = db.exec(
                `SELECT COUNT(*) FROM amendments a
                 JOIN resolutions r ON a.resolution_id = r.id
                 WHERE r.committee_id = ? AND a.status = 'pending'`, [c]
            );

            let speaker = null;
            if (activeSpeaker.length > 0 && activeSpeaker[0].values.length > 0) {
                const sCols = activeSpeaker[0].columns;
                const sRow = activeSpeaker[0].values[0];
                speaker = {}; sCols.forEach((col, i) => speaker[col] = sRow[i]);
            }

            result.push({
                committee: c,
                delegates: delegateCount[0].values[0][0],
                resolutions: resCount[0].values[0][0],
                adopted: adoptedCount[0].values[0][0],
                speakers_waiting: waitingCount[0].values[0][0],
                current_speaker: speaker,
                pending_amendments: pendingAmendments[0].values[0][0],
            });
        }

        res.json(result);
    } catch (err) {
        console.error('Committee overview error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/statistics/top — top resolutions for media feed
router.get('/top', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const result = db.exec(`
            SELECT r.*, c.name as author_name, c.flag_emoji,
                   (SELECT COUNT(*) FROM sponsors WHERE resolution_id = r.id) as sponsor_count,
                   (SELECT COUNT(*) FROM paragraph_feedback WHERE resolution_id = r.id AND feedback = 'sustain') as sustain_count
            FROM resolutions r
            JOIN countries c ON r.author_id = c.id
            ORDER BY sponsor_count DESC, sustain_count DESC
            LIMIT 10
        `);

        if (result.length === 0) return res.json([]);
        const cols = result[0].columns;
        res.json(result[0].values.map(row => {
            const obj = {}; cols.forEach((col, i) => obj[col] = row[i]); return obj;
        }));
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
