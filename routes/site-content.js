const express = require('express');
const router = express.Router();
const { getDb, saveDb } = require('../db/schema');
const { authMiddleware } = require('../middleware/auth');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Create uploads folder if it doesn't exist
const uploadsDir = path.join(__dirname, '..', 'public', 'uploads');
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

// Set up multer for image uploads
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, uploadsDir);
    },
    filename: function (req, file, cb) {
        const ext = path.extname(file.originalname);
        cb(null, Date.now() + '-' + Math.round(Math.random() * 1E9) + ext);
    }
});

const upload = multer({
    storage: storage,
    fileFilter: (req, file, cb) => {
        if (file.mimetype.startsWith('image/')) {
            cb(null, true);
        } else {
            cb(new Error('Only images are allowed'));
        }
    },
    limits: { fileSize: 5 * 1024 * 1024 } // 5MB
});

// ═══ PUBLIC GET ROUTES ═══

// Get all site content (settings, people)
router.get('/', async (req, res) => {
    try {
        const db = await getDb();

        // Get Settings
        const settingsRows = db.exec("SELECT key, value FROM site_settings");
        const settings = {};
        if (settingsRows.length > 0) {
            settingsRows[0].values.forEach(([key, value]) => {
                settings[key] = value;
            });
        }

        // Get People
        const peopleRows = db.exec("SELECT id, category, name, role_label, bio, committee, photo_path FROM site_people ORDER BY sort_order ASC, id ASC");
        const organizers = [];
        const chairs = [];
        const co_chairs = [];

        if (peopleRows.length > 0) {
            peopleRows[0].values.forEach(([id, category, name, role_label, bio, committee, photo_path]) => {
                const person = { id, category, name, role_label, bio, committee, photo_path };
                if (category === 'organizer') organizers.push(person);
                else if (category === 'chair') chairs.push(person);
                else if (category === 'co_chair') co_chairs.push(person);
            });
        }

        res.json({
            settings,
            organizers,
            chairs,
            co_chairs
        });
    } catch (err) {
        console.error('Site content get error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// ═══ MAIN_ADMIN ONLY POST/PUT/DELETE ROUTES ═══

// Update settings (PUT bulk)
router.put('/settings', authMiddleware, async (req, res) => {
    if (req.user.system_role !== 'MAIN_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    try {
        const settings = req.body;
        const db = await getDb();
        const stmt = db.prepare("INSERT INTO site_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
        for (const [key, value] of Object.entries(settings)) {
            stmt.run([key, String(value)]);
        }
        stmt.free();
        saveDb();
        res.json({ success: true });
    } catch (err) {
        console.error('Site settings update error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /settings — single key/value (used by dashboard JS)
router.post('/settings', authMiddleware, async (req, res) => {
    if (req.user.system_role !== 'MAIN_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    try {
        const { key, value } = req.body;
        if (!key) return res.status(400).json({ error: 'key is required' });
        const db = await getDb();
        db.run("INSERT INTO site_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [key, String(value || '')]);
        saveDb();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});


// Add a person (with optional image)
router.post('/people', authMiddleware, upload.single('photo'), async (req, res) => {
    if (req.user.system_role !== 'MAIN_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    try {
        const { category, name, role_label, bio, committee, sort_order } = req.body;

        if (!['organizer', 'chair', 'co_chair'].includes(category) || !name || !role_label) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        const photo_path = req.file ? `/uploads/${req.file.filename}` : null;

        const db = await getDb();
        db.run(
            `INSERT INTO site_people (category, name, role_label, bio, committee, photo_path, sort_order) 
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [category, name, role_label, bio || '', committee || '', photo_path, sort_order || 0]
        );
        saveDb();

        res.json({ success: true, photo_path });
    } catch (err) {
        console.error('Add person error:', err);
        res.status(500).json({ error: err.message || 'Server error' });
    }
});

// Update a person (with optional image)
router.put('/people/:id', authMiddleware, upload.single('photo'), async (req, res) => {
    if (req.user.system_role !== 'MAIN_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    try {
        const { id } = req.params;
        const { name, role_label, bio, committee, sort_order } = req.body;
        const db = await getDb();

        let query = "UPDATE site_people SET name=?, role_label=?, bio=?, committee=?, sort_order=? WHERE id=?";
        let params = [name, role_label, bio || '', committee || '', sort_order || 0, id];

        if (req.file) {
            // Find old photo to delete
            const oldFile = db.exec("SELECT photo_path FROM site_people WHERE id=?", [id]);
            if (oldFile.length > 0 && oldFile[0].values[0][0]) {
                const oldPath = path.join(__dirname, '..', 'public', oldFile[0].values[0][0]);
                if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
            }

            query = "UPDATE site_people SET name=?, role_label=?, bio=?, committee=?, sort_order=?, photo_path=? WHERE id=?";
            params = [name, role_label, bio || '', committee || '', sort_order || 0, `/uploads/${req.file.filename}`, id];
        }

        db.run(query, params);
        saveDb();

        res.json({ success: true });
    } catch (err) {
        console.error('Update person error:', err);
        res.status(500).json({ error: err.message || 'Server error' });
    }
});

// Delete a person
router.delete('/people/:id', authMiddleware, async (req, res) => {
    if (req.user.system_role !== 'MAIN_ADMIN') return res.status(403).json({ error: 'Forbidden' });
    try {
        const { id } = req.params;
        const db = await getDb();

        // Check for photo and delete it
        const row = db.exec("SELECT photo_path FROM site_people WHERE id=?", [id]);
        if (row.length > 0 && row[0].values[0][0]) {
            const filePath = path.join(__dirname, '..', 'public', row[0].values[0][0]);
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
            }
        }

        db.run("DELETE FROM site_people WHERE id=?", [id]);
        saveDb();

        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
