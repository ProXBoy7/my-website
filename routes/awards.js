const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { getDb, saveDb } = require('../db/schema');
const { authMiddleware, secretariatOnly } = require('../middleware/auth');

// Setup multer for certificate uploads
const uploadDir = path.join(__dirname, '../public/uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, uploadDir);
    },
    filename: function (req, file, cb) {
        cb(null, 'cert-' + Date.now() + path.extname(file.originalname));
    }
});
const upload = multer({ storage: storage });

// GET /api/awards — list announced awards
router.get('/', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const isSecretariat = req.user.role === 'secretariat' || req.user.system_role === 'MAIN_ADMIN';
        const userCommittee = req.user.assigned_committee || req.user.committee;

        let result;
        if (isSecretariat) {
            query = "SELECT a.*, c.name as winner_country_name, c.flag_emoji FROM awards a LEFT JOIN countries c ON a.winner_country_id = c.id ORDER BY a.created_at DESC";
            result = db.exec(query);
        } else {
            query = "SELECT a.*, c.name as winner_country_name, c.flag_emoji FROM awards a LEFT JOIN countries c ON a.winner_country_id = c.id WHERE a.announced = 1 AND (a.committee = ? OR a.committee IS NULL) ORDER BY a.created_at DESC";
            // db.exec in sql.js doesn't take params well; use prepare
            const stmt = db.prepare(query);
            stmt.bind([userCommittee]);
            result = [];
            while (stmt.step()) {
                result.push(stmt.getAsObject());
            }
            stmt.free();
            return res.json(result);
        }

        if (result.length === 0) return res.json([]);

        const cols = result[0].columns;
        const awards = result[0].values.map(row => {
            const obj = {};
            cols.forEach((col, i) => obj[col] = row[i]);
            return obj;
        });
        res.json(awards);
    } catch (err) {
        console.error('Awards GET Error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/awards — create award (secretariat or chair)
router.post('/', authMiddleware, upload.single('certificate'), async (req, res) => {
    try {
        // Allow secretariat, main admin, chairs, and co-chairs
        const role = req.user.system_role || req.user.role;
        const allowed = ['MAIN_ADMIN', 'secretariat', 'CHAIR', 'CO_CHAIR'];
        if (!allowed.includes(role)) {
            return res.status(403).json({ error: 'Not authorized to create awards' });
        }

        const { category, committee, winner_country_id, winner_name, notes } = req.body;

        const certificateUrl = req.file ? `/uploads/${req.file.filename}` : null;

        const db = await getDb();
        let cid = null;
        if (winner_country_id && !isNaN(parseInt(winner_country_id))) {
            cid = parseInt(winner_country_id, 10);
        }

        db.run(
            "INSERT INTO awards (category, committee, winner_country_id, winner_name, notes, certificate_url) VALUES (?, ?, ?, ?, ?, ?)",
            [category, committee || null, cid, winner_name || null, notes || null, certificateUrl]
        );
        saveDb();

        const idRes = db.exec("SELECT last_insert_rowid() as id");
        const id = idRes[0].values[0][0];
        res.json({ id, message: 'Award created' });
    } catch (err) {
        console.error('Awards POST Error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// PATCH /api/awards/:id/announce
router.patch('/:id/announce', authMiddleware, async (req, res) => {
    try {
        const role = req.user.system_role || req.user.role;
        const allowed = ['MAIN_ADMIN', 'secretariat', 'CHAIR', 'CO_CHAIR'];
        if (!allowed.includes(role)) return res.status(403).json({ error: 'Not authorized' });

        const db = await getDb();
        db.run("UPDATE awards SET announced = 1 WHERE id = ?", [req.params.id]);
        saveDb();
        res.json({ message: 'Award announced' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// DELETE /api/awards/:id
router.delete('/:id', authMiddleware, async (req, res) => {
    try {
        const role = req.user.system_role || req.user.role;
        const allowed = ['MAIN_ADMIN', 'secretariat', 'CHAIR', 'CO_CHAIR'];
        if (!allowed.includes(role)) return res.status(403).json({ error: 'Not authorized' });

        const db = await getDb();
        db.run("DELETE FROM awards WHERE id = ?", [req.params.id]);
        saveDb();
        res.json({ message: 'Award deleted' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
