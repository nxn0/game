/* ui.js — DOM screens: main menu, new-game setup, study materials, settings, credits,
   pause, game over, victory, transitions, fatal errors. */
'use strict';
(function (S) {
  const U = S.util, $ = (id) => document.getElementById(id);
  const SCREENS = ['menu', 'setup', 'materials', 'settings', 'credits', 'pause', 'gameover', 'victory'];

  const UI = S.UI = { stack: [], materials: [], selected: new Set(), setup: null };

  // ---------------- navigation ----------------
  UI.show = function (id, push = true) {
    const cur = SCREENS.find((s) => !$(s).classList.contains('hidden'));
    if (push && cur && cur !== id) UI.stack.push(cur);
    SCREENS.forEach((s) => $(s).classList.toggle('hidden', s !== id));
    S.Audio.ui('select');
    if (id === 'menu') UI.refreshMenu();
    if (id === 'setup') UI.refreshSetup();
    if (id === 'materials') UI.refreshMaterials();
    if (id === 'settings') UI.refreshSettings();
    if (id === 'credits') S.Sprites.mountCSSPixelArt($('credits-art'), S.Sprites.raw.EXAMINER, 4);
  };
  UI.back = function () {
    const prev = UI.stack.pop();
    if (prev) UI.show(prev, false); else UI.showMenu();
    S.Audio.ui('back');
  };
  UI.hideAll = function () { SCREENS.forEach((s) => $(s).classList.add('hidden')); UI.stack = []; };
  UI.showMenu = function () { UI.stack = []; UI.show('menu', false); };
  UI.showPause = function () {
    UI.stack = []; UI.show('pause', false);
    const g = S.Engine.game;
    $('pause-stats').textContent = 'Time ' + U.formatTime(g.playTime) + ' · Questions ' + g.stats.correct + '/' + g.stats.asked + ' correct · ' + (g.currentRoomName || '');
  };
  UI.subscreenOpen = () => !$('settings').classList.contains('hidden');

  // ---------------- menu ----------------
  UI.refreshMenu = function () {
    $('btn-continue').disabled = !S.Save.hasGame();
    const st = S.Save.stats;
    $('menu-stats').textContent = st.answered
      ? 'Answered ' + st.answered + ' · ' + Math.round(100 * st.correct / st.answered) + '% correct · escaped ' + (st.escapes || 0) + '×'
      : 'No exams sat yet.';
  };

  // ---------------- materials ----------------
  UI.loadMaterials = async function () {
    const stored = await S.Save.getMaterials();
    UI.materials = [S.SAMPLE_MATERIAL].concat(stored.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)));
    return UI.materials;
  };

  UI.resolveMaterials = async function (ids) {
    await UI.loadMaterials();
    const warnings = [];
    let list = UI.materials.filter((m) => (ids || []).includes(m.id));
    if ((ids || []).length && list.length < ids.length) warnings.push('Some saved study material is no longer in your library; continuing with what remains.');
    if (!list.length) { list = [S.SAMPLE_MATERIAL]; if ((ids || []).length) warnings.push('Using the SAMPLE notes (your material was not found).'); }
    return { list, warnings };
  };

  UI.refreshMaterials = async function () {
    await UI.loadMaterials();
    $('ocr-status').textContent = 'Images: ' + S.OCR.describe();
    $('generator-info').textContent = 'Generator: ' + (S.QuestionProviders.remote.available() ? 'AI endpoint configured (falls back to local) + ' : '') + 'local offline generator — definitions, term recall, fill-the-gap, true/false and concept relationships, all taken from your text. Open-ended application questions need the optional AI endpoint.';
    const ul = $('material-list');
    ul.innerHTML = UI.materials.map((m) => {
      const words = m.words || m.text.split(/\s+/).length;
      return '<li data-id="' + m.id + '"><button class="mat-name">' + U.escapeHTML(m.name) + '</button><span class="tiny">' +
        (m.sample ? 'built-in sample · ' : '') + words + ' words · ' + (m.topics || []).length + ' topics</span>' +
        (m.sample ? '' : '<button class="btn tiny-btn" data-del="' + m.id + '">Delete</button>') + '</li>';
    }).join('');
    if (!UI.previewId || !UI.materials.find((m) => m.id === UI.previewId)) UI.previewId = UI.materials[UI.materials.length > 1 ? 1 : 0].id;
    UI.preview(UI.previewId);
  };

  UI.preview = function (id) {
    const m = UI.materials.find((x) => x.id === id); if (!m) return;
    UI.previewId = id;
    document.querySelectorAll('#material-list li').forEach((li) => li.classList.toggle('sel', li.dataset.id === id));
    $('preview-name').textContent = '— ' + m.name;
    const kb = S.Questions.buildKnowledge([m]);
    const qs = S.Questions.generateLocal(kb, { difficulty: 'normal' });
    const byType = {}; qs.forEach((q) => { byType[q.type] = (byType[q.type] || 0) + 1; });
    $('preview-stats').textContent = (m.text.split(/\s+/).length) + ' words · ' + kb.sentences.length + ' usable sentences · ' + kb.definitions.length + ' definitions detected · ' + qs.length + ' questions (' + Object.entries(byType).map(([k, v]) => k + ' ' + v).join(', ') + ')' + (m.warnings && m.warnings.length ? ' · ⚠ ' + m.warnings.join(' ') : '') + (kb.topics.length ? ' · topics: ' + kb.topics.slice(0, 8).join(', ') : '');
    $('preview-text').textContent = m.text.slice(0, 6000) + (m.text.length > 6000 ? '\n\n[… ' + (m.text.length - 6000) + ' more characters]' : '');
    const sample = U.shuffle(qs.slice()).slice(0, 5);
    $('preview-questions').innerHTML = sample.length ? sample.map((q) =>
      '<div class="pq"><div class="pq-q">' + U.escapeHTML(q.question) + '</div>' +
      (q.options ? '<div class="tiny">' + q.options.map((o, i) => (q.format === 'tf' ? '' : 'ABCD'[i] + ') ') + U.escapeHTML(o)).join(' · ') + '</div>' : '') +
      '<div class="pq-a">→ ' + U.escapeHTML(q.answer) + '</div></div>').join('')
      : '<p class="tiny">No questions could be generated. The text needs full sentences or "term: definition" lines.</p>';
  };

  UI.handleFiles = async function (files) {
    const log = $('upload-log');
    for (const file of files) {
      const line = document.createElement('div');
      line.textContent = 'Reading ' + file.name + '…';
      log.prepend(line);
      if (file.size > 40 * 1024 * 1024) { line.textContent = '✗ ' + file.name + ': too large (max 40 MB).'; line.className = 'err'; continue; }
      const r = await S.DocParser.parseFile(file);
      if (!r.ok) { line.textContent = '✗ ' + (r.error || 'Could not extract text.'); line.className = 'err'; continue; }
      const mat = { id: 'mat-' + U.uid(), name: file.name, kind: r.kind, text: r.text, topics: r.topics, words: r.text.split(/\s+/).length, warnings: r.warnings, addedAt: Date.now() };
      await S.Save.putMaterial(mat);
      line.textContent = '✓ ' + file.name + ': ' + mat.words + ' words extracted' + (r.warnings.length ? ' (' + r.warnings.join(' ') + ')' : '') + (S.Save.idbAvailable ? '' : ' — browser storage blocked: kept for this session only.');
      line.className = 'ok';
      UI.previewId = mat.id;
      UI.selected.add(mat.id);
    }
    UI.refreshMaterials();
  };

  // ---------------- setup ----------------
  UI.refreshSetup = async function () {
    await UI.loadMaterials();
    const st = S.Save.settings;
    if (!UI.selected.size) UI.selected.add(UI.materials.length > 1 ? UI.materials[1].id : S.SAMPLE_MATERIAL.id);
    for (const id of Array.from(UI.selected)) if (!UI.materials.find((m) => m.id === id)) UI.selected.delete(id);
    if (!UI.selected.size) UI.selected.add(S.SAMPLE_MATERIAL.id);
    $('setup-materials').innerHTML = UI.materials.map((m) =>
      '<li><label class="chk"><input type="checkbox" value="' + m.id + '"' + (UI.selected.has(m.id) ? ' checked' : '') + '> ' + U.escapeHTML(m.name) + '</label></li>').join('');
    UI.setSeg('setup-survival', st.survival); UI.setSeg('setup-qdiff', st.questionDifficulty);
    $('setup-skip').value = st.skipPenalty;
    UI.refreshTopics();
  };

  UI.refreshTopics = function () {
    const mats = UI.materials.filter((m) => UI.selected.has(m.id));
    const kb = S.Questions.buildKnowledge(mats);
    const sel = $('setup-topic'), prev = sel.value;
    sel.innerHTML = '<option value="all">All topics</option>' + kb.topics.map((t) => '<option>' + U.escapeHTML(t) + '</option>').join('');
    if (Array.from(sel.options).some((o) => o.value === prev)) sel.value = prev;
    UI.refreshBankPreview(kb);
  };

  UI.refreshBankPreview = function (kb) {
    if (!kb) kb = S.Questions.buildKnowledge(UI.materials.filter((m) => UI.selected.has(m.id)));
    const topic = $('setup-topic').value;
    let qs = S.Questions.generateLocal(kb, { difficulty: S.Save.settings.questionDifficulty });
    if (topic !== 'all') { const t = qs.filter((q) => q.topic === topic); if (t.length) qs = t; }
    const by = {}; qs.forEach((q) => { by[q.type] = (by[q.type] || 0) + 1; });
    $('setup-bank').innerHTML = qs.length
      ? '<b>' + qs.length + '</b> questions grounded in your notes<br><span class="tiny">' + Object.entries(by).map(([k, v]) => k + ': ' + v).join(' · ') + '</span>' + (S.QuestionProviders.remote.available() ? '<br><span class="tiny">+ AI endpoint questions (verified) at start</span>' : '')
      : '<span class="err">No questions can be generated from this selection. Choose other material.</span>';
    $('btn-start').disabled = !qs.length;
    const qd = { easy: 'Mostly multiple choice and true/false. Lenient on spelling.', normal: 'A mix of choices and typed answers.', hard: 'Mostly typed answers, stricter marking.' };
    $('setup-qdiff-desc').textContent = qd[S.Save.settings.questionDifficulty];
    const sd = S.DIFFICULTY[S.Save.settings.survival];
    $('setup-survival-desc').textContent = {
      easy: 'Slow, half-deaf Examiner. Plenty of batteries. Long escape windows.',
      normal: 'Balanced. It hears running. It remembers.',
      hard: 'Sharper senses, fewer supplies, shorter escapes.',
      nightmare: 'It wakes almost immediately and checks lockers. Very few supplies.'
    }[S.Save.settings.survival] + ' (' + sd.answerTime + 's to answer, stun ' + sd.stunTime + 's)';
  };

  UI.setSeg = function (id, v) { document.querySelectorAll('#' + id + ' button').forEach((b) => b.classList.toggle('on', b.dataset.v === v)); };

  UI.collectSetup = function () {
    const st = S.Save.settings;
    return {
      survival: st.survival, questionDifficulty: st.questionDifficulty, topic: $('setup-topic').value,
      materialIds: Array.from(UI.selected)
    };
  };

  // ---------------- settings ----------------
  UI.refreshSettings = function () {
    const st = S.Save.settings;
    document.querySelectorAll('[data-set]').forEach((el) => {
      const k = el.dataset.set;
      if (el.type === 'checkbox') el.checked = !!st[k]; else el.value = st[k];
    });
    $('voice-support').textContent = 'Speech synthesis: ' + (S.Voice.ttsSupported ? 'available' : 'not supported (text only)') + ' · Speech recognition: ' + (S.Voice.sttSupported ? 'available' : 'not supported in this browser (type answers)') + '.';
  };

  // ---------------- end screens ----------------
  function statsHTML(g) {
    const s = g.stats;
    const acc = s.asked ? Math.round(100 * s.correct / s.asked) : 0;
    let html = '<table><tr><td>Time</td><td>' + U.formatTime(g.playTime) + '</td></tr>' +
      '<tr><td>Questions</td><td>' + s.correct + ' correct / ' + s.wrong + ' wrong / ' + s.skipped + ' skipped (' + acc + '%)</td></tr>' +
      '<tr><td>Items found</td><td>' + s.items + '</td></tr></table>';
    const topics = Object.entries(s.topics);
    if (topics.length) html += '<h3>By topic</h3><table>' + topics.map(([t, v]) => '<tr><td>' + U.escapeHTML(t) + '</td><td>' + v.correct + '/' + v.asked + '</td></tr>').join('') + '</table>';
    const weak = topics.filter(([, v]) => v.correct < v.asked).map(([t]) => t);
    if (weak.length) html += '<p class="tiny">Revise: ' + weak.map(U.escapeHTML).join(', ') + '</p>';
    return html;
  }
  UI.showGameOver = function (g) {
    setTimeout(() => {
      UI.stack = []; UI.show('gameover', false);
      S.Sprites.mountCSSPixelArt($('gameover-art'), S.Sprites.raw.EXAMINER.slice(0, 12), 6);
      $('gameover-stats').innerHTML = statsHTML(g);
      $('btn-retry').disabled = !S.Save.hasGame();
    }, 900);
  };
  UI.showVictory = function (g) { UI.stack = []; UI.show('victory', false); $('victory-stats').innerHTML = statsHTML(g); };

  UI.transition = function (mid) {
    const el = $('transition');
    el.classList.remove('hidden'); el.classList.remove('out'); el.classList.add('in');
    setTimeout(() => { mid(); el.classList.remove('in'); el.classList.add('out'); setTimeout(() => el.classList.add('hidden'), 450); }, 450);
  };

  UI.fatal = function (err) {
    if (UI._fatalShown) return; UI._fatalShown = true;
    $('fatal-msg').textContent = String(err && err.stack || err);
    $('fatal').classList.remove('hidden');
  };

  // ---------------- wiring ----------------
  UI.init = function () {
    document.body.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || b.disabled) return;
      const act = b.dataset.act;
      S.Audio.init();
      switch (act) {
        case 'new': UI.show('setup'); break;
        case 'continue': {
          const data = S.Save.loadGame();
          if (data) await S.Engine.startGame(data.setup, data);
          break;
        }
        case 'materials': UI.show('materials'); break;
        case 'settings': UI.show('settings'); break;
        case 'credits': UI.show('credits'); break;
        case 'back': UI.back(); break;
        case 'resume': S.Engine.resume(); break;
        case 'save': S.Engine.game && S.Engine.game.save(false); S.Engine.resume(); break;
        case 'quit': S.Engine.quitToMenu(); break;
        case 'menu': S.Engine.game = null; S.Engine.mode = 'menu'; S.Audio.stopAll(); document.body.classList.remove('in-game'); UI.showMenu(); break;
        case 'retry': { const data = S.Save.loadGame(); if (data) await S.Engine.startGame(data.setup, data); break; }
      }
    });

    // keyboard navigation for main menu
    document.addEventListener('keydown', (e) => {
      if (S.Engine.mode !== 'menu' || $('menu').classList.contains('hidden')) return;
      const btns = Array.from(document.querySelectorAll('#menu .menu-btn:not([disabled])'));
      const i = btns.indexOf(document.activeElement);
      if (e.code === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); btns[(i + 1) % btns.length].focus(); S.Audio.ui('move'); }
      if (e.code === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); S.Audio.ui('move'); }
    });
    document.addEventListener('keydown', (e) => { if (e.code === 'Escape' && UI.stack.length && S.Engine.mode === 'menu') UI.back(); });
    document.addEventListener('keydown', (e) => { if (e.code === 'Escape' && S.Engine.game && S.Engine.game.state === 'paused' && UI.subscreenOpen()) { e.stopPropagation(); UI.back(); } });

    // setup
    $('setup-materials').addEventListener('change', (e) => {
      if (e.target.checked) UI.selected.add(e.target.value); else UI.selected.delete(e.target.value);
      UI.refreshTopics();
    });
    $('setup-topic').addEventListener('change', () => UI.refreshBankPreview());
    $('setup-survival').addEventListener('click', (e) => { const v = e.target.dataset.v; if (!v) return; S.Save.settings.survival = v; S.Save.saveSettings(); UI.setSeg('setup-survival', v); UI.refreshBankPreview(); S.Audio.ui('move'); });
    $('setup-qdiff').addEventListener('click', (e) => { const v = e.target.dataset.v; if (!v) return; S.Save.settings.questionDifficulty = v; S.Save.saveSettings(); UI.setSeg('setup-qdiff', v); UI.refreshBankPreview(); S.Audio.ui('move'); });
    $('setup-skip').addEventListener('change', (e) => { S.Save.settings.skipPenalty = e.target.value; S.Save.saveSettings(); });
    $('btn-start').addEventListener('click', async () => {
      if (!UI.selected.size) return;
      if (S.Save.hasGame() && !confirm('Starting a new game will overwrite your saved progress. Continue?')) return;
      $('btn-start').disabled = true; $('btn-start').textContent = 'Preparing questions…';
      try { await S.Engine.startGame(UI.collectSetup(), null); }
      finally { $('btn-start').disabled = false; $('btn-start').textContent = 'Enter the building'; }
    });

    // materials
    $('file-input').addEventListener('change', (e) => { UI.handleFiles(Array.from(e.target.files)); e.target.value = ''; });
    const dz = $('dropzone');
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('over'));
    dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('over'); UI.handleFiles(Array.from(e.dataTransfer.files)); });
    $('btn-paste').addEventListener('click', async () => {
      const text = S.DocParser.normalize($('paste-text').value);
      const name = $('paste-name').value.trim() || 'Pasted notes ' + new Date().toLocaleDateString();
      if (text.split(/\s+/).length < 30) { alert('Please paste at least 30 words of notes.'); return; }
      const r = S.DocParser.cleanMarkdown(text);
      const mat = { id: 'mat-' + U.uid(), name, kind: 'paste', text: S.DocParser.normalize(r.text), topics: r.topics.length ? r.topics : S.DocParser.guessHeadings(text), words: text.split(/\s+/).length, warnings: [], addedAt: Date.now() };
      await S.Save.putMaterial(mat);
      $('paste-text').value = ''; $('paste-name').value = '';
      UI.previewId = mat.id; UI.selected.add(mat.id);
      UI.refreshMaterials();
    });
    $('material-list').addEventListener('click', async (e) => {
      const del = e.target.closest('[data-del]');
      if (del) { if (confirm('Delete this material?')) { await S.Save.deleteMaterial(del.dataset.del); UI.selected.delete(del.dataset.del); UI.refreshMaterials(); } return; }
      const li = e.target.closest('li[data-id]');
      if (li) UI.preview(li.dataset.id);
    });

    // settings
    document.querySelectorAll('[data-set]').forEach((el) => {
      el.addEventListener('input', () => {
        const k = el.dataset.set;
        S.Save.settings[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? parseFloat(el.value) : el.value.trim();
        S.Save.saveSettings();
        S.Audio.applySettings(S.Save.settings);
        document.body.classList.toggle('no-crt', !S.Save.settings.crt);
      });
    });
    $('btn-reset-settings').addEventListener('click', () => { S.Save.resetSettings(); S.Audio.applySettings(S.Save.settings); UI.refreshSettings(); document.body.classList.toggle('no-crt', !S.Save.settings.crt); });
    $('btn-voice-test').addEventListener('click', () => {
      S.Audio.init();
      if (!S.Voice.ttsSupported) { $('voice-support').textContent = 'Speech synthesis is not supported in this browser.'; return; }
      S.Voice.speak('Pencils down. What is the powerhouse of the cell?');
    });

    // first click anywhere unlocks audio (browser autoplay policy)
    const unlock = () => { S.Audio.init(); document.removeEventListener('pointerdown', unlock); document.removeEventListener('keydown', unlock); };
    document.addEventListener('pointerdown', unlock); document.addEventListener('keydown', unlock);
    document.body.classList.toggle('no-crt', !S.Save.settings.crt);
  };
})(window.SOD);
