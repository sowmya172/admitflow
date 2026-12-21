// Thin client for the Kipps.AI REST API (https://backend.kipps.ai/api/docs/).
// In demo mode the same calls are recorded but answered locally, so the
// console shows exactly what would hit Kipps in production.
const crypto = require('crypto');
const config = require('./config');
const store = require('./store');
const events = require('./events');

const { kipps } = config;
const live = config.mode === 'live';

let jwt = null;
let jwtExpiresAt = 0;

async function authHeader() {
  if (kipps.apiKey) {
    return kipps.authScheme ? `${kipps.authScheme} ${kipps.apiKey}` : kipps.apiKey;
  }
  if (kipps.username && kipps.password) {
    if (!jwt || Date.now() > jwtExpiresAt) {
      const res = await fetch(`${kipps.baseUrl}/api/login/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: kipps.username, password: kipps.password }),
      });
      if (!res.ok) throw new Error(`Kipps login failed (${res.status})`);
      const data = await res.json();
      jwt = data.access;
      jwtExpiresAt = Date.now() + 50 * 60_000;
    }
    return `Bearer ${jwt}`;
  }
  return '';
}

// Never write phone numbers or emails in full to the visible log.
function redact(value) {
  if (value == null) return value;
  return JSON.parse(
    JSON.stringify(value, (key, v) => {
      if (typeof v !== 'string') return v;
      if (/phone|whatsapp/i.test(key)) return v.replace(/\d(?=\d{4})/g, '•');
      if (/email/i.test(key)) return v.replace(/^(.).*(@.*)$/, '$1•••$2');
      if (/token|password|secret/i.test(key)) return '••••';
      return v;
    })
  );
}

function record(entry) {
  const item = { id: store.id('api'), at: Date.now(), ...entry, request: redact(entry.request) };
  store.addApiLog(item);
  events.emit('api', item);
}

async function request(method, path, body, { label, mock, keepResponse } = {}) {
  const started = Date.now();

  if (!live) {
    const response = typeof mock === 'function' ? mock() : mock ?? { ok: true };
    await new Promise((r) => setTimeout(r, 60 + Math.random() * 160));
    record({ method, path, label, mode: 'demo', status: 200, ok: true, ms: Date.now() - started, request: body });
    return response;
  }

  try {
    const res = await fetch(`${kipps.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: await authHeader(),
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text.slice(0, 500) };
    }
    record({
      method, path, label, mode: 'live', status: res.status, ok: res.ok, ms: Date.now() - started, request: body,
      error: res.ok ? undefined : JSON.stringify(data).slice(0, 300),
      response: keepResponse ? redact(data) : undefined,
    });
    if (!res.ok) {
      const err = new Error(`Kipps ${method} ${path} → ${res.status}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  } catch (err) {
    if (!err.status) {
      record({ method, path, label, mode: 'live', status: 0, ok: false, ms: Date.now() - started, request: body, error: err.message });
    }
    throw err;
  }
}

const fakeUuid = () => crypto.randomUUID();

// ── Contacts (Kipps CRM) ────────────────────────────────────────────

function contactPayload(lead) {
  const [first, ...rest] = lead.name.trim().split(/\s+/);
  const payload = {
    first_name: first,
    last_name: rest.join(' ') || null,
    phone: lead.phone,
    phone_number: lead.phone,
    email: lead.email || null,
    source: 'WORKFLOW_WEBHOOK',
    tags: lead.tags,
    custom_fields: {
      course: lead.courseName,
      city: lead.city,
      intake: lead.intake,
      preferred_language: lead.languageLabel,
      stage: lead.stageLabel,
      lead_score: lead.score ?? 0,
      lead_temperature: lead.temperature || 'Unscored',
      counsellor: lead.counsellor?.name || '',
    },
  };
  if (lead.counsellor?.kippsUserId) payload.assignee = lead.counsellor.kippsUserId;
  return payload;
}

async function findContactByPhone(phone) {
  const q = encodeURIComponent(phone);
  const data = await request('GET', `/api/v1/contacts/contacts/?search=${q}&page_size=5`, undefined, {
    label: 'Look up contact by phone',
    mock: { count: 0, results: [] },
  });
  const rows = data?.results || (Array.isArray(data) ? data : []);
  const digits = phone.replace(/\D/g, '').slice(-10);
  return rows.find((c) => String(c.phone_number || '').replace(/\D/g, '').endsWith(digits)) || null;
}

async function upsertContact(lead) {
  const existing = lead.kippsContactId ? { id: lead.kippsContactId } : await findContactByPhone(lead.phone);
  if (existing?.id) {
    await request('PATCH', `/api/v1/contacts/contacts/${existing.id}/`, contactPayload(lead), {
      label: 'Update contact (stage, tags, fields)',
    });
    return existing.id;
  }
  const created = await request('POST', '/api/v1/contacts/contacts/', contactPayload(lead), {
    label: 'Create contact',
    mock: () => ({ id: fakeUuid() }),
  });
  return created?.id || null;
}

async function updateContact(lead, label = 'Update contact (stage, tags, fields)') {
  if (!lead.kippsContactId) return upsertContact(lead);
  await request('PATCH', `/api/v1/contacts/contacts/${lead.kippsContactId}/`, contactPayload(lead), { label });
  return lead.kippsContactId;
}

async function getContactMeta(phone) {
  return request('GET', `/api/v1/contacts/view-details/${encodeURIComponent(phone)}/`, undefined, {
    label: 'Read contact tags & fields',
    mock: { tags: [], custom_fields: {} },
  });
}

async function listAssignees() {
  return request('GET', '/api/v1/contacts/contacts/assignees/', undefined, {
    label: 'List counsellors (assignees)',
    mock: { results: [] },
  });
}

// ── Campaign workflow (WhatsApp agent) ──────────────────────────────

function webhookBody(lead, extra = {}) {
  const [first, ...rest] = lead.name.trim().split(/\s+/);
  return {
    phone: lead.phone,
    phone_number: lead.phone,
    first_name: first,
    last_name: rest.join(' '),
    email: lead.email || '',
    course: lead.courseName,
    city: lead.city,
    intake: lead.intake,
    language: lead.language,
    preferred_language: lead.languageLabel,
    stage: lead.stageLabel,
    lead_score: lead.score ?? 0,
    lead_temperature: lead.temperature || '',
    counsellor: lead.counsellor?.name || '',
    brochure_url: config.brochureUrl,
    apply_url: config.applyUrl,
    ...extra,
  };
}

async function triggerCampaign(lead, { node = '', label, extra, entry = false } = {}) {
  const uuid = kipps.campaignUuid || (live ? '' : 'demo-campaign');
  if (!uuid) {
    record({ method: 'POST', path: '/campaign/webhook/…/inbound/', label: `${label} (skipped: KIPPS_CAMPAIGN_UUID not set)`, mode: 'live', status: 0, ok: false, ms: 0 });
    return null;
  }
  const target = node || (entry ? kipps.triggerNode : '');
  if (live && !target && !entry && kipps.triggerNode) {
    record({ method: 'POST', path: '/campaign/webhook/…/inbound/', label: `${label} (skipped: no Kipps node set for this follow-up)`, mode: 'live', status: 0, ok: false, ms: 0 });
    return null;
  }
  const path = target ? `/campaign/webhook/${uuid}/${target}/inbound/` : `/campaign/webhook/${uuid}/inbound/`;
  return request('POST', path, webhookBody(lead, extra), { label, mock: { status: 'accepted' } });
}

async function triggerVoiceCall(lead, reason = 'no-reply fallback') {
  // The voice agent rings the student's phone from the number linked to it in Kipps.
  if (kipps.voiceAgentId && (kipps.phoneNumber || !live)) {
    const data = await request('POST', '/speech/outbound-sip-call/', {
      voicebot_id: kipps.voiceAgentId,
      did_number: kipps.phoneNumber,
      end_user_number: lead.phone,
      participant_identity: lead.name,
      participant_name: lead.name,
      contact_id: lead.kippsContactId || undefined,
    }, {
      label: `Voice agent calls the student (${reason})`,
      mock: { id: fakeUuid() },
      keepResponse: true,
    });
    if (data?.error) throw new Error(String(data.error));
    return { id: data?.id || data?.call_id || data?.phone_call_id || data?.phone_call?.id || data?.phone_call || null };
  }

  // Either a separate voice campaign, or a second API trigger inside the main campaign.
  const node = kipps.voiceTriggerNode;
  const uuid = kipps.voiceCampaignUuid || (node ? kipps.campaignUuid : '') || (live ? '' : 'demo-voice-campaign');
  if (!uuid) {
    record({ method: 'POST', path: '/campaign/webhook/…/inbound/', label: 'Voice fallback (skipped: KIPPS_VOICE_CAMPAIGN_UUID not set)', mode: 'live', status: 0, ok: false, ms: 0 });
    return null;
  }
  const path = node ? `/campaign/webhook/${uuid}/${node}/inbound/` : `/campaign/webhook/${uuid}/inbound/`;
  return request('POST', path, webhookBody(lead, { reason: 'no_whatsapp_reply' }), {
    label: 'Start voice call (no-reply fallback)',
    mock: { status: 'accepted' },
  });
}

async function getPhoneCall(id) {
  return request('GET', `/speech/phone-call/${id}/`, undefined, { label: 'Read voice call result' });
}

async function getConversation(phone) {
  // Kipps stores WhatsApp numbers as digits only (e.g. 9198xxxxxxxx): a "+" in the
  // search finds nothing. Chats the student starts themselves have no campaign,
  // so we don't filter by campaign either.
  const params = new URLSearchParams({ search: String(phone).replace(/\D/g, ''), page_size: '50' });
  return request('GET', `/integrations/whatsapp-conversation-by-number/?${params}`, undefined, {
    label: 'Fetch WhatsApp conversation',
    mock: { results: [] },
  });
}

// ── One-time workspace setup (custom fields + tags) ─────────────────

const CUSTOM_FIELDS = [
  { name: 'course', type: 'text' },
  { name: 'city', type: 'text' },
  { name: 'intake', type: 'text' },
  { name: 'preferred_language', type: 'single_select', options: ['English', 'Hindi', 'Telugu'] },
  {
    name: 'stage',
    type: 'single_select',
    options: ['New Enquiry', 'WhatsApp Sent', 'Qualifying', 'Counsellor Assigned', 'Nurturing', 'Cold · Re-engage', 'Voice Follow-up', 'Applied', 'Lost'],
  },
  { name: 'lead_score', type: 'number' },
  { name: 'lead_temperature', type: 'single_select', options: ['Hot', 'Warm', 'Cold', 'Unscored'] },
  { name: 'counsellor', type: 'text' },
];
const TAGS = ['admission-enquiry', 'hot', 'warm', 'cold', 'escalated', 'sla-breach', 'voice-fallback', 'applied', 'lost', 'lang-en', 'lang-hi', 'lang-te'];

async function ensureWorkspace() {
  const existingFields = await request('GET', '/api/v1/contacts/custom-fields/', undefined, { label: 'List custom fields', mock: [] });
  const fieldNames = new Set((existingFields?.results || existingFields || []).map((f) => f.name));
  for (const field of CUSTOM_FIELDS) {
    if (!fieldNames.has(field.name)) {
      await request('POST', '/api/v1/contacts/custom-fields/', field, { label: `Create custom field "${field.name}"` });
    }
  }
  const existingTags = await request('GET', '/api/v1/contacts/tags/', undefined, { label: 'List tags', mock: [] });
  const tagNames = new Set((existingTags?.results || existingTags || []).map((t) => t.name));
  for (const name of TAGS) {
    if (!tagNames.has(name)) await request('POST', '/api/v1/contacts/tags/', { name }, { label: `Create tag "${name}"` });
  }
}

module.exports = {
  live,
  upsertContact,
  updateContact,
  getContactMeta,
  listAssignees,
  triggerCampaign,
  triggerVoiceCall,
  getPhoneCall,
  getConversation,
  ensureWorkspace,
  CUSTOM_FIELDS,
  TAGS,
};
