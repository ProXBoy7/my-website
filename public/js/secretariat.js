// ═══════════════════════════════════════════
// PAPERLESS COP v2 — Secretariat Dashboard Logic
// General Change Package: All 6 Features
// ═══════════════════════════════════════════

(function () {
  if (!Auth.requireAuth()) return;
  if (!Auth.isSecretariat()) { window.location.href = '/delegate'; return; }

  const user = Auth.getUser();
  let countriesList = [];
  let currentAdminChannel = null;
  let adminChatSse = null;

  // Init
  initHeader();
  initTabs();
  loadCountries();
  loadPhaseState();
  loadSpeakers();
  loadReviewQueue();
  loadResolutions();
  loadVotingControl();
  loadAwards();
  loadRoadmap();
  updateCarbonCounter();
  loadUsers();
  loadApplications();
  loadAppStats();

  // Show Website tab for MAIN_ADMIN only
  if (user.system_role === 'MAIN_ADMIN') {
    const wbBtn = document.getElementById('tab-btn-website');
    if (wbBtn) wbBtn.style.display = '';
  }

  // Polling
  setInterval(loadSpeakers, 2000);
  setInterval(loadVotingControl, 8000);
  setInterval(loadReviewQueue, 5000);
  setInterval(updateCarbonCounter, 30000);

  // ═══ COUNTRIES LIST ═══
  async function loadCountries() {
    try {
      const countries = await API.get('/api/auth/countries');
      if (!countries) return;
      countriesList = countries.filter(c => c.role !== 'secretariat');
      populateSelect('speaker-country-select', countriesList);
      populateSelect('award-country', countriesList);
    } catch (err) { }
  }

  function populateSelect(id, countries) {
    const select = document.getElementById(id);
    if (!select) return;
    const first = select.querySelector('option');
    select.innerHTML = '';
    if (first) select.appendChild(first);
    countries.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.flag_emoji} ${c.name} (${c.bloc || 'Independent'})`;
      select.appendChild(opt);
    });
  }

  // ═══ PHASE CONTROL ═══
  async function loadPhaseState() {
    try {
      // Global Phase
      const globalData = await API.get('/api/phase');
      if (globalData) {
        document.querySelectorAll('#phase-btns .phase-btn-sm').forEach(btn => {
          btn.classList.toggle('active', parseInt(btn.dataset.phase) === globalData.phase);
        });
      }
    } catch (err) { }
  }

  document.querySelectorAll('#phase-btns .phase-btn-sm').forEach(btn => {
    btn.addEventListener('click', async () => {
      const phase = parseInt(btn.dataset.phase);
      try {
        const result = await API.patch('/api/phase', { phase }); // No committee = global
        if (result && !result.error) {
          showToast(`Global Phase set to ${phase}`, 'success');
          loadPhaseState();
        } else { showToast(result?.error || 'Failed', 'error'); }
      } catch (err) { showToast('Error', 'error'); }
    });
  });

  setInterval(loadPhaseState, 10000);
  loadPhaseState();

  // Committee-specific Phase Control
  const commPhaseSelect = document.getElementById('phase-committee-select');
  const commPhaseBtns = document.querySelectorAll('#committee-phase-btns .phase-btn-sm');

  if (commPhaseSelect) commPhaseSelect.addEventListener('change', async () => {
    const committee = commPhaseSelect.value;
    if (!committee) {
      commPhaseBtns.forEach(btn => { btn.disabled = true; btn.classList.remove('active'); btn.title = "Select committee first"; });
      return;
    }
    commPhaseBtns.forEach(btn => { btn.disabled = false; btn.title = ""; });
    try {
      const data = await API.get(`/api/phase?committee=${committee}`);
      if (data) {
        commPhaseBtns.forEach(btn => {
          btn.classList.toggle('active', parseInt(btn.dataset.phase) === data.phase);
        });
      }
    } catch (err) { }
  });

  commPhaseBtns.forEach(btn => {
    btn.addEventListener('click', async () => {
      const committee = commPhaseSelect.value;
      const phase = parseInt(btn.dataset.phase);
      if (!committee) return;

      try {
        const result = await API.patch('/api/phase', { phase, committee });
        if (result && !result.error) {
          showToast(`${committee} Phase set to ${phase}`, 'success');
          commPhaseBtns.forEach(b => b.classList.toggle('active', parseInt(b.dataset.phase) === phase));
        } else { showToast(result?.error || 'Failed', 'error'); }
      } catch (err) { showToast('Error', 'error'); }
    });
  });

  // ═══ DIGITAL GAVEL ═══
  document.getElementById('btn-gavel').addEventListener('click', async () => {
    try {
      const result = await API.post('/api/phase/gavel');
      if (result && !result.error) {
        showToast('🔨 Gavel struck! All delegates will be notified.', 'success');
        // Visual feedback
        const flash = document.createElement('div');
        flash.className = 'gavel-flash';
        document.body.appendChild(flash);
        setTimeout(() => flash.remove(), 800);
        if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
      }
    } catch (err) { showToast('Error', 'error'); }
  });

  // ═══ SPEAKERS ═══
  async function loadSpeakers() {
    const container = document.getElementById('speakers-list');
    const countEl = document.getElementById('speakers-count');
    try {
      const speakers = await API.get('/api/speakers');
      if (!speakers || speakers.length === 0) {
        container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🎤</div><div class="empty-state-text">No speakers in the queue.</div></div>`;
        countEl.textContent = '0 in queue';
        return;
      }
      const waiting = speakers.filter(s => s.status === 'waiting').length;
      countEl.textContent = `${waiting} in queue`;
      container.innerHTML = speakers.map(s => `
        <div class="speaker-item ${s.status === 'speaking' ? 'speaking' : ''}">
          <div class="speaker-position">${s.status === 'speaking' ? '🎙️' : s.position}</div>
          <div class="speaker-info">
            <div class="speaker-name">${s.flag_emoji} ${s.country_name}</div>
            <div class="speaker-topic">${s.topic} • ${s.bloc || ''}</div>
          </div>
          <div class="flex gap-sm">
            ${s.status === 'waiting' ? `<button class="btn btn-sm btn-success" onclick="setSpeakerStatus(${s.id}, 'speaking')">🎙️ Start</button>` : ''}
            ${s.status === 'speaking' ? `<button class="btn btn-sm btn-secondary" onclick="setSpeakerStatus(${s.id}, 'done')">✓ Done</button>` : ''}
            <button class="btn btn-sm btn-danger" onclick="removeSpeaker(${s.id})">✕</button>
          </div>
        </div>
      `).join('');
    } catch (err) { }
  }

  document.getElementById('btn-add-speaker').addEventListener('click', async () => {
    const countryId = document.getElementById('speaker-country-select').value;
    const topic = document.getElementById('speaker-topic').value.trim();
    if (!countryId) { showToast('Select a country', 'error'); return; }
    try {
      const result = await API.post('/api/speakers', { country_id: parseInt(countryId), topic });
      if (result && !result.error) {
        showToast('Speaker added!', 'success');
        document.getElementById('speaker-country-select').value = '';
        document.getElementById('speaker-topic').value = '';
        loadSpeakers();
      } else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error', 'error'); }
  });

  window.setSpeakerStatus = async function (id, status) {
    try { await API.patch(`/api/speakers/${id}/status`, { status }); loadSpeakers(); }
    catch (err) { showToast('Error', 'error'); }
  };

  window.removeSpeaker = async function (id) {
    try { await API.del(`/api/speakers/${id}`); showToast('Removed', 'success'); loadSpeakers(); }
    catch (err) { showToast('Error', 'error'); }
  };

  // ═══ AMENDMENT REVIEW QUEUE ═══
  async function loadReviewQueue() {
    const container = document.getElementById('review-queue');
    const countEl = document.getElementById('pending-count');
    try {
      const amendments = await API.get('/api/amendments/queue/pending');
      const tickets = await API.get('/api/support');

      const combined = [
        ...(amendments || []).map(a => ({ ...a, itemType: 'amendment' })),
        ...(tickets || []).filter(t => t.status === 'open').map(t => ({ ...t, itemType: 'support' }))
      ];

      combined.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

      if (combined.length === 0) {
        container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">📋</div><div class="empty-state-text">No pending requests. Support and amendments are clear!</div></div>`;
        countEl.textContent = '0 pending';
        return;
      }
      countEl.textContent = `${combined.length} pending`;

      container.innerHTML = combined.map(item => {
        if (item.itemType === 'amendment') {
          return `
            <div class="review-item amendment">
              <div class="review-meta">
                <span class="badge ${item.type === 'addition' ? 'badge-green' : item.type === 'deletion' ? 'badge-red' : 'badge-amber'}">${item.type.toUpperCase()}</span>
                <strong>${item.flag_emoji} ${item.country_name}</strong>
                <span class="text-muted">on "${esc(item.resolution_title)}" • Line ${item.line_number}</span>
              </div>
              ${item.original_text ? `<div class="review-text" style="text-decoration:line-through;opacity:0.6;">${esc(item.original_text)}</div>` : ''}
              ${item.proposed_text ? `<div class="review-text" style="border-left:3px solid var(--earth-400);">${esc(item.proposed_text)}</div>` : ''}
              <div class="review-actions">
                <button class="btn btn-sm btn-success" onclick="reviewAmendment(${item.id}, 'approved')">✅ Approve</button>
                <button class="btn btn-sm btn-danger" onclick="reviewAmendment(${item.id}, 'rejected')">❌ Reject</button>
              </div>
            </div>`;
        } else {
          return `
            <div class="review-item support" style="border-left: 4px solid #ef4444;">
              <div class="review-meta">
                <span class="badge badge-red">SUPPORT</span>
                <strong>${item.flag_emoji} ${item.country_name}</strong>
                <span class="text-muted">In Room: ${item.room_number || '—'} • Table: ${item.table_number || '—'}</span>
              </div>
              <div class="review-title" style="font-weight:700;margin-top:8px;">${esc(item.category)}</div>
              <div class="review-text" style="background:rgba(239,68,68,0.05);padding:10px;border-radius:8px;margin-top:8px;font-size:0.875rem;">${esc(item.description)}</div>
              <div class="review-actions">
                <button class="btn btn-sm btn-success" onclick="resolveTicket(${item.id})">✅ Resolved</button>
              </div>
            </div>`;
        }
      }).join('');
    } catch (err) {
      container.innerHTML = '<p class="text-muted">Error loading queue.</p>';
    }
  }

  window.resolveTicket = async function (id) {
    try {
      await API.patch(`/api/support/${id}`, { status: 'resolved' });
      showToast('Ticket marked as resolved', 'success');
      loadReviewQueue();
    } catch (err) { }
  };

  window.reviewAmendment = async function (id, status) {
    try {
      const result = await API.patch(`/api/amendments/${id}/review`, { status });
      if (result && !result.error) {
        showToast(`Amendment ${status}!`, status === 'approved' ? 'success' : 'info');
        loadReviewQueue();
        loadResolutions();
      } else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error', 'error'); }
  };

  // ═══ CHAT ═══
  function renderAdminChatChannels() {
    const container = document.getElementById('chat-channels');
    if (!container) return;

    const committees = ['General', 'Global Warming', 'Water Issues', 'Deforestation', 'Air Pollution', 'Soil Pollution', 'Chairs'];
    container.innerHTML = committees.map(c => `
      <button class="channel-btn" data-channel="${c}">
        ${c === 'General' ? '🌍' : c === 'Chairs' ? '🪑' : '🏛️'} ${c}
      </button>
    `).join('');

    container.querySelectorAll('.channel-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        container.querySelectorAll('.channel-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentAdminChannel = btn.dataset.channel;
        joinAdminChatChannel(currentAdminChannel);
      });
    });

    // Auto-select General on first load
    if (!currentAdminChannel) {
      const genBtn = container.querySelector('[data-channel="General"]');
      if (genBtn) genBtn.click();
    }
  };

  async function loadChatMessages(channel) {
    const container = document.getElementById('chat-messages');
    container.innerHTML = '<div class="spinner"></div>'; // Show spinner while loading
    if (adminChatSse) { adminChatSse.close(); adminChatSse = null; } // Close previous SSE connection

    document.getElementById('chat-input').placeholder = `Message #${channel} as Secretariat...`;

    try {
      const msgs = await API.get(`/api/chat/${encodeURIComponent(channel)}`);
      if (!msgs || msgs.length === 0) {
        container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">💬</div><div class="empty-state-text">No messages in #${channel}.</div></div>`;
      } else {
        container.innerHTML = msgs.map(m => `
          <div class="chat-message ${m.sender_role === 'SECRETARIAT' || m.sender_role === 'MAIN_ADMIN' ? 'own' : ''}">
            <div class="chat-message-header">
              <span class="chat-message-sender">${m.flag_emoji || '🏳️'} ${esc(m.sender_name)}</span>
              <span class="chat-message-time">${formatTime(m.created_at)}</span>
            </div>
            <div class="chat-message-content">${desc(m.content)}</div>
          </div>
        `).join('');
        container.scrollTop = container.scrollHeight;
      }

      adminChatSse = new EventSource(`/api/chat/${encodeURIComponent(channel)}/stream?token=${Auth.getToken()}`);
      adminChatSse.onmessage = (e) => {
        const data = JSON.parse(e.data);
        if (data.type === 'message') {
          if (container.querySelector('.empty-state')) container.innerHTML = '';
          const m = data.message;
          container.insertAdjacentHTML('beforeend', `
            <div class="chat-bubble ${m.sender_id === user.id ? 'own' : ''}">
              <div class="chat-sender">${m.flag_emoji || ''} ${esc(m.sender_name)}</div>
              <div class="chat-text">${desc(m.content)}</div>
              <div class="chat-time">${formatTime(m.created_at)}</div>
            </div>
          `);
          container.scrollTop = container.scrollHeight;
        }
      };
    } catch (err) {
      container.innerHTML = '<div class="text-muted p-md">Failed to load messages.</div>';
    }
  }

  async function sendChat() {
    if (!currentAdminChannel) return;
    const input = document.getElementById('chat-input');
    const content = input.value.trim();
    if (!content) return;
    input.value = '';
    try {
      await API.post(`/api/chat/${currentAdminChannel}`, { content });
      loadChatMessages(currentAdminChannel);
    } catch (err) { showToast('Error sending message', 'error'); }
  }

  const chatInput = document.getElementById('chat-input');
  const chatSend = document.getElementById('chat-send');
  if (chatSend) chatSend.addEventListener('click', sendChat);
  if (chatInput) chatInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChat(); });

  // ═══ RESOLUTIONS ═══
  async function loadResolutions() {
    const container = document.getElementById('resolutions-list');
    try {
      const resolutions = await API.get('/api/resolutions');
      if (!resolutions || resolutions.length === 0) {
        container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">📝</div><div class="empty-state-text">No resolutions yet.</div></div>`;
        return;
      }
      container.innerHTML = resolutions.map(r => `
        <div class="glass-card resolution-card">
          <div class="resolution-header">
            <div>
              <h3>${esc(r.title)}</h3>
              <p class="text-muted mt-sm" style="font-size:0.8125rem;">by ${r.flag_emoji} ${r.author_name} • v${r.version}</p>
            </div>
            <span class="badge ${r.status === 'adopted' ? 'badge-green' : r.status === 'under_review' ? 'badge-amber' : 'badge-blue'}">${r.status}</span>
          </div>
          <div class="resolution-meta">
            <span class="badge badge-green">${r.sponsor_count || 0} sponsors</span>
            ${r.voting_open ? '<span class="badge badge-amber">🗳️ Voting Open</span>' : ''}
          </div>
        </div>
      `).join('');
    } catch (err) {
      container.innerHTML = '<p class="text-muted">Error.</p>';
    }
  }

  document.getElementById('btn-new-resolution-sec').addEventListener('click', () => openModal('modal-resolution-sec'));
  document.getElementById('resolution-form-sec').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = document.getElementById('res-title-sec').value.trim();
    const content = document.getElementById('res-content-sec').value.trim();
    const tags = document.getElementById('res-tags-sec').value.trim();
    if (!title || !content) return;
    try {
      const result = await API.post('/api/resolutions', { title, content, tags });
      if (result && !result.error) {
        showToast('Resolution created!', 'success');
        closeModal('modal-resolution-sec');
        document.getElementById('resolution-form-sec').reset();
        loadResolutions();
        loadVotingControl();
      } else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error', 'error'); }
  });

  // ═══ VOTING CONTROL ═══
  async function loadVotingControl() {
    const container = document.getElementById('voting-control-list');
    try {
      const resolutions = await API.get('/api/resolutions');
      if (!resolutions || resolutions.length === 0) {
        container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🗳️</div><div class="empty-state-text">Create resolutions first.</div></div>`;
        return;
      }

      let html = '';
      for (const r of resolutions) {
        const results = await API.get(`/api/voting/${r.id}/results`);
        const objections = await API.get(`/api/voting/${r.id}/objections`);

        html += `
          <div class="glass-card p-lg mb-md">
            <div class="flex-between mb-md">
              <div>
                <h3>${esc(r.title)}</h3>
                <span class="badge ${r.status === 'adopted' ? 'badge-green' : 'badge-blue'}">${r.status}</span>
              </div>
              <div class="flex gap-sm">
                <button class="btn btn-sm ${r.voting_open ? 'btn-danger' : 'btn-primary'}" onclick="toggleVoting(${r.id})">
                  ${r.voting_open ? '🔒 Close' : '🗳️ Open'}
                </button>
                ${r.status === 'adopted' ? `<button class="btn btn-sm btn-export" onclick="exportDeclaration(${r.id})">📜 Export</button>` : ''}
              </div>
            </div>
            <div class="vote-results">
              <div class="vote-stat glass-card-static p-md">
                <div class="vote-stat-number text-accent">${results?.summary?.consensus || 0}</div>
                <div class="vote-stat-label">Consensus</div>
              </div>
              <div class="vote-stat glass-card-static p-md">
                <div class="vote-stat-number" style="color:var(--red-400);">${results?.summary?.objections || 0}</div>
                <div class="vote-stat-label">Objections</div>
              </div>
            </div>
            ${objections?.objections?.length > 0 ? `
              <div class="mt-md">
                <h4 class="mb-sm" style="color:var(--red-400);">📋 Record of Objections</h4>
                ${objections.objections.map(o => `
                  <div class="glass-card-static p-md mb-sm" style="border-left:3px solid var(--red-500);">
                    <strong>${o.flag_emoji} ${o.country_name}</strong>
                    <span class="badge badge-red" style="margin-left:8px;">${o.objection_category || 'General'}</span>
                    <span class="text-muted" style="font-size:0.75rem;margin-left:4px;">${o.bloc || ''}</span>
                    <p class="text-secondary" style="font-size:0.8125rem;margin-top:4px;">${esc(o.objection_reason || 'No reason')}</p>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>`;
      }
      container.innerHTML = html;
    } catch (err) { }
  }

  window.toggleVoting = async function (resId) {
    try {
      const result = await API.patch(`/api/voting/${resId}/toggle`);
      if (result && !result.error) {
        showToast(result.message, 'success');
        loadVotingControl();
        loadResolutions();
      } else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error', 'error'); }
  };

  // ═══ EXPORT FINAL DECLARATION ═══
  window.exportDeclaration = function (resId) {
    const token = Auth.getToken();
    window.open(`/api/export/declaration/${resId}?token=${token}`, '_blank');
  };

  // ═══ AWARDS ═══
  let awardEligibleUsers = [];

  async function prepareAwardForm() {
    try {
      awardEligibleUsers = await API.get('/api/auth/users');
      updateAwardWinners();
    } catch (e) { }
  }

  function updateAwardWinners() {
    const committee = document.getElementById('award-committee').value;
    const role = document.getElementById('award-role').value;
    const select = document.getElementById('award-winner');
    const nameInput = document.getElementById('award-name');
    const categoryGroup = document.getElementById('award-category-group');
    const winnerLabel = document.getElementById('award-winner-label');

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

    const filtered = awardEligibleUsers.filter(u => {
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
      opt.value = u.id; // countries.id
      opt.dataset.fullname = u.full_name || u.name;
      opt.textContent = `${role === 'delegate' ? u.name : (u.system_role === 'CO_CHAIR' ? 'Co-Chair' : 'Chair')} — ${u.full_name || u.name}`;
      select.appendChild(opt);
    });
  }

  const awardComm = document.getElementById('award-committee');
  if (awardComm) awardComm.addEventListener('change', updateAwardWinners);
  const awardRole = document.getElementById('award-role');
  if (awardRole) awardRole.addEventListener('change', updateAwardWinners);
  const awardWinnerSelect = document.getElementById('award-winner');
  if (awardWinnerSelect) {
    awardWinnerSelect.addEventListener('change', (e) => {
      const nameInput = document.getElementById('award-name');
      const opt = e.target.options[e.target.selectedIndex];
      if (nameInput && opt && opt.dataset.fullname) {
        nameInput.value = opt.dataset.fullname;
      } else if (nameInput) {
        nameInput.value = '';
      }
    });
  }

  async function loadAwards() {
    const container = document.getElementById('awards-manage-list');
    try {
      const awards = await API.get('/api/awards');
      if (!awards || awards.length === 0) {
        container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🏆</div><div class="empty-state-text">No awards yet.</div></div>`;
        return;
      }
      container.innerHTML = awards.map(a => {
        const icon = a.category === 'Best Delegate' ? '🏅' : a.category === 'Best Eco-Solution' ? '🌱' : '📄';
        return `
          <div class="glass-card p-lg mb-md flex-between">
            <div class="flex gap-md" style="align-items:center;">
              <span style="font-size:2rem;">${icon}</span>
              <div>
                <strong>${esc(a.category)}</strong>
                <div class="text-secondary" style="font-size:0.875rem;">
                  <span style="color:#52b87a;font-weight:bold;">[${esc(a.committee || 'General')}]</span> 
                  ${a.winner_country_name ? `${a.flag_emoji || ''} ${a.winner_country_name}` : ''}
                  ${a.winner_name ? ` — ${esc(a.winner_name)}` : ''}
                </div>
              </div>
            </div>
            <div class="flex gap-sm">
              ${a.certificate_url ? `<a href="${a.certificate_url}" target="_blank" class="btn btn-sm btn-secondary">📄 Cert</a>` : ''}
              ${!a.announced ? `<button class="btn btn-sm btn-amber" onclick="announceAward(${a.id})">📢</button>` : '<span class="badge badge-green">Live</span>'}
              <button class="btn btn-sm btn-danger" onclick="deleteAward(${a.id})">✕</button>
            </div>
          </div>`;
      }).join('');
    } catch (err) { }
  }

  document.getElementById('btn-new-award').addEventListener('click', () => {
    openModal('modal-award');
    prepareAwardForm();
  });

  const awardFormEl = document.getElementById('award-form');
  if (awardFormEl) awardFormEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData();
    const role = document.getElementById('award-role').value;
    if (role === 'delegate') {
      formData.append('category', document.getElementById('award-category').value);
    } else {
      formData.append('category', 'Best Chair');
    }
    formData.append('committee', document.getElementById('award-committee').value);

    const winnerId = document.getElementById('award-winner').value;
    if (winnerId) formData.append('winner_country_id', winnerId);

    const nameValue = document.getElementById('award-name').value;
    if (nameValue) formData.append('winner_name', nameValue);

    const notes = document.getElementById('award-notes').value.trim();
    if (notes) formData.append('notes', notes);

    const fileInput = document.getElementById('award-certificate');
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
        closeModal('modal-award');
        document.getElementById('award-form').reset();
        loadAwards();
      } else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error', 'error'); }
  });

  window.announceAward = async function (id) {
    try { await API.patch(`/api/awards/${id}/announce`); showToast('Announced! 🎉', 'success'); loadAwards(); }
    catch (err) { showToast('Error', 'error'); }
  };

  window.deleteAward = async function (id) {
    if (!confirm('Delete?')) return;
    try { await API.del(`/api/awards/${id}`); showToast('Deleted', 'success'); loadAwards(); }
    catch (err) { showToast('Error', 'error'); }
  };

  // ═══ ROADMAP ═══
  async function loadRoadmap() {
    const container = document.getElementById('roadmap-manage-list');
    try {
      const items = await API.get('/api/roadmap');
      if (!items || items.length === 0) {
        container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🗺️</div><div class="empty-state-text">No roadmap items.</div></div>`;
        return;
      }
      container.innerHTML = items.map(item => `
        <div class="glass-card p-lg mb-md flex-between">
          <div>
            <strong>${esc(item.title)}</strong>
            <div class="text-secondary" style="font-size:0.8125rem;">${esc(item.description || '')}</div>
            <span class="badge badge-blue mt-sm">${item.category || 'action'}</span>
          </div>
          <div class="flex gap-sm">
            ${!item.published ? `<button class="btn btn-sm btn-primary" onclick="publishRoadmap(${item.id})">📢</button>` : '<span class="badge badge-green">Live</span>'}
            <button class="btn btn-sm btn-danger" onclick="deleteRoadmap(${item.id})">✕</button>
          </div>
        </div>
      `).join('');
    } catch (err) { }
  }

  document.getElementById('btn-new-roadmap').addEventListener('click', () => openModal('modal-roadmap'));
  document.getElementById('roadmap-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = {
      title: document.getElementById('roadmap-title').value.trim(),
      description: document.getElementById('roadmap-desc').value.trim() || null,
      category: document.getElementById('roadmap-category').value
    };
    if (!data.title) return;
    try {
      const result = await API.post('/api/roadmap', data);
      if (result && !result.error) {
        showToast('Created!', 'success');
        closeModal('modal-roadmap');
        document.getElementById('roadmap-form').reset();
        loadRoadmap();
      } else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error', 'error'); }
  });

  window.publishRoadmap = async function (id) {
    try { await API.patch(`/api/roadmap/${id}/publish`); showToast('Published!', 'success'); loadRoadmap(); }
    catch (err) { showToast('Error', 'error'); }
  };

  window.deleteRoadmap = async function (id) {
    if (!confirm('Delete?')) return;
    try { await API.del(`/api/roadmap/${id}`); showToast('Deleted', 'success'); loadRoadmap(); }
    catch (err) { showToast('Error', 'error'); }
  };

  // ═══ CARBON COUNTER WITH ENERGY COST ═══
  window.updateCarbonCounter = async function () {
    try {
      const data = await API.get('/api/carbon-savings');
      if (!data) return;
      document.getElementById('carbon-sheets').textContent = data.sheets_saved;
      document.getElementById('carbon-co2').textContent = data.co2_saved_kg;
      document.getElementById('carbon-trees').textContent = data.trees_equivalent;
      document.getElementById('energy-cost').textContent = `${data.digital_energy_cost_kg || 0} kg CO₂`;
    } catch (err) { }
  };
  updateCarbonCounter();

  // Tab change
  window.addEventListener('tabChange', (e) => {
    const tab = e.detail.tab;
    if (tab === 'speakers') loadSpeakers();
    if (tab === 'amendments') loadReviewQueue();
    if (tab === 'resolutions') loadResolutions();
    if (tab === 'chat') {
      const chList = document.getElementById('chat-channels');
      if (chList.children.length === 0) loadAdminChatChannels();
    }
    if (tab === 'users') {
      loadUsers();
    }
    if (tab === 'attendance') {
      loadAttendance();
    }
    if (tab === 'applications') { loadApplications(); loadAppStats(); }
  });

  // ═══ USER MANAGEMENT (MAIN_ADMIN ONLY) ═══
  async function loadUsers() {
    const mgrTbody = document.getElementById('users-managers-tbody');
    const chrTbody = document.getElementById('users-chairs-tbody');
    const delTbody = document.getElementById('users-delegates-tbody');

    if (!mgrTbody || !chrTbody || !delTbody) return;

    mgrTbody.innerHTML = '<tr><td colspan="5" class="text-muted" style="text-align:center;padding:16px;">Loading...</td></tr>';
    chrTbody.innerHTML = '<tr><td colspan="6" class="text-muted" style="text-align:center;padding:16px;">Loading...</td></tr>';
    delTbody.innerHTML = '<tr><td colspan="4" class="text-muted" style="text-align:center;padding:16px;">Loading...</td></tr>';

    try {
      const users = await API.get('/api/auth/users');
      if (!users || users.length === 0) {
        const trEmpty = '<tr><td colspan="6" class="text-muted" style="text-align:center;padding:16px;">No users found.</td></tr>';
        mgrTbody.innerHTML = trEmpty;
        chrTbody.innerHTML = trEmpty;
        delTbody.innerHTML = trEmpty;
        return;
      }
      const roleLabels = {
        'delegate': '🎤 Delegate', 'CHAIR': '🪑 Chair', 'CO_CHAIR': '🪑 Co-Chair',
        'MAIN_ADMIN': '🔧 Admin', 'PROJECT_MANAGER': '📋 PM', 'EVENT_MANAGER': '📋 EM',
        'HR_RESEARCHER': '📊 HR', 'MEDIA': '📸 Media'
      };

      const renderActions = (u) => `
        <button class="btn btn-sm btn-secondary" onclick="editUser(${u.id}, '${esc(u.name)}', '${u.system_role}', '${esc(u.assigned_committee || u.committee || '')}', '${esc(u.full_name || '')}', '${esc(u.assigned_country || '')}', '${esc(u.bloc || '')}', '${esc(u.table_number || '')}')">✏️</button>
        <button class="btn btn-sm btn-danger" onclick="deleteUser(${u.id}, '${esc(u.name)}')">🗑️</button>
      `;

      // Split users by category
      const managers = users.filter(u => ['MAIN_ADMIN', 'PROJECT_MANAGER', 'EVENT_MANAGER', 'HR_RESEARCHER', 'MEDIA'].includes(u.system_role));
      const chairs = users.filter(u => ['CHAIR', 'CO_CHAIR'].includes(u.system_role));

      // Sort chairs by committee
      const commOrder = ['Global Warming', 'Water Issues', 'Deforestation', 'Air Pollution', 'Soil Pollution'];
      chairs.sort((a, b) => {
        const aIdx = commOrder.indexOf(a.assigned_committee || a.committee);
        const bIdx = commOrder.indexOf(b.assigned_committee || b.committee);
        return aIdx - bIdx;
      });

      const delegates = users.filter(u => !['CHAIR', 'CO_CHAIR', 'MAIN_ADMIN', 'PROJECT_MANAGER', 'EVENT_MANAGER', 'HR_RESEARCHER', 'MEDIA'].includes(u.system_role));

      // 1. Managers: Full Name (or Name), Role, Login (Name), Password (PIN), Actions
      mgrTbody.innerHTML = managers.length ? managers.map(u => `
        <tr>
          <td><strong>${esc(u.full_name || u.name)}</strong></td>
          <td><span class="badge ${u.system_role === 'MAIN_ADMIN' ? 'badge-amber' : 'badge-blue'}">${roleLabels[u.system_role] || u.system_role}</span></td>
          <td>${esc(u.name)}</td>
          <td style="font-family:monospace;letter-spacing:1px;color:#4ade80;">${esc(u.generated_pin || '—')}</td>
          <td>${renderActions(u)}</td>
        </tr>
      `).join('') : '<tr><td colspan="5" class="text-muted" style="text-align:center;padding:16px;">No managers found.</td></tr>';

      // 2. Chairs: Full Name, Role, Committee, Login, Password, Actions
      chrTbody.innerHTML = chairs.length ? chairs.map(u => `
        <tr>
          <td><strong>${esc(u.full_name || u.name)}</strong></td>
          <td><span class="badge badge-green">${roleLabels[u.system_role] || u.system_role}</span></td>
          <td style="font-size:0.75rem;">${esc(u.assigned_committee || u.committee || '—')}</td>
          <td>${esc(u.bloc || '—')}</td>
          <td>${esc(u.name)}</td>
          <td style="font-family:monospace;letter-spacing:1px;color:#4ade80;">${esc(u.generated_pin || '—')}</td>
          <td>${renderActions(u)}</td>
        </tr>
      `).join('') : '<tr><td colspan="6" class="text-muted" style="text-align:center;padding:16px;">No chairs found.</td></tr>';

      // 3. Delegates: Full Name, Country(Login), Committee, Login, Password, Actions
      delTbody.innerHTML = delegates.length ? delegates.map(u => `
        <tr>
          <td><strong>${esc(u.full_name || u.name)}</strong></td>
          <td>${esc(u.assigned_country || u.name)}</td>
          <td style="font-size:0.75rem;">${esc(u.assigned_committee || u.committee || '—')}</td>
          <td>${esc(u.bloc || '—')}</td>
          <td>${esc(u.name)}</td>
          <td style="font-family:monospace;letter-spacing:1px;color:#4ade80;">${esc(u.generated_pin || '—')}</td>
          <td>${renderActions(u)}</td>
        </tr>
      `).join('') : '<tr><td colspan="6" class="text-muted" style="text-align:center;padding:16px;">No delegates found.</td></tr>';

    } catch (err) {
      console.error(err);
      mgrTbody.innerHTML = '<tr><td colspan="6" class="text-muted" style="text-align:center;padding:16px;">Error loading users.</td></tr>';
      chrTbody.innerHTML = mgrTbody.innerHTML;
      delTbody.innerHTML = mgrTbody.innerHTML;
    }
  }

  window.editUser = function (id, name, systemRole, committee, fullName, country, bloc, tableNumber) {
    document.getElementById('edit-user-id').value = id;
    document.getElementById('edit-user-name').value = name;
    document.getElementById('edit-user-full-name').value = fullName || '';
    document.getElementById('edit-user-country').value = country || '';
    document.getElementById('edit-user-bloc').value = bloc || '';
    document.getElementById('edit-user-table').value = tableNumber || '';
    document.getElementById('edit-user-pin').value = '';
    document.getElementById('edit-user-role').value = systemRole;
    document.getElementById('edit-user-committee').value = committee;
    openModal('modal-edit-user');
  };

  const saveUserBtn = document.getElementById('btn-save-user');
  if (saveUserBtn) saveUserBtn.addEventListener('click', async () => {
    const id = document.getElementById('edit-user-id').value;
    const name = document.getElementById('edit-user-name').value.trim();
    const pin = document.getElementById('edit-user-pin').value.trim();
    const system_role = document.getElementById('edit-user-role').value;
    const committee = document.getElementById('edit-user-committee').value;

    const body = {};
    if (name) body.name = name;
    if (pin) body.pin = pin;
    if (system_role) body.system_role = system_role;
    body.committee = committee;

    const fullName = document.getElementById('edit-user-full-name').value.trim();
    const country = document.getElementById('edit-user-country').value.trim();
    const bloc = document.getElementById('edit-user-bloc').value.trim();
    const tableNum = document.getElementById('edit-user-table').value.trim();
    if (fullName !== '') body.full_name = fullName;
    if (country !== '') body.assigned_country = country;
    if (bloc !== '') body.bloc = bloc;
    if (tableNum !== '') body.table_number = tableNum;

    try {
      const result = await API.put(`/api/auth/users/${id}`, body);
      if (result && !result.error) {
        showToast('User updated!', 'success');
        closeModal('modal-edit-user');
        loadUsers();
      } else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error', 'error'); }
  });

  window.deleteUser = async function (id, name) {
    if (!confirm(`Delete user "${name}"? This cannot be undone.`)) return;
    try {
      const result = await API.del(`/api/auth/users/${id}`);
      if (result && !result.error) {
        showToast('User deleted', 'info');
        loadUsers();
      } else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error', 'error'); }
  };

  // Add user
  const addUserBtn = document.getElementById('btn-add-user');
  if (addUserBtn) addUserBtn.addEventListener('click', () => openModal('modal-add-user'));

  const createUserBtn = document.getElementById('btn-create-user');
  if (createUserBtn) createUserBtn.addEventListener('click', async () => {
    const name = document.getElementById('add-user-name').value.trim();
    const pin = document.getElementById('add-user-pin').value.trim();
    const system_role = document.getElementById('add-user-role').value;
    const committeeEl = document.getElementById('add-user-committee');
    const committee = committeeEl ? committeeEl.value : '';

    const bloc = document.getElementById('add-user-bloc').value.trim();

    if (!name || !pin) { showToast('Name and PIN are required', 'error'); return; }

    try {
      // committee is optional for manager/admin roles
      const result = await API.post('/api/auth/users', {
        name,
        pin,
        system_role,
        committee: committee || undefined,
        bloc: bloc || undefined
      });
      if (result && !result.error) {
        showToast(result.message, 'success');
        closeModal('modal-add-user');
        document.getElementById('add-user-name').value = '';
        document.getElementById('add-user-pin').value = '';
        loadUsers();
      } else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error', 'error'); }
  });

  function esc(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // ═══ APPLICATIONS MANAGEMENT (MAIN_ADMIN) ═══
  const COMMITTEES_LIST = ['Global Warming', 'Water Issues', 'Deforestation', 'Air Pollution', 'Soil Pollution'];
  let currentApps = [];
  let approveAppId = null;
  let approveRoleType = 'delegate';

  async function loadAppStats() {
    try {
      const stats = await API.get('/api/applications/stats');
      if (!stats || stats.error) return;
      const cnt = document.getElementById('app-count');
      if (cnt) cnt.textContent = `${stats.total} total`;
      const cap = document.getElementById('app-capacity-text');
      if (cap) cap.textContent = `${stats.approved} / ${stats.capacity}`;
      const bar = document.getElementById('app-capacity-bar');
      if (bar) bar.style.width = `${(stats.approved / stats.capacity) * 100}%`;
      const pend = document.getElementById('app-pending');
      if (pend) pend.textContent = stats.pending;
      const approv = document.getElementById('app-approved');
      if (approv) approv.textContent = stats.approved;

      // Committee seat visualization
      const seatsContainer = document.getElementById('committee-seats');
      if (seatsContainer && stats.committee_counts) {
        const ICONS = { 'Global Warming': '🔥', 'Water Issues': '💧', 'Deforestation': '🌳', 'Air Pollution': '🏭', 'Soil Pollution': '🌾' };
        seatsContainer.innerHTML = COMMITTEES_LIST.map(c => {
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
    const filterEl = document.getElementById('app-filter');
    const filter = filterEl ? filterEl.value : '';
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
            <button class="btn btn-sm btn-secondary" onclick="viewApplicationSec(${a.id})" title="View">👁️ View</button>
            ${a.status === 'pending' ? `
              <button class="btn btn-sm btn-primary" onclick="showApproveSec(${a.id})">✅</button>
              <button class="btn btn-sm btn-danger" onclick="rejectAppSec(${a.id})">✕</button>
            ` : a.status === 'approved' ? `<span class="text-muted" style="font-size:0.6875rem;">PIN: ${a.generated_pin || '—'}</span>` : ''}
          </td>
        </tr>
      `).join('');
    } catch (err) { tbody.innerHTML = '<tr><td colspan="7" class="text-muted" style="text-align:center;">Error loading applications.</td></tr>'; }
  }

  window.viewApplicationSec = function (id) {
    const app = currentApps.find(a => a.id === id);
    if (!app) return;
    const prefs = typeof app.committee_prefs === 'object' ? app.committee_prefs : (() => { try { return JSON.parse(app.committee_prefs || '{}'); } catch (e) { return {}; } })();
    const prefsHtml = Object.entries(prefs).map(([k, v]) => `<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid rgba(82,184,122,0.08);"><span>${k}</span><strong style="color:#52b87a;">${v}</strong></div>`).join('') || '<span class="text-muted">None</span>';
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
      <div><label class="form-label">Experience</label><div style="color:#e8f5ec;white-space:pre-wrap;">${esc(app.experience || '—')}</div></div>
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
          ${app.status === 'approved' ? `<div style="color:#e8f5ec;font-size:0.75rem;margin-top:4px;">${esc(app.assigned_country || '')} — ${esc(app.assigned_committee || '')} — PIN: ${app.generated_pin}</div>` : ''}
        </div>
        ${app.status === 'pending' ? `
          <div class="flex gap-sm">
            <button class="btn btn-sm btn-primary" onclick="closeModal('modal-app-detail');showApproveSec(${app.id})">✅ Accept</button>
            <button class="btn btn-sm btn-danger" onclick="rejectAppSec(${app.id});closeModal('modal-app-detail')">✕ Reject</button>
          </div>
        ` : ''}
      </div>
    `;
    openModal('modal-app-detail');
  };

  const appFilter = document.getElementById('app-filter');
  if (appFilter) appFilter.addEventListener('change', loadApplications);

  const dietaryBtn = document.getElementById('btn-dietary-view');
  if (dietaryBtn) dietaryBtn.addEventListener('click', async () => {
    const panel = document.getElementById('dietary-breakdown');
    if (panel.style.display === 'block') { panel.style.display = 'none'; return; }
    const data = await API.get('/api/applications/dietary');
    const list = document.getElementById('dietary-list');
    if (!data || data.length === 0) { list.innerHTML = '<p class="text-muted">No data.</p>'; }
    else { list.innerHTML = data.map(d => `<div class="flex-between" style="padding:6px 0;border-bottom:1px solid rgba(82,184,122,0.08);"><span>${d.dietary}</span><strong style="color:#52b87a;">${d.count}</strong></div>`).join(''); }
    panel.style.display = 'block';
  });

  window.showApproveSec = function (id) {
    approveAppId = id;
    const app = currentApps.find(a => a.id === id);
    if (!app) return;
    approveRoleType = app.role_type;
    const isChair = app.role_type === 'chair';
    document.getElementById('approve-name').textContent = `Approving: ${app.full_name} (${app.role_type})`;
    document.getElementById('chair-role-group').style.display = isChair ? 'block' : 'none';
    document.getElementById('country-group').style.display = isChair ? 'none' : 'block';
    try {
      const prefs = typeof app.committee_prefs === 'object' ? app.committee_prefs : JSON.parse(app.committee_prefs || '{}');
      let best = COMMITTEES_LIST[0], bestVal = 0;
      for (const [k, v] of Object.entries(prefs)) { if (v > bestVal) { best = k; bestVal = v; } }
      const sel = document.getElementById('approve-committee');
      for (const opt of sel.options) { if (opt.value === best) { opt.selected = true; break; } }
    } catch (e) { }
    document.getElementById('approve-country').value = '';
    openModal('modal-approve');
  };

  window.rejectAppSec = async function (id) {
    const result = await API.patch(`/api/applications/${id}`, { status: 'rejected' });
    if (result && !result.error) { showToast('Application rejected', 'info'); loadApplications(); loadAppStats(); }
    else showToast(result?.error || 'Failed', 'error');
  };

  const confirmApproveSecBtn = document.getElementById('btn-confirm-approve');
  if (confirmApproveSecBtn) confirmApproveSecBtn.addEventListener('click', async () => {
    const isChair = approveRoleType === 'chair';
    const committee = document.getElementById('approve-committee').value;
    const country = isChair ? '' : document.getElementById('approve-country').value.trim();
    const chairRole = isChair ? document.getElementById('approve-chair-role').value : undefined;
    const body = { assigned_committee: committee };
    if (!isChair && country) body.assigned_country = country;
    if (isChair) body.chair_role = chairRole;
    const result = await API.post(`/api/applications/${approveAppId}/approve`, body);
    if (result && !result.error) {
      showToast(`${result.message} — PIN: ${result.pin}`, 'success');
      closeModal('modal-approve');
      loadApplications(); loadAppStats();
    } else { showToast(result?.error || 'Failed', 'error'); }
  });
  // loadMembers() function removed

  window.removeUserSec = async function (appId) {
    if (!confirm('Remove this user and revert their application?')) return;
    const result = await API.del(`/api/applications/${appId}/remove-user`);
    if (result && !result.error) {
      showToast('User removed', 'info');
      loadApplications(); loadAppStats(); loadMembers();
    } else { showToast(result?.error || 'Failed', 'error'); }
  };

  // ═══ WEBSITE CONTENT (Main Admin only) ═══
  async function loadWebsiteContent() {
    if (user.system_role !== 'MAIN_ADMIN') return;
    try {
      const data = await API.get('/api/site-content');
      if (!data) return;
      const s = data.settings || {};
      const el = id => document.getElementById(id);
      if (el('wc-hero-title')) el('wc-hero-title').value = s.hero_title || '';
      if (el('wc-hero-subtitle')) el('wc-hero-subtitle').value = s.hero_subtitle || '';
      if (el('wc-hero-venue')) el('wc-hero-venue').value = s.hero_venue || '';
      if (el('wc-event-date')) el('wc-event-date').value = s.event_date || '';
      if (el('wc-about-text')) el('wc-about-text').value = s.about_text || '';
      if (el('wc-reg-open')) el('wc-reg-open').checked = s.registration_open !== 'false';
      if (el('wc-reg-limit')) el('wc-reg-limit').value = s.registration_limit || 125;
      if (el('wc-show-chairs')) el('wc-show-chairs').checked = s.show_chairs !== 'false';
      // Load people
      loadPeople();
    } catch (e) { }
  }

  // ═══ PEOPLE MANAGEMENT ═══
  let currentPeopleCat = 'organizer';
  let allPeople = { organizer: [], chair: [], co_chair: [] };

  async function loadPeople() {
    try {
      const data = await API.get('/api/site-content');
      if (!data) return;
      allPeople.organizer = data.organizers || [];
      allPeople.chair = data.chairs || [];
      allPeople.co_chair = data.co_chairs || [];
      renderPeople();
    } catch (e) { }
  }

  function renderPeople() {
    const container = document.getElementById('people-list');
    if (!container) return;
    const list = allPeople[currentPeopleCat] || [];
    if (list.length === 0) {
      container.innerHTML = '<div class="empty-state p-md text-muted" style="text-align:center;">No people added yet. Click "+ Add Person" to add one.</div>';
      return;
    }
    container.innerHTML = list.map(p => `
      <div class="glass-card-static p-md" style="display:flex;gap:16px;align-items:center;">
        ${p.photo_path
        ? `<img src="${p.photo_path}" alt="${esc(p.name)}" style="width:56px;height:56px;border-radius:50%;object-fit:cover;border:2px solid rgba(82,184,122,0.3);">`
        : `<div style="width:56px;height:56px;border-radius:50%;background:rgba(82,184,122,0.15);display:flex;align-items:center;justify-content:center;font-size:1.5rem;flex-shrink:0;">👤</div>`}
        <div style="flex:1;min-width:0;">
          <div style="font-weight:700;color:#e8f5ec;">${esc(p.name)}</div>
          <div style="font-size:0.8125rem;color:#52b87a;">${esc(p.role_label)}</div>
          ${p.committee ? `<div style="font-size:0.75rem;color:#5f8472;">📍 ${esc(p.committee)}</div>` : ''}
          ${p.bio ? `<div style="font-size:0.75rem;color:#9cb8a8;margin-top:4px;">${esc(p.bio).substring(0, 80)}${p.bio.length > 80 ? '…' : ''}</div>` : ''}
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0;">
          <button class="btn btn-sm btn-secondary" onclick="editPerson(${p.id})">✏️</button>
          <button class="btn btn-sm btn-danger" onclick="deletePerson(${p.id})">🗑️</button>
        </div>
      </div>
    `).join('');
  }

  // Category tab switching
  document.querySelectorAll('.people-cat-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.people-cat-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentPeopleCat = btn.dataset.cat;
      renderPeople();
    });
  });

  // Add Person button
  const btnAddPerson = document.getElementById('btn-add-person');
  if (btnAddPerson) btnAddPerson.addEventListener('click', () => {
    document.getElementById('modal-person-title').textContent = '➕ Add Person';
    document.getElementById('person-id').value = '';
    document.getElementById('person-name').value = '';
    document.getElementById('person-role').value = '';
    document.getElementById('person-bio').value = '';
    document.getElementById('person-sort').value = '0';
    document.getElementById('person-committee').value = '';
    document.getElementById('person-category').value = currentPeopleCat;
    document.getElementById('person-photo-preview').innerHTML = '';
    document.getElementById('person-photo').value = '';
    openModal('modal-person');
  });

  window.editPerson = function (id) {
    const all = [...allPeople.organizer, ...allPeople.chair, ...allPeople.co_chair];
    const p = all.find(x => x.id === id);
    if (!p) return;
    document.getElementById('modal-person-title').textContent = '✏️ Edit Person';
    document.getElementById('person-id').value = p.id;
    document.getElementById('person-name').value = p.name || '';
    document.getElementById('person-role').value = p.role_label || '';
    document.getElementById('person-bio').value = p.bio || '';
    document.getElementById('person-sort').value = p.sort_order || 0;
    document.getElementById('person-committee').value = p.committee || '';
    document.getElementById('person-category').value = p.category || '';
    document.getElementById('person-photo-preview').innerHTML = p.photo_path
      ? `<img src="${p.photo_path}" style="width:64px;height:64px;border-radius:50%;object-fit:cover;">`
      : '';
    document.getElementById('person-photo').value = '';
    openModal('modal-person');
  };

  window.deletePerson = async function (id) {
    if (!confirm('Delete this person?')) return;
    const res = await API.del(`/api/site-content/people/${id}`);
    if (res && !res.error) { showToast('Deleted', 'info'); loadPeople(); }
    else showToast(res?.error || 'Failed', 'error');
  };

  // Person form submit
  const personForm = document.getElementById('person-form');
  if (personForm) personForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const personId = document.getElementById('person-id').value;
    const formData = new FormData();
    formData.append('name', document.getElementById('person-name').value);
    formData.append('role_label', document.getElementById('person-role').value);
    formData.append('bio', document.getElementById('person-bio').value);
    formData.append('committee', document.getElementById('person-committee').value);
    formData.append('category', document.getElementById('person-category').value);
    formData.append('sort_order', document.getElementById('person-sort').value);
    const photoFile = document.getElementById('person-photo').files[0];
    if (photoFile) formData.append('photo', photoFile);

    try {
      const token = localStorage.getItem('cop_token');
      let url = '/api/site-content/people';
      let method = 'POST';
      if (personId) { url = `/api/site-content/people/${personId}`; method = 'PUT'; }
      const res = await fetch(url, {
        method,
        headers: { 'Authorization': `Bearer ${token}` },
        body: formData
      });
      const data = await res.json();
      if (data.success) {
        showToast(personId ? 'Person updated!' : 'Person added!', 'success');
        closeModal('modal-person');
        loadPeople();
      } else { showToast(data.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error uploading', 'error'); }
  });



  const wcForm = document.getElementById('wc-settings-form');
  if (wcForm) wcForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const settings = {
      hero_title: document.getElementById('wc-hero-title').value,
      hero_subtitle: document.getElementById('wc-hero-subtitle').value,
      hero_venue: document.getElementById('wc-hero-venue').value,
      event_date: document.getElementById('wc-event-date').value,
      about_text: document.getElementById('wc-about-text').value,
      registration_open: document.getElementById('wc-reg-open').checked ? 'true' : 'false',
      registration_limit: document.getElementById('wc-reg-limit').value,
      show_chairs: document.getElementById('wc-show-chairs').checked ? 'true' : 'false',
    };
    for (const [key, value] of Object.entries(settings)) {
      await API.post('/api/site-content/settings', { key, value });
    }
    showToast('Website settings saved!', 'success');
  });

  // ═══ ATTENDANCE ═══
  async function loadAttendance() {
    const container = document.getElementById('attendance-tables-container');
    const filterCommittee = document.getElementById('attendance-filter-committee').value;

    // Fallback to committee from phase selection if filter is empty
    const phaseCommittee = document.getElementById('phase-committee-select').value;
    const committee = filterCommittee || phaseCommittee;

    try {
      const delegates = await API.get(`/api/auth/attendance${committee ? `?committee=${encodeURIComponent(committee)}` : ''}`);
      if (!delegates || delegates.length === 0) {
        container.innerHTML = '<div class="empty-state"><div class="empty-state-icon">✅</div><div class="empty-state-text">No delegates found for this selection.</div></div>';
        return;
      }

      // Group by committee
      const committees = {};
      delegates.forEach(d => {
        const c = d.assigned_committee || d.committee || 'Unassigned';
        if (!committees[c]) committees[c] = [];
        committees[c].push(d);
      });

      let html = '';
      for (const [name, members] of Object.entries(committees)) {
        html += `
          <div class="attendance-committee-group mb-lg">
            <h4 class="mb-sm" style="color:#52b87a;text-transform:uppercase;letter-spacing:1px;font-size:0.75rem;">${name}</h4>
            <div class="stats-table-container">
              <table class="stats-table">
                <thead>
                  <tr>
                    <th style="width:40px;"></th>
                    <th>Country / Full Name</th>
                    <th>Room</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  ${members.map(m => `
                    <tr>
                      <td style="text-align:center;">
                        <input type="checkbox" ${m.present ? 'checked' : ''} 
                               onchange="toggleAttendanceDelegate(${m.id}, this.checked)"
                               style="width:18px;height:18px;cursor:pointer;">
                      </td>
                      <td>
                        <strong>${m.flag_emoji} ${esc(m.name)}</strong><br>
                        <span style="font-size:0.75rem;color:#9cb8a8;">${esc(m.full_name || 'No full name entered')}</span>
                      </td>
                      <td>${esc(m.room_number || '—')}</td>
                      <td>
                        ${m.first_login ? `<span class="badge badge-blue">Online @ ${formatTime(m.first_login)}</span>` : '<span class="badge badge-secondary">Not logged in</span>'}
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `;
      }
      container.innerHTML = html;
    } catch (err) {
      container.innerHTML = '<p class="text-muted">Error loading attendance.</p>';
    }
  }

  window.toggleAttendanceDelegate = async function (userId, present) {
    try {
      await API.post('/api/auth/attendance', { userId, present });
      showToast('Attendance updated', 'success');
    } catch (err) {
      showToast('Attendance update failed', 'error');
    }
  };

  const attendanceFilter = document.getElementById('attendance-filter-committee');
  if (attendanceFilter) attendanceFilter.addEventListener('change', loadAttendance);

  // Auto-refresh attendance if active
  setInterval(() => {
    const activeTab = document.querySelector('.tab-btn.active');
    if (activeTab && activeTab.dataset.tab === 'attendance') {
      loadAttendance();
    }
  }, 15000);

  // Tab change handler (extend existing one)
  window.addEventListener('tabChange', (e) => {
    if (e.detail.tab === 'website') loadWebsiteContent();
    if (e.detail.tab === 'chat') renderAdminChatChannels();
    if (e.detail.tab === 'attendance') loadAttendance();
  });
})();

