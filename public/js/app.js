// ═══════════════════════════════════════════
// PAPERLESS COP v3.0 — Core Application Logic
// Multi-Committee Professional Architecture
// ═══════════════════════════════════════════

const API = {
    base: '',

    getHeaders() {
        const token = localStorage.getItem('cop_token');
        return {
            'Content-Type': 'application/json',
            ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        };
    },

    async get(path) {
        const res = await fetch(`${this.base}${path}`, { headers: this.getHeaders() });
        if (res.status === 401) { Auth.logout(); return null; }
        return res.json();
    },

    async post(path, body) {
        const res = await fetch(`${this.base}${path}`, {
            method: 'POST', headers: this.getHeaders(), body: JSON.stringify(body)
        });
        if (res.status === 401) { Auth.logout(); return null; }
        return res.json();
    },

    async put(path, body) {
        const res = await fetch(`${this.base}${path}`, {
            method: 'PUT', headers: this.getHeaders(), body: JSON.stringify(body)
        });
        if (res.status === 401) { Auth.logout(); return null; }
        return res.json();
    },

    async patch(path, body) {
        const res = await fetch(`${this.base}${path}`, {
            method: 'PATCH', headers: this.getHeaders(), body: JSON.stringify(body)
        });
        if (res.status === 401) { Auth.logout(); return null; }
        return res.json();
    },

    async del(path) {
        const res = await fetch(`${this.base}${path}`, {
            method: 'DELETE', headers: this.getHeaders()
        });
        if (res.status === 401) { Auth.logout(); return null; }
        return res.json();
    },
};

// ═══ AUTH ═══
const Auth = {
    getUser() {
        const data = localStorage.getItem('cop_user');
        return data ? JSON.parse(data) : null;
    },

    getToken() {
        return localStorage.getItem('cop_token');
    },

    setSession(token, user) {
        localStorage.setItem('cop_token', token);
        localStorage.setItem('cop_user', JSON.stringify(user));
    },

    logout() {
        localStorage.removeItem('cop_token');
        localStorage.removeItem('cop_user');
        window.location.href = '/';
    },

    isLoggedIn() {
        return !!this.getToken();
    },

    isSecretariat() {
        const user = this.getUser();
        return user && (user.system_role === 'MAIN_ADMIN' || user.role === 'secretariat');
    },

    isChair() {
        const user = this.getUser();
        return user && (user.system_role === 'CHAIR' || user.system_role === 'CO_CHAIR');
    },

    isManager() {
        const user = this.getUser();
        return user && ['PROJECT_MANAGER', 'EVENT_MANAGER', 'MEDIA', 'HR_RESEARCHER'].includes(user.system_role);
    },

    isBlocLeader() {
        const user = this.getUser();
        return user && (user.is_bloc_leader || user.system_role === 'MAIN_ADMIN' || user.system_role === 'CHAIR' || user.role === 'secretariat');
    },

    requireAuth() {
        if (!this.isLoggedIn()) {
            window.location.href = '/';
            return false;
        }
        return true;
    },

    getDashboard() {
        const user = this.getUser();
        if (!user) return '/';
        switch (user.system_role) {
            case 'MAIN_ADMIN': return '/secretariat';
            case 'CHAIR':
            case 'CO_CHAIR': return '/chair';
            case 'PROJECT_MANAGER':
            case 'EVENT_MANAGER':
            case 'MEDIA':
            case 'HR_RESEARCHER': return '/manager';
            default: return '/delegate';
        }
    },

    getCommittee() {
        const user = this.getUser();
        return user ? (user.assigned_committee || user.committee) : null;
    },
};

// ═══ TABS ═══
function initTabs() {
    const tabBtns = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');

    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            if (btn.classList.contains('locked')) return; // Phase-locked
            const target = btn.dataset.tab;

            tabBtns.forEach(b => b.classList.remove('active'));
            tabContents.forEach(c => c.classList.remove('active'));

            btn.classList.add('active');
            const panel = document.getElementById(`tab-${target}`);
            if (panel) panel.classList.add('active');

            window.dispatchEvent(new CustomEvent('tabChange', { detail: { tab: target } }));
        });
    });
}

