const jwt = require('jsonwebtoken');

const JWT_SECRET = 'cop-platform-secret-key-2024';

// ═══════════════════════════════════════════
// PERMISSION CONSTANTS
// ═══════════════════════════════════════════
const PERMISSIONS = {
    SPEAKERS_MANAGE: 'speakers:manage',
    SPEAKERS_TIMER: 'speakers:timer',
    GAVEL: 'gavel',
    AMENDMENTS_REVIEW: 'amendments:review',
    AMENDMENTS_SUBMIT: 'amendments:submit',
    RESOLUTIONS_CREATE: 'resolutions:create',
    VOTING_TOGGLE: 'voting:toggle',
    PHASE_CONTROL: 'phase:control',
    AWARDS_MANAGE: 'awards:manage',
    ROADMAP_MANAGE: 'roadmap:manage',
    BROADCAST: 'broadcast',
    SUPPORT_VIEW: 'support:view',
    MEDIA_POST: 'media:post',
    STATISTICS: 'statistics',
    EXPORT: 'export',
    ALL_COMMITTEES: 'committees:all',
    CHAT: 'chat',
    VOTE: 'vote',
    FEEDBACK: 'feedback',
    APPLICATIONS_MANAGE: 'applications:manage',
    DOCUMENTS_UPLOAD: 'documents:upload',
};

// ═══════════════════════════════════════════
// ROLE → PERMISSIONS MAP
// ═══════════════════════════════════════════
const ROLE_PERMISSIONS = {
    MAIN_ADMIN: ['*'], // wildcard = all permissions
    PROJECT_MANAGER: [
        PERMISSIONS.AWARDS_MANAGE, PERMISSIONS.ROADMAP_MANAGE,
        PERMISSIONS.BROADCAST, PERMISSIONS.ALL_COMMITTEES,
        PERMISSIONS.STATISTICS, PERMISSIONS.CHAT,
        PERMISSIONS.APPLICATIONS_MANAGE, PERMISSIONS.SUPPORT_VIEW,
    ],
    EVENT_MANAGER: [
        PERMISSIONS.BROADCAST, PERMISSIONS.SUPPORT_VIEW,
        PERMISSIONS.ALL_COMMITTEES, PERMISSIONS.CHAT,
        PERMISSIONS.APPLICATIONS_MANAGE, PERMISSIONS.DOCUMENTS_UPLOAD,
        PERMISSIONS.STATISTICS,
    ],
    CHAIR: [
        PERMISSIONS.SPEAKERS_MANAGE, PERMISSIONS.SPEAKERS_TIMER,
        PERMISSIONS.GAVEL, PERMISSIONS.AMENDMENTS_REVIEW,
        PERMISSIONS.VOTING_TOGGLE, PERMISSIONS.RESOLUTIONS_CREATE,
        PERMISSIONS.EXPORT, PERMISSIONS.CHAT,
        PERMISSIONS.DOCUMENTS_UPLOAD,
    ],
    CO_CHAIR: [
        PERMISSIONS.SPEAKERS_MANAGE, PERMISSIONS.SPEAKERS_TIMER,
        PERMISSIONS.GAVEL, PERMISSIONS.AMENDMENTS_REVIEW, PERMISSIONS.CHAT,
        PERMISSIONS.DOCUMENTS_UPLOAD, PERMISSIONS.RESOLUTIONS_CREATE,
        PERMISSIONS.VOTING_TOGGLE
    ],
    MEDIA: [
        PERMISSIONS.MEDIA_POST, PERMISSIONS.ALL_COMMITTEES, PERMISSIONS.CHAT,
    ],
    HR_RESEARCHER: [
        PERMISSIONS.STATISTICS, PERMISSIONS.ALL_COMMITTEES,
        PERMISSIONS.APPLICATIONS_MANAGE,
    ],
    delegate: [
        PERMISSIONS.RESOLUTIONS_CREATE, PERMISSIONS.CHAT,
        PERMISSIONS.VOTE, PERMISSIONS.FEEDBACK,
        PERMISSIONS.AMENDMENTS_SUBMIT,
    ],
};

