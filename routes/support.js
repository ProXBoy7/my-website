const express = require('express');
const router = express.Router();
const { getDb, saveDb } = require('../db/schema');
const { authMiddleware, secretariatOnly } = require('../middleware/auth');

// POST /api/support — Create a ticket
router.post('/', authMiddleware, async (req, res) => {
    try {
        const { category, description, table_number } = req.body;
        const delegateId = req.user.id;
        const db = await getDb();

        db.run(
            "INSERT INTO support_tickets (delegate_id, table_number, category, description, status) VALUES (?, ?, ?, ?, 'open')",
            [delegateId, table_number || null, category, description]
        );
        saveDb();
        res.json({ success: true, message: 'Support request sent!' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /api/support — List tickets (Secretariat/Chair)
router.get('/', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const committee = req.user.assigned_committee || req.user.committee;

        const stmt = db.prepare(`
            SELECT t.*, c.name as country_name, c.flag_emoji, c.bloc as room_number, c.full_name
            FROM support_tickets t
            JOIN countries c ON t.delegate_id = c.id
            WHERE (c.assigned_committee = ? OR c.committee = ? OR ? IS NULL)
            ORDER BY t.created_at DESC
        `);
        stmt.bind([committee, committee, req.user.role === 'admin' || req.user.system_role === 'MAIN_ADMIN' ? null : committee]);

        const result = [];
        while (stmt.step()) {
            result.push(stmt.getAsObject());
        }
        stmt.free();
        res.json(result);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// PATCH /api/support/:id — Update status
router.patch('/:id', authMiddleware, async (req, res) => {
    try {
        const { status } = req.body;
        const db = await getDb();
        db.run("UPDATE support_tickets SET status = ? WHERE id = ?", [status, req.params.id]);
        saveDb();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
