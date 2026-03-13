const express = require('express');
const router = express.Router();
const { getDb } = require('../db/schema');
const { authMiddleware, secretariatOnly } = require('../middleware/auth');

// GET /api/export/declaration/:resId — Generate Final Declaration HTML
router.get('/declaration/:resId', authMiddleware, secretariatOnly, async (req, res) => {
    try {
        const db = await getDb();

        // Get resolution
        const resResult = db.exec(`
      SELECT r.*, c.name as author_name, c.flag_emoji
      FROM resolutions r
      JOIN countries c ON r.author_id = c.id
      WHERE r.id = ?
    `, [req.params.resId]);
        if (resResult.length === 0 || resResult[0].values.length === 0) {
            return res.status(404).json({ error: 'Resolution not found' });
        }
        const cols = resResult[0].columns;
        const row = resResult[0].values[0];
        const resolution = {};
        cols.forEach((col, i) => resolution[col] = row[i]);

        // Get votes
        const votesResult = db.exec(`
      SELECT v.*, c.name as country_name, c.flag_emoji, c.bloc
      FROM votes v
      JOIN countries c ON v.country_id = c.id
      WHERE v.resolution_id = ?
      ORDER BY c.name ASC
    `, [req.params.resId]);
        let votes = [];
        if (votesResult.length > 0) {
            const vCols = votesResult[0].columns;
            votes = votesResult[0].values.map(r => {
                const obj = {};
                vCols.forEach((col, i) => obj[col] = r[i]);
                return obj;
            });
        }

        // Get all countries for signatures
        const countriesResult = db.exec("SELECT name, flag_emoji, bloc FROM countries WHERE role = 'delegate' ORDER BY name");
        let countries = [];
        if (countriesResult.length > 0) {
            const cCols = countriesResult[0].columns;
            countries = countriesResult[0].values.map(r => {
                const obj = {};
                cCols.forEach((col, i) => obj[col] = r[i]);
                return obj;
            });
        }

        const objections = votes.filter(v => v.vote === 'objection');
        const consensusVotes = votes.filter(v => v.vote === 'consensus');
        const now = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

        // Render resolution content with basic markdown
        const renderedContent = resolution.content
            .replace(/^### (.+)$/gm, '<h3>$1</h3>')
            .replace(/^## (.+)$/gm, '<h2>$1</h2>')
            .replace(/^# (.+)$/gm, '<h1 style="font-size:1.3em;border-bottom:2px solid #2a5a3f;padding-bottom:8px;">$1</h1>')
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/\*(.+?)\*/g, '<em>$1</em>')
            .replace(/^- (.+)$/gm, '<li>$1</li>')
            .replace(/\n\n/g, '</p><p>')
            .replace(/\n/g, '<br>');

        const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Final Declaration — ${resolution.title}</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;600;700;800&display=swap');
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family:'Inter',sans-serif; background:#0a1612; color:#e8f5ec; padding:40px 20px; }
  .doc { max-width:800px; margin:0 auto; background:rgba(15,35,24,0.8); border:1px solid rgba(82,184,122,0.2);
         border-radius:16px; padding:48px; box-shadow:0 8px 32px rgba(0,0,0,0.5); }
  .header { text-align:center; border-bottom:2px solid rgba(82,184,122,0.3); padding-bottom:24px; margin-bottom:32px; }
  .header h1 { font-size:1.8em; background:linear-gradient(135deg,#7dd3a0,#52b87a,#fbbf24);
               -webkit-background-clip:text; -webkit-text-fill-color:transparent; }
  .header .subtitle { color:#9cb8a8; font-size:0.85em; margin-top:8px; }
  .header .date { color:#5f8472; font-size:0.75em; margin-top:4px; }
  .section { margin-bottom:32px; }
  .section-title { font-size:1.1em; font-weight:700; color:#52b87a; border-bottom:1px solid rgba(82,184,122,0.2);
                   padding-bottom:8px; margin-bottom:16px; text-transform:uppercase; letter-spacing:0.05em; }
  .content { line-height:1.8; font-size:0.95em; color:#b5e8c8; }
  .content p { margin-bottom:12px; }
  .objection { background:rgba(239,68,68,0.08); border:1px solid rgba(239,68,68,0.2); border-radius:8px;
               padding:12px 16px; margin-bottom:8px; }
  .objection .country { font-weight:700; color:#f87171; }
  .objection .category { display:inline-block; background:rgba(239,68,68,0.15); color:#fca5a5;
                         padding:2px 8px; border-radius:12px; font-size:0.7em; font-weight:600; margin-left:8px; }
  .objection .reason { color:#9cb8a8; font-size:0.85em; margin-top:4px; }
  .sig-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(200px,1fr)); gap:8px; }
  .sig { padding:8px 12px; background:rgba(42,90,63,0.15); border:1px solid rgba(82,184,122,0.15);
         border-radius:8px; font-size:0.8em; }
  .sig .name { font-weight:600; }
  .sig .bloc { color:#5f8472; font-size:0.75em; }
  .footer { text-align:center; margin-top:40px; padding-top:24px; border-top:1px solid rgba(82,184,122,0.2);
            color:#5f8472; font-size:0.75em; }
  .status-badge { display:inline-block; padding:4px 16px; border-radius:20px; font-weight:700;
                  font-size:0.8em; text-transform:uppercase; letter-spacing:0.1em; }
  .status-adopted { background:rgba(82,184,122,0.15); color:#7dd3a0; border:1px solid rgba(82,184,122,0.3); }
  .status-objected { background:rgba(245,158,11,0.15); color:#fcd34d; border:1px solid rgba(245,158,11,0.3); }
  @media print { body { background:white; color:#111; } .doc { box-shadow:none; border:1px solid #ccc; background:white; }
    .content { color:#333; } .section-title { color:#1d3d2c; } }
</style>
</head>
<body>
<div class="doc">
  <div class="header">
    <div style="font-size:2em;margin-bottom:8px;">🌿</div>
    <h1>${resolution.title}</h1>
    <div class="subtitle">Model COP — IT Innovations for Global Climate Diplomacy</div>
    <div class="date">${now} • Version ${resolution.version}</div>
    <div style="margin-top:12px;">
      <span class="status-badge ${objections.length === 0 ? 'status-adopted' : 'status-objected'}">
        ${objections.length === 0 ? '✅ Adopted by Consensus' : '⚠️ Adopted with Objections'}
      </span>
    </div>
  </div>

  <div class="section">
    <div class="section-title">📜 Resolution Text</div>
    <div class="content"><p>${renderedContent}</p></div>
  </div>

  <div class="section">
    <div class="section-title">🗳️ Voting Record (${consensusVotes.length} Consensus / ${objections.length} Objections)</div>
    ${objections.length > 0 ? `
      <div style="margin-bottom:16px;">
        <strong style="color:#f87171;">Record of Objections:</strong>
      </div>
      ${objections.map(o => `
        <div class="objection">
          <span class="country">${o.flag_emoji} ${o.country_name}</span>
          <span class="category">${o.objection_category || 'General'}</span>
          <span style="color:#5f8472;font-size:0.8em;margin-left:8px;">${o.bloc || ''}</span>
          <div class="reason">${o.objection_reason || 'No reason provided'}</div>
        </div>
      `).join('')}
    ` : '<p style="color:#7dd3a0;">No objections recorded. Resolution adopted by full consensus.</p>'}
  </div>

  <div class="section">
    <div class="section-title">✍️ Signatures of Participating Nations (${countries.length})</div>
    <div class="sig-grid">
      ${countries.map(c => `
        <div class="sig">
          <div class="name">${c.flag_emoji} ${c.name}</div>
          <div class="bloc">${c.bloc || 'Independent'}</div>
        </div>
      `).join('')}
    </div>
  </div>

  <div class="footer">
    🌿 Paperless COP Platform — Zero Paper, 100% Digital<br>
    Generated on ${now} • This document is the official digital record
  </div>
</div>
</body>
</html>`;

        res.setHeader('Content-Type', 'text/html');
        res.send(html);
    } catch (err) {
        console.error('Export error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
