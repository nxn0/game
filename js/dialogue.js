/* dialogue.js — DOM overlays that live "inside" the game: found notes, and question
   encounters (the Examiner, or the faculty terminal). */
'use strict';
(function (S) {
  const U = S.util, $ = (id) => document.getElementById(id);

  const LINES = {
    intro: ['You are out of your seat.', 'Pencils down.', 'The examination is not over.', 'You studied this. Didn\'t you?', 'Answer, and I may let you go.', 'Hhhh. A candidate.', 'Silence is not an answer.'],
    correct: ['...Correct.', 'Hhh. Acceptable.', 'You may go. For now.', 'Correct. Run along.'],
    wrong: ['Wrong.', 'That is not what your notes say.', 'Incorrect. Again, the hard way.', 'You did not study.'],
    skip: ['Then you will learn the hard way.', 'Unacceptable.', 'An empty page.'],
    timeout: ['Time.', 'Time is up.']
  };
  const TERMINAL = {
    intro: ['AUTHENTICATION REQUIRED.', 'ANSWER CORRECTLY TO PRINT A FACULTY ACCESS CARD.'],
    correct: ['ACCESS GRANTED. PRINTING CARD...'],
    wrong: ['ACCESS DENIED. SECURITY ALERT RAISED.'],
    skip: ['SESSION ABANDONED. SECURITY ALERT RAISED.'],
    timeout: ['SESSION TIMED OUT.']
  };

  let typeTimer = null;
  function typeText(el, text, speed = 28) {
    clearInterval(typeTimer);
    el.textContent = '';
    let i = 0;
    typeTimer = setInterval(() => {
      el.textContent = text.slice(0, ++i);
      if (i % 3 === 0) S.Audio.terminalBeep && Math.random() < 0.3 && S.Audio.terminalBeep();
      if (i >= text.length) clearInterval(typeTimer);
    }, speed);
  }

  const Dialogue = S.Dialogue = { open: false };

  // ---------------- notes ----------------
  Dialogue.note = function (title, text) {
    return new Promise((resolve) => {
      const el = $('note');
      el.querySelector('.note-title').textContent = title;
      el.querySelector('.note-text').textContent = text;
      el.classList.remove('hidden');
      Dialogue.open = true;
      const close = () => {
        el.classList.add('hidden'); Dialogue.open = false;
        window.removeEventListener('keydown', onKey, true); el.removeEventListener('click', close);
        S.Audio.ui('back'); resolve();
      };
      const onKey = (e) => { if (['KeyE', 'Enter', 'Escape', 'Space'].includes(e.code)) { e.preventDefault(); e.stopPropagation(); close(); } };
      setTimeout(() => { window.addEventListener('keydown', onKey, true); el.addEventListener('click', close); }, 200);
    });
  };

  // ---------------- encounter ----------------
  /* opts: { question, mode: 'monster'|'terminal', timeLimit, difficulty }
     → Promise<{ result: 'correct'|'wrong'|'skip'|'timeout', answer, evaluation }> */
  Dialogue.ask = function (opts) {
    const q = opts.question, mode = opts.mode || 'monster';
    const lines = mode === 'terminal' ? TERMINAL : LINES;
    const root = $('encounter');
    root.className = 'overlay encounter mode-' + mode;
    Dialogue.open = true;

    // Portrait: CSS box-shadow pixel art generated from the sprite grid.
    const portrait = $('enc-portrait');
    if (mode === 'monster') S.Sprites.mountCSSPixelArt(portrait, S.Sprites.raw.EXAMINER.slice(0, 14), 7);
    else S.Sprites.mountCSSPixelArt(portrait, TERMINAL_ICON, 6);

    $('enc-speaker').textContent = mode === 'monster' ? 'THE EXAMINER' : 'FACULTY TERMINAL';
    const intro = U.choice(lines.intro);
    typeText($('enc-line'), intro);
    $('enc-question').textContent = q.question;
    $('enc-meta').textContent = (q.topic || 'Your notes') + ' · ' + ({ mcq: 'multiple choice', tf: 'true / false', short: 'short answer' }[q.format]) + (q.generator === 'remote' ? ' · AI-generated, source-verified' : '');
    $('enc-feedback').classList.add('hidden');
    $('enc-answer-area').classList.remove('hidden');

    const opt = $('enc-options');
    opt.innerHTML = '';
    if (q.options) q.options.forEach((o, i) => {
      const b = document.createElement('button');
      b.className = 'enc-opt';
      b.innerHTML = '<span class="k">' + (q.format === 'tf' ? (i ? 'F' : 'T') : 'ABCD'[i]) + '</span>' + U.escapeHTML(o);
      b.addEventListener('click', () => submit(q.format === 'tf' ? o : 'ABCD'[i]));
      opt.appendChild(b);
    });
    const input = $('enc-input');
    input.value = '';
    input.placeholder = q.format === 'short' ? 'Type your answer…' : q.format === 'tf' ? 'True or false — type, click, or speak' : 'A–D, the answer text, click, or speak';
    const micBtn = $('enc-mic'), micStatus = $('enc-mic-status');
    micBtn.disabled = !S.Voice.sttSupported;
    micStatus.textContent = S.Voice.sttSupported ? '' : 'Voice answers unavailable in this browser — type instead.';
    micStatus.className = 'enc-mic-status';

    if (mode === 'monster') S.Voice.speak(intro + ' ' + q.question);
    else S.Voice.cancel();

    return new Promise((resolve) => {
      let done = false, stopMic = null, raf = 0;
      const start = performance.now(), limit = (opts.timeLimit || 60) * 1000;
      const bar = $('enc-timer-bar');
      const tick = () => {
        if (done) return;
        const left = 1 - (performance.now() - start) / limit;
        bar.style.width = Math.max(0, left * 100) + '%';
        bar.classList.toggle('low', left < 0.25);
        if (left <= 0) { finish('timeout', input.value); return; }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);

      function finish(result, answer, evaluation) {
        if (done) return; done = true;
        cancelAnimationFrame(raf);
        if (stopMic) stopMic();
        cleanup();
        S.Voice.cancel();
        resolve({ result, answer, evaluation });
      }
      function submit(ans) {
        ans = (ans !== undefined ? ans : input.value).trim();
        if (!ans) { input.focus(); input.classList.add('shake'); setTimeout(() => input.classList.remove('shake'), 300); return; }
        const ev = S.Questions.evaluate(q, ans, opts.difficulty);
        finish(ev.correct ? 'correct' : 'wrong', ans, ev);
      }
      const onSubmit = () => submit();
      const onSkip = () => finish('skip', '');
      const onKey = (e) => {
        if (e.code === 'Enter') { e.preventDefault(); submit(); }
        else if (e.code === 'Escape') { e.preventDefault(); }
      };
      const onGlobalKey = (e) => {
        if (document.activeElement === input) return;
        if (q.options && /^Digit[1-4]$/.test(e.code)) { const i = +e.code.slice(5) - 1; if (q.options[i]) submit(q.format === 'tf' ? q.options[i] : 'ABCD'[i]); }
      };
      const onMic = () => {
        if (S.Voice.listening && stopMic) { stopMic(); return; }
        micBtn.classList.add('on'); micStatus.textContent = 'Listening… speak your answer.'; micStatus.className = 'enc-mic-status listening';
        stopMic = S.Voice.listen({
          onInterim: (t) => { input.value = t; },
          onFinal: (t) => { input.value = t; micStatus.textContent = 'Heard: "' + t + '" — press ANSWER (Enter) to submit, or edit it.'; micStatus.className = 'enc-mic-status heard'; input.focus(); },
          onError: (m) => { micStatus.textContent = m; micStatus.className = 'enc-mic-status error'; },
          onEnd: () => { micBtn.classList.remove('on'); if (micStatus.className.includes('listening')) { micStatus.textContent = ''; micStatus.className = 'enc-mic-status'; } }
        });
      };
      function cleanup() {
        $('enc-submit').removeEventListener('click', onSubmit);
        $('enc-skip').removeEventListener('click', onSkip);
        input.removeEventListener('keydown', onKey);
        micBtn.removeEventListener('click', onMic);
        window.removeEventListener('keydown', onGlobalKey);
      }
      $('enc-submit').addEventListener('click', onSubmit);
      $('enc-skip').addEventListener('click', onSkip);
      input.addEventListener('keydown', onKey);
      micBtn.addEventListener('click', onMic);
      window.addEventListener('keydown', onGlobalKey);
      setTimeout(() => input.focus(), 50);
    });
  };

  // Shows the outcome, the correct answer and the grounding passage. Resolves on continue.
  Dialogue.feedback = function (opts) {
    const { question: q, outcome, consequence, mode } = opts;
    const lines = mode === 'terminal' ? TERMINAL : LINES;
    const line = U.choice(lines[outcome.result] || lines.wrong);
    typeText($('enc-line'), line);
    if (mode === 'monster') S.Voice.speak(line);
    $('enc-answer-area').classList.add('hidden');
    const fb = $('enc-feedback');
    const verdict = { correct: 'CORRECT', wrong: 'WRONG', skip: 'SKIPPED', timeout: 'OUT OF TIME' }[outcome.result];
    fb.className = 'enc-feedback ' + outcome.result;
    fb.innerHTML =
      '<div class="verdict">' + verdict + '</div>' +
      (outcome.answer ? '<div class="row"><span>You said</span>' + U.escapeHTML(outcome.answer) + '</div>' : '') +
      '<div class="row"><span>Answer</span>' + U.escapeHTML(q.answer) + '</div>' +
      (q.explanation ? '<div class="row"><span>Why</span>' + U.escapeHTML(q.explanation) + '</div>' : '') +
      '<div class="source"><span>From your notes' + (q.topic ? ' — ' + U.escapeHTML(q.topic) : '') + '</span>"' + U.escapeHTML(q.source) + '"</div>' +
      '<div class="consequence">' + U.escapeHTML(consequence) + '</div>' +
      '<button id="enc-continue" class="btn">CONTINUE [ENTER]</button>';
    return new Promise((resolve) => {
      const btn = $('enc-continue');
      const go = () => { window.removeEventListener('keydown', onKey, true); Dialogue.close(); resolve(); };
      const onKey = (e) => { if (['Enter', 'Space', 'KeyE'].includes(e.code)) { e.preventDefault(); e.stopPropagation(); go(); } };
      btn.addEventListener('click', go);
      setTimeout(() => { window.addEventListener('keydown', onKey, true); btn.focus(); }, 400);
    });
  };

  Dialogue.close = function () {
    clearInterval(typeTimer);
    $('encounter').classList.add('hidden');
    Dialogue.open = false;
  };

  const TERMINAL_ICON = [
    '..kkkkkkkkkkkk..', '.kggggggggggggk.', '.kgkkkkkkkkkkgk.', '.kgkFFFFFFFFkgk.', '.kgkFfFFfFFFkgk.', '.kgkFFFFFFFFkgk.',
    '.kgkFffFfFFFkgk.', '.kgkFFFFFFFFkgk.', '.kgkkkkkkkkkkgk.', '.kggggggggggggk.', '..kkkkkkkkkkkk..', '.....kggggk.....',
    '...kkkkkkkkkk...', '..kggggggggggk..'
  ];
})(window.SOD);
