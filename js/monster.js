/* monster.js — THE EXAMINER.
   State machine: dormant → wandering ⇄ investigating / hunting / searching / watching
                  → chasing → attacking → (encounter) → stunned → retreating → wandering
   Perception: vision cone + line of sight (boosted by the player's flashlight beam and lit rooms),
   hearing (footsteps, sprinting, doors, alarms) with positional error, short-term memory,
   and it remembers if it saw you climb into a locker. */
'use strict';
(function (S) {
  const U = S.util, T = S.TILE, C = S.Collision, W = S.World;

  class Monster {
    constructor(x, y, floorId, cfg) {
      this.x = x; this.y = y; this.hw = 5; this.hh = 4;
      this.floorId = floorId; this.cfg = cfg;
      this.state = 'dormant'; this.stateT = 0; this.dormantT = cfg.dormant;
      this.path = null; this.pathIdx = 0; this.repathT = 0; this.stuckT = 0; this.lastPos = { x, y };
      this.target = null; this.suspicion = 0; this.lastKnown = null; this.memoryT = 0;
      this.enragedT = 0; this.stunT = 0; this.ignoreT = 0; this.idleT = 0; this.doorPause = 0;
      this.lookAngle = Math.PI / 2; this.facing = 1; this.animT = 0; this.stepT = 0;
      this.voiceT = U.rand(10, 20); this.breathPhase = 0; this.perceiveT = 0;
      this.searchCenter = null; this.searchT = 0; this.sawHide = null; this.lastNoiseId = 0;
      this.seesPlayer = false; this.arriveT = 0; this.moving = false; this.assist = 1;
    }

    get tx() { return Math.floor(this.x / T); }
    get ty() { return Math.floor(this.y / T); }

    setState(s) {
      this.state = s; this.stateT = 0; this.path = null; this.idleT = 0;
    }

    // ---------------------------------------------------- navigation
    goTo(game, tx, ty) {
      const p = C.findPath(game.world, game.floor, this.tx, this.ty, tx, ty, 'monster');
      this.path = p; this.pathIdx = 1;
      return !!p;
    }

    followPath(dt, game, speed) {
      if (!this.path || this.pathIdx >= this.path.length) { this.moving = false; return true; }
      if (this.doorPause > 0) { this.doorPause -= dt; this.moving = false; return false; }
      const n = this.path[this.pathIdx];
      // Doors: the Examiner opens unlocked doors (loudly). Locked/hidden ones block it.
      const d = W.doorAt(game.floor, n.x, n.y);
      if (d && !d.open) {
        if (W.isSolid(game.floor, n.x, n.y, 'monster')) { this.path = null; return true; }
        d.open = true; this.doorPause = 0.5;
        game.positionalSfx(d.x * T + 8, d.y * T + 8, (pan, vol) => S.Audio.door(true, pan, vol * 0.9));
        return false;
      }
      const gx = n.x * T + 8, gy = n.y * T + 10;
      const dx = gx - this.x, dy = gy - this.y, dist = Math.hypot(dx, dy);
      if (dist < 2) { this.pathIdx++; return this.pathIdx >= this.path.length; }
      const step = Math.min(dist, speed * dt);
      C.move(game.world, game.floor, this, (dx / dist) * step, (dy / dist) * step, 'monster');
      this.lookAngle = Math.atan2(dy, dx);
      if (Math.abs(dx) > 0.5) this.facing = dx > 0 ? 1 : -1;
      this.moving = true;
      return false;
    }

    speed(kind) {
      const c = this.cfg;
      let s = kind === 'chase' ? c.mChase : kind === 'fast' ? c.mWalk * 1.35 : c.mWalk;
      if (this.enragedT > 0) s *= 1.18;
      return s * this.assist;
    }

    randomNode(game, filter) {
      const nodes = game.floor.navNodes.filter(filter || (() => true));
      return nodes.length ? U.choice(nodes) : null;
    }

    // ---------------------------------------------------- perception
    perceive(game, dt) {
      const p = game.player, cfg = this.cfg;
      const d = U.dist(this.x, this.y, p.x, p.y);
      let seen = false;
      if (!p.hidden && this.ignoreT <= 0 && this.state !== 'stunned' && this.state !== 'dormant') {
        let range = cfg.vision * T;
        if (p.flashlight) range *= 1.35;
        if (game.isLit(p.x, p.y)) range *= 1.2;
        if (d < range && C.lineOfSight(game.floor, this.x, this.y - 10, p.x, p.y - 6)) {
          const ang = Math.atan2(p.y - this.y, p.x - this.x);
          const inCone = Math.abs(U.angleDiff(this.lookAngle, ang)) < 1.15 || d < 2.4 * T;
          const beamAtMe = p.flashlight && Math.abs(U.angleDiff(p.angle, ang + Math.PI)) < 0.45 && d < 8 * T;
          seen = inCone || beamAtMe;
          if (seen) {
            const rate = d < 3 * T ? 12 : (0.9 + 2.6 * (1 - d / range)) * cfg.perception * (p.sprinting ? 1.6 : 1);
            this.suspicion = Math.min(1.2, this.suspicion + rate * dt);
          }
        }
      }
      if (!seen) this.suspicion = Math.max(0, this.suspicion - 0.25 * dt);
      this.seesPlayer = seen;

      if (seen && this.state !== 'chasing' && this.state !== 'attacking' && this.state !== 'examining') {
        if (this.suspicion >= 1) this.startChase(game);
        else if (this.suspicion > 0.35 && this.state !== 'investigating') {
          this.investigate(game, p.x, p.y, 0.5);
        } else this.lookAngle += U.angleDiff(this.lookAngle, Math.atan2(p.y - this.y, p.x - this.x)) * Math.min(1, dt * 3);
      }

      // Hearing
      for (const n of game.noises) {
        if (n.id <= this.lastNoiseId) continue;
        this.lastNoiseId = n.id;
        if (n.floorId !== game.floorId) continue;
        const nd = U.dist(this.x, this.y, n.x, n.y);
        const reach = n.r * cfg.hearing;
        if (nd > reach) continue;
        if (this.state === 'dormant') { if (n.r >= 6 * T) this.wake(game); continue; }
        if (['chasing', 'attacking', 'stunned', 'examining', 'retreating'].includes(this.state)) continue;
        const err = (nd / reach) * 2.5 * T;
        const loud = n.kind === 'alarm' || n.kind === 'gate';
        this.investigate(game, n.x + U.rand(-err, err), n.y + U.rand(-err, err), loud ? 1 : 0.6, loud);
        if (U.chance(0.4)) game.positionalSfx(this.x, this.y, (pan, vol) => S.Audio.monsterCall('growl', pan, vol * 0.6));
      }
    }

    // ---------------------------------------------------- transitions
    wake(game) {
      if (this.state !== 'dormant') return;
      this.setState('wandering');
      game.positionalSfx(this.x, this.y, (pan, vol) => S.Audio.monsterCall('shriek', pan, Math.max(0.25, vol)), true);
      game.director.onMonsterWake();
    }

    investigate(game, x, y, urgency = 0.6, fast = false) {
      this.setState('investigating');
      this.target = { x, y }; this.fast = fast || urgency >= 1;
      this.goTo(game, Math.floor(x / T), Math.floor(y / T));
    }

    hunt(game, x, y) { // director hint: roughly where the player is
      this.setState('hunting');
      this.target = { x, y };
      this.goTo(game, Math.floor(x / T), Math.floor(y / T));
    }

    startChase(game) {
      const was = this.state;
      this.setState('chasing');
      this.memoryT = 0; this.suspicion = 1;
      this.lastKnown = { x: game.player.x, y: game.player.y };
      if (was !== 'chasing') {
        game.positionalSfx(this.x, this.y, (pan, vol) => S.Audio.monsterCall('shriek', pan, Math.max(0.4, vol)));
        game.director.onChaseStart();
        game.shake(3, 0.3);
      }
    }

    search(game, x, y, dur) {
      this.setState('searching');
      this.searchCenter = { x, y }; this.searchT = dur || U.rand(8, 13);
    }

    stun(sec) { this.setState('stunned'); this.stunT = sec; this.suspicion = 0; this.sawHide = null; }
    enrage(sec) { this.enragedT = Math.max(this.enragedT, sec); }

    retreat(game) {
      this.setState('retreating');
      const p = game.player;
      let best = null, bd = -1;
      for (let i = 0; i < 12; i++) {
        const n = this.randomNode(game); if (!n) break;
        const d = U.dist(n.x * T, n.y * T, p.x, p.y);
        if (d > bd) { bd = d; best = n; }
      }
      this.ignoreT = this.cfg.grace;
      if (best) this.goTo(game, best.x, best.y);
    }

    // Player has changed floors. The Examiner follows if it was on their trail.
    leaveFloor(game, following) {
      this.offFloor = true; this.followingStairs = following;
      this.arriveT = following ? this.cfg.followDelay : U.rand(18, 30);
      this.path = null;
    }

    arrive(game) {
      this.offFloor = false; this.floorId = game.floorId;
      const stairs = game.floor.entities.find((e) => e.type === 'stairs');
      if (this.followingStairs && stairs) {
        this.x = stairs.x * T + 8; this.y = stairs.y * T + 26;
        game.positionalSfx(this.x, this.y, (pan, vol) => { S.Audio.door(true, pan, Math.max(0.3, vol)); S.Audio.monsterCall('growl', pan, Math.max(0.3, vol)); }, true);
        this.hunt(game, game.player.x, game.player.y);
      } else {
        const p = game.player;
        const far = game.floor.navNodes.filter((n) => U.dist(n.x * T, n.y * T, p.x, p.y) > 14 * T);
        const n = far.length ? U.choice(far) : this.randomNode(game);
        this.x = n.x * T + 8; this.y = n.y * T + 10;
        this.setState('wandering');
      }
    }

    // Director "presence" event: appear far down a corridor, staring, then leave.
    appearDistant(game) {
      const p = game.player;
      const cands = game.floor.navNodes.filter((n) => {
        const d = U.dist(n.x * T + 8, n.y * T + 8, p.x, p.y);
        return d > 7 * T && d < 12 * T && C.lineOfSight(game.floor, n.x * T + 8, n.y * T + 2, p.x, p.y - 6);
      });
      if (!cands.length) return false;
      const n = U.choice(cands);
      this.x = n.x * T + 8; this.y = n.y * T + 10;
      this.setState('watching');
      this.lookAngle = Math.atan2(p.y - this.y, p.x - this.x);
      this.facing = p.x > this.x ? 1 : -1;
      return true;
    }

    // ---------------------------------------------------- per-frame
    update(dt, game) {
      if (this.offFloor || this.floorId !== game.floorId) {
        if (this.arriveT > 0) { this.arriveT -= dt; if (this.arriveT <= 0) this.arrive(game); }
        return;
      }
      const p = game.player, cfg = this.cfg;
      this.stateT += dt;
      if (this.enragedT > 0) this.enragedT -= dt;
      if (this.ignoreT > 0) this.ignoreT -= dt;

      this.perceiveT -= dt;
      if (this.perceiveT <= 0) { this.perceive(game, 0.12); this.perceiveT = 0.12; }

      const d = U.dist(this.x, this.y, p.x, p.y);
      this.moving = false;

      switch (this.state) {
        case 'dormant':
          if (this.stateT >= this.dormantT) this.wake(game);
          break;

        case 'wandering': {
          if (this.idleT > 0) { this.idleT -= dt; this.lookAngle += dt * 1.2 * this.facing; break; }
          if (!this.path) {
            const r = Math.random();
            const near = (n) => U.dist(n.x * T, n.y * T, p.x, p.y) < 13 * T;
            const node = r < 0.45 ? this.randomNode(game, near) : this.randomNode(game);
            if (!node || !this.goTo(game, node.x, node.y)) { this.idleT = 1; break; }
          }
          if (this.followPath(dt, game, this.speed('walk'))) { this.path = null; this.idleT = U.rand(1, 3.5); }
          break;
        }

        case 'investigating':
          if (!this.path && this.stateT > 0.1 && !this.goTo(game, Math.floor(this.target.x / T), Math.floor(this.target.y / T))) { this.search(game, this.x, this.y, 5); break; }
          if (this.followPath(dt, game, this.speed(this.fast ? 'fast' : 'walk'))) this.search(game, this.target.x, this.target.y);
          break;

        case 'hunting':
          if (!this.path && this.stateT > 0.1) { if (!this.goTo(game, Math.floor(this.target.x / T), Math.floor(this.target.y / T))) { this.search(game, this.x, this.y); break; } }
          if (this.followPath(dt, game, this.speed('fast'))) this.search(game, this.target.x, this.target.y);
          break;

        case 'searching': {
          this.searchT -= dt;
          if (this.searchT <= 0) { this.setState('wandering'); break; }
          if (this.idleT > 0) { this.idleT -= dt; this.lookAngle += dt * 2 * this.facing; break; }
          // Did it see you hide? Or does it get curious about a nearby locker?
          if (p.hidden && p.hideSpot) {
            const hx = p.hideSpot.x * T + 8, hy = p.hideSpot.y * T + 8;
            const close = U.dist(this.x, this.y, hx, hy) < 2.5 * T;
            if ((this.sawHide && this.sawHide === p.hideSpot) || (close && Math.random() < cfg.lockerCheck * dt)) { this.setState('checking'); this.target = { x: hx, y: hy + T }; break; }
          }
          if (!this.path) {
            const c = this.searchCenter;
            let ok = false;
            for (let i = 0; i < 6 && !ok; i++) {
              const tx = Math.floor(c.x / T) + U.randInt(-4, 4), ty = Math.floor(c.y / T) + U.randInt(-4, 4);
              if (!W.isSolid(game.floor, tx, ty, 'monster')) ok = this.goTo(game, tx, ty);
            }
            if (!ok) { this.idleT = 1; break; }
          }
          if (this.followPath(dt, game, this.speed('walk') * 0.9)) { this.path = null; this.idleT = U.rand(0.5, 1.6); }
          break;
        }

        case 'checking': // walk up to the locker it suspects
          if (!this.path && !this.goTo(game, Math.floor(this.target.x / T), Math.floor(this.target.y / T))) { this.search(game, this.x, this.y, 4); break; }
          if (this.followPath(dt, game, this.speed('walk')) || U.dist(this.x, this.y, this.target.x, this.target.y) < 14) {
            if (p.hidden && p.hideSpot && U.dist(this.x, this.y, p.hideSpot.x * T + 8, p.hideSpot.y * T + 8) < 2 * T) {
              this.setState('attacking'); this.dragOut = true;
            } else this.search(game, this.x, this.y, 5);
          }
          break;

        case 'chasing': {
          if (this.seesPlayer) { this.memoryT = 0; this.lastKnown = { x: p.x, y: p.y }; }
          else this.memoryT += dt;
          if (p.hidden) {
            // Saw you get in? It knows exactly where you are.
            if (this.sawHide === p.hideSpot) { this.setState('checking'); this.target = { x: p.hideSpot.x * T + 8, y: p.hideSpot.y * T + 8 + T }; break; }
            this.search(game, this.lastKnown.x, this.lastKnown.y); break;
          }
          if (this.memoryT > cfg.memory) { this.investigate(game, this.lastKnown.x, this.lastKnown.y, 1, true); break; }
          const tgt = this.memoryT < 0.8 ? p : this.lastKnown;
          if (d < 12) { this.setState('attacking'); break; }
          this.repathT -= dt;
          if (d < 1.4 * T && C.lineOfSight(game.floor, this.x, this.y, p.x, p.y)) {
            const sp = this.speed('chase') * dt;
            C.move(game.world, game.floor, this, ((p.x - this.x) / d) * sp, ((p.y - this.y) / d) * sp, 'monster');
            this.lookAngle = Math.atan2(p.y - this.y, p.x - this.x); this.facing = p.x > this.x ? 1 : -1; this.moving = true;
          } else {
            if (this.repathT <= 0 || !this.path) { this.repathT = 0.35; this.goTo(game, Math.floor(tgt.x / T), Math.floor(tgt.y / T)); }
            this.followPath(dt, game, this.speed('chase'));
          }
          break;
        }

        case 'attacking':
          if (this.stateT < 0.45) break; // wind-up: arms raised
          if (this.dragOut && p.hidden) { this.dragOut = false; game.monsterCatch(true); break; }
          this.dragOut = false;
          if (d < 22 && !p.hidden) game.monsterCatch(false);
          else this.setState('chasing');
          break;

        case 'examining': break; // frozen while a question encounter is open

        case 'stunned':
          this.stunT -= dt;
          if (this.stunT <= 0) this.retreat(game);
          break;

        case 'retreating':
          if (!this.path || this.followPath(dt, game, this.speed('walk') * 1.15)) this.setState('wandering');
          break;

        case 'watching':
          this.lookAngle = Math.atan2(p.y - this.y, p.x - this.x); this.facing = p.x > this.x ? 1 : -1;
          if (this.stateT > U.rand(3.5, 5)) this.retreat(game);
          break;
      }

      // Stuck detection: if it hasn't moved while it should, re-plan.
      if (this.moving) {
        if (U.dist(this.x, this.y, this.lastPos.x, this.lastPos.y) < 0.2) { this.stuckT += dt; if (this.stuckT > 1.2) { this.path = null; this.stuckT = 0; this.x += U.rand(-1, 1); } }
        else this.stuckT = 0;
        this.animT += dt * (this.state === 'chasing' ? 9 : 5);
      }
      this.lastPos.x = this.x; this.lastPos.y = this.y;

      this.updateAudio(dt, game, d);
    }

    updateAudio(dt, game, d) {
      const p = game.player;
      const pan = U.clamp((this.x - p.x) / (9 * T), -1, 1);
      const los = C.lineOfSight(game.floor, this.x, this.y - 8, p.x, p.y - 6);
      const vol = Math.pow(U.clamp(1 - d / (15 * T), 0, 1), 1.6);
      const chasing = this.state === 'chasing' || this.state === 'attacking';
      this.breathPhase += dt * (chasing ? 5 : 1.6);
      S.Audio.setBreathing(this.state === 'dormant' ? vol * 0.4 : vol * (chasing ? 1 : 0.7), pan, !los, this.breathPhase);
      if (this.moving) {
        this.stepT -= dt;
        if (this.stepT <= 0) {
          this.stepT = chasing ? 0.33 : 0.62;
          if (vol > 0.02) S.Audio.step(los ? 'hard' : 'carpet', vol * 0.55, pan, true);
        }
      }
      this.voiceT -= dt;
      if (this.voiceT <= 0) {
        this.voiceT = U.rand(9, 22);
        if (vol > 0.03 && this.state !== 'dormant' && this.state !== 'stunned') S.Audio.monsterCall(chasing ? 'growl' : 'murmur', pan, vol * 0.8, !los);
      }
    }

    // ---------------------------------------------------- drawing
    frameCanvas() {
      const flip = this.facing < 0 ? '_flip' : '';
      const M = S.Sprites.monster;
      if (this.state === 'stunned') return M['stun' + flip][0];
      if (this.state === 'attacking' || this.state === 'examining') return M['attack' + flip][0];
      return M['walk' + flip][this.moving ? Math.floor(this.animT) % 4 : 0];
    }

    draw(ctx, t) {
      if (this.offFloor) return;
      let x = Math.round(this.x - 7), y = Math.round(this.y - 24);
      if (this.state === 'stunned') x += Math.random() < 0.5 ? -1 : 1;
      if (!this.moving && this.state !== 'stunned') y += Math.round(Math.sin(t * 1.3)); // eerie idle sway
      ctx.fillStyle = 'rgba(9,9,13,0.7)';
      ctx.fillRect(Math.round(this.x - 6), Math.round(this.y + 1), 12, 2);
      ctx.drawImage(this.frameCanvas(), x, y);
    }

    // Eyes are drawn *after* the darkness pass so they glow in the black.
    drawEyes(ctx, game, t) {
      if (this.offFloor || this.state === 'stunned' || this.state === 'dormant') return;
      const p = game.player;
      const d = U.dist(this.x, this.y, p.x, p.y);
      if (d > 11 * T || !C.lineOfSight(game.floor, this.x, this.y - 18, p.x, p.y - 6)) return;
      if (Math.sin(t * 0.7 + this.x) > 0.96) return; // blink
      const ox = Math.round(this.x - 7), oy = Math.round(this.y - 24) + (!this.moving ? Math.round(Math.sin(t * 1.3)) : 0);
      const ex = this.facing < 0 ? [ox + 5, ox + 8] : [ox + 5, ox + 8];
      ctx.fillStyle = 'rgba(159,48,59,0.35)';
      ex.forEach((e) => ctx.fillRect(e - 1, oy + 4, 3, 3));
      ctx.fillStyle = S.PAL.red;
      ex.forEach((e) => ctx.fillRect(e, oy + 5, 1, 1));
    }

    serialize() { return { x: this.x, y: this.y, floorId: this.floorId }; }
  }
  S.Monster = Monster;
})(window.SOD);
