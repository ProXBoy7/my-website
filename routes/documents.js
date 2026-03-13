const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { getDb, saveDb } = require('../db/schema');
const { authMiddleware, requirePermission, requireCommittee, PERMISSIONS } = require('../middleware/auth');

const UPLOADS_DIR = path.join(__dirname, '..', 'public', 'uploads');

// Ensure uploads directory exists
if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Multer config
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOADS_DIR),
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const ext = path.extname(file.originalname);
        cb(null, `doc-${uniqueSuffix}${ext}`);
    }
});

const upload = multer({
    storage,
    limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
    fileFilter: (req, file, cb) => {
        const allowed = ['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xlsx', '.txt', '.md', '.png', '.jpg', '.jpeg'];
        const ext = path.extname(file.originalname).toLowerCase();
        if (allowed.includes(ext)) {
            cb(null, true);
        } else {
            cb(new Error(`File type ${ext} not allowed`));
        }
    }
});

// POST /api/documents/upload — upload a file (Chair/Manager/Admin)
router.post('/upload', authMiddleware, requirePermission(PERMISSIONS.DOCUMENTS_UPLOAD),
    upload.single('file'), async (req, res) => {
        try {
            if (!req.file) {
                return res.status(400).json({ error: 'No file uploaded' });
            }

            const { committee_visibility, description } = req.body;
            const db = await getDb();

            // For Chairs, default to their own committee
            let visibility = committee_visibility || 'ALL';
            const role = req.user.system_role;
            if ((role === 'CHAIR' || role === 'CO_CHAIR') && visibility === 'ALL') {
                visibility = req.user.assigned_committee || 'ALL';
            }

            db.run(
                "INSERT INTO uploaded_documents (filename, original_name, uploader_id, committee_visibility, description, file_size) VALUES (?, ?, ?, ?, ?, ?)",
                [req.file.filename, req.file.originalname, req.user.id, visibility, description || '', req.file.size]
            );
            saveDb();

            const id = db.exec("SELECT last_insert_rowid()")[0].values[0][0];
            res.json({ id, message: `File uploaded — visible to: ${visibility}` });
        } catch (err) {
            console.error('Upload error:', err);
            res.status(500).json({ error: 'Server error' });
        }
    });

// GET /api/documents — list documents (committee-scoped)
router.get('/', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const userCommittee = req.user.assigned_committee || req.user.committee;
        const role = req.user.system_role || req.user.role;

        let query, params;
        if (role === 'MAIN_ADMIN' || role === 'secretariat' || role === 'PROJECT_MANAGER' || role === 'EVENT_MANAGER') {
            query = `SELECT d.*, c.name as uploader_name, c.system_role as uploader_role
                     FROM uploaded_documents d JOIN countries c ON d.uploader_id = c.id
                     ORDER BY d.created_at DESC`;
            params = [];
        } else {
            query = `SELECT d.*, c.name as uploader_name, c.system_role as uploader_role
                     FROM uploaded_documents d JOIN countries c ON d.uploader_id = c.id
                     WHERE d.committee_visibility = 'ALL' OR d.committee_visibility = ?
                     ORDER BY d.created_at DESC`;
            params = [userCommittee || 'NONE'];
        }

        const result = db.exec(query, params);
        if (result.length === 0) return res.json([]);

        const cols = result[0].columns;
        const docs = result[0].values.map(row => {
            const obj = {};
            cols.forEach((col, i) => obj[col] = row[i]);
            obj.url = `/uploads/${obj.filename}`;
            // Friendly uploader role label
            const roleLabels = { MAIN_ADMIN: 'Administrator', CHAIR: 'Chair', CO_CHAIR: 'Co-Chair', PROJECT_MANAGER: 'Project Manager', EVENT_MANAGER: 'Event Manager' };
            obj.uploader_label = roleLabels[obj.uploader_role] || obj.uploader_role;
            return obj;
        });
        res.json(docs);
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// DELETE /api/documents/:id — remove file (admin or uploader)
router.delete('/:id', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const result = db.exec("SELECT * FROM uploaded_documents WHERE id = ?", [req.params.id]);
        if (result.length === 0 || result[0].values.length === 0) {
            return res.status(404).json({ error: 'Document not found' });
        }
        const cols = result[0].columns;
        const doc = {};
        cols.forEach((col, i) => doc[col] = result[0].values[0][i]);

        const role = req.user.system_role;
        if (doc.uploader_id !== req.user.id && role !== 'MAIN_ADMIN') {
            return res.status(403).json({ error: 'Only the uploader or admin can delete' });
        }

        // Delete file
        const filePath = path.join(UPLOADS_DIR, doc.filename);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

        db.run("DELETE FROM uploaded_documents WHERE id = ?", [req.params.id]);
        saveDb();
        res.json({ message: 'Document deleted' });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
