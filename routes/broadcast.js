const express = require('express');
const router = express.Router();
const { getDb, saveDb } = require('../db/schema');
const { authMiddleware, requirePermission, PERMISSIONS } = require('../middleware/auth');

// POST /api/broadcast — push a banner message (PM, EM, ADMIN)
router.post('/', authMiddleware, requirePermission(PERMISSIONS.BROADCAST), async (req, res) => {
    try {
        const { message, priority } = req.body;
        if (!message || !message.trim()) {
            return res.status(400).json({ error: 'Message content required' });
        }

        const db = await getDb();
        db.run(
            "INSERT INTO broadcasts (sender_id, message, priority) VALUES (?, ?, ?)",
            [req.user.id, message.trim(), priority || 'normal']
        );
        saveDb();

        const id = db.exec("SELECT last_insert_rowid()")[0].values[0][0];
        res.json({ id, message: 'Broadcast sent to all screens' });
    } catch (err) {
        console.error('Broadcast error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/broadcast — fetch active broadcasts (all users)
router.get('/', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const result = db.exec(`
            SELECT b.*, c.name as sender_name, c.flag_emoji, c.system_role
            FROM broadcasts b
            JOIN countries c ON b.sender_id = c.id
            WHERE b.active = 1
            ORDER BY b.created_at DESC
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

// PATCH /api/broadcast/:id — deactivate a broadcast
router.patch('/:id', authMiddleware, requirePermission(PERMISSIONS.BROADCAST), async (req, res) => {
    try {
        const db = await getDb();
        db.run("UPDATE broadcasts SET active = 0 WHERE id = ?", [req.params.id]);
        saveDb();
        res.json({ message: 'Broadcast deactivated' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
