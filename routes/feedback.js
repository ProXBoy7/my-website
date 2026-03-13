const express = require('express');
const router = express.Router();
const { getDb, saveDb } = require('../db/schema');
const { authMiddleware } = require('../middleware/auth');

// POST /api/feedback/:resId — submit sustain/object on a paragraph
router.post('/:resId', authMiddleware, async (req, res) => {
    try {
        const { paragraph_index, feedback } = req.body;
        if (paragraph_index === undefined || !['sustain', 'object'].includes(feedback)) {
            return res.status(400).json({ error: 'paragraph_index and feedback (sustain/object) required' });
        }
        const db = await getDb();

        // Upsert
        const existing = db.exec(
            "SELECT id FROM paragraph_feedback WHERE resolution_id = ? AND paragraph_index = ? AND country_id = ?",
            [req.params.resId, paragraph_index, req.user.id]
        );
        if (existing.length > 0 && existing[0].values.length > 0) {
            db.run("UPDATE paragraph_feedback SET feedback = ? WHERE resolution_id = ? AND paragraph_index = ? AND country_id = ?",
                [feedback, req.params.resId, paragraph_index, req.user.id]);
        } else {
            db.run("INSERT INTO paragraph_feedback (resolution_id, paragraph_index, country_id, feedback) VALUES (?, ?, ?, ?)",
                [req.params.resId, paragraph_index, req.user.id, feedback]);
        }
        saveDb();
        res.json({ message: 'Feedback recorded' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/feedback/:resId — get heatmap data
router.get('/:resId', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();

        // Get total delegate count (exclude secretariat)
        const totalResult = db.exec("SELECT COUNT(*) FROM countries WHERE role = 'delegate'");
        const totalDelegates = totalResult[0].values[0][0];

        // Get feedback counts per paragraph
        const result = db.exec(`
      SELECT paragraph_index,
             SUM(CASE WHEN feedback = 'sustain' THEN 1 ELSE 0 END) as sustain_count,
             SUM(CASE WHEN feedback = 'object' THEN 1 ELSE 0 END) as object_count,
             COUNT(*) as total_responses
      FROM paragraph_feedback
      WHERE resolution_id = ?
      GROUP BY paragraph_index
      ORDER BY paragraph_index
    `, [req.params.resId]);

        let paragraphs = {};
        if (result.length > 0) {
            result[0].values.forEach(row => {
                const idx = row[0];
                const sustain = row[1];
                const object = row[2];
                const total = row[3];
                paragraphs[idx] = {
                    sustain_count: sustain,
                    object_count: object,
                    total_responses: total,
                    sustain_percent: totalDelegates > 0 ? Math.round((sustain / totalDelegates) * 100) : 0,
                    object_percent: totalDelegates > 0 ? Math.round((object / totalDelegates) * 100) : 0
                };
            });
        }

        // Get this user's own feedback
        const myFeedback = db.exec(
            "SELECT paragraph_index, feedback FROM paragraph_feedback WHERE resolution_id = ? AND country_id = ?",
            [req.params.resId, req.user.id]
        );
        let myVotes = {};
        if (myFeedback.length > 0) {
            myFeedback[0].values.forEach(row => {
                myVotes[row[0]] = row[1];
            });
        }

        res.json({ paragraphs, myVotes, totalDelegates });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
