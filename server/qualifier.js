// Lead qualification: turns free-text WhatsApp replies (English / Hindi /
// Telugu, typed or as option numbers) into answers, then into a score.

const NUMBER_WORDS = [
  [1, ['1', '1️⃣', 'one', 'first', 'ek', 'एक', 'pehla', 'पहला', 'okati', 'ఒకటి', 'మొదటి']],
  [2, ['2', '2️⃣', 'two', 'second', 'do', 'दो', 'doosra', 'दूसरा', 'rendu', 'రెండు', 'రెండవ']],
  [3, ['3', '3️⃣', 'three', 'third', 'teen', 'तीन', 'teesra', 'तीसरा', 'moodu', 'మూడు', 'మూడవ']],
];

// Keyword hints per question, so "ready to apply" or "1.5 lakh" also work.
const HINTS = {
  interest: [
    [1, ['very', 'keen', 'sure', 'ready', 'definitely', 'pakka', 'पक्का', 'तैयार', 'zaroor', 'ज़रूर', 'siddham', 'సిద్ధం', 'ఖచ్చితంగా']],
    [2, ['explor', 'option', 'compar', 'maybe', 'shayad', 'शायद', 'विकल्प', 'ఆప్షన్', 'చూస్తున్నా']],
    [3, ['just', 'info', 'browsing', 'checking', 'jaankari', 'जानकारी', 'సమాచారం']],
  ],
  budget: [
    [1, ['above 2', 'more than 2', '>2', '3 lakh', '2.5', '3l', 'ज़्यादा', 'పైగా']],
    [2, ['1-2', '1 - 2', '1 to 2', '1.5', '150000', 'between']],
    [3, ['below', 'less', 'under', '<1', '50k', '80k', 'कम', 'తక్కువ']],
  ],
  timeline: [
    [1, ['this', 'now', 'immediately', 'asap', 'july', 'isi', 'इसी', 'abhi', 'अभी से', 'ఈ ', 'ఇప్పుడే']],
    [2, ['next', 'later', 'january', 'agle', 'अगले', 'తదుపరి', 'తర్వాత']],
    [3, ['not decided', 'unsure', "don't know", 'dont know', 'pata nahi', 'तय नहीं', 'నిర్ణయించలేదు', 'తెలియదు']],
  ],
};

const QUESTIONS = ['interest', 'budget', 'timeline'];

const normalise = (text) => String(text || '').toLowerCase().trim();

function parseChoice(text, question) {
  const t = normalise(text);
  if (!t) return null;
  for (const [value, words] of NUMBER_WORDS) {
    if (words.some((w) => t === w || t.startsWith(w + ' ') || t.startsWith(w + '.') || t.startsWith(w + ')'))) return value;
  }
  for (const [value, words] of HINTS[question] || []) {
    if (words.some((w) => t.includes(w))) return value;
  }
  const digit = t.match(/\b([123])\b/);
  return digit ? Number(digit[1]) : null;
}

const INTENTS = {
  stop: ['stop', 'unsubscribe', 'not interested', "don't message", 'nahi chahiye', 'नहीं चाहिए', 'मत भेजो', 'వద్దు', 'ఆసక్తి లేదు'],
  human: ['human', 'counsellor', 'counselor', 'call me', 'talk to', 'speak to', 'real person', 'baat karni', 'बात करनी', 'काउंसलर', 'कॉल करो', 'కాల్ చేయండి', 'మాట్లాడాలి', 'కౌన్సిలర్'],
  apply: ['apply', 'आवेदन', 'దరఖాస్తు', 'reserve', 'book my seat', 'admission lena'],
  yes: ['yes', 'yeah', 'yep', 'sure', 'ok', 'haan', 'हाँ', 'हां', 'ji', 'avunu', 'అవును', 'సరే'],
};

function detectIntent(text) {
  const t = normalise(text);
  for (const intent of ['stop', 'human', 'apply']) {
    if (INTENTS[intent].some((w) => t.includes(w))) return intent;
  }
  if (INTENTS.yes.some((w) => t === w || t.startsWith(w + ' ') || t.startsWith(w + '!') || t.startsWith(w + ','))) return 'yes';
  return null;
}

const WEIGHTS = {
  interest: { 1: 40, 2: 22, 3: 8 },
  budget: { 1: 30, 2: 22, 3: 10 },
  timeline: { 1: 30, 2: 15, 3: 5 },
};

const LABELS = {
  interest: { 1: 'Ready to apply', 2: 'Exploring options', 3: 'Just browsing' },
  budget: { 1: 'Above ₹2L', 2: '₹1–2L', 3: 'Below ₹1L' },
  timeline: { 1: 'This intake', 2: 'Next intake', 3: 'Undecided' },
};

function score(answers) {
  let total = 0;
  for (const q of QUESTIONS) total += WEIGHTS[q][answers[q]] || 0;
  const temperature = total >= 70 ? 'Hot' : total >= 40 ? 'Warm' : 'Cold';
  return { score: total, temperature };
}

module.exports = { QUESTIONS, LABELS, parseChoice, detectIntent, score };
