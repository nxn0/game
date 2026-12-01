/* ai-director.js — paces the horror.
   - Tracks tension (monster distance/state) and deliberately alternates build-up and relief.
   - Decides WHEN a question encounter may happen (cooldown) — not every catch is a question.
   - Sends the Examiner hunting when things are quiet too long, breaks off endless chases,
     stages "presence" moments (it appears at the end of a corridor, staring),
     plays positional ambient cues so the player can infer where it is,
     and quietly eases off if the player keeps failing (adaptive difficulty). */
'use strict';
(function (S) {
  const U = S.util, T = S.TILE;

  // Survival difficulty presets (monster/resources). Question difficulty is separate.
  S.DIFFICULTY = {
    easy: { label: 'Easy', mWalk: 24, mChase: 54, vision: 6.5, hearing: 0.8, perception: 0.8, memory: 2, dormant: 45, batteryDrain: 0.85, staminaDrain: 24, encounterCooldown: 55, stunTime: 9, skipStun: 4, wrongDamage: 20, catchDamage: 15, enrageTime: 10, grace: 9, lockerCheck: 0.08, followDelay: 14, huntAfter: 85, gateTime: 18, answerTime: 75, maxChase: 18 },
    normal: { label: 'Normal', mWalk: 28, mChase: 63, vision: 7.5, hearing: 1, perception: 1, memory: 2.6, dormant: 30, batteryDrain: 1.15, staminaDrain: 28, encounterCooldown: 45, stunTime: 7, skipStun: 3, wrongDamage: 30, catchDamage: 25, enrageTime: 16, grace: 6, lockerCheck: 0.15, followDelay: 9, huntAfter: 65, gateTime: 22, answerTime: 55, maxChase: 24 },
    hard: { label: 'Hard', mWalk: 32, mChase: 70, vision: 8.5, hearing: 1.2, perception: 1.25, memory: 3.2, dormant: 20, batteryDrain: 1.5, staminaDrain: 31, encounterCooldown: 35, stunTime: 6, skipStun: 2.5, wrongDamage: 35, catchDamage: 30, enrageTime: 20, grace: 4.5, lockerCheck: 0.22, followDelay: 7, huntAfter: 50, gateTime: 26, answerTime: 45, maxChase: 30 },
    nightmare: { label: 'Nightmare', mWalk: 36, mChase: 76, vision: 9.5, hearing: 1.4, perception: 1.5, memory: 4, dormant: 10, batteryDrain: 1.9, staminaDrain: 34, encounterCooldown: 28, stunTime: 5, skipStun: 2, wrongDamage: 45, catchDamage: 40, enrageTime: 25, grace: 3, lockerCheck: 0.3, followDelay: 5, huntAfter: 40, gateTime: 30, answerTime: 35, maxChase: 40 }
  };

  class Director {
    constructor(cfg) {
      this.cfg = cfg;
      this.tension = 0;
      this.sinceEncounter = cfg.encounterCooldown * 0.5; // first catch after a short while can be a question
      this.sinceContact = 0; this.sinceSeen = 0; this.chaseTime = 0;
      this.ambientT = U.rand(12, 25); this.presenceT = U.rand(70, 110);
      this.wrongStreak = 0; this.assistT = 0;
      this.firstWake = true;
    }

    canEncounter() { return this.sinceEncounter >= this.cfg.encounterCooldown; }

    onEncounter(result) {
      this.sinceEncounter = 0; this.sinceContact = 0; this.chaseTime = 0;
      if (result === 'wrong') this.wrongStreak++; else if (result === 'correct') this.wrongStreak = 0;
      if (this.wrongStreak >= 3) { this.assistT = 60; this.wrongStreak = 0; } // ease off: player is struggling
    }
    onMonsterWake() { this.sinceContact = 0; }
    onChaseStart() { this.sinceContact = 0; }

    update(dt, game) {
      const m = game.monster, p = game.player;
      this.sinceEncounter += dt;
      const sameFloor = !m.offFloor && m.floorId === game.floorId;
      const d = sameFloor ? U.dist(m.x, m.y, p.x, p.y) : 99 * T;
      const chasing = sameFloor && (m.state === 'chasing' || m.state === 'attacking');

      // ----- tension -----
      const proximity = U.clamp(1 - d / (14 * T), 0, 1);
      const target = chasing ? 1 : Math.max(proximity * 0.8, ['investigating', 'hunting', 'searching'].includes(m.state) ? 0.35 * proximity + 0.15 : 0);
      this.tension += (target - this.tension) * Math.min(1, dt * (target > this.tension ? 2 : 0.4));
      if (chasing) { this.chaseTime += dt; this.sinceContact = 0; } else this.chaseTime = 0;
      if (m.seesPlayer || chasing) this.sinceSeen = 0; else this.sinceSeen += dt;
      if (!chasing && d > 8 * T) this.sinceContact += dt;

      // ----- adaptive assist -----
      if (this.assistT > 0) { this.assistT -= dt; m.assist = 0.88; } else m.assist = 1;

      // ----- break off endless chases (relief) -----
      if (chasing && this.chaseTime > this.cfg.maxChase && d > 4 * T) {
        const wrongSpot = { x: m.lastKnown.x + U.rand(-6, 6) * T, y: m.lastKnown.y + U.rand(-6, 6) * T };
        m.search(game, wrongSpot.x, wrongSpot.y, 6);
        m.ignoreT = 3;
        this.chaseTime = 0;
      }

      // ----- send it hunting when it's been quiet too long -----
      if (sameFloor && m.state === 'wandering' && this.sinceContact > this.cfg.huntAfter) {
        const room = game.currentRoom;
        const tx = room ? U.randInt(room.x0, room.x1) : p.tx, ty = room ? U.randInt(room.y0, room.y1) : p.ty;
        m.hunt(game, tx * T + 8, ty * T + 8);
        this.sinceContact = 0;
        game.positionalSfx(m.x, m.y, (pan, vol) => S.Audio.monsterCall('growl', pan, Math.max(0.15, vol)), true);
      }

      // ----- presence: let the player glimpse it from afar -----
      this.presenceT -= dt;
      if (this.presenceT <= 0) {
        this.presenceT = U.rand(80, 140);
        if (sameFloor && m.state === 'wandering' && d > 12 * T && this.sinceSeen > 60 && !p.hidden) {
          if (m.appearDistant(game)) { S.Audio.staticBurst(0.12, 0.4); game.distort(0.8); }
        }
      }

      // ----- ambient cues (positional — tells the player roughly where it is) -----
      this.ambientT -= dt;
      if (this.ambientT <= 0) {
        this.ambientT = U.rand(14, 32) * (this.tension > 0.5 ? 2 : 1);
        if (!chasing) {
          const r = Math.random();
          const src = sameFloor ? m : { x: p.x + U.rand(-200, 200), y: p.y + U.rand(-120, 120) };
          const pan = U.clamp((src.x - p.x) / (10 * T), -1, 1);
          if (r < 0.35) S.Audio.impact(pan, 0.35);
          else if (r < 0.65) S.Audio.creak(pan, 0.3);
          else if (r < 0.85) S.Audio.whisper(U.rand(-1, 1), 0.08, 2);
          else if (sameFloor) S.Audio.monsterCall('murmur', pan, 0.25, true);
        }
      }

      // ----- music / heartbeat -----
      S.Audio.setChase(chasing ? 1 : (sameFloor && ['investigating', 'hunting'].includes(m.state) && d < 9 * T ? 0.3 : 0));
      S.Audio.setHeartbeat(sameFloor && m.state !== 'dormant' ? U.clamp(1 - d / (7 * T), 0, 1) * (p.hidden ? 1.2 : 1) : 0);
    }

    serialize() { return { sinceEncounter: this.sinceEncounter }; }
  }
  S.Director = Director;
})(window.SOD);
