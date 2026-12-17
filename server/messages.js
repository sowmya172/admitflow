// WhatsApp copy in the three languages we support.
// The same keys are mirrored as templates inside the Kipps campaign workflow.
const T = {
  en: {
    greet: 'Hi {name}! 👋 Thanks for your interest in {course} at {institute}. I\'m Aria, your admissions assistant. Just 3 quick questions so we can guide you better.',
    q1: 'How sure are you about joining {course}?\n1️⃣ Very keen, ready to apply\n2️⃣ Exploring a few options\n3️⃣ Just collecting information',
    q2: 'What annual fee budget are you comfortable with?\n1️⃣ Above ₹2 lakh\n2️⃣ ₹1 – 2 lakh\n3️⃣ Below ₹1 lakh',
    q3: 'When are you planning to join?\n1️⃣ This intake ({intake})\n2️⃣ Next intake\n3️⃣ Not decided yet',
    invalid: 'Sorry, I didn\'t catch that 🙂 Please reply with 1, 2 or 3.',
    hot: 'Fantastic, {name}! 🎉 You\'re on our priority list. Your counsellor {counsellor} will message you right here on WhatsApp shortly.',
    brochure: 'Here\'s the {course} brochure 📘 Syllabus, placements and campus life, all in one place:\n{brochure}',
    fee: '{name}, quick reminder 💡 Merit scholarships of up to 25% are open for {course}, and fees can be paid in easy instalments. Want me to check your eligibility? Reply YES.',
    deadline: '⏳ Applications for the {intake} intake close soon and seats are filling fast.\nApply here: {apply}\nOr just reply APPLY and we\'ll reserve your seat.',
    cold: 'No problem at all! 🙂 Whenever you\'re ready, just say HI. Meanwhile, here\'s our brochure: {brochure}',
    reengage: 'Hi {name}, we just announced new scholarships for {course} 🎓 Would you like the details? Reply YES.',
    human: 'Of course! I\'m connecting you with our counselling team. {counsellor} will reply to you right here on WhatsApp shortly 💬',
    scholarship: 'Great choice! 🙌 I\'ve asked {counsellor} to check your scholarship eligibility. They\'ll message you here today.',
    applied: '🎉 Congratulations {name}! We\'ve received your application. Our team will reach out with the next steps.',
    stop: 'Understood, we won\'t message you again. All the best for your journey! 🙏',
    voiceWarm: 'Thanks for speaking with us on the call, {name}! As promised, here are the details for {course}.',
  },
  hi: {
    greet: 'नमस्ते {name}! 👋 {institute} में {course} में रुचि दिखाने के लिए धन्यवाद। मैं आरिया हूँ, आपकी एडमिशन असिस्टेंट। बस 3 छोटे सवाल, ताकि हम आपको सही जानकारी दे सकें।',
    q1: 'आप {course} में एडमिशन को लेकर कितने पक्के हैं?\n1️⃣ पूरी तरह तैयार, आवेदन करना है\n2️⃣ कुछ विकल्प देख रहे हैं\n3️⃣ अभी सिर्फ़ जानकारी चाहिए',
    q2: 'सालाना फीस के लिए आपका बजट कितना है?\n1️⃣ ₹2 लाख से ज़्यादा\n2️⃣ ₹1 – 2 लाख\n3️⃣ ₹1 लाख से कम',
    q3: 'आप कब जॉइन करना चाहते हैं?\n1️⃣ इसी इनटेक में ({intake})\n2️⃣ अगले इनटेक में\n3️⃣ अभी तय नहीं किया',
    invalid: 'माफ़ कीजिए, समझ नहीं पाई 🙂 कृपया 1, 2 या 3 लिखकर जवाब दें।',
    hot: 'बहुत बढ़िया, {name}! 🎉 आप हमारी प्राथमिकता सूची में हैं। आपके काउंसलर {counsellor} जल्द ही यहीं WhatsApp पर आपको मैसेज करेंगे।',
    brochure: 'यह रहा {course} का ब्रोशर 📘 सिलेबस, प्लेसमेंट और कैंपस लाइफ़ की पूरी जानकारी:\n{brochure}',
    fee: '{name}, एक छोटा सा रिमाइंडर 💡 {course} के लिए 25% तक की मेरिट स्कॉलरशिप उपलब्ध है और फीस आसान किस्तों में भरी जा सकती है। एलिजिबिलिटी चेक करनी है? YES लिखें।',
    deadline: '⏳ {intake} इनटेक के आवेदन जल्द बंद होने वाले हैं और सीटें तेज़ी से भर रही हैं।\nयहाँ आवेदन करें: {apply}\nया बस APPLY लिखें, हम आपकी सीट रिज़र्व कर देंगे।',
    cold: 'कोई बात नहीं! 🙂 जब भी आप तैयार हों, बस HI लिखें। तब तक हमारा ब्रोशर देखें: {brochure}',
    reengage: 'नमस्ते {name}, हमने {course} के लिए नई स्कॉलरशिप की घोषणा की है 🎓 जानकारी चाहिए? YES लिखें।',
    human: 'ज़रूर! मैं आपको हमारी काउंसलिंग टीम से जोड़ रही हूँ। {counsellor} जल्द ही यहीं WhatsApp पर आपको जवाब देंगे 💬',
    scholarship: 'बहुत अच्छा! 🙌 मैंने {counsellor} से आपकी स्कॉलरशिप एलिजिबिलिटी चेक करने को कहा है। वे आज ही यहीं मैसेज करेंगे।',
    applied: '🎉 बधाई हो {name}! आपका आवेदन हमें मिल गया है। अगले कदमों के लिए हमारी टीम आपसे संपर्क करेगी।',
    stop: 'ठीक है, हम आपको दोबारा मैसेज नहीं करेंगे। आपके भविष्य के लिए शुभकामनाएँ! 🙏',
    voiceWarm: 'कॉल पर बात करने के लिए धन्यवाद, {name}! जैसा वादा किया था, {course} की पूरी जानकारी यह रही।',
  },
  te: {
    greet: 'నమస్కారం {name}! 👋 {institute}లో {course} పై ఆసక్తి చూపినందుకు ధన్యవాదాలు. నేను ఆరియా, మీ అడ్మిషన్ అసిస్టెంట్‌ని. మీకు సరైన సమాచారం ఇవ్వడానికి 3 చిన్న ప్రశ్నలు అడుగుతాను.',
    q1: '{course}లో చేరడం గురించి మీరు ఎంత ఖచ్చితంగా ఉన్నారు?\n1️⃣ పూర్తిగా సిద్ధంగా ఉన్నాను\n2️⃣ కొన్ని ఆప్షన్లు చూస్తున్నాను\n3️⃣ సమాచారం కోసం మాత్రమే',
    q2: 'మీ వార్షిక ఫీజు బడ్జెట్ ఎంత?\n1️⃣ ₹2 లక్షలకు పైగా\n2️⃣ ₹1 – 2 లక్షలు\n3️⃣ ₹1 లక్ష కంటే తక్కువ',
    q3: 'మీరు ఎప్పుడు చేరాలనుకుంటున్నారు?\n1️⃣ ఈ ఇన్‌టేక్‌లోనే ({intake})\n2️⃣ తదుపరి ఇన్‌టేక్‌లో\n3️⃣ ఇంకా నిర్ణయించలేదు',
    invalid: 'క్షమించండి, అర్థం కాలేదు 🙂 దయచేసి 1, 2 లేదా 3 తో సమాధానం ఇవ్వండి.',
    hot: 'అద్భుతం, {name}! 🎉 మీరు మా ప్రాధాన్యత జాబితాలో ఉన్నారు. మీ కౌన్సిలర్ {counsellor} త్వరలో ఇక్కడే WhatsApp లో మీకు మెసేజ్ చేస్తారు.',
    brochure: '{course} బ్రోచర్ ఇదిగో 📘 సిలబస్, ప్లేస్‌మెంట్స్, క్యాంపస్ లైఫ్ పూర్తి వివరాలు:\n{brochure}',
    fee: '{name}, ఒక చిన్న రిమైండర్ 💡 {course}కి 25% వరకు మెరిట్ స్కాలర్‌షిప్ అందుబాటులో ఉంది, ఫీజును సులభమైన వాయిదాల్లో చెల్లించవచ్చు. మీ అర్హత చెక్ చేయాలా? YES అని పంపండి.',
    deadline: '⏳ {intake} ఇన్‌టేక్ దరఖాస్తు గడువు దగ్గర పడుతోంది, సీట్లు వేగంగా నిండుతున్నాయి.\nఇక్కడ దరఖాస్తు చేయండి: {apply}\nలేదా APPLY అని పంపండి, మీ సీటు రిజర్వ్ చేస్తాం.',
    cold: 'పర్వాలేదు! 🙂 మీరు సిద్ధంగా ఉన్నప్పుడు HI అని పంపండి. ఈలోగా మా బ్రోచర్ చూడండి: {brochure}',
    reengage: 'నమస్కారం {name}, {course}కి కొత్త స్కాలర్‌షిప్‌లు ప్రకటించాం 🎓 వివరాలు కావాలా? YES అని పంపండి.',
    human: 'తప్పకుండా! మిమ్మల్ని మా కౌన్సిలింగ్ టీమ్‌తో కలుపుతున్నాను. {counsellor} త్వరలో ఇక్కడే WhatsApp లో మీకు రిప్లై ఇస్తారు 💬',
    scholarship: 'చాలా మంచిది! 🙌 మీ స్కాలర్‌షిప్ అర్హత చెక్ చేయమని {counsellor}కి చెప్పాను. ఈరోజే ఇక్కడ మెసేజ్ చేస్తారు.',
    applied: '🎉 అభినందనలు {name}! మీ దరఖాస్తు మాకు అందింది. తదుపరి దశల కోసం మా టీమ్ మిమ్మల్ని సంప్రదిస్తుంది.',
    stop: 'సరే, మేము మళ్ళీ మెసేజ్ చేయము. మీ భవిష్యత్తుకు శుభాకాంక్షలు! 🙏',
    voiceWarm: 'కాల్‌లో మాతో మాట్లాడినందుకు ధన్యవాదాలు, {name}! చెప్పినట్లుగా {course} వివరాలు ఇవిగో.',
  },
};

function render(lang, key, vars) {
  const template = (T[lang] || T.en)[key] || T.en[key] || '';
  return template.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? '').toString());
}

module.exports = { render, T };
