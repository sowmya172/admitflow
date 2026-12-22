# Kipps.AI bug reports

Issues found while building AdmitFlow, written up with steps to reproduce so the Kipps team can check them. `XXXXXXXXXX` stands for any test number; no credentials or personal data are included.

## 1. Conversation search doesn't find numbers in the format the Contacts API stores
- **Steps:** create a contact through POST /api/v1/contacts/contacts/ (phone_number is stored as +91XXXXXXXXXX), chat with the WhatsApp agent from that number, then call
  `GET /integrations/whatsapp-conversation-by-number/?search=%2B91XXXXXXXXXX`
- **Actual:** count 0. The same number as digits only (?search=91XXXXXXXXXX) returns the conversation.
- **Expected:** both formats find it. Integrations that pass the contact's own phone value silently get no messages.

## 2. The campaign filter is ignored when search is used
- **Steps:** GET /integrations/whatsapp-conversation-by-number/?search=91XXXXXXXXXX&campaign=00000000-0000-4000-8000-000000000000 (a campaign that does not exist)
- **Actual:** the conversation is still returned. Without search, the same campaign returns 0.
- **Expected:** results are filtered by campaign in both cases.

## 3. No fallback when the LLM quota runs out
- **Steps:** let the agent's LLM provider key reach its quota, then message the WhatsApp agent.
- **Actual:** the student receives "Oops! Something went wrong…", and the agent log shows "LLM API key error or quota exceeded". No fallback reply and no handoff to the Inbox.
- **Expected:** a friendly fallback message and/or an automatic handoff, so the lead isn't lost.

## 4. Leads CSV export mixes messages of leads that share a phone number
- **Steps:** create two enquiries (leads) from the same phone number in a campaign, chat on both, then export the leads CSV.
- **Actual:** each row's conversation contains messages from both leads.
- **Expected:** each row only contains messages belonging to that lead, or one row per number.

## 5. Message status "replied" without Sent / Delivered / Seen times
- **Steps:** send a template from a campaign; the student replies.
- **Actual:** the status shows "replied" while sent_at, delivered_at and seen_at are empty.
- **Expected:** the earlier delivery times are kept when the status moves to replied.

## 6. Phone number purchase shows failed, then "Request already processed"
- **Steps:** Voice Agent → Phone Numbers → Buy Phone Number → India → select a number → Buy.
- **Actual:** a "failed" message appears. Clicking Buy again says "Request already processed". The number disappears from search and isn't shown in the account; it appeared only later, with the credits deducted.
- **Expected:** one clear result. Either success with the number shown, or a failure that keeps the number available, so users don't click again and risk being charged twice.

## 7. Outbound call API returns no call id, and calls can't be read with an API key
- **Steps:** POST /speech/outbound-sip-call/ with voicebot_id, did_number, end_user_number. The call rings and completes.
- **Actual:** the response is only {"message":"Outbound SIP call initiated!","room_name":"..."} with no call id. GET /speech/phone-call/ returns an empty list after the call, and /speech/all-calls/ returns 401 with an API key (dashboard login only).
- **Expected:** a call id in the response, and an API-key endpoint to read the call's status and transcript, so integrations can act on the call result.

## 8. POST /speech/phone-call/ (used by the n8n integration) always fails
- **Steps:** POST /speech/phone-call/ with a valid voice agent and number.
- **Actual:** 400 "Error creating phone call", every time.
- **Expected:** the call starts, as with /speech/outbound-sip-call/.

