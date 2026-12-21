// The nurture workflow: SAVE → AI ACTION → FOLLOW-UP, with escalation.
//
//   enquiry ──► Kipps contact ──► WhatsApp agent qualifies ──┬─ Hot  ─► counsellor + SLA watch
//                                                           ├─ Warm ─► brochure → fee reminder → deadline nudge
//                                                           ├─ Cold ─► soft close → re-engage → lost
//                                                           └─ silent ─► voice call fallback
const crypto = require('crypto');
const config = require('./config');
const store = require('./store');
const events = require('./events');
const kipps = require('./kipps');
const { render } = require('./messages');
const qualifier = require('./qualifier');

const STAGES = {
  NEW: 'New Enquiry',
  CONTACTED: 'WhatsApp Sent',
  QUALIFYING: 'Qualifying',
  COUNSELLOR: 'Counsellor Assigned',
  NURTURING: 'Nurturing',
  COLD: 'Cold · Re-engage',
  VOICE: 'Voice Follow-up',
  APPLIED: 'Applied',
  LOST: 'Lost',
};
const CLOSED = new Set(['APPLIED', 'LOST']);
const CONVERSATIONAL = new Set(['greet', 'q1', 'q2', 'q3', 'invalid']);
// Replies Aria's own instructions already cover inside the chat.
const ARIA_HANDLES = new Set(['hot', 'cold', 'brochure', 'scholarship', 'human', 'applied', 'stop', 'voiceWarm']);

// The ready-made text behind the "Continue on WhatsApp" button (public/js/landing.js).
// The one behind "Get the brochure on WhatsApp": a request, not an answer to a question.
const DETAILS_MESSAGE = /just spoke on the call about .+ send me the brochure|कॉल पर .+ ब्रोशर|కాల్‌లో .+ బ్రోచర్/i;
const OPENING_MESSAGE = /I just enquired about .+ on your website|वेबसाइट पर .+ के बारे में पूछताछ|వెబ్‌సైట్‌లో .+ గురించి ఎంక్వైరీ/i;

const FOLLOWUP_NODES = {
  brochure: 'brochure',
  voiceWarm: 'brochure',
  fee: 'feeReminder',
  deadline: 'deadline',
  reengage: 'reengage',
};

const JOB_LABELS = {
  NO_REPLY_CHECK: 'No-reply check → voice fallback',
  QUALIFY_NUDGE: 'Follow-up · Nudge to finish the questions (time-based)',
  SEND_BROCHURE: 'Follow-up · Brochure',
  FEE_REMINDER: 'Follow-up · Fee & scholarship reminder',
  DEADLINE_NUDGE: 'Follow-up · Deadline nudge',
  COUNSELLOR_SLA: 'Counsellor SLA check',
  COLD_REENGAGE: 'Follow-up · Re-engagement',
  FINAL_TIMEOUT: 'Final timeout → mark lost',
  VOICE_OUTCOME: 'Voice call result',
  CALL_CHECK: 'Voice call in progress',
  WELCOME_CALL: 'Thank-you call',
  WELCOME_CHECK: 'Thank-you call in progress',
};

let simulator = null;
const sim = () => (simulator ||= require('./simulator'));

// ── helpers ─────────────────────────────────────────────────────────

const now = () => Date.now();

function normalisePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return digits ? `+${digits}` : '';
}

function publicLead(lead) {
  return lead;
}

function touch(lead) {
  lead.updatedAt = now();
  store.persist();
  events.emit('lead', publicLead(lead));
}

function timeline(lead, type, title, detail = '') {
  lead.timeline.push({ at: now(), type, title, detail });
}

function activity(lead, icon, text, tone = 'neutral') {
  const item = { id: store.id('act'), at: now(), leadId: lead.id, leadName: lead.name, icon, text, tone };
  store.addActivity(item);
  events.emit('activity', item);
}

function addTag(lead, tag) {
  if (!lead.tags.includes(tag)) lead.tags.push(tag);
}
function removeTags(lead, tags) {
  lead.tags = lead.tags.filter((t) => !tags.includes(t));
}

function vars(lead) {
  return {
    name: lead.name.split(' ')[0],
    course: lead.courseName,
    institute: config.institute,
    intake: lead.intake,
    counsellor: lead.counsellor?.name || 'our counsellor',
    brochure: config.brochureUrl,
    apply: config.applyUrl,
  };
}

function pushMessage(lead, from, text, extra = {}) {
  const message = { id: store.id('msg'), from, text, at: now(), ...extra };
  lead.messages.push(message);
  events.emit('message', { leadId: lead.id, message });
  return message;
}

async function syncKipps(lead, label) {
  try {
    lead.kippsContactId = await kipps.updateContact(lead, label);
    lead.kippsSyncedAt = now();
    lead.kippsError = null;
  } catch (err) {
    lead.kippsError = err.message;
    timeline(lead, 'error', 'Kipps sync failed', err.message);
  }
}

async function setStage(lead, stage, reason) {
  if (lead.stage === stage) return;
  const from = lead.stageLabel;
  lead.stage = stage;
  lead.stageLabel = STAGES[stage];
  timeline(lead, 'stage', `Stage: ${from} → ${STAGES[stage]}`, reason);
  await syncKipps(lead, `Stage change → ${STAGES[stage]}`);
  touch(lead);
}

// Send a WhatsApp message through the Kipps agent.
// Conversational turns are owned by the Kipps agent in live mode, so we only
// push follow-ups (which enter the campaign at their own node).
async function say(lead, key, { label } = {}) {
  const text = render(lead.language, key, vars(lead));
  const isOutbound = !CONVERSATIONAL.has(key);
  const node = config.kipps.nodes[FOLLOWUP_NODES[key]] || config.kipps.nodes.message || '';

  // Live mode without a template node for this message: Aria sends it inside the
  // chat (brochure, scholarship, handoff), so we don't pretend we sent it.
  if (kipps.live && isOutbound && !node) {
    if (!ARIA_HANDLES.has(key)) timeline(lead, 'error', `Follow-up "${key}" not sent on WhatsApp`, 'Needs a Kipps template node (see README, KIPPS_NODE_*)');
    touch(lead);
    return null;
  }

  if (isOutbound) {
    try {
      await kipps.triggerCampaign(lead, {
        node,
        label: label || `WhatsApp follow-up: ${key}`,
        extra: { followup: key, message: text },
      });
    } catch (err) {
      timeline(lead, 'error', `Could not send "${key}" via Kipps`, err.message);
    }
  }

  if (kipps.live && CONVERSATIONAL.has(key)) return null;
  const message = pushMessage(lead, 'agent', text, { key, via: kipps.live ? 'kipps' : 'demo' });
  touch(lead);
  if (!kipps.live && lead.demo?.autopilot) sim().onAgentMessage(lead, key);
  return message;
}

