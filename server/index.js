const path = require('path');
const crypto = require('crypto');
const express = require('express');

const config = require('./config');
const store = require('./store');
const events = require('./events');
const engine = require('./engine');
const simulator = require('./simulator');
const kipps = require('./kipps');
const { render } = require('./messages');

store.load();
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '50kb' }));
app.use(express.urlencoded({ extended: false, limit: '50kb' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-src " + config.kipps.appUrl
  );
  res.setHeader('Permissions-Policy', `microphone=(self "${config.kipps.appUrl}")`);
  next();
});

app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

// ── small utilities ─────────────────────────────────────────────────

function rateLimit({ windowMs, max }) {
  const hits = new Map();
  return (req, res, next) => {
    const key = req.ip;
    const t = Date.now();
    const recent = (hits.get(key) || []).filter((x) => t - x < windowMs);
    if (recent.length >= max) return res.status(429).json({ error: 'Too many requests, please slow down.' });
    recent.push(t);
    hits.set(key, recent);
    next();
  };
}

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

function requireAdmin(req, res, next) {
  if (!config.adminToken) return next();
  const token = req.get('x-admin-token') || req.query.token;
  if (token && safeEqual(token, config.adminToken)) return next();
  res.status(401).json({ error: 'Admin token required' });
}

const asyncRoute = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    if (!err.status || err.status >= 500) console.error(err);
    res.status(err.status || 500).json({ error: err.expose ? err.message : 'Something went wrong' });
  });

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  err.expose = true;
  return err;
}

