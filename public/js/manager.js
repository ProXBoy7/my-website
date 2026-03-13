// ═══════════════════════════════════════════
// MODEL OF COP v4 — Manager Dashboard Logic
// Role-aware: PM, EM, HR, Media
// ═══════════════════════════════════════════

(function () {
  if (!Auth.requireAuth()) return;

  const user = Auth.getUser();
  const role = user.system_role;
  const isAdmin = role === 'MAIN_ADMIN';
  const isPM = role === 'PROJECT_MANAGER';
  const isEM = role === 'EVENT_MANAGER';
  const isHR = role === 'HR_RESEARCHER';
  const isMedia = role === 'MEDIA';

  // Role permissions map (mirrors server-side ROLE_PERMISSIONS)
  const ROLE_TABS = {
    MAIN_ADMIN: ['overview', 'broadcast', 'support', 'media', 'statistics', 'awards', 'applications', 'website'],
    PROJECT_MANAGER: ['overview', 'broadcast', 'support', 'statistics', 'awards', 'applications'],
    EVENT_MANAGER: ['overview', 'broadcast', 'support', 'media', 'applications'],
    HR_RESEARCHER: ['statistics', 'applications'],
    MEDIA: ['media'],
  };

  const allowedTabs = ROLE_TABS[role] || [];

  // Show/hide tabs based on role
  document.querySelectorAll('.tab-btn').forEach(btn => {
    const tab = btn.dataset.tab;
    if (!allowedTabs.includes(tab)) {
      btn.style.display = 'none';
    }
  });

  // Set first allowed tab as active
  const firstAllowed = allowedTabs[0];
  document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
  document.querySelectorAll('.tab-content').forEach(s => s.classList.remove('active'));
  const firstBtn = document.querySelector(`.tab-btn[data-tab="${firstAllowed}"]`);
  const firstSection = document.getElementById(`tab-${firstAllowed}`);
  if (firstBtn) firstBtn.classList.add('active');
  if (firstSection) firstSection.classList.add('active');

  initHeader();
  initTabs();
  loadBroadcasts();

  // Load data based on permissions
  if (allowedTabs.includes('overview')) loadOverview();
  if (allowedTabs.includes('broadcast')) loadBroadcastList();
  if (allowedTabs.includes('support')) loadTickets();
  if (allowedTabs.includes('media')) loadMedia();
  if (allowedTabs.includes('statistics')) loadStatistics();
  if (allowedTabs.includes('awards')) loadAwards();
  if (allowedTabs.includes('applications')) { loadApplications(); loadAppStats(); loadMembers(); }

  // Show Website tab for MAIN_ADMIN
  if (isAdmin) {
    const wbBtn = document.getElementById('tab-btn-website');
    if (wbBtn) wbBtn.style.display = '';
  }

  setInterval(loadBroadcasts, 5000);
  if (allowedTabs.includes('overview')) setInterval(loadOverview, 10000);
  if (allowedTabs.includes('support')) setInterval(loadTickets, 8000);

  const COMMITTEES = ['Global Warming', 'Water Issues', 'Deforestation', 'Air Pollution', 'Soil Pollution'];
  const C_ICONS = { 'Global Warming': '🔥', 'Water Issues': '💧', 'Deforestation': '🌳', 'Air Pollution': '🏭', 'Soil Pollution': '🌾' };

  // ═══ OVERVIEW: 5-Committee Grid ═══
  async function loadOverview() {
    const grid = document.getElementById('committee-grid');
    if (!grid) return;
    try {
      const overview = await API.get('/api/statistics/overview');
      if (!overview || overview.error) {
        grid.innerHTML = '<p class="text-muted">Unable to load overview data.</p>';
        return;
      }

      grid.innerHTML = COMMITTEES.map(c => {
        const data = overview[c] || { delegates: 0, resolutions: 0, speakers: 0, current_speaker: null };
        return `
          <div class="committee-card">
            <div class="committee-card-header">
              <span class="committee-card-icon">${C_ICONS[c] || '🌐'}</span>
              <div>
                <strong style="color:#e8f5ec;font-size:0.9375rem;">${c}</strong>
              </div>
            </div>
            <div class="committee-stats">
              <div class="cstat"><span class="cstat-num">${data.delegates || 0}</span><span class="cstat-label">Delegates</span></div>
              <div class="cstat"><span class="cstat-num">${data.resolutions || 0}</span><span class="cstat-label">Resolutions</span></div>
              <div class="cstat"><span class="cstat-num">${data.speakers || 0}</span><span class="cstat-label">In Queue</span></div>
            </div>
            <div class="current-speaker-badge ${data.current_speaker ? '' : 'muted'}">
              ${data.current_speaker ? `🎙️ ${data.current_speaker}` : 'No active speaker'}
            </div>
          </div>
        `;
      }).join('');
    } catch (err) {
      const grid2 = document.getElementById('committee-grid');
      if (grid2) grid2.innerHTML = '<p class="text-muted">Unable to load overview data.</p>';
    }
  }

  // ═══ BROADCAST ═══
  const sendBroadcastBtn = document.getElementById('btn-send-broadcast');
  if (sendBroadcastBtn) sendBroadcastBtn.addEventListener('click', async () => {
    const msg = document.getElementById('broadcast-input').value.trim();
    const priority = document.getElementById('broadcast-priority').value;
    if (!msg) { showToast('Enter a message', 'error'); return; }
    const result = await API.post('/api/broadcast', { message: msg, priority });
    if (result && !result.error) { showToast('Broadcast sent!', 'success'); document.getElementById('broadcast-input').value = ''; loadBroadcastList(); }
    else showToast(result?.error || 'Failed', 'error');
  });

  async function loadBroadcastList() {
    const list = document.getElementById('broadcast-list');
    if (!list) return;
    const items = await API.get('/api/broadcast');
    if (!items || items.length === 0) { list.innerHTML = '<p class="text-muted">No active broadcasts.</p>'; return; }
    list.innerHTML = items.map(b => `
      <div class="glass-card-static p-md mb-sm flex-between">
        <div><strong style="color:${b.priority === 'urgent' ? '#f87171' : '#fbbf24'};">${b.priority === 'urgent' ? '🚨' : '📢'}</strong> ${esc(b.message)}</div>
        <button class="btn btn-sm btn-danger" onclick="deactivateBroadcast(${b.id})">✕</button>
      </div>
    `).join('');
  }
  window.deactivateBroadcast = async function (id) {
    await API.patch(`/api/broadcast/${id}`, { active: false });
    showToast('Broadcast removed', 'info');
    loadBroadcastList();
  };

  // ═══ SUPPORT TICKETS ═══
  async function loadTickets() {
    const list = document.getElementById('ticket-list');
    const countEl = document.getElementById('ticket-count');
    if (!list) return;
    const tickets = await API.get('/api/support');
    if (!tickets || tickets.error) {
      list.innerHTML = '<p class="text-muted">No access to support tickets.</p>';
      if (countEl) countEl.textContent = '—';
      return;
    }
    if (tickets.length === 0) { list.innerHTML = '<p class="text-muted">No open tickets.</p>'; if (countEl) countEl.textContent = '0 open'; return; }
    const open = tickets.filter(t => t.status === 'open').length;
    if (countEl) countEl.textContent = `${open} open`;
    list.innerHTML = tickets.map(t => `
      <div class="glass-card ticket-card mb-sm">
        <div class="ticket-header">
          <span class="ticket-cat">${t.category} ${t.table_number ? '• Table ' + t.table_number : ''}</span>
          <span class="badge ${t.status === 'open' ? 'badge-amber' : 'badge-green'}">${t.status}</span>
        </div>
        <div class="ticket-body text-secondary" style="font-size:0.8125rem;">${esc(t.description)}</div>
        <div class="text-muted" style="font-size:0.6875rem;">By ${t.delegate_name || 'Unknown'}</div>
        ${t.status === 'open' ? `<div class="ticket-actions mt-sm"><button class="btn btn-sm btn-primary" onclick="resolveTicket(${t.id})">✅ Resolve</button></div>` : ''}
      </div>
    `).join('');
  }
  window.resolveTicket = async function (id) {
    await API.patch(`/api/support/${id}`, { status: 'resolved' });
    showToast('Ticket resolved', 'success');
    loadTickets();
  };

  // ═══ MEDIA ═══
  const newMomentBtn = document.getElementById('btn-new-moment');
  if (newMomentBtn) newMomentBtn.addEventListener('click', () => openModal('modal-moment'));

  const momentForm = document.getElementById('moment-form');
  if (momentForm) momentForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = document.getElementById('moment-title').value.trim();
    const content = document.getElementById('moment-content').value.trim();
    const link = document.getElementById('moment-link').value.trim();
    const result = await API.post('/api/media', { title, content, link });
    if (result && !result.error) { showToast('Moment posted!', 'success'); closeModal('modal-moment'); momentForm.reset(); loadMedia(); }
    else showToast(result?.error || 'Failed', 'error');
  });

  async function loadMedia() {
    const list = document.getElementById('media-list');
    if (!list) return;
    const items = await API.get('/api/media');
    if (!items || items.length === 0) { list.innerHTML = '<p class="text-muted">No key moments.</p>'; return; }
    list.innerHTML = items.map(m => `
      <div class="glass-card media-card mb-sm">
        <h4>${esc(m.title)}</h4>
        <p class="text-secondary" style="font-size:0.8125rem;">${esc(m.content || '')}</p>
        ${m.link ? `<a href="${esc(m.link)}" target="_blank" class="text-accent" style="font-size:0.75rem;">🔗 Link</a>` : ''}
        <div class="text-muted" style="font-size:0.6875rem;margin-top:4px;">${m.author_name || ''}</div>
      </div>
    `).join('');
  }

  // ═══ STATISTICS ═══
  async function loadStatistics() {
    const wrap = document.getElementById('stats-table-wrap');
    if (!wrap) return;
    const stats = await API.get('/api/statistics');
    if (!stats || stats.error || stats.length === 0) { wrap.innerHTML = '<p class="text-muted">No statistics available.</p>'; return; }
    wrap.innerHTML = `<div class="stats-table-container"><table class="stats-table">
      <thead><tr><th>Delegate</th><th>Committee</th><th>Speeches</th><th>Amendments</th><th>Sustains</th><th>Attendance</th></tr></thead>
      <tbody>${stats.map(s => `<tr>
        <td>${s.flag_emoji || ''} ${esc(s.name)}</td><td>${s.assigned_committee || ''}</td>
        <td>${s.total_speeches || 0}</td><td>${s.total_amendments || 0}</td>
        <td>${s.total_sustains || 0}</td><td>${s.first_login ? '✅' : '—'}</td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  // ═══ AWARDS ═══
  let awardEligibleUsersMgr = [];

  async function prepareAwardFormMgr() {
    try {
      awardEligibleUsersMgr = await API.get('/api/auth/users');
      updateAwardWinnersMgr();
    } catch (e) { }
  }

  function updateAwardWinnersMgr() {
    const committee = document.getElementById('award-committee-mgr').value;
    const role = document.getElementById('award-role-mgr').value;
    const select = document.getElementById('award-winner-mgr');
    const nameInput = document.getElementById('award-name-mgr');
    const categoryGroup = document.getElementById('award-category-group-mgr');
    const winnerLabel = document.getElementById('award-winner-label-mgr');

    if (role === 'chair') {
      if (categoryGroup) categoryGroup.style.display = 'none';
      if (winnerLabel) winnerLabel.textContent = 'Chair / Co-Chair *';
    } else {
      if (categoryGroup) categoryGroup.style.display = 'block';
      if (winnerLabel) winnerLabel.textContent = 'Winner Country *';
    }
    if (nameInput) nameInput.value = '';

    select.innerHTML = '<option value="">— Select Winner —</option>';
    if (!committee || !role) return;

    const filtered = awardEligibleUsersMgr.filter(u => {
      const uCommittee = u.assigned_committee || u.committee;
      if (uCommittee !== committee) return false;

      if (role === 'chair') {
        return ['CHAIR', 'CO_CHAIR'].includes(u.system_role);
      } else {
        return u.role === 'delegate' && !['CHAIR', 'CO_CHAIR'].includes(u.system_role);
      }
    });

    filtered.forEach(u => {
      const opt = document.createElement('option');
      opt.value = u.id;
      opt.dataset.fullname = u.full_name || u.name;
      opt.textContent = `${role === 'delegate' ? u.name : (u.system_role === 'CO_CHAIR' ? 'Co-Chair' : 'Chair')} — ${u.full_name || u.name}`;
      select.appendChild(opt);
    });
  }

  const awardCommMgr = document.getElementById('award-committee-mgr');
  if (awardCommMgr) awardCommMgr.addEventListener('change', updateAwardWinnersMgr);
  const awardRoleMgr = document.getElementById('award-role-mgr');
  if (awardRoleMgr) awardRoleMgr.addEventListener('change', updateAwardWinnersMgr);
  const awardWinnerSelectMgr = document.getElementById('award-winner-mgr');
  if (awardWinnerSelectMgr) {
    awardWinnerSelectMgr.addEventListener('change', (e) => {
      const nameInput = document.getElementById('award-name-mgr');
      const opt = e.target.options[e.target.selectedIndex];
      if (nameInput && opt && opt.dataset.fullname) {
        nameInput.value = opt.dataset.fullname;
      } else if (nameInput) {
        nameInput.value = '';
      }
    });
  }

  const newAwardBtn = document.getElementById('btn-new-award-mgr');
  if (newAwardBtn) newAwardBtn.addEventListener('click', async () => {
    openModal('modal-award-mgr');
    prepareAwardFormMgr();
  });

  const awardFormMgr = document.getElementById('award-form-mgr');
  if (awardFormMgr) awardFormMgr.addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData();
    const role = document.getElementById('award-role-mgr').value;
    if (role === 'delegate') {
      formData.append('category', document.getElementById('award-cat-mgr').value);
    } else {
      formData.append('category', 'Best Chair');
    }
    formData.append('committee', document.getElementById('award-committee-mgr').value);

    const winnerId = document.getElementById('award-winner-mgr').value;
    if (winnerId) formData.append('winner_country_id', winnerId);

    const nameValue = document.getElementById('award-name-mgr').value;
    if (nameValue) formData.append('winner_name', nameValue);

    const notes = document.getElementById('award-notes-mgr').value.trim();
    if (notes) formData.append('notes', notes);

    const fileInput = document.getElementById('award-certificate-mgr');
    if (fileInput.files[0]) {
      formData.append('certificate', fileInput.files[0]);
    }

    try {
      const response = await fetch('/api/awards', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${Auth.getToken()}` },
        body: formData
      });
      const result = await response.json();
      if (response.ok && !result.error) {
        showToast('Award created!', 'success');
        closeModal('modal-award-mgr');
        document.getElementById('award-form-mgr').reset();
        loadAwards();
      } else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error', 'error'); }
  });

  async function loadAwards() {
    const list = document.getElementById('awards-list');
    if (!list) return;
    const awards = await API.get('/api/awards');
    if (!awards || awards.length === 0) { list.innerHTML = '<p class="text-muted">No awards.</p>'; return; }
    list.innerHTML = awards.map(a => `
      <div class="glass-card p-lg mb-sm flex-between">
        <div>
          <strong>🏆 ${esc(a.category)}</strong> 
          <div class="text-secondary" style="font-size:0.875rem;">
            <span style="color:#52b87a;font-weight:bold;">[${esc(a.committee || 'General')}]</span> 
            ${a.winner_country_name ? `${a.flag_emoji || ''} ${a.winner_country_name}` : ''}
            ${a.winner_name ? ` — ${esc(a.winner_name)}` : ''}
          </div>
        </div>
        <div class="flex gap-sm" style="align-items:center;">
          ${a.certificate_url ? `<a href="${a.certificate_url}" target="_blank" class="btn btn-sm btn-secondary">📄 Cert</a>` : ''}
          <span class="badge ${a.announced ? 'badge-green' : 'badge-amber'}">${a.announced ? 'Announced' : 'Hidden'}</span>
        </div>
      </div>
    `).join('');
  }

  // ═══ APPLICATIONS MANAGEMENT ═══
  let currentApps = [];
  let approveAppId = null;
  let approveRoleType = 'delegate';

  async function loadAppStats() {
    try {
      const stats = await API.get('/api/applications/stats');
      if (!stats || stats.error) return;
      document.getElementById('app-count').textContent = `${stats.total} total`;
      document.getElementById('app-capacity-text').textContent = `${stats.approved} / ${stats.capacity}`;
      document.getElementById('app-capacity-bar').style.width = `${(stats.approved / stats.capacity) * 100}%`;
      document.getElementById('app-pending').textContent = stats.pending;
      document.getElementById('app-approved').textContent = stats.approved;

      // Committee seat visualization
      const seatsContainer = document.getElementById('committee-seats');
      if (seatsContainer && stats.committee_counts) {
        const COMMITTEES = ['Global Warming', 'Water Issues', 'Deforestation', 'Air Pollution', 'Soil Pollution'];
        const ICONS = { 'Global Warming': '🔥', 'Water Issues': '💧', 'Deforestation': '🌳', 'Air Pollution': '🏭', 'Soil Pollution': '🌾' };
        seatsContainer.innerHTML = COMMITTEES.map(c => {
          const count = stats.committee_counts[c] || 0;
          const pct = Math.round((count / 25) * 100);
          const remaining = 25 - count;
          return `
            <div class="glass-card-static p-md">
              <div class="flex-between">
                <div style="font-size:0.8125rem;font-weight:600;color:#e8f5ec;">${ICONS[c]} ${c}</div>
                <span class="badge ${remaining < 5 ? 'badge-red' : remaining < 10 ? 'badge-amber' : 'badge-green'}">${remaining} left</span>
              </div>
              <div style="background:rgba(255,255,255,0.07);border-radius:99px;height:6px;margin-top:8px;overflow:hidden;">
                <div style="height:100%;border-radius:99px;background:${remaining < 5 ? '#ef4444' : remaining < 10 ? '#f59e0b' : '#52b87a'};width:${pct}%;transition:width 0.5s;"></div>
              </div>
              <div style="font-size:0.6875rem;color:#5f8472;margin-top:4px;">${count} / 25 delegates</div>
            </div>
          `;
        }).join('');
      }
    } catch (err) { }
  }

  async function loadApplications() {
    const tbody = document.getElementById('app-tbody');
    if (!tbody) return;
    const filter = document.getElementById('app-filter')?.value || '';
    try {
      const apps = await API.get(`/api/applications${filter ? '?status=' + filter : ''}`);
      currentApps = apps || [];
      if (!apps || apps.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-muted" style="text-align:center;padding:24px;">No applications.</td></tr>';
        return;
      }

      tbody.innerHTML = apps.map(a => `
        <tr>
          <td><strong>${esc(a.full_name)}</strong><br><span class="text-muted" style="font-size:0.6875rem;">${esc(a.email)}</span></td>
          <td>${esc(a.grade)}</td>
          <td><span class="badge ${a.role_type === 'chair' ? 'badge-amber' : 'badge-blue'}">${a.role_type}</span></td>
          <td style="font-size:0.75rem;">${esc(a.telegram)}</td>
          <td style="font-size:0.75rem;">${a.attendance_prob}</td>
          <td><span class="badge ${a.status === 'approved' ? 'badge-green' : a.status === 'rejected' ? 'badge-red' : 'badge-amber'}">${a.status}</span></td>
          <td>
            <button class="btn btn-sm btn-secondary" onclick="viewApplication(${a.id})" title="View & Accept/Reject">👁️ View</button>
            ${a.status === 'pending' ? `
              <button class="btn btn-sm btn-primary" onclick="showApproveModal(${a.id})">✅</button>
              <button class="btn btn-sm btn-danger" onclick="rejectApp(${a.id})">✕</button>
            ` : a.status === 'approved' && isAdmin ? `<span class="text-muted" style="font-size:0.6875rem;">PIN: ${a.generated_pin || '—'}</span>` : ''}
          </td>
        </tr>
      `).join('');
    } catch (err) { }
  }

  // View full application details (with Accept/Reject buttons inside)
  window.viewApplication = function (id) {
    const app = currentApps.find(a => a.id === id);
    if (!app) return;

    const prefs = typeof app.committee_prefs === 'object'
      ? app.committee_prefs
      : (() => { try { return JSON.parse(app.committee_prefs || '{}'); } catch (e) { return {}; } })();
    const prefsHtml = Object.entries(prefs).map(([k, v]) =>
      `<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid rgba(82,184,122,0.08);"><span>${k}</span><strong style="color:#52b87a;">${v}</strong></div>`
    ).join('') || '<span class="text-muted">None</span>';

    document.getElementById('app-detail-content').innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div><label class="form-label">Full Name</label><div style="color:#e8f5ec;">${esc(app.full_name)}</div></div>
        <div><label class="form-label">Grade</label><div style="color:#e8f5ec;">${esc(app.grade)}</div></div>
        <div><label class="form-label">Email</label><div style="color:#e8f5ec;">${esc(app.email)}</div></div>
        <div><label class="form-label">Telegram</label><div style="color:#e8f5ec;">${esc(app.telegram)}</div></div>
        <div><label class="form-label">Date of Birth</label><div style="color:#e8f5ec;">${app.dob || '—'}</div></div>
        <div><label class="form-label">Dietary</label><div style="color:#e8f5ec;">${esc(app.dietary || 'None')}</div></div>
        <div><label class="form-label">Role Type</label><div><span class="badge ${app.role_type === 'chair' ? 'badge-amber' : 'badge-blue'}">${app.role_type}</span></div></div>
        <div><label class="form-label">Attendance</label><div style="color:#e8f5ec;">${app.attendance_prob || '—'}</div></div>
        <div><label class="form-label">In Tashkent?</label><div style="color:#e8f5ec;">${app.city_tashkent ? 'Yes' : 'No'}</div></div>
        <div><label class="form-label">Commitment</label><div style="color:#e8f5ec;">${app.commitment ? '✅ Yes' : '❌ No'}</div></div>
      </div>
      <hr style="border-color:rgba(82,184,122,0.15);margin:16px 0;">
      <div><label class="form-label">Preferences / MUN Experience</label><div style="color:#e8f5ec;white-space:pre-wrap;">${esc(app.preferences || '—')}</div></div>
      <div class="mt-md"><label class="form-label">Experience</label><div style="color:#e8f5ec;white-space:pre-wrap;">${esc(app.experience || '—')}</div></div>
      <div class="mt-md"><label class="form-label">Tech Skills</label><div style="color:#e8f5ec;white-space:pre-wrap;">${esc(app.tech_skills || '—')}</div></div>
      ${app.role_type === 'chair' ? `
        <div class="mt-md"><label class="form-label">Chair Experience</label><div style="color:#e8f5ec;white-space:pre-wrap;">${esc(app.chair_experience || '—')}</div></div>
        <div class="mt-md"><label class="form-label">Chair Motivation</label><div style="color:#e8f5ec;white-space:pre-wrap;">${esc(app.chair_motivation || '—')}</div></div>
      ` : ''}
      <div class="mt-md"><label class="form-label">Committee Preferences</label>${prefsHtml}</div>
      <div class="mt-md"><label class="form-label">Questions / Comments</label><div style="color:#e8f5ec;white-space:pre-wrap;">${esc(app.questions || '—')}</div></div>
      <hr style="border-color:rgba(82,184,122,0.15);margin:16px 0;">
      <div class="flex-between">
        <div><label class="form-label">Status</label> <span class="badge ${app.status === 'approved' ? 'badge-green' : app.status === 'rejected' ? 'badge-red' : 'badge-amber'}">${app.status}</span>
        ${app.status === 'approved' ? `<div style="color:#e8f5ec;font-size:0.75rem;margin-top:4px;">${esc(app.assigned_country || '')} — ${esc(app.assigned_committee || '')}${isAdmin ? ' — PIN: ' + app.generated_pin : ''}</div>` : ''}
        </div>
        ${app.status === 'pending' ? `
          <div class="flex gap-sm">
            <button class="btn btn-sm btn-primary" onclick="closeModal('modal-app-detail');showApproveModal(${app.id})">✅ Accept</button>
            <button class="btn btn-sm btn-danger" onclick="rejectApp(${app.id});closeModal('modal-app-detail')">✕ Reject</button>
          </div>
        ` : ''}
      </div>
    `;
    openModal('modal-app-detail');
  };

  // Filter
  const appFilter = document.getElementById('app-filter');
  if (appFilter) appFilter.addEventListener('change', loadApplications);

  // Dietary view
  const dietaryBtn = document.getElementById('btn-dietary-view');
  if (dietaryBtn) dietaryBtn.addEventListener('click', async () => {
    const panel = document.getElementById('dietary-breakdown');
    if (panel.style.display === 'block') { panel.style.display = 'none'; return; }
    const data = await API.get('/api/applications/dietary');
    const list = document.getElementById('dietary-list');
    if (!data || data.length === 0) { list.innerHTML = '<p class="text-muted">No data.</p>'; }
    else {
      list.innerHTML = data.map(d => `
        <div class="flex-between" style="padding:6px 0;border-bottom:1px solid rgba(82,184,122,0.08);">
          <span>${d.dietary}</span><strong style="color:#52b87a;">${d.count}</strong>
        </div>
      `).join('');
    }
    panel.style.display = 'block';
  });

  // ═══ APPROVE MODAL ═══
  window.showApproveModal = function (id) {
    approveAppId = id;
    const app = currentApps.find(a => a.id === id);
    if (!app) return;
    approveRoleType = app.role_type;
    const isChair = app.role_type === 'chair';

    document.getElementById('approve-name').textContent = `Approving: ${app.full_name} (${app.role_type})`;

    // For chairs: show chair role selector, hide country; for delegates: show country, hide chair role
    document.getElementById('chair-role-group').style.display = isChair ? 'block' : 'none';
    document.getElementById('country-group').style.display = isChair ? 'none' : 'block';

    // Set default committee from highest preference
    try {
      const prefs = typeof app.committee_prefs === 'object' ? app.committee_prefs : JSON.parse(app.committee_prefs || '{}');
      let best = COMMITTEES[0], bestVal = 0;
      for (const [k, v] of Object.entries(prefs)) { if (v > bestVal) { best = k; bestVal = v; } }
      const sel = document.getElementById('approve-committee');
      for (const opt of sel.options) { if (opt.value === best) { opt.selected = true; break; } }
    } catch (e) { }
    document.getElementById('approve-country').value = '';
    openModal('modal-approve');
  };

  window.rejectApp = async function (id) {
    const result = await API.patch(`/api/applications/${id}`, { status: 'rejected' });
    if (result && !result.error) { showToast('Application rejected', 'info'); loadApplications(); loadAppStats(); }
    else showToast(result?.error || 'Failed', 'error');
  };

  const confirmApproveBtn = document.getElementById('btn-confirm-approve');
  if (confirmApproveBtn) confirmApproveBtn.addEventListener('click', async () => {
    const isChair = approveRoleType === 'chair';
    const committee = document.getElementById('approve-committee').value;
    const country = isChair ? '' : document.getElementById('approve-country').value.trim();
    const chairRole = isChair ? document.getElementById('approve-chair-role').value : undefined;

    const body = { assigned_committee: committee };
    if (!isChair && country) body.assigned_country = country;
    if (isChair) body.chair_role = chairRole;

    const result = await API.post(`/api/applications/${approveAppId}/approve`, body);
    if (result && !result.error) {
      showToast(`${result.message}${isAdmin ? ' — PIN: ' + result.pin : ''}`, 'success');
      closeModal('modal-approve');
      loadApplications();
      loadAppStats();
      loadMembers();
    } else { showToast(result?.error || 'Failed', 'error'); }
  });

  // ═══ MEMBERS TABLES ═══
  // canRemove: admin, PM, EM can remove; HR cannot
  const canRemove = isAdmin || isPM || isEM;
  // showPin: only admin sees PINs
  const showPin = isAdmin;

  async function loadMembers() {
    try {
      const data = await API.get('/api/applications/members');
      if (!data || data.error) return;

      const delTbody = document.getElementById('delegates-tbody');
      if (delTbody) {
        if (data.delegates && data.delegates.length > 0) {
          delTbody.innerHTML = data.delegates.map(d => `
            <tr>
              <td><strong>${esc(d.full_name)}</strong></td>
              <td>${esc(d.assigned_committee || '')}</td>
              <td>${esc(d.assigned_country || d.name || '')}</td>
              ${showPin ? `<td><code style="background:rgba(82,184,122,0.1);padding:2px 6px;border-radius:4px;color:#4ade80;font-size:0.75rem;">${d.generated_pin || '—'}</code></td>` : ''}
              ${canRemove ? `<td><button class="btn btn-sm btn-danger" onclick="removeUser(${d.app_id})" title="Remove">🗑️</button></td>` : '<td></td>'}
            </tr>
          `).join('');
        } else {
          delTbody.innerHTML = `<tr><td colspan="${showPin ? 5 : 4}" class="text-muted" style="text-align:center;padding:16px;">No delegates yet.</td></tr>`;
        }
      }

      const chairTbody = document.getElementById('chairs-tbody');
      if (chairTbody) {
        if (data.chairs && data.chairs.length > 0) {
          chairTbody.innerHTML = data.chairs.map(c => `
            <tr>
              <td><strong>${esc(c.full_name)}</strong></td>
              <td>${esc(c.assigned_committee || '')}</td>
              <td><span class="badge ${c.system_role === 'CO_CHAIR' ? 'badge-blue' : 'badge-amber'}">${c.system_role === 'CO_CHAIR' ? 'Co-Chair' : 'Chair'}</span></td>
              ${showPin ? `<td><code style="background:rgba(82,184,122,0.1);padding:2px 6px;border-radius:4px;color:#4ade80;font-size:0.75rem;">${c.generated_pin || '—'}</code></td>` : ''}
              ${canRemove ? `<td><button class="btn btn-sm btn-danger" onclick="removeUser(${c.app_id})" title="Remove">🗑️</button></td>` : '<td></td>'}
            </tr>
          `).join('');
        } else {
          chairTbody.innerHTML = `<tr><td colspan="${showPin ? 5 : 4}" class="text-muted" style="text-align:center;padding:16px;">No chairs yet.</td></tr>`;
        }
      }
    } catch (err) { }
  }

  window.removeUser = async function (appId) {
    if (!canRemove) { showToast('No permission to remove users', 'error'); return; }
    if (!confirm('Remove this user and revert their application?')) return;
    const result = await API.del(`/api/applications/${appId}/remove-user`);
    if (result && !result.error) {
      showToast('User removed', 'info');
      loadApplications();
      loadAppStats();
      loadMembers();
    } else { showToast(result?.error || 'Failed', 'error'); }
  };

  // Tab change handler
  window.addEventListener('tabChange', (e) => {
    const tab = e.detail.tab;
    if (tab === 'overview') loadOverview();
    if (tab === 'support') loadTickets();
    if (tab === 'statistics') loadStatistics();
    if (tab === 'awards') loadAwards();
    if (tab === 'media') loadMedia();
    if (tab === 'broadcast') loadBroadcastList();
    if (tab === 'applications') { loadApplications(); loadAppStats(); loadMembers(); }
    if (tab === 'website') loadWebsiteContent();
  });

  // ═══ WEBSITE CONTENT (Main Admin only) ═══
  async function loadWebsiteContent() {
    if (!isAdmin) return;
    try {
      const data = await API.get('/api/site-content');
      if (!data) return;

      const s = data.settings || {};
      document.getElementById('wc-hero-title').value = s.hero_title || '';
      document.getElementById('wc-hero-subtitle').value = s.hero_subtitle || '';
      document.getElementById('wc-hero-venue').value = s.hero_venue || '';
      document.getElementById('wc-event-date').value = s.event_date || '';
      document.getElementById('wc-about-text').value = s.about_text || '';
      document.getElementById('wc-reg-open').checked = s.registration_open !== 'false';
      document.getElementById('wc-reg-limit').value = s.registration_limit || 125;
    } catch (e) { }
  }

  const wcSettingsForm = document.getElementById('wc-settings-form');
  if (wcSettingsForm) wcSettingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const settings = {
      hero_title: document.getElementById('wc-hero-title').value,
      hero_subtitle: document.getElementById('wc-hero-subtitle').value,
      hero_venue: document.getElementById('wc-hero-venue').value,
      event_date: document.getElementById('wc-event-date').value,
      about_text: document.getElementById('wc-about-text').value,
      registration_open: document.getElementById('wc-reg-open').checked ? 'true' : 'false',
      registration_limit: document.getElementById('wc-reg-limit').value,
    };
    for (const [key, value] of Object.entries(settings)) {
      await API.post('/api/site-content/settings', { key, value });
    }
    showToast('Website settings saved!', 'success');
  });


  function esc(str) { if (!str) return ''; const d = document.createElement('div'); d.textContent = str; return d.innerHTML; }
})();
