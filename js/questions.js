/* questions.js — knowledge extraction, question generation, answer evaluation.

   Every question carries: id, type, format ('mcq'|'tf'|'short'), question, options?,
   answer, explanation, source (verbatim passage from the user's material), topic, difficulty.

   Providers (swap-in interface):
     SOD.QuestionProviders.local  — deterministic, offline, grounded generator (always on)
     SOD.QuestionProviders.remote — POSTs to a user-configured endpoint (README documents the
                                    contract). Returned questions are DROPPED unless their source
                                    passage can be found in the uploaded material. */
'use strict';
(function (S) {
  const U = S.util;

  const STOP = new Set(('a an the and or but if then else of to in on at by for with from as is are was were be been being this that these those it its ' +
    'they them their there here he she his her we our you your i me my not no yes do does did done can could should would will shall may might must ' +
    'which who whom whose what when where why how all any both each few more most other some such only own same so than too very just also into ' +
    'over under again further once about above below between through during before after up down out off has have had having because while until ' +
    'one two three many much every often usually called known used use uses using include includes including example e g ie etc like within without ' +
    'per via upon among however therefore thus whereas although though since even well new make makes made way ways part parts type types form forms ' +
    'called refers refer means mean defined define describes describe term terms produce produces produced contain contains contained ' +
    'take takes taken place found allow allows mainly particular specific different following based given known').split(/\s+/));
  const BAD_TERM_START = /^(it|this|that|these|those|there|they|he|she|which|what|who|here|we|you|i|one|each|another|such|some|many|most|all|its|their|our)\b/i;

  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9À-ɏ\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const stem = (w) => w.replace(/(ing|edly|ed|es|s|ly)$/,'').replace(/(.)\1$/, '$1');
  const contentWords = (s) => norm(s).split(' ').filter((w) => w.length > 2 && !STOP.has(w)).map(stem);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const trimDef = (d, n = 140) => { d = d.replace(/\s+/g, ' ').trim().replace(/[.;:,]+$/, ''); return d.length > n ? d.slice(0, n).replace(/\s+\S*$/, '') + '…' : d; };

  function levenshtein(a, b) {
    if (a === b) return 0; if (!a.length) return b.length; if (!b.length) return a.length;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  const similarity = (a, b) => { a = norm(a); b = norm(b); const L = Math.max(a.length, b.length); return L ? 1 - levenshtein(a, b) / L : 1; };

  const Q = S.Questions = { norm, similarity, contentWords };

  // ============ KNOWLEDGE BASE ============
  Q.buildKnowledge = function (materials) {
    const kb = { sentences: [], definitions: [], terms: [], topics: new Set(), fullNorm: '' };
    for (const mat of materials) {
      const topicSet = new Set((mat.topics || []).map((t) => t.trim()));
      let topic = mat.topics && mat.topics.length ? mat.topics[0] : mat.name.replace(/\.[^.]+$/, '');
      const defaultTopic = mat.name.replace(/\.[^.]+$/, '');
      if (!mat.topics || !mat.topics.length) topic = defaultTopic;
      const lines = mat.text.split('\n');
      let para = [];
      const flush = () => {
        if (!para.length) return;
        const text = para.join(' ').replace(/\s+/g, ' ');
        for (const sent of text.split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/)) addSentence(sent, topic, mat.name);
        para = [];
      };
      for (let raw of lines) {
        const line = raw.trim();
        if (!line) { flush(); continue; }
        if (topicSet.has(line) || topicSet.has(line.replace(/^[\d.\s]+/, ''))) { flush(); topic = line.replace(/^[\d.\s]+/, ''); kb.topics.add(topic); continue; }
        const wc = line.split(/\s+/).length;
        if (wc <= 30 && (/^[^:]{2,50}:\s+\S/.test(line) || /^[^-]{2,50}\s-\s\S/.test(line))) { flush(); addSentence(line, topic, mat.name, true); continue; }
        para.push(line);
      }
      flush();
      kb.topics.add(topic);
    }
    function addSentence(s, topic, source, isLine) {
      s = s.trim();
      const wc = s.split(/\s+/).length;
      if (wc < (isLine ? 3 : 5) || wc > 60) return;
      if (!/[a-z]/i.test(s)) return;
      kb.sentences.push({ text: s, topic, source, idx: kb.sentences.length });
    }
    kb.fullNorm = norm(kb.sentences.map((s) => s.text).join(' '));

    // ---- definitions ----
    const patterns = [
      { re: /^(?:an?\s+|the\s+)?([A-Za-z][\w'()\- ]{1,45}?)\s*(?::|\s-\s)\s*(.{12,})$/i, t: 1, d: 2 },
      { re: /^(?:an?\s+|the\s+)?([A-Za-z][\w'()\- ]{1,45}?)\s+(?:is|are)\s+(?:defined as|known as|described as)\s+(.{10,})$/i, t: 1, d: 2 },
      { re: /^(?:an?\s+|the\s+)?([A-Za-z][\w'()\- ]{1,45}?)\s+(?:refers? to|means|describes|denotes|represents)\s+(.{10,})$/i, t: 1, d: 2 },
      { re: /^(?:an?\s+|the\s+)?([A-Za-z][\w'()\- ]{1,40}?)\s+(?:is|are|was|were)\s+((?:an?|the|one of the)\s+.{10,})$/i, t: 1, d: 2 },
      { re: /^(.{12,}?)\s+(?:is|are)\s+(?:called|known as|termed)\s+(?:an?\s+|the\s+)?([A-Za-z][\w'\- ]{1,40}?)[.]?$/i, t: 2, d: 1 }
    ];
    const seenTerms = new Set();
    for (const s of kb.sentences) {
      for (const p of patterns) {
        const m = s.text.match(p.re);
        if (!m) continue;
        let term = m[p.t].trim().replace(/^(?:an?|the)\s+/i, ''), def = m[p.d].trim();
        const tw = term.split(/\s+/).length;
        if (tw > 5 || term.length < 3 || BAD_TERM_START.test(term) || /\d{3,}/.test(term)) continue;
        if (def.split(/\s+/).length < 3) continue;
        const key = norm(term);
        if (seenTerms.has(key) || STOP.has(key)) continue;
        seenTerms.add(key);
        kb.definitions.push({ term: term.replace(/[.:]$/, ''), def: def.replace(/\.$/, ''), sentence: s });
        break;
      }
    }

    // ---- key terms (definition terms first, then frequent content words / bigrams) ----
    const freq = new Map();
    for (const s of kb.sentences) {
      const words = norm(s.text).split(' ');
      for (let i = 0; i < words.length; i++) {
        const w = words[i];
        if (w.length > 3 && !STOP.has(w) && !/^\d+$/.test(w)) freq.set(w, (freq.get(w) || 0) + 1);
        const w2 = words[i + 1];
        if (w2 && w.length > 2 && w2.length > 2 && !STOP.has(w) && !STOP.has(w2)) { const bg = w + ' ' + w2; freq.set(bg, (freq.get(bg) || 0) + 1.6); }
      }
    }
    const termList = kb.definitions.map((d) => ({ term: d.term, score: 100 }));
    const ranked = Array.from(freq.entries()).filter(([w, c]) => c >= 2).sort((a, b) => b[1] * Math.log(2 + b[0].length) - a[1] * Math.log(2 + a[0].length));
    for (const [w, c] of ranked) {
      if (termList.length >= 80) break;
      if (termList.some((t) => norm(t.term).includes(w) || w.includes(norm(t.term)))) continue;
      termList.push({ term: w, score: c });
    }
    kb.terms = termList;
    kb.topics = Array.from(kb.topics);
    return kb;
  };

  // ============ LOCAL GENERATOR ============
  let qid = 0;
  function make(type, format, fields) { return Object.assign({ id: 'q' + (qid++) + '_' + type, type, format, generator: 'local' }, fields); }

  function pickDistractors(correct, pool, n) {
    const c = norm(correct);
    const out = [];
    for (const p of U.shuffle(pool.slice())) {
      const pn = norm(p);
      if (!pn || pn === c || pn.includes(c) || c.includes(pn) || out.some((o) => norm(o) === pn)) continue;
      out.push(p);
      if (out.length >= n) break;
    }
    return out;
  }

  // Find a whole-word occurrence of a term inside a sentence (case-insensitive).
  function findTerm(sentence, term) {
    const esc = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = sentence.match(new RegExp('\\b' + esc + '\\b', 'i'));
    return m ? { index: m.index, text: m[0] } : null;
  }

  Q.generateLocal = function (kb, opts = {}) {
    const out = [];
    const diff = opts.difficulty || 'normal';
    const defTerms = kb.definitions.map((d) => d.term);
    const defDefs = kb.definitions.map((d) => trimDef(d.def, 110));
    const allTerms = kb.terms.map((t) => t.term);
    const termPool = defTerms.length >= 4 ? defTerms.concat(allTerms.slice(0, 20)) : allTerms;

    // 1. Definitions → "what is X" (MCQ or short) and "which term is described as" (MCQ or short)
    for (const d of kb.definitions) {
      const base = { topic: d.sentence.topic, source: d.sentence.text, difficulty: diff };
      const defShort = trimDef(d.def, 110);
      const dd = pickDistractors(defShort, defDefs, 3);
      if (dd.length === 3) out.push(make('definition', 'mcq', Object.assign({}, base, { question: 'In your notes, what is "' + d.term + '"?', options: U.shuffle([defShort].concat(dd)), answer: defShort, explanation: cap(d.term) + ' — ' + trimDef(d.def, 200) + '.' })));
      out.push(make('definition', 'short', Object.assign({}, base, { question: 'Define "' + d.term + '", as your notes do.', answer: trimDef(d.def, 200), explanation: 'Your notes: "' + d.sentence.text + '"' })));
      const td = pickDistractors(d.term, termPool, 3);
      const masked = trimDef(d.def, 150);
      if (td.length === 3) out.push(make('term', 'mcq', Object.assign({}, base, { question: 'Which term is this? "' + cap(masked) + '"', options: U.shuffle([d.term].concat(td)), answer: d.term, explanation: 'That describes ' + d.term + '.' })));
      out.push(make('term', 'short', Object.assign({}, base, { question: 'Name the term: "' + cap(masked) + '"', answer: d.term, explanation: 'That describes ' + d.term + '.' })));
    }

    // 2. Cloze (fill in the blank) from sentences that contain a key term
    const keyTerms = kb.terms.slice(0, 50);
    for (const s of kb.sentences) {
      for (const t of keyTerms) {
        const hit = findTerm(s.text, t.term);
        if (!hit || hit.index < 2 && s.text.length < 40) continue;
        const blanked = s.text.slice(0, hit.index) + '_____' + s.text.slice(hit.index + hit.text.length);
        if (blanked.replace('_____', '').trim().split(/\s+/).length < 5) continue;
        const base = { topic: s.topic, source: s.text, difficulty: diff, answer: hit.text, explanation: 'Full line: "' + s.text + '"' };
        const dist = pickDistractors(hit.text, termPool, 3);
        if (dist.length === 3) out.push(make('cloze', 'mcq', Object.assign({}, base, { question: 'Fill the gap: "' + blanked + '"', options: U.shuffle([hit.text].concat(dist)) })));
        out.push(make('cloze', 'short', Object.assign({}, base, { question: 'Fill the gap: "' + blanked + '"' })));
        break; // one cloze per sentence
      }
    }

    // 3. True / false: original statement, or one with a key term swapped for another
    for (const s of kb.sentences) {
      if (s.text.length > 220) continue;
      const present = keyTerms.filter((t) => findTerm(s.text, t.term));
      if (!present.length) continue;
      const t = U.choice(present);
      const base = { topic: s.topic, source: s.text, difficulty: diff };
      if (U.chance(0.5)) {
        out.push(make('truefalse', 'tf', Object.assign({}, base, { question: 'True or false? "' + s.text + '"', options: ['True', 'False'], answer: 'True', explanation: 'True — this is exactly what your notes say.' })));
      } else {
        const swap = pickDistractors(t.term, keyTerms.map((k) => k.term).filter((k) => !findTerm(s.text, k)), 1)[0];
        if (!swap) continue;
        const hit = findTerm(s.text, t.term);
        const falseText = s.text.slice(0, hit.index) + swap + s.text.slice(hit.index + hit.text.length);
        out.push(make('truefalse', 'tf', Object.assign({}, base, { question: 'True or false? "' + falseText + '"', options: ['True', 'False'], answer: 'False', explanation: 'False — your notes say "' + hit.text + '", not "' + swap + '": "' + s.text + '"' })));
      }
    }

    // 4. Relationships: which concept appears alongside X in the notes?
    const co = new Map();
    for (const s of kb.sentences) {
      const present = keyTerms.filter((t) => findTerm(s.text, t.term)).map((t) => t.term);
      for (const a of present) for (const b of present) if (a !== b && norm(a) !== norm(b) && !norm(a).includes(norm(b)) && !norm(b).includes(norm(a))) {
        if (!co.has(a)) co.set(a, new Map());
        if (!co.get(a).has(b)) co.get(a).set(b, s);
      }
    }
    for (const [a, partners] of co) {
      const [[b, s]] = Array.from(partners.entries());
      const never = keyTerms.map((t) => t.term).filter((t) => t !== a && !partners.has(t));
      const dist = pickDistractors(b, never, 3);
      if (dist.length < 3) continue;
      out.push(make('relationship', 'mcq', { topic: s.topic, source: s.text, difficulty: diff, question: 'In your notes, which concept is discussed together with "' + a + '"?', options: U.shuffle([b].concat(dist)), answer: b, explanation: 'They appear together: "' + s.text + '"' }));
    }
    return out;
  };

  // ============ EVALUATION ============
  Q.evaluate = function (q, answer, difficulty = 'normal') {
    const a = String(answer || '').trim();
    if (!a) return { correct: false, score: 0 };
    if (q.format === 'tf') {
      const n = norm(a);
      const saysTrue = /\b(true|yes|correct|right|yeah|yep|t)\b/.test(n), saysFalse = /\b(false|no|wrong|incorrect|nope|f)\b/.test(n);
      if (saysTrue === saysFalse) return { correct: false, score: 0 };
      return { correct: (saysTrue ? 'True' : 'False') === q.answer, score: 1 };
    }
    if (q.format === 'mcq') {
      const n = norm(a);
      let idx = -1;
      const letter = n.match(/^(?:option\s+)?([abcd])$/) || n.match(/^(?:option|answer|letter)\s+([abcd])\b/);
      const num = n.match(/^(?:option\s+|number\s+)?([1-4]|one|two|three|four|first|second|third|fourth|last)$/);
      if (letter) idx = 'abcd'.indexOf(letter[1]);
      else if (num) idx = { 1: 0, 2: 1, 3: 2, 4: 3, one: 0, two: 1, three: 2, four: 3, first: 0, second: 1, third: 2, fourth: 3, last: q.options.length - 1 }[num[1]];
      else {
        let best = 0;
        q.options.forEach((o, i) => { const sc = Math.max(similarity(o, a), overlapScore(o, a)); if (sc > best) { best = sc; idx = i; } });
        if (best < 0.55) idx = -1;
      }
      return { correct: idx >= 0 && q.options[idx] === q.answer, score: idx >= 0 ? 1 : 0, chosen: idx };
    }
    // short answer
    const thr = { easy: 0.68, normal: 0.78, hard: 0.85 }[difficulty] || 0.78;
    const ans = q.answer;
    if (ans.split(/\s+/).length <= 5) { // a term
      const na = norm(a), nq = norm(ans);
      const sim = similarity(na, nq);
      const contains = nq.length >= 4 && (na.includes(nq) || (nq.includes(na) && na.length >= nq.length * 0.6));
      return { correct: sim >= thr || contains, score: Math.max(sim, contains ? 1 : 0) };
    }
    const sc = overlapScore(ans, a);
    const need = { easy: 0.3, normal: 0.4, hard: 0.52 }[difficulty] || 0.4;
    return { correct: sc >= need, score: sc };
  };
  function overlapScore(reference, answer) {
    const ref = Array.from(new Set(contentWords(reference))), got = new Set(contentWords(answer));
    if (!ref.length) return 0;
    const hit = ref.filter((w) => got.has(w) || Array.from(got).some((g) => g.length > 4 && (g.startsWith(w) || w.startsWith(g)))).length;
    if (ref.length >= 3 && hit < 2) return hit / ref.length * 0.5;
    return hit / ref.length;
  }

  // ============ PROVIDERS ============
  S.QuestionProviders = {
    local: {
      id: 'local', label: 'Local generator (offline)',
      covers: ['definition', 'term recall', 'fill-the-gap', 'true/false', 'relationship'],
      available: () => true,
      generate: async (kb, opts) => Q.generateLocal(kb, opts)
    },
    remote: {
      id: 'remote', label: 'AI endpoint',
      available: () => !!(S.Save && S.Save.settings.aiEndpoint),
      // Contract: POST JSON { material, topic, difficulty, count, types } → { questions: [...] }
      generate: async (kb, opts) => {
        const url = S.Save.settings.aiEndpoint;
        const material = kb.sentences.map((s) => s.text).join('\n').slice(0, 60000);
        const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 30000);
        try {
          const res = await fetch(url, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl.signal,
            body: JSON.stringify({ material, topic: opts.topic || 'all', difficulty: opts.difficulty, count: 30, types: ['mcq', 'short', 'tf', 'conceptual', 'application', 'relationship'] })
          });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const data = await res.json();
          const list = Array.isArray(data) ? data : data.questions || [];
          const verified = [];
          for (const r of list) {
            if (!r || !r.question || !r.answer || !r.source) continue;
            const src = norm(r.source);
            if (src.length < 15 || !kb.fullNorm.includes(src.slice(0, Math.min(src.length, 160)))) continue; // grounding check
            const format = r.format || (r.options && r.options.length === 2 && /true/i.test(r.options[0]) ? 'tf' : r.options && r.options.length ? 'mcq' : 'short');
            if (format === 'mcq' && !r.options.includes(r.answer)) continue;
            verified.push(Object.assign({ id: 'ai' + (qid++), type: r.type || 'ai', format, explanation: r.explanation || '', topic: r.topic || opts.topic || 'General', difficulty: r.difficulty || opts.difficulty, generator: 'remote' }, r, { format }));
          }
          return verified;
        } finally { clearTimeout(to); }
      }
    }
  };

  // ============ QUESTION BANK (per game session) ============
  Q.createBank = async function (materials, opts) {
    const kb = Q.buildKnowledge(materials);
    let questions = await S.QuestionProviders.local.generate(kb, opts);
    const notes = [];
    if (S.QuestionProviders.remote.available()) {
      try {
        const ai = await S.QuestionProviders.remote.generate(kb, opts);
        if (ai.length) { questions = ai.concat(questions); notes.push(ai.length + ' AI questions verified against your notes.'); }
        else notes.push('AI endpoint returned no questions that could be verified against your notes; using the local generator.');
      } catch (e) { notes.push('AI endpoint unreachable (' + e.message + '); using the local generator.'); }
    }
    return new Bank(kb, questions, opts, notes);
  };

  class Bank {
    constructor(kb, questions, opts, notes) {
      this.kb = kb; this.opts = opts; this.notes = notes || [];
      this.all = questions;
      this.history = new Map(); // id -> {asked, correct}
      this.recentSources = [];
    }
    get size() { return this.pool().length; }
    pool() {
      const t = this.opts.topic;
      let p = t && t !== 'all' ? this.all.filter((q) => q.topic === t) : this.all;
      if (!p.length) p = this.all;
      return p;
    }
    // Weighted pick: prefers unseen and previously-missed questions; format mix by difficulty.
    next() {
      const pool = this.pool();
      if (!pool.length) return null;
      const d = this.opts.difficulty || 'normal';
      const fw = { easy: { mcq: 3, tf: 3, short: 0.4 }, normal: { mcq: 2, tf: 1.2, short: 1.4 }, hard: { mcq: 0.8, tf: 0.4, short: 3 } }[d];
      let total = 0;
      const weights = pool.map((q) => {
        const h = this.history.get(q.id);
        let w = fw[q.format] || 1;
        if (q.generator === 'remote') w *= 1.5;
        if (!h) w *= 3; else if (h.correct < h.asked) w *= 2; else w *= 0.15;
        if (this.recentSources.includes(q.source)) w *= 0.05;
        total += w; return w;
      });
      let r = Math.random() * total;
      for (let i = 0; i < pool.length; i++) { r -= weights[i]; if (r <= 0) return this.mark(pool[i]); }
      return this.mark(pool[pool.length - 1]);
    }
    mark(q) { this.recentSources.push(q.source); if (this.recentSources.length > 6) this.recentSources.shift(); return q; }
    record(q, correct) {
      const h = this.history.get(q.id) || { asked: 0, correct: 0 };
      h.asked++; if (correct) h.correct++;
      this.history.set(q.id, h);
    }
    countsByType() {
      const c = {}; for (const q of this.all) c[q.type] = (c[q.type] || 0) + 1; return c;
    }
  }
})(window.SOD);