function validateEnquiry(body) {
  const name = String(body.name || '').trim();
  const phoneDigits = String(body.phone || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
  const email = String(body.email || '').trim();
  const city = String(body.city || '').trim();

  if (!/^[\p{L}][\p{L}\p{M} .'-]{1,59}$/u.test(name)) throw badRequest('Please enter your full name.');
  if (!/^[6-9]\d{9}$/.test(phoneDigits)) throw badRequest('Please enter a valid 10-digit Indian mobile number.');
  if (email && !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email)) throw badRequest('That email address does not look right.');
  if (city.length > 60) throw badRequest('City name is too long.');
  if (!config.courses.some((c) => c.id === body.course)) throw badRequest('Please choose a course.');
  if (!config.languages.some((l) => l.id === body.language)) throw badRequest('Please choose a language.');
  if (!config.intakes.includes(body.intake)) throw badRequest('Please choose an intake.');
  if (body.consent !== true && body.consent !== 'true' && body.consent !== 'on') throw badRequest('Please allow us to contact you on WhatsApp.');

  return { name, phone: phoneDigits, email, city, course: body.course, language: body.language, intake: body.intake, source: 'Website form' };
}

const leadOr404 = (req) => {
  const lead = store.lead(req.params.id);
  if (!lead) {
    const err = new Error('Lead not found');
    err.status = 404;
    err.expose = true;
    throw err;
  }
  return lead;
};

// ── public API ──────────────────────────────────────────────────────

app.get('/api/config', (req, res) => {
  res.json({
    mode: config.mode,
    institute: config.institute,
    whatsappNumber: config.whatsappNumber,
    courses: config.courses,
    intakes: config.intakes,
    languages: config.languages,
    counsellors: config.counsellors.map((c) => c.name),
    headCounsellor: config.headCounsellor?.name,
    adminProtected: Boolean(config.adminToken),
    kipps: {
      baseUrl: config.kipps.baseUrl,
      campaignConfigured: Boolean(config.kipps.campaignUuid),
      voiceConfigured: Boolean(config.kipps.voiceAgentId || config.kipps.voiceTriggerNode || config.kipps.voiceCampaignUuid),
      voiceCallUrl: config.kipps.voiceAgentId ? `${config.kipps.appUrl}/iframe-voice-bot/${encodeURIComponent(config.kipps.voiceAgentId)}/call` : '',
    },
    timing: Object.fromEntries(Object.entries(config.timing).map(([k, v]) => [k, typeof v === 'number' ? v : v])),
  });
});

app.post(
  '/api/enquiries',
  rateLimit({ windowMs: 60_000, max: 8 }),
  asyncRoute(async (req, res) => {
    const input = validateEnquiry(req.body);
    const existing = store.leadByPhone(engine.normalisePhone(input.phone));
    // A double click on submit, not a new enquiry
    if (existing && !['LOST', 'APPLIED'].includes(existing.stage) && Date.now() - existing.createdAt < 60_000) {
      return res.json({ ok: true, duplicate: true, callRef: existing.callRef, preview: existing.messages.filter((m) => m.from === 'agent').slice(0, 2).map((m) => m.text) });
    }
    const lead = await engine.createEnquiry(input);
    const previewVars = { name: lead.name.split(' ')[0], course: lead.courseName, institute: config.institute, intake: lead.intake };
    res.status(201).json({
      ok: true,
      language: lead.language,
      callRef: lead.callRef,
      preview: [render(lead.language, 'greet', previewVars), render(lead.language, 'q1', previewVars)],
    });
  })
);

// The enquiry page asks whether Aria is calling, and reports how the call went
app.get('/api/calls/:ref', rateLimit({ windowMs: 60_000, max: 90 }), (req, res) => {
  const status = engine.webCallStatus(req.params.ref);
  if (!status) return res.status(404).json({ error: 'Unknown call' });
  res.json(status);
});
app.post(
  '/api/calls/:ref',
  rateLimit({ windowMs: 60_000, max: 30 }),
  asyncRoute(async (req, res) => {
    const event = String(req.body?.event || '');
    if (!['accepted', 'declined', 'missed', 'ended'].includes(event)) throw badRequest('Unknown event');
    if (!(await engine.webCallEvent(req.params.ref, event))) return res.status(404).json({ error: 'Unknown call' });
    res.json({ ok: true });
  })
);

// Kipps → AdmitFlow (workflow HTTP node / call results)
app.post(
  '/api/webhooks/kipps',
  rateLimit({ windowMs: 60_000, max: 240 }),
  asyncRoute(async (req, res) => {
    if (config.webhookSecret) {
      const given = req.get('x-webhook-secret') || req.query.secret || '';
      if (!given || !safeEqual(given, config.webhookSecret)) return res.status(401).json({ error: 'Bad webhook secret' });
    }
    const items = Array.isArray(req.body) ? req.body : [req.body];
    const results = [];
    for (const item of items.slice(0, 50)) results.push(await engine.handleKippsEvent(item || {}));
    res.json({ results });
  })
);

// ── console API ─────────────────────────────────────────────────────

app.get('/api/stream', requireAdmin, (req, res) => events.subscribe(req, res));
app.get('/api/leads', requireAdmin, (req, res) => res.json(store.leads()));
app.get('/api/leads/:id', requireAdmin, asyncRoute(async (req, res) => res.json(leadOr404(req))));
app.get('/api/stats', requireAdmin, (req, res) => res.json(engine.stats()));
app.get('/api/jobs', requireAdmin, (req, res) => res.json(store.jobs().slice(-200)));
app.get('/api/activity', requireAdmin, (req, res) => res.json(store.activity().slice(0, 60)));
app.get('/api/kipps-log', requireAdmin, (req, res) => res.json(store.apiLog().slice(0, 150)));

app.post(
  '/api/leads/:id/actions',
  requireAdmin,
  asyncRoute(async (req, res) => {
    const lead = leadOr404(req);
    const action = String(req.body.action || '');
    if (!['called', 'applied', 'lost', 'escalate', 'voice'].includes(action)) throw badRequest('Unknown action');
    await engine.counsellorAction(lead, action);
    res.json(lead);
  })
);

// Demo only: type as the student from the phone preview in the console.
app.post(
  '/api/leads/:id/reply',
  requireAdmin,
  asyncRoute(async (req, res) => {
    if (kipps.live) throw badRequest('Replies come from real WhatsApp in live mode.');
    const lead = leadOr404(req);
    const text = String(req.body.text || '').trim();
    if (!text) throw badRequest('Empty message');
    await engine.handleStudentMessage(lead, text, 'simulator');
    res.json(lead);
  })
);

app.post(
  '/api/demo/simulate',
  requireAdmin,
  rateLimit({ windowMs: 60_000, max: 20 }),
  asyncRoute(async (req, res) => {
    const count = Math.min(Math.max(Number(req.body.count) || 1, 1), 8);
    simulator.spawn(count).catch((e) => console.error(e));
    res.status(202).json({ ok: true, count });
  })
);

app.post(
  '/api/demo/reset',
  requireAdmin,
  asyncRoute(async (req, res) => {
    if (kipps.live) throw badRequest('Reset is disabled in live mode.');
    store.reset();
    events.emit('reset', {});
    res.json({ ok: true });
  })
);

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

engine.start();
app.listen(config.port, () => {
  const mode = config.mode === 'live' ? 'LIVE (Kipps connected)' : 'DEMO (Kipps calls simulated)';
  console.log(`\n  AdmitFlow running on http://localhost:${config.port}`);
  console.log(`  Enquiry page   →  http://localhost:${config.port}/`);
  console.log(`  Counsellor app →  http://localhost:${config.port}/console`);
  console.log(`  Mode           →  ${mode}\n`);
});
