const express = require('express');
const router = express.Router();
const { getDb, saveDb } = require('../db/schema');
const { authMiddleware, secretariatOnly } = require('../middleware/auth');

// GET /api/roadmap
router.get('/', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const isSecretariat = req.user.role === 'secretariat';

        const query = isSecretariat
            ? `SELECT ri.*, r.title as resolution_title 
         FROM roadmap_items ri 
         LEFT JOIN resolutions r ON ri.resolution_id = r.id 
         ORDER BY ri.created_at DESC`
            : `SELECT ri.*, r.title as resolution_title 
         FROM roadmap_items ri 
         LEFT JOIN resolutions r ON ri.resolution_id = r.id 
         WHERE ri.published = 1 
         ORDER BY ri.created_at DESC`;

        const result = db.exec(query);
        if (result.length === 0) return res.json([]);

        const cols = result[0].columns;
        const items = result[0].values.map(row => {
            const obj = {};
            cols.forEach((col, i) => obj[col] = row[i]);
            return obj;
        });
        res.json(items);
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/roadmap
router.post('/', authMiddleware, secretariatOnly, async (req, res) => {
    try {
        const { title, description, category, resolution_id } = req.body;
        if (!title) {
            return res.status(400).json({ error: 'Title required' });
        }

        const db = await getDb();
        db.run(
            "INSERT INTO roadmap_items (title, description, category, resolution_id) VALUES (?, ?, ?, ?)",
            [title, description || null, category || 'action', resolution_id || null]
        );
        saveDb();

        const id = db.exec("SELECT last_insert_rowid()")[0].values[0][0];
        res.json({ id, message: 'Roadmap item created' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// PATCH /api/roadmap/:id/publish
router.patch('/:id/publish', authMiddleware, secretariatOnly, async (req, res) => {
    try {
        const db = await getDb();
        db.run("UPDATE roadmap_items SET published = 1 WHERE id = ?", [req.params.id]);
        saveDb();
        res.json({ message: 'Roadmap item published' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// DELETE /api/roadmap/:id
router.delete('/:id', authMiddleware, secretariatOnly, async (req, res) => {
    try {
        const db = await getDb();
        db.run("DELETE FROM roadmap_items WHERE id = ?", [req.params.id]);
        saveDb();
        res.json({ message: 'Roadmap item deleted' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
