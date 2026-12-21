(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const form = $('#enquiry');
  const success = $('#success');
  const errorBox = $('#formError');
  const nextBtn = $('#nextBtn');
  const backBtn = $('#backBtn');
  const submitBtn = $('#submitBtn');
  let step = 1;
  let cfg = null;

  const hydrateIcons = (root = document) =>
    $$('[data-icon]', root).forEach((el) => {
      el.innerHTML = icon(el.dataset.icon);
      el.removeAttribute('data-icon');
    });

  // ── config-driven content ────────────────────────
  async function loadConfig() {
    try {
      cfg = await fetch('/api/config').then((r) => r.json());
    } catch {
      cfg = { institute: 'Nova Institute of Technology', courses: [], intakes: ['July 2027'], languages: [] };
    }
    $$('[data-institute]').forEach((el) => (el.textContent = cfg.institute));
    $$('[data-first-intake]').forEach((el) => (el.textContent = cfg.intakes[0]));
    document.title = `Admissions 2027 · ${cfg.institute}`;

    $('#courseGrid').innerHTML = cfg.courses
      .map(
        (c, i) => `
        <label class="course" style="--i:${i}">
          <input type="radio" name="course" value="${esc(c.id)}" />
          <span class="course-icon">${icon(c.icon)}</span>
          <span><div class="course-name">${esc(c.name)}</div><div class="course-fee">${esc(c.fee)}</div></span>
        </label>`
      )
      .join('');

    $('#intakeRow').innerHTML = cfg.intakes
      .map(
        (it, i) => `<label class="pill"><input type="radio" name="intake" value="${esc(it)}" ${i === 0 ? 'checked' : ''}/><span>${icon('calendar')} ${esc(it)}</span></label>`
      )
      .join('');

    $('#langRow').innerHTML = cfg.languages
      .map(
        (l, i) => `<label class="lang"><input type="radio" name="language" value="${esc(l.id)}" ${i === 0 ? 'checked' : ''}/>
          <span class="lang-box"><span class="lang-native">${esc(l.native)}</span><span class="lang-sub">${esc(l.label)}</span></span></label>`
      )
      .join('');

    // Moving to the next step as soon as a course is picked feels snappy.
    $$('input[name="course"]').forEach((r) => r.addEventListener('change', () => setTimeout(() => step === 2 && go(3), 280)));
  }

  // ── step navigation ──────────────────────────────
  function go(to) {
    const back = to < step;
    step = to;
    $$('.step').forEach((el) => {
      el.classList.toggle('active', Number(el.dataset.step) === step);
      el.classList.toggle('back', back);
    });
    $$('[data-step-dot]').forEach((el) => {
      const n = Number(el.dataset.stepDot);
      el.classList.toggle('active', n === step);
      el.classList.toggle('done', n < step);
    });
    $('#stepNow').textContent = step;
    $('#progressBar').style.width = `${(step / 3) * 100}%`;
    backBtn.hidden = step === 1;
    nextBtn.hidden = step === 3;
    submitBtn.hidden = step !== 3;
    errorBox.textContent = '';
    const first = $(`.step[data-step="${step}"] input`);
    if (first && step === 1) first.focus({ preventScroll: true });
  }

  function flag(el, message) {
    errorBox.textContent = message;
    if (!el) return false;
    el.classList.remove('invalid');
    void el.offsetWidth;
    el.classList.add('invalid');
    setTimeout(() => el.classList.remove('invalid'), 1200);
    return false;
  }

  function validate(n) {
    const data = new FormData(form);
    if (n === 1) {
      const name = String(data.get('name') || '').trim();
      const phone = String(data.get('phone') || '').replace(/\D/g, '');
      const email = String(data.get('email') || '').trim();
      if (name.length < 2) return flag(form.elements.name.closest('.field'), 'Please tell us your full name.');
      if (!/^[6-9]\d{9}$/.test(phone)) return flag(form.elements.phone.closest('.field'), 'Enter your 10-digit WhatsApp number.');
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return flag(form.elements.email.closest('.field'), 'That email looks incomplete.');
    }
    if (n === 2 && !data.get('course')) return flag($('#courseGrid'), 'Pick the program you are interested in.');
    if (n === 3 && !form.elements.consent.checked) return flag($('.consent'), 'Please allow us to message you on WhatsApp.');
    errorBox.textContent = '';
    return true;
  }

  nextBtn.addEventListener('click', () => validate(step) && go(step + 1));
  backBtn.addEventListener('click', () => go(step - 1));
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && step < 3 && e.target.tagName === 'INPUT') {
      e.preventDefault();
      nextBtn.click();
    }
  });
  form.elements.phone.addEventListener('input', () => {
    form.elements.phone.value = form.elements.phone.value.replace(/[^\d ]/g, '').slice(0, 11);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!validate(1)) return go(1);
    if (!validate(2)) return go(2);
    if (!validate(3)) return;

    const data = Object.fromEntries(new FormData(form));
    data.consent = form.elements.consent.checked;
    data.phone = data.phone.replace(/\D/g, '');

    submitBtn.disabled = true;
    submitBtn.classList.add('loading');
    try {
      const res = await fetch('/api/enquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not submit, please try again.');
      showSuccess(body.preview || []);
      setupWhatsApp(data);
      setupTalk(data, body.callRef);
    } catch (err) {
      flag(null, err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.classList.remove('loading');
    }
  });

  // ── success state ────────────────────────────────
  function showSuccess(preview) {
    form.hidden = true;
    success.hidden = false;
    success.style.animation = 'none';
    void success.offsetWidth;
    success.style.animation = '';
    confetti();

    const chat = $('#miniChat');
    const status = $('#miniStatus');
    chat.innerHTML = '';
    const time = clockTime(Date.now());
    let delay = 700;
    preview.forEach((text, i) => {
      setTimeout(() => {
        const typing = document.createElement('div');
        typing.className = 'typing';
        typing.innerHTML = '<i></i><i></i><i></i>';
        chat.appendChild(typing);
        status.textContent = 'typing…';
        chat.scrollTop = chat.scrollHeight;
        setTimeout(() => {
          typing.remove();
          const b = document.createElement('div');
          b.className = 'bubble';
          b.innerHTML = `${waFormat(text)}<time>${time}</time>`;
          chat.appendChild(b);
          chat.scrollTop = chat.scrollHeight;
          status.textContent = i === preview.length - 1 ? 'online' : 'typing…';
        }, 1300);
      }, delay);
      delay += 2100;
    });
  }

  // Lets the student open the chat themselves. A chat the student starts
  // needs no approved template, so the agent can reply straight away.
  const DETAILS_TEXT = {
    en: { msg: (n, c) => `Hi Aria, I'm ${n}. We just spoke on the call about ${c}. Please send me the brochure, fees and scholarship details.`, label: 'Get the brochure on WhatsApp', hint: 'Spoke to Aria? Tap and press send. She replies with the brochure, fees and scholarships.' },
    hi: { msg: (n, c) => `नमस्ते Aria, मैं ${n} हूँ। अभी कॉल पर ${c} के बारे में बात हुई। कृपया ब्रोशर, फीस और स्कॉलरशिप की जानकारी भेजें।`, label: 'WhatsApp पर ब्रोशर पाएँ', hint: 'Aria से बात हो गई? टैप करके भेजें, वह ब्रोशर, फीस और स्कॉलरशिप भेजेगी।' },
    te: { msg: (n, c) => `నమస్తే Aria, నేను ${n}. ఇప్పుడే కాల్‌లో ${c} గురించి మాట్లాడాం. దయచేసి బ్రోచర్, ఫీజు, స్కాలర్‌షిప్ వివరాలు పంపండి.`, label: 'WhatsApp లో బ్రోచర్ పొందండి', hint: 'Aria తో మాట్లాడారా? ట్యాప్ చేసి పంపండి, బ్రోచర్, ఫీజు, స్కాలర్‌షిప్ వివరాలు వస్తాయి.' },
  };
  const WA_TEXT = {
    en: { msg: (n, c) => `Hi, I'm ${n}. I just enquired about ${c} on your website.`, label: 'Continue on WhatsApp', sub: 'Tap below to start chatting with Aria on WhatsApp.' },
    hi: { msg: (n, c) => `नमस्ते, मैं ${n} हूँ। मैंने अभी वेबसाइट पर ${c} के बारे में पूछताछ की है।`, label: 'WhatsApp पर बात करें', sub: 'नीचे टैप करें और WhatsApp पर Aria से बात करें।' },
    te: { msg: (n, c) => `నమస్తే, నేను ${n}. ఇప్పుడే వెబ్‌సైట్‌లో ${c} గురించి ఎంక్వైరీ చేశాను.`, label: 'WhatsApp లో కొనసాగించండి', sub: 'కింద ట్యాప్ చేసి WhatsApp లో Aria తో మాట్లాడండి.' },
  };

  function setupWhatsApp(data) {
    const btn = $('#waBtn');
    const hint = $('#waHint');
    const number = cfg && cfg.whatsappNumber;
    if (!number) {
      btn.hidden = true;
      hint.hidden = true;
      return;
    }
    const t = WA_TEXT[data.language] || WA_TEXT.en;
    const course = (cfg.courses.find((c) => c.id === data.course) || {}).name || 'admissions';
    const name = String(data.name || '').trim().split(/\s+/)[0] || '';
    btn.href = `https://wa.me/${number}?text=${encodeURIComponent(t.msg(name, course))}`;
    $('#waBtnText').textContent = t.label;
    $('.success-sub').textContent = t.sub;
    btn.hidden = false;
    hint.hidden = false;

    // After Aria's call: one tap asks her for everything in writing
    const d = DETAILS_TEXT[data.language] || DETAILS_TEXT.en;
    $('#detailsBtn').href = `https://wa.me/${number}?text=${encodeURIComponent(d.msg(name, course))}`;
    $('#detailsText').textContent = d.label;
    $('#detailsHint').textContent = d.hint;
    $('#afterCall').hidden = !cfg.kipps.voiceConfigured;
  }

  // ── voice calls with Aria in the browser ─────────
  const CALL_TEXT = {
    en: { talk: 'Talk to Aria now', ringing: 'Aria is calling…', welcome: 'Thank you for reaching out! Aria would like to talk to you.', fallback: "You haven't replied on WhatsApp yet. Shall we talk instead?", talking: 'You are talking to Aria', allow: 'Allow the microphone when asked, then speak normally.', yes: 'Accept', no: 'Decline', end: 'End call' },
    hi: { talk: 'अभी Aria से बात करें', ringing: 'Aria कॉल कर रही है…', welcome: 'संपर्क करने के लिए धन्यवाद! Aria आपसे बात करना चाहती है।', fallback: 'आपने अभी WhatsApp पर जवाब नहीं दिया। क्या हम बात करें?', talking: 'आप Aria से बात कर रहे हैं', allow: 'माइक्रोफ़ोन की अनुमति दें और बात करें।', yes: 'उठाएँ', no: 'काटें', end: 'कॉल समाप्त करें' },
    te: { talk: 'ఇప్పుడే Aria తో మాట్లాడండి', ringing: 'Aria కాల్ చేస్తోంది…', welcome: 'మమ్మల్ని సంప్రదించినందుకు ధన్యవాదాలు! Aria మీతో మాట్లాడాలనుకుంటోంది.', fallback: 'మీరు ఇంకా WhatsApp లో రిప్లై ఇవ్వలేదు. మాట్లాడుదామా?', talking: 'మీరు Aria తో మాట్లాడుతున్నారు', allow: 'మైక్రోఫోన్‌కు అనుమతి ఇచ్చి మాట్లాడండి.', yes: 'ఎత్తండి', no: 'వద్దు', end: 'కాల్ ముగించండి' },
  };
  const callBox = $('#call');
  let caller = null;
  let pollTimer = 0;
  let missTimer = 0;
  let ringTimer = 0;
  let audio = null;
  let lastRing = null;

  const report = (event) =>
    fetch(`/api/calls/${caller.ref}`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event }) }).catch(() => {});

  function ringTone() {
    try {
      audio = audio || new AudioContext();
      const t = audio.currentTime;
      [0, 0.5].forEach((d) =>
        [440, 480].forEach((hz) => {
          const osc = audio.createOscillator();
          const gain = audio.createGain();
          osc.frequency.value = hz;
          gain.gain.setValueAtTime(0.08, t + d);
          gain.gain.setValueAtTime(0, t + d + 0.38);
          osc.connect(gain).connect(audio.destination);
          osc.start(t + d);
          osc.stop(t + d + 0.4);
        })
      );
    } catch {
      // No sound: the call screen is enough.
    }
  }

  function stopRinging() {
    clearInterval(ringTimer);
    clearTimeout(missTimer);
  }

  function showRinging(reason) {
    const { text } = caller;
    callBox.dataset.state = 'ringing';
    $('#callTitle').textContent = text.ringing;
    $('#callText').textContent = text[reason] || text.welcome;
    $('#callYesText').textContent = text.yes;
    $('#callNoText').textContent = text.no;
    $('#callYes').hidden = false;
    callBox.hidden = false;
    $('#callYes').focus();
    ringTone();
    ringTimer = setInterval(ringTone, 3000);
    missTimer = setTimeout(() => closeCall('missed'), 30000);
  }

  function startCall() {
    stopRinging();
    const { url, text, details } = caller;
    callBox.dataset.state = 'talking';
    $('#callTitle').textContent = text.talking;
    $('#callText').textContent = text.allow;
    $('#callNoText').textContent = text.end;
    $('#callYes').hidden = true;
    const frame = document.createElement('iframe');
    frame.src = `${url}/?${new URLSearchParams({ autocall: 'true', ...details })}`;
    frame.allow = 'microphone; autoplay';
    frame.title = 'Voice call with Aria';
    $('#callFrame').replaceChildren(frame);
    $('#callFrame').hidden = false;
    callBox.hidden = false;
    $('#callNo').focus();
    report('accepted');
  }

  function closeCall(event) {
    if (callBox.hidden) return;
    stopRinging();
    $('#callFrame').replaceChildren();
    $('#callFrame').hidden = true;
    callBox.hidden = true;
    report(event);
  }

  async function checkForCall() {
    if (!caller || !callBox.hidden) return;
    try {
      const call = await fetch(`/api/calls/${caller.ref}`).then((r) => r.json());
      if (call.ring && call.callId !== lastRing && callBox.hidden) {
        lastRing = call.callId;
        showRinging(call.reason);
      }
    } catch {
      // Offline for a moment: the next check tries again.
    }
  }

  function setupTalk(data, ref) {
    clearInterval(pollTimer);
    const url = cfg && cfg.kipps && cfg.kipps.voiceCallUrl;
    // Browsers only allow the microphone on https or localhost.
    const ready = Boolean(url && ref && window.isSecureContext);
    $('#talk').hidden = !ready;
    if (!ready) return;
    const course = (cfg.courses.find((c) => c.id === data.course) || {}).name || '';
    caller = { url, ref, text: CALL_TEXT[data.language] || CALL_TEXT.en, details: { caller_id: ref, call_origin: 'click-to-call', course } };
    $('#talkText').textContent = caller.text.talk;
    checkForCall();
    pollTimer = setInterval(checkForCall, 3000);
  }

  $('#talkBtn').addEventListener('click', () => caller && callBox.hidden && startCall());
  $('#callYes').addEventListener('click', startCall);
  $('#callNo').addEventListener('click', () => closeCall(callBox.dataset.state === 'talking' ? 'ended' : 'declined'));
  window.addEventListener('pagehide', () => closeCall(callBox.dataset.state === 'talking' ? 'ended' : 'missed'));

  $('#againBtn').addEventListener('click', () => {
    clearInterval(pollTimer);
    caller = null;
    form.reset();
    $$('input[name="intake"]')[0] && ($$('input[name="intake"]')[0].checked = true);
    $$('input[name="language"]')[0] && ($$('input[name="language"]')[0].checked = true);
    success.hidden = true;
    form.hidden = false;
    go(1);
  });

  // ── word rotator ─────────────────────────────────
  (function rotator() {
    const words = ['English', 'हिंदी', 'తెలుగు'];
    const el = $('.rotator-word');
    let i = 0;
    setInterval(() => {
      el.classList.add('out');
      setTimeout(() => {
        i = (i + 1) % words.length;
        el.textContent = words[i];
        el.classList.remove('out');
        el.classList.add('in-start');
        void el.offsetWidth;
        el.classList.remove('in-start');
      }, 500);
    }, 2400);
  })();

  // ── stat counters ────────────────────────────────
  const countIo = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      animateNumber(en.target, Number(en.target.dataset.count), { duration: 1600 });
      countIo.unobserve(en.target);
    });
  });
  $$('[data-count]').forEach((el) => countIo.observe(el));

  // ── 3D tilt + shine on the form card ─────────────
  (function tilt() {
    const wrap = $('#tilt');
    const zone = $('.card-zone');
    if (matchMedia('(pointer: coarse)').matches) return;
    $$('.glass-card').forEach((c) => c.insertAdjacentHTML('afterbegin', '<span class="shine"></span>'));
    zone.addEventListener('pointermove', (e) => {
      const r = wrap.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      wrap.style.transform = `rotateY(${x * 6}deg) rotateX(${-y * 6}deg)`;
      $$('.glass-card', wrap).forEach((c) => {
        c.style.setProperty('--mx', `${(x + 0.5) * 100}%`);
        c.style.setProperty('--my', `${(y + 0.5) * 100}%`);
      });
    });
    zone.addEventListener('pointerleave', () => (wrap.style.transform = ''));
  })();

  // ── cursor glow ──────────────────────────────────
  const glow = $('.cursor-glow');
  window.addEventListener('pointermove', (e) => {
    glow.style.left = `${e.clientX}px`;
    glow.style.top = `${e.clientY}px`;
  });

  // ── starfield ────────────────────────────────────
  (function stars() {
    const canvas = $('#stars');
    const ctx = canvas.getContext('2d');
    let w, h, dots;
    const resize = () => {
      w = canvas.width = innerWidth * devicePixelRatio;
      h = canvas.height = innerHeight * devicePixelRatio;
      canvas.style.width = `${innerWidth}px`;
      canvas.style.height = `${innerHeight}px`;
      dots = Array.from({ length: Math.min(140, Math.round((innerWidth * innerHeight) / 11000)) }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: (Math.random() * 1.2 + 0.3) * devicePixelRatio,
        s: Math.random() * 0.15 + 0.03,
        p: Math.random() * Math.PI * 2,
      }));
    };
    resize();
    addEventListener('resize', resize);
    const frame = (t) => {
      ctx.clearRect(0, 0, w, h);
      for (const d of dots) {
        d.y -= d.s * devicePixelRatio;
        if (d.y < 0) d.y = h;
        const a = 0.35 + Math.sin(t / 900 + d.p) * 0.3;
        ctx.fillStyle = `rgba(200, 210, 255, ${a})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  })();

  // ── confetti ─────────────────────────────────────
  function confetti() {
    const canvas = document.createElement('canvas');
    canvas.id = 'confetti';
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    const dpr = devicePixelRatio;
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
    const colors = ['#a78bfa', '#22d3ee', '#f472b6', '#34d399', '#fbbf24', '#ffffff'];
    const card = success.getBoundingClientRect();
    const ox = (card.left + card.width / 2) * dpr;
    const oy = (card.top + 120) * dpr;
    const parts = Array.from({ length: 160 }, () => {
      const angle = Math.random() * Math.PI * 2;
      const speed = (Math.random() * 9 + 4) * dpr;
      return {
        x: ox,
        y: oy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 6 * dpr,
        w: (Math.random() * 6 + 4) * dpr,
        h: (Math.random() * 10 + 6) * dpr,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.3,
        c: colors[Math.floor(Math.random() * colors.length)],
      };
    });
    const start = performance.now();
    const frame = (t) => {
      const life = (t - start) / 2600;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of parts) {
        p.vy += 0.32 * dpr;
        p.vx *= 0.985;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - life);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.rot * 2)));
        ctx.restore();
      }
      if (life < 1) requestAnimationFrame(frame);
      else canvas.remove();
    };
    requestAnimationFrame(frame);
  }

  hydrateIcons();
  observeReveal();
  loadConfig().then(() => hydrateIcons());
  go(1);
})();
