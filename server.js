const express = require('express');
const path = require('path');
const { initializeDatabase, getDb, saveDb, COMMITTEES } = require('./db/schema');
const { authMiddleware, requirePermission, PERMISSIONS } = require('./middleware/auth');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ═══ ROUTES ═══
app.use('/api/auth', require('./routes/auth'));
app.use('/api/speakers', require('./routes/speakers'));
app.use('/api/chat', require('./routes/chat'));
app.use('/api/resolutions', require('./routes/resolutions'));
app.use('/api/voting', require('./routes/voting'));
app.use('/api/documents', require('./routes/documents'));
app.use('/api/awards', require('./routes/awards'));
app.use('/api/roadmap', require('./routes/roadmap'));
app.use('/api/amendments', require('./routes/amendments'));
app.use('/api/feedback', require('./routes/feedback'));
app.use('/api/phase', require('./routes/phase'));
app.use('/api/export', require('./routes/export'));
app.use('/api/support', require('./routes/support'));
app.use('/api/broadcast', require('./routes/broadcast'));
app.use('/api/media', require('./routes/media'));
app.use('/api/statistics', require('./routes/statistics'));
app.use('/api/applications', require('./routes/applications'));
app.use('/api/site-content', require('./routes/site-content'));
app.use('/api/coalitions', require('./routes/coalitions'));

// ═══ PAGE ROUTES ═══
app.get('/delegate', (req, res) => res.sendFile(path.join(__dirname, 'public', 'delegate.html')));
app.get('/secretariat', (req, res) => res.sendFile(path.join(__dirname, 'public', 'secretariat.html')));
app.get('/chair', (req, res) => res.sendFile(path.join(__dirname, 'public', 'chair.html')));
app.get('/manager', (req, res) => res.sendFile(path.join(__dirname, 'public', 'manager.html')));
app.get('/apply', (req, res) => res.sendFile(path.join(__dirname, 'public', 'apply.html')));
app.get('/login', (req, res) => res.sendFile(path.join(__dirname, 'public', 'login.html')));
app.get('/admin-content', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin-content.html')));

// ═══ PUBLIC: Contact Us form (no auth) ═══
app.post('/api/contact', async (req, res) => {
    try {
        const { full_name, email, phone, telegram, message } = req.body;
        if (!full_name || !email || !message) {
            return res.status(400).json({ error: 'Name, email and message are required' });
        }
        if (telegram && !telegram.startsWith('@')) {
            return res.status(400).json({ error: 'Telegram username must start with @' });
        }
        const db = await getDb();
        db.run(
            "INSERT INTO support_tickets (delegate_id, table_number, category, description) VALUES (?, ?, ?, ?)",
            [1, '', 'Contact Form',
                `📬 CONTACT FORM\nName: ${full_name}\nEmail: ${email}\nPhone: ${phone || 'N/A'}\nTelegram: ${telegram || 'N/A'}\n\n${message}`]
        );
        saveDb();
        res.json({ message: 'Message sent! We will get back to you soon.' });
    } catch (err) {
        console.error('Contact form error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// ═══ API: Committees list (public) ═══
app.get('/api/committees', (req, res) => {
    res.json(COMMITTEES.map((name, i) => ({
        id: `C${i + 1}`,
        name,
        descriptions: {
            'Global Warming': 'Emissions, sea level rise, temperature targets',
            'Water Issues': 'Scarcity, river management, clean water access',
            'Deforestation': 'Timber, biodiversity, reforestation',
            'Air Pollution': 'Smog, clean energy transition, emissions standards',
            'Soil Pollution': 'Agriculture, mining waste, land degradation',
        }[name] || '',
    })));
});

// ═══ 1.5°C TEMPERATURE PROJECTION ═══
app.get('/api/temperature', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        const resolutions = db.exec("SELECT tags, status FROM resolutions");
        let baseTemp = 2.7;
        if (resolutions.length > 0) {
            for (const row of resolutions[0].values) {
                const tags = (row[0] || '').toLowerCase();
                const status = row[1];
                if (status === 'adopted') {
                    if (tags.includes('warming') || tags.includes('mitigation')) baseTemp -= 0.15;
                    if (tags.includes('renewable') || tags.includes('energy')) baseTemp -= 0.1;
                    if (tags.includes('net-zero')) baseTemp -= 0.2;
                    if (tags.includes('water') || tags.includes('forest')) baseTemp -= 0.08;
                    if (tags.includes('pollution') || tags.includes('soil')) baseTemp -= 0.05;
                }
            }
        }
        baseTemp = Math.max(1.5, Math.min(3.5, baseTemp));
        const status = baseTemp <= 1.8 ? 'on_track' : baseTemp <= 2.2 ? 'needs_work' : 'off_track';
        res.json({ projection: parseFloat(baseTemp.toFixed(2)), status });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// ═══ CARBON SAVINGS ═══
app.get('/api/carbon-savings', authMiddleware, async (req, res) => {
    try {
        const db = await getDb();
        let totalChars = 0;
        const msgs = db.exec("SELECT COALESCE(SUM(LENGTH(content)), 0) FROM messages");
        totalChars += msgs[0].values[0][0];
        const resContent = db.exec("SELECT COALESCE(SUM(LENGTH(content)), 0) FROM resolutions");
        totalChars += resContent[0].values[0][0];
        const broadcasts = db.exec("SELECT COALESCE(SUM(LENGTH(message)), 0) FROM broadcasts");
        totalChars += broadcasts[0].values[0][0];
        const sheets = Math.ceil(totalChars / 2500) + 5;
        const co2Gross = sheets * 0.005;
        const uptimeHours = process.uptime() / 3600;
        const requestCount = db.exec("SELECT COUNT(*) FROM messages")[0].values[0][0] +
            db.exec("SELECT COUNT(*) FROM resolutions")[0].values[0][0];
        const energyCostKg = parseFloat((uptimeHours * 0.05 + requestCount * 0.000001).toFixed(4));
        const co2Net = parseFloat(Math.max(0, co2Gross - energyCostKg).toFixed(4));
        res.json({
            sheets_saved: sheets,
            co2_saved_kg: co2Net,
            co2_gross_kg: parseFloat(co2Gross.toFixed(4)),
            digital_energy_cost_kg: energyCostKg,
            trees_equivalent: parseFloat((co2Net / 14).toFixed(4)),
        });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// ═══ START ═══
async function start() {
    await initializeDatabase();
    app.listen(PORT, () => {
        console.log(`
    🌿 ═══════════════════════════════════════════════
       MODEL OF COP v4.0 — by Eco-Union
       IT Innovations for Global Climate Diplomacy
       Muhammad al-Khwarizmi Specialized IT School
       ─────────────────────────────────────────────
       🌐 Landing:     http://localhost:${PORT}
       📝 Apply:       http://localhost:${PORT}/apply
       👤 Delegate:    http://localhost:${PORT}/delegate
       🪑 Chair:       http://localhost:${PORT}/chair
       📋 Manager:     http://localhost:${PORT}/manager
       🔧 Admin:       http://localhost:${PORT}/secretariat
       ─────────────────────────────────────────────
       Delegate PIN: 1234 | Chair PIN: 2222
       Admin PIN: 0000    | Media PIN: 3333 | HR PIN: 4444
       Committees: ${COMMITTEES.join(', ')}
    🌿 ═══════════════════════════════════════════════`);
    });
}

start();
