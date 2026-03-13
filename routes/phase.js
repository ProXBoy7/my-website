const express = require('express');
const router = express.Router();
const { getDb, saveDb } = require('../db/schema');
const { authMiddleware, requirePermission, secretariatOnly, PERMISSIONS } = require('../middleware/auth');

const PHASE_NAMES = ['', 'Registration & Onboarding', 'Opening Plenary', 'Negotiation Sessions', 'Final Plenary & Adoption'];
const PHASE_TABS = {
    1: ['briefings'],
    2: ['briefings', 'speakers', 'coalitions'],
    3: ['briefings', 'speakers', 'chat', 'drafting', 'coalitions', 'carbon'],
    4: ['briefings', 'speakers', 'chat', 'drafting', 'voting', 'roadmap', 'coalitions', 'carbon'],
};

const COMMITTEES = ['Global Warming', 'Water Issues', 'Deforestation', 'Air Pollution', 'Soil Pollution'];

// GET /api/phase — current phase
router.get('/', authMiddleware, async (req, res) => {
    try {
        const committee = req.query.committee;
        const db = await getDb();
        const key = committee ? `current_phase_${committee}` : 'current_phase';

        const stmt = db.prepare("SELECT value FROM conference_state WHERE key = ?");
        stmt.bind([key]);
        let phaseValue = 1;
        if (stmt.step()) {
            phaseValue = parseInt(stmt.getAsObject().value);
        }
        stmt.free();

        res.json({
            phase: phaseValue,
            committee: committee || 'global',
            phase_name: PHASE_NAMES[phaseValue] || 'Unknown',
            visible_tabs: PHASE_TABS[phaseValue] || PHASE_TABS[1],
        });
    } catch (err) {
        console.error("Phase GET format error:", err);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/phase/all — all committee phases (Secretariat only)
router.get('/all', authMiddleware, secretariatOnly, async (req, res) => {
    try {
        const db = await getDb();
        const result = db.exec("SELECT key, value FROM conference_state WHERE key LIKE 'current_phase%'");
        const phases = {};
        if (result.length > 0) {
            result[0].values.forEach(row => {
                phases[row[0]] = parseInt(row[1]);
            });
        }
        res.json(phases);
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// PATCH /api/phase — set phase
router.patch('/', authMiddleware, async (req, res) => {
    try {
        const { phase, committee } = req.body;
        if (!phase || phase < 1 || phase > 4) {
            return res.status(400).json({ error: 'Phase must be 1-4' });
        }

        const role = req.user.system_role;
        const isSecretariat = role === 'SECRETARIAT' || role === 'MAIN_ADMIN';
        const isChair = role === 'CHAIR' || role === 'CO_CHAIR';

        // Validation
        if (committee) {
            // Chair can only change THEIR committee
            if (isChair && req.user.assigned_committee !== committee) {
                return res.status(403).json({ error: 'You can only control your own committee' });
            }
            // Delegate/Staff can't change anything
            if (!isChair && !isSecretariat) {
                return res.status(403).json({ error: 'Permission denied' });
            }
        } else {
            // Global phase: Secretariat only
            if (!isSecretariat) {
                return res.status(403).json({ error: 'Only Secretariat can change global phase' });
            }
        }

        const db = await getDb();
        const key = committee ? `current_phase_${committee}` : 'current_phase';
        db.run("INSERT OR REPLACE INTO conference_state (key, value) VALUES (?, ?)", [key, String(phase)]);
        saveDb();
        res.json({ message: `Phase set to ${phase}: ${PHASE_NAMES[phase]} for ${committee || 'global'}` });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/phase/gavel/:committee — committee-specific gavel
router.post('/gavel/:committee', authMiddleware, requirePermission(PERMISSIONS.GAVEL), async (req, res) => {
    try {
        const committee = decodeURIComponent(req.params.committee);

        // Chairs can only gavel their own committee
        const role = req.user.system_role;
        if ((role === 'CHAIR' || role === 'CO_CHAIR') && req.user.assigned_committee !== committee) {
            return res.status(403).json({ error: 'You can only gavel your own committee' });
        }

        const db = await getDb();
        const key = `gavel_${committee}`;
        const ts = new Date().toISOString();
        const existing = db.exec("SELECT id FROM conference_state WHERE key = ?", [key]);
        if (existing.length > 0 && existing[0].values.length > 0) {
            db.run("UPDATE conference_state SET value = ? WHERE key = ?", [ts, key]);
        } else {
            db.run("INSERT INTO conference_state (key, value) VALUES (?, ?)", [key, ts]);
        }
        saveDb();
        res.json({ message: `Gavel struck for ${committee}!`, timestamp: ts });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/phase/gavel — global gavel (backward compat, ADMIN only)
router.post('/gavel', authMiddleware, requirePermission(PERMISSIONS.GAVEL), async (req, res) => {
    try {
        const db = await getDb();
        const ts = new Date().toISOString();
        const allCommittees = ['Global Warming', 'Water Issues', 'Deforestation', 'Air Pollution', 'Soil Pollution'];
        for (const c of allCommittees) {
            const key = `gavel_${c}`;
            const existing = db.exec("SELECT id FROM conference_state WHERE key = ?", [key]);
            if (existing.length > 0 && existing[0].values.length > 0) {
                db.run("UPDATE conference_state SET value = ? WHERE key = ?", [ts, key]);
            } else {
                db.run("INSERT INTO conference_state (key, value) VALUES (?, ?)", [key, ts]);
            }
        }
        saveDb();
        res.json({ message: 'Global gavel struck!', timestamp: ts });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/phase/gavel/:committee — poll gavel for specific committee
router.get('/gavel/:committee', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const committee = decodeURIComponent(req.params.committee);
        const key = `gavel_${committee}`;
        const result = db.exec("SELECT value FROM conference_state WHERE key = ?", [key]);
        const timestamp = result.length > 0 ? result[0].values[0][0] : '0';
        res.json({ committee, timestamp });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/phase/gavel — poll gavel (backward compat, uses user's committee)
router.get('/gavel', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const committee = req.user.assigned_committee || req.user.committee || 'Mitigation';
        const key = `gavel_${committee}`;
        const result = db.exec("SELECT value FROM conference_state WHERE key = ?", [key]);
        const timestamp = result.length > 0 ? result[0].values[0][0] : '0';
        res.json({ committee, timestamp });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
