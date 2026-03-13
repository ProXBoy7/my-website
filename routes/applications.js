const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { getDb, saveDb } = require('../db/schema');
const { authMiddleware, requirePermission, PERMISSIONS } = require('../middleware/auth');

// ═══ PUBLIC: Submit application (no auth) ═══
router.post('/', async (req, res) => {
    try {
        const {
            full_name, grade, email, telegram, dietary, dob,
            city_tashkent, attendance_prob, role_type,
            preferences, experience, tech_skills,
            chair_experience, chair_motivation,
            committee_prefs, questions, commitment
        } = req.body;

        // Validate required fields
        if (!full_name || !grade || !email || !telegram) {
            return res.status(400).json({ error: 'Full name, grade, email, and telegram are required' });
        }

        // Age validation (must be ≤18)
        if (dob) {
            const birthDate = new Date(dob);
            const today = new Date();
            let age = today.getFullYear() - birthDate.getFullYear();
            const mDiff = today.getMonth() - birthDate.getMonth();
            if (mDiff < 0 || (mDiff === 0 && today.getDate() < birthDate.getDate())) age--;
            if (age > 18) {
                return res.status(400).json({ error: 'This event is restricted to students aged 18 and under.' });
            }
        }

        const db = await getDb();

        // Check for duplicate email
        const existing = db.exec("SELECT id FROM applications WHERE email = ?", [email.trim()]);
        if (existing.length > 0 && existing[0].values.length > 0) {
            return res.status(400).json({ error: 'An application with this email already exists.' });
        }

        db.run(
            `INSERT INTO applications (
                full_name, grade, email, telegram, dietary, dob,
                city_tashkent, attendance_prob, role_type,
                preferences, experience, tech_skills,
                chair_experience, chair_motivation,
                committee_prefs, questions, commitment
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                full_name.trim(), grade.trim(), email.trim(), telegram.trim(),
                dietary || 'None', dob || null,
                city_tashkent !== undefined ? (city_tashkent ? 1 : 0) : 1,
                attendance_prob || '100%',
                role_type || 'delegate',
                preferences || '', experience || '', tech_skills || '',
                chair_experience || '', chair_motivation || '',
                typeof committee_prefs === 'object' ? JSON.stringify(committee_prefs) : (committee_prefs || '{}'),
                questions || '',
                commitment ? 1 : 0
            ]
        );
        saveDb();

        const idResult = db.exec("SELECT MAX(id) FROM applications");
        const id = idResult[0].values[0][0];
        res.status(201).json({
            id,
            message: "Arizangiz qabul qilindi! HR Manager will contact you on Telegram."
        });
    } catch (err) {
        console.error('Application error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// ═══ PUBLIC: Get committee availability (for landing page) ═══
router.get('/availability', async (req, res) => {
    try {
        const db = await getDb();
        const COMMITTEES = ['Global Warming', 'Water Issues', 'Deforestation', 'Air Pollution', 'Soil Pollution'];
        const results = [];
        for (const c of COMMITTEES) {
            const count = db.exec("SELECT COUNT(*) FROM countries WHERE assigned_committee = ? AND role = 'delegate'", [c])[0].values[0][0];
            const remaining = Math.max(0, 25 - count);
            results.push({ committee: c, count, remaining, is_full: remaining === 0 });
        }
        res.json(results);
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});


// ═══ GET all applications (RBAC) ═══
router.get('/', authMiddleware, requirePermission(PERMISSIONS.APPLICATIONS_MANAGE), async (req, res) => {
    try {
        const db = await getDb();
        const statusFilter = req.query.status;
        let query = "SELECT * FROM applications";
        let params = [];
        if (statusFilter) {
            query += " WHERE status = ?";
            params = [statusFilter];
        }
        query += " ORDER BY created_at DESC";

        const result = db.exec(query, params);
        if (result.length === 0) return res.json([]);
        const cols = result[0].columns;
        res.json(result[0].values.map(row => {
            const obj = {};
            cols.forEach((col, i) => obj[col] = row[i]);
            // Parse committee_prefs JSON
            try { obj.committee_prefs = JSON.parse(obj.committee_prefs || '{}'); } catch (e) { }
            return obj;
        }));
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// ═══ GET stats (capacity overview) ═══
router.get('/stats', authMiddleware, requirePermission(PERMISSIONS.APPLICATIONS_MANAGE), async (req, res) => {
    try {
        const db = await getDb();
        const total = db.exec("SELECT COUNT(*) FROM applications")[0].values[0][0];
        const pending = db.exec("SELECT COUNT(*) FROM applications WHERE status = 'pending'")[0].values[0][0];
        const approved = db.exec("SELECT COUNT(*) FROM applications WHERE status = 'approved'")[0].values[0][0];
        const rejected = db.exec("SELECT COUNT(*) FROM applications WHERE status = 'rejected'")[0].values[0][0];
        const delegates = db.exec("SELECT COUNT(*) FROM applications WHERE role_type = 'delegate'")[0].values[0][0];
        const chairs = db.exec("SELECT COUNT(*) FROM applications WHERE role_type = 'chair'")[0].values[0][0];
        const cap = 125; // 5 committees * 25

        const COMMITTEES = ['Global Warming', 'Water Issues', 'Deforestation', 'Air Pollution', 'Soil Pollution'];
        const committee_counts = {};
        for (const c of COMMITTEES) {
            committee_counts[c] = db.exec("SELECT COUNT(*) FROM countries WHERE assigned_committee = ? AND role = 'delegate'", [c])[0].values[0][0];
        }

        res.json({
            total, pending, approved, rejected, delegates, chairs,
            capacity: cap, remaining: cap - approved,
            committee_counts
        });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});


// ═══ GET dietary aggregation (Catering View) ═══
router.get('/dietary', authMiddleware, requirePermission(PERMISSIONS.APPLICATIONS_MANAGE), async (req, res) => {
    try {
        const db = await getDb();
        const result = db.exec("SELECT dietary, COUNT(*) as count FROM applications WHERE status IN ('pending', 'approved') GROUP BY dietary ORDER BY count DESC");
        if (result.length === 0) return res.json([]);
        const cols = result[0].columns;
        res.json(result[0].values.map(row => {
            const obj = {};
            cols.forEach((col, i) => obj[col] = row[i]);
            return obj;
        }));
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// ═══ PATCH: Update application status / assignment ═══
router.patch('/:id', authMiddleware, requirePermission(PERMISSIONS.APPLICATIONS_MANAGE), async (req, res) => {
    try {
        const { status, assigned_committee, assigned_country } = req.body;
        const db = await getDb();

        if (status) db.run("UPDATE applications SET status = ? WHERE id = ?", [status, req.params.id]);
        if (assigned_committee) db.run("UPDATE applications SET assigned_committee = ? WHERE id = ?", [assigned_committee, req.params.id]);
        if (assigned_country) db.run("UPDATE applications SET assigned_country = ? WHERE id = ?", [assigned_country, req.params.id]);

        saveDb();
        res.json({ message: 'Application updated' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// ═══ POST: Approve & Seed (creates user account) ═══
router.post('/:id/approve', authMiddleware, requirePermission(PERMISSIONS.APPLICATIONS_MANAGE), async (req, res) => {
    try {
        const { assigned_committee, assigned_country, chair_role } = req.body;
        const db = await getDb();

        // Get the application
        const appResult = db.exec("SELECT * FROM applications WHERE id = ?", [req.params.id]);
        if (appResult.length === 0 || appResult[0].values.length === 0) {
            return res.status(404).json({ error: 'Application not found' });
        }
        const cols = appResult[0].columns;
        const app = {};
        cols.forEach((col, i) => app[col] = appResult[0].values[0][i]);

        if (app.status === 'approved') {
            return res.status(400).json({ error: 'Already approved' });
        }

        // Determine committee and country
        const committee = assigned_committee || app.assigned_committee;
        if (!committee) {
            return res.status(400).json({ error: 'Must assign a committee before approving' });
        }

        // Capacity check for delegates
        if (app.role_type === 'delegate') {
            const count = db.exec("SELECT COUNT(*) FROM countries WHERE assigned_committee = ? AND role = 'delegate'", [committee])[0].values[0][0];
            if (count >= 25) {
                return res.status(400).json({ error: `The ${committee} committee is full (max 25 delegates).` });
            }
        }


        // For chairs: use full name as account name, no country needed
        // For delegates: use country or fall back to full name
        const isChair = app.role_type === 'chair';
        let accountName;
        if (isChair) {
            const roleLabel = chair_role === 'CO_CHAIR' ? 'Co-Chair' : 'Chair';
            accountName = assigned_country || `${roleLabel} ${app.full_name}`;
        } else {
            accountName = assigned_country || app.full_name;
        }

        // Generate unique 4-digit PIN
        const pin = String(Math.floor(1000 + Math.random() * 9000));
        const hashedPin = bcrypt.hashSync(pin, 10);

        // Check for duplicate name
        const existingUser = db.exec("SELECT id FROM countries WHERE name = ?", [accountName]);
        if (existingUser.length > 0 && existingUser[0].values.length > 0) {
            return res.status(400).json({ error: `A user with name "${accountName}" already exists. Choose a different name.` });
        }

        // Determine role
        const systemRole = isChair ? (chair_role || 'CHAIR') : 'delegate';
        const role = isChair ? 'staff' : 'delegate';
        const isBlocLeader = 0;

        // Create user account
        db.run(
            "INSERT INTO countries (name, bloc, pin, role, system_role, committee, assigned_committee, is_bloc_leader, flag_emoji) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [accountName, null, hashedPin, role, systemRole, committee, committee, isBlocLeader, isChair ? '🪑' : '🏳️']
        );

        // Mark application as approved
        db.run(
            "UPDATE applications SET status = 'approved', assigned_committee = ?, assigned_country = ?, generated_pin = ?, reviewed_by = ? WHERE id = ?",
            [committee, accountName, pin, req.user.id, req.params.id]
        );

        saveDb();
        const roleLabel = isChair ? (chair_role === 'CO_CHAIR' ? 'Co-Chair' : 'Chair') : 'Delegate';
        res.json({
            message: `✅ ${app.full_name} approved as ${roleLabel} — ${accountName} in ${committee}`,
            pin,
            country: accountName,
            committee,
        });
    } catch (err) {
        console.error('Approve error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// ═══ GET: List accepted members (delegates and chairs separately) ═══
router.get('/members', authMiddleware, requirePermission(PERMISSIONS.APPLICATIONS_MANAGE), async (req, res) => {
    try {
        const db = await getDb();

        // Get approved delegates
        const delResult = db.exec(`
            SELECT a.id as app_id, a.full_name, a.assigned_committee, a.assigned_country, a.generated_pin,
                   c.id as user_id, c.name, c.assigned_committee as user_committee, c.system_role
            FROM applications a
            LEFT JOIN countries c ON c.name = a.assigned_country
            WHERE a.status = 'approved' AND a.role_type = 'delegate'
            ORDER BY a.assigned_committee, a.assigned_country
        `);
        const delegates = delResult.length > 0 ? delResult[0].values.map(row => {
            const obj = {}; delResult[0].columns.forEach((col, i) => obj[col] = row[i]); return obj;
        }) : [];

        // Get approved chairs
        const chairResult = db.exec(`
            SELECT a.id as app_id, a.full_name, a.assigned_committee, a.assigned_country, a.generated_pin,
                   c.id as user_id, c.name, c.assigned_committee as user_committee, c.system_role
            FROM applications a
            LEFT JOIN countries c ON c.name = a.assigned_country
            WHERE a.status = 'approved' AND a.role_type = 'chair'
            ORDER BY a.assigned_committee, c.system_role
        `);
        const chairs = chairResult.length > 0 ? chairResult[0].values.map(row => {
            const obj = {}; chairResult[0].columns.forEach((col, i) => obj[col] = row[i]); return obj;
        }) : [];

        res.json({ delegates, chairs });
    } catch (err) {
        console.error('Members error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// ═══ DELETE: Remove accepted user ═══
router.delete('/:id/remove-user', authMiddleware, requirePermission(PERMISSIONS.APPLICATIONS_MANAGE), async (req, res) => {
    try {
        const db = await getDb();
        const appResult = db.exec("SELECT assigned_country FROM applications WHERE id = ?", [req.params.id]);
        if (appResult.length === 0 || appResult[0].values.length === 0) {
            return res.status(404).json({ error: 'Application not found' });
        }
        const assignedCountry = appResult[0].values[0][0];

        // Delete the user account
        if (assignedCountry) {
            db.run("DELETE FROM countries WHERE name = ?", [assignedCountry]);
        }

        // Revert application status to rejected
        db.run("UPDATE applications SET status = 'rejected', assigned_country = NULL, generated_pin = NULL WHERE id = ?", [req.params.id]);
        saveDb();
        res.json({ message: 'User removed and application reverted' });
    } catch (err) {
        console.error('Remove user error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// ═══ DELETE application ═══
router.delete('/:id', authMiddleware, requirePermission(PERMISSIONS.APPLICATIONS_MANAGE), async (req, res) => {
    try {
        const db = await getDb();
        db.run("DELETE FROM applications WHERE id = ?", [req.params.id]);
        saveDb();
        res.json({ message: 'Application deleted' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
