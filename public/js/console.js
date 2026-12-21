(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const S = {
    cfg: null,
    leads: new Map(),
    jobs: new Map(),
    api: [],
    activity: [],
    view: 'overview',
    openId: null,
    search: '',
    jobFilter: 'pending',
    token: localStorage.getItem('admitflow-token') || '',
    dirty: new Set(),
  };

  const COLUMNS = [
    { stages: ['NEW', 'CONTACTED'], title: 'WhatsApp sent', hint: 'Waiting for the first reply', c: '#8b5cf6' },
    { stages: ['QUALIFYING'], title: 'Qualifying', hint: 'AI agent is asking questions', c: '#22d3ee' },
    { stages: ['COUNSELLOR'], title: 'Hot · Counsellor', hint: 'Handed to a human, SLA running', c: '#ff5d73' },
    { stages: ['NURTURING'], title: 'Warm · Nurturing', hint: 'Brochure → fees → deadline', c: '#ffb547' },
    { stages: ['COLD'], title: 'Cold · Re-engage', hint: 'Soft close, re-engage later', c: '#5cc8ff' },
    { stages: ['VOICE'], title: 'Voice fallback', hint: 'No reply → AI voice call', c: '#f472b6' },
    { stages: ['APPLIED'], title: 'Applied', hint: 'Converted', c: '#34d399' },
    { stages: ['LOST'], title: 'Lost', hint: 'Opted out or went silent', c: '#64748b' },
  ];

  const VIEWS = {
    overview: ['Overview', 'Live view of every admission enquiry, conversation and follow-up'],
    pipeline: ['Pipeline', 'Every lead moves on its own as the WhatsApp agent and follow-ups run'],
    followups: ['Follow-ups', 'Time- and event-based automations queued by the workflow engine'],
    kipps: ['Kipps API', 'Every call AdmitFlow makes to Kipps Contacts and the WhatsApp/voice campaigns'],
  };

  const TL_ICONS = { enquiry: 'spark', kipps: 'database', whatsapp: 'message', stage: 'arrowRight', answer: 'check', ai: 'gauge', handoff: 'headset', followup: 'bell', voice: 'phone', error: 'alert' };
  const LANG_NATIVE = { en: 'English', hi: 'हिंदी', te: 'తెలుగు' };
  const ANSWER_LABELS = {
    interest: { 1: 'Ready to apply', 2: 'Exploring options', 3: 'Just browsing' },
    budget: { 1: 'Above ₹2L', 2: '₹1–2L', 3: 'Below ₹1L' },
    timeline: { 1: 'This intake', 2: 'Next intake', 3: 'Undecided' },
  };
  const ENDPOINT_INFO = {
    'POST /api/v1/contacts/contacts/': 'Create contact · custom fields + tags',
    'GET /api/v1/contacts/contacts/': 'Dedupe: find contact by phone',
    'PATCH /api/v1/contacts/contacts/{id}/': 'Stage, tags, score, counsellor updates',
    'POST /campaign/webhook/{campaign}/inbound/': 'Start WhatsApp agent / voice call',
    'POST /speech/outbound-sip-call/': 'Voice agent calls the student',
    'POST /campaign/webhook/{campaign}/{node}/inbound/': 'Enter workflow at a follow-up node',
    'GET /integrations/whatsapp-conversation-by-number/': 'Read WhatsApp replies',
    'GET /api/v1/contacts/view-details/{phone}/': 'Read AI qualification tags',
    'GET /api/v1/contacts/custom-fields/': 'Workspace setup',
    'POST /api/v1/contacts/custom-fields/': 'Workspace setup',
    'GET /api/v1/contacts/tags/': 'Workspace setup',
    'POST /api/v1/contacts/tags/': 'Workspace setup',
  };

  const hydrateIcons = (root = document) =>
    $$('[data-icon]', root).forEach((el) => {
      el.innerHTML = icon(el.dataset.icon);
      el.removeAttribute('data-icon');
    });

  // ── API ─────────────────────────────────────────
  async function api(path, opts = {}) {
    const res = await fetch(path, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(S.token ? { 'x-admin-token': S.token } : {}), ...(opts.headers || {}) },
    });
    if (res.status === 401) {
      showLock();
      throw new Error('locked');
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
    return body;
  }

  function showLock() {
    $('#lock').hidden = false;
    $('#lockInput').focus();
  }
  $('#lockForm').addEventListener('submit', (e) => {
    e.preventDefault();
    S.token = $('#lockInput').value.trim();
    localStorage.setItem('admitflow-token', S.token);
    $('#lock').hidden = true;
    boot();
  });

  // ── boot + live stream ──────────────────────────
  let stream = null;
  async function boot() {
    try {
      const [cfg, leads, jobs, activity, log] = await Promise.all([
        api('/api/config'),
        api('/api/leads'),
        api('/api/jobs'),
        api('/api/activity'),
        api('/api/kipps-log'),
      ]);
      S.cfg = cfg;
      S.leads = new Map(leads.map((l) => [l.id, l]));
      S.jobs = new Map(jobs.map((j) => [j.id, j]));
      S.activity = activity;
      S.api = log;
      applyConfig();
      markAll();
      connect();
    } catch (err) {
      if (err.message !== 'locked') toast('danger', 'alert', 'Could not load console', err.message);
    }
  }

  function connect() {
    if (stream) stream.close();
    const q = S.token ? `?token=${encodeURIComponent(S.token)}` : '';
    stream = new EventSource(`/api/stream${q}`);
    let first = true;
    stream.onopen = () => {
      $('#livePill').classList.remove('off');
      $('#livePill').lastChild.textContent = ' Live';
      if (!first) refetch();
      first = false;
    };
    stream.onerror = () => {
      $('#livePill').classList.add('off');
      $('#livePill').lastChild.textContent = ' Reconnecting';
    };
    stream.addEventListener('lead', (e) => {
      const lead = JSON.parse(e.data);
      const prev = S.leads.get(lead.id);
      lead._prevStage = prev ? prev.stage : null;
      S.leads.set(lead.id, lead);
      mark('lead', lead.id);
    });
    stream.addEventListener('message', (e) => {
      const { leadId, message } = JSON.parse(e.data);
      const lead = S.leads.get(leadId);
      if (lead && !lead.messages.some((m) => m.id === message.id)) lead.messages.push(message);
      mark('lead', leadId);
    });
    stream.addEventListener('job', (e) => {
      const job = JSON.parse(e.data);
      S.jobs.set(job.id, job);
      mark('jobs');
    });
    stream.addEventListener('activity', (e) => {
      const item = JSON.parse(e.data);
      S.activity.unshift(item);
      S.activity.length = Math.min(S.activity.length, 80);
      item._new = true;
      mark('activity');
      if (['hot', 'success', 'danger'].includes(item.tone)) toast(item.tone, item.icon, item.leadName, item.text, item.leadId);
      else if (item.icon === 'spark') toast('info', 'spark', `New enquiry · ${item.leadName}`, item.text, item.leadId);
    });
    stream.addEventListener('api', (e) => {
      const entry = JSON.parse(e.data);
      entry._new = true;
      S.api.unshift(entry);
      S.api.length = Math.min(S.api.length, 200);
      mark('api');
      bump('#navApi');
    });
    stream.addEventListener('voice', (e) => voiceCard(JSON.parse(e.data)));
    stream.addEventListener('reset', () => {
      S.leads.clear();
      S.jobs.clear();
      S.api = [];
      S.activity = [];
      closeDrawer();
      markAll();
    });
  }

  async function refetch() {
    const [leads, jobs] = await Promise.all([api('/api/leads'), api('/api/jobs')]);
    S.leads = new Map(leads.map((l) => [l.id, l]));
    S.jobs = new Map(jobs.map((j) => [j.id, j]));
    markAll();
  }

  // ── render scheduling ───────────────────────────
  let raf = 0;
  function mark(kind, id) {
    S.dirty.add(kind);
    if (kind === 'lead' && id === S.openId) S.dirty.add('drawer');
    if (!raf) raf = requestAnimationFrame(flush);
  }
  function markAll() {
    ['lead', 'jobs', 'activity', 'api', 'drawer'].forEach((k) => S.dirty.add(k));
    if (!raf) raf = requestAnimationFrame(flush);
  }
  function flush() {
    raf = 0;
    const d = S.dirty;
    S.dirty = new Set();
    renderNav();
    if (S.view === 'overview' && (d.has('lead') || d.has('jobs') || d.has('activity'))) renderOverview();
    if (S.view === 'pipeline' && (d.has('lead') || d.has('jobs'))) renderBoard();
    if (S.view === 'followups' && (d.has('jobs') || d.has('lead'))) renderJobs();
    if (S.view === 'kipps' && d.has('api')) renderKipps();
    if (d.has('lead')) renderCounsellors();
    if (S.openId && (d.has('drawer') || d.has('jobs'))) renderDrawer();
  }

  function applyConfig() {
    const live = S.cfg.mode === 'live';
    $$('[data-institute]').forEach((el) => (el.textContent = S.cfg.institute));
    $('#modeCard').classList.toggle('live', live);
    $('#modeTitle').textContent = live ? 'Live · Kipps connected' : 'Demo mode';
    $('#modeText').textContent = live
      ? `Contacts, WhatsApp and voice run on ${S.cfg.kipps.baseUrl.replace('https://', '')}.${S.cfg.kipps.campaignConfigured ? '' : ' Set KIPPS_CAMPAIGN_UUID to start the WhatsApp agent.'}`
      : 'Every Kipps call is simulated and logged. Add your API key in .env to go live.';
    $('#simGroup').hidden = live;
    $('#termMode').textContent = live ? 'live' : 'demo · simulated';
    $('#termMode').className = `chip ${live ? 'success' : 'warm'}`;
    $('#termTitle').textContent = S.cfg.kipps.baseUrl.replace('https://', '');
  }

  // ── nav + views ─────────────────────────────────
  function setView(view) {
    S.view = view;
    $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
    $('#viewTitle').textContent = VIEWS[view][0];
    $('#viewSub').textContent = VIEWS[view][1];
    $('.sidebar').classList.remove('open');
    markAll();
  }
  $$('.nav-item').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
  $$('[data-goto]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.goto)));
  $('#menuBtn').addEventListener('click', () => $('.sidebar').classList.toggle('open'));

  function bump(sel) {
    const el = $(sel);
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }

  function renderNav() {
    const pending = [...S.jobs.values()].filter((j) => j.status === 'pending').length;
    $('#navLeads').textContent = S.leads.size;
    $('#navJobs').textContent = pending;
    $('#navApi').textContent = S.api.length;
  }

  function renderCounsellors() {
    if (!S.cfg) return;
    const names = [...S.cfg.counsellors, S.cfg.headCounsellor].filter(Boolean);
    const load = Object.fromEntries(names.map((n) => [n, 0]));
    for (const l of S.leads.values()) if (l.counsellor && load[l.counsellor.name] !== undefined && !['APPLIED', 'LOST'].includes(l.stage)) load[l.counsellor.name]++;
    const max = Math.max(3, ...Object.values(load));
    $('#counsellors').innerHTML = names
      .map(
        (n, i) => `<div class="counsellor">
          <span class="av" style="--h:${hueFor(n)}">${esc(initials(n))}</span>
          <div><div class="counsellor-name">${esc(n)}</div><div class="counsellor-load">${i === names.length - 1 && n === S.cfg.headCounsellor ? 'Head · escalations' : `${load[n]} active lead${load[n] === 1 ? '' : 's'}`}</div></div>
          <div class="load-bar"><span style="width:${(load[n] / max) * 100}%"></span></div>
        </div>`
      )
      .join('');
  }

  // ── overview ────────────────────────────────────
  function leadList() {
    const q = S.search.toLowerCase();
    const all = [...S.leads.values()].sort((a, b) => b.updatedAt - a.updatedAt);
    if (!q) return all;
    return all.filter((l) => [l.name, l.city, l.courseName, l.courseShort, l.phone, l.stageLabel, l.temperature, l.languageLabel].join(' ').toLowerCase().includes(q));
  }

  function setKpi(id, value, opts) {
    const el = $(id);
    if (Number(el.dataset.value || 0) !== value && el.dataset.value !== undefined) {
      const box = el.closest('.kpi-value') || el;
      box.classList.remove('flash');
      void box.offsetWidth;
      box.classList.add('flash');
    }
    animateNumber(el, value, opts);
  }

  function renderOverview() {
    const leads = [...S.leads.values()];
    const jobs = [...S.jobs.values()];
    const total = leads.length;
    const replied = leads.filter((l) => l.lastStudentReplyAt).length;
    const hot = leads.filter((l) => l.temperature === 'Hot').length;
    const warm = leads.filter((l) => l.temperature === 'Warm').length;
    const cold = leads.filter((l) => l.temperature === 'Cold').length;
    const applied = leads.filter((l) => l.stage === 'APPLIED').length;
    const followTypes = ['SEND_BROCHURE', 'FEE_REMINDER', 'DEADLINE_NUDGE', 'COLD_REENGAGE', 'QUALIFY_NUDGE'];
    const followups =
      jobs.filter((j) => j.status === 'done' && followTypes.includes(j.type)).length +
      leads.reduce((n, l) => n + (l.ariaFollowups?.length || 0), 0);
    const pending = jobs.filter((j) => j.status === 'pending').length;
    const voice = leads.filter((l) => l.tags.includes('voice-fallback')).length;
    const esc_ = leads.filter((l) => l.tags.includes('escalated') || l.tags.includes('sla-breach')).length;

    setKpi('#kTotal', total);
    setKpi('#kReplied', replied);
    $('#kRepliedPct').textContent = `${total ? Math.round((replied / total) * 100) : 0}%`;
    $('#kRepliedBar').style.width = `${total ? (replied / total) * 100 : 0}%`;
    setKpi('#kHot', hot);
    setKpi('#kApplied', applied);
    $('#kConv').textContent = `${total ? Math.round((applied / total) * 100) : 0}%`;
    $('#kAppliedBar').style.width = `${total ? (applied / total) * 100 : 0}%`;
    setKpi('#kFollow', followups);
    $('#kPending').textContent = pending;
    setKpi('#kVoice', voice);
    $('#kEsc').textContent = esc_;
    renderSpark(leads);

    // funnel
    const steps = [
      ['Enquiries', total, 262],
      ['Engaged on WhatsApp', replied, 230],
      ['AI qualified', hot + warm + cold, 200],
      ['With counsellor', leads.filter((l) => l.counsellor).length, 330],
      ['Applied', applied, 150],
    ];
    const funnel = $('#funnel');
    if (!funnel.children.length) {
      funnel.innerHTML = steps
        .map(
          ([label, , h]) => `<div class="f-row"><span class="f-label">${label}</span><div class="f-track"><div class="f-bar" style="--h:${h}"></div></div><span class="f-pct"></span></div>`
        )
        .join('');
    }
    $$('.f-row', funnel).forEach((row, i) => {
      const [, value] = steps[i];
      const bar = $('.f-bar', row);
      bar.style.width = `${total && value ? Math.max(8, (value / total) * 100) : 0}%`;
      bar.textContent = value;
      $('.f-pct', row).textContent = i === 0 ? '100%' : `${total ? Math.round((value / total) * 100) : 0}%`;
    });

    // donut
    const qualified = hot + warm + cold;
    const C = 2 * Math.PI * 46;
    const segs = [
      ['Hot', hot, '#ff5d73'],
      ['Warm', warm, '#ffb547'],
      ['Cold', cold, '#5cc8ff'],
    ];
    const donut = $('#donut');
    if (!$('.seg', donut)) {
      donut.insertAdjacentHTML('beforeend', segs.map(([, , c]) => `<circle class="seg" cx="60" cy="60" r="46" stroke="${c}" style="color:${c}" stroke-dasharray="0 ${C}"/>`).join(''));
    }
    let offset = 0;
    $$('.seg', donut).forEach((circle, i) => {
      const len = qualified ? (segs[i][1] / qualified) * C : 0;
      const gap = len > 6 ? 4 : 0;
      circle.setAttribute('stroke-dasharray', `${Math.max(0, len - gap)} ${C}`);
      circle.style.opacity = len > 0.5 ? 1 : 0;
      circle.setAttribute('stroke-dashoffset', `${-offset}`);
      offset += len;
    });
    animateNumber($('#donutTotal'), qualified);
    $('#legend').innerHTML = segs
      .map(([label, v, c]) => `<li><i style="background:${c}"></i>${label}<b>${v}</b><em>${qualified ? Math.round((v / qualified) * 100) : 0}%</em></li>`)
      .join('');
    const byLang = { en: 0, hi: 0, te: 0 };
    leads.forEach((l) => (byLang[l.language] = (byLang[l.language] || 0) + 1));
    $('#langSplit').innerHTML = Object.entries(byLang)
      .map(([k, v]) => `<div class="lang-chip"><b>${LANG_NATIVE[k] || k}</b><span>${v} conversation${v === 1 ? '' : 's'}</span></div>`)
      .join('');

    const firsts = leads
      .map((l) => {
        const m = l.messages.find((x) => x.from === 'agent' || x.from === 'system');
        return m ? m.at - l.createdAt : null;
      })
      .filter((v) => v != null);
    const avg = firsts.length ? firsts.reduce((a, b) => a + b, 0) / firsts.length : 0;
    $('#avgResp').textContent = firsts.length ? `avg first reply ${(avg / 1000).toFixed(1)}s` : 'avg first reply —';

    renderFeed();
    renderUpcoming();
  }

  function renderSpark(leads) {
    const buckets = 16;
    const span = 60_000;
    const now = Date.now();
    const counts = Array(buckets).fill(0);
    leads.forEach((l) => {
      const idx = buckets - 1 - Math.floor((now - l.createdAt) / span);
      if (idx >= 0 && idx < buckets) counts[idx]++;
    });
    const max = Math.max(1, ...counts);
    const pts = counts.map((c, i) => [(i / (buckets - 1)) * 120, 30 - (c / max) * 26]);
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    $('#sparkTotal').innerHTML = `
      <defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8b5cf6" stop-opacity=".55"/><stop offset="1" stop-color="#8b5cf6" stop-opacity="0"/></linearGradient></defs>
      <path d="${line} L120,34 L0,34 Z" fill="url(#sg)"/>
      <path d="${line}" fill="none" stroke="#a78bfa" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
  }

  function renderFeed() {
    const feed = $('#feed');
    if (!S.activity.length) {
      feed.innerHTML = `<li class="empty">${icon('zap')}Nothing yet. Submit the enquiry form or press “Simulate enquiries”.</li>`;
      return;
    }
    feed.innerHTML = S.activity
      .slice(0, 40)
      .map(
        (a) => `<li class="tone-${esc(a.tone)} ${a._new ? 'new' : ''}" data-lead="${esc(a.leadId)}">
          <span class="feed-icon">${icon(a.icon)}</span>
          <span class="feed-text"><b>${esc(a.leadName)}</b> ${esc(a.text)}</span>
          <time data-ago="${a.at}">${timeAgo(a.at)}</time>
        </li>`
      )
      .join('');
    S.activity.forEach((a) => delete a._new);
  }

  function renderUpcoming() {
    const list = [...S.jobs.values()].filter((j) => j.status === 'pending').sort((a, b) => a.runAt - b.runAt).slice(0, 7);
    $('#upcoming').innerHTML = list.length
      ? list
          .map(
            (j) => `<li data-lead="${esc(j.leadId)}">
              <span class="up-title">${esc(j.label)}</span>
              <span class="up-eta" data-eta="${j.runAt}">${eta(j.runAt)}</span>
              <span class="up-lead">${esc(j.leadName)}</span>
              <span class="up-bar"><span data-from="${j.createdAt}" data-to="${j.runAt}"></span></span>
            </li>`
          )
          .join('')
      : recentFollowups();
  }

  // Nothing waiting: show the follow-ups that already went out instead.
  function recentFollowups() {
    const sent = [];
    for (const l of S.leads.values()) {
      for (const t of l.timeline || []) if (t.type === 'followup') sent.push({ ...t, leadId: l.id, leadName: l.name });
    }
    sent.sort((a, b) => b.at - a.at);
    if (!sent.length) return `<li class="empty">${icon('clock')}No follow-ups queued right now.</li>`;
    return (
      `<li class="empty">${icon('check')}Nothing waiting. Recently sent:</li>` +
      sent
        .slice(0, 5)
        .map(
          (t) => `<li data-lead="${esc(t.leadId)}">
            <span class="up-title">${esc(t.title)}</span>
            <span class="up-eta">${timeAgo(t.at)}</span>
            <span class="up-lead">${esc(t.leadName)}</span>
          </li>`
        )
        .join('')
    );
  }

  // ── pipeline board (with FLIP animation) ────────
  const cardEls = new Map();
  const colEls = [];
  function buildBoard() {
    const board = $('#board');
    board.innerHTML = '';
    COLUMNS.forEach((col, i) => {
      const el = document.createElement('section');
      el.className = 'column';
      el.style.setProperty('--c', col.c);
      el.style.setProperty('--i', i);
      el.innerHTML = `<header class="col-head"><span class="col-dot"></span>${esc(col.title)}<span class="col-count">0</span></header>
        <div class="col-hint">${esc(col.hint)}</div><div class="col-body"></div>`;
      board.appendChild(el);
      colEls.push(el);
    });
  }

  function nextJob(leadId) {
    let best = null;
    for (const j of S.jobs.values()) if (j.leadId === leadId && j.status === 'pending' && (!best || j.runAt < best.runAt)) best = j;
    return best;
  }

  function cardHtml(l) {
    const last = [...l.messages].reverse().find((m) => m.from !== 'system') || l.messages[l.messages.length - 1];
    const who = !last ? '' : last.from === 'student' ? l.name.split(' ')[0] : last.from === 'agent' ? 'Aria' : '';
    const t = (l.temperature || '').toLowerCase();
    const job = nextJob(l.id);
    const waiting = last && last.from === 'student' && ['CONTACTED', 'QUALIFYING'].includes(l.stage);
    return `
      <div class="card-top">
        <span class="av" style="--h:${hueFor(l.name)}">${esc(initials(l.name))}</span>
        <div style="min-width:0">
          <div class="card-name">${esc(l.name)}</div>
          <div class="card-sub">${esc(l.courseShort)} · ${esc(l.city || '—')}</div>
        </div>
        ${l.score != null ? `<span class="score ${t}">${l.score}</span>` : ''}
      </div>
      ${last ? `<div class="card-last">${who ? `<span class="who">${esc(who)}:</span> ` : ''}${esc(last.text.replace(/\n/g, ' '))}</div>` : ''}
      <div class="card-meta">
        <span class="chip">${esc(LANG_NATIVE[l.language] || l.languageLabel)}</span>
        ${l.temperature ? `<span class="chip ${t}">${esc(l.temperature)}</span>` : ''}
        ${l.counsellor ? `<span class="chip violet">${icon('headset')} ${esc(l.counsellor.name.split(' ')[0])}</span>` : ''}
        ${l.tags.includes('sla-breach') ? '<span class="chip danger">SLA</span>' : ''}
      </div>
      <div class="card-foot">
        <span>${esc(l.source)}</span>${waiting ? '<span class="typing-dots"><i></i><i></i><i></i></span>' : ''}
        ${job ? `<span class="eta" data-eta="${job.runAt}" title="${esc(job.label)}">${eta(job.runAt)}</span>` : `<span class="eta" style="color:var(--faint)">${timeAgo(l.updatedAt)}</span>`}
      </div>`;
  }

  function renderBoard() {
    if (!colEls.length) buildBoard();
    const leads = leadList();
    const first = new Map();
    cardEls.forEach((el, id) => first.set(id, el.getBoundingClientRect()));

    const seen = new Set();
    COLUMNS.forEach((col, ci) => {
      const body = $('.col-body', colEls[ci]);
      const inCol = leads.filter((l) => col.stages.includes(l.stage));
      $('.col-count', colEls[ci]).textContent = inCol.length;
      inCol.forEach((l) => {
        seen.add(l.id);
        let el = cardEls.get(l.id);
        if (!el) {
          el = document.createElement('article');
          el.className = 'card enter';
          el.dataset.lead = l.id;
          el.addEventListener('animationend', () => el.classList.remove('enter'), { once: true });
          cardEls.set(l.id, el);
        }
        const html = cardHtml(l);
        if (el._html !== html) {
          el.innerHTML = html;
          el._html = html;
        }
        el.style.setProperty('--c', col.c);
        if (el.parentElement !== body || el._stage !== l.stage) {
          if (el._stage && el._stage !== l.stage) {
            el.classList.add('glow');
            setTimeout(() => el.classList.remove('glow'), 1600);
          }
          el._stage = l.stage;
        }
        body.appendChild(el);
      });
      if (!inCol.length && !$('.empty', body)) body.innerHTML = `<div class="empty">${icon('spark')}No leads here yet</div>`;
      else if (inCol.length) $$('.empty', body).forEach((e) => e.remove());
    });
    cardEls.forEach((el, id) => {
      if (!seen.has(id)) {
        el.remove();
        cardEls.delete(id);
      }
    });

    // FLIP: animate cards from their old position to the new one.
    cardEls.forEach((el, id) => {
      const before = first.get(id);
      if (!before) return;
      const after = el.getBoundingClientRect();
      const dx = before.left - after.left;
      const dy = before.top - after.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)`, zIndex: 5 }, { transform: 'none', zIndex: 5 }], {
        duration: Math.abs(dx) > 1 ? 700 : 380,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      });
    });
  }

  // ── follow-ups table ────────────────────────────
  $$('#jobFilters .filter').forEach((b) =>
    b.addEventListener('click', () => {
      S.jobFilter = b.dataset.filter;
      $$('#jobFilters .filter').forEach((x) => x.classList.toggle('active', x === b));
      renderJobs();
    })
  );

  const STATUS_CHIP = { pending: ['violet', 'Scheduled'], done: ['success', 'Sent'], skipped: ['', 'Skipped · condition not met'], cancelled: ['', 'Cancelled'], failed: ['danger', 'Failed'], running: ['warm', 'Running'] };

  function renderJobs() {
    let jobs = [...S.jobs.values()];
    if (S.jobFilter !== 'all') jobs = jobs.filter((j) => (S.jobFilter === 'skipped' ? ['skipped', 'cancelled'].includes(j.status) : j.status === S.jobFilter));
    jobs.sort((a, b) => (S.jobFilter === 'pending' ? a.runAt - b.runAt : (b.finishedAt || b.runAt) - (a.finishedAt || a.runAt)));
    $('#jobTable').innerHTML = jobs.length
      ? jobs
          .slice(0, 120)
          .map((j) => {
            const [tone, label] = STATUS_CHIP[j.status] || ['', j.status];
            return `<tr data-lead="${esc(j.leadId)}">
              <td><span class="who"><span class="av" style="--h:${hueFor(j.leadName)}">${esc(initials(j.leadName))}</span>${esc(j.leadName)}</span></td>
              <td>${esc(j.label)}</td>
              <td>${j.status === 'pending' ? `<span class="eta" data-eta="${j.runAt}">${eta(j.runAt)}</span>` : clockTime(j.finishedAt || j.runAt)}</td>
              <td><span class="chip ${tone}">${esc(label)}</span></td>
            </tr>`;
          })
          .join('')
      : `<tr><td colspan="4"><div class="empty">${icon('clock')}Nothing in this list yet.</div></td></tr>`;
  }

  // ── Kipps API console ───────────────────────────
  function normalisePath(method, path) {
    let p = path.split('?')[0];
    p = p.replace(/\/campaign\/webhook\/[^/]+\/[^/]+\/inbound\//, '/campaign/webhook/{campaign}/{node}/inbound/');
    p = p.replace(/\/campaign\/webhook\/[^/]+\/inbound\//, '/campaign/webhook/{campaign}/inbound/');
    p = p.replace(/\/view-details\/[^/]+\//, '/view-details/{phone}/');
    p = p.replace(/\/contacts\/contacts\/[0-9a-f-]{20,}\//i, '/contacts/contacts/{id}/');
    return `${method} ${p}`;
  }

  function renderKipps() {
    const groups = new Map();
    S.api.forEach((e) => {
      const key = normalisePath(e.method, e.path);
      groups.set(key, (groups.get(key) || 0) + 1);
    });
    $('#apiTotal').textContent = `${S.api.length} calls`;
    $('#endpointList').innerHTML = groups.size
      ? [...groups.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([key, n]) => {
            const [m, p] = key.split(' ');
            return `<li><span class="method m-${m.toLowerCase()}">${m}</span><code>${esc(p)}<span class="what">${esc(ENDPOINT_INFO[key] || '')}</span></code><b>${n}</b></li>`;
          })
          .join('')
      : `<li class="empty">${icon('terminal')}No calls yet.</li>`;

    $('#apiLog').innerHTML = S.api.length
      ? S.api
          .slice(0, 120)
          .map(
            (e) => `<li class="log ${e._new ? 'new' : ''}"><details>
              <summary>
                <span class="t">${new Date(e.at).toLocaleTimeString([], { hour12: false })}</span>
                <span class="method m-${esc(e.method.toLowerCase())}">${esc(e.method)}</span>
                <span class="p">${esc(e.path.split('?')[0])}<em>${esc(e.label || '')}</em></span>
                <span class="s ${e.ok ? '' : 'bad'}">${e.status || 'ERR'}</span>
                <span class="ms">${e.ms}ms</span>
              </summary>
              <pre>${esc(JSON.stringify(e.request ?? null, null, 2))}${e.error ? `\n\n// error\n${esc(e.error)}` : ''}</pre>
            </details></li>`
          )
          .join('')
      : `<li class="empty">${icon('terminal')}Waiting for the first Kipps call…</li>`;
    S.api.forEach((e) => delete e._new);
  }

  // ── lead drawer ─────────────────────────────────
  function openDrawer(id) {
    if (!S.leads.has(id)) return;
    S.openId = id;
    const lead = S.leads.get(id);
    const live = S.cfg?.mode === 'live';
    $('#drawerBody').innerHTML = `
      <header class="d-head" id="dHead"></header>
      <div class="stepper" id="dStepper"></div>
      <div class="d-body">
        <div class="d-left" id="dLeft"></div>
        <div class="d-right">
          <div class="phone"><div class="phone-screen">
            <div class="wa-head">
              <div class="wa-av">A</div>
              <div><div class="wa-name">Aria · ${esc(S.cfg?.institute || 'Admissions')}</div><div class="wa-status" id="waStatus">online</div></div>
              <span class="chip">${esc(LANG_NATIVE[lead.language] || '')}</span>
            </div>
            <div class="wa-chat" id="waChat"><div class="day-sep">Today</div></div>
            ${
              live
                ? '<div class="wa-live-note">Replies arrive from the student’s real WhatsApp via Kipps.</div>'
                : `<div class="wa-quick" id="waQuick">${['1', '2', '3', 'YES', 'APPLY', 'Talk to counsellor', 'STOP'].map((q) => `<button type="button">${q}</button>`).join('')}</div>
                   <form class="wa-compose" id="waCompose"><input id="waInput" placeholder="Reply as the student (demo)…" maxlength="500" autocomplete="off"/><button type="submit" aria-label="Send">${icon('send')}</button></form>`
            }
          </div></div>
        </div>
      </div>`;
    $('#waChat')._ids = new Set();
    $('#drawer').classList.add('open');
    $('#drawer').setAttribute('aria-hidden', 'false');
    $('#scrim').classList.add('open');

    if (!live) {
      $('#waCompose').addEventListener('submit', (e) => {
        e.preventDefault();
        const input = $('#waInput');
        sendReply(input.value);
        input.value = '';
      });
      $$('#waQuick button').forEach((b) => b.addEventListener('click', () => sendReply(b.textContent)));
    }
    renderDrawer();
  }

  function closeDrawer() {
    S.openId = null;
    $('#drawer').classList.remove('open');
    $('#drawer').setAttribute('aria-hidden', 'true');
    $('#scrim').classList.remove('open');
  }
  $('#scrim').addEventListener('click', closeDrawer);

  async function sendReply(text) {
    text = String(text || '').trim();
    if (!text || !S.openId) return;
    try {
      await api(`/api/leads/${S.openId}/reply`, { method: 'POST', body: JSON.stringify({ text }) });
    } catch (err) {
      toast('danger', 'alert', 'Reply failed', err.message);
    }
  }

  async function action(name) {
    try {
      await api(`/api/leads/${S.openId}/actions`, { method: 'POST', body: JSON.stringify({ action: name }) });
    } catch (err) {
      toast('danger', 'alert', 'Action failed', err.message);
    }
  }

  function stepperHtml(l) {
    const third = { Hot: 'Counsellor', Warm: 'Nurture', Cold: 'Re-engage' }[l.temperature] || 'Follow-up';
    const labels = ['Enquiry', 'WhatsApp', 'Qualified', third, 'Applied'];
    const idx = { NEW: 0, CONTACTED: 1, VOICE: 1, QUALIFYING: 2, COUNSELLOR: 3, NURTURING: 3, COLD: 3, APPLIED: 4 };
    const lost = l.stage === 'LOST';
    const now = lost ? (l.temperature ? 3 : 1) : idx[l.stage] ?? 0;
    return labels
      .map((label, i) => {
        const cls = i < now || l.stage === 'APPLIED' ? 'done' : i === now ? `now ${lost ? 'lost' : ''}` : '';
        const text = i === now && lost ? 'Lost' : i === 1 && l.stage === 'VOICE' ? 'Voice call' : label;
        const dot = cls.startsWith('done') ? '✓' : i + 1;
        return `${i ? `<span class="st-line ${i <= now ? 'done' : ''}"></span>` : ''}<span class="st ${cls}"><i>${dot}</i>${text}</span>`;
      })
      .join('');
  }

  function renderDrawer() {
    const l = S.leads.get(S.openId);
    if (!l || !$('#dHead')) return;
    const t = (l.temperature || '').toLowerCase();
    const colors = { hot: '#ff5d73', warm: '#ffb547', cold: '#5cc8ff' };
    const closed = ['APPLIED', 'LOST'].includes(l.stage);

    $('#dHead').innerHTML = `
      <span class="av lg" style="--h:${hueFor(l.name)}">${esc(initials(l.name))}</span>
      <div style="min-width:0">
        <div class="d-name">${esc(l.name)}</div>
        <div class="d-meta">
          <span class="chip">${icon('phone')} ${esc(l.phone)}</span>
          <span class="chip">${icon('book')} ${esc(l.courseName)}</span>
          ${l.city ? `<span class="chip">${icon('pin')} ${esc(l.city)}</span>` : ''}
          <span class="chip">${icon('calendar')} ${esc(l.intake)}</span>
          <span class="chip">${icon('globe')} ${esc(l.languageLabel)}</span>
          <span class="chip violet">${esc(l.stageLabel)}</span>
        </div>
      </div>
      <div class="ring">
        <svg viewBox="0 0 72 72"><circle class="bg" cx="36" cy="36" r="32"/><circle class="fg" cx="36" cy="36" r="32" stroke="${colors[t] || '#8b5cf6'}"/></svg>
        <b>${l.score ?? '–'}</b>
        <small style="color:${colors[t] || 'var(--muted)'}">${esc(l.temperature || 'Unscored')}</small>
      </div>
      <button class="close" id="dClose" aria-label="Close">${icon('x')}</button>`;
    $('#dClose').addEventListener('click', closeDrawer);
    requestAnimationFrame(() => {
      const fg = $('.ring .fg');
      if (fg) fg.style.strokeDashoffset = 201 - (201 * (l.score || 0)) / 100;
    });

    $('#dStepper').innerHTML = stepperHtml(l);

    const fields = {
      course: l.courseName,
      city: l.city || '—',
      intake: l.intake,
      preferred_language: l.languageLabel,
      stage: l.stageLabel,
      lead_score: l.score ?? 0,
      lead_temperature: l.temperature || 'Unscored',
      counsellor: l.counsellor?.name || '—',
    };
    const prev = $('#dLeft')._fields || {};
    const jobs = [...S.jobs.values()].filter((j) => j.leadId === l.id && j.status === 'pending').sort((a, b) => a.runAt - b.runAt);

    $('#dLeft').innerHTML = `
      <div class="d-section">
        <h4>Counsellor actions</h4>
        <div class="actions">
          ${l.counsellor && !l.counsellorContacted && l.stage === 'COUNSELLOR' ? `<button class="btn btn-green" data-action="called">${icon('check')}Mark contacted</button>` : ''}
          <button class="btn btn-hot" data-action="escalate" ${closed ? 'disabled' : ''}>${icon('headset')}Escalate to human</button>
          <button class="btn btn-ghost" data-action="voice" ${closed ? 'disabled' : ''}>${icon('phone')}Trigger voice call</button>
          <button class="btn btn-green" data-action="applied" ${l.stage === 'APPLIED' ? 'disabled' : ''}>${icon('trophy')}Mark applied</button>
          <button class="btn btn-ghost" data-action="lost" ${closed ? 'disabled' : ''}>${icon('x')}Close as lost</button>
        </div>
      </div>

      <div class="d-section">
        <h4>AI qualification</h4>
        <div class="answers">
          ${['interest', 'budget', 'timeline']
            .map((q) => {
              const v = l.answers?.[q];
              return `<div class="answer ${v ? '' : 'pending'}"><span>${q === 'interest' ? 'Intent' : q === 'budget' ? 'Fee budget' : 'Joining'}</span><b>${v ? esc(ANSWER_LABELS[q][v]) : 'Waiting…'}</b></div>`;
            })
            .join('')}
        </div>
      </div>

      <div class="d-section">
        <h4>Kipps contact</h4>
        <dl class="kv">
          ${Object.entries(fields)
            .map(([k, v]) => `<div><dt>${k}</dt><dd class="${prev[k] !== undefined && String(prev[k]) !== String(v) ? 'changed' : ''}">${esc(v)}</dd></div>`)
            .join('')}
        </dl>
        <div class="tags">${l.tags.map((tag) => `<span class="chip ${['hot', 'warm', 'cold'].includes(tag) ? tag : tag === 'applied' ? 'success' : ['lost', 'sla-breach'].includes(tag) ? 'danger' : ''}">#${esc(tag)}</span>`).join('')}</div>
        <div class="sync-line">${icon(l.kippsError ? 'alert' : 'database')}
          ${l.kippsError ? `<span style="color:#fca5a5">${esc(l.kippsError)}</span>` : `Contact <code>${esc((l.kippsContactId || 'pending').slice(0, 13))}…</code> synced ${l.kippsSyncedAt ? timeAgo(l.kippsSyncedAt) : '—'}`}
        </div>
      </div>

      ${
        jobs.length
          ? `<div class="d-section"><h4>Scheduled automations</h4><div class="lead-jobs">${jobs
              .map((j) => `<div class="lead-job">${icon('clock')}${esc(j.label)}<span class="eta" data-eta="${j.runAt}">${eta(j.runAt)}</span></div>`)
              .join('')}</div></div>`
          : ''
      }

      <div class="d-section">
        <h4>Journey</h4>
        <ol class="timeline">
          ${[...l.timeline]
            .reverse()
            .map(
              (e) => `<li class="tl-${esc(e.type)}"><span class="tl-icon">${icon(TL_ICONS[e.type] || 'spark')}</span>
                <div><div class="tl-title">${esc(e.title)}</div>${e.detail ? `<div class="tl-detail">${esc(e.detail)}</div>` : ''}</div>
                <time class="tl-time">${clockTime(e.at)}</time></li>`
            )
            .join('')}
        </ol>
      </div>`;
    $('#dLeft')._fields = fields;
    $$('#dLeft [data-action]').forEach((b) => b.addEventListener('click', () => action(b.dataset.action)));

    // chat: append only new messages so the scroll position and input stay intact
    const chat = $('#waChat');
    let added = false;
    l.messages.forEach((m) => {
      if (chat._ids.has(m.id)) return;
      chat._ids.add(m.id);
      $('.typing', chat)?.remove();
      const div = document.createElement('div');
      div.className = `msg ${m.from === 'counsellor' ? 'system' : m.from}`;
      div.innerHTML = m.from === 'system' ? esc(m.text) : `${waFormat(m.text)}<time>${clockTime(m.at)}</time>`;
      chat.appendChild(div);
      added = true;
    });
    const last = l.messages[l.messages.length - 1];
    const status = $('#waStatus');
    if (last && last.from === 'student' && !['APPLIED', 'LOST', 'COUNSELLOR'].includes(l.stage) && Date.now() - last.at < 6000) {
      if (!$('.typing', chat)) chat.insertAdjacentHTML('beforeend', '<div class="msg agent typing"><span class="dots3"><i></i><i></i><i></i></span></div>');
      status.textContent = 'typing…';
      status.classList.add('typing');
      setTimeout(() => {
        if ($('.typing', chat) && S.openId === l.id) {
          $('.typing', chat).remove();
          status.textContent = 'online';
          status.classList.remove('typing');
        }
      }, 6000);
    } else {
      status.textContent = 'online';
      status.classList.remove('typing');
    }
    if (added) chat.scrollTo({ top: chat.scrollHeight, behavior: 'smooth' });
  }

  // ── global clicks: open a lead from anywhere ────
  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-lead]');
    if (target && !e.target.closest('.drawer')) openDrawer(target.dataset.lead);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDrawer();
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT') {
      e.preventDefault();
      $('#search').focus();
    }
  });
  $('#search').addEventListener('input', (e) => {
    S.search = e.target.value;
    if (S.view !== 'pipeline' && S.search) setView('pipeline');
    else mark('lead');
  });

  // ── demo controls ───────────────────────────────
  $('#simBtn').addEventListener('click', async () => {
    const btn = $('#simBtn');
    btn.disabled = true;
    try {
      await api('/api/demo/simulate', { method: 'POST', body: JSON.stringify({ count: 4 }) });
      toast('info', 'play', 'Simulating 4 students', 'Hot, warm, cold and silent personas in English, Hindi and Telugu');
      if (S.view === 'kipps' || S.view === 'followups') setView('pipeline');
    } catch (err) {
      toast('danger', 'alert', 'Simulation failed', err.message);
    } finally {
      setTimeout(() => (btn.disabled = false), 1500);
    }
  });
  $('#resetBtn').addEventListener('click', async () => {
    if (!confirm('Clear all demo leads, follow-ups and logs?')) return;
    try {
      await api('/api/demo/reset', { method: 'POST' });
    } catch (err) {
      toast('danger', 'alert', 'Reset failed', err.message);
    }
  });

  // ── voice call card ─────────────────────────────
  let voiceTimer = 0;
  function voiceCard({ status, name, reason }) {
    const card = $('#voiceCard');
    clearTimeout(voiceTimer);
    card.hidden = false;
    card.classList.remove('out', 'ended', 'ok', 'miss');
    $('#voiceName').textContent = name;
    if (status === 'ringing') {
      $('#voiceLabel').textContent = reason === 'welcome' ? 'Thank-you call · AI voice agent calling' : 'No WhatsApp reply · AI voice agent calling';
      voiceTimer = setTimeout(() => hideVoice(), 14000);
    } else {
      card.classList.add('ended', status === 'answered' ? 'ok' : 'miss');
      $('#voiceLabel').textContent = status === 'answered' ? 'Call answered' : 'Call not answered';
      voiceTimer = setTimeout(() => hideVoice(), 2600);
    }
  }
  function hideVoice() {
    const card = $('#voiceCard');
    card.classList.add('out');
    setTimeout(() => (card.hidden = true), 480);
  }

  // ── toasts ──────────────────────────────────────
  function toast(tone, ic, title, text, leadId) {
    const box = $('#toasts');
    while (box.children.length >= 4) box.firstChild.remove();
    const el = document.createElement('div');
    el.className = `toast ${tone}`;
    if (leadId) el.dataset.lead = leadId;
    el.innerHTML = `<span class="t-icon">${icon(ic)}</span><div><b>${esc(title)}</b><span>${esc(text || '')}</span></div>`;
    box.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 420);
    }, 4200);
  }

  // ── countdown ticker ────────────────────────────
  function eta(runAt) {
    const s = Math.max(0, Math.round((runAt - Date.now()) / 1000));
    if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
    if (s >= 60) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
    return `${s}s`;
  }
  setInterval(() => {
    $$('[data-eta]').forEach((el) => (el.textContent = eta(Number(el.dataset.eta))));
    $$('[data-from]').forEach((el) => {
      const from = Number(el.dataset.from);
      const to = Number(el.dataset.to);
      el.style.width = `${Math.min(100, Math.max(0, ((Date.now() - from) / (to - from)) * 100))}%`;
    });
    $$('[data-ago]').forEach((el) => (el.textContent = timeAgo(Number(el.dataset.ago))));
  }, 500);

  hydrateIcons();
  boot();
})();
