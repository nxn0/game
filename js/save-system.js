/* save-system.js — persistence.
   localStorage: settings, game progress, question statistics, material metadata (small).
   IndexedDB:    full extracted text of uploaded study materials (can be large). */
'use strict';
(function (S) {
  const KEYS = { settings: 'sod.settings.v1', save: 'sod.save.v1', stats: 'sod.stats.v1' };
  const DEFAULT_SETTINGS = {
    master: 0.8, music: 0.7, sfx: 0.9, mute: false,
    voice: true, voiceRate: 0.78, voicePitch: 0.2,
    crt: true, shake: true, distortion: true,
    survival: 'normal', questionDifficulty: 'normal', skipPenalty: 'battery',
    aiEndpoint: ''
  };

  function readJSON(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function writeJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { console.warn('localStorage write failed', e); return false; }
  }

  const Save = S.Save = {
    settings: Object.assign({}, DEFAULT_SETTINGS, readJSON(KEYS.settings, {})),
    saveSettings() { writeJSON(KEYS.settings, Save.settings); },
    resetSettings() { Save.settings = Object.assign({}, DEFAULT_SETTINGS); Save.saveSettings(); },

    hasGame() { return !!readJSON(KEYS.save, null); },
    loadGame() { return readJSON(KEYS.save, null); },
    writeGame(data) { data.savedAt = Date.now(); return writeJSON(KEYS.save, data); },
    clearGame() { try { localStorage.removeItem(KEYS.save); } catch (e) { /* ignore */ } },

    // Per-topic question statistics
    stats: readJSON(KEYS.stats, { answered: 0, correct: 0, wrong: 0, skipped: 0, topics: {}, runs: 0, escapes: 0 }),
    recordAnswer(topic, result) {
      const s = Save.stats; s.answered++;
      s[result === 'correct' ? 'correct' : result === 'wrong' ? 'wrong' : 'skipped']++;
      const t = s.topics[topic] || (s.topics[topic] = { answered: 0, correct: 0 });
      t.answered++; if (result === 'correct') t.correct++;
      writeJSON(KEYS.stats, s);
    },
    saveStats() { writeJSON(KEYS.stats, Save.stats); }
  };

  // ---------------- IndexedDB for study materials ----------------
  const DB_NAME = 'study-or-die', STORE = 'materials';
  let dbPromise = null;
  function db() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('IndexedDB unavailable')); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: 'id' }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }
  function tx(mode, fn) {
    return db().then((d) => new Promise((resolve, reject) => {
      const t = d.transaction(STORE, mode); const st = t.objectStore(STORE);
      const r = fn(st);
      t.oncomplete = () => resolve(r && r.result !== undefined ? r.result : undefined);
      t.onerror = () => reject(t.error);
    }));
  }

  // In-memory fallback if IndexedDB is blocked (private mode etc.)
  const memoryStore = new Map();
  Save.idbAvailable = true;

  Save.putMaterial = function (mat) {
    return tx('readwrite', (st) => st.put(mat)).catch(() => { Save.idbAvailable = false; memoryStore.set(mat.id, mat); });
  };
  Save.getMaterials = function () {
    return tx('readonly', (st) => st.getAll()).then((r) => r || []).catch(() => { Save.idbAvailable = false; return Array.from(memoryStore.values()); });
  };
  Save.deleteMaterial = function (id) {
    memoryStore.delete(id);
    return tx('readwrite', (st) => st.delete(id)).catch(() => { });
  };
})(window.SOD);
