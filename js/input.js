/* input.js — keyboard state with edge detection. Ignores keys while typing in a form field. */
'use strict';
(function (S) {
  const down = new Set(), pressed = new Set();
  const BIND = {
    up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
    sprint: ['ShiftLeft', 'ShiftRight'], interact: ['KeyE'], flashlight: ['KeyF'], inventory: ['KeyQ'],
    pause: ['Escape'], action: ['Space'], heal: ['KeyH']
  };
  const typing = (e) => { const t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); };

  window.addEventListener('keydown', (e) => {
    if (typing(e) && e.code !== 'Escape') return;
    if (!down.has(e.code)) pressed.add(e.code);
    down.add(e.code);
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    S.Input.lastKey = e.code;
  });
  window.addEventListener('keyup', (e) => { down.delete(e.code); });
  window.addEventListener('blur', () => { down.clear(); pressed.clear(); });

  S.Input = {
    BIND,
    held(action) { return BIND[action].some((k) => down.has(k)); },
    hit(action) { return BIND[action].some((k) => pressed.has(k)); },
    consume(action) { BIND[action].forEach((k) => pressed.delete(k)); },
    endFrame() { pressed.clear(); },
    reset() { down.clear(); pressed.clear(); }
  };
})(window.SOD);