// ── scheduling ──────────────────────────────────────────────────────

function schedule(lead, type, delayMs) {
  const job = {
    id: store.id('job'),
    leadId: lead.id,
    leadName: lead.name,
    type,
    label: JOB_LABELS[type] || type,
    createdAt: now(),
    runAt: now() + delayMs,
    status: 'pending',
  };
  store.addJob(job);
  events.emit('job', job);
  return job;
}

function cancelJobs(lead, types = null) {
  for (const job of store.jobs()) {
    if (job.leadId === lead.id && job.status === 'pending' && (!types || types.includes(job.type))) {
      job.status = 'cancelled';
      events.emit('job', job);
    }
  }
  store.persist();
}

let ticking = false;
async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const due = store.jobs().filter((j) => j.status === 'pending' && j.runAt <= now());
    for (const job of due) {
      job.status = 'running';
      const lead = store.lead(job.leadId);
      let outcome = 'done';
      try {
        outcome = lead ? (await runJob(job, lead)) || 'done' : 'skipped';
      } catch (err) {
        console.error('[engine] job failed', job.type, err);
        outcome = 'failed';
      }
      job.status = outcome;
      job.finishedAt = now();
      events.emit('job', job);
    }
    store.pruneJobs();
    store.persist();
  } finally {
    ticking = false;
  }
}

async function runJob(job, lead) {
  switch (job.type) {
    case 'NO_REPLY_CHECK':
      if (lead.lastStudentReplyAt || lead.stage !== 'CONTACTED') return 'skipped';
      if (lead.welcomeCall?.status === 'ringing' || onWebCall(lead)) {
        // Still on the thank-you call: decide once it ends.
        schedule(lead, 'NO_REPLY_CHECK', CALL_CHECK_MS);
        return 'skipped';
      }
      if (kipps.live && lead.welcomeCall?.status === 'placed') {
        // Kipps rang them but doesn't share the result: never ring the same student twice.
        timeline(lead, 'voice', 'No second call', 'Already called after the enquiry · see Kipps Call Logs');
        touch(lead);
        return 'done';
      }
      if (lead.welcomeCall?.said) {
        // They already told us on the thank-you call, so we don't ring again.
        const { said } = lead.welcomeCall;
        await voiceResult(lead, { answered: true, interested: !NOT_INTERESTED.test(said), said });
        return 'done';
      }
      if (lead.webCall?.seconds >= TALKED_SECONDS) {
        await talkedToAria(lead);
        return 'done';
      }
      await voiceFallback(lead);
      return 'done';

    case 'WELCOME_CALL':
      if (CLOSED.has(lead.stage)) return 'skipped';
      await welcomeCall(lead);
      return 'done';

    case 'WELCOME_CHECK':
      if (lead.welcomeCall?.status !== 'ringing') return 'skipped';
      await checkWelcomeCall(lead);
      return 'done';

    case 'QUALIFY_NUDGE':
      if (lead.temperature || lead.stage !== 'QUALIFYING' || lead.nudged) return 'skipped';
      await nudgeToFinish(lead);
      return 'done';

    case 'SEND_BROCHURE':
      if (!['NURTURING', 'COUNSELLOR'].includes(lead.stage)) return 'skipped';
      // Live: Aria sends the brochure in the chat and we record it when we see it there.
      if (!(await say(lead, 'brochure', { label: 'Follow-up #1 · Brochure (event-based)' }))) return 'skipped';
      timeline(lead, 'followup', 'Follow-up #1 · Brochure sent', 'Triggered right after qualification');
      activity(lead, 'book', 'received the course brochure', 'info');
      touch(lead);
      return 'done';

    case 'FEE_REMINDER':
      if (lead.stage !== 'NURTURING') return 'skipped';
      if (!(await say(lead, 'fee', { label: 'Follow-up #2 · Fee & scholarship reminder (time-based)' }))) return 'skipped';
      timeline(lead, 'followup', 'Time-based follow-up · Fee & scholarship reminder sent', 'Time-based');
      activity(lead, 'coins', 'got the fee & scholarship reminder', 'info');
      touch(lead);
      return 'done';

    case 'DEADLINE_NUDGE':
      if (!['NURTURING', 'COUNSELLOR'].includes(lead.stage)) return 'skipped';
      if (!(await say(lead, 'deadline', { label: 'Follow-up #3 · Deadline nudge (time-based)' }))) return 'skipped';
      timeline(lead, 'followup', 'Time-based follow-up · Deadline & scholarship reminder sent', `Intake ${lead.intake}`);
      activity(lead, 'clock', `was nudged about the ${lead.intake} deadline`, 'warn');
      touch(lead);
      return 'done';

    case 'COUNSELLOR_SLA':
      if (lead.stage !== 'COUNSELLOR' || lead.counsellorContacted) return 'skipped';
      await escalateToHead(lead);
      return 'done';

    case 'COLD_REENGAGE':
      if (lead.stage !== 'COLD') return 'skipped';
      if (!(await say(lead, 'reengage', { label: 'Follow-up · Re-engagement (time-based)' }))) {
        schedule(lead, 'FINAL_TIMEOUT', config.timing.finalTimeout);
        return 'skipped';
      }
      timeline(lead, 'followup', 'Re-engagement message sent', 'New scholarship announcement');
      schedule(lead, 'FINAL_TIMEOUT', config.timing.finalTimeout);
      touch(lead);
      return 'done';

    case 'FINAL_TIMEOUT':
      if (!['COLD', 'VOICE'].includes(lead.stage)) return 'skipped';
      if (lead.lastStudentReplyAt && lead.lastStudentReplyAt > job.createdAt) return 'skipped';
      addTag(lead, 'lost');
      await setStage(lead, 'LOST', 'No response after all follow-ups');
      activity(lead, 'x', 'went silent and was marked lost', 'danger');
      return 'done';

    case 'CALL_CHECK':
      if (lead.stage !== 'VOICE' || !lead.voice?.callId) return 'skipped';
      await checkCall(lead);
      return 'done';

    case 'VOICE_OUTCOME':
      await sim().resolveVoiceCall(lead);
      return 'done';

    default:
      return 'skipped';
  }
}

