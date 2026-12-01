/* util.js — shared namespace, palette and small math helpers. Loaded first. */
'use strict';
window.SOD = window.SOD || {};

(function (S) {
  // Restricted palette. Every pixel in the game comes from this list.
  S.PAL = {
    black: '#09090D', dblue: '#111827', navy: '#18243A', grey: '#555968',
    lgrey: '#7C7F8C', green: '#536B55', dgreen: '#33433A', white: '#C7C5B8',
    red: '#9F303B', dred: '#5A1D25', amber: '#C18B49', brown: '#6E4F2E',
    skin: '#A88F74', dgrey: '#2E3140'
  };

  // Characters used inside sprite strings → colour.
  S.SPRITE_PAL = {
    k: S.PAL.black, b: S.PAL.dblue, n: S.PAL.navy, g: S.PAL.grey, G: S.PAL.lgrey,
    f: S.PAL.green, F: S.PAL.dgreen, w: S.PAL.white, r: S.PAL.red, R: S.PAL.dred,
    a: S.PAL.amber, A: S.PAL.brown, p: S.PAL.skin, d: S.PAL.dgrey
  };

  S.TILE = 16;
  S.VIEW_W = 320;
  S.VIEW_H = 180;

  const U = S.util = {};
  U.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  U.lerp = (a, b, t) => a + (b - a) * t;
  U.dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
  U.approach = (v, target, step) => (v < target ? Math.min(v + step, target) : Math.max(v - step, target));
  U.angleDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
  U.rand = (a = 0, b = 1) => a + Math.random() * (b - a);
  U.randInt = (a, b) => Math.floor(U.rand(a, b + 1));
  U.chance = (p) => Math.random() < p;
  U.choice = (arr) => arr[Math.floor(Math.random() * arr.length)];
  U.shuffle = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };

  // Deterministic RNG so tile textures look identical every run.
  U.seeded = function (seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  U.hash2 = (x, y, s = 0) => {
    let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };

  U.makeCanvas = function (w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    return c;
  };

  U.escapeHTML = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  U.formatTime = (sec) => {
    sec = Math.floor(sec);
    const m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + String(s).padStart(2, '0');
  };

  U.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
})(window.SOD);
