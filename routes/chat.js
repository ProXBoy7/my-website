const express = require('express');
const router = express.Router();
const { getDb, saveDb } = require('../db/schema');
const { authMiddleware } = require('../middleware/auth');

// SSE clients per committee
const sseClients = new Map();

function broadcastToCommittee(committee, data) {
    const clients = sseClients.get(committee) || new Set();
    clients.forEach(client => {
        client.write(`data: ${JSON.stringify(data)}\n\n`);
    });
}

// GET /api/chat/:committee/stream — SSE
router.get('/:committee/stream', authMiddleware, (req, res) => {
    const committee = req.params.committee;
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

// GET /api/chat/committees — list available committees
router.get('/committees/list', authMiddleware, async (req, res) => {
    try {
        const committees = ['General', 'Global Warming', 'Water Issues', 'Deforestation', 'Air Pollution', 'Soil Pollution', 'Chairs'];
        res.json(committees);
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/chat/:committee — get messages
router.get('/:committee', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const result = db.exec(`
      SELECT m.*, c.name as sender_name, c.flag_emoji, c.bloc
      FROM messages m
      JOIN countries c ON m.sender_id = c.id
      WHERE m.committee = ? AND m.is_private = 0
      ORDER BY m.created_at ASC
      LIMIT 200
    `, [req.params.committee]);

        if (result.length === 0) return res.json([]);
        const cols = result[0].columns;
        const messages = result[0].values.map(row => {
            const obj = {};
            cols.forEach((col, i) => obj[col] = row[i]);
            return obj;
        });
        res.json(messages);
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/chat/:committee — send message
router.post('/:committee', authMiddleware, async (req, res) => {
    try {
        const { content } = req.body;
        if (!content || !content.trim()) {
            return res.status(400).json({ error: 'Message content required' });
        }

        const db = await getDb();
        db.run(
            "INSERT INTO messages (sender_id, committee, content) VALUES (?, ?, ?)",
            [req.user.id, req.params.committee, content.trim()]
        );
        saveDb();

        const message = {
            id: db.exec("SELECT last_insert_rowid()")[0].values[0][0],
            sender_id: req.user.id,
            sender_name: req.user.name,
            flag_emoji: req.user.flag_emoji,
            bloc: req.user.bloc,
            committee: req.params.committee,
            content: content.trim(),
            created_at: new Date().toISOString()
        };

        broadcastToCommittee(req.params.committee, { type: 'message', message });

        res.json(message);
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