// ── workflow steps ──────────────────────────────────────────────────

async function createEnquiry(input, demo = null) {
  const course = config.courses.find((c) => c.id === input.course) || config.courses[0];
  const language = config.languages.find((l) => l.id === input.language) || config.languages[0];

  const lead = {
    id: store.id('lead'),
    name: input.name.trim(),
    phone: normalisePhone(input.phone),
    email: (input.email || '').trim(),
    courseId: course.id,
    courseName: course.name,
    courseShort: course.short,
    city: (input.city || '').trim(),
    intake: input.intake || config.intakes[0],
    language: language.id,
    languageLabel: language.label,
    source: input.source || 'Website form',
    stage: 'NEW',
    stageLabel: STAGES.NEW,
    temperature: null,
    score: null,
    answers: {},
    qaStep: 0,
    counsellor: null,
    counsellorContacted: false,
    escalated: false,
    voice: null,
    tags: ['admission-enquiry', `lang-${language.id}`],
    messages: [],
    timeline: [],
    kippsContactId: null,
    kippsError: null,
    createdAt: now(),
    updatedAt: now(),
    lastStudentReplyAt: null,
    demo: demo || { persona: null, autopilot: false },
    callRef: browserCalls() ? crypto.randomUUID() : null,
  };

  // One open conversation per WhatsApp number: a new enquiry replaces an older open one.
  for (const old of store.leads()) {
    if (old.phone === lead.phone && !CLOSED.has(old.stage)) {
      cancelJobs(old);
      old.stage = 'LOST';
      old.stageLabel = STAGES.LOST;
      timeline(old, 'stage', 'Closed: replaced by a newer enquiry from the same number');
      touch(old);
    }
  }

  store.addLead(lead);
  timeline(lead, 'enquiry', 'Enquiry received', `${lead.source} · ${lead.courseShort} · ${lead.city || 'City not given'}`);
  activity(lead, 'spark', `enquired about ${lead.courseShort}`, 'info');
  touch(lead);

  // 1 · SAVE — contact in Kipps with custom fields + tags
  try {
    lead.kippsContactId = await kipps.upsertContact(lead);
    lead.kippsSyncedAt = now();
    timeline(lead, 'kipps', 'Saved to Kipps Contacts', 'Custom fields: course, city, intake, language, stage');
  } catch (err) {
    lead.kippsError = err.message;
    timeline(lead, 'error', 'Could not save to Kipps', err.message);
  }
  touch(lead);

  // 2 · ACTION — start the WhatsApp AI agent (Kipps campaign workflow)
  try {
    await kipps.triggerCampaign(lead, { label: 'Start WhatsApp AI agent (qualification)', entry: true, extra: { event: 'new_enquiry' } });
    timeline(lead, 'whatsapp', 'WhatsApp AI agent started', `Conversation language: ${lead.languageLabel}`);
  } catch (err) {
    timeline(lead, 'error', 'Could not start WhatsApp agent', err.message);
  }

  await say(lead, 'greet');
  lead.qaStep = 1;
  await say(lead, 'q1');
  await setStage(lead, 'CONTACTED', kipps.live ? 'Welcome template handed to Kipps' : 'Greeting + first qualifying question sent');

  // Aria rings straight away to say thank you
  if (config.kipps.welcomeCall && (config.kipps.voiceAgentId || !kipps.live)) schedule(lead, 'WELCOME_CALL', WELCOME_DELAY_MS);

  // 3 · FOLLOW-UP — if they never reply, the voice agent calls them
  schedule(lead, 'NO_REPLY_CHECK', config.timing.noReplyWait);
  return lead;
}

async function handleStudentMessage(lead, text, origin = 'whatsapp') {
  text = String(text || '').trim().slice(0, 1000);
  if (!text) return;

  pushMessage(lead, 'student', text, { via: origin });
  lead.lastStudentReplyAt = now();
  cancelJobs(lead, ['NO_REPLY_CHECK', 'FINAL_TIMEOUT']);
  touch(lead);

  cancelJobs(lead, ['QUALIFY_NUDGE']);
  const intent = qualifier.detectIntent(text);

  if (intent === 'stop') {
    await say(lead, 'stop');
    cancelJobs(lead);
    addTag(lead, 'lost');
    await setStage(lead, 'LOST', 'Student opted out on WhatsApp');
    activity(lead, 'x', 'opted out', 'danger');
    return;
  }

  if (intent === 'human') {
    await escalate(lead, 'Student asked to talk to a counsellor', 'human');
    return;
  }

  const earlyStages = ['NEW', 'CONTACTED', 'QUALIFYING', 'VOICE'];
  if (intent === 'apply' && !earlyStages.includes(lead.stage)) {
    await markApplied(lead, 'Student replied APPLY on WhatsApp');
    return;
  }

  switch (lead.stage) {
    case 'NEW':
    case 'CONTACTED':
    case 'QUALIFYING':
    case 'VOICE':
    case 'LOST':
      if (lead.stage === 'LOST') {
        removeTags(lead, ['lost']);
        lead.qaStep = 1;
        lead.answers = {};
        timeline(lead, 'whatsapp', 'Lead came back on WhatsApp', 'Restarting qualification');
      }
      if (kipps.live) {
        // Aria (Kipps agent) asks the questions. When she has just asked one
        // (options 1️⃣ 2️⃣ 3️⃣), this reply is the answer, so we score it too.
        if (lead.stage !== 'QUALIFYING') await setStage(lead, 'QUALIFYING', 'Student replied on WhatsApp');
        if (DETAILS_MESSAGE.test(text)) {
          lead.wantsDetails = true;
          timeline(lead, 'whatsapp', 'Asked for the brochure after the call', 'One tap on the enquiry page');
        } else if (OPENING_MESSAGE.test(text) && !lead.temperature) {
          // Student tapped "Continue on WhatsApp" again: Aria restarts from question 1.
          lead.awaitingAnswer = false;
          lead.qaStep = 1;
          lead.answers = {};
        } else if (lead.awaitingAnswer && !lead.temperature) {
          lead.awaitingAnswer = false;
          await answerQuestion(lead, text);
        }
      } else {
        await answerQuestion(lead, text);
      }
      if (lead.stage === 'QUALIFYING' && !lead.temperature && !lead.nudged) {
        schedule(lead, 'QUALIFY_NUDGE', config.timing.qualifyNudge);
      }
      break;

    case 'COLD':
      timeline(lead, 'whatsapp', 'Cold lead re-engaged', `Replied: "${text.slice(0, 60)}"`);
      await qualify(lead, { score: Math.max(lead.score || 0, 45), temperature: 'Warm', by: 'Re-engagement reply' });
      break;

    case 'NURTURING':
      if (intent === 'yes') {
        await escalate(lead, 'Asked about scholarship eligibility', 'scholarship');
      } else {
        timeline(lead, 'whatsapp', 'Student replied during nurture', text.slice(0, 80));
        touch(lead);
      }
      break;

    default:
      timeline(lead, 'whatsapp', 'Student replied', text.slice(0, 80));
      touch(lead);
  }
}

