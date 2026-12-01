/* engine.js — the Game object (all gameplay rules) and the Engine (main loop, canvas,
   state routing between menu / play / pause / encounter). */
'use strict';
(function (S) {
  const U = S.util, T = S.TILE, W = S.World, In = S.Input;

  const OBJECTIVES = [
    { id: 'intro', text: "Read the note on the teacher's desk", done: (g) => g.inventory.notes.includes('intro') },
    { id: 'storagekey', text: 'Find the storage room key', done: (g) => g.inventory.has('storage_key') || !g.world.floors.F1.doors[4].locked },
    { id: 'fuse', text: 'Take the fuse from the storage room', done: (g) => g.inventory.has('fuse') || g.world.flags.power },
    { id: 'keycard', text: 'Get an access card from the lab terminal', done: (g) => g.inventory.has('keycard') || !g.world.floors.F1.doors[5].locked },
    { id: 'power', text: 'Restore power at the security office breaker', done: (g) => g.world.flags.power },
    { id: 'bkey', text: "Take the basement key from the guard's desk", done: (g) => g.inventory.has('basement_key') || !g.world.floors.F1.doors[7].locked },
    { id: 'down', text: 'Go down to the basement', done: (g) => g.world.flags.visitedB1 },
    { id: 'gate', text: 'Find the service gate and pull the lever', done: (g) => g.world.flags.gateOpening || g.world.flags.gateOpen },
    { id: 'survive', text: 'Survive until the gate opens', done: (g) => g.world.flags.gateOpen },
    { id: 'escape', text: 'ESCAPE THROUGH THE GATE', done: () => false }
  ];

  class Game {
    constructor(setup, bank) {
      this.setup = setup; this.bank = bank;
      this.cfg = S.DIFFICULTY[setup.survival] || S.DIFFICULTY.normal;
      this.world = W.create(setup.survival);
      for (const fid in this.world.floors) {
        const f = this.world.floors[fid];
        f.mapCanvas = S.Tiles.bake(f);
        S.Lighting.build(f);
      }
      this.floorId = 'F1'; this.floor = this.world.floors.F1;
      this.player = new S.Player(9 * T + 8, 9 * T + 10);
      this.monster = new S.Monster(47 * T + 8, 20 * T + 10, 'F1', this.cfg);
      this.director = new S.Director(this.cfg);
      this.inventory = new S.Inventory();
      this.cam = { x: 0, y: 0 };
      this.time = 0; this.playTime = 0;
      this.noises = []; this.noiseId = 0;
      this.toasts = [];
      this.state = 'play';
      this.shakeT = 0; this.shakeMag = 0; this.distortT = 0; this.flashT = 0;
      this.stats = { asked: 0, correct: 0, wrong: 0, skipped: 0, items: 0, topics: {} };
      this.currentRoom = null; this.currentRoomName = ''; this.roomT = 0;
      this.terminalLock = 0; this.listenT = 0;
      this.prompt = null;
      this.particles = Array.from({ length: 46 }, () => ({ x: Math.random() * 400, y: Math.random() * 260, vx: U.rand(-3, 3), vy: U.rand(-2, 2), a: Math.random() }));
      this.snapCamera();
    }

    // ------------------------------------------------------------ save / load
    serialize() {
      return {
        version: 1, setup: this.setup, floorId: this.floorId,
        player: this.player.serialize(), inventory: this.inventory.serialize(),
        world: W.serialize(this.world), monster: this.monster.serialize(),
        stats: this.stats, playTime: this.playTime
      };
    }
    restore(d) {
      W.restore(this.world, d.world);
      this.floorId = d.floorId; this.floor = this.world.floors[d.floorId];
      this.player = S.Player.restore(d.player);
      this.inventory = S.Inventory.restore(d.inventory);
      this.stats = Object.assign(this.stats, d.stats || {});
      this.playTime = d.playTime || 0;
      // The Examiner returns somewhere far away, briefly dormant — no unfair reload deaths.
      const p = this.player;
      const far = this.floor.navNodes.filter((n) => U.dist(n.x * T, n.y * T, p.x, p.y) > 16 * T);
      const n = far.length ? U.choice(far) : this.floor.navNodes[0];
      this.monster = new S.Monster(n.x * T + 8, n.y * T + 10, this.floorId, this.cfg);
      this.monster.dormantT = 8;
      if (this.world.flags.gateOpening && !this.world.flags.gateOpen) S.Audio.setMotor(true);
      this.snapCamera();
    }
    save(silent) {
      if (this.state === 'dead' || this.state === 'won') return;
      const ok = S.Save.writeGame(this.serialize());
      if (!silent) this.toast(ok ? 'Progress saved.' : 'Could not save (storage full or blocked).');
    }

    // ------------------------------------------------------------ helpers
    toast(text, dur = 3.2) { this.toasts.push({ text, t: dur, max: dur }); if (this.toasts.length > 3) this.toasts.shift(); }
    shake(mag, dur) { if (!S.Save.settings.shake) return; this.shakeMag = Math.max(this.shakeMag, mag); this.shakeT = Math.max(this.shakeT, dur); }
    distort(dur) { if (S.Save.settings.distortion) this.distortT = Math.max(this.distortT, dur); }
    emitNoise(x, y, r, kind) {
      this.noises.push({ id: ++this.noiseId, x, y, r, kind, t: this.time, floorId: this.floorId });
    }
    positionalSfx(x, y, fn, always) {
      const p = this.player, d = U.dist(x, y, p.x, p.y);
      let vol = Math.pow(U.clamp(1 - d / (18 * T), 0, 1), 1.4);
      if (vol < 0.02 && !always) return;
      if (always) vol = Math.max(vol, 0.18);
      fn(U.clamp((x - p.x) / (10 * T), -1, 1), vol);
    }
    surfaceAt(x, y) {
      const c = W.tile(this.floor, Math.floor(x / T), Math.floor(y / T));
      if (c === '~') return 'water';
      const style = S.Tiles.floorStyleAt(this.floor, Math.floor(x / T), Math.floor(y / T));
      return style === 'carpet' ? 'carpet' : style === 'wood' ? 'wood' : 'hard';
    }
    isLit(x, y) { return S.Lighting.litAt(this.floor, x, y); }
    snapCamera() {
      this.cam.x = U.clamp(this.player.x - S.VIEW_W / 2, 0, this.floor.w * T - S.VIEW_W);
      this.cam.y = U.clamp(this.player.y - S.VIEW_H / 2, 0, this.floor.h * T - S.VIEW_H);
    }
    get objective() { return OBJECTIVES.find((o) => !o.done(this)); }

    // ------------------------------------------------------------ main update
    update(dt) {
      if (this.state !== 'play') return;
      this.time += dt; this.playTime += dt;
      const p = this.player;

      if (In.hit('pause')) { S.Engine.pause(); return; }
      if (In.hit('inventory')) { this.openInventory(); return; }
      if (In.hit('flashlight') && !p.hidden) {
        if (p.battery > 0) { p.flashlight = !p.flashlight; S.Audio.click(); } else this.toast('No charge left. Find a battery.');
      }
      if (In.hit('heal')) this.useItem('medkit');

      p.update(dt, this);
      this.prompt = this.findInteractable();
      if (In.hit('interact') && this.prompt && this.prompt.key === 'E') { this.interact(this.prompt); }
      if (In.hit('action')) this.action();

      this.monster.update(dt, this);
      this.director.update(dt, this);
      S.Lighting.update(dt, this);

      if (this.terminalLock > 0) this.terminalLock -= dt;
      if (this.listenT > 0) this.listenT -= dt;

      // Service gate
      const fl = this.world.flags;
      if (fl.gateOpening && !fl.gateOpen) {
        fl.gateProgress = Math.min(1, fl.gateProgress + dt / this.cfg.gateTime);
        if (Math.floor(this.time * 0.7) !== Math.floor((this.time - dt) * 0.7) && this.floorId === 'B1') { this.emitNoise(51 * T, 16 * T, 22 * T, 'gate'); this.shake(1, 0.3); }
        if (fl.gateProgress >= 1) {
          fl.gateOpen = true; S.Audio.setMotor(false); S.Audio.impact(0.6, 1); this.shake(4, 0.6);
          this.toast('THE GATE IS OPEN. GO!', 5);
          this.save(true);
        }
      }
      if (this.floorId === 'B1' && fl.gateOpen && p.x > 51 * T - 2 && p.y > 15 * T && p.y < 18 * T) { this.win(); return; }

      // Room tracking
      const room = W.roomAt(this.floor, p.tx, p.ty);
      if (room && room !== this.currentRoom) {
        this.currentRoom = room;
        if (room.name !== this.currentRoomName) { this.currentRoomName = room.name; this.roomT = 3; }
      }
      if (this.roomT > 0) this.roomT -= dt;

      // Camera (smooth follow, clamped)
      const tx = U.clamp(p.x - S.VIEW_W / 2, 0, this.floor.w * T - S.VIEW_W);
      const ty = U.clamp(p.y - S.VIEW_H / 2, 0, this.floor.h * T - S.VIEW_H);
      this.cam.x += (tx - this.cam.x) * Math.min(1, dt * 6);
      this.cam.y += (ty - this.cam.y) * Math.min(1, dt * 6);
      if (this.shakeT > 0) { this.shakeT -= dt; if (this.shakeT <= 0) this.shakeMag = 0; }
      if (this.distortT > 0) this.distortT -= dt;
      if (this.flashT > 0) this.flashT -= dt;

      // Fluorescent buzz follows the nearest lit tube
      let buzz = 0;
      for (const l of this.floor.lights) {
        if (l.type === 'red' || l.level < 0.5) continue;
        const d = U.dist(p.x, p.y, l.px, l.py);
        if (d < 72) buzz = Math.max(buzz, (1 - d / 72) * l.level);
      }
      S.Audio.setBuzz(buzz);

      // Dust drifting in the light
      for (const d of this.particles) {
        d.x += d.vx * dt; d.y += d.vy * dt; d.a += dt;
        if (d.x < this.cam.x - 20) d.x += S.VIEW_W + 40; if (d.x > this.cam.x + S.VIEW_W + 20) d.x -= S.VIEW_W + 40;
        if (d.y < this.cam.y - 20) d.y += S.VIEW_H + 40; if (d.y > this.cam.y + S.VIEW_H + 20) d.y -= S.VIEW_H + 40;
      }

      for (const t of this.toasts) t.t -= dt;
      this.toasts = this.toasts.filter((t) => t.t > 0);
      if (this.noises.length > 40) this.noises.splice(0, this.noises.length - 40);
    }

    // ------------------------------------------------------------ interaction
    findInteractable() {
      const p = this.player, f = this.floor;
      if (p.hidden) return { key: 'SPACE', label: 'LEAVE LOCKER' };
      const px = p.x, py = p.y - 4;
      let best = null, bd = 22;
      const consider = (x, y, obj) => { const d = U.dist(px, py, x, y); if (d < bd) { bd = d; best = obj; } };
      for (const e of f.entities) {
        if (e.taken || (e.used && e.type !== 'terminal' && e.type !== 'breaker' && e.type !== 'cams')) continue;
        consider(e.x * T + 8, e.y * T + 8, { kind: 'entity', e });
      }
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const tx = p.tx + dx, ty = p.ty + dy;
        const d = W.doorAt(f, tx, ty);
        if (d) consider(tx * T + 8, ty * T + 8 + (d.vertical ? 0 : 0), { kind: 'door', d });
      }
      if (best) {
        best.key = 'E'; best.label = this.labelFor(best);
        if (!best.label) best = null;
      }
      if (!best) {
        const locker = this.adjacentLocker();
        if (locker) return { key: 'SPACE', label: 'HIDE IN LOCKER', locker };
      }
      return best;
    }

    adjacentLocker() {
      const p = this.player;
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1]]) {
        const tx = Math.floor((p.x + dx * 8) / T), ty = Math.floor((p.y - 2 + dy * 8) / T);
        if (W.tile(this.floor, tx, ty) === 'L') return { x: tx, y: ty };
      }
      return null;
    }

    labelFor(o) {
      if (o.kind === 'door') {
        const d = o.d;
        if (d.hidden && !d.discovered) return 'EXAMINE LOOSE SHELF';
        if (d.locked) return this.inventory.has(d.lock) ? 'UNLOCK ' + d.name.toUpperCase() : 'LOCKED: ' + d.name.toUpperCase();
        return d.open ? 'CLOSE' : 'OPEN';
      }
      const e = o.e;
      switch (e.type) {
        case 'item': return 'TAKE ' + S.ITEMS[e.item].name.toUpperCase();
        case 'note': return 'READ NOTE';
        case 'blackboard': return 'READ BLACKBOARD';
        case 'search': return 'SEARCH SHELF';
        case 'terminal': return e.used ? 'TERMINAL: CARD PRINTED' : this.terminalLock > 0 ? 'TERMINAL LOCKED ' + Math.ceil(this.terminalLock) : 'USE TERMINAL';
        case 'breaker': return this.world.flags.power ? 'BREAKER: POWER ON' : this.inventory.has('fuse') ? 'INSERT FUSE' : 'BREAKER (NEEDS FUSE)';
        case 'cams': return 'WATCH CAMERAS';
        case 'stairs': return e.to === 'B1' ? 'GO DOWN' : 'GO UP';
        case 'gate': return this.world.flags.gateOpen ? '' : this.world.flags.gateOpening ? 'GATE OPENING ' + Math.floor(this.world.flags.gateProgress * 100) + '%' : 'PULL GATE LEVER';
        case 'examine': return 'EXAMINE';
      }
      return null;
    }

    interact(o) {
      if (o.kind === 'door') return this.useDoor(o.d);
      const e = o.e, p = this.player;
      switch (e.type) {
        case 'item': {
          e.taken = true; this.inventory.add(e.item); this.stats.items++;
          S.Audio.pickup(); this.emitNoise(p.x, p.y, 1.5 * T, 'pickup');
          this.toast('Picked up: ' + S.ITEMS[e.item].name);
          this.save(true);
          break;
        }
        case 'note': this.readNote(e.note); break;
        case 'blackboard': this.readBlackboard(); break;
        case 'search':
          e.used = true; this.inventory.add(e.gives); S.Audio.pickup(); this.emitNoise(p.x, p.y, 2 * T, 'pickup');
          this.showNote('Searching the shelf…', e.text); this.save(true);
          break;
        case 'terminal':
          if (e.used) { this.toast('The terminal has nothing more to print.'); break; }
          if (this.terminalLock > 0) { S.Audio.locked(); this.toast('LOCKED OUT. Try again in ' + Math.ceil(this.terminalLock) + 's.'); break; }
          this.startEncounter('terminal', e);
          break;
        case 'breaker':
          if (this.world.flags.power) { this.toast('The breaker hums. Power is on.'); break; }
          if (!this.inventory.has('fuse')) { S.Audio.locked(); this.toast('An empty fuse slot. You need a 30A fuse.'); break; }
          this.inventory.remove('fuse'); this.world.flags.power = true;
          S.Audio.powerOn(); this.shake(3, 0.8); this.distort(0.6);
          this.emitNoise(p.x, p.y, 16 * T, 'alarm');
          this.toast('POWER RESTORED. Far below, a motor shudders awake.', 5);
          this.save(true);
          break;
        case 'cams': this.watchCameras(); break;
        case 'stairs': this.changeFloor(e.to, e.arrive); break;
        case 'gate': this.pullGate(); break;
        case 'examine': this.toast(e.text, 5); break;
      }
    }

    useDoor(d) {
      const p = this.player;
      if (d.hidden && !d.discovered) {
        d.discovered = true; d.open = true;
        S.Audio.door(true, 0, 0.6); this.emitNoise(d.x * T + 8, d.y * T + 8, 3 * T, 'door');
        this.toast('The shelf swings inward. A narrow passage — too low for anything tall.', 5);
        this.save(true);
        return;
      }
      if (d.locked) {
        if (this.inventory.has(d.lock)) {
          d.locked = false; d.open = true;
          S.Audio.door(true, 0, 0.6); this.emitNoise(d.x * T + 8, d.y * T + 8, 5 * T, 'door');
          this.toast('Unlocked: ' + d.name + ' (' + S.ITEMS[d.lock].name + ')');
          this.save(true);
        } else { S.Audio.locked(); this.toast(d.name + ' is locked. Needs: ' + S.ITEMS[d.lock].name + '.'); }
        return;
      }
      if (d.open) { // don't close on someone
        const occupied = (ent) => Math.floor(ent.x / T) === d.x && Math.floor(ent.y / T) === d.y;
        if (occupied(p) || (!this.monster.offFloor && occupied(this.monster))) return;
      }
      d.open = !d.open;
      S.Audio.door(d.open, 0, 0.5);
      this.emitNoise(d.x * T + 8, d.y * T + 8, 5 * T, 'door');
    }

    action() {
      const p = this.player;
      if (p.hidden) { this.unhide(); return; }
      const locker = this.adjacentLocker();
      if (locker) { this.hide(locker); return; }
      // Listen: stand still, hold your breath, sense its direction.
      if (!p.moving) {
        this.listenT = 2.2;
        S.Audio.whisper(0, 0.05, 0.5);
        this.toast('You hold your breath and listen…', 1.6);
      }
    }

    hide(spot) {
      const p = this.player;
      p.hidden = true; p.hideSpot = spot; p.prevPos = { x: p.x, y: p.y };
      p.flashWas = p.flashlight; p.flashlight = false;
      S.Audio.door(false, 0, 0.35);
      this.emitNoise(p.x, p.y, 2.5 * T, 'locker');
      const m = this.monster;
      if (!m.offFloor && m.seesPlayer && (m.state === 'chasing' || m.state === 'investigating')) m.sawHide = spot;
    }
    unhide() {
      const p = this.player;
      p.hidden = false;
      if (p.prevPos) { p.x = p.prevPos.x; p.y = p.prevPos.y; }
      p.flashlight = !!p.flashWas && p.battery > 0;
      p.hideSpot = null;
      S.Audio.door(true, 0, 0.35);
      this.emitNoise(p.x, p.y, 3 * T, 'locker');
    }

    useItem(id) {
      const p = this.player;
      if (!this.inventory.has(id)) { if (id === 'medkit') this.toast('No first-aid kit.'); return; }
      if (id === 'battery') {
        if (p.battery >= 99) { this.toast('The flashlight is already full.'); return; }
        this.inventory.remove('battery'); p.battery = Math.min(100, p.battery + 50); p.flashlight = true;
        S.Audio.click(); this.toast('Battery swapped. Light: ' + Math.round(p.battery) + '%');
      } else if (id === 'medkit') {
        if (p.health >= 100) { this.toast('You are not hurt.'); return; }
        this.inventory.remove('medkit'); p.health = Math.min(100, p.health + 40);
        S.Audio.pickup(); this.toast('You patch yourself up. Health: ' + Math.round(p.health));
      }
      if (S.InventoryPanel.open) S.InventoryPanel.render();
    }

    async showNote(title, text) {
      const prev = this.state; this.state = 'dialogue'; In.reset();
      await S.Dialogue.note(title, text);
      In.reset();
      if (this.state === 'dialogue') this.state = prev === 'inventory' ? 'play' : prev;
    }

    readNote(id, fromInventory) {
      const n = W.NOTES[id];
      if (!n) return;
      this.inventory.addNote(id);
      S.Audio.ui('select');
      this.showNote(n.title, n.text).then(() => { if (!fromInventory) this.save(true); });
    }

    // The blackboard repeats something from YOUR notes, written over and over.
    readBlackboard() {
      const kb = this.bank && this.bank.kb;
      let text = 'The board is covered in chalk. Most of it has been scrubbed away.';
      if (kb && kb.definitions.length) {
        const d = U.choice(kb.definitions);
        text = 'Written in chalk, over and over, in a hand that gets shakier each line:\n\n' + d.term.toUpperCase() + ' — ' + d.def + '\n' + d.term.toUpperCase() + ' — ' + d.def + '\n\nBeneath it: "IT WILL ASK."';
      } else if (kb && kb.sentences.length) {
        text = 'Chalk, half-erased:\n\n"' + U.choice(kb.sentences).text + '"\n\nBeneath it: "IT WILL ASK."';
      }
      this.showNote('Blackboard', text);
    }

    watchCameras() {
      const m = this.monster;
      S.Audio.staticBurst(0.2, 0.5);
      let feed;
      if (m.offFloor) feed = 'CAM 1-6: no motion.\nCAM 7 (BASEMENT STAIRS): static… static… something tall on the landing.';
      else if (m.floorId !== 'F1') feed = 'CAM 1-6: no motion on the ground floor.\nCAM 7 (BASEMENT): signal lost. Breathing on the audio channel.';
      else {
        const r = W.roomAt(this.floor, m.tx, m.ty);
        feed = 'MOTION DETECTED — ' + (r ? r.name.toUpperCase() : 'CORRIDOR') + '.\n\nIt is ' + ({ dormant: 'standing completely still', wandering: 'walking slowly', investigating: 'moving with purpose', hunting: 'moving fast, head tilted', searching: 'searching, checking corners', chasing: 'running', stunned: 'twitching', retreating: 'backing away', watching: 'staring into the lens' }[m.state] || 'there') + '.';
      }
      this.showNote('Security cameras', feed);
    }

    pullGate() {
      const fl = this.world.flags;
      if (fl.gateOpening || fl.gateOpen) return;
      if (!fl.power) { S.Audio.locked(); this.toast('The lever is dead. No power. (Security office breaker?)', 4); return; }
      fl.gateOpening = true; fl.gateProgress = 0;
      S.Audio.setMotor(true); this.shake(3, 1);
      this.toast('The motor screams to life. IT WILL HEAR THIS.', 5);
      const m = this.monster;
      if (m.offFloor || m.floorId !== this.floorId) { m.offFloor = true; m.followingStairs = true; m.arriveT = Math.min(m.arriveT || 99, 5); }
      else m.hunt(this, 49 * T, 16 * T);
      this.save(true);
    }

    changeFloor(to, arrive) {
      const from = this.floorId, m = this.monster;
      this.state = 'transition';
      S.Audio.step('hard', 0.3, 0); S.Audio.door(true, 0, 0.4);
      S.UI.transition(() => {
        this.floorId = to; this.floor = this.world.floors[to];
        this.player.x = arrive.x * T + 8; this.player.y = arrive.y * T + 10;
        if (!m.offFloor && m.floorId === from) {
          const d = U.dist(m.x, m.y, this.player.x, this.player.y);
          const following = ['chasing', 'hunting', 'investigating', 'searching'].includes(m.state) && m.state !== 'dormant';
          m.leaveFloor(this, following);
        } else if (m.offFloor && to === m.floorId) {
          m.arrive(this);
        }
        if (to === 'B1' && !this.world.flags.visitedB1) { this.world.flags.visitedB1 = true; this.toast('The basement. Cold, wet air. Pipes knock somewhere.', 4); }
        this.currentRoom = null; this.snapCamera();
        this.state = 'play'; In.reset();
        this.save(true);
      });
    }

    // ------------------------------------------------------------ encounters
    monsterCatch(fromLocker) {
      if (this.state !== 'play') return;
      const p = this.player;
      if (p.hidden) this.unhide();
      if (this.bank && this.bank.size && this.director.canEncounter()) { this.startEncounter('monster'); return; }
      // Not a question this time — it just hurts you.
      this.damage(this.cfg.catchDamage, 'caught');
      S.Audio.monsterCall('shriek', 0, 0.8);
      this.toast(fromLocker ? 'It rips the locker open!' : 'It claws at you!', 2.5);
      if (this.state === 'play') { this.monster.stun(1.6); this.monster.ignoreT = 2.5; }
    }

    async startEncounter(mode, terminal) {
      const q = this.bank ? this.bank.next() : null;
      if (!q) { this.toast('No questions available — add study material in the menu.'); if (mode === 'monster') this.damage(this.cfg.catchDamage); return; }
      this.state = 'encounter'; In.reset();
      const m = this.monster;
      if (mode === 'monster') {
        m.setState('examining');
        m.facing = this.player.x > m.x ? 1 : -1;
        S.Audio.setChase(0); S.Audio.encounterSting();
        this.shake(4, 0.5); this.distort(1.2);
      } else { S.Audio.terminalBeep(); }
      const outcome = await S.Dialogue.ask({ question: q, mode, timeLimit: this.cfg.answerTime, difficulty: this.setup.questionDifficulty });
      const correct = outcome.result === 'correct';
      this.bank.record(q, correct);
      this.stats.asked++;
      this.stats[correct ? 'correct' : outcome.result === 'skip' ? 'skipped' : 'wrong']++;
      const ts = this.stats.topics[q.topic] || (this.stats.topics[q.topic] = { asked: 0, correct: 0 });
      ts.asked++; if (correct) ts.correct++;
      S.Save.recordAnswer(q.topic, outcome.result === 'timeout' ? 'wrong' : outcome.result);
      if (correct) S.Audio.correct(); else if (outcome.result !== 'skip') S.Audio.wrong();
      const consequence = mode === 'monster' ? this.applyMonsterOutcome(outcome.result) : this.applyTerminalOutcome(outcome.result, terminal);
      await S.Dialogue.feedback({ question: q, outcome, consequence, mode });
      In.reset();
      if (this.player.health <= 0) { this.die(); return; }
      this.state = 'play';
    }

    applyMonsterOutcome(result) {
      const m = this.monster, p = this.player, cfg = this.cfg;
      this.director.onEncounter(result);
      if (result === 'correct') {
        m.stun(cfg.stunTime);
        let reward = '';
        if (Math.random() < 0.5) { p.battery = Math.min(100, p.battery + 20); reward = ' Your flashlight flares back to life (+20% light).'; }
        else { p.stamina = 100; p.exhausted = false; reward = ' Adrenaline floods you (stamina restored).'; }
        return 'It recoils, stunned for ' + cfg.stunTime + ' seconds. RUN.' + reward;
      }
      if (result === 'skip') {
        m.stun(cfg.skipStun);
        const pen = S.Save.settings.skipPenalty;
        if (pen === 'damage') { this.damage(15); return 'It strikes you (-15 health). ' + cfg.skipStun + ' seconds to get away.'; }
        if (pen === 'enrage') { m.enrage(cfg.enrageTime * 0.6); return 'It shrieks — it will be faster for a while. ' + cfg.skipStun + ' seconds to get away.'; }
        p.battery = Math.max(0, p.battery - 25); if (p.battery <= 0) p.flashlight = false;
        return 'It reaches out and snuffs your light (-25% battery). ' + cfg.skipStun + ' seconds to get away.';
      }
      this.damage(cfg.wrongDamage);
      m.enrage(cfg.enrageTime); m.stun(1.3);
      return (result === 'timeout' ? 'You took too long. ' : '') + 'It tears at you (-' + cfg.wrongDamage + ' health) and is ENRAGED for ' + cfg.enrageTime + 's. You have barely a second to run.';
    }

    applyTerminalOutcome(result, terminal) {
      if (result === 'correct') {
        terminal.used = true; this.inventory.add('keycard'); this.stats.items++;
        setTimeout(() => this.save(true), 0);
        return 'A warm plastic card slides out of the printer: FACULTY ACCESS. (Opens the Security Office.)';
      }
      this.terminalLock = 15;
      S.Audio.alarm();
      this.emitNoise(terminal.x * T + 8, terminal.y * T + 8, 18 * T, 'alarm');
      return 'ALARM. The terminal locks for 15 seconds — and something in the building heard it.';
    }

    damage(n) {
      const p = this.player;
      p.health = Math.max(0, p.health - n);
      p.hurtT = 0.7; this.flashT = 0.35;
      this.shake(5, 0.4); this.distort(0.5);
      if (p.health <= 0 && this.state === 'play') this.die();
    }

    die() {
      this.state = 'dead';
      S.Audio.setChase(0); S.Audio.setMotor(false); S.Audio.monsterCall('shriek', 0, 1);
      S.Voice.cancel();
      S.UI.showGameOver(this);
    }

    win() {
      this.state = 'won';
      S.Audio.setChase(0); S.Audio.setMotor(false); S.Audio.stopAll();
      S.Save.stats.escapes = (S.Save.stats.escapes || 0) + 1; S.Save.saveStats();
      S.Save.clearGame();
      S.UI.showVictory(this);
    }

    openInventory() { this.state = 'inventory'; S.InventoryPanel.show(this); S.Audio.ui('select'); }
    closeInventory() { S.InventoryPanel.hide(); if (this.state === 'inventory') this.state = 'play'; In.reset(); S.Audio.ui('back'); }
  }
  S.Game = Game;

  // ================================================================= ENGINE
  const Engine = S.Engine = { game: null, mode: 'menu', last: 0 };

  Engine.init = function () {
    Engine.canvas = document.getElementById('game');
    Engine.canvas.width = S.VIEW_W; Engine.canvas.height = S.VIEW_H;
    Engine.ctx = Engine.canvas.getContext('2d');
    Engine.ctx.imageSmoothingEnabled = false;
    S.Lighting.init();
    window.addEventListener('resize', Engine.resize);
    Engine.resize();
    // Inventory captures keys while open.
    window.addEventListener('keydown', (e) => {
      const g = Engine.game;
      if (g && g.state === 'inventory') { e.preventDefault(); S.InventoryPanel.handleKey(e.code); }
      else if (g && g.state === 'paused' && e.code === 'Escape' && !S.UI.subscreenOpen()) Engine.resume();
    });
    requestAnimationFrame(Engine.loop);
  };

  // Integer scaling when possible keeps every pixel square.
  Engine.resize = function () {
    const w = window.innerWidth, h = window.innerHeight;
    let s = Math.min(w / S.VIEW_W, h / S.VIEW_H);
    if (s >= 2) s = Math.floor(s);
    Engine.canvas.style.width = Math.floor(S.VIEW_W * s) + 'px';
    Engine.canvas.style.height = Math.floor(S.VIEW_H * s) + 'px';
    Engine.scale = s;
  };

  Engine.loop = function (t) {
    const dt = Math.min(0.05, (t - Engine.last) / 1000 || 0);
    Engine.last = t;
    try {
      const g = Engine.game;
      if (Engine.mode === 'game' && g) {
        g.update(dt);
        S.Renderer.render(Engine.ctx, g, t / 1000);
      } else S.Renderer.drawMenu(Engine.ctx, t / 1000);
      S.Audio.update(dt);
    } catch (err) {
      console.error(err);
      S.UI.fatal(err);
    }
    In.endFrame();
    requestAnimationFrame(Engine.loop);
  };

  Engine.startGame = async function (setup, saveData) {
    S.Audio.init();
    const mats = await S.UI.resolveMaterials(setup.materialIds);
    const bank = await S.Questions.createBank(mats.list, { difficulty: setup.questionDifficulty, topic: setup.topic });
    const g = new Game(setup, bank);
    if (saveData) g.restore(saveData);
    Engine.game = g; Engine.mode = 'game';
    S.Audio.stopAll(); S.Audio.startAmbience();
    In.reset();
    S.UI.hideAll();
    document.body.classList.add('in-game');
    if (!saveData) {
      g.toast('You wake up at a desk. The lights are wrong.', 5);
      setTimeout(() => g.toast('WASD move · SHIFT sprint · E interact · F light · Q bag · SPACE hide/listen', 7), 1500);
      g.save(true);
    } else g.toast('Continuing… ' + g.floor.name, 3);
    const warn = mats.warnings.concat(bank.notes);
    warn.forEach((w, i) => setTimeout(() => g.toast(w, 6), 2500 + i * 3000));
    if (!bank.size) g.toast('WARNING: no questions could be generated from the selected material.', 8);
  };

  Engine.pause = function () {
    const g = Engine.game; if (!g || g.state !== 'play') return;
    g.state = 'paused'; S.Voice.cancel();
    S.UI.showPause();
  };
  Engine.resume = function () {
    const g = Engine.game; if (!g || g.state !== 'paused') return;
    S.UI.hideAll(); g.state = 'play'; In.reset();
  };
  Engine.quitToMenu = function () {
    const g = Engine.game;
    if (g && g.state !== 'dead' && g.state !== 'won') g.save(true);
    Engine.game = null; Engine.mode = 'menu';
    S.Audio.stopAll(); S.Voice.cancel();
    document.body.classList.remove('in-game');
    S.UI.showMenu();
  };
})(window.SOD);
