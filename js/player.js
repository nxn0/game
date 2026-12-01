/* player.js — movement, stamina, flashlight battery, footsteps/noise, hiding. */
'use strict';
(function (S) {
  const U = S.util, T = S.TILE, In = S.Input;
  const WALK = 46, SPRINT = 82;

  class Player {
    constructor(x, y) {
      this.x = x; this.y = y; this.hw = 4; this.hh = 3;
      this.dir = 'down'; this.angle = Math.PI / 2; this.targetAngle = this.angle;
      this.moving = false; this.sprinting = false; this.exhausted = false;
      this.health = 100; this.stamina = 100; this.battery = 100;
      this.flashlight = true; this.flashFlicker = 1;
      this.hidden = false; this.hideSpot = null;
      this.animT = 0; this.stepT = 0; this.staminaDelay = 0;
      this.hurtT = 0; this.listenT = 0;
    }

    get tx() { return Math.floor(this.x / T); }
    get ty() { return Math.floor(this.y / T); }

    update(dt, game) {
      const cfg = game.cfg;
      if (this.hurtT > 0) this.hurtT -= dt;

      // Battery drain + low-battery flicker
      if (this.flashlight && !this.hidden) {
        this.battery = Math.max(0, this.battery - cfg.batteryDrain * dt);
        if (this.battery <= 0) { this.flashlight = false; game.toast('The flashlight dies.'); S.Audio.click(); }
      }
      this.flashFlicker = this.battery < 15 ? (Math.random() < 0.12 ? 0.2 : 1) : (Math.random() < 0.004 ? 0.4 : 1);

      if (this.hidden) { this.moving = false; this.regen(dt); return; }

      let ix = 0, iy = 0;
      if (In.held('left')) ix -= 1;
      if (In.held('right')) ix += 1;
      if (In.held('up')) iy -= 1;
      if (In.held('down')) iy += 1;
      this.moving = !!(ix || iy);

      const wantSprint = In.held('sprint') && this.moving && !this.exhausted;
      this.sprinting = wantSprint && this.stamina > 0;
      if (this.sprinting) {
        this.stamina = Math.max(0, this.stamina - cfg.staminaDrain * dt);
        this.staminaDelay = 0.9;
        if (this.stamina <= 0) { this.exhausted = true; S.Audio.whisper(0, 0.12, 0.6); }
      } else this.regen(dt);
      if (this.exhausted && this.stamina > 35) this.exhausted = false;

      if (this.moving) {
        const len = Math.hypot(ix, iy);
        let speed = this.sprinting ? SPRINT : WALK;
        if (this.exhausted) speed *= 0.8;
        if (this.health < 30) speed *= 0.9;
        S.Collision.move(game.world, game.floor, this, (ix / len) * speed * dt, (iy / len) * speed * dt, 'player');
        this.targetAngle = Math.atan2(iy, ix);
        if (Math.abs(ix) > 0) this.dir = ix > 0 ? 'right' : 'left'; else this.dir = iy > 0 ? 'down' : 'up';
        this.animT += dt * (this.sprinting ? 11 : 7);

        // footsteps → sound + noise the monster can hear
        this.stepT -= dt;
        if (this.stepT <= 0) {
          this.stepT = this.sprinting ? 0.27 : 0.42;
          const surf = game.surfaceAt(this.x, this.y);
          const water = surf === 'water';
          S.Audio.step(surf, this.sprinting ? 0.32 : 0.16, 0);
          const radius = (this.sprinting ? 9 : 3) * (water ? 1.8 : 1) * T;
          game.emitNoise(this.x, this.y, radius, this.sprinting ? 'sprint' : 'step');
        }
      } else { this.animT = 0; this.stepT = 0.1; }

      // Flashlight follows facing, with a slight lag for weight.
      this.angle += U.angleDiff(this.angle, this.targetAngle) * Math.min(1, dt * 12);
    }

    regen(dt) {
      if (this.staminaDelay > 0) this.staminaDelay -= dt;
      else this.stamina = Math.min(100, this.stamina + (this.hidden ? 30 : 20) * dt);
    }

    frame() { return this.moving ? 1 + (Math.floor(this.animT) % 2) : 0; }

    draw(ctx) {
      if (this.hidden) return;
      const spr = S.Sprites.player[this.dir][this.frame()];
      const bob = this.moving && Math.floor(this.animT) % 2 ? -1 : 0;
      const x = Math.round(this.x - 6), y = Math.round(this.y - 14 + bob);
      ctx.fillStyle = 'rgba(9,9,13,0.6)';
      ctx.fillRect(Math.round(this.x - 4), Math.round(this.y + 1), 8, 2);
      if (this.hurtT > 0 && Math.floor(this.hurtT * 20) % 2) return; // damage blink
      ctx.drawImage(spr, x, y);
    }

    serialize() { return { x: this.x, y: this.y, health: this.health, stamina: this.stamina, battery: this.battery, flashlight: this.flashlight, dir: this.dir }; }
    static restore(d) { const p = new Player(d.x, d.y); Object.assign(p, d); p.hidden = false; return p; }
  }
  S.Player = Player;
})(window.SOD);