async function answerQuestion(lead, text) {
  if (lead.qaStep < 1 || lead.qaStep > 3) lead.qaStep = 1;
  const question = qualifier.QUESTIONS[lead.qaStep - 1];
  const choice = qualifier.parseChoice(text, question);

  if (lead.stage !== 'QUALIFYING') await setStage(lead, 'QUALIFYING', 'Student started answering');

  if (!choice) {
    await say(lead, 'invalid');
    return;
  }

  lead.answers[question] = choice;
  timeline(lead, 'answer', `Captured ${question}: ${qualifier.LABELS[question][choice]}`, `From reply "${text.slice(0, 40)}"`);
  touch(lead);

  if (lead.qaStep < 3) {
    lead.qaStep += 1;
    await say(lead, `q${lead.qaStep}`);
    return;
  }

  lead.qaStep = 4;
  const result = qualifier.score(lead.answers);
  await qualify(lead, { ...result, by: 'WhatsApp AI agent' });
}

async function qualify(lead, { score, temperature, by }) {
  temperature = String(temperature || '').replace(/^\w/, (c) => c.toUpperCase());
  if (!['Hot', 'Warm', 'Cold'].includes(temperature)) return;

  lead.score = Math.round(Number(score) || { Hot: 80, Warm: 55, Cold: 25 }[temperature]);
  lead.temperature = temperature;
  removeTags(lead, ['hot', 'warm', 'cold']);
  addTag(lead, temperature.toLowerCase());
  timeline(lead, 'ai', `AI qualified lead as ${temperature} (${lead.score}/100)`, by);
  cancelJobs(lead, ['NO_REPLY_CHECK', 'FINAL_TIMEOUT', 'COLD_REENGAGE']);

  const tone = { Hot: 'hot', Warm: 'warm', Cold: 'cold' }[temperature];
  activity(lead, 'gauge', `scored ${temperature} · ${lead.score}/100`, tone);

  if (temperature === 'Hot') {
    assignCounsellor(lead);
    await say(lead, 'hot');
    await setStage(lead, 'COUNSELLOR', `Hot lead → routed to ${lead.counsellor.name}`);
    await notifyCounsellor(lead, 'Hot lead: take over the chat in Kipps Inbox');
    schedule(lead, 'COUNSELLOR_SLA', config.timing.counsellorSla);
    schedule(lead, 'DEADLINE_NUDGE', config.timing.deadlineNudgeDelay);
  } else if (temperature === 'Warm') {
    await setStage(lead, 'NURTURING', 'Warm lead → nurture sequence');
    schedule(lead, 'SEND_BROCHURE', config.timing.brochureDelay);
    schedule(lead, 'FEE_REMINDER', config.timing.feeReminderDelay);
    schedule(lead, 'DEADLINE_NUDGE', config.timing.deadlineNudgeDelay);
  } else {
    await say(lead, 'cold');
    await setStage(lead, 'COLD', 'Low intent → soft close, re-engage later');
    schedule(lead, 'COLD_REENGAGE', config.timing.coldReengageDelay);
  }
}

function assignCounsellor(lead) {
  if (lead.counsellor) return lead.counsellor;
  const load = new Map(config.counsellors.map((c) => [c.name, 0]));
  for (const l of store.leads()) {
    if (l.counsellor && load.has(l.counsellor.name) && !CLOSED.has(l.stage)) load.set(l.counsellor.name, load.get(l.counsellor.name) + 1);
  }
  const pick = [...config.counsellors].sort((a, b) => load.get(a.name) - load.get(b.name))[0];
  lead.counsellor = { ...pick, assignedAt: now() };
  timeline(lead, 'handoff', `Assigned to ${pick.name}`, 'Least-loaded counsellor');
  return lead.counsellor;
}

async function notifyCounsellor(lead, reason) {
  const c = lead.counsellor;
  try {
    await kipps.triggerCampaign(lead, {
      node: config.kipps.nodes.counsellorAlert || config.kipps.nodes.message || '',
      label: `Alert counsellor ${c.name} on WhatsApp`,
      extra: { followup: 'counsellor_alert', alert_to: c.whatsapp, alert_reason: reason },
    });
  } catch (err) {
    timeline(lead, 'error', 'Counsellor alert failed', err.message);
  }
  pushMessage(lead, 'system', `🔔 ${c.name} alerted on WhatsApp: ${reason}`);
  activity(lead, 'bell', `→ ${c.name} alerted (${reason.toLowerCase()})`, 'hot');
  touch(lead);
}

async function escalate(lead, reason, key = 'human') {
  assignCounsellor(lead);
  addTag(lead, 'escalated');
  lead.escalated = true;
  lead.counsellorContacted = false;
  cancelJobs(lead, ['NO_REPLY_CHECK', 'FINAL_TIMEOUT', 'COLD_REENGAGE', 'FEE_REMINDER']);
  await say(lead, key);
  timeline(lead, 'handoff', 'Escalated to a human counsellor', reason);
  await setStage(lead, 'COUNSELLOR', reason);
  await notifyCounsellor(lead, reason);
  schedule(lead, 'COUNSELLOR_SLA', config.timing.counsellorSla);
}

