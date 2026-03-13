const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { getDb, saveDb } = require('../db/schema');
const { authMiddleware, getDashboardForRole, JWT_SECRET } = require('../middleware/auth');

// Store QR login tokens
const qrTokens = new Map();

// POST /api/auth/login
router.post('/login', async (req, res) => {
    try {
        const { country, pin } = req.body;
        if (!country || !pin) {
            return res.status(400).json({ error: 'Country name and PIN required' });
        }

        const db = await getDb();
        const result = db.exec("SELECT * FROM countries WHERE LOWER(name) = LOWER(?)", [country.trim()]);

        if (result.length === 0 || result[0].values.length === 0) {
            return res.status(401).json({ error: 'Country not found' });
        }

        const cols = result[0].columns;
        const row = result[0].values[0];
        const user = {};
        cols.forEach((col, i) => user[col] = row[i]);

        const validPin = bcrypt.compareSync(pin, user.pin);
        if (!validPin) {
            return res.status(401).json({ error: 'Invalid PIN' });
        }

        // Log attendance (first login)
        try {
            db.run(
                "INSERT OR IGNORE INTO attendance_log (country_id, first_login) VALUES (?, datetime('now'))",
                [user.id]
            );
            saveDb();
        } catch (e) { /* ignore duplicate */ }

        const payload = {
            id: user.id,
            name: user.name,
            bloc: user.bloc,
            role: user.role,
            system_role: user.system_role || 'delegate',
            committee: user.committee,
            assigned_committee: user.assigned_committee || user.committee,
            is_bloc_leader: user.is_bloc_leader,
            flag_emoji: user.flag_emoji,
        };

        const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '24h' });
        const dashboard = getDashboardForRole(user.system_role || 'delegate');

        res.json({
            token,
            user: payload,
            dashboard,
        });
    } catch (err) {
        console.error('Login error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/auth/qr-login/:token
router.get('/qr-login/:token', async (req, res) => {
    const data = qrTokens.get(req.params.token);
    if (!data) {
        return res.status(404).json({ error: 'Invalid or expired QR token' });
    }

    qrTokens.delete(req.params.token);

    const db = await getDb();
    const result = db.exec("SELECT * FROM countries WHERE id = ?", [data.countryId]);

    if (result.length === 0 || result[0].values.length === 0) {
        return res.status(404).json({ error: 'Country not found' });
    }

    const cols = result[0].columns;
    const row = result[0].values[0];
    const user = {};
    cols.forEach((col, i) => user[col] = row[i]);

    // Log attendance
    try {
        db.run("INSERT OR IGNORE INTO attendance_log (country_id) VALUES (?)", [user.id]);
        saveDb();
    } catch (e) { }

    const payload = {
        id: user.id,
        name: user.name,
        bloc: user.bloc,
        role: user.role,
        system_role: user.system_role || 'delegate',
        committee: user.committee,
        assigned_committee: user.assigned_committee || user.committee,
        is_bloc_leader: user.is_bloc_leader,
        flag_emoji: user.flag_emoji,
    };

    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '24h' });
    const dashboard = getDashboardForRole(user.system_role || 'delegate');

    res.json({ token, user: payload, dashboard });
});

// GET /api/auth/me
router.get('/me', authMiddleware, (req, res) => {
    res.json({ user: req.user });
});

