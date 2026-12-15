// Demo-mode students. Each simulated lead gets a persona and answers the
// WhatsApp agent the way a real student of that type would, so the whole
// pipeline (qualification, follow-ups, escalation, voice fallback) can be
// shown end to end without a phone.
const config = require('./config');

const engine = () => require('./engine');

const FIRST = ['Aarav', 'Ananya', 'Rohan', 'Sneha', 'Karthik', 'Priyanka', 'Vikram', 'Divya', 'Rahul', 'Meghana', 'Arjun', 'Kavya', 'Siddharth', 'Lakshmi', 'Aditya', 'Pooja', 'Harsha', 'Ishita', 'Nikhil', 'Sravani', 'Imran', 'Zoya', 'Varun', 'Tanvi'];
const LAST = ['Reddy', 'Sharma', 'Verma', 'Naidu', 'Iyer', 'Gupta', 'Rao', 'Patel', 'Kumar', 'Chowdary', 'Singh', 'Nair', 'Joshi', 'Varma', 'Khan', 'Das'];
const CITIES = ['Hyderabad', 'Vijayawada', 'Warangal', 'Visakhapatnam', 'Lucknow', 'Jaipur', 'Pune', 'Bengaluru', 'Indore', 'Guntur', 'Nagpur', 'Patna', 'Delhi', 'Tirupati'];
const SOURCES = ['Website form', 'Meta lead ad', 'Google ad', 'Education fair QR', 'Instagram'];

const ANSWERS = {
  en: {
    interest: { 1: ['1', 'Very keen, ready to apply'], 2: ['2', 'Exploring a few options'], 3: ['3', 'Just checking info'] },
    budget: { 1: ['1', 'Above 2 lakh is fine'], 2: ['2', 'Around 1.5 lakh'], 3: ['3', 'Below 1 lakh'] },
    timeline: { 1: ['1', 'This intake itself'], 2: ['2', 'Next intake'], 3: ['3', 'Not decided yet'] },
    yes: ['Yes please', 'YES'],
    apply: ['APPLY', 'Apply'],
  },
  hi: {
    interest: { 1: ['1', 'पक्का, आवेदन करना है'], 2: ['2', 'अभी विकल्प देख रहे हैं'], 3: ['3', 'बस जानकारी चाहिए'] },
    budget: { 1: ['1'], 2: ['2', 'लगभग 1.5 लाख'], 3: ['3', 'कम बजट है'] },
    timeline: { 1: ['1', 'इसी इनटेक में'], 2: ['2', 'अगले इनटेक में'], 3: ['3', 'अभी तय नहीं'] },
    yes: ['हाँ', 'haan ji'],
    apply: ['APPLY'],
  },
  te: {
    interest: { 1: ['1', 'పూర్తిగా సిద్ధంగా ఉన్నాను'], 2: ['2'], 3: ['3', 'సమాచారం కోసం మాత్రమే'] },
    budget: { 1: ['1'], 2: ['2'], 3: ['3'] },
    timeline: { 1: ['1', 'ఈ ఇన్‌టేక్‌లోనే'], 2: ['2', 'తదుపరి ఇన్‌టేక్‌లో'], 3: ['3', 'ఇంకా నిర్ణయించలేదు'] },
    yes: ['అవును', 'సరే'],
    apply: ['APPLY'],
  },
};

const PERSONAS = {
  hot: { interest: 1, budget: 1, timeline: 1 },
  warm: { interest: 2, budget: 2, timeline: 2 },
  cold: { interest: 3, budget: 3, timeline: 3 },
  silent: null,
};

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const chance = (p) => Math.random() < p;
const later = (ms, fn) => setTimeout(() => fn().catch((e) => console.error('[sim]', e)), ms);

function randomLead() {
  const personas = ['hot', 'warm', 'warm', 'cold', 'silent'];
  const languages = ['en', 'en', 'hi', 'te'];
  const name = `${pick(FIRST)} ${pick(LAST)}`;
  return {
    input: {
      name,
      phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`,
      email: `${name.split(' ')[0].toLowerCase()}${Math.floor(Math.random() * 90 + 10)}@example.com`,
      course: pick(config.courses).id,
      city: pick(CITIES),
      intake: pick(config.intakes),
      language: pick(languages),
      source: pick(SOURCES),
    },
    persona: pick(personas),
  };
}

async function spawn(count = 1) {
  const created = [];
  for (let i = 0; i < count; i++) {
    const { input, persona } = randomLead();
    created.push(await engine().createEnquiry(input, { persona, autopilot: true }));
    await new Promise((r) => setTimeout(r, 450));
  }
  return created;
}

function reply(lead, text, delay = 1800 + Math.random() * 2200) {
  later(delay, async () => {
    const fresh = require('./store').lead(lead.id);
    if (fresh) await engine().handleStudentMessage(fresh, text, 'simulator');
  });
}

// Called after every agent message to an autopilot lead.
function onAgentMessage(lead, key) {
  const persona = lead.demo?.persona;
  const bank = ANSWERS[lead.language] || ANSWERS.en;
  if (!persona || persona === 'silent' && !lead.voice) return;

  const plan = PERSONAS[persona] || PERSONAS.warm;
  const question = { q1: 'interest', q2: 'budget', q3: 'timeline' }[key];

  if (question) {
    reply(lead, pick(bank[question][plan[question]]));
  } else if (key === 'fee' && chance(0.45)) {
    reply(lead, pick(bank.yes), 3500);
  } else if (key === 'deadline' && chance(persona === 'hot' ? 0.8 : 0.55)) {
    reply(lead, pick(bank.apply), 4000);
  } else if (key === 'reengage' && chance(0.4)) {
    reply(lead, pick(bank.yes), 4000);
  } else if (['hot', 'human', 'scholarship'].includes(key) && chance(0.65)) {
    // The counsellor picks up the lead before the SLA runs out (most of the time).
    later(8000 + Math.random() * 12000, async () => {
      const fresh = require('./store').lead(lead.id);
      if (fresh && fresh.stage === 'COUNSELLOR' && !fresh.counsellorContacted) await engine().counsellorAction(fresh, 'called');
    });
  }
}

async function resolveVoiceCall(lead) {
  const persona = lead.demo?.persona;
  const answered = persona === 'silent' ? chance(0.6) : chance(0.75);
  const interested = answered && chance(0.7);
  await engine().voiceResult(lead, { answered, interested });
}

module.exports = { spawn, onAgentMessage, resolveVoiceCall };