async function escalateToHead(lead) {
  const previous = lead.counsellor?.name || 'counsellor';
  addTag(lead, 'sla-breach');
  lead.counsellor = { ...config.headCounsellor, assignedAt: now() };
  timeline(lead, 'handoff', 'SLA breached → escalated to head counsellor', `${previous} did not reply in time`);
  activity(lead, 'alert', `SLA breached by ${previous} → ${lead.counsellor.name}`, 'danger');
  await syncKipps(lead, 'Reassign to head counsellor (SLA breach)');
  await notifyCounsellor(lead, `SLA breach: ${previous} has not replied yet`);
}

// Time-based follow-up: the student went quiet halfway through the questions.
// Kipps sends the approved welcome template again, which simply asks the first
// question. Meta delivers templates only when the WhatsApp account has billing set up.
async function nudgeToFinish(lead) {
  lead.nudged = true;
  try {
    await kipps.triggerCampaign(lead, { label: 'Time-based follow-up · Nudge to finish the questions', entry: true, extra: { event: 'qualify_nudge' } });
  } catch (err) {
    timeline(lead, 'error', 'Nudge could not be sent', err.message);
    touch(lead);
    return;
  }
  lead.qaStep = 1;
  lead.answers = {};
  lead.awaitingAnswer = true;
  const wait = Math.round(config.timing.qualifyNudge / 1000);
  timeline(lead, 'followup', 'Time-based follow-up · Nudge triggered in Kipps campaign', `Student went quiet mid-questions for ${wait}s → admission_welcome template`);
  activity(lead, 'clock', 'went quiet mid-chat → nudge triggered in Kipps', 'warn');
  if (!kipps.live) await say(lead, 'q1');
  touch(lead);
}

// ── browser calls ───────────────────────────────────────────────────
// Without a phone number in Kipps, Aria rings on the enquiry page instead. The page
// asks for its call status with a random reference, so it never sees lead data.

function browserCalls() {
  return kipps.live && config.kipps.callMode === 'browser' && Boolean(config.kipps.voiceAgentId);
}

const pageOpen = (lead) => now() - (lead.pageSeenAt || 0) < 12_000;

const onWebCall = (lead) =>
  ['ringing', 'talking'].includes(lead.webCall?.status) && now() - lead.webCall.startedAt < CALL_MAX_MS;

function ringBrowser(lead, reason) {
  lead.webCall = { id: store.id('call'), status: 'ringing', reason, startedAt: now() };
  timeline(lead, 'voice', reason === 'welcome' ? 'Aria is calling to say thank you' : 'Aria is calling: no WhatsApp reply', 'Ringing on the enquiry page');
  activity(lead, 'phone', reason === 'welcome' ? 'is getting a thank-you call from Aria' : 'did not reply → voice agent calling', reason === 'welcome' ? 'info' : 'warn');
  events.emit('voice', { leadId: lead.id, status: 'ringing', name: lead.name, reason });
  touch(lead);
}

const leadByCallRef = (ref) => (ref ? store.leads().find((l) => l.callRef === ref) : null);

function webCallStatus(ref) {
  const lead = leadByCallRef(ref);
  if (!lead) return null;
  lead.pageSeenAt = now();
  return { ring: lead.webCall?.status === 'ringing', callId: lead.webCall?.id || null, reason: lead.webCall?.reason || null };
}

async function webCallEvent(ref, event) {
  const lead = leadByCallRef(ref);
  if (!lead) return false;
  const waiting = lead.stage === 'VOICE';

  if (event === 'accepted') {
    if (lead.webCall?.status === 'talking') return true;
    lead.webCall = { id: store.id('call'), reason: 'student', startedAt: now(), ...(lead.webCall?.status === 'ringing' ? lead.webCall : {}), status: 'talking', acceptedAt: now() };
    if (waiting) {
      cancelJobs(lead, ['FINAL_TIMEOUT']);
      schedule(lead, 'FINAL_TIMEOUT', CALL_MAX_MS);
    }
    events.emit('voice', { leadId: lead.id, status: 'answered', name: lead.name });
    timeline(lead, 'voice', 'Student is talking to Aria', 'Browser voice call');
    touch(lead);
    return true;
  }

  const talked = event === 'ended' && lead.webCall?.status === 'talking';
  const unanswered = event !== 'ended' && lead.webCall?.status === 'ringing';
  if (!talked && !unanswered) return true;

  if (talked) {
    const seconds = Math.round((now() - lead.webCall.acceptedAt) / 1000);
    Object.assign(lead.webCall, { status: 'ended', seconds });
    timeline(lead, 'voice', 'Call with Aria ended', `Lasted ${seconds}s · details in Kipps Call History`);
  } else {
    lead.webCall.status = event;
    events.emit('voice', { leadId: lead.id, status: 'no-answer', name: lead.name });
    timeline(lead, 'voice', event === 'declined' ? 'Student declined the call' : 'Call not answered');
  }
  if (waiting) {
    cancelJobs(lead, ['FINAL_TIMEOUT']);
    if (lead.webCall.seconds >= TALKED_SECONDS) await talkedToAria(lead);
    else schedule(lead, 'FINAL_TIMEOUT', config.timing.finalTimeout);
  }
  touch(lead);
  return true;
}

// A real conversation with Aria shows interest, so the lead goes to nurture.
async function talkedToAria(lead) {
  if (lead.temperature) return;
  lead.voice = { ...(lead.voice || {}), status: 'answered', endedAt: now() };
  timeline(lead, 'voice', 'Student spoke to Aria', `${lead.webCall.seconds}s on the voice call`);
  await qualify(lead, { score: 55, temperature: 'Warm', by: 'Voice call with Aria' });
}

// Ring the student. Returns the Kipps call, or the reason it wasn't placed.
async function placeCall(lead, reason) {
  if (kipps.live && !withinCallHours()) {
    return { problem: `Outside calling hours (${config.kipps.callHours.join(':00 to ')}:00 IST)` };
  }
  try {
    const call = await kipps.triggerVoiceCall(lead, reason);
    return call ? { call } : { problem: 'Set KIPPS_VOICE_AGENT_ID and KIPPS_PHONE_NUMBER to let the voice agent call' };
  } catch (err) {
    return { problem: String(err.data?.detail || err.data?.error || err.data?.message || err.message).slice(0, 200) };
  }
}

