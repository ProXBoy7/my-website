// ═══════════════════════════════════════════
// PAPERLESS COP v3 — Chair Dashboard Logic
// Floor Control: Timer, Speakers, Gavel, Amendments
// ═══════════════════════════════════════════

(function () {
    if (!Auth.requireAuth()) return;
    if (!Auth.isChair() && !Auth.isSecretariat()) { window.location.href = Auth.getDashboard(); return; }

    const user = Auth.getUser();
    const committee = user.assigned_committee || user.committee;
    let countriesList = [];
    let currentResolutionId = null;

    // Init
    initHeader();
    initTabs();

    const subtitleEl = document.getElementById('chair-subtitle');
    if (subtitleEl) subtitleEl.textContent = `Floor Control — ${committee}`;

    // Set profile info
    const pFields = { 'profile-flag': user.flag_emoji, 'profile-name': user.name, 'profile-bloc': user.bloc };
    Object.entries(pFields).forEach(([id, val]) => { const el = document.getElementById(id); if (el) el.textContent = val || '—'; });

    loadCountries();
    loadSpeakers();
    loadReviewQueue();
    loadResolutions();
    loadVotingControl();
    loadCoalitionRequests();
    pollTimer();

    // Polling
    setInterval(loadSpeakers, 2000);
    setInterval(pollTimer, 1000);
    setInterval(loadReviewQueue, 5000);
    setInterval(loadCoalitionRequests, 10000);
    setInterval(loadPhase, 30000);
    loadPhase();

    // ═══ PHASE ═══
    async function loadPhase() {
        try {
            const data = await API.get(`/api/phase?committee=${encodeURIComponent(committee)}`);
            if (data) {
                const btns = document.querySelectorAll('#phase-btns .phase-btn-sm');
                btns.forEach(btn => {
                    const p = parseInt(btn.dataset.phase);
                    btn.classList.toggle('active', p === data.phase);
                });
            }
        } catch (e) { }
    }

    document.querySelectorAll('#phase-btns .phase-btn-sm').forEach(btn => {
        btn.addEventListener('click', async () => {
            const phase = parseInt(btn.dataset.phase);
            try {
                const res = await API.patch('/api/phase', { phase, committee });
                if (res && !res.error) {
                    showToast(`Phase updated to ${phase}`, 'success');
                    loadPhase();
                } else { showToast(res?.error || 'Failed', 'error'); }
            } catch (err) { showToast('Error', 'error'); }
        });
    });

    const gavelHeader = document.getElementById('btn-gavel-header');
    if (gavelHeader) gavelHeader.addEventListener('click', () => document.getElementById('btn-gavel').click());

    // ═══ COUNTRIES ═══
    async function loadCountries() {
        try {
            const countries = await API.get('/api/auth/countries');
            if (!countries) return;
            countriesList = countries.filter(c => c.committee === committee && c.role === 'delegate');
            const select = document.getElementById('speaker-country-select');
            countriesList.forEach(c => {
                const opt = document.createElement('option');
                opt.value = c.id;
                opt.textContent = `${c.flag_emoji} ${c.name} (${c.bloc || ''})`;
                select.appendChild(opt);
            });
        } catch (err) { }
    }

    // ═══ GAVEL ═══
    document.getElementById('btn-gavel').addEventListener('click', async () => {
        try {
            const result = await API.post(`/api/phase/gavel/${committee}`);
            if (result && !result.error) {
                showToast(`🔨 Gavel struck for ${committee}!`, 'success');
                const flash = document.createElement('div');
                flash.className = 'gavel-flash';
                document.body.appendChild(flash);
                setTimeout(() => flash.remove(), 800);
                if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
            } else { showToast(result?.error || 'Failed', 'error'); }
        } catch (err) { showToast('Error', 'error'); }
    });

    // ═══ SPEAKER TIMER ═══
    function formatTimer(sec) {
        const m = Math.floor(sec / 60);
        const s = sec % 60;
        return `${m}:${s < 10 ? '0' : ''}${s}`;
    }

    // ═══ COALITIONS ═══
    async function loadCoalitionRequests() {
        const container = document.getElementById('coalition-requests-list');
        if (!container) return;
        try {
            const list = await API.get('/api/coalitions');
            const pending = list.filter(c => c.status === 'pending');
            if (pending.length === 0) {
                container.innerHTML = '<div class="empty-state p-md text-center">No pending coalition requests.</div>';
                return;
            }
            container.innerHTML = pending.map(c => `
                <div class="glass-card p-md mb-md">
                    <div class="flex-between">
                        <div>
                            <h4 style="margin:0;">${esc(c.name)}</h4>
                            <p class="text-secondary mt-sm" style="font-size:0.875rem;">${esc(c.purpose)}</p>
                            <p class="text-muted" style="font-size:0.75rem;">Started by: ${esc(c.leader_name)}</p>
                        </div>
                        <div class="flex gap-sm">
                            <button class="btn btn-success btn-sm" onclick="approveCoalition(${c.id})">Approve</button>
                            <button class="btn btn-danger btn-sm" onclick="rejectCoalition(${c.id})">Reject</button>
                        </div>
                    </div>
                </div>
            `).join('');
        } catch (err) { }
    }

    window.approveCoalition = async function (id) {
        if (!confirm('Approve this coalition?')) return;
        const res = await API.post(`/api/coalitions/${id}/approve`);
        if (res && !res.error) {
            showToast('Coalition approved!', 'success');
            loadCoalitionRequests();
        }
    };

    window.rejectCoalition = async function (id) {
        if (!confirm('Reject this coalition?')) return;
        // For now reject just deletes or updates status to rejected
        // We'll just delete it for simplicity in this MVP
        const res = await API.del(`/api/coalitions/${id}`);
        showToast('Request rejected', 'info');
        loadCoalitionRequests();
    };

    function esc(str) { if (!str) return ''; const d = document.createElement('div'); d.textContent = str; return d.innerHTML; }

    async function pollTimer() {
        try {
            const data = await API.get(`/api/speakers/timer/${committee}`);
            if (!data) return;

            const remaining = data.seconds_remaining !== undefined ? data.seconds_remaining : parseManualTime();
            document.getElementById('timer-display').textContent = formatTimer(remaining);

            // Timer bar — scale relative to the entered manual duration
            const maxSec = parseManualTime() || 90;
            const pct = Math.min(100, (remaining / maxSec) * 100);
            const bar = document.getElementById('timer-bar');
            bar.style.width = `${pct}%`;
            bar.className = 'timer-bar' + (pct < 20 ? ' critical' : pct < 50 ? ' warning' : '');

            // Auto-next toggle
            if (document.getElementById('toggle-auto-next')) {
                document.getElementById('toggle-auto-next').checked = !!data.auto_next;
            }

            // Speaker label
            if (data.current_speaker_id) {
                const speaker = countriesList.find(c => c.id === data.current_speaker_id);
                document.getElementById('timer-speaker-label').textContent =
                    speaker ? `${speaker.flag_emoji} ${speaker.name} is speaking` : 'Speaker active';
            } else {
                document.getElementById('timer-speaker-label').textContent = 'No speaker active';
            }
        } catch (err) { }
    }

    function parseManualTime() {
        const input = document.getElementById('timer-manual-input');
        if (!input) return 90;
        const val = input.value.trim();
        const parts = val.split(':');
        if (parts.length === 2) {
            const m = parseInt(parts[0]) || 0;
            const s = parseInt(parts[1]) || 0;
            return m * 60 + s;
        }
        return parseInt(val) || 90;
    }

    document.getElementById('btn-timer-start').addEventListener('click', async () => {
        const db = await API.get(`/api/speakers?committee=${committee}`);
        const speaking = db ? db.find(s => s.status === 'speaking') : null;
        const seconds = parseManualTime();
        try {
            await API.post(`/api/speakers/timer/${committee}`, {
                action: 'start', speaker_id: speaking?.country_id || null, seconds
            });
        } catch (err) { showToast('Error', 'error'); }
    });

    document.getElementById('btn-timer-stop').addEventListener('click', async () => {
        try { await API.post(`/api/speakers/timer/${committee}`, { action: 'stop' }); }
        catch (err) { showToast('Error', 'error'); }
    });

    document.getElementById('btn-timer-reset').addEventListener('click', async () => {
        const alwaysFrom = document.getElementById('toggle-always-start-from')?.checked;
        const seconds = alwaysFrom ? parseManualTime() : 0;
        try { await API.post(`/api/speakers/timer/${committee}`, { action: 'reset', seconds }); }
        catch (err) { showToast('Error', 'error'); }
    });

    document.getElementById('toggle-auto-next').addEventListener('change', async () => {
        try { await API.post(`/api/speakers/timer/${committee}`, { action: 'toggle_auto_next' }); }
        catch (err) { }
    });

    // ═══ SPEAKERS ═══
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
        <div class="speaker-item ${s.status === 'speaking' ? 'speaking' : ''}">
          <div class="speaker-position">${s.status === 'speaking' ? '🎙️' : s.position}</div>
          <div class="speaker-info">
            <div class="speaker-name">${s.flag_emoji} ${s.country_name}</div>
            <div class="speaker-topic">${s.topic} • ${s.bloc || ''}</div>
          </div>
          <div class="flex gap-sm">
            ${s.status === 'waiting' ? `<button class="btn btn-sm btn-success" onclick="setSpeakerStatus(${s.id}, 'speaking')">🎙️</button>` : ''}
            ${s.status === 'speaking' ? `<button class="btn btn-sm btn-secondary" onclick="setSpeakerStatus(${s.id}, 'done')">✓</button>` : ''}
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
            const result = await API.post('/api/speakers', { country_id: parseInt(countryId), topic, committee_id: committee });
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
        try { await API.del(`/api/speakers/${id}`); loadSpeakers(); }
        catch (err) { showToast('Error', 'error'); }
    };

    // ═══ AMENDMENTS ═══
    async function loadReviewQueue() {
        const container = document.getElementById('review-queue');
        const countEl = document.getElementById('pending-count');
        try {
            const amendments = await API.get(`/api/amendments/queue/pending?committee=${committee}`);
            if (!amendments || amendments.length === 0) {
                container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">📋</div><div class="empty-state-text">No pending amendments.</div></div>`;
                countEl.textContent = '0 pending';
                return;
            }
            countEl.textContent = `${amendments.length} pending`;
            container.innerHTML = amendments.map(a => `
        <div class="review-item ${a.type}">
          <div class="review-meta">
            <span class="badge ${a.type === 'addition' ? 'badge-green' : a.type === 'deletion' ? 'badge-red' : 'badge-amber'}">${a.type.toUpperCase()}</span>
            <strong>${a.flag_emoji} ${a.country_name}</strong>
            <span class="text-muted">on "${esc(a.resolution_title)}" • Line ${a.line_number}</span>
          </div>
          ${a.proposed_text ? `<div class="review-text" style="border-left:3px solid var(--earth-400);">${esc(a.proposed_text)}</div>` : ''}
          <div class="review-actions">
            <button class="btn btn-sm btn-success" onclick="reviewAmendment(${a.id}, 'approved')">✅ Approve</button>
            <button class="btn btn-sm btn-danger" onclick="reviewAmendment(${a.id}, 'rejected')">❌ Reject</button>
          </div>
        </div>
      `).join('');
        } catch (err) { }
    }

    window.reviewAmendment = async function (id, status) {
        try {
            await API.patch(`/api/amendments/${id}/review`, { status });
            showToast(`Amendment ${status}!`, status === 'approved' ? 'success' : 'info');
            loadReviewQueue();
        } catch (err) { showToast('Error', 'error'); }
    };

    // ═══ RESOLUTIONS ═══
    async function loadResolutions() {
        const container = document.getElementById('resolutions-list');
        if (!container) return;
        try {
            const resolutions = await API.get(`/api/resolutions?committee=${committee}`);
            if (!resolutions || resolutions.length === 0) {
                container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">📝</div><div class="empty-state-text">No resolutions for ${committee} yet.</div></div>`;
                return;
            }
            container.innerHTML = resolutions.map(r => `
        <div class="glass-card resolution-card" onclick="viewResolution(${r.id})">
          <div class="resolution-header">
            <div>
              <h3>${esc(r.title)}</h3>
              <p class="text-muted mt-sm" style="font-size:0.8125rem;">by ${r.flag_emoji} ${r.author_name} • v${r.version}</p>
            </div>
            <span class="badge ${r.status === 'adopted' ? 'badge-green' : 'badge-blue'}">${r.status}</span>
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
        await loadAmendmentsRes(id);
        await loadHeatmap(id);
    };

    document.getElementById('btn-back-to-list-res').addEventListener('click', () => {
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
        </div>
      `).join('');

            const sponsorsDiv = document.getElementById('detail-sponsors');
            if (r.sponsors && r.sponsors.length > 0) {
                sponsorsDiv.innerHTML = '<strong>Sponsors:</strong> ' + r.sponsors.map(s => `${s.flag_emoji} ${s.country_name}`).join(', ');
            } else { sponsorsDiv.innerHTML = '<span class="text-muted">No sponsors yet.</span>'; }
        } catch (err) { }
    }

    async function loadHeatmap(resId) {
        try {
            const data = await API.get(`/api/feedback/heatmap/${resId}`);
            if (!data || !data.paragraphs) return;
            const bar = document.getElementById('heatmap-bar-res');
            if (!bar) return;
            bar.innerHTML = data.paragraphs.map(p => {
                const total = p.sustain + p.object + p.no_response;
                const sP = total > 0 ? (p.sustain / total) * 100 : 0;
                const oP = total > 0 ? (p.object / total) * 100 : 0;
                return `<div class="heatmap-segment" style="background:linear-gradient(to right, #4ade80 ${sP}%, #ef4444 ${sP}% ${sP + oP}%, #374151 ${sP + oP}% 100%)" title="P${p.index + 1}: ${p.sustain} sustain, ${p.object} object"></div>`;
            }).join('');
        } catch (err) { }
    }

    async function loadAmendmentsRes(resId) {
        const container = document.getElementById('amendment-list-res');
        const countEl = document.getElementById('amendment-count-res');
        if (!container) return;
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

    // ═══ VOTING ═══
    async function loadVotingControl() {
        const container = document.getElementById('voting-control-list');
        try {
            const resolutions = await API.get(`/api/resolutions?committee=${committee}`);
            if (!resolutions || resolutions.length === 0) {
                container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🗳️</div><div class="empty-state-text">No resolutions to vote on.</div></div>`;
                return;
            }
            let html = '';
            for (const r of resolutions) {
                const results = await API.get(`/api/voting/${r.id}/results`);
                html += `
          <div class="glass-card p-lg mb-md">
            <div class="flex-between mb-md">
              <div><h3>${esc(r.title)}</h3><span class="badge ${r.status === 'adopted' ? 'badge-green' : 'badge-blue'}">${r.status}</span></div>
              <button class="btn btn-sm ${r.voting_open ? 'btn-danger' : 'btn-primary'}" onclick="toggleVoting(${r.id})">
                ${r.voting_open ? '🔒 Close' : '🗳️ Open'}
              </button>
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
          </div>`;
            }
            container.innerHTML = html;
        } catch (err) { }
    }

    window.toggleVoting = async function (resId) {
        try {
            const result = await API.patch(`/api/voting/${resId}/toggle`);
            if (result && !result.error) { showToast(result.message, 'success'); loadVotingControl(); }
            else { showToast(result?.error || 'Failed', 'error'); }
        } catch (err) { showToast('Error', 'error'); }
    };

    // ═══ COALITIONS (CHAIR) ═══
    async function loadCoalitionRequests() {
        const container = document.getElementById('coalition-requests-list');
        if (!container) return;
        try {
            const list = await API.get(`/api/coalitions?committee=${encodeURIComponent(committee)}`);
            if (!list || list.length === 0) {
                container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🤝</div><div class="empty-state-text">No coalition activity for this committee.</div></div>`;
                return;
            }

            const pending = list.filter(c => c.status === 'pending');
            const approved = list.filter(c => c.status === 'approved');

            let html = '';
            if (pending.length > 0) {
                html += `<h4 class="mb-md" style="color:var(--amber-400);">⏳ Pending Approval</h4>`;
                html += pending.map(c => `
                  <div class="glass-card mb-md p-lg">
                    <div class="flex-between">
                      <div>
                        <h3>${esc(c.name)}</h3>
                        <p class="text-secondary mt-sm">${esc(c.purpose)}</p>
                        <p class="text-muted mt-sm" style="font-size:0.75rem;">Leader: ${c.leader_name} (${c.leader_country})</p>
                      </div>
                      <div class="flex gap-sm">
                        <button class="btn btn-sm btn-success" onclick="approveCoalition(${c.id})">✅ Approve</button>
                        <button class="btn btn-sm btn-danger" onclick="rejectCoalition(${c.id})">❌ Reject</button>
                      </div>
                    </div>
                  </div>
                `).join('');
            }

            if (approved.length > 0) {
                html += `<h4 class="mb-md mt-lg" style="color:var(--green-400);">✅ Active Coalitions</h4>`;
                for (const c of approved) {
                    const members = await API.get(`/api/coalitions/${c.id}/members`);
                    html += `
                      <div class="glass-card mb-md p-lg">
                        <div class="flex-between mb-md">
                          <div>
                            <h3>${esc(c.name)}</h3>
                            <p class="text-secondary mt-sm">${esc(c.purpose)}</p>
                          </div>
                          <button class="btn btn-sm btn-danger" onclick="rejectCoalition(${c.id})">Dissolve</button>
                        </div>
                        <div class="member-pills flex-wrap gap-sm">
                          <strong>Members:</strong>
                          ${(members || []).map(m => `
                            <span class="badge badge-secondary">${m.flag_emoji} ${esc(m.name)}</span>
                          `).join('')}
                        </div>
                      </div>
                    `;
                }
            }

            if (html === '') {
                container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🤝</div><div class="empty-state-text">No active or pending coalitions.</div></div>`;
            } else {
                container.innerHTML = html;
            }
        } catch (err) {
            container.innerHTML = '<p class="text-muted">Error loading coalitions.</p>';
        }
    }

    window.approveCoalition = async function (id) {
        try {
            await API.patch(`/api/coalitions/${id}/approve`, { status: 'approved' });
            showToast('Coalition approved!', 'success');
            loadCoalitionRequests();
        } catch (err) { showToast('Approval failed', 'error'); }
    };

    window.rejectCoalition = async function (id) {
        if (!confirm('Are you sure you want to reject/dissolve this coalition?')) return;
        try {
            await API.del(`/api/coalitions/${id}`);
            showToast('Coalition removed', 'info');
            loadCoalitionRequests();
        } catch (err) { showToast('Rejection failed', 'error'); }
    };

    // ═══ SUPPORT (CHAIR) ═══
    const supportForm = document.getElementById('support-form');
    if (supportForm) {
        // Auto-fill room and country
        const roomInput = document.getElementById('support-room');
        if (roomInput) roomInput.value = user.bloc || '—';

        supportForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const body = {
                category: document.getElementById('support-category').value,
                table_number: document.getElementById('support-table').value,
                description: document.getElementById('support-description').value
            };
            try {
                const res = await API.post('/api/support', body);
                if (res.success) {
                    showToast('Support request sent!', 'success');
                    closeModal('modal-call-manager');
                    supportForm.reset();
                }
            } catch (err) { showToast('Request failed', 'error'); }
        });
    }

    // Tab changes
    window.addEventListener('tabChange', (e) => {
        if (e.detail.tab === 'speakers') loadSpeakers();
        if (e.detail.tab === 'amendments') loadReviewQueue();
        if (e.detail.tab === 'resolutions') loadResolutions();
        if (e.detail.tab === 'voting') loadVotingControl();
        if (e.detail.tab === 'awards') loadAwardsChair();
        if (e.detail.tab === 'coalitions') loadCoalitionRequests();
        if (e.detail.tab === 'chat') {
            const chList = document.getElementById('chat-channels');
            if (chList.children.length === 0) {
                // Select the first channel by default if chat tab is opened
                const firstChannelBtn = chList.querySelector('.channel-btn');
                if (firstChannelBtn) {
                    firstChannelBtn.click();
                }
            }
        }
    });

    // ═══ AWARDS (CHAIR) ═══
    let awardDelegatesChair = [];

    async function prepareAwardFormChair() {
        const commInput = document.getElementById('award-committee-chair');
        if (commInput) commInput.value = committee;

        try {
            const users = await API.get('/api/auth/users');
            if (!users) return;

            const delMenu = document.getElementById('award-winner-chair');
            if (!delMenu) return;
            delMenu.innerHTML = '<option value="">— Select Winner —</option>';

            // Filter isDeleg: specifically DELEGATE or null/undefined role
            const isDeleg = (r) => !r || r === 'DELEGATE';
            users.filter(u => isDeleg(u.system_role) && (u.assigned_committee === committee || u.committee === committee)).forEach(u => {
                const opt = document.createElement('option');
                opt.value = u.id;
                opt.dataset.fullname = u.full_name || u.name;
                opt.textContent = `${u.flag_emoji || ''} ${u.name} — ${u.country_name || u.name}`;
                delMenu.appendChild(opt);
            });
        } catch (err) { }
    }

    // Auto-fill name on winner select
    const awardWinnerChairSelect = document.getElementById('award-winner-chair');
    if (awardWinnerChairSelect) {
        awardWinnerChairSelect.addEventListener('change', (e) => {
            const nameInput = document.getElementById('award-name-chair');
            const opt = e.target.options[e.target.selectedIndex];
            if (nameInput && opt && opt.dataset.fullname) {
                nameInput.value = opt.dataset.fullname;
            } else if (nameInput) {
                nameInput.value = '';
            }
        });
    }

    async function loadAwardsChair() {
        const container = document.getElementById('awards-chair-list');
        if (!container) return;
        try {
            const awards = await API.get('/api/awards');
            // Filter to this committee only
            const myAwards = (awards || []).filter(a => a.committee === committee);
            if (myAwards.length === 0) {
                container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">🏆</div><div class="empty-state-text">No awards yet. Create one for your delegates!</div></div>`;
                return;
            }
            container.innerHTML = myAwards.map(a => {
                const icon = a.category === 'Best Delegate' ? '🏅' : a.category === 'Best Eco-Solution' ? '🌱' : '📄';
                return `
                <div class="glass-card p-lg mb-md flex-between">
                    <div class="flex gap-md" style="align-items:center;">
                        <span style="font-size:2rem;">${icon}</span>
                        <div>
                            <strong>${esc(a.category)}</strong>
                            <div class="text-secondary" style="font-size:0.875rem;">
                                ${a.winner_name ? esc(a.winner_name) : ''} ${a.notes ? `— ${esc(a.notes)}` : ''}
                            </div>
                        </div>
                    </div>
                    <div class="flex gap-sm">
                        ${a.certificate_url ? `<a href="${a.certificate_url}" target="_blank" class="btn btn-sm btn-secondary">📄 Cert</a>` : ''}
                        ${!a.announced ? `<button class="btn btn-sm btn-amber" onclick="announceAwardChair(${a.id})">📢</button>` : '<span class="badge badge-green">Live</span>'}
                        <button class="btn btn-sm btn-danger" onclick="deleteAwardChair(${a.id})">✕</button>
                    </div>
                </div>`;
            }).join('');
        } catch (err) { }
    }

    const newAwardBtnChair = document.getElementById('btn-new-award-chair');
    if (newAwardBtnChair) newAwardBtnChair.addEventListener('click', () => {
        prepareAwardFormChair();
        openModal('modal-award-chair');
    });

    const awardFormChair = document.getElementById('award-form-chair');
    if (awardFormChair) awardFormChair.addEventListener('submit', async (e) => {
        e.preventDefault();
        const formData = new FormData();
        formData.append('category', document.getElementById('award-category-chair').value);
        formData.append('committee', committee);

        const winnerId = document.getElementById('award-winner-chair').value;
        if (winnerId) formData.append('winner_country_id', winnerId);

        const nameValue = document.getElementById('award-name-chair').value;
        if (nameValue) formData.append('winner_name', nameValue);

        const notes = document.getElementById('award-notes-chair').value.trim();
        if (notes) formData.append('notes', notes);

        const fileInput = document.getElementById('award-certificate-chair');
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
            if (response.ok) {
                showToast(`🏆 Award created!`, 'success');
                closeModal('modal-award-chair');
                awardFormChair.reset();
                loadAwardsChair();
            } else {
                showToast(result.error || 'Failed to create award', 'error');
            }
        } catch (err) {
            showToast('Error creating award', 'error');
        }
    });

    window.announceAwardChair = async function (id) {
        try {
            const result = await API.patch(`/api/awards/${id}/announce`);
            if (result && !result.error) { showToast('Award announced!', 'success'); loadAwardsChair(); }
            else { showToast(result?.error || 'Failed', 'error'); }
        } catch (err) { showToast('Error', 'error'); }
    };

    window.deleteAwardChair = async function (id) {
        if (!confirm('Delete this award?')) return;
        try {
            const result = await API.del(`/api/awards/${id}`);
            if (result && !result.error) { showToast('Award deleted', 'info'); loadAwardsChair(); }
            else { showToast(result?.error || 'Failed', 'error'); }
        } catch (err) { showToast('Error', 'error'); }
    };

    // ═══ CHAT ═══
    let currentChannel = null;
    let chatSse = null;
    const channels = ['General', committee, 'Chairs'];

    const channelsDiv = document.getElementById('chat-channels');
    if (channelsDiv) { // Added null check for channelsDiv
        channelsDiv.innerHTML = channels.map(c => `
        <button class="channel-btn" data-channel="${c}">
            ${c === 'General' ? '🌍 ' : c === 'Chairs' ? '🪑 ' : '🏛️ '}${c}
        </button>
        `).join('');

        channelsDiv.addEventListener('click', (e) => {
            const btn = e.target.closest('.channel-btn');
            if (!btn) return;
            channelsDiv.querySelectorAll('.channel-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentChannel = btn.dataset.channel;
            const emoji = currentChannel === 'General' ? '🌍' : currentChannel === 'Chairs' ? '🪑' : '🏛️';
            document.getElementById('chat-input').disabled = false;
            document.getElementById('chat-send').disabled = false;
            document.getElementById('chat-input').placeholder = `Message ${emoji} ${currentChannel}...`;
            if (chatSse) { chatSse.close(); chatSse = null; }
            loadChatMessages(currentChannel);
        });
    }

    async function loadChatMessages(channel) {
        const msgsDiv = document.getElementById('chat-messages');
        const emoji = channel === 'General' ? '🌍' : channel === 'Chairs' ? '🪑' : '🏛️';
        msgsDiv.innerHTML = '<div class="spinner"></div>';
        try {
            const msgs = await API.get(`/api/chat/${encodeURIComponent(channel)}`);
            if (!msgs || msgs.length === 0) {
                msgsDiv.innerHTML = `<div class="empty-state"><div class="empty-state-icon">💬</div><div class="empty-state-text">No messages in ${emoji} ${channel} yet.</div></div>`;
            } else {
                msgsDiv.innerHTML = msgs.map(m => `
                    <div class="chat-message">
                        <div class="chat-message-header">
                            <span class="chat-message-sender">${esc(m.sender_name)} ${m.flag_emoji || ''}</span>
                            <span class="chat-message-time">${new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                        <div class="chat-message-content">${desc(m.content)}</div>
                    </div>
                `).join('');
                msgsDiv.scrollTop = msgsDiv.scrollHeight;
            }

            chatSse = new EventSource(`/api/chat/${encodeURIComponent(channel)}/stream?token=${Auth.getToken()}`);
            chatSse.onmessage = (e) => {
                const data = JSON.parse(e.data);
                if (data.type === 'message') {
                    if (msgsDiv.querySelector('.empty-state')) msgsDiv.innerHTML = '';
                    const m = data.message;
                    msgsDiv.insertAdjacentHTML('beforeend', `
                        <div class="chat-message">
                            <div class="chat-message-header">
                                <span class="chat-message-sender">${esc(m.sender_name)} ${m.flag_emoji || ''}</span>
                                <span class="chat-message-time">${new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                            </div>
                            <div class="chat-message-content">${desc(m.content)}</div>
                        </div>
                    `);
                    msgsDiv.scrollTop = msgsDiv.scrollHeight;
                }
            };
        } catch (err) {
            msgsDiv.innerHTML = '<div class="text-muted p-md">Failed to load messages.</div>';
        }
    }

    async function sendChatMessage() {
        if (!currentChannel) return;
        const input = document.getElementById('chat-input');
        const content = input.value.trim();
        if (!content) return;

        input.value = '';
        input.disabled = true;
        try {
            await API.post(`/api/chat/${encodeURIComponent(currentChannel)}`, { content });
        } catch (err) { }
        input.disabled = false;
        input.focus();
    }

    const chatSendBtn = document.getElementById('chat-send');
    if (chatSendBtn) chatSendBtn.addEventListener('click', sendChatMessage);

    const chatInput = document.getElementById('chat-input');
    if (chatInput) chatInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') sendChatMessage();
    });

    window.addEventListener('tabChange', (e) => {
        if (e.detail.tab === 'chat') {
            const chList = document.getElementById('chat-channels');
            if (chList.children.length === 0) loadChairChatChannels();
        }
    });

    function esc(str) { if (!str) return ''; const d = document.createElement('div'); d.textContent = str; return d.innerHTML; }
    function desc(html) { const t = document.createElement('textarea'); t.innerHTML = html; return t.value; }
})();
