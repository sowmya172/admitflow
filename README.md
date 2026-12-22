# AdmitFlow — Admission Lead Nurturer on WhatsApp

> Every college enquiry gets a WhatsApp reply in seconds, in the student's own language, is scored by AI,
> nurtured automatically, and handed to a counsellor at exactly the right moment.

**Track:** Sales / Marketing · **Built with:** Kipps.AI Contacts + WhatsApp Agent + Voice, Node.js

<a href="https://youtu.be/p3huVBZ5b5s"><img src="docs/screens/video-thumbnail.jpg" alt="Watch the AdmitFlow demo video" width="100%"></a>

<p align="center"><b>▶ Click the picture to watch the 5-minute demo</b></p>

### In 30 seconds

1. A student fills our enquiry form (English / हिंदी / తెలుగు). Our server saves them as a **Kipps contact** with custom fields and tags, and starts the **Kipps campaign** through its API trigger.
2. **Aria, the Kipps voice agent,** calls the student seconds later to say thank you and offer the brochure.
3. **Aria, the Kipps WhatsApp agent,** asks 3 questions (intent, budget, timeline) and the lead is scored **Hot / Warm / Cold**.
4. Warm leads get the brochure and a scholarship check automatically, silent leads get reminders and a voice call, and Hot leads go to a counsellor who takes over the same chat in the **Kipps Inbox** (with an SLA escalation to the head counsellor).

### UI and backend at a glance

| | Part | What it does |
|---|---|---|
| **UI** | Enquiry page (`/`) | 3-step form in 3 languages; one tap to continue on WhatsApp |
| **UI** | WhatsApp chat + phone call | Where the student talks to Aria (Kipps agents) |
| **UI** | Counsellor console (`/console`) | Live funnel, AI lead scoring, activity feed, pipeline, follow-ups, Kipps API log |
| **Backend** | Node.js + Express server | REST API, validation, workflow engine (save → AI action → decide → follow up → escalate), scheduler, live updates (SSE) |
| **Backend** | Kipps.AI | Contacts (CRM), campaign workflow, WhatsApp AI agent (GPT-4.1), voice agent, Inbox handoff |

![Architecture](docs/architecture.svg)

### Contents

