const express = require('express');
const router = express.Router();
const { getDb, saveDb } = require('../db/schema');
const { authMiddleware, requireCommittee, blocLeaderOnly } = require('../middleware/auth');

// GET /api/resolutions — committee-scoped
router.get('/', authMiddleware, requireCommittee(), async (req, res) => {
    try {
        const db = await getDb();
        let query, params;

        if (req.committeeScope) {
            query = `SELECT r.*, c.name as author_name, c.flag_emoji, c.bloc,
                     (SELECT COUNT(*) FROM sponsors WHERE resolution_id = r.id) as sponsor_count
                     FROM resolutions r JOIN countries c ON r.author_id = c.id
                     WHERE r.committee_id = ? ORDER BY r.updated_at DESC`;
            params = [req.committeeScope];
        } else {
            query = `SELECT r.*, c.name as author_name, c.flag_emoji, c.bloc,
                     (SELECT COUNT(*) FROM sponsors WHERE resolution_id = r.id) as sponsor_count
                     FROM resolutions r JOIN countries c ON r.author_id = c.id
                     ORDER BY r.updated_at DESC`;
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

// GET /api/resolutions/:id
router.get('/:id', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const result = db.exec(`
            SELECT r.*, c.name as author_name, c.flag_emoji, c.bloc
            FROM resolutions r JOIN countries c ON r.author_id = c.id
            WHERE r.id = ?
        `, [req.params.id]);

        if (result.length === 0 || result[0].values.length === 0) {
            return res.status(404).json({ error: 'Resolution not found' });
        }

        const cols = result[0].columns;
        const row = result[0].values[0];
        const resolution = {};
        cols.forEach((col, i) => resolution[col] = row[i]);

        // Get sponsors
        const sponsorsResult = db.exec(`
            SELECT s.*, c.name as country_name, c.flag_emoji
            FROM sponsors s JOIN countries c ON s.country_id = c.id
            WHERE s.resolution_id = ?
        `, [req.params.id]);

        resolution.sponsors = [];
        if (sponsorsResult.length > 0) {
            const sCols = sponsorsResult[0].columns;
            resolution.sponsors = sponsorsResult[0].values.map(row => {
                const obj = {}; sCols.forEach((col, i) => obj[col] = row[i]); return obj;
            });
        }

        res.json(resolution);
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/resolutions — create (bloc leaders, chairs, admin)
router.post('/', authMiddleware, blocLeaderOnly, async (req, res) => {
    try {
        const { title, content, tags, committee_id } = req.body;
        if (!title || !content) {
            return res.status(400).json({ error: 'Title and content required' });
        }

        const committee = committee_id || req.user.assigned_committee || req.user.committee;
        if (!committee) {
            return res.status(400).json({ error: 'Committee required' });
        }

        const db = await getDb();
        db.run(
            "INSERT INTO resolutions (title, content, author_id, committee_id, tags) VALUES (?, ?, ?, ?, ?)",
            [title, content, req.user.id, committee, tags || '']
        );
        saveDb();

        const id = db.exec("SELECT last_insert_rowid()")[0].values[0][0];
        res.json({ id, message: 'Resolution created' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// PUT /api/resolutions/:id — edit
router.put('/:id', authMiddleware, blocLeaderOnly, async (req, res) => {
    try {
        const { title, content, status } = req.body;
        const db = await getDb();

        const check = db.exec("SELECT author_id FROM resolutions WHERE id = ?", [req.params.id]);
        if (check.length === 0 || check[0].values.length === 0) {
            return res.status(404).json({ error: 'Resolution not found' });
        }

        const authorId = check[0].values[0][0];
        const role = req.user.system_role || req.user.role;
        if (authorId !== req.user.id && role !== 'MAIN_ADMIN' && role !== 'secretariat' && role !== 'CHAIR') {
            return res.status(403).json({ error: 'Only the author, chair, or admin can edit' });
        }

        if (title) db.run("UPDATE resolutions SET title = ?, updated_at = datetime('now') WHERE id = ?", [title, req.params.id]);
        if (content) db.run("UPDATE resolutions SET content = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?", [content, req.params.id]);
        if (status) db.run("UPDATE resolutions SET status = ?, updated_at = datetime('now') WHERE id = ?", [status, req.params.id]);
        saveDb();

        res.json({ message: 'Resolution updated' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/resolutions/:id/sponsor
router.post('/:id/sponsor', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const existing = db.exec(
            "SELECT id FROM sponsors WHERE resolution_id = ? AND country_id = ?",
            [req.params.id, req.user.id]
        );
        if (existing.length > 0 && existing[0].values.length > 0) {
            return res.status(400).json({ error: 'Already sponsoring this resolution' });
        }

        db.run("INSERT INTO sponsors (resolution_id, country_id) VALUES (?, ?)", [req.params.id, req.user.id]);
        saveDb();
        res.json({ message: 'Resolution sponsored' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
