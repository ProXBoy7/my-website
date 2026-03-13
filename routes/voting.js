const express = require('express');
const router = express.Router();
const { getDb, saveDb } = require('../db/schema');
const { authMiddleware, requirePermission, PERMISSIONS } = require('../middleware/auth');

// POST /api/voting/:resolutionId — cast vote
router.post('/:resolutionId', authMiddleware, async (req, res) => {
    try {
        const { vote, objection_reason, objection_category } = req.body;
        if (!vote || !['consensus', 'objection'].includes(vote)) {
            return res.status(400).json({ error: 'Vote must be "consensus" or "objection"' });
        }
        if (vote === 'objection' && !objection_category) {
            return res.status(400).json({ error: 'Objection category required (Technical, Financial, or Political)' });
        }

        const db = await getDb();
        const resCheck = db.exec("SELECT voting_open FROM resolutions WHERE id = ?", [req.params.resolutionId]);
        if (resCheck.length === 0 || resCheck[0].values.length === 0) {
            return res.status(404).json({ error: 'Resolution not found' });
        }
        if (!resCheck[0].values[0][0]) {
            return res.status(400).json({ error: 'Voting is not currently open for this resolution' });
        }

        const existing = db.exec(
            "SELECT id FROM votes WHERE resolution_id = ? AND country_id = ?",
            [req.params.resolutionId, req.user.id]
        );

        if (existing.length > 0 && existing[0].values.length > 0) {
            db.run(
                "UPDATE votes SET vote = ?, objection_reason = ?, objection_category = ? WHERE resolution_id = ? AND country_id = ?",
                [vote, objection_reason || null, objection_category || null, req.params.resolutionId, req.user.id]
            );
        } else {
            db.run(
                "INSERT INTO votes (resolution_id, country_id, vote, objection_reason, objection_category) VALUES (?, ?, ?, ?, ?)",
                [req.params.resolutionId, req.user.id, vote, objection_reason || null, objection_category || null]
            );
        }
        saveDb();
        res.json({ message: 'Vote recorded' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// PATCH /api/voting/:resolutionId/toggle
router.patch('/:resolutionId/toggle', authMiddleware, requirePermission(PERMISSIONS.VOTING_TOGGLE), async (req, res) => {
    try {
        const db = await getDb();
        const current = db.exec("SELECT voting_open FROM resolutions WHERE id = ?", [req.params.resolutionId]);
        if (current.length === 0 || current[0].values.length === 0) {
            return res.status(404).json({ error: 'Resolution not found' });
        }

        const newState = current[0].values[0][0] ? 0 : 1;
        db.run("UPDATE resolutions SET voting_open = ? WHERE id = ?", [newState, req.params.resolutionId]);

        if (newState === 0) {
            const votes = db.exec(
                "SELECT vote, COUNT(*) as cnt FROM votes WHERE resolution_id = ? GROUP BY vote",
                [req.params.resolutionId]
            );
            let objections = 0;
            if (votes.length > 0) {
                votes[0].values.forEach(row => {
                    if (row[0] === 'objection') objections = row[1];
                });
            }
            if (objections === 0) {
                db.run("UPDATE resolutions SET status = 'adopted' WHERE id = ?", [req.params.resolutionId]);
            }
        }

        saveDb();
        res.json({ message: newState ? 'Voting opened' : 'Voting closed', voting_open: newState });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/voting/:resolutionId/results
router.get('/:resolutionId/results', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const votesResult = db.exec(`
      SELECT v.*, c.name as country_name, c.flag_emoji
      FROM votes v
      JOIN countries c ON v.country_id = c.id
      WHERE v.resolution_id = ?
      ORDER BY v.created_at ASC
    `, [req.params.resolutionId]);

        let votes = [];
        if (votesResult.length > 0) {
            const cols = votesResult[0].columns;
            votes = votesResult[0].values.map(row => {
                const obj = {};
                cols.forEach((col, i) => obj[col] = row[i]);
                return obj;
            });
        }

        const consensus = votes.filter(v => v.vote === 'consensus').length;
        const objections = votes.filter(v => v.vote === 'objection').length;
        res.json({ votes, summary: { consensus, objections, total: votes.length } });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/voting/:resolutionId/objections
router.get('/:resolutionId/objections', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const result = db.exec(`
      SELECT v.objection_reason, v.objection_category, c.name as country_name, c.flag_emoji, c.bloc, v.created_at
      FROM votes v
      JOIN countries c ON v.country_id = c.id
      WHERE v.resolution_id = ? AND v.vote = 'objection'
      ORDER BY v.created_at ASC
    `, [req.params.resolutionId]);

        let objections = [];
        if (result.length > 0) {
            const cols = result[0].columns;
            objections = result[0].values.map(row => {
                const obj = {};
                cols.forEach((col, i) => obj[col] = row[i]);
                return obj;
            });
        }

        const resResult = db.exec("SELECT title FROM resolutions WHERE id = ?", [req.params.resolutionId]);
        const title = resResult.length > 0 ? resResult[0].values[0][0] : 'Unknown';

        res.json({ resolution_title: title, total_objections: objections.length, objections });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
