const express = require('express');
const router = express.Router();
const { getDb, saveDb } = require('../db/schema');
const { authMiddleware, requirePermission, PERMISSIONS } = require('../middleware/auth');

// POST /api/media — MEDIA posts a 'Key Moment'
router.post('/', authMiddleware, requirePermission(PERMISSIONS.MEDIA_POST), async (req, res) => {
    try {
        const { title, content, link, media_type } = req.body;
        if (!title) {
            return res.status(400).json({ error: 'Title required' });
        }

        const db = await getDb();
        db.run(
            "INSERT INTO media_feed (author_id, title, content, link, media_type) VALUES (?, ?, ?, ?, ?)",
            [req.user.id, title, content || '', link || '', media_type || 'moment']
        );
        saveDb();

        const id = db.exec("SELECT last_insert_rowid()")[0].values[0][0];
        res.json({ id, message: 'Key moment published' });
    } catch (err) {
        console.error('Media error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/media — public gallery (all users)
router.get('/', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const result = db.exec(`
            SELECT m.*, c.name as author_name, c.flag_emoji
            FROM media_feed m
            JOIN countries c ON m.author_id = c.id
            ORDER BY m.created_at DESC
            LIMIT 50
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

// DELETE /api/media/:id — remove post
router.delete('/:id', authMiddleware, requirePermission(PERMISSIONS.MEDIA_POST), async (req, res) => {
    try {
        const db = await getDb();
        db.run("DELETE FROM media_feed WHERE id = ?", [req.params.id]);
        saveDb();
        res.json({ message: 'Post deleted' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