// GET /api/auth/countries — list all countries
router.get('/countries', async (req, res) => {
    try {
        const db = await getDb();
        const result = db.exec("SELECT id, name, bloc, role, system_role, committee, assigned_committee, is_bloc_leader, flag_emoji FROM countries ORDER BY name");
        if (result.length === 0) return res.json([]);

        const cols = result[0].columns;
        const countries = result[0].values.map(row => {
            const obj = {};
            cols.forEach((col, i) => obj[col] = row[i]);
            return obj;
        });
        res.json(countries);
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/auth/attendance — list delegate attendance
router.get('/attendance', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const committee = req.query.committee;

        let query = `
            SELECT c.id, c.name, c.full_name, c.flag_emoji, c.committee, c.assigned_committee, c.bloc as room_number,
                   COALESCE(l.present, 0) as present, l.first_login
            FROM countries c
            LEFT JOIN attendance_log l ON c.id = l.country_id
            WHERE c.role = 'delegate'
        `;
        const params = [];
        if (committee) {
            query += " AND (c.committee = ? OR c.assigned_committee = ?)";
            params.push(committee, committee);
        }
        query += " ORDER BY c.committee, c.name";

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

// POST /api/auth/attendance — toggle/set attendance
router.post('/attendance', authMiddleware, async (req, res) => {
    try {
        const { userId, present } = req.body;
        const db = await getDb();

        const existing = db.exec("SELECT id FROM attendance_log WHERE country_id = ?", [userId]);
        if (existing.length > 0) {
            db.run("UPDATE attendance_log SET present = ? WHERE country_id = ?", [present ? 1 : 0, userId]);
        } else {
            db.run("INSERT INTO attendance_log (country_id, present) VALUES (?, ?)", [userId, present ? 1 : 0]);
        }
        saveDb();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// ═══ USER MANAGEMENT (MAIN_ADMIN only) ═══

// GET /api/auth/users — list all users
router.get('/users', authMiddleware, async (req, res) => {
    if (req.user.system_role !== 'MAIN_ADMIN') return res.status(403).json({ error: 'Main Admin only' });
    try {
        const db = await getDb();
        const result = db.exec(`
            SELECT c.id, c.name, c.role, c.system_role, c.committee, c.assigned_committee, c.flag_emoji, c.bloc,
                   c.full_name, c.generated_pin, c.assigned_country
            FROM countries c
            ORDER BY c.system_role, c.name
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

// PUT /api/auth/users/:id — update user
router.put('/users/:id', authMiddleware, async (req, res) => {
    if (req.user.system_role !== 'MAIN_ADMIN') return res.status(403).json({ error: 'Main Admin only' });
    try {
        const { name, pin, system_role, committee, full_name, assigned_country, bloc } = req.body;
        const db = await getDb();

        if (name) db.run("UPDATE countries SET name = ? WHERE id = ?", [name, req.params.id]);
        if (pin) {
            const hashedPin = bcrypt.hashSync(pin, 10);
            db.run("UPDATE countries SET pin = ?, generated_pin = ? WHERE id = ?", [hashedPin, pin, req.params.id]);
        }
        if (system_role) {
            const role = ['CHAIR', 'CO_CHAIR', 'MAIN_ADMIN', 'PROJECT_MANAGER', 'EVENT_MANAGER', 'HR_RESEARCHER', 'MEDIA'].includes(system_role) ? 'staff' : 'delegate';
            db.run("UPDATE countries SET system_role = ?, role = ? WHERE id = ?", [system_role, role, req.params.id]);
        }
        if (committee !== undefined) {
            db.run("UPDATE countries SET committee = ?, assigned_committee = ? WHERE id = ?", [committee, committee, req.params.id]);
        }
        if (full_name !== undefined) {
            db.run("UPDATE countries SET full_name = ? WHERE id = ?", [full_name, req.params.id]);
        }
        if (assigned_country !== undefined) {
            db.run("UPDATE countries SET assigned_country = ? WHERE id = ?", [assigned_country, req.params.id]);
        }
        if (bloc !== undefined) {
            db.run("UPDATE countries SET bloc = ? WHERE id = ?", [bloc, req.params.id]);
        }

        saveDb();
        res.json({ message: 'User updated' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// DELETE /api/auth/users/:id — delete user
router.delete('/users/:id', authMiddleware, async (req, res) => {
    if (req.user.system_role !== 'MAIN_ADMIN') return res.status(403).json({ error: 'Main Admin only' });
    try {
        const db = await getDb();
        // Prevent deleting yourself
        if (parseInt(req.params.id) === req.user.id) {
            return res.status(400).json({ error: 'Cannot delete your own account' });
        }
        db.run("DELETE FROM countries WHERE id = ?", [req.params.id]);
        saveDb();
        res.json({ message: 'User deleted' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/auth/users — create new user
router.post('/users', authMiddleware, async (req, res) => {
    if (req.user.system_role !== 'MAIN_ADMIN') return res.status(403).json({ error: 'Main Admin only' });
    try {
        const { name, pin, system_role, committee, bloc } = req.body;
        const sysRole = system_role || 'delegate';
        const role = ['CHAIR', 'CO_CHAIR', 'MAIN_ADMIN', 'PROJECT_MANAGER', 'EVENT_MANAGER', 'HR_RESEARCHER', 'MEDIA'].includes(sysRole) ? 'staff' : 'delegate';

        // Check required fields based on role
        if (!name || !pin) {
            return res.status(400).json({ error: 'Name and PIN are required' });
        }

        let targetCommittee = committee || null;
        if (sysRole === 'delegate' || sysRole === 'CHAIR' || sysRole === 'CO_CHAIR') {
            if (!targetCommittee) {
                return res.status(400).json({ error: 'Committee is required for delegates and chairs' });
            }
        }

        const db = await getDb();

        // Check duplicate
        const existing = db.exec("SELECT id FROM countries WHERE name = ?", [name]);
        if (existing.length > 0 && existing[0].values.length > 0) {
            return res.status(400).json({ error: `User "${name}" already exists` });
        }

        const hashedPin = bcrypt.hashSync(pin, 10);
        const emoji = sysRole === 'CHAIR' || sysRole === 'CO_CHAIR' ? '🪑' : '🏳️';

        db.run(
            "INSERT INTO countries (name, bloc, pin, generated_pin, role, system_role, committee, assigned_committee, is_bloc_leader, flag_emoji) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [name, bloc || null, hashedPin, pin, role, sysRole, targetCommittee, targetCommittee, 0, emoji]
        );
        saveDb();

        const idResult = db.exec("SELECT MAX(id) FROM countries");
        res.status(201).json({ message: `User "${name}" created`, id: idResult[0].values[0][0] });
    } catch (err) {
        console.error('Create user error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// Generate QR tokens for countries
router.generateQrTokens = function (countryId) {
    const token = uuidv4();
    qrTokens.set(token, { countryId, created: Date.now() });
    setTimeout(() => qrTokens.delete(token), 24 * 60 * 60 * 1000);
    return token;
};

module.exports = router;