// Thank-you call right after the form. WhatsApp carries on as usual next to it.
async function welcomeCall(lead) {
  const recent = store.leads().some(
    (l) => l.id !== lead.id && l.phone === lead.phone && l.welcomeCall?.callId && now() - l.welcomeCall.startedAt < WELCOME_GAP_MS
  );
  if (browserCalls()) {
    if (lead.webCall) return;
    if (pageOpen(lead)) ringBrowser(lead, 'welcome');
    else timeline(lead, 'voice', 'Thank-you call not shown', 'Browser calls need the page open on https or localhost');
    touch(lead);
    return;
  }
  if (recent) {
    timeline(lead, 'voice', 'Thank-you call skipped', 'This number was called less than 2 minutes ago');
    touch(lead);
    return;
  }

  lead.welcomeCall = { status: 'starting', startedAt: now() };
  const { call, problem } = await placeCall(lead, 'thank-you call');
  if (!call) {
    lead.welcomeCall.status = 'not-placed';
    timeline(lead, 'error', 'Thank-you call not placed', problem);
    touch(lead);
    return;
  }

  lead.welcomeCall.callId = call.id || null;
  lead.welcomeCall.status = kipps.live && call.id ? 'ringing' : 'placed';
  timeline(lead, 'voice', 'Aria is calling to say thank you', 'Right after the enquiry form');
  activity(lead, 'phone', 'is getting a thank-you call from Aria', 'info');
  events.emit('voice', { leadId: lead.id, status: 'ringing', name: lead.name, reason: 'welcome' });
  touch(lead);
  if (lead.welcomeCall.status === 'ringing') schedule(lead, 'WELCOME_CHECK', CALL_CHECK_MS);
}

async function checkWelcomeCall(lead) {
  const result = await readCall(lead.welcomeCall);
  if (!result) {
    schedule(lead, 'WELCOME_CHECK', CALL_CHECK_MS);
    return;
  }
  if (result.unknown) {
    lead.welcomeCall.status = 'placed';
    touch(lead);
    return;
  }
  Object.assign(lead.welcomeCall, { status: result.answered ? 'answered' : 'no-answer', said: result.said, endedAt: now() });
  events.emit('voice', { leadId: lead.id, status: lead.welcomeCall.status, name: lead.name });
  if (result.answered) timeline(lead, 'voice', 'Thank-you call answered', result.said ? `Student said: "${result.said.slice(0, 160)}"` : '');
  else timeline(lead, 'voice', 'Thank-you call not answered', result.reason);
  touch(lead);
}

async function voiceFallback(lead) {
  addTag(lead, 'voice-fallback');
  lead.voice = { status: 'starting', startedAt: now() };
  await setStage(lead, 'VOICE', `No WhatsApp reply in ${Math.round(config.timing.noReplyWait / 1000)}s window`);

  if (browserCalls()) {
    if (pageOpen(lead)) {
      ringBrowser(lead, 'fallback');
    } else {
      lead.voice.status = 'not-placed';
      timeline(lead, 'voice', 'Voice call not placed', 'The student closed the page and no phone number is connected');
      touch(lead);
    }
    schedule(lead, 'FINAL_TIMEOUT', config.timing.finalTimeout);
    return;
  }

  const { call, problem } = await placeCall(lead, 'no-reply fallback');
  if (!call) {
    lead.voice.status = 'not-placed';
    timeline(lead, 'error', 'Voice call not placed', problem);
    touch(lead);
    schedule(lead, 'FINAL_TIMEOUT', config.timing.finalTimeout);
    return;
  }

  lead.voice.status = 'ringing';
  lead.voice.callId = call.id || null;
  timeline(lead, 'voice', 'Voice agent is calling', `Kipps voice agent is ringing the student in ${lead.languageLabel}`);
  pushMessage(lead, 'system', '📞 No reply on WhatsApp, so the voice agent is calling the student');
  activity(lead, 'phone', 'did not reply → voice agent calling', 'warn');
  events.emit('voice', { leadId: lead.id, status: 'ringing', name: lead.name });
  touch(lead);

  if (!kipps.live) schedule(lead, 'VOICE_OUTCOME', 9000);
  else if (lead.voice.callId) schedule(lead, 'CALL_CHECK', CALL_CHECK_MS);
  else schedule(lead, 'FINAL_TIMEOUT', config.timing.finalTimeout);
}

function withinCallHours() {
  const [from, to] = config.kipps.callHours;
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(now()));
  return hour >= from && hour < to;
}

// What the student said on the call. Kipps returns the transcript as a list of turns or as text.
function studentWords(transcript) {
  let turns = transcript;
  if (typeof turns === 'string') {
    try {
      turns = JSON.parse(turns);
    } catch {
      return [...turns.matchAll(/^\s*(?:user|customer|human)\s*:\s*(.+)$/gim)].map((m) => m[1].trim());
    }
  }
  if (turns && !Array.isArray(turns)) turns = turns.items || turns.messages || turns.transcript || [];
  return (Array.isArray(turns) ? turns : [])
    .filter((x) => /^(user|customer|human)$/i.test(x?.role || x?.speaker || ''))
    .map((x) => [].concat(x.content ?? x.text ?? x.message ?? '').filter((p) => typeof p === 'string').join(' ').trim())
    .filter(Boolean);
}

const CALL_CHECK_MS = 8000;
const WELCOME_DELAY_MS = 4000;
const TALKED_SECONDS = 20;
const WELCOME_GAP_MS = 2 * 60_000;
const CALL_MAX_MS = 10 * 60_000;
const NOT_INTERESTED = /not interested|no interest|don'?t call|do not call|wrong number|already joined|रुचि नहीं|नहीं चाहिए|ఆసక్తి లేదు|వద్దు/i;

