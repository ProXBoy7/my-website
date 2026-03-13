const express = require('express');
const router = express.Router();
const { getDb, saveDb } = require('../db/schema');
const { authMiddleware } = require('../middleware/auth');

// ═══════════════════════════════════════════
// 1. DRAFT COALITION (Delegate)
// ═══════════════════════════════════════════
router.post('/', authMiddleware, async (req, res) => {
    try {
        const { name, purpose, co_leaders } = req.body; // co_leaders is an array of IDs
        const db = await getDb();
        const user = req.user;

        const committee = user.assigned_committee || user.committee;

        // Check if user already leads a coalition
        const checkLead = db.prepare("SELECT 1 FROM coalitions WHERE leader_id = ? AND committee = ?");
        checkLead.bind([user.id, committee]);
        const alreadyLeader = checkLead.step();
        checkLead.free();
        if (alreadyLeader) return res.status(400).json({ error: "You are already a leader of a coalition." });

        const result = db.run(
            "INSERT INTO coalitions (name, purpose, committee, leader_id, status) VALUES (?, ?, ?, ?, 'pending')",
            [name, purpose, committee, user.id]
        );
        const coalitionId = result.lastInsertRowid;

        // Leader is automatically a member
        db.run(
            "INSERT INTO coalition_members (coalition_id, user_id, role) VALUES (?, ?, 'leader')",
            [coalitionId, user.id]
        );

        // Add co-leaders if provided (they need to be added as members first or we add them later? User said co-leaders in form)
        if (co_leaders && Array.isArray(co_leaders)) {
            for (const coId of co_leaders) {
                db.run(
                    "INSERT OR IGNORE INTO coalition_members (coalition_id, user_id, role) VALUES (?, ?, 'co-leader')",
                    [coalitionId, coId]
                );
            }
        }

        saveDb();
        res.json({ success: true, coalitionId });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ═══════════════════════════════════════════
// 2. GET COALITIONS (Committee Specific)
// ═══════════════════════════════════════════
router.get('/', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const committee = req.user.assigned_committee || req.user.committee;

        const stmt = db.prepare(`
          SELECT c.*, u.name as leader_name, 
          (SELECT COUNT(*) FROM coalition_members WHERE coalition_id = c.id) as member_count,
          (SELECT 1 FROM coalition_members WHERE coalition_id = c.id AND user_id = ?) as is_member
          FROM coalitions c
          JOIN countries u ON c.leader_id = u.id
          WHERE c.committee = ?
        `);
        stmt.bind([req.user.id, committee]);

        const result = [];
        while (stmt.step()) {
            const obj = stmt.getAsObject();
            obj.is_member = Boolean(obj.is_member);
            result.push(obj);
        }
        stmt.free();

        res.json(result);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ═══════════════════════════════════════════
// 3. JOIN REQUEST
// ═══════════════════════════════════════════
router.post('/:id/join', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const { id } = req.params;
        const userId = req.user.id;

        // Check if already member
        const checkMember = db.prepare("SELECT 1 FROM coalition_members WHERE coalition_id = ? AND user_id = ?");
        checkMember.bind([id, userId]);
        const isMember = checkMember.step();
        checkMember.free();
        if (isMember) return res.status(400).json({ error: "Already a member" });

        db.run("INSERT OR IGNORE INTO coalition_requests (coalition_id, user_id) VALUES (?, ?)", [id, userId]);
        saveDb();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ═══════════════════════════════════════════
// 3a. INVITE COUNTRY (Leader Only)
// ═══════════════════════════════════════════
router.post('/:id/invite', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const { id } = req.params;
        const { targetUserId } = req.body;
        const leaderId = req.user.id;

        const checkLead = db.prepare("SELECT 1 FROM coalitions WHERE id = ? AND leader_id = ?");
        checkLead.bind([id, leaderId]);
        const isLeader = checkLead.step();
        checkLead.free();
        if (!isLeader) return res.status(403).json({ error: "Only leaders can invite countries" });

        // Add as invitation (using coalition_requests with a special status or just a flag)
        // Let's reuse coalition_requests but add a column 'type' or just use status 'invited'
        try {
            db.run("ALTER TABLE coalition_requests ADD COLUMN type TEXT DEFAULT 'request'");
        } catch (e) { }

        db.run("INSERT OR IGNORE INTO coalition_requests (coalition_id, user_id, type, status) VALUES (?, ?, 'invite', 'pending')", [id, targetUserId]);
        saveDb();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ═══════════════════════════════════════════
// 3b. GET REQUESTS & INVITATIONS
// ═══════════════════════════════════════════
router.get('/:id/requests', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const { id } = req.params;

        const stmt = db.prepare(`
            SELECT r.*, u.name as country_name, u.flag_emoji 
            FROM coalition_requests r
            JOIN countries u ON r.user_id = u.id
            WHERE r.coalition_id = ?
        `);
        stmt.bind([id]);
        const result = [];
        while (stmt.step()) result.push(stmt.getAsObject());
        stmt.free();
        res.json(result);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ═══════════════════════════════════════════
// 3c. GET MY INVITATIONS
// ═══════════════════════════════════════════
router.get('/invitations', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const userId = req.user.id;

        const stmt = db.prepare(`
            SELECT c.*, u.name as leader_name
            FROM coalition_requests r
            JOIN coalitions c ON r.coalition_id = c.id
            JOIN countries u ON c.leader_id = u.id
            WHERE r.user_id = ? AND r.type = 'invite' AND r.status = 'pending'
        `);
        stmt.bind([userId]);
        const result = [];
        while (stmt.step()) result.push(stmt.getAsObject());
        stmt.free();
        res.json(result);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ═══════════════════════════════════════════
// 3d. ACCEPT / DECLINE INVITATION
// ═══════════════════════════════════════════
router.post('/:id/vote-invite', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const coalitionId = req.params.id;
        const userId = req.user.id;
        const { action } = req.body;

        if (action === 'accept') {
            db.run("INSERT OR IGNORE INTO coalition_members (coalition_id, user_id, role) VALUES (?, ?, 'member')", [coalitionId, userId]);
            db.run("DELETE FROM coalition_requests WHERE coalition_id = ? AND user_id = ? AND type = 'invite'", [coalitionId, userId]);
        } else {
            db.run("DELETE FROM coalition_requests WHERE coalition_id = ? AND user_id = ? AND type = 'invite'", [coalitionId, userId]);
        }
        saveDb();
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ═══════════════════════════════════════════
// 4. VOTE ON JOIN REQUEST (Majority Logic)
// ═══════════════════════════════════════════
router.post('/:id/requests/:userId/vote', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const coalitionId = req.params.id;
        const targetUserId = req.params.userId;
        const voterId = req.user.id;

        // Check if voter is member
        const checkMember = db.prepare("SELECT 1 FROM coalition_members WHERE coalition_id = ? AND user_id = ?");
        checkMember.bind([coalitionId, voterId]);
        const isMember = checkMember.step();
        checkMember.free();
        if (!isMember) return res.status(403).json({ error: "Only members can vote" });

        // Get current votes
        const checkReq = db.prepare("SELECT votes_yes FROM coalition_requests WHERE coalition_id = ? AND user_id = ?");
        checkReq.bind([coalitionId, targetUserId]);
        if (!checkReq.step()) {
            checkReq.free();
            return res.status(404).json({ error: "Request not found" });
        }
        let votes = JSON.parse(checkReq.getAsObject().votes_yes || "[]");
        checkReq.free();

        if (!votes.includes(voterId)) {
            votes.push(voterId);
        }

        // Check majority
        const countStmt = db.prepare("SELECT COUNT(*) as c FROM coalition_members WHERE coalition_id = ?");
        countStmt.bind([coalitionId]);
        countStmt.step();
        const totalMembers = countStmt.getAsObject().c;
        countStmt.free();

        const threshold = Math.floor(totalMembers / 2) + 1;

        if (votes.length >= threshold) {
            // Move to members
            db.run("INSERT OR IGNORE INTO coalition_members (coalition_id, user_id) VALUES (?, ?)", [coalitionId, targetUserId]);
            db.run("DELETE FROM coalition_requests WHERE coalition_id = ? AND user_id = ?", [coalitionId, targetUserId]);
            saveDb();
            return res.json({ success: true, status: 'accepted' });
        } else {
            db.run("UPDATE coalition_requests SET votes_yes = ? WHERE coalition_id = ? AND user_id = ?", [JSON.stringify(votes), coalitionId, targetUserId]);
            saveDb();
            return res.json({ success: true, status: 'pending', votes: votes.length, threshold });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ═══════════════════════════════════════════
// 5. CHAIR APPROVAL
// ═══════════════════════════════════════════
router.post('/:id/approve', authMiddleware, async (req, res) => {
    if (req.user.system_role !== 'CHAIR' && req.user.system_role !== 'MAIN_ADMIN') {
        return res.status(403).json({ error: "Only Chairs can approve" });
    }
    try {
        const db = await getDb();
        db.run("UPDATE coalitions SET status = 'approved' WHERE id = ?", [req.params.id]);
        saveDb();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ═══════════════════════════════════════════
// 6. CHAT
// ═══════════════════════════════════════════
router.get('/:id/chat', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const coalitionId = req.params.id;
        const userId = req.user.id;

        const checkMember = db.prepare("SELECT 1 FROM coalition_members WHERE coalition_id = ? AND user_id = ?");
        checkMember.bind([coalitionId, userId]);
        const isMember = checkMember.step();
        checkMember.free();
        if (!isMember) return res.status(403).json({ error: "Not a member" });

        const stmt = db.prepare(`
          SELECT c.*, u.name as sender_name 
          FROM coalition_chat c
          JOIN countries u ON c.sender_id = u.id
          WHERE c.coalition_id = ?
          ORDER BY c.timestamp ASC
        `);
        stmt.bind([coalitionId]);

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

router.post('/:id/chat', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const coalitionId = req.params.id;
        const userId = req.user.id;
        const { message } = req.body;

        const checkMember = db.prepare("SELECT 1 FROM coalition_members WHERE coalition_id = ? AND user_id = ?");
        checkMember.bind([coalitionId, userId]);
        const isMember = checkMember.step();
        checkMember.free();
        if (!isMember) return res.status(403).json({ error: "Not a member" });

        db.run("INSERT INTO coalition_chat (coalition_id, sender_id, message) VALUES (?, ?, ?)", [coalitionId, userId, message]);
        saveDb();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ═══════════════════════════════════════════
// 7. RESOLUTIONS
// ═══════════════════════════════════════════
router.put('/:id/resolution', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const coalitionId = req.params.id;
        const userId = req.user.id;
        const { content, isMain } = req.body;

        const memberStmt = db.prepare("SELECT role FROM coalition_members WHERE coalition_id = ? AND user_id = ?");
        memberStmt.bind([coalitionId, userId]);
        if (!memberStmt.step()) {
            memberStmt.free();
            return res.status(403).json({ error: "Not a member" });
        }
        const memberRole = memberStmt.getAsObject().role;
        memberStmt.free();

        if (isMain) {
            if (memberRole !== 'leader') return res.status(403).json({ error: "Only leader can write main resolution" });
            db.run("UPDATE coalitions SET main_resolution = ? WHERE id = ?", [content, coalitionId]);

            // Create a real resolution entry if it doesn't exist, or update it
            // This makes it visible to the Chair in the resolutions tab
            const co = db.prepare("SELECT name, committee FROM coalitions WHERE id = ?").get([coalitionId]);

            // Check if resolution already exists
            const checkRes = db.prepare("SELECT id FROM resolutions WHERE title = ? AND committee_id = ?");
            checkRes.bind([co.name, co.committee]);
            if (checkRes.step()) {
                const resId = checkRes.getAsObject().id;
                db.run("UPDATE resolutions SET content = ?, updated_at = datetime('now') WHERE id = ?", [content, resId]);
            } else {
                db.run(
                    "INSERT INTO resolutions (title, content, author_id, committee_id, status) VALUES (?, ?, ?, ?, 'draft')",
                    [co.name, content, userId, co.committee]
                );
            }
            checkRes.free();
        } else {
            db.run("UPDATE coalition_members SET individual_resolution = ?, has_written_resolution = 1 WHERE coalition_id = ? AND user_id = ?", [content, coalitionId, userId]);
        }
        saveDb();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ═══════════════════════════════════════════
// 8. REMOVE MEMBER (Leader)
// ═══════════════════════════════════════════
router.delete('/:id/members/:targetId', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const coalitionId = req.params.id;
        const leaderId = req.user.id;
        const targetId = req.params.targetId;

        const checkLeader = db.prepare("SELECT 1 FROM coalition_members WHERE coalition_id = ? AND user_id = ? AND role = 'leader'");
        checkLeader.bind([coalitionId, leaderId]);
        const isLeader = checkLeader.step();
        checkLeader.free();
        if (!isLeader) return res.status(403).json({ error: "Unauthorized" });

        db.run("DELETE FROM coalition_members WHERE coalition_id = ? AND user_id = ?", [coalitionId, targetId]);
        saveDb();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Get members
router.get('/:id/members', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const stmt = db.prepare(`
          SELECT m.*, u.name
          FROM coalition_members m
          JOIN countries u ON m.user_id = u.id
          WHERE m.coalition_id = ?
        `);
        stmt.bind([req.params.id]);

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

// ═══════════════════════════════════════════
// 9. DELETE COALITION (Leader)
// ═══════════════════════════════════════════
router.delete('/:id', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const coalitionId = req.params.id;
        const leaderId = req.user.id;

        const checkLeader = db.prepare("SELECT 1 FROM coalitions WHERE id = ? AND leader_id = ?");
        checkLeader.bind([coalitionId, leaderId]);
        if (!checkLeader.step()) {
            checkLeader.free();
            return res.status(403).json({ error: "Unauthorized" });
        }
        checkLeader.free();

        db.run("DELETE FROM coalitions WHERE id = ?", [coalitionId]);
        db.run("DELETE FROM coalition_members WHERE coalition_id = ?", [coalitionId]);
        db.run("DELETE FROM coalition_requests WHERE coalition_id = ?", [coalitionId]);
        db.run("DELETE FROM coalition_chat WHERE coalition_id = ?", [coalitionId]);

        saveDb();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
