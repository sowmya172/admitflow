// End-to-end check of the whole workflow.
// Starts its own server in demo mode on a spare port with short timers and
// a throwaway data folder, walks a lead down every path, then (if a key is
// in .env) makes one read-only call to Kipps to confirm the key works.
//
//   npm run check

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 4099;
const BASE = `http://localhost:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'admitflow-check-'));

const results = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function check(group, name, ok, detail = '') {
  results.push({ group, name, ok: !!ok, detail });
  const mark = ok ? '\x1b[32m✔\x1b[0m' : '\x1b[31m✘\x1b[0m';
  console.log(`  ${mark} ${name}${detail ? `  \x1b[90m(${detail})\x1b[0m` : ''}`);
}

async function api(method, p, body) {
  const res = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json };
}

const getLead = async (id) => (await api('GET', `/api/leads/${id}`)).json;

async function enquire(name, phone, language = 'en', course = 'btech-cse') {
  const r = await api('POST', '/api/enquiries', {
    name, phone, city: 'Hyderabad', course, language, intake: 'July 2027', consent: true,
  });
  const leads = (await api('GET', '/api/leads')).json || [];
  return { res: r, lead: leads.find((l) => l.name === name) };
}

async function reply(lead, ...texts) {
  for (const text of texts) {
    await api('POST', `/api/leads/${lead.id}/reply`, { text });
    await wait(250);
  }
  return getLead(lead.id);
}

async function waitFor(id, test, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  let lead;
  while (Date.now() < end) {
    lead = await getLead(id);
    if (lead && test(lead)) return lead;
    await wait(400);
  }
  return lead;
}

function startServer() {
  const env = {
    ...process.env,
    PORT: String(PORT),
    DATA_DIR: dataDir,
    KIPPS_API_KEY: '',
    KIPPS_USERNAME: '',
    KIPPS_PASSWORD: '',
    KIPPS_MODE: 'demo',
    ADMIN_TOKEN: '',
    TIME_UNIT: 'seconds',
    NO_REPLY_WAIT: '3',
    BROCHURE_DELAY: '1',
    FEE_REMINDER_DELAY: '3',
    DEADLINE_NUDGE_DELAY: '5',
    COUNSELLOR_SLA: '4',
    COLD_REENGAGE_DELAY: '3',
    FINAL_TIMEOUT: '30',
  };
  return spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], { env, stdio: 'ignore' });
}

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`${BASE}/api/config`);
      if (r.ok) return true;
    } catch {}
    await wait(200);
  }
  return false;
}

async function workflow() {
  console.log('\n\x1b[1mWorkflow (demo mode, short timers)\x1b[0m');

  // validation
  const bad = await api('POST', '/api/enquiries', { name: 'X', phone: '123' });
  check('Basics', 'Form rejects invalid input', bad.status === 400, bad.json?.error);

  // HOT
  let { res, lead: hot } = await enquire('Test Hot', '9000000001');
  check('SAVE', 'Enquiry accepted', res.status < 300 && hot);
  check('SAVE', 'Contact has custom fields', hot?.courseName && hot?.city && hot?.intake,
    hot ? `course=${hot.courseName}, city=${hot.city}, intake=${hot.intake}` : '');
  check('SAVE', 'Contact has tags', hot?.tags?.includes('admission-enquiry'), hot?.tags?.join(', '));
  check('STAGE', 'Stage moved to WhatsApp Sent', hot?.stage === 'CONTACTED', hot?.stage);
  check('WHATSAPP', 'Greeting + first question sent', hot?.messages?.filter((m) => m.from === 'agent').length >= 2);

  hot = await reply(hot, '1', '1', '1');
  check('AI ACTION', 'Qualified as Hot', hot.temperature === 'Hot', `score ${hot.score}`);
  check('STAGE', 'Stage moved to Counsellor Assigned', hot.stage === 'COUNSELLOR', hot.stage);
  check('HANDOFF', 'Counsellor assigned', hot.counsellor?.name, hot.counsellor?.name);

  // WARM + follow-ups + APPLY
  let { lead: warm } = await enquire('Test Warm', '9000000002');
  warm = await reply(warm, '2', '2', '2');
  check('AI ACTION', 'Qualified as Warm', warm.temperature === 'Warm', `score ${warm.score}`);
  check('STAGE', 'Stage moved to Nurturing', warm.stage === 'NURTURING', warm.stage);

  // COLD
  let { lead: cold } = await enquire('Test Cold', '9000000003');
  cold = await reply(cold, '3', '3', '3');
  check('AI ACTION', 'Qualified as Cold', cold.temperature === 'Cold', `score ${cold.score}`);
  check('STAGE', 'Stage moved to Cold', cold.stage === 'COLD', cold.stage);

  // SILENT -> voice
  const { lead: silent } = await enquire('Test Silent', '9000000004');

  // Human request
  let { lead: human } = await enquire('Test Human', '9000000005');
  human = await reply(human, 'I want to talk to a counsellor');
  check('HANDOFF', '"Talk to counsellor" goes to a human', human.stage === 'COUNSELLOR' && human.tags.includes('escalated'), human.counsellor?.name);

  // STOP
  let { lead: stop } = await enquire('Test Stop', '9000000006');
  stop = await reply(stop, 'STOP');
  check('OPT-OUT', 'STOP closes the lead', stop.stage === 'LOST', stop.stage);

  // Hindi free text
  let { lead: hi } = await enquire('Test Hindi', '9000000007', 'hi', 'mba');
  hi = await reply(hi, 'पक्का, आवेदन करना है', 'लगभग 1.5 लाख', 'अगले इनटेक में');
  check('LANGUAGE', 'Hindi messages sent', /[ऀ-ॿ]/.test(hi.messages.find((m) => m.from === 'agent')?.text || ''));
  check('LANGUAGE', 'Hindi free-text answers understood', hi.temperature, `${hi.temperature}, score ${hi.score}`);

  console.log('\n  \x1b[90m…waiting for timed follow-ups\x1b[0m');

  const warmDone = await waitFor(warm.id, (l) => (l.timeline || []).some((t) => /Deadline nudge/i.test(t.title)), 15000);
  const sent = (warmDone.timeline || []).filter((t) => t.type === 'followup').map((t) => t.title);
  check('FOLLOW-UP', 'Brochure sent (event-based)', sent.some((s) => /Brochure/i.test(s)));
  check('FOLLOW-UP', 'Fee & scholarship reminder sent (time-based)', sent.some((s) => /Fee/i.test(s)));
  check('FOLLOW-UP', 'Deadline nudge sent (time-based)', sent.some((s) => /Deadline/i.test(s)));

  const applied = await reply(warmDone, 'APPLY');
  check('STAGE', 'APPLY moves the lead to Applied', applied.stage === 'APPLIED', applied.stage);

  const coldDone = await waitFor(cold.id, (l) => (l.timeline || []).some((t) => /Re-engagement/i.test(t.title)), 10000);
  check('FOLLOW-UP', 'Cold lead gets a re-engagement message', (coldDone.timeline || []).some((t) => /Re-engagement/i.test(t.title)));

  // The simulated call can finish quickly, so check the lasting tag, not the current stage.
  const voice = await waitFor(silent.id, (l) => l.tags.includes('voice-fallback'), 10000);
  check('VOICE', 'No reply → voice call fallback', voice.tags.includes('voice-fallback'), voice.stage);

  const sla = await waitFor(hot.id, (l) => l.tags.includes('sla-breach'), 10000);
  check('ESCALATION', 'Counsellor SLA missed → head counsellor', sla.tags.includes('sla-breach'), sla.counsellor?.name);

  const log = (await api('GET', '/api/kipps-log')).json || [];
  const paths = log.map((e) => `${e.method} ${e.path}`);
  check('KIPPS', 'Contact create/update calls made', paths.some((p) => /contacts\/contacts/.test(p)), `${log.length} calls logged`);
  check('KIPPS', 'Campaign webhook triggered', paths.some((p) => /campaign\/webhook/.test(p)));
}

async function liveKipps() {
  require('dotenv').config({ path: path.join(ROOT, '.env') });
  const key = (process.env.KIPPS_API_KEY || '').trim();
  console.log('\n\x1b[1mKipps account (.env)\x1b[0m');
  if (!key) {
    console.log('  \x1b[33m–\x1b[0m KIPPS_API_KEY is empty in .env, skipping the live check');
    return;
  }
  const base = (process.env.KIPPS_BASE_URL || 'https://backend.kipps.ai').replace(/\/$/, '');
  const scheme = (process.env.KIPPS_AUTH_SCHEME ?? 'Api-Key').trim() || 'Api-Key';
  try {
    const r = await fetch(`${base}/api/v1/contacts/contacts/?page_size=1`, {
      headers: { Authorization: `${scheme} ${key}` },
    });
    const hint = r.status === 401 || r.status === 403 ? 'key rejected, check KIPPS_API_KEY / KIPPS_AUTH_SCHEME' : `HTTP ${r.status}`;
    check('LIVE', 'API key accepted by Kipps', r.ok, r.ok ? `HTTP ${r.status}` : hint);
  } catch (err) {
    check('LIVE', 'API key accepted by Kipps', false, err.message);
  }
  check('LIVE', 'KIPPS_CAMPAIGN_UUID set', (process.env.KIPPS_CAMPAIGN_UUID || '').trim());
  check('LIVE', 'KIPPS_TRIGGER_NODE set', (process.env.KIPPS_TRIGGER_NODE || '').trim(), process.env.KIPPS_TRIGGER_NODE);
}

(async () => {
  const server = startServer();
  let code = 1;
  try {
    if (!(await waitForServer())) throw new Error('server did not start');
    await workflow();
    await liveKipps();
    const failed = results.filter((r) => !r.ok);
    console.log(`\n\x1b[1m${results.length - failed.length}/${results.length} checks passed\x1b[0m`);
    if (failed.length) console.log('\x1b[31mFailed:\x1b[0m ' + failed.map((f) => f.name).join('; '));
    code = failed.length ? 1 : 0;
  } catch (err) {
    console.error('\n\x1b[31mCheck aborted:\x1b[0m', err.message);
  } finally {
    server.kill();
    await wait(300);
    fs.rmSync(dataDir, { recursive: true, force: true });
    process.exit(code);
  }
})();