// How a call ended and what the student said, or null while it is still going on.
async function readCall(state) {
  const age = now() - state.startedAt;
  let call = null;
  try {
    call = await kipps.getPhoneCall(state.callId);
  } catch (err) {
    // A temporary error is tried again. Not found or not allowed means Kipps won't share it.
    if ([401, 403, 404].includes(err.status)) state.refused = (state.refused || 0) + 1;
    if (state.refused >= 3) return { unknown: true };
  }
  const status = String(call?.call_end_status || 'started').toLowerCase();
  const said = studentWords(call?.call_transcript);

  if (status === 'started' && age < CALL_MAX_MS) return null;
  if (status === 'completed') {
    // The transcript can arrive a little after the call ends.
    state.waits = (state.waits || 0) + 1;
    if (!said.length && state.waits <= 4) return null;
    return { answered: true, said: said.join(' ') };
  }
  return { answered: false, said: '', reason: status === 'started' ? 'No result from Kipps' : `Kipps call status: ${status}` };
}

async function checkCall(lead) {
  const result = await readCall(lead.voice);
  if (!result) {
    schedule(lead, 'CALL_CHECK', CALL_CHECK_MS);
    return;
  }
  if (result.unknown) {
    lead.voice.status = 'placed';
    schedule(lead, 'FINAL_TIMEOUT', config.timing.finalTimeout);
    touch(lead);
    return;
  }
  await voiceResult(lead, { ...result, interested: result.answered && !NOT_INTERESTED.test(result.said) });
}

async function voiceResult(lead, { answered, interested, said = '', reason = '' }) {
  lead.voice = { ...(lead.voice || {}), status: answered ? 'answered' : 'no-answer', endedAt: now() };
  events.emit('voice', { leadId: lead.id, status: lead.voice.status, name: lead.name });
  if (answered && interested) {
    timeline(lead, 'voice', 'Voice call answered: student is interested', said ? `Student said: "${said.slice(0, 160)}"` : 'Moving to nurture');
    pushMessage(lead, 'system', '📞 Call answered: student is interested');
    await say(lead, 'voiceWarm');
    await qualify(lead, { score: 55, temperature: 'Warm', by: 'Voice agent call' });
  } else if (answered) {
    timeline(lead, 'voice', 'Voice call answered: not interested right now', said ? `Student said: "${said.slice(0, 160)}"` : '');
    pushMessage(lead, 'system', '📞 Call answered: not interested right now');
    await qualify(lead, { score: 20, temperature: 'Cold', by: 'Voice agent call' });
  } else {
    timeline(lead, 'voice', 'Voice call not answered', reason || 'Waiting for a final reply window');
    pushMessage(lead, 'system', '📞 Call not answered');
    schedule(lead, 'FINAL_TIMEOUT', config.timing.finalTimeout);
    touch(lead);
  }
}

async function markApplied(lead, reason) {
  cancelJobs(lead);
  addTag(lead, 'applied');
  await say(lead, 'applied');
  await setStage(lead, 'APPLIED', reason);
  activity(lead, 'trophy', 'applied! 🎉', 'success');
}

async function counsellorAction(lead, action) {
  switch (action) {
    case 'called':
      lead.counsellorContacted = true;
      cancelJobs(lead, ['COUNSELLOR_SLA']);
      timeline(lead, 'handoff', `${lead.counsellor?.name || 'Counsellor'} contacted the student`, 'SLA met');
      pushMessage(lead, 'system', `✅ ${lead.counsellor?.name || 'Counsellor'} contacted the student`);
      activity(lead, 'check', `was contacted by ${lead.counsellor?.name || 'counsellor'}`, 'success');
      touch(lead);
      break;
    case 'applied':
      await markApplied(lead, 'Marked applied by counsellor');
      break;
    case 'lost':
      cancelJobs(lead);
      addTag(lead, 'lost');
      await setStage(lead, 'LOST', 'Closed by counsellor');
      activity(lead, 'x', 'was closed as lost', 'danger');
      break;
    case 'escalate':
      await escalate(lead, 'Escalated manually from console', 'human');
      break;
    case 'voice':
      cancelJobs(lead, ['NO_REPLY_CHECK']);
      await voiceFallback(lead);
      break;
    default:
      throw new Error('Unknown action');
  }
}

// Events Kipps pushes to us (workflow "HTTP request" nodes / call results).
async function handleKippsEvent(body) {
  const phone = normalisePhone(body.phone_number || body.phone || body.contact?.phone_number || body.from);
  const lead = phone && store.leadByPhone(phone);
  if (!lead) return { ok: false, reason: 'unknown contact' };

  const event = String(body.event || body.type || '').toLowerCase();
  const temperature = body.lead_temperature || body.temperature || body.qualification;

  if (['message', 'inbound_message', 'user_message'].includes(event)) {
    await handleStudentMessage(lead, body.text || body.message || body.body, 'kipps');
  } else if (event.includes('call')) {
    await voiceResult(lead, {
      answered: body.answered !== false && body.status !== 'no-answer',
      interested: Boolean(body.interested ?? /interest|warm|hot/i.test(String(body.outcome || ''))),
    });
  } else if (['handoff', 'escalate', 'human'].includes(event)) {
    await escalate(lead, body.reason || 'Kipps agent requested a human', 'human');
  } else if (temperature) {
    if (body.answers && typeof body.answers === 'object') lead.answers = { ...lead.answers, ...body.answers };
    await qualify(lead, { score: body.score ?? body.lead_score, temperature, by: 'Kipps WhatsApp AI agent' });
  } else {
    return { ok: false, reason: 'unrecognised event' };
  }
  return { ok: true, leadId: lead.id };
}

