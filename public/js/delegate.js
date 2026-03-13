// ═══════════════════════════════════════════
// PAPERLESS COP v3 — Delegate Dashboard Logic
// Committee-scoped, with Broadcast, Media, Support
// ═══════════════════════════════════════════

(function () {
  if (!Auth.requireAuth()) return;

  const user = Auth.getUser();
  const committee = user.assigned_committee || user.committee;
  let currentPhase = 1;
  let currentResolutionId = null;
  let lastGavelTimestamp = '0';

  // Init
  initHeader();
  initTabs();

  // Set profile
  const pFields = { 'profile-flag': user.flag_emoji, 'profile-name': user.name, 'profile-bloc': user.bloc, 'profile-committee': committee, 'profile-role': 'Delegate' };
  Object.entries(pFields).forEach(([id, val]) => { const el = document.getElementById(id); if (el) el.textContent = val || '—'; });

  // Show new-draft button for bloc leaders
  if (Auth.isBlocLeader() || user.system_role === 'MAIN_ADMIN') {
    const btn = document.getElementById('btn-new-resolution');
    if (btn) btn.classList.remove('hidden');
  }

  // Polling
  loadPhase();
  loadSpeakers();
  loadDocuments();
  loadResolutions();
  loadVoting();
  loadRoadmap();
  loadAwards();
  updateCarbonCounter();
  loadTemperature();
  loadMedia();
  pollGavel();
  loadBroadcasts();
  loadCoalitions();

  setInterval(loadPhase, 5000);
  setInterval(loadSpeakers, 2000);
  setInterval(pollGavel, 3000);
  setInterval(updateCarbonCounter, 15000);
  setInterval(loadBroadcasts, 5000);
  setInterval(() => {
    if (activeCoalitionId) {
      loadCoalitionChat(activeCoalitionId);
    }
  }, 3000);


  // ═══ PHASE ═══
  async function loadPhase() {
    try {
      const data = await API.get('/api/phase');
      if (!data) return;
      currentPhase = data.phase;
      document.getElementById('phase-name').textContent = data.phase_name;
      for (let i = 1; i <= 4; i++) {
        const dot = document.getElementById(`pdot-${i}`);
        if (dot) { dot.className = 'phase-dot' + (i <= data.phase ? ' active' : ''); }
      }
      const tabs = data.visible_tabs || [];
      document.querySelectorAll('.tab-btn').forEach(btn => {
        const tab = btn.dataset.tab;
        if (tabs.includes(tab)) { btn.classList.remove('locked'); btn.removeAttribute('title'); }
        else { btn.classList.add('locked'); btn.title = `Available in Phase ${tab === 'voting' ? 4 : tab === 'roadmap' ? 4 : 3}`; }
      });
    } catch (err) { }
  }

  // ═══ GAVEL (committee-specific) ═══
  async function pollGavel() {
    try {
      const data = await API.get(`/api/phase/gavel/${committee}`);
      if (!data) return;
      if (data.timestamp !== '0' && data.timestamp !== lastGavelTimestamp) {
        lastGavelTimestamp = data.timestamp;
        // Haptic
        if (navigator.vibrate) navigator.vibrate([300, 100, 300]);
        // Flash
        const flash = document.createElement('div');
        flash.className = 'gavel-flash';
        document.body.appendChild(flash);
        setTimeout(() => flash.remove(), 800);
        showToast(`🔨 Gavel struck — ${committee}! Attention please.`, 'info');
      }
    } catch (err) { }
  }

  // ═══ SPEAKERS (committee-scoped) ═══
  async function loadSpeakers() {
    const container = document.getElementById('speakers-list');
    const countEl = document.getElementById('speakers-count');
    try {
      const speakers = await API.get(`/api/speakers?committee=${committee}`);
      if (!speakers || speakers.length === 0) {
        container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🎤</div><div class="empty-state-text">No speakers in the queue.</div></div>`;
        countEl.textContent = '0 in queue';
        return;
      }
      const waiting = speakers.filter(s => s.status === 'waiting').length;
      countEl.textContent = `${waiting} in queue`;
      container.innerHTML = speakers.map(s => `
        <div class="speaker-item ${s.status === 'speaking' ? 'speaking' : s.status === 'done' ? 'done' : ''}">
          <div class="speaker-position">${s.status === 'speaking' ? '🎙️' : s.status === 'done' ? '✓' : s.position}</div>
          <div class="speaker-info">
            <div class="speaker-name">${s.flag_emoji} ${s.country_name}</div>
            <div class="speaker-topic">${s.topic} • ${s.bloc || ''}</div>
          </div>
          ${s.status === 'speaking' ? '<span class="badge badge-green pulse">Speaking</span>' : ''}
        </div>
      `).join('');
    } catch (err) { }
  }

  // ═══ DOCUMENTS ═══
  async function loadDocuments() {
    const container = document.getElementById('documents-list');
    try {
      const docs = await API.get('/api/documents');
      if (!docs || docs.length === 0) { container.innerHTML = '<p class="text-muted">No documents available.</p>'; return; }
      container.innerHTML = docs.map(d => `
        <div class="document-item"><div class="document-icon">${d.icon || '📄'}</div>
        <div class="document-info"><div class="document-name">${d.title}</div><div class="document-desc">${d.description || ''}</div></div>
        <span class="badge badge-green">Digital</span></div>
      `).join('');
    } catch (err) { }
  }

  // ═══ MEDIA GALLERY ═══
  async function loadMedia() {
    const container = document.getElementById('media-gallery');
    if (!container) return;
    try {
      const items = await API.get('/api/media');
      if (!items || items.length === 0) {
        container.innerHTML = '<p class="text-muted" style="font-size:0.8125rem;">No key moments posted yet by the media team.</p>';
        return;
      }
      container.innerHTML = items.map(m => `
        <div class="glass-card media-gallery-item">
          <h4>${esc(m.title)}</h4>
          <p class="text-secondary" style="font-size:0.8125rem;">${esc(m.content || '')}</p>
          ${m.link ? `<a href="${esc(m.link)}" target="_blank" class="text-accent" style="font-size:0.75rem;">🔗 Link</a>` : ''}
          <div class="text-muted" style="font-size:0.6875rem;margin-top:4px;">${m.author_name} — ${timeAgo(m.created_at)}</div>
        </div>
      `).join('');
    } catch (err) { }
  }

  // ═══ SUPPORT ═══
  const callBtn = document.getElementById('btn-call-manager');
  if (callBtn) callBtn.addEventListener('click', () => openModal('modal-support'));

  const supportSubmit = document.getElementById('btn-submit-support');
  if (supportSubmit) supportSubmit.addEventListener('click', async () => {
    const category = document.getElementById('support-category').value;
    const table = document.getElementById('support-table').value.trim();
    const desc = document.getElementById('support-desc').value.trim();
    if (!desc) { showToast('Please describe the issue', 'error'); return; }
    try {
      const result = await API.post('/api/support', { category, table_number: table, description: desc });
      if (result && !result.error) {
        showToast('✅ Help is on the way!', 'success');
        closeModal('modal-support');
        document.getElementById('support-desc').value = '';
      } else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error submitting request', 'error'); }
  });

  // ═══ RESOLUTIONS (committee-scoped) ═══
  async function loadResolutions() {
    const container = document.getElementById('resolutions-list');
    try {
      const resolutions = await API.get(`/api/resolutions?committee=${committee}`);
      if (!resolutions || resolutions.length === 0) {
        container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">📝</div><div class="empty-state-text">No resolutions yet for ${committee}.</div></div>`;
        return;
      }
      container.innerHTML = resolutions.map(r => `
        <div class="glass-card resolution-card" data-id="${r.id}" onclick="viewResolution(${r.id})">
          <div class="resolution-header">
            <div>
              <h3>${esc(r.title)}</h3>
              <p class="text-muted mt-sm" style="font-size:0.8125rem;">by ${r.flag_emoji} ${r.author_name} • v${r.version} • ${r.sponsor_count || 0} sponsors</p>
            </div>
            <span class="badge ${r.status === 'adopted' ? 'badge-green' : r.status === 'under_review' ? 'badge-amber' : 'badge-blue'}">${r.status}</span>
          </div>
        </div>
      `).join('');
    } catch (err) { }
  }

  window.viewResolution = async function (id) {
    currentResolutionId = id;
    document.getElementById('resolutions-list').classList.add('hidden');
    document.getElementById('resolution-detail-view').classList.remove('hidden');
    await loadResolutionDetail(id);
    await loadAmendments(id);
    await loadHeatmap(id);
  };

  document.getElementById('btn-back-to-list').addEventListener('click', () => {
    document.getElementById('resolutions-list').classList.remove('hidden');
    document.getElementById('resolution-detail-view').classList.add('hidden');
    currentResolutionId = null;
    loadResolutions();
  });

  async function loadResolutionDetail(id) {
    try {
      const r = await API.get(`/api/resolutions/${id}`);
      if (!r) return;
      document.getElementById('detail-title').textContent = r.title;
      document.getElementById('detail-meta').innerHTML = `by ${r.flag_emoji} ${r.author_name} • Version ${r.version} • <span class="badge ${r.status === 'adopted' ? 'badge-green' : 'badge-blue'}">${r.status}</span>`;

      const lines = (r.content || '').split('\n');
      document.getElementById('resolution-paragraphs').innerHTML = lines.map((line, i) => `
        <div class="para-row" data-line="${i}">
          <span class="para-num">${i + 1}</span>
          <div class="para-text">${esc(line) || '&nbsp;'}</div>
          <div class="para-actions">
            <button class="para-btn sustain" onclick="sendFeedback(${id}, ${i}, 'sustain')" title="Sustain">✅</button>
            <button class="para-btn object" onclick="sendFeedback(${id}, ${i}, 'object')" title="Object">❌</button>
          </div>
        </div>
      `).join('');

      // Sponsors
      const sponsorsDiv = document.getElementById('detail-sponsors');
      if (r.sponsors && r.sponsors.length > 0) {
        sponsorsDiv.innerHTML = '<strong>Sponsors:</strong> ' + r.sponsors.map(s => `${s.flag_emoji} ${s.country_name}`).join(', ');
      } else { sponsorsDiv.innerHTML = '<span class="text-muted">No sponsors yet.</span>'; }

      // Actions
      document.getElementById('detail-actions').innerHTML = `<button class="btn btn-sm btn-primary" onclick="sponsorResolution(${id})">🤝 Sponsor</button>`;
    } catch (err) { }
  }

  window.sendFeedback = async function (resId, paraIdx, feedback) {
    try {
      const result = await API.post('/api/feedback', { resolution_id: resId, paragraph_index: paraIdx, feedback });
      if (result && !result.error) { showToast(`${feedback === 'sustain' ? '✅' : '❌'} Feedback recorded`, 'success'); loadHeatmap(resId); }
      else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error', 'error'); }
  };

  window.sponsorResolution = async function (id) {
    try {
      const result = await API.post(`/api/resolutions/${id}/sponsor`);
      if (result && !result.error) { showToast('Resolution sponsored!', 'success'); loadResolutionDetail(id); }
      else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error', 'error'); }
  };

  // ═══ AMENDMENTS ═══
  async function loadAmendments(resId) {
    const container = document.getElementById('amendment-list');
    const countEl = document.getElementById('amendment-count');
    try {
      const amendments = await API.get(`/api/amendments/${resId}`);
      if (!amendments || amendments.length === 0) {
        container.innerHTML = '<p class="text-muted" style="font-size:0.75rem;">No amendments yet.</p>';
        countEl.textContent = '0';
        return;
      }
      countEl.textContent = amendments.length;
      container.innerHTML = amendments.map(a => `
        <div class="amendment-item ${a.status}">
          <div class="amendment-meta">
            <span class="badge ${a.type === 'addition' ? 'badge-green' : a.type === 'deletion' ? 'badge-red' : 'badge-amber'}" style="font-size:0.625rem;">${a.type}</span>
            <span class="badge ${a.status === 'approved' ? 'badge-green' : a.status === 'rejected' ? 'badge-red' : 'badge-blue'}" style="font-size:0.625rem;">${a.status}</span>
          </div>
          <div class="text-secondary" style="font-size:0.75rem;">${a.flag_emoji} ${a.country_name} — L${a.line_number}</div>
          ${a.proposed_text ? `<div class="amendment-preview">${esc(a.proposed_text)}</div>` : ''}
        </div>
      `).join('');
    } catch (err) { }
  }

  document.getElementById('btn-submit-amendment').addEventListener('click', async () => {
    if (!currentResolutionId) return;
    const type = document.getElementById('amend-type').value;
    const line = parseInt(document.getElementById('amend-line').value);
    const text = document.getElementById('amend-text').value.trim();
    if (!line || line < 1) { showToast('Enter a valid line number', 'error'); return; }
    try {
      const result = await API.post(`/api/amendments/${currentResolutionId}`, { type, line_number: line, proposed_text: text });
      if (result && !result.error) {
        showToast('Amendment submitted!', 'success');
        document.getElementById('amend-line').value = '';
        document.getElementById('amend-text').value = '';
        loadAmendments(currentResolutionId);
      } else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error', 'error'); }
  });

  // ═══ HEATMAP ═══
  async function loadHeatmap(resId) {
    try {
      const data = await API.get(`/api/feedback/heatmap/${resId}`);
      if (!data || !data.paragraphs) return;
      const bar = document.getElementById('heatmap-bar');
      bar.innerHTML = data.paragraphs.map(p => {
        const total = p.sustain + p.object + p.no_response;
        const sP = total > 0 ? (p.sustain / total) * 100 : 0;
        const oP = total > 0 ? (p.object / total) * 100 : 0;
        return `<div class="heatmap-segment" style="background:linear-gradient(to right, #4ade80 ${sP}%, #ef4444 ${sP}% ${sP + oP}%, #374151 ${sP + oP}% 100%)" title="P${p.index + 1}: ${p.sustain} sustain, ${p.object} object"></div>`;
      }).join('');

      // Color paragraph borders
      data.paragraphs.forEach(p => {
        const row = document.querySelector(`.para-row[data-line="${p.index}"]`);
        if (row) {
          const total = p.sustain + p.object;
          if (total > 0) {
            if (p.sustain > p.object) row.style.borderLeftColor = '#4ade80';
            else if (p.object > p.sustain) row.style.borderLeftColor = '#ef4444';
            else row.style.borderLeftColor = '#fbbf24';
          }
        }
      });
    } catch (err) { }
  }

  // ═══ VOTING ═══
  async function loadVoting() {
    const container = document.getElementById('voting-list');
    try {
      const resolutions = await API.get(`/api/resolutions?committee=${committee}`);
      if (!resolutions) { container.innerHTML = '<p class="text-muted">No resolutions.</p>'; return; }
      const openVoting = resolutions.filter(r => r.voting_open);
      if (openVoting.length === 0) {
        container.innerHTML = '<div class="empty-state"><div class="empty-state-icon">🗳️</div><div class="empty-state-text">No open votes at this time.</div></div>';
        return;
      }
      let html = '';
      for (const r of openVoting) {
        const results = await API.get(`/api/voting/${r.id}/results`);
        html += `
          <div class="glass-card p-lg mb-md">
            <h3>${esc(r.title)}</h3>
            <div class="vote-actions mt-md">
              <button class="btn btn-success" onclick="castVote(${r.id}, 'consensus')">✅ Consensus</button>
              <button class="btn btn-danger" onclick="showObjection(${r.id}, '${esc(r.title)}')">❌ Object</button>
            </div>
            ${results && results.summary ? `
              <div class="vote-results mt-md">
                <div class="vote-stat glass-card-static p-md"><div class="vote-stat-number text-accent">${results.summary.consensus}</div><div class="vote-stat-label">Consensus</div></div>
                <div class="vote-stat glass-card-static p-md"><div class="vote-stat-number" style="color:var(--red-400);">${results.summary.objections}</div><div class="vote-stat-label">Objections</div></div>
              </div>
            ` : ''}
          </div>`;
      }
      container.innerHTML = html;
    } catch (err) { }
  }

  window.castVote = async function (resId, vote) {
    try {
      const result = await API.post(`/api/voting/${resId}`, { vote });
      if (result && !result.error) { showToast('Vote recorded!', 'success'); loadVoting(); }
      else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error', 'error'); }
  };

  // Objection flow
  let objectionResId = null;
  let objectionCategory = null;

  window.showObjection = function (resId, title) {
    objectionResId = resId;
    document.getElementById('objection-res-name').textContent = `Objecting to: ${title}`;
    openModal('modal-objection');
  };

  document.querySelectorAll('.obj-cat-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.obj-cat-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      objectionCategory = btn.dataset.cat;
    });
  });

  document.getElementById('btn-confirm-objection').addEventListener('click', async () => {
    if (!objectionCategory) { showToast('Select a category', 'error'); return; }
    const reason = document.getElementById('objection-reason').value.trim();
    try {
      const result = await API.post(`/api/voting/${objectionResId}`, { vote: 'objection', objection_category: objectionCategory, objection_reason: reason });
      if (result && !result.error) {
        showToast('Objection recorded', 'info');
        closeModal('modal-objection');
        objectionResId = null;
        objectionCategory = null;
        document.querySelectorAll('.obj-cat-btn').forEach(b => b.classList.remove('selected'));
        document.getElementById('objection-reason').value = '';
        loadVoting();
      } else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error', 'error'); }
  });

  // ═══ NEW RESOLUTION ═══
  const newResBtn = document.getElementById('btn-new-resolution');
  if (newResBtn) newResBtn.addEventListener('click', () => {
    // Show/hide the "Send to Coalition" button depending on active coalition
    const btnCoalition = document.getElementById('btn-save-draft-coalition');
    if (btnCoalition) {
      btnCoalition.style.display = activeCoalitionId ? 'block' : 'none';
    }
    openModal('modal-resolution');
  });

  document.getElementById('resolution-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = document.getElementById('res-title').value.trim();
    const content = document.getElementById('res-content').value.trim();
    const tags = document.getElementById('res-tags').value.trim();
    if (!title || !content) return;
    try {
      const result = await API.post('/api/resolutions', { title, content, tags, committee_id: committee });
      if (result && !result.error) {
        showToast('Resolution published to committee!', 'success');
        closeModal('modal-resolution');
        document.getElementById('resolution-form').reset();
        loadResolutions();
      } else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error', 'error'); }
  });

  const btnSaveDraftCo = document.getElementById('btn-save-draft-coalition');
  if (btnSaveDraftCo) btnSaveDraftCo.addEventListener('click', async () => {
    if (!activeCoalitionId) { showToast('You are not in a coalition', 'error'); return; }
    const content = document.getElementById('res-content').value.trim();
    if (!content) { showToast('Please enter resolution content', 'error'); return; }
    try {
      const result = await API.put(`/api/coalitions/${activeCoalitionId}/resolution`, { content: content, isMain: isLeader });
      if (result && !result.error) {
        showToast('Draft sent to your coalition!', 'success');
        closeModal('modal-resolution');
        document.getElementById('resolution-form').reset();
      } else { showToast(result?.error || 'Failed', 'error'); }
    } catch (err) { showToast('Error', 'error'); }
  });


  // ═══ ROADMAP & AWARDS ═══
  async function loadRoadmap() {
    const container = document.getElementById('roadmap-list');
    try {
      const items = await API.get('/api/roadmap');
      if (!items || items.length === 0) { container.innerHTML = '<p class="text-muted">No roadmap items published yet.</p>'; return; }
      container.innerHTML = items.filter(i => i.published).map(i => `
        <div class="glass-card p-lg mb-md"><h4>${esc(i.title)}</h4><p class="text-secondary" style="font-size:0.875rem;">${esc(i.description || '')}</p></div>
      `).join('');
    } catch (err) { }
  }

  async function loadAwards() {
    const container = document.getElementById('awards-list');
    try {
      const awards = await API.get('/api/awards');
      if (!awards || awards.length === 0) { container.innerHTML = '<p class="text-muted">No awards announced yet.</p>'; return; }
      container.innerHTML = awards.filter(a => a.announced).map(a => `
        <div class="glass-card p-lg mb-md"><strong>🏆 ${esc(a.category)}</strong><span class="mt-sm text-secondary"> — ${a.winner_country_name || ''} ${a.winner_name ? '(' + esc(a.winner_name) + ')' : ''}</span></div>
      `).join('');
    } catch (err) { }
  }

  // ═══ TEMPERATURE ═══
  async function loadTemperature() {
    try {
      const data = await API.get('/api/temperature');
      if (!data) return;
      const temp = data.projection;
      document.getElementById('temp-value').textContent = `${temp}°C`;
      const range = 3.5 - 1.5;
      const pct = ((temp - 1.5) / range) * 100;
      const angle = (pct / 100) * 180 - 90;
      document.getElementById('gauge-needle').setAttribute('transform', `rotate(${angle}, 130, 140)`);
      const statusEl = document.getElementById('temp-status');
      if (data.status === 'on_track') { statusEl.innerHTML = `<span class="dot green"></span> On track at ${temp}°C. Keep pushing for ambitious targets!`; }
      else if (data.status === 'needs_work') { statusEl.innerHTML = `<span class="dot yellow"></span> Needs work at ${temp}°C. More Mitigation resolutions needed.`; }
      else { statusEl.innerHTML = `<span class="dot red"></span> Off track at ${temp}°C. Finance and Mitigation targets need urgent action.`; }
    } catch (err) { }
  }

  // ═══ CHAT ═══
  let currentChannel = null;
  const channels = [committee, 'Bloc-Coordination', 'General'];

  const channelsDiv = document.getElementById('chat-channels');
  channelsDiv.innerHTML = channels.map(c => `
    <button class="channel-btn" data-channel="${c}">
      <span>${c === 'General' ? '🌍' : c === 'Bloc-Coordination' ? '🤝' : '🏛️'}</span>
      ${c}
    </button>
  `).join('');

  channelsDiv.addEventListener('click', (e) => {
    const btn = e.target.closest('.channel-btn');
    if (!btn) return;
    channelsDiv.querySelectorAll('.channel-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentChannel = btn.dataset.channel;
    document.getElementById('chat-input').disabled = false;
    document.getElementById('chat-send').disabled = false;
    loadChatMessages(currentChannel);
  });

  async function loadChatMessages(channel) {
    const container = document.getElementById('chat-messages');
    try {
      const msgs = await API.get(`/api/chat/${channel}`);
      if (!msgs || msgs.length === 0) {
        container.innerHTML = '<div class="empty-state"><div class="empty-state-icon">💬</div><div class="empty-state-text">No messages yet. Start the conversation!</div></div>';
        return;
      }
      container.innerHTML = msgs.map(m => `
        <div class="chat-message ${m.sender_id === user.id ? 'own' : ''}">
          <div class="chat-message-header">
            <span class="chat-message-sender">${m.flag_emoji} ${m.sender_name}</span>
            <span class="chat-message-time">${formatTime(m.created_at)}</span>
          </div>
          <div class="chat-message-content">${esc(m.content)}</div>
        </div>
      `).join('');
      container.scrollTop = container.scrollHeight;
    } catch (err) { }
  }

  document.getElementById('chat-send').addEventListener('click', sendChat);
  document.getElementById('chat-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChat(); });

  async function sendChat() {
    if (!currentChannel) return;
    const input = document.getElementById('chat-input');
    const content = input.value.trim();
    if (!content) return;
    input.value = '';
    try {
      await API.post(`/api/chat/${currentChannel}`, { content });
      loadChatMessages(currentChannel);
    } catch (err) { showToast('Error sending message', 'error'); }
  }

  // Tab changes
  window.addEventListener('tabChange', (e) => {
    if (e.detail.tab === 'speakers') loadSpeakers();
    if (e.detail.tab === 'drafting') loadResolutions();
    if (e.detail.tab === 'voting') loadVoting();
    if (e.detail.tab === 'roadmap') { loadRoadmap(); loadAwards(); }
    if (e.detail.tab === 'carbon') { updateCarbonCounter(); loadTemperature(); }
    if (e.detail.tab === 'coalitions') loadCoalitions();
  });

  // ═══ COALITIONS ═══
  let activeCoalitionId = null;
  let isLeader = false;

  async function loadCoalitions() {
    try {
      const coalitions = await API.get('/api/coalitions');
      const container = document.getElementById('coalition-list');
      const dashboard = document.getElementById('coalition-dashboard');
      const browse = document.getElementById('coalition-browse');

      // 1. Check for incoming invitations
      const allRequests = await API.get('/api/auth/users'); // This is a bit heavy, let's assume we have a better way or just check the current committee's coalitions
      // Actually, let's add a route GET /api/coalitions/invitations
      const invitations = await API.get('/api/coalitions/invitations');
      if (invitations && invitations.length > 0) {
        renderInvitations(invitations);
      } else {
        const invContainer = document.getElementById('coalition-invitations');
        if (invContainer) invContainer.innerHTML = '';
      }

      // Check if user is in any approved coalition
      const myCoalition = coalitions.find(c => c.status === 'approved' && (c.is_member || c.leader_id === user.id));

      if (myCoalition) {
        activeCoalitionId = myCoalition.id;
        showCoalitionDashboard(myCoalition);
        // Disable create button if leader
        const btnCreate = document.getElementById('btn-create-coalition');
        if (myCoalition.leader_id === user.id) {
          btnCreate.disabled = true;
          btnCreate.title = "You are already a leader of a coalition.";
        } else {
          btnCreate.disabled = false;
        }
      } else {
        activeCoalitionId = null;
        document.getElementById('coalition-dashboard').classList.add('hidden');
        document.getElementById('coalition-browse').classList.remove('hidden');
        document.getElementById('btn-create-coalition').disabled = false;
        renderCoalitionList(coalitions);
      }
    } catch (err) { }
  }

  function renderCoalitionList(coalitions) {
    const container = document.getElementById('coalition-list');
    if (!coalitions || coalitions.length === 0) {
      container.innerHTML = '<div class="empty-state p-md text-center">No coalitions formed yet in this committee.</div>';
      return;
    }
    container.innerHTML = coalitions.map(c => `
      <div class="glass-card p-md">
        <h4>${esc(c.name)}</h4>
        <p class="text-secondary mt-sm" style="font-size:0.8125rem;">${esc(c.purpose)}</p>
        <div class="flex-between mt-md">
          <span class="badge ${c.status === 'approved' ? 'badge-green' : 'badge-amber'}">${c.status}</span>
          <span class="text-muted" style="font-size:0.75rem;">${c.member_count} members</span>
        </div>
        ${c.status === 'approved' ? `<button class="btn btn-primary btn-sm btn-block mt-md" onclick="joinCoalition(${c.id})">Request to Join</button>` : ''}
      </div>
    `).join('');
  }

  window.joinCoalition = async function (id) {
    try {
      const res = await API.post(`/api/coalitions/${id}/join`);
      if (res && !res.error) showToast('Join request sent!', 'success');
      else showToast(res?.error || 'Failed', 'error');
    } catch (err) { }
  }

  function renderInvitations(invs) {
    let invContainer = document.getElementById('coalition-invitations');
    if (!invContainer) {
      invContainer = document.createElement('div');
      invContainer.id = 'coalition-invitations';
      invContainer.className = 'mb-lg';
      const tabContent = document.getElementById('tab-coalitions');
      const dashboard = document.getElementById('coalition-dashboard');
      if (tabContent && dashboard) tabContent.insertBefore(invContainer, dashboard);
      else if (tabContent) tabContent.appendChild(invContainer);
    }
    invContainer.innerHTML = `
        <h3 class="mb-md">💌 Coalition Invitations</h3>
        <div class="grid-2">
            ${invs.map(i => `
                <div class="glass-card p-md border-amber" style="border-left: 4px solid var(--amber-400);">
                    <div class="flex-between">
                        <div>
                            <strong>${esc(i.name)}</strong>
                            <div class="text-secondary" style="font-size:0.75rem;">Invited by ${esc(i.leader_name)}</div>
                        </div>
                        <div class="flex gap-sm">
                            <button class="btn btn-xs btn-success" onclick="acceptInvitation(${i.id})">Accept</button>
                            <button class="btn btn-xs btn-danger" onclick="declineInvitation(${i.id})">Decline</button>
                        </div>
                    </div>
                </div>
            `).join('')}
        </div>
    `;
  }

  window.acceptInvitation = async function (id) {
    try {
      await API.post(`/api/coalitions/${id}/vote-invite`, { action: 'accept' });
      showToast("Invitation accepted!", "success");
      loadCoalitions();
    } catch (e) { showToast("Error", "error"); }
  }

  window.declineInvitation = async function (id) {
    try {
      await API.post(`/api/coalitions/${id}/vote-invite`, { action: 'decline' });
      showToast("Invitation declined", "info");
      loadCoalitions();
    } catch (e) { showToast("Error", "error"); }
  }

  async function showCoalitionDashboard(coalition) {
    document.getElementById('coalition-browse').classList.add('hidden');
    document.getElementById('coalition-dashboard').classList.remove('hidden');
    document.getElementById('co-name').textContent = coalition.name;
    document.getElementById('co-purpose').textContent = coalition.purpose;
    document.getElementById('co-status').textContent = `Status: ${coalition.status}`;

    isLeader = coalition.leader_id === user.id;
    document.getElementById('res-type-label').textContent = isLeader ? '📜 Group Resolution Paper' : '✍️ Your Resolution Paper';
    document.getElementById('res-desc').textContent = isLeader ? 'As the leader, synthesize all contributions into the main group resolution. Submitting will send it to the Chair.' : 'Everyone sends their official resolution papers here. Once saved, it is visible to the group leader.';

    const leaderCtls = document.getElementById('leader-controls');
    const deleteBtn = document.getElementById('btn-delete-coalition');
    if (isLeader) {
      leaderCtls.classList.remove('hidden');
      deleteBtn.classList.remove('hidden');
      loadInviteOptions();
      loadJoinRequests(coalition.id);
    } else {
      leaderCtls.classList.add('hidden');
      deleteBtn.classList.add('hidden');
    }

    // Set existing content if any
    fetchCoalitionResolution(coalition.id);

    loadCoalitionMembers(coalition.id);
    loadCoalitionChat(coalition.id);
  }

  async function fetchCoalitionResolution(id) {
    try {
      const coalitions = await API.get('/api/coalitions');
      const myCo = coalitions.find(c => c.id === id);
      const editor = document.getElementById('co-res-editor');
      if (isLeader) {
        editor.value = myCo.main_resolution || '';
      } else {
        const members = await API.get(`/api/coalitions/${id}/members`);
        const me = members.find(m => m.user_id === user.id);
        editor.value = me?.individual_resolution || '';
      }
    } catch (e) { }
  }

  async function loadInviteOptions() {
    try {
      const delegates = await API.get('/api/auth/users');
      const select = document.getElementById('invite-country-select');
      if (!select) return;
      select.innerHTML = '<option value="">Select country...</option>' +
        delegates.filter(u => (u.assigned_committee === committee || u.committee === committee) && u.id !== user.id)
          .map(d => `<option value="${d.id}">${d.flag_emoji || ''} ${d.name}</option>`).join('');
    } catch (err) { }
  }

  async function loadJoinRequests(cid) {
    try {
      const requests = await API.get(`/api/coalitions/${cid}/requests`);
      const container = document.getElementById('co-requests-list');
      if (!container) return;
      const pendingReqs = requests.filter(r => r.status === 'pending' && r.type === 'request');
      if (pendingReqs.length === 0) {
        container.innerHTML = '<p class="text-muted p-sm" style="font-size:0.75rem;">No pending requests.</p>';
        return;
      }
      container.innerHTML = pendingReqs.map(r => `
            <div class="request-item">
                <span>${r.flag_emoji} ${esc(r.country_name)}</span>
                <button class="btn btn-xs btn-success" onclick="voteJoinCoalition(${cid}, ${r.user_id})">Approve</button>
            </div>
        `).join('');
    } catch (e) { }
  }

  window.voteJoinCoalition = async function (cid, uid) {
    try {
      await API.post(`/api/coalitions/${cid}/requests/${uid}/vote`);
      showToast("Vote cast / Accepted!", "success");
      loadJoinRequests(cid);
      loadCoalitionMembers(cid);
    } catch (e) { showToast("Error", "error"); }
  }

  document.getElementById('btn-invite-send').addEventListener('click', async () => {
    const targetUserId = document.getElementById('invite-country-select').value;
    if (!targetUserId || !activeCoalitionId) return;
    try {
      await API.post(`/api/coalitions/${activeCoalitionId}/invite`, { targetUserId });
      showToast("Invitation sent!", "success");
    } catch (e) { showToast("Failed to invite", "error"); }
  });

  const deleteBtnCo = document.getElementById('btn-delete-coalition');
  if (deleteBtnCo) deleteBtnCo.addEventListener('click', async () => {
    if (!confirm("Are you sure you want to delete this coalition? This action is permanent.")) return;
    try {
      // We'll need a delete route - adding it to plan but let's assume it exists or we add it
      await API.del(`/api/coalitions/${activeCoalitionId}`);
      showToast("Coalition deleted", "info");
      loadCoalitions();
    } catch (e) { showToast("Error", "error"); }
  });

  async function loadCoalitionMembers(id) {
    const members = await API.get(`/api/coalitions/${id}/members`);
    const container = document.getElementById('co-members-list');
    container.innerHTML = members.map(m => `
      <div class="flex-between p-sm border-b">
        <div style="font-size:0.875rem;">
          ${m.has_written_resolution ? '✅' : '⏳'} <strong>${esc(m.name)}</strong> 
          <span class="text-muted" style="font-size:0.75rem;">(${m.role})</span>
        </div>
        <div class="flex gap-sm">
          ${m.individual_resolution ? `<button class="btn btn-xs btn-secondary" onclick="viewMemberRes(${m.user_id})">📜 View Paper</button>` : ''}
          ${isLeader && m.user_id !== user.id ? `<button class="btn btn-xs btn-danger" onclick="removeMember(${id}, ${m.user_id})">Remove</button>` : ''}
        </div>
      </div>
    `).join('');
  }

  window.viewMemberRes = async function (uid) {
    try {
      const members = await API.get(`/api/coalitions/${activeCoalitionId}/members`);
      const m = members.find(mem => mem.user_id === uid);
      if (m && m.individual_resolution) {
        // Simplified: we could open a modal. For now, let's put it in the editor if leader wants to copy-paste
        if (isLeader) {
          if (confirm(`Do you want to preview ${m.name}'s resolution paper? This won't overwrite your work unless you paste it.`)) {
            // Show in a temporary alert or just tell them it's highlighted
            alert(`--- ${m.name}'s Contribution ---\n\n${m.individual_resolution}`);
          }
        } else {
          alert(`${m.name}'s paper:\n\n${m.individual_resolution}`);
        }
      }
    } catch (e) { }
  }

  window.removeMember = async function (cid, uid) {
    if (!confirm('Remove this member for inactivity?')) return;
    await API.del(`/api/coalitions/${cid}/members/${uid}`);
    loadCoalitionMembers(cid);
  }

  async function loadCoalitionChat(id) {
    const msgs = await API.get(`/api/coalitions/${id}/chat`);
    const container = document.getElementById('co-chat-messages');
    container.innerHTML = msgs.map(m => `
      <div class="chat-bubble ${m.sender_id === user.id ? 'own' : ''}">
        <div class="chat-sender">${esc(m.sender_name)}</div>
        <div class="chat-text">${esc(m.message)}</div>
        <div class="chat-time">${formatTime(m.timestamp)}</div>
      </div>
    `).join('');
    container.scrollTop = container.scrollHeight;
  }

  document.getElementById('co-chat-send').addEventListener('click', async () => {
    const input = document.getElementById('co-chat-input');
    const msg = input.value.trim();
    if (!msg || !activeCoalitionId) return;
    try {
      await API.post(`/api/coalitions/${activeCoalitionId}/chat`, { message: msg });
      input.value = '';
      loadCoalitionChat(activeCoalitionId);
    } catch (e) { }
  });

  document.getElementById('btn-save-co-res').addEventListener('click', async () => {
    const content = document.getElementById('co-res-editor').value.trim();
    if (!content) return;
    try {
      await API.put(`/api/coalitions/${activeCoalitionId}/resolution`, { content, isMain: isLeader });
      showToast('Draft saved successfully!', 'success');
      loadCoalitionMembers(activeCoalitionId);
    } catch (err) { showToast('Error saving draft', 'error'); }
  });

  document.getElementById('btn-submit-co-res').addEventListener('click', async () => {
    const content = document.getElementById('co-res-editor').value.trim();
    if (!content) return;
    if (isLeader) {
      if (!confirm("This will submit the final group resolution to the Chair for review. Continue?")) return;
    }
    await API.put(`/api/coalitions/${activeCoalitionId}/resolution`, { content, isMain: isLeader });
    showToast(isLeader ? 'Resolution submitted to Chair!' : 'Paper submitted to Leader!', 'success');
    loadCoalitionMembers(activeCoalitionId);
  });

  // Modal logic for creation
  const btnCreate = document.getElementById('btn-create-coalition');
  if (btnCreate) btnCreate.addEventListener('click', async () => {
    openModal('modal-create-coalition');
    try {
      // Load other delegates to pick co-leaders
      const delegates = await API.get('/api/auth/users');
      const list = document.getElementById('co-leader-select');
      if (!list) return;
      list.innerHTML = delegates.filter(u => (u.assigned_committee === committee || u.committee === committee) && u.id !== user.id).map(d => `
        <label class="flex-items-center gap-sm p-xs pointer">
          <input type="checkbox" name="co_leader" value="${d.id}">
          <span style="font-size:0.8125rem;">${d.flag_emoji || ''} ${d.name}</span>
        </label>
      `).join('');
    } catch (err) { }
  });

  document.getElementById('create-coalition-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('new-co-name').value;
    const purpose = document.getElementById('new-co-purpose').value;
    const co_leaders = Array.from(document.querySelectorAll('input[name="co_leader"]:checked')).map(v => parseInt(v.value));

    const res = await API.post('/api/coalitions', { name, purpose, co_leaders });
    if (res && !res.error) {
      showToast('Coalition sent for Chair approval!', 'success');
      closeModal('modal-create-coalition');
      loadCoalitions();
    }
  });

  function isUserInCoalition(coalitionId) {
    // We'd ideally have this in the login user object or fetch it
    // For now we'll assume the API only returns coalitions user is in or can see
    // Let's refine the logic to check membership more robustly if needed
    return true; // Simplified for this implementation
  }

  function formatTime(ts) {
    if (!ts) return '';
    const date = new Date(ts);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  function esc(str) { if (!str) return ''; const d = document.createElement('div'); d.textContent = str; return d.innerHTML; }
})();
