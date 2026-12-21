const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const env = (key, fallback = '') => {
  const v = process.env[key];
  return v === undefined || v === '' ? fallback : v.trim();
};
const num = (key, fallback) => {
  const v = Number(env(key, ''));
  return Number.isFinite(v) && env(key, '') !== '' ? v : fallback;
};

function parsePeople(raw) {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const [name, whatsapp = '', kippsUserId = ''] = entry.split(':').map((p) => p.trim());
      return { name, whatsapp, kippsUserId: kippsUserId || null };
    });
}

const UNIT_MS = { seconds: 1000, minutes: 60_000, hours: 3_600_000 };
const timeUnit = UNIT_MS[env('TIME_UNIT', 'seconds')] ? env('TIME_UNIT', 'seconds') : 'seconds';
const t = (key, fallback) => num(key, fallback) * UNIT_MS[timeUnit];

const apiKey = env('KIPPS_API_KEY');
const username = env('KIPPS_USERNAME');
const password = env('KIPPS_PASSWORD');
const hasCredentials = Boolean(apiKey || (username && password));
const requestedMode = env('KIPPS_MODE', 'auto');
const mode = requestedMode === 'demo' ? 'demo' : requestedMode === 'live' || hasCredentials ? 'live' : 'demo';

module.exports = {
  port: num('PORT', 4000),
  mode,
  institute: env('INSTITUTE_NAME', 'Nova Institute of Technology'),
  whatsappNumber: env('WHATSAPP_NUMBER', '917288031261').replace(/\D/g, ''),

  brochureUrl: env('BROCHURE_URL', 'https://example.edu/brochure.pdf'),
  applyUrl: env('APPLY_URL', 'https://example.edu/apply'),
  adminToken: env('ADMIN_TOKEN'),
  webhookSecret: env('WEBHOOK_SECRET'),
  pollMs: num('POLL_SECONDS', 5) * 1000,

  kipps: {
    baseUrl: env('KIPPS_BASE_URL', 'https://backend.kipps.ai').replace(/\/+$/, ''),
    apiKey,
    authScheme: env('KIPPS_AUTH_SCHEME', 'Api-Key'),
    username,
    password,
    campaignUuid: env('KIPPS_CAMPAIGN_UUID'),
    triggerNode: env('KIPPS_TRIGGER_NODE'),
    voiceAgentId: env('KIPPS_VOICE_AGENT_ID'),
    phoneNumber: env('KIPPS_PHONE_NUMBER').replace(/[^\d+]/g, ''),
    appUrl: env('KIPPS_APP_URL', 'https://app.kipps.ai').replace(/\/+$/, ''),
    callMode: env('VOICE_CALLS', 'browser').toLowerCase() === 'phone' ? 'phone' : 'browser',
    welcomeCall: env('WELCOME_CALL', 'on').toLowerCase() !== 'off',
    callHours: env('VOICE_CALL_HOURS', '9-21').split('-').map(Number),
    voiceCampaignUuid: env('KIPPS_VOICE_CAMPAIGN_UUID'),
    voiceTriggerNode: env('KIPPS_VOICE_TRIGGER_NODE'),
    nodes: {
      message: env('KIPPS_NODE_MESSAGE'),
      brochure: env('KIPPS_NODE_BROCHURE'),
      feeReminder: env('KIPPS_NODE_FEE_REMINDER'),
      deadline: env('KIPPS_NODE_DEADLINE'),
      reengage: env('KIPPS_NODE_REENGAGE'),
      counsellorAlert: env('KIPPS_NODE_COUNSELLOR_ALERT'),
    },
  },

  counsellors: parsePeople(
    env('COUNSELLORS', 'Priya Sharma:+919800000001:,Arjun Reddy:+919800000002:,Fatima Khan:+919800000003:')
  ),
  headCounsellor: parsePeople(env('HEAD_COUNSELLOR', 'Dr. Meera Iyer:+919800000009:'))[0],

  timing: {
    unit: timeUnit,
    noReplyWait: t('NO_REPLY_WAIT', 60),
    qualifyNudge: t('QUALIFY_NUDGE_DELAY', 45),
    brochureDelay: t('BROCHURE_DELAY', 4),
    feeReminderDelay: t('FEE_REMINDER_DELAY', 30),
    deadlineNudgeDelay: t('DEADLINE_NUDGE_DELAY', 60),
    counsellorSla: t('COUNSELLOR_SLA', 45),
    coldReengageDelay: t('COLD_REENGAGE_DELAY', 40),
    finalTimeout: t('FINAL_TIMEOUT', 50),
  },

  courses: [
    { id: 'btech-cse', name: 'B.Tech Computer Science', short: 'B.Tech CSE', icon: 'cpu', fee: '₹1.8L / yr' },
    { id: 'btech-ai', name: 'B.Tech AI & Data Science', short: 'B.Tech AI-DS', icon: 'spark', fee: '₹2.1L / yr' },
    { id: 'bba', name: 'BBA (Business Analytics)', short: 'BBA', icon: 'chart', fee: '₹1.2L / yr' },
    { id: 'mba', name: 'MBA', short: 'MBA', icon: 'briefcase', fee: '₹2.6L / yr' },
    { id: 'bdes', name: 'B.Des Communication Design', short: 'B.Des', icon: 'pen', fee: '₹1.6L / yr' },
    { id: 'bca', name: 'BCA', short: 'BCA', icon: 'code', fee: '₹0.9L / yr' },
  ],
  intakes: ['July 2027', 'January 2028'],
  languages: [
    { id: 'en', label: 'English', native: 'English' },
    { id: 'hi', label: 'Hindi', native: 'हिंदी' },
    { id: 'te', label: 'Telugu', native: 'తెలుగు' },
  ],
};
