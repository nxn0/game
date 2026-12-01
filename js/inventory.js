/* inventory.js — items, the inventory model, and the in-game inventory panel (Q). */
'use strict';
(function (S) {
  const ITEMS = S.ITEMS = {
    battery: { name: 'Battery', desc: 'A heavy D-cell. Restores 50% flashlight charge.', usable: true },
    medkit: { name: 'First-aid kit', desc: 'Gauze and something that stings. Restores 40 health.', usable: true },
    storage_key: { name: 'Brass key (STORAGE)', desc: 'Opens the storage room off the main hallway.', key: true },
    keycard: { name: 'Faculty access card', desc: 'Printed by the lab terminal. Opens the Security Office.', key: true },
    basement_key: { name: 'Basement key', desc: "The night guard's key. Opens the stairwell.", key: true },
    fuse: { name: '30A fuse', desc: 'Fits the breaker in the Security Office.', key: true }
  };

  class Inventory {
    constructor() { this.items = {}; this.notes = []; }
    add(id, n = 1) { this.items[id] = (this.items[id] || 0) + n; }
    has(id) { return (this.items[id] || 0) > 0; }
    count(id) { return this.items[id] || 0; }
    remove(id, n = 1) { if (!this.has(id)) return false; this.items[id] -= n; if (this.items[id] <= 0) delete this.items[id]; return true; }
    addNote(id) { if (!this.notes.includes(id)) this.notes.push(id); }
    list() { return Object.keys(this.items).map((id) => ({ id, count: this.items[id], def: ITEMS[id] })); }
    serialize() { return { items: Object.assign({}, this.items), notes: this.notes.slice() }; }
    static restore(d) { const i = new Inventory(); Object.assign(i.items, d.items || {}); i.notes = (d.notes || []).slice(); return i; }
  }
  S.Inventory = Inventory;

  // ---------------- panel ----------------
  const Panel = S.InventoryPanel = { open: false, sel: 0, tab: 'items' };
  const el = () => document.getElementById('inventory');

  Panel.show = function (game) {
    Panel.open = true; Panel.sel = 0; Panel.game = game;
    el().classList.remove('hidden');
    Panel.render();
  };
  Panel.hide = function () { Panel.open = false; el().classList.add('hidden'); };

  Panel.entries = function () {
    const g = Panel.game;
    if (Panel.tab === 'items') return g.inventory.list();
    return g.inventory.notes.map((id) => ({ id, note: S.World.NOTES[id] }));
  };

  Panel.render = function () {
    const g = Panel.game, root = el();
    const entries = Panel.entries();
    Panel.sel = S.util.clamp(Panel.sel, 0, Math.max(0, entries.length - 1));
    const rows = entries.map((e, i) => {
      const label = Panel.tab === 'items' ? e.def.name + (e.count > 1 ? ' ×' + e.count : '') : e.note.title;
      return '<li class="' + (i === Panel.sel ? 'sel' : '') + '" data-i="' + i + '">' + S.util.escapeHTML(label) + '</li>';
    }).join('') || '<li class="empty">' + (Panel.tab === 'items' ? 'Nothing. Your pockets are empty.' : 'No notes collected yet.') + '</li>';
    const cur = entries[Panel.sel];
    let detail = '';
    if (cur && Panel.tab === 'items') detail = '<p>' + S.util.escapeHTML(cur.def.desc) + '</p>' + (cur.def.usable ? '<p class="hint">[E] use</p>' : '<p class="hint">Used automatically.</p>');
    if (cur && Panel.tab === 'notes') detail = '<p class="hint">[E] read</p>';
    root.querySelector('.inv-list').innerHTML = rows;
    root.querySelector('.inv-detail').innerHTML = detail;
    root.querySelector('.inv-stats').textContent = 'HEALTH ' + Math.ceil(g.player.health) + '   LIGHT ' + Math.ceil(g.player.battery) + '%   ' + (g.currentRoomName || '');
    root.querySelectorAll('.inv-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === Panel.tab));
  };

  Panel.handleKey = function (code) {
    const entries = Panel.entries();
    if (code === 'KeyW' || code === 'ArrowUp') { Panel.sel = Math.max(0, Panel.sel - 1); S.Audio.ui('move'); }
    else if (code === 'KeyS' || code === 'ArrowDown') { Panel.sel = Math.min(entries.length - 1, Panel.sel + 1); S.Audio.ui('move'); }
    else if (code === 'KeyA' || code === 'KeyD' || code === 'ArrowLeft' || code === 'ArrowRight' || code === 'Tab') { Panel.tab = Panel.tab === 'items' ? 'notes' : 'items'; Panel.sel = 0; S.Audio.ui('move'); }
    else if (code === 'KeyE' || code === 'Enter' || code === 'Space') {
      const e = entries[Panel.sel];
      if (!e) return;
      if (Panel.tab === 'items' && e.def.usable) Panel.game.useItem(e.id);
      else if (Panel.tab === 'notes') { Panel.hide(); Panel.game.readNote(e.id, true); return; }
    } else if (code === 'KeyQ' || code === 'Escape') { Panel.game.closeInventory(); return; }
    Panel.render();
  };

  document.addEventListener('DOMContentLoaded', () => {
    const root = el();
    root.addEventListener('click', (ev) => {
      const li = ev.target.closest('li[data-i]');
      if (li) { Panel.sel = +li.dataset.i; Panel.render(); return; }
      const tab = ev.target.closest('.inv-tab');
      if (tab) { Panel.tab = tab.dataset.tab; Panel.sel = 0; Panel.render(); return; }
      if (ev.target.closest('.inv-use')) Panel.handleKey('KeyE');
      if (ev.target.closest('.inv-close')) Panel.game.closeInventory();
    });
  });
})(window.SOD);
