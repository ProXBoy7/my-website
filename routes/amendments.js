const express = require('express');
const router = express.Router();
const { getDb, saveDb } = require('../db/schema');
const { authMiddleware, requirePermission, requireCommittee, PERMISSIONS } = require('../middleware/auth');

// POST /api/amendments/:resolutionId — submit amendment
router.post('/:resolutionId', authMiddleware, async (req, res) => {
    try {
        const { type, line_number, proposed_text, original_text } = req.body;
        if (!type || !line_number) {
            return res.status(400).json({ error: 'Type and line_number required' });
        }

        const validTypes = ['addition', 'deletion', 'replacement'];
        if (!validTypes.includes(type)) {
            return res.status(400).json({ error: 'Invalid type' });
        }

        const db = await getDb();
        db.run(
            "INSERT INTO amendments (resolution_id, country_id, type, line_number, original_text, proposed_text) VALUES (?, ?, ?, ?, ?, ?)",
            [req.params.resolutionId, req.user.id, type, line_number, original_text || '', proposed_text || '']
        );
        saveDb();

        // Update attendance
        db.run("INSERT OR IGNORE INTO attendance_log (country_id) VALUES (?)", [req.user.id]);
        db.run("UPDATE attendance_log SET total_amendments = total_amendments + 1 WHERE country_id = ?", [req.user.id]);
        saveDb();

        const id = db.exec("SELECT last_insert_rowid()")[0].values[0][0];
        res.json({ id, message: 'Amendment submitted for review' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/amendments/:resolutionId — list amendments for a resolution
router.get('/:resolutionId', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const result = db.exec(`
            SELECT a.*, c.name as country_name, c.flag_emoji
            FROM amendments a JOIN countries c ON a.country_id = c.id
            WHERE a.resolution_id = ?
            ORDER BY a.created_at DESC
        `, [req.params.resolutionId]);

        if (result.length === 0) return res.json([]);
        const cols = result[0].columns;
        res.json(result[0].values.map(row => {
            const obj = {}; cols.forEach((col, i) => obj[col] = row[i]); return obj;
        }));
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/amendments/queue/pending — pending amendments (committee-scoped for Chair)
router.get('/queue/pending', authMiddleware, requirePermission(PERMISSIONS.AMENDMENTS_REVIEW), requireCommittee(), async (req, res) => {
    try {
        const db = await getDb();
        let query, params;

        if (req.committeeScope) {
            query = `SELECT a.*, c.name as country_name, c.flag_emoji, r.title as resolution_title
                     FROM amendments a
                     JOIN countries c ON a.country_id = c.id
                     JOIN resolutions r ON a.resolution_id = r.id
                     WHERE a.status = 'pending' AND r.committee_id = ?
                     ORDER BY a.created_at ASC`;
            params = [req.committeeScope];
        } else {
            query = `SELECT a.*, c.name as country_name, c.flag_emoji, r.title as resolution_title
                     FROM amendments a
                     JOIN countries c ON a.country_id = c.id
                     JOIN resolutions r ON a.resolution_id = r.id
                     WHERE a.status = 'pending'
                     ORDER BY a.created_at ASC`;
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

// PATCH /api/amendments/:id/review — approve/reject (Chair/Admin)
router.patch('/:id/review', authMiddleware, requirePermission(PERMISSIONS.AMENDMENTS_REVIEW), async (req, res) => {
    try {
        const { status } = req.body;
        if (!['approved', 'rejected'].includes(status)) {
            return res.status(400).json({ error: 'Status must be approved or rejected' });
        }

        const db = await getDb();
        db.run("UPDATE amendments SET status = ?, reviewed_by = ? WHERE id = ?",
            [status, req.user.id, req.params.id]);

        if (status === 'approved') {
            // Auto-merge: get amendment details
            const aResult = db.exec("SELECT * FROM amendments WHERE id = ?", [req.params.id]);
            if (aResult.length > 0 && aResult[0].values.length > 0) {
                const aCols = aResult[0].columns;
                const amendment = {};
                aCols.forEach((col, i) => amendment[col] = aResult[0].values[0][i]);

                const rResult = db.exec("SELECT content FROM resolutions WHERE id = ?", [amendment.resolution_id]);
                if (rResult.length > 0 && rResult[0].values.length > 0) {
                    let content = rResult[0].values[0][0];
                    const lines = content.split('\n');
                    const lineIdx = amendment.line_number - 1;

                    if (amendment.type === 'addition' && lineIdx >= 0) {
                        lines.splice(lineIdx, 0, amendment.proposed_text);
                    } else if (amendment.type === 'deletion' && lineIdx >= 0 && lineIdx < lines.length) {
                        lines.splice(lineIdx, 1);
                    } else if (amendment.type === 'replacement' && lineIdx >= 0 && lineIdx < lines.length) {
                        lines[lineIdx] = amendment.proposed_text;
                    }

                    db.run("UPDATE resolutions SET content = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?",
                        [lines.join('\n'), amendment.resolution_id]);
                }
            }
        }

        saveDb();
        res.json({ message: `Amendment ${status}` });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