// ═══ TOASTS ═══
function showToast(message, type = 'success') {
    let container = document.querySelector('.toast-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'toast-container';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(100px)';
        toast.style.transition = 'all 0.3s ease';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

// ═══ CARBON COUNTER ═══
async function updateCarbonCounter() {
    try {
        const data = await API.get('/api/carbon-savings');
        if (!data) return;
        const el = document.getElementById('carbon-sheets');
        if (el) animateNumber(el, data.sheets_saved);
        const co2 = document.getElementById('carbon-co2');
        if (co2) co2.textContent = data.co2_saved_kg;
        const trees = document.getElementById('carbon-trees');
        if (trees) trees.textContent = data.trees_equivalent;
        const energy = document.getElementById('energy-cost');
        if (energy) energy.textContent = `${data.digital_energy_cost_kg || 0} kg CO₂`;
    } catch (err) { }
}

function animateNumber(el, target) {
    const current = parseInt(el.textContent) || 0;
    const diff = target - current;
    const steps = 30;
    const increment = diff / steps;
    let step = 0;
    const timer = setInterval(() => {
        step++;
        el.textContent = Math.round(current + increment * step);
        if (step >= steps) { el.textContent = target; clearInterval(timer); }
    }, 30);
}

// ═══ HEADER ═══
function initHeader() {
    const user = Auth.getUser();
    if (!user) return;

    const flag = document.getElementById('header-flag');
    const country = document.getElementById('header-country');
    const role = document.getElementById('header-role');
    const logoutBtn = document.getElementById('btn-logout');

    if (flag) flag.textContent = user.flag_emoji || '🌐';
    if (country) country.textContent = user.name;

    const roleLabel = {
        'MAIN_ADMIN': 'Administrator',
        'CHAIR': `Chair — ${user.assigned_committee || ''}`,
        'CO_CHAIR': `Co-Chair — ${user.assigned_committee || ''}`,
        'PROJECT_MANAGER': 'Project Manager',
        'EVENT_MANAGER': 'Event Manager',
        'MEDIA': 'Media Team',
        'HR_RESEARCHER': 'HR / Researcher',
        'delegate': `${user.bloc || ''} Delegate`,
    };
    if (role) role.textContent = roleLabel[user.system_role] || `${user.bloc || ''} Delegate`;
    if (logoutBtn) logoutBtn.addEventListener('click', () => Auth.logout());
}

// ═══ BROADCAST BANNER ═══
let lastBroadcastId = 0;
async function loadBroadcasts() {
    try {
        const broadcasts = await API.get('/api/broadcast');
        if (!broadcasts || broadcasts.length === 0) {
            const banner = document.getElementById('broadcast-banner');
            if (banner) banner.classList.add('hidden');
            return;
        }

        const latest = broadcasts[0];
        if (latest.id !== lastBroadcastId) {
            lastBroadcastId = latest.id;
            const banner = document.getElementById('broadcast-banner');
            const text = document.getElementById('broadcast-text');
            if (banner && text) {
                text.textContent = `📢 ${latest.message}`;
                banner.classList.remove('hidden');
                banner.classList.add('active');
            }
        }
    } catch (err) { }
}

// Start broadcast polling on all dashboards
if (document.getElementById('broadcast-banner')) {
    setInterval(loadBroadcasts, 5000);
    loadBroadcasts();
}

// ═══ MARKDOWN PARSER ═══
function renderMarkdown(text) {
    if (!text) return '';
    return text
        .replace(/^### (.+)$/gm, '<h3>$1</h3>')
        .replace(/^## (.+)$/gm, '<h2>$1</h2>')
        .replace(/^# (.+)$/gm, '<h1>$1</h1>')
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.+?)\*/g, '<em>$1</em>')
        .replace(/^- (.+)$/gm, '<li>$1</li>')
        .replace(/(<li>.*<\/li>\n?)+/g, '<ul>$&</ul>')
        .replace(/\n\n/g, '</p><p>')
        .replace(/\n/g, '<br>');
}

// ═══ TIME ═══
function timeAgo(dateStr) {
    const date = new Date(dateStr);
    const now = new Date();
    const diff = Math.floor((now - date) / 1000);
    if (diff < 60) return 'just now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return date.toLocaleDateString();
}

function formatTime(dateStr) {
    const date = new Date(dateStr);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// ═══ MODAL ═══
function openModal(id) {
    const overlay = document.getElementById(id);
    if (overlay) overlay.classList.add('active');
}

function closeModal(id) {
    const overlay = document.getElementById(id);
    if (overlay) overlay.classList.remove('active');
}

document.addEventListener('click', (e) => {
    if (e.target.classList.contains('modal-overlay')) {
        e.target.classList.remove('active');
    }
});

// ═══ TIMER FORMATTING ═══
function formatTimer(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
}