// ═══════════════════════════════════════════
// HELPER: Check if a role has a permission
// ═══════════════════════════════════════════
function roleHasPermission(systemRole, permission) {
    const perms = ROLE_PERMISSIONS[systemRole];
    if (!perms) return false;
    if (perms.includes('*')) return true;
    return perms.includes(permission);
}

// ═══════════════════════════════════════════
// MIDDLEWARE: Authenticate via JWT
// ═══════════════════════════════════════════
function authMiddleware(req, res, next) {
    const authHeader = req.headers.authorization;
    let token = null;

    if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.split(' ')[1];
    } else if (req.query && req.query.token) {
        token = req.query.token;
    }

    if (!token) {
        return res.status(401).json({ error: 'Authentication required' });
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;
        next();
    } catch (err) {
        return res.status(401).json({ error: 'Invalid or expired token' });
    }
}

// ═══════════════════════════════════════════
// MIDDLEWARE: Require specific permission
// ═══════════════════════════════════════════
function requirePermission(...permissions) {
    return (req, res, next) => {
        const role = req.user.system_role || req.user.role;
        const hasAll = permissions.every(p => roleHasPermission(role, p));
        if (!hasAll) {
            return res.status(403).json({
                error: `Requires permission: ${permissions.join(', ')}`,
                your_role: role,
            });
        }
        next();
    };
}

// ═══════════════════════════════════════════
// MIDDLEWARE: Scope to user's committee
// Adds req.committeeScope — the committee to filter by
// If user has ALL_COMMITTEES, allows ?committee= query override
// ═══════════════════════════════════════════
function requireCommittee() {
    return (req, res, next) => {
        const role = req.user.system_role || req.user.role;
        const hasAll = roleHasPermission(role, PERMISSIONS.ALL_COMMITTEES);

        if (hasAll) {
            // Admin/PM/EM can see all, optionally filter
            req.committeeScope = req.query.committee || req.body?.committee_id || null;
        } else {
            // Committee-scoped: use assigned_committee or committee
            const userCommittee = req.user.assigned_committee || req.user.committee;
            if (!userCommittee) {
                return res.status(403).json({ error: 'No committee assigned' });
            }
            req.committeeScope = userCommittee;
        }
        next();
    };
}

// ═══════════════════════════════════════════
// LEGACY MIDDLEWARE (backward compat)
// ═══════════════════════════════════════════
function secretariatOnly(req, res, next) {
    const role = req.user.system_role || req.user.role;
    if (role !== 'MAIN_ADMIN' && role !== 'secretariat') {
        return res.status(403).json({ error: 'Admin access only' });
    }
    next();
}

function blocLeaderOnly(req, res, next) {
    const role = req.user.system_role || req.user.role;
    if (role === 'MAIN_ADMIN' || role === 'secretariat' || role === 'CHAIR') {
        return next();
    }
    if (req.user.is_bloc_leader) return next();
    if (roleHasPermission(role, PERMISSIONS.RESOLUTIONS_CREATE)) return next();
    return res.status(403).json({ error: 'Bloc leaders, chairs, and admins only' });
}

// ═══════════════════════════════════════════
// HELPER: Get dashboard URL for a role
// ═══════════════════════════════════════════
function getDashboardForRole(systemRole) {
    switch (systemRole) {
        case 'MAIN_ADMIN': return '/secretariat';
        case 'CHAIR':
        case 'CO_CHAIR': return '/chair';
        case 'PROJECT_MANAGER':
        case 'EVENT_MANAGER': return '/manager';
        case 'MEDIA': return '/manager';
        case 'HR_RESEARCHER': return '/manager';
        default: return '/delegate';
    }
}

module.exports = {
    authMiddleware,
    secretariatOnly,
    blocLeaderOnly,
    requirePermission,
    requireCommittee,
    roleHasPermission,
    getDashboardForRole,
    PERMISSIONS,
    ROLE_PERMISSIONS,
    JWT_SECRET,
};