- [See it working](#see-it-working) · [Screenshots](#screenshots)
- [1. The problem](#1-the-problem) · [2. The solution](#2-the-solution) · [Hackathon checklist](#hackathon-checklist)
- [3. Workflow and decision logic](#3-workflow-and-decision-logic)
- [4. How we used Kipps.AI](#4-how-we-used-kippsai) · [Setting up the Kipps side](#setting-up-the-kipps-side)
- [5. Escalation and handoff design](#5-escalation-and-handoff-design)
- [6. Running it](#6-running-it) · [Try it in 2 minutes](#try-it-in-2-minutes) · [Environment variables](#environment-variables)
- [7. Security](#7-security) · [8. Project structure](#8-project-structure) · [9. Known limits](#9-known-limits) · [10. Kipps bug reports](#10-kipps-bug-reports)

**Tech stack:** Node.js 18+, Express, vanilla HTML/CSS/JS, Server-Sent Events, JSON file store · **Kipps.AI:** Contacts API, campaign workflow (API trigger + WhatsApp template node), WhatsApp AI agent, voice agent, Inbox

## See it working

<img src="docs/screens/console-live.gif" alt="Counsellor console, live" width="100%">

## Screenshots

### UI: what the student sees

<table>
<tr><td width="50%" valign="top"><b>Enquiry page (3 steps, English / हिंदी / తెలుగు)</b><br><img src="docs/screens/1-enquiry-form.jpg" alt="Enquiry page (3 steps, English / हिंदी / తెలుగు)" width="100%"></td><td width="50%" valign="top"><b>Thank-you call from Aria (Kipps voice agent)</b><br><img src="docs/screens/2-voice-call.jpg" alt="Thank-you call from Aria (Kipps voice agent)" width="100%"></td></tr>
<tr><td width="50%" valign="top"><b>WhatsApp chat with Aria (Kipps WhatsApp agent)</b><br><img src="docs/screens/3-whatsapp-chat.jpg" alt="WhatsApp chat with Aria (Kipps WhatsApp agent)" width="100%"></td><td width="50%" valign="top"><b>Brochure PDF sent on WhatsApp</b><br><img src="docs/screens/4-brochure.jpg" alt="Brochure PDF sent on WhatsApp" width="100%"></td></tr>
</table>

### Backend: our Node.js server and the counsellor console

<table>
<tr><td width="50%" valign="top"><b>Overview: funnel, AI lead scoring, live activity</b><br><img src="docs/screens/5-counsellor-console.jpg" alt="Overview: funnel, AI lead scoring, live activity" width="100%"></td><td width="50%" valign="top"><b>Pipeline by stage</b><br><img src="docs/screens/6-pipeline.jpg" alt="Pipeline by stage" width="100%"></td></tr>
</table>

### Backend: inside Kipps.AI

<table>
<tr><td width="50%" valign="top"><b>WhatsApp agent "Aria – Admissions" (GPT-4.1)</b><br><img src="docs/screens/7-kipps-whatsapp-agent.jpg" alt="WhatsApp agent Aria – Admissions (GPT-4.1)" width="100%"></td><td width="50%" valign="top"><b>Voice agent "Aria – Voice"</b><br><img src="docs/screens/8-kipps-voice-agent.jpg" alt="Voice agent Aria – Voice" width="100%"></td></tr>
<tr><td width="50%" valign="top"><b>Campaign "Admission-Lead-Nurturer" (API trigger)</b><br><img src="docs/screens/9-kipps-campaign.jpg" alt="Campaign Admission-Lead-Nurturer (API trigger)" width="100%"></td><td></td></tr>
</table>

---

## 1. The problem

Indian colleges and coaching institutes spend lakhs on ads and education fairs, then lose most of the leads they paid for:

- **Slow first response.** Enquiries sit in a spreadsheet for hours or days. By then the student has spoken to three other colleges.
- **No follow-up discipline.** Counsellors call the first 20 leads and forget the rest. Brochures, fee details and deadlines are sent inconsistently.
- **Language gap.** Many students and parents are more comfortable in Hindi or Telugu than English, but most bots only speak English.
- **Hot leads wait in the same queue as cold ones.** Counsellors have no idea who is ready to apply today.

## 2. The solution

AdmitFlow is a fully automated admission desk that runs on **Kipps Contacts as the CRM** and the **Kipps WhatsApp Agent** as the conversation layer.

| Step | What happens | Kipps feature used |
|---|---|---|
| **SAVE** | Enquiry from website / ads is saved as a Kipps contact with course, city, intake, language, stage, score, counsellor as custom fields, plus tags | Contacts API, custom fields, tags |
| **START CHAT** | Right after the form, the student gets a one-tap **Continue on WhatsApp** button with a pre-filled message in their language. Because the student opens the chat, the agent can reply immediately, even before a business-initiated template is approved by Meta | WhatsApp agent number (`WHATSAPP_NUMBER`) |
| **AI ACTION** | WhatsApp AI agent greets the student in English / हिंदी / తెలుగు and asks 3 qualifying questions (intent, fee budget, joining timeline). The answers become a 0–100 score → **Hot / Warm / Cold** | Campaign workflow (webhook trigger) + WhatsApp agent |
| **DECIDE** | Hot → counsellor. Warm → nurture. Cold → soft close + re-engage. Silent → voice call. "Talk to a human" → instant handoff | Contact stage + assignee updates |
| **FOLLOW-UP** | **Event-based:** right after every result (Hot, Warm or Cold) Aria sends the brochure, then the scholarship check (asks the 12th-grade %, replies with the scholarship tier). **Time-based:** if the student goes quiet halfway through the questions, AdmitFlow triggers the approved `admission_welcome` template after `QUALIFY_NUDGE_DELAY` so they can pick up again (Meta delivers templates once the WhatsApp Business account has a payment method); then fee & scholarship reminder → deadline nudge → re-engagement for cold leads, scheduled by AdmitFlow and sent through a Kipps template node (delivered inside the 24-hour window that opens when the student messages) | WhatsApp agent + campaign node webhooks |
| **ESCALATE** | The assigned counsellor takes over the same WhatsApp chat from the Kipps **Inbox**. If they don't reach the student inside the SLA, the lead is re-assigned to the head counsellor automatically (tag `sla-breach`) | Contact assignee, tags, Kipps Inbox |
| **THANK-YOU CALL** | A few seconds after the form, the page rings: "Aria is calling…". The student accepts and talks to the Kipps voice agent in the browser, no phone number needed. With `VOICE_CALLS=phone` and a number linked in Kipps, Aria rings their phone instead | Voice agent (web call / phone call API) |
| **AFTER THE CALL** | One tap on **Get the brochure on WhatsApp** sends a ready message. Because the student writes first, Aria can answer at once with the brochure, the fee of their course and scholarships, no template needed | WhatsApp agent |
| **VOICE FALLBACK** | No WhatsApp reply in the window → Aria calls the student. In the browser, a conversation of 20 seconds or more moves the lead to Warm nurture; no answer → final timeout. In phone mode a student who already got the thank-you call is not called twice (`WELCOME_CALL=off` keeps the call for silent students only) | Voice agent |

### Hackathon checklist

| Requirement | Where it is |
|---|---|
| Contact created/updated in Kipps with tags or custom fields | `server/kipps.js → upsertContact / updateContact` (8 custom fields + 12 tags) |
| At least 1 AI action (qualify / book / quote / collect) | WhatsApp agent **qualifies** and **collects** intent, budget, timeline |
| At least 2 automated follow-ups (time- or event-based) | Brochure + scholarship check (event, sent by Aria), nudge when the student goes quiet mid-questions (time, Kipps template), fee reminder, deadline nudge, re-engagement (time, AdmitFlow jobs) |
| Stage change on the contact | `New Enquiry → WhatsApp Sent → Qualifying → Counsellor Assigned / Nurturing / Cold → Applied / Lost` |
| Bonus: voice fallback when no WhatsApp reply | `NO_REPLY_CHECK` job → `voiceFallback` → Kipps voice agent rings on the enquiry page (or the phone, with a linked number) |
| Bonus: Indian languages | Full flow in English, Hindi and Telugu, including free-text answers ("पक्का", "ఈ ఇన్‌టేక్‌లోనే") |

---

## 3. Workflow and decision logic

```mermaid
flowchart LR
  A[Enquiry form / ad] -->|POST /api/enquiries| B[(Kipps contact<br/>stage: New Enquiry)]
  B --> C[WhatsApp agent starts<br/>stage: WhatsApp Sent]
  B --> T[Aria voice agent calls<br/>to say thank you]
  T -->|student taps Get the brochure| C
  C -->|no reply in window| V[Voice agent call<br/>stage: Voice Follow-up]
  C -->|replies| Q[3 qualifying questions<br/>stage: Qualifying]
  Q --> S{AI score}
  S -->|≥ 70 Hot| H[Assign counsellor<br/>takes over chat in Kipps Inbox<br/>stage: Counsellor Assigned]
  S -->|40–69 Warm| W[Nurture<br/>stage: Nurturing]
  S -->|< 40 Cold| K[Soft close<br/>stage: Cold · Re-engage]
  H -->|not contacted within SLA| E[Escalate to head counsellor<br/>tag: sla-breach]
  W --> W1[Brochure] --> W2[Fee & scholarship reminder] --> W3[Deadline nudge]
  W2 -->|student says YES| H
  W3 -->|student says APPLY| AP[Applied 🎉]
  K -->|re-engagement, replies| W
  K -->|silent| L[Lost]
  V -->|answered, interested| W
  V -->|no answer + timeout| L
  Q -->|"talk to counsellor"| H
  Q -->|STOP| L
```

**Scoring** (`server/qualifier.js`)

| Question | Option 1 | Option 2 | Option 3 |
|---|---|---|---|
| How sure are you about joining? | 40 | 22 | 8 |
| Annual fee budget | 30 | 22 | 10 |
| When do you want to join? | 30 | 15 | 5 |

`≥ 70 → Hot`, `40–69 → Warm`, `< 40 → Cold`. Students can answer with `1/2/3`, emoji numbers, or free text in any of the three languages.

**Intent detection at any point in the conversation**

| Student says | Result |
|---|---|
| `STOP`, "not interested", "नहीं चाहिए", "వద్దు" | Opt-out, stage → Lost, all jobs cancelled |
| "talk to counsellor", "call me", "काउंसलर", "కాల్ చేయండి" | Immediate human handoff + counsellor alert + SLA timer |
| `APPLY`, "आवेदन", "దరఖాస్తు" (after qualification) | Stage → Applied |
| `YES` to the scholarship reminder | Treated as buying intent → escalated to counsellor |

---

## 4. How we used Kipps.AI

All calls go through `server/kipps.js`. Every request is also written to a masked log that is visible live in the console (**Kipps API** tab), so judges can see exactly what hits Kipps.

**Kipps workflow export:** [`kipps/campaign-workflow.json`](kipps/campaign-workflow.json) is the campaign as built in the Kipps workflow builder (`Admission-Lead-Nurturer`): an **API trigger** node (`website_form`, maps the form payload to contact fields) connected to a **WhatsApp** node (`welcome_message`, the `admission_welcome` template with Aria as the agent). Exported from `GET /campaign/campaigns/{uuid}/`; the webhook secret is redacted.

| Endpoint | Used for |
|---|---|
| `GET /api/v1/contacts/contacts/?search=` | De-duplicate by phone before creating |
| `POST /api/v1/contacts/contacts/` | Create the contact with `custom_fields`, `tags`, `source: WORKFLOW_WEBHOOK` |
| `PATCH /api/v1/contacts/contacts/{id}/` | Every stage change, score, temperature tag, counsellor (`assignee`) |
| `POST /api/v1/contacts/custom-fields/` | One-time setup: course, city, intake, preferred_language, stage, lead_score, lead_temperature, counsellor |
| `POST /api/v1/contacts/tags/` | One-time setup: hot, warm, cold, escalated, sla-breach, voice-fallback, applied, lost, lang-* |
| `POST /campaign/webhook/{campaign_uuid}/inbound/` | Start the WhatsApp AI agent workflow for a new lead |
| `POST /campaign/webhook/{campaign_uuid}/{node_id}/inbound/` | Enter the workflow directly at a follow-up node (brochure, fee reminder, deadline, re-engage, counsellor alert) |
| `POST /speech/outbound-sip-call/` | Thank-you call and voice fallback: the voice agent rings the student's phone |
| `GET /speech/phone-call/{id}/` | Read how the call ended, when Kipps returns a call id |
| `POST /campaign/webhook/{voice_campaign_uuid}/inbound/` | Voice fallback through a workflow instead (optional) |
| `GET /integrations/whatsapp-conversation-by-number/` | Pick up student replies (live mode poller) |
| `GET /api/v1/contacts/view-details/{phone}/` | Read the qualification tags the Kipps agent sets |
| `POST /api/login/` | Optional JWT auth if you use account credentials instead of an API key |

Kipps can also push events to us at `POST /api/webhooks/kipps` (protected with `x-webhook-secret`):

```json
{ "event": "qualified", "phone_number": "+919876543210", "lead_temperature": "Hot", "score": 82,
  "answers": { "interest": 1, "budget": 1, "timeline": 1 } }
{ "event": "message",   "phone_number": "+919876543210", "text": "APPLY" }
{ "event": "call_completed", "phone_number": "+919876543210", "answered": true, "interested": true }
{ "event": "handoff",   "phone_number": "+919876543210", "reason": "Asked for fee waiver" }
```

### Setting up the Kipps side

This is the exact setup used for the demo.

**1. Contacts: custom fields and tags**
Fill `.env` and run `npm run setup:kipps`. It creates 8 custom fields (`course`, `city`, `intake`, `preferred_language`, `stage`, `lead_score`, `lead_temperature`, `counsellor`) and the tags (`admission-enquiry`, `hot` / `warm` / `cold`, `escalated`, `sla-breach`, `voice-fallback`, `applied`, `lost`, `lang-en` / `lang-hi` / `lang-te`).

**2. WhatsApp AI agent ("Aria – Admissions")**
Create a WhatsApp agent on the institute number and paste [docs/aria-agent-instructions.md](docs/aria-agent-instructions.md) into **Default Instructions**. Aria greets the student, asks the three qualifying questions in their language, classifies Hot / Warm / Cold, sends the brochure and matching scholarship tier, and hands off to a counsellor. Turn on **AI Follow-up When Customer Goes Quiet** so Kipps nudges students who stop mid-chat. We run it on OpenAI GPT-4.1 (selected in the agent's Model settings) with temperature 0.3.

**3. Workflow campaign**

```
website_form (API / Webhook trigger) ──Received──► welcome_message (WhatsApp Template: admission_welcome)
no_reply_voice (API / Webhook trigger) ──Received──► voice_call (Phone Call, voice agent)      [optional]
```

- On **website_form**, add Parameter Mapping `course → course`, `city → city`, `intake → intake` so later steps can use them.
- On **welcome_message**, choose the WhatsApp number and the `admission_welcome` template, with body parameters `1 = {{first_name}}` and `2 = {{course}}`.
- Copy the campaign id into `KIPPS_CAMPAIGN_UUID` and the website_form node id (the part before `/inbound/` in its webhook URL, e.g. `dndnode_1`) into `KIPPS_TRIGGER_NODE`.
- For the voice fallback, put the second trigger's node id in `KIPPS_VOICE_TRIGGER_NODE`. AdmitFlow calls it when a student hasn't replied within `NO_REPLY_WAIT`.
- Start the campaign. Kipps sends campaign messages and calls between 9 AM and 8 PM in the campaign timezone.

**4. Who starts the chat**
WhatsApp only lets a business start a conversation with an approved template, and Meta delivers those only when the business account has a payment method. So the success page also shows **Continue on WhatsApp**: a `wa.me` link with the student's name and course pre-filled. The student taps Send, the chat is student-initiated (free, any time of day), and Aria replies straight away. Set `WHATSAPP_NUMBER` to show the button. Both paths end in the same Aria conversation, so nothing else changes.

**5. Voice agent ("Aria – Voice")**
Create a voice agent in Kipps and paste the voice part of [docs/aria-agent-instructions.md](docs/aria-agent-instructions.md) into its **Welcome Message** and **Agent Instructions**. Copy its id into `KIPPS_VOICE_AGENT_ID`.
- **Browser calls (free):** keep `VOICE_CALLS=browser`. Aria rings on the enquiry page and the student talks to her from the browser.
- **Phone calls:** buy a number under the agent's **Phone Numbers** tab (it can be paid with credits), link it to the agent for outbound calls, then set `VOICE_CALLS=phone` and `KIPPS_PHONE_NUMBER=+91…`. Aria rings the student's phone a few seconds after the form, between `VOICE_CALL_HOURS`.

During the call Aria answers questions and asks the same three questions. When the student wants details in writing, she asks them to tap **Get the brochure on WhatsApp**, and the WhatsApp agent replies with the brochure, fee and scholarships.

**6. Optional follow-up nodes**
To have Kipps send AdmitFlow's own follow-ups (brochure, fee reminder, deadline nudge, counsellor alert) on WhatsApp, add a template node per follow-up and put its node id in `KIPPS_NODE_BROCHURE`, `KIPPS_NODE_FEE_REMINDER`, `KIPPS_NODE_DEADLINE`, `KIPPS_NODE_REENGAGE`, `KIPPS_NODE_COUNSELLOR_ALERT` (or one generic `KIPPS_NODE_MESSAGE` node that sends `{{message}}`). Without them, Aria covers the brochure and scholarship follow-ups inside the chat and AdmitFlow still tracks every stage on the contact.

Restart after editing `.env`. The console sidebar shows **Live · Kipps connected**.

Every variable in the webhook body (`first_name`, `course`, `city`, `intake`, `preferred_language`, `stage`, `lead_score`, `counsellor`, `brochure_url`, `apply_url`, `message`, `followup`) can be used inside Kipps templates.

---

## 5. Escalation and handoff design

- **Hot lead:** the least-loaded counsellor is assigned (`counsellor` field and `assignee` on the Kipps contact) and the student is told a counsellor will reply on WhatsApp. The counsellor opens the same chat in the Kipps **Inbox**, switches on manual reply and takes over from Aria, so the student never has to repeat themselves. With `KIPPS_NODE_COUNSELLOR_ALERT` set, the counsellor also gets a WhatsApp alert.
- **SLA watchdog:** if the counsellor hasn't marked the student as contacted within `COUNSELLOR_SLA`, the lead is re-assigned to the head counsellor and tagged `sla-breach`.
- **Student asks for a human** at any point: instant handoff, no matter where the bot was in the flow.
- **Buying signals during nurture** ("YES" to scholarships) are escalated, so warm leads that heat up don't wait for the deadline nudge.
- **Silence:** the voice agent calls. If nobody answers or the call can't be placed, a final timeout closes the lead as Lost so the pipeline stays clean.

---

## 6. Running it

Requirements: **Node.js 18+**

```bash
git clone https://github.com/sowmya172/admitflow.git
cd admitflow
npm install
cp .env.example .env      # optional (Windows: copy .env.example .env); works without it in demo mode
npm start
```

| URL | What |
|---|---|
| `http://localhost:4000/` | Student enquiry page |
| `http://localhost:4000/console` | Counsellor console |

### Try it in 2 minutes

**Demo mode (no Kipps account needed)**
1. `npm install` then `npm start`.
2. Open `http://localhost:4000/console` in one tab and `http://localhost:4000/` in another.
3. On the enquiry page, fill the 3 steps (pick हिंदी or తెలుగు to see the other languages) and submit.
4. In the console, the new lead appears in **Live activity** and the **Pipeline**. Open it and reply as the student in the WhatsApp preview: answer `1`, `1`, `1` for a Hot lead, or `3`, `3`, `3` for a Cold one.
5. Watch the score, stage, follow-ups and counsellor assignment update, and open the **Kipps API** tab to see every request that would go to Kipps.
6. Or click **Simulate enquiries** to create hot / warm / cold / silent students in all three languages at once.

**Live mode (with Kipps)**
1. `copy .env.example .env` (Windows) or `cp .env.example .env`, then fill `KIPPS_API_KEY`, `KIPPS_CAMPAIGN_UUID`, `KIPPS_TRIGGER_NODE`, `KIPPS_VOICE_AGENT_ID` and `WHATSAPP_NUMBER`.
2. `npm run setup:kipps` once, to create the custom fields and tags.
3. Set up the two agents and the campaign as in [Setting up the Kipps side](#setting-up-the-kipps-side).
4. `npm start`. The console shows **Live · Kipps connected**. Submit the form with your own WhatsApp number: the contact appears in Kipps Contacts, Aria calls you, and the WhatsApp chat starts.

### Checking that everything works

```bash
npm run check
```

Runs every path (hot, warm, cold, silent, human handoff, STOP, Hindi answers, follow-ups, voice fallback, SLA escalation) against a temporary server with short timers, then confirms the Kipps API key in `.env` is accepted. Your own data is not touched.

### Demo mode vs live mode

- **Demo mode** (no `KIPPS_API_KEY`): every Kipps request is still built exactly as in production and shown in the Kipps API log, but answered locally. Click **Simulate enquiries** to create students with hot / warm / cold / silent personas in all three languages, or open any lead and reply as the student from the WhatsApp preview.
- **Live mode** (`KIPPS_API_KEY` or `KIPPS_USERNAME`/`KIPPS_PASSWORD` set): contacts, WhatsApp messages and voice calls go through your Kipps workspace. Replies come from real WhatsApp.

Delays are configurable. Use `TIME_UNIT=seconds` for a live demo and `TIME_UNIT=hours` in production.

### Environment variables

| Variable | Purpose |
|---|---|
| `PORT` | Port to run on (default `4000`) |
| `KIPPS_MODE` | `auto` (live when a key is set), `demo` or `live` |
| `KIPPS_APP_URL` | Kipps web app address used for browser calls (default `https://app.kipps.ai`) |
| `KIPPS_BASE_URL` | Kipps API address (default `https://backend.kipps.ai`) |
| `POLL_SECONDS` | How often to read new WhatsApp replies from Kipps in live mode (default `5`) |
| `KIPPS_API_KEY`, `KIPPS_AUTH_SCHEME` | Developer API key, sent as `Authorization: Api-Key <key>` |
| `KIPPS_USERNAME`, `KIPPS_PASSWORD` | Alternative JWT login |
| `KIPPS_CAMPAIGN_UUID` | WhatsApp campaign with a webhook trigger |
| `KIPPS_TRIGGER_NODE` | Node id of that trigger (from its webhook URL, e.g. `dndnode_1`) |
| `KIPPS_NODE_MESSAGE`, `KIPPS_NODE_*` | Node ids for follow-ups |
| `KIPPS_VOICE_AGENT_ID` | Voice agent that calls silent students and takes browser calls after the form. The browser call needs `https` or `localhost` |
| `WELCOME_CALL` | Thank-you call right after the form, `on` or `off` (default `on`) |
| `VOICE_CALLS` | `browser` (default, free) or `phone` (needs a phone number linked to the agent in Kipps) |
| `KIPPS_PHONE_NUMBER` | Number linked to the voice agent in Kipps, with +91 (phone mode only) |
| `VOICE_CALL_HOURS` | Hours when phones may be called, IST (default `9-21`) |
| `KIPPS_VOICE_TRIGGER_NODE` | Alternative: node id of a second API trigger (connected to a Phone Call node) used for the voice fallback |
| `KIPPS_VOICE_CAMPAIGN_UUID` | Or: a separate voice campaign for the fallback |
| `WHATSAPP_NUMBER` | Agent's WhatsApp number with country code, for the "Continue on WhatsApp" button |
| `INSTITUTE_NAME`, `BROCHURE_URL`, `APPLY_URL` | Institute name and the links sent in follow-ups (a sample brochure is in `public/brochure.pdf`) |
| `WEBHOOK_SECRET` | Shared secret for `/api/webhooks/kipps` |
| `COUNSELLORS`, `HEAD_COUNSELLOR` | `name:whatsapp:kipps_user_uuid` list |
| `TIME_UNIT`, `NO_REPLY_WAIT`, `QUALIFY_NUDGE_DELAY`, `BROCHURE_DELAY`, `FEE_REMINDER_DELAY`, `DEADLINE_NUDGE_DELAY`, `COUNSELLOR_SLA`, `COLD_REENGAGE_DELAY`, `FINAL_TIMEOUT` | Follow-up timing |
| `ADMIN_TOKEN` | Locks the console and admin APIs |

---

## 7. Security

- Input validation on every field (Indian mobile format, name, email, whitelisted course / intake / language) and explicit WhatsApp **consent** before any message is sent.
- Per-IP rate limits on the enquiry form and webhook.
- Webhook protected by a shared secret compared in constant time.
- Optional `ADMIN_TOKEN` for the console and all admin endpoints.
- Strict Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`; all user text is HTML-escaped before rendering.
- Phone numbers, emails and tokens are masked in the Kipps API log.
- `STOP` is honoured instantly and cancels every scheduled message.

---

## 8. Project structure

```
admitflow/
├── server/
│   ├── index.js        Express app, REST API, security headers, rate limits
│   ├── engine.js       Workflow engine: stages, decisions, scheduler, escalation, voice fallback
│   ├── kipps.js        Kipps API client (contacts, campaigns, conversations, voice calls) + masked request log
│   ├── qualifier.js    Multilingual answer parsing, intent detection, lead scoring
│   ├── messages.js     WhatsApp copy in English, Hindi, Telugu
│   ├── simulator.js    Demo-mode student personas
│   ├── store.js        JSON persistence
│   ├── events.js       Server-sent events
│   └── config.js       Environment config
├── public/
│   ├── index.html      Student enquiry page (form, call screen, WhatsApp buttons)
│   ├── console.html    Counsellor console
│   ├── brochure.pdf    Sample course brochure
│   └── css/, js/, img/
├── scripts/
│   ├── setup-kipps.js  Creates custom fields + tags in Kipps
│   └── selftest.js     End-to-end check (npm run check)
├── kipps/campaign-workflow.json   Kipps campaign workflow export (secret redacted)
└── docs/
    ├── architecture.svg           Architecture diagram
    ├── screens/                   Screenshots, console GIF and video thumbnail used in this README
    ├── aria-agent-instructions.md WhatsApp and voice agent instructions used in Kipps
    └── kipps-bug-reports.md       Kipps issues we found
```

### API

| Method | Path | |
|---|---|---|
| `POST` | `/api/enquiries` | New enquiry (public, rate limited) |
| `POST` | `/api/webhooks/kipps` | Events from Kipps (secret) |
| `GET` | `/api/leads`, `/api/leads/:id`, `/api/stats`, `/api/jobs`, `/api/activity`, `/api/kipps-log` | Console data |
| `GET` | `/api/stream` | Live updates (SSE) |
| `GET` | `/api/config` | Public page settings (institute, courses, WhatsApp number, voice mode) |
| `GET`, `POST` | `/api/calls/:ref` | Browser call status and call events from the enquiry page (rate limited) |
| `POST` | `/api/leads/:id/actions` | `called`, `applied`, `lost`, `escalate`, `voice` |
| `POST` | `/api/leads/:id/reply` | Demo only: reply as the student |
| `POST` | `/api/demo/simulate`, `/api/demo/reset` | Demo only |

---

## 9. Known limits

- **Templates need Meta billing.** Without a payment method on the WhatsApp Business account, Meta refuses business-initiated templates (error 131042). The console shows "WhatsApp template not delivered", and the student starts the chat with one tap instead.
- **Phone call results stay in Kipps.** The outbound call API returns no call id, so in phone mode the conversation is read in Kipps **Call Logs**. The Hot / Warm / Cold score comes from the WhatsApp answers.
- **One call per enquiry in phone mode.** If the thank-you call was already placed, a silent student isn't called a second time. Set `WELCOME_CALL=off` to use the call purely as the no-reply fallback.

## 10. Kipps bug reports

We found and documented 8 reproducible Kipps API and platform issues while building this, with steps to reproduce: see [docs/kipps-bug-reports.md](docs/kipps-bug-reports.md).

## 11. What's next

- Read counsellor availability from calendars and book the call slot directly in WhatsApp.
- Fee payment link + EMI options for hot leads.
- More languages (Tamil, Kannada, Marathi) by adding a block to `messages.js`.
- Postgres + a job queue for multi-instance deployments.

## License

MIT