// Follow-ups Aria sends in the chat after the result, read from the real conversation.
const ARIA_FOLLOWUPS = [
  { id: 'brochure', match: (t) => /drive\.google|brochure/i.test(t) && /https?:\/\//.test(t), title: 'Event-based follow-up · Brochure sent on WhatsApp', icon: 'book', text: 'received the course brochure' },
  { id: 'scholarship', match: (t) => /scholarship/i.test(t) && /(%|percent|12th)/i.test(t), title: 'Event-based follow-up · Scholarship check sent on WhatsApp', icon: 'coins', text: 'got the scholarship check' },
];
function trackAriaFollowup(lead, text) {
  if (lead.wantsDetails && /brochure|ब्रोशर|బ్రోచర్/i.test(text) && /https?:\/\//.test(text)) {
    lead.wantsDetails = false;
    timeline(lead, 'followup', 'Event-based follow-up · Brochure sent after the call', 'Sent by Aria on WhatsApp');
    activity(lead, 'book', 'got the brochure after the call', 'info');
    return;
  }
  if (!lead.temperature) return;
  lead.ariaFollowups ||= [];
  for (const f of ARIA_FOLLOWUPS) {
    if (lead.ariaFollowups.includes(f.id) || !f.match(text)) continue;
    lead.ariaFollowups.push(f.id);
    timeline(lead, 'followup', f.title, 'Event-based: sent by Aria right after the result');
    activity(lead, f.icon, f.text, 'info');
  }
}

// Kipps sends times in UTC without a zone ("2026-12-17T07:02:36.32"); read them as UTC.
function parseKippsTime(value) {
  const text = String(value || '');
  if (!text) return 0;
  const hasZone = /(z|[+-]\d\d:?\d\d)$/i.test(text);
  return Date.parse(hasZone ? text : `${text}Z`) || 0;
}

// Live mode: pick up replies + qualification tags straight from Kipps.
function extractMessages(data) {
  const list = Array.isArray(data) ? data : data?.results || data?.messages || data?.data || data?.conversation || [];
  const flat = [];
  for (const item of list) {
    if (Array.isArray(item?.messages)) flat.push(...item.messages);
    else flat.push(item);
  }
  return flat
    .map((m) => ({
      id: String(m.id || m.uuid || m.message_id || `${m.created_at}-${m.text || m.message}`),
      text: m.text || m.message || m.body || m.content || '',
      fromUser: /^(user|customer|inbound|contact)$/i.test(String(m.role || m.sender || m.direction || m.from_type || m.type || '')),
      at: parseKippsTime(m.created_at || m.timestamp || m.time),
      failed: m.delivery_status === 'delivery_failed',
    }))
    .filter((m) => m.text);
}

async function pollKipps() {
  const active = store.leads().filter((l) => !CLOSED.has(l.stage) && now() - l.updatedAt < 2 * 86400_000);
  for (const lead of active) {
    try {
      const convo = await kipps.getConversation(lead.phone);
      lead.seenKippsIds ||= [];
      for (const m of extractMessages(convo).sort((a, b) => a.at - b.at)) {
        if (lead.seenKippsIds.includes(m.id)) continue;
        lead.seenKippsIds.push(m.id);
        // Older chats on the same number belong to earlier enquiries.
        if (m.at && m.at < lead.createdAt - 60_000) continue;
        if (m.failed) {
          // Meta refused it (e.g. no payment method), so the student never saw it.
          if (!lead.deliveryFailed) timeline(lead, 'whatsapp', 'WhatsApp template not delivered', 'Refused by Meta · the student can still start the chat from the enquiry page');
          lead.deliveryFailed = true;
          continue;
        }
        if (m.fromUser) await handleStudentMessage(lead, m.text, 'kipps');
        else {
          pushMessage(lead, 'agent', m.text, { via: 'kipps' });
          if (/1️⃣/.test(m.text)) lead.awaitingAnswer = true;
          trackAriaFollowup(lead, m.text);
        }
      }
      if (!lead.temperature && ['QUALIFYING', 'CONTACTED'].includes(lead.stage)) {
        const meta = await kipps.getContactMeta(lead.phone);
        const tags = (meta?.tags || []).map((t) => String(t.name || t).toLowerCase());
        const temp = ['hot', 'warm', 'cold'].find((t) => tags.includes(t)) || meta?.custom_fields?.lead_temperature;
        if (temp && temp !== 'Unscored') await qualify(lead, { score: meta?.custom_fields?.lead_score, temperature: temp, by: 'Kipps WhatsApp AI agent' });
      }
      touch(lead);
    } catch (err) {
      console.warn('[poll]', lead.phone.slice(-4), err.message);
    }
  }
}

function start() {
  setInterval(tick, 1000);
  if (kipps.live) setInterval(pollKipps, config.pollMs);
}

function stats() {
  const leads = store.leads();
  const count = (fn) => leads.filter(fn).length;
  const byStage = Object.fromEntries(Object.keys(STAGES).map((s) => [s, count((l) => l.stage === s)]));
  const replied = count((l) => l.lastStudentReplyAt);
  const qualified = count((l) => l.temperature);
  const jobs = store.jobs();
  const followupsSent =
    jobs.filter((j) => j.status === 'done' && ['SEND_BROCHURE', 'FEE_REMINDER', 'DEADLINE_NUDGE', 'COLD_REENGAGE', 'QUALIFY_NUDGE'].includes(j.type)).length +
    leads.reduce((n, l) => n + (l.ariaFollowups?.length || 0), 0);
  const firstReplyTimes = leads
    .map((l) => {
      const first = l.messages.find((m) => m.from === 'agent');
      return first ? first.at - l.createdAt : null;
    })
    .filter((v) => v != null);

  return {
    total: leads.length,
    byStage,
    temperature: { Hot: count((l) => l.temperature === 'Hot'), Warm: count((l) => l.temperature === 'Warm'), Cold: count((l) => l.temperature === 'Cold') },
    replied,
    qualified,
    applied: byStage.APPLIED,
    escalations: count((l) => l.escalated || l.tags.includes('escalated')),
    voiceCalls: count((l) => l.tags.includes('voice-fallback')),
    followupsSent,
    pendingJobs: jobs.filter((j) => j.status === 'pending').length,
    avgFirstResponseMs: firstReplyTimes.length ? firstReplyTimes.reduce((a, b) => a + b, 0) / firstReplyTimes.length : 0,
    byLanguage: Object.fromEntries(config.languages.map((l) => [l.id, count((x) => x.language === l.id)])),
    funnel: [
      { label: 'Enquiries', value: leads.length },
      { label: 'Engaged on WhatsApp', value: replied },
      { label: 'AI qualified', value: qualified },
      { label: 'With counsellor', value: count((l) => l.counsellor) },
      { label: 'Applied', value: byStage.APPLIED },
    ],
  };
}

module.exports = {
  STAGES,
  JOB_LABELS,
  normalisePhone,
  createEnquiry,
  handleStudentMessage,
  handleKippsEvent,
  counsellorAction,
  voiceResult,
  stats,
  start,
  webCallStatus,
  webCallEvent,
};
