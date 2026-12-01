/* lighting.js — darkness, ray-cast shadows, stepped (posterised) light falloff.
   Drawn into a half-resolution buffer then scaled up with nearest-neighbour so shadows
   stay chunky and pixelated instead of smooth gradients. */
'use strict';
(function (S) {
  const U = S.util, T = S.TILE, W = S.World, C = S.Collision;
  const SCALE = 0.5;
  let buf, bctx;

  const staticBlock = (floor, tx, ty) => { const c = W.tile(floor, tx, ty); return W.isWallChar(c) || c === 'b' || (W.isDoorChar(c) && floor.doors[c].hidden); };
  const dynamicBlock = (floor, tx, ty) => W.blocksSight(floor, tx, ty);

  const losBlock = (floor, tx, ty) => { const c = W.tile(floor, tx, ty); if (W.isDoorChar(c)) return !floor.doors[c].open; return W.isWallChar(c); };

  function visibilityPoly(floor, x, y, radius, a0, a1, rays, blockFn, ext = 3) {
    const pts = [];
    for (let i = 0; i <= rays; i++) {
      const a = a0 + (a1 - a0) * (i / rays);
      const d = C.castRay(floor, x, y, a, radius, blockFn);
      const e = d < radius ? ext : 0; // extend into the wall so its face is lit/visible
      pts.push(x + Math.cos(a) * (d + e), y + Math.sin(a) * (d + e));
    }
    return pts;
  }

  const Lighting = S.Lighting = {
    init() {
      buf = U.makeCanvas(Math.ceil(S.VIEW_W * SCALE), Math.ceil(S.VIEW_H * SCALE));
      bctx = buf.getContext('2d');
    },

    build(floor) {
      for (const l of floor.lights) {
        const x = l.x * T + 8, y = l.y * T + 8;
        l.px = x; l.py = y;
        l.poly = visibilityPoly(floor, x, y, l.r, 0, Math.PI * 2, 90, staticBlock);
      }
    },

    // Animate light levels: flicker, strobe, emergency pulse, and panic near the monster.
    update(dt, game) {
      const f = game.floor, m = game.monster, t = game.time;
      for (const l of f.lights) {
        l.timer -= dt;
        const on = W.lightOn(l, game.world);
        if (!on) { l.level = 0; continue; }
        const nearMonster = !m.offFloor && m.floorId === f.id && U.dist(m.x, m.y, l.px, l.py) < 5 * T && m.state !== 'dormant';
        switch (l.type) {
          case 'flicker':
            if (l.timer <= 0) { const off = Math.random() < 0.3; l.level = off ? U.rand(0, 0.25) : 1; l.timer = off ? U.rand(0.04, 0.18) : U.rand(0.4, 3.5); }
            break;
          case 'strobe':
            if (l.timer <= 0) { const on2 = Math.random() < 0.25; l.level = on2 ? 1 : 0.05; l.timer = on2 ? U.rand(0.05, 0.25) : U.rand(0.5, 2.5); }
            break;
          case 'red': l.level = 0.65 + 0.25 * Math.sin(t * 2 + l.px); break;
          case 'alarm': l.level = game.world.flags.gateOpening ? (Math.sin(t * 7) > 0 ? 1 : 0.1) : 0.6; break;
          default: l.level = 0.92 + Math.random() * 0.06;
        }
        if (nearMonster && l.type !== 'red' && Math.random() < 0.25) l.level = Math.random() * 0.3; // lights die around it
      }
    },

    // Is this point lit by a fixture? (the monster spots lit players from further away)
    litAt(floor, x, y) {
      for (const l of floor.lights) if (l.level > 0.5 && U.dist(x, y, l.px, l.py) < l.r * 0.7 && C.lineOfSight(floor, x, y, l.px, l.py)) return true;
      return false;
    },

    render(ctx, game, cam) {
      const f = game.floor, p = game.player;
      const dark = f.id === 'B1' ? 0.95 : 0.9;
      bctx.setTransform(1, 0, 0, 1, 0, 0);
      bctx.globalCompositeOperation = 'source-over';
      bctx.fillStyle = 'rgba(9,9,13,' + dark + ')';
      bctx.fillRect(0, 0, buf.width, buf.height);
      bctx.globalCompositeOperation = 'destination-out';
      bctx.setTransform(SCALE, 0, 0, SCALE, -cam.x * SCALE, -cam.y * SCALE);

      const vx0 = cam.x - 80, vy0 = cam.y - 80, vx1 = cam.x + S.VIEW_W + 80, vy1 = cam.y + S.VIEW_H + 80;
      const tinted = [];
      for (const l of f.lights) {
        if (l.level <= 0.02 || l.px < vx0 || l.px > vx1 || l.py < vy0 || l.py > vy1) continue;
        this.stepped(l.poly, l.px, l.py, l.r, l.level, [0.38, 0.32, 0.22]);
        if (l.type === 'red' || l.type === 'alarm') tinted.push(l);
      }

      // Flashlight cone (dynamic shadows: doors, bookshelves, walls)
      if (p.flashlight && !p.hidden && p.battery > 0) {
        const range = 118 * p.flashFlicker, spread = 0.46;
        const poly = visibilityPoly(f, p.x, p.y - 4, range, p.angle - spread, p.angle + spread, 36, dynamicBlock);
        poly.unshift(p.x, p.y - 4);
        this.stepped(poly, p.x, p.y - 4, range, p.flashFlicker, [0.45, 0.33, 0.2]);
      }
      // A little personal light so you can always see yourself
      const pr = p.hidden ? 10 : 22;
      bctx.fillStyle = 'rgba(0,0,0,0.5)';
      bctx.beginPath(); bctx.arc(p.x, p.y - 6, pr, 0, Math.PI * 2); bctx.fill();
      bctx.fillStyle = 'rgba(0,0,0,0.3)';
      bctx.beginPath(); bctx.arc(p.x, p.y - 6, pr * 0.55, 0, Math.PI * 2); bctx.fill();

      // Line-of-sight mask: whatever the player cannot see from where they stand stays dark,
      // even if a light is on in there. Walls and closed doors hide rooms.
      if (!p.hidden) {
        bctx.globalCompositeOperation = 'source-over';
        const vis = visibilityPoly(f, p.x, p.y - 6, 360, 0, Math.PI * 2, 180, losBlock, 13);
        bctx.fillStyle = 'rgba(9,9,13,0.9)';
        bctx.beginPath();
        bctx.rect(cam.x - 20, cam.y - 20, S.VIEW_W + 40, S.VIEW_H + 40);
        bctx.moveTo(vis[0], vis[1]);
        for (let i = 2; i < vis.length; i += 2) bctx.lineTo(vis[i], vis[i + 1]);
        bctx.closePath();
        bctx.fill('evenodd');
      }
      ctx.drawImage(buf, 0, 0, buf.width, buf.height, 0, 0, buf.width / SCALE, buf.height / SCALE);

      // Coloured wash for emergency lighting
      if (tinted.length) {
        ctx.save();
        ctx.translate(-cam.x, -cam.y);
        for (const l of tinted) {
          ctx.globalAlpha = 0.14 * l.level;
          ctx.fillStyle = S.PAL.red;
          ctx.beginPath(); ctx.moveTo(l.poly[0], l.poly[1]);
          for (let i = 2; i < l.poly.length; i += 2) ctx.lineTo(l.poly[i], l.poly[i + 1]);
          ctx.closePath(); ctx.fill();
        }
        ctx.restore();
      }
    },

    // Three concentric bands clipped to the visibility polygon → posterised light.
    stepped(poly, x, y, r, level, alphas) {
      bctx.save();
      bctx.beginPath();
      bctx.moveTo(poly[0], poly[1]);
      for (let i = 2; i < poly.length; i += 2) bctx.lineTo(poly[i], poly[i + 1]);
      bctx.closePath();
      bctx.clip();
      const radii = [r, r * 0.68, r * 0.38];
      for (let i = 0; i < 3; i++) {
        bctx.fillStyle = 'rgba(0,0,0,' + (alphas[i] * level) + ')';
        bctx.beginPath(); bctx.arc(x, y, radii[i], 0, Math.PI * 2); bctx.fill();
      }
      bctx.restore();
    }
  };
})(window.SOD);
