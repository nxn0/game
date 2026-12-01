/* renderer.js — composes each frame: baked map → dynamic tiles → actors → dust/fog →
   lighting → glows → post effects → HUD. Also draws the animated main-menu scene. */
'use strict';
(function (S) {
  const U = S.util, T = S.TILE, P = S.PAL, F = S.Font, VW = S.VIEW_W, VH = S.VIEW_H, W = S.World;
  let vignette = null, grain = [], fog = null, menuStatic = null, screenCache = new Map();

  function buildVignette() {
    vignette = U.makeCanvas(VW, VH);
    const c = vignette.getContext('2d');
    // stepped (posterised) vignette — no smooth gradients
    const steps = [[0.0, 0.32], [0.06, 0.22], [0.12, 0.14], [0.18, 0.07]];
    for (const [inset, a] of steps) {
      c.fillStyle = 'rgba(9,9,13,' + a + ')';
      const ix = Math.floor(VW * inset * 0.5), iy = Math.floor(VH * inset * 0.5);
      c.fillRect(0, 0, VW, iy + 6); c.fillRect(0, VH - iy - 6, VW, iy + 6);
      c.fillRect(0, 0, ix + 8, VH); c.fillRect(VW - ix - 8, 0, ix + 8, VH);
    }
  }
  function buildGrain() {
    for (let k = 0; k < 4; k++) {
      const g = U.makeCanvas(VW, VH), c = g.getContext('2d');
      for (let i = 0; i < 900; i++) { c.fillStyle = Math.random() < 0.5 ? 'rgba(199,197,184,0.06)' : 'rgba(9,9,13,0.12)'; c.fillRect(Math.random() * VW | 0, Math.random() * VH | 0, 1, 1); }
      grain.push(g);
    }
  }
  function buildFog() {
    fog = U.makeCanvas(96, 54);
    const c = fog.getContext('2d');
    for (let y = 0; y < 54; y++) for (let x = 0; x < 96; x++) {
      const v = (Math.sin(x * 0.21 + Math.sin(y * 0.3) * 2) + Math.sin(y * 0.17 + x * 0.05) + U.hash2(x, y, 9) * 0.8) / 2.8;
      if (v > 0.25) { c.fillStyle = 'rgba(85,89,104,' + (v > 0.5 ? 0.16 : 0.08) + ')'; c.fillRect(x, y, 1, 1); }
    }
  }

  const R = S.Renderer = {};

  R.render = function (ctx, g, t) {
    if (!vignette) { buildVignette(); buildGrain(); buildFog(); }
    const f = g.floor;
    let sx = 0, sy = 0;
    if (g.shakeT > 0) { sx = U.rand(-g.shakeMag, g.shakeMag); sy = U.rand(-g.shakeMag, g.shakeMag); }
    const cx = Math.round(U.clamp(g.cam.x + sx, 0, f.w * T - VW)), cy = Math.round(U.clamp(g.cam.y + sy, 0, f.h * T - VH));

    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = P.black; ctx.fillRect(0, 0, VW, VH);
    ctx.drawImage(f.mapCanvas, cx, cy, VW, VH, 0, 0, VW, VH);

    ctx.save();
    ctx.translate(-cx, -cy);
    const onScreen = (x, y, m = 16) => x > cx - m && x < cx + VW + m && y > cy - m && y < cy + VH + m;

    // --- dynamic tiles
    for (const k in f.doors) { const d = f.doors[k]; if (onScreen(d.x * T, d.y * T)) S.Tiles.drawDoor(ctx, d, d.x * T, d.y * T); }
    if (f.id === 'B1') for (let y = 15; y <= 17; y++) S.Tiles.drawGate(ctx, 51 * T, y * T, g.world.flags.gateOpen ? 1 : g.world.flags.gateProgress, t);
    drawScreens(ctx, g, t, cx, cy);

    // --- entities
    for (const e of f.entities) {
      if (e.taken) continue;
      const x = e.x * T, y = e.y * T;
      if (!onScreen(x, y)) continue;
      if (e.type === 'item') ctx.drawImage(S.Sprites.items[e.item], x + 4, y + 3 + Math.round(Math.sin(t * 2 + e.x)));
      else if (e.type === 'note') ctx.drawImage(S.Sprites.items.note, x + 4, y + 4);
      else if (e.type === 'breaker') {
        ctx.fillStyle = P.black; ctx.fillRect(x + 4, y + 3, 8, 9);
        ctx.fillStyle = g.world.flags.power ? P.green : (Math.floor(t * 2) % 2 ? P.red : P.dred); ctx.fillRect(x + 6, y + 5, 2, 2);
        ctx.fillStyle = P.lgrey; ctx.fillRect(x + 9, y + (g.world.flags.power ? 4 : 8), 2, 3);
      } else if (e.type === 'gate' && !g.world.flags.gateOpen) {
        ctx.fillStyle = g.world.flags.power ? (g.world.flags.gateOpening ? P.amber : P.green) : P.dred;
        ctx.fillRect(x - 3, y - 2, 2, 2);
      }
    }

    // --- actors, y-sorted
    const m = g.monster;
    const actors = [g.player];
    if (!m.offFloor && m.floorId === f.id) actors.push(m);
    actors.sort((a, b) => a.y - b.y);
    for (const a of actors) a.draw(ctx, t);

    // --- dust motes (only visible where light reaches)
    ctx.fillStyle = 'rgba(199,197,184,0.45)';
    for (const d of g.particles) if (Math.sin(d.a * 1.3) > -0.3) ctx.fillRect(Math.round(d.x), Math.round(d.y), 1, 1);
    ctx.restore();

    // --- drifting fog
    const fogA = f.id === 'B1' ? 1 : 0.6;
    ctx.globalAlpha = fogA;
    const fx = -((cx * 0.5 + t * 4) % (96 * 4)), fy = -((cy * 0.5 + t * 1.5) % (54 * 4));
    for (let ox = fx; ox < VW; ox += 96 * 4) for (let oy = fy; oy < VH; oy += 54 * 4) ctx.drawImage(fog, ox, oy, 96 * 4, 54 * 4);
    ctx.globalAlpha = 1;

    // --- lighting
    S.Lighting.render(ctx, g, { x: cx, y: cy });

    // --- glows on top of darkness
    ctx.save(); ctx.translate(-cx, -cy);
    if (!m.offFloor && m.floorId === f.id) m.drawEyes(ctx, g, t);
    for (const e of f.entities) { // faint glints so items can be found
      if (e.taken || e.type !== 'item') continue;
      const d = U.dist(e.x * T + 8, e.y * T + 8, g.player.x, g.player.y);
      if (d < 5 * T && Math.sin(t * 3 + e.x * 7) > 0.9) { ctx.fillStyle = P.amber; ctx.fillRect(e.x * T + 9, e.y * T + 4, 1, 1); }
    }
    ctx.restore();

    // --- hiding view: locker slats
    if (g.player.hidden) {
      ctx.fillStyle = 'rgba(9,9,13,0.94)';
      ctx.fillRect(0, 0, VW, 70); ctx.fillRect(0, 110, VW, VH - 110);
      ctx.fillRect(0, 70, 110, 40); ctx.fillRect(210, 70, VW - 210, 40);
      for (let y = 70; y < 110; y += 8) ctx.fillRect(110, y + 3, 100, 5);
      ctx.fillStyle = 'rgba(9,9,13,0.45)';
      for (let y = 70; y < 110; y += 8) ctx.fillRect(110, y, 100, 3);
    }

    postFX(ctx, g, t);
    drawHUD(ctx, g, t);
  };

  // Computer monitors: idle static, dead screens, the faculty terminal, security cams.
  function drawScreens(ctx, g, t, cx, cy) {
    const f = g.floor;
    if (!screenCache.has(f)) {
      const list = [];
      for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if (f.grid[y][x] === 'C') list.push({ x, y, kind: U.hash2(x, y, 5) < 0.35 ? 'dead' : U.hash2(x, y, 6) < 0.5 ? 'idle' : 'static' });
      screenCache.set(f, list);
    }
    const term = f.entities.find((e) => e.type === 'terminal');
    for (const s of screenCache.get(f)) {
      const x = s.x * T + 5, y = s.y * T + 2;
      if (x < cx - 16 || x > cx + VW + 16 || y < cy - 16 || y > cy + VH + 16) continue;
      const isTerm = term && term.x === s.x && term.y === s.y;
      const sec = f.id === 'F1' && s.y === 16 && s.x >= 14 && s.x <= 18;
      if (isTerm) {
        ctx.fillStyle = g.terminalLock > 0 ? (Math.floor(t * 4) % 2 ? P.red : P.dred) : term.used ? P.dgreen : P.green;
        ctx.fillRect(x, y, 6, 4);
        ctx.fillStyle = P.black;
        for (let i = 0; i < 3; i++) ctx.fillRect(x + 1, y + 1 + i, 1 + ((Math.floor(t * 3) + i) % 4), 1);
      } else if (sec) {
        for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 6; xx++) { ctx.fillStyle = Math.random() < 0.5 ? P.grey : P.dgrey; ctx.fillRect(x + xx, y + yy, 1, 1); }
      } else if (s.kind === 'idle') {
        ctx.fillStyle = Math.sin(t * 0.8 + s.x) > 0.9 ? P.navy : P.dblue; ctx.fillRect(x, y, 6, 4);
        if (Math.floor(t * 2 + s.x) % 2) { ctx.fillStyle = P.lgrey; ctx.fillRect(x + 1, y + 1, 1, 1); }
      } else if (s.kind === 'static' && Math.sin(t * 0.3 + s.x * 3) > 0) {
        for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 6; xx++) if (Math.random() < 0.4) { ctx.fillStyle = P.grey; ctx.fillRect(x + xx, y + yy, 1, 1); }
      }
    }
  }

  function postFX(ctx, g, t) {
    const m = g.monster, p = g.player;
    const st = S.Save.settings;
    let distort = g.distortT > 0 ? 1 : 0;
    if (!m.offFloor && m.floorId === g.floorId && st.distortion) {
      const d = U.dist(m.x, m.y, p.x, p.y);
      if (d < 4 * T && m.state !== 'stunned') distort = Math.max(distort, 1 - d / (4 * T));
    }
    if (distort > 0 && st.distortion) {
      const n = Math.floor(2 + distort * 6);
      for (let i = 0; i < n; i++) {
        const y = Math.floor(Math.random() * VH), h = 1 + Math.floor(Math.random() * 5), off = Math.round(U.rand(-4, 4) * distort);
        ctx.drawImage(ctx.canvas, 0, y, VW, h, off, y, VW, h);
      }
      if (Math.random() < 0.15 * distort) { ctx.fillStyle = 'rgba(159,48,59,0.08)'; ctx.fillRect(0, 0, VW, VH); }
    }
    if (g.flashT > 0) { ctx.fillStyle = 'rgba(159,48,59,' + (g.flashT * 1.2) + ')'; ctx.fillRect(0, 0, VW, VH); }
    if (p.health < 35) { // pulsing red edges
      const a = (0.12 + 0.1 * Math.sin(t * 4)) * (1 - p.health / 35);
      ctx.fillStyle = 'rgba(159,48,59,' + a + ')';
      ctx.fillRect(0, 0, VW, 6); ctx.fillRect(0, VH - 6, VW, 6); ctx.fillRect(0, 0, 8, VH); ctx.fillRect(VW - 8, 0, 8, VH);
    }
    ctx.drawImage(vignette, 0, 0);
    if (st.crt) ctx.drawImage(grain[Math.floor(t * 12) % 4], 0, 0);
  }

  // ----------------------------------------------------------------- HUD
  const ICON = {
    heart: ['.r.r.', 'rrrrr', 'rrrrr', '.rrr.', '..r..'],
    bolt: ['.aa..', 'aaaa.', 'a..a.', 'aaaa.', 'aaaa.'],
    run: ['..f..', '.fff.', 'f.f..', '.f.f.', 'f...f']
  };
  function icon(ctx, rows, x, y) {
    for (let j = 0; j < rows.length; j++) for (let i = 0; i < rows[j].length; i++) { const c = S.SPRITE_PAL[rows[j][i]]; if (c) { ctx.fillStyle = c; ctx.fillRect(x + i, y + j, 1, 1); } }
  }
  function bar(ctx, x, y, w, v, col, low) {
    ctx.fillStyle = P.black; ctx.fillRect(x - 1, y - 1, w + 2, 5);
    ctx.fillStyle = P.dgrey; ctx.fillRect(x, y, w, 3);
    ctx.fillStyle = low ? P.red : col; ctx.fillRect(x, y, Math.round(w * U.clamp(v / 100, 0, 1)), 3);
  }
  function box(ctx, x, y, w, h) { ctx.fillStyle = 'rgba(9,9,13,0.78)'; ctx.fillRect(x, y, w, h); ctx.fillStyle = P.dgrey; ctx.fillRect(x, y, w, 1); ctx.fillRect(x, y + h - 1, w, 1); }

  function drawHUD(ctx, g, t) {
    const p = g.player, m = g.monster;
    // vitals
    box(ctx, 3, 3, 52, 25);
    icon(ctx, ICON.heart, 6, 6); bar(ctx, 14, 7, 37, p.health, P.red, false);
    icon(ctx, ICON.bolt, 6, 13); bar(ctx, 14, 14, 37, p.battery, p.flashlight ? P.amber : P.brown, p.battery < 15 && Math.floor(t * 3) % 2);
    icon(ctx, ICON.run, 6, 20); bar(ctx, 14, 21, 37, p.stamina, p.exhausted ? P.dgreen : P.green, false);

    // objective
    const obj = g.objective;
    if (obj) {
      const lines = F.wrap(obj.text, 26);
      const w = Math.max(...lines.map((l) => F.measure(l))) + 8;
      box(ctx, VW - w - 3, 3, w, 10 + lines.length * 7);
      F.draw(ctx, 'OBJECTIVE', VW - w + 1, 5, P.grey);
      lines.forEach((l, i) => F.draw(ctx, l, VW - w + 1, 12 + i * 7, P.white));
    }

    // gate progress
    const fl = g.world.flags;
    if (fl.gateOpening && !fl.gateOpen) {
      F.drawCentered(ctx, 'GATE ' + Math.floor(fl.gateProgress * 100) + '%', VW / 2, 5, P.amber, 1, P.black);
      ctx.fillStyle = P.black; ctx.fillRect(VW / 2 - 31, 12, 62, 4);
      ctx.fillStyle = P.amber; ctx.fillRect(VW / 2 - 30, 13, Math.round(60 * fl.gateProgress), 2);
    }

    // escape window / enraged
    const sameFloor = !m.offFloor && m.floorId === g.floorId;
    if (sameFloor && m.state === 'stunned' && m.stunT > 0.3) F.drawCentered(ctx, 'ESCAPE ' + m.stunT.toFixed(1), VW / 2, 22, P.red, 2, P.black);
    else if (sameFloor && m.enragedT > 0 && Math.floor(t * 2) % 2) F.drawCentered(ctx, 'IT IS ENRAGED', VW / 2, 22, P.red, 1, P.black);

    // room name
    if (g.roomT > 0) {
      const a = Math.min(1, g.roomT);
      ctx.globalAlpha = a;
      F.draw(ctx, g.currentRoomName, 6, VH - 18, P.white, 1, P.black);
      F.draw(ctx, g.floor.name, 6, VH - 11, P.grey, 1, P.black);
      ctx.globalAlpha = 1;
    }

    // bag
    const n = g.inventory.list().reduce((a, b) => a + b.count, 0);
    F.draw(ctx, '[Q] BAG ' + n, VW - F.measure('[Q] BAG ' + n) - 5, VH - 9, P.grey, 1, P.black);

    // prompt
    if (g.prompt && g.state === 'play') {
      const txt = '[' + g.prompt.key + '] ' + g.prompt.label;
      const w = F.measure(txt) + 8;
      box(ctx, VW / 2 - w / 2, VH - 22, w, 11);
      F.draw(ctx, txt, VW / 2 - w / 2 + 4, VH - 19, P.white);
    }

    // toasts
    let ty = VH - 34;
    for (let i = g.toasts.length - 1; i >= 0; i--) {
      const tt = g.toasts[i];
      const lines = F.wrap(tt.text, 60);
      ctx.globalAlpha = Math.min(1, tt.t * 2);
      for (let j = lines.length - 1; j >= 0; j--) { F.drawCentered(ctx, lines[j], VW / 2, ty, P.white, 1, P.black); ty -= 7; }
      ty -= 3;
      ctx.globalAlpha = 1;
    }

    // listening: a vague sense of direction
    if (g.listenT > 0) {
      const a = Math.min(1, g.listenT);
      ctx.globalAlpha = a;
      if (!sameFloor) F.drawCentered(ctx, m.offFloor ? 'FOOTSTEPS... ON THE STAIRS?' : 'NOTHING. IT IS NOT ON THIS FLOOR.', VW / 2, 40, P.grey, 1, P.black);
      else {
        const d = U.dist(m.x, m.y, p.x, p.y);
        if (d > 22 * T) F.drawCentered(ctx, 'SILENCE.', VW / 2, 40, P.grey, 1, P.black);
        else {
          const ang = Math.atan2(m.y - p.y, m.x - p.x) + Math.sin(g.time * 3) * 0.15;
          const rx = VW / 2 + Math.cos(ang) * 70, ry = VH / 2 + Math.sin(ang) * 55;
          ctx.fillStyle = d < 8 * T ? P.red : P.grey;
          for (let i = 0; i < 4; i++) ctx.fillRect(Math.round(rx + Math.cos(ang) * i * 2), Math.round(ry + Math.sin(ang) * i * 2), 2, 2);
          F.drawCentered(ctx, d < 8 * T ? 'CLOSE.' : d < 15 * T ? 'NEAR.' : 'DISTANT.', Math.round(rx), Math.round(ry) + 6, ctx.fillStyle, 1, P.black);
        }
      }
      ctx.globalAlpha = 1;
    }

    if (!p.flashlight && p.battery <= 0) F.drawCentered(ctx, 'NO LIGHT', VW / 2, VH - 44, P.dred, 1, P.black);
  }

  // ----------------------------------------------------------------- MENU SCENE
  function buildMenuStatic() {
    menuStatic = U.makeCanvas(VW, VH);
    const c = menuStatic.getContext('2d');
    // building silhouette
    c.fillStyle = P.black;
    c.fillRect(30, 78, 260, 80);
    c.fillRect(130, 48, 60, 40); // tower
    c.fillRect(150, 36, 20, 14);
    for (let x = 30; x < 290; x += 6) c.fillRect(x, 75, 3, 3); // parapet
    c.fillStyle = P.dgrey; c.fillRect(154, 40, 12, 8); c.fillStyle = P.black; c.fillRect(159, 41, 1, 4); c.fillRect(159, 44, 4, 1); // stopped clock
    // ground + fence
    c.fillStyle = '#0B0E16'; c.fillRect(0, 150, VW, 30);
    c.fillStyle = P.black;
    for (let x = 0; x < VW; x += 5) c.fillRect(x, 140 + (x % 2), 1, 14);
    c.fillRect(0, 143, VW, 1); c.fillRect(0, 149, VW, 1);
    // dead tree
    const branch = (x, y, len, ang, w) => {
      if (len < 3) return;
      for (let i = 0; i < len; i++) c.fillRect(Math.round(x + Math.cos(ang) * i), Math.round(y + Math.sin(ang) * i), w, w);
      const ex = x + Math.cos(ang) * len, ey = y + Math.sin(ang) * len;
      branch(ex, ey, len * 0.7, ang - 0.5 + U.hash2(len | 0, x | 0, 3) * 0.3, Math.max(1, w - 1));
      branch(ex, ey, len * 0.6, ang + 0.45, Math.max(1, w - 1));
    };
    branch(22, 160, 30, -Math.PI / 2 - 0.1, 3);
    branch(300, 162, 22, -Math.PI / 2 + 0.15, 2);
  }

  const windows = [];
  for (let r = 0; r < 4; r++) for (let col = 0; col < 14; col++) {
    const x = 38 + col * 18, y = 84 + r * 16;
    if (x > 125 && x < 192 && r < 1) continue;
    windows.push({ x, y, k: U.hash2(col, r, 1) });
  }

  R.drawMenu = function (ctx, t) {
    if (!menuStatic) { buildMenuStatic(); if (!vignette) { buildVignette(); buildGrain(); buildFog(); } }
    ctx.globalAlpha = 1;
    ctx.fillStyle = P.dblue; ctx.fillRect(0, 0, VW, VH);
    ctx.fillStyle = P.navy; ctx.fillRect(0, 100, VW, 50);
    // stars
    for (let i = 0; i < 70; i++) {
      const x = Math.floor(U.hash2(i, 0, 7) * VW), y = Math.floor(U.hash2(i, 1, 7) * 90);
      if (Math.sin(t * (1 + U.hash2(i, 2, 7) * 3) + i) > -0.2) { ctx.fillStyle = U.hash2(i, 3, 7) < 0.3 ? P.white : P.grey; ctx.fillRect(x, y, 1, 1); }
    }
    // moon
    const mx = 262, my = 30;
    for (let y = -11; y <= 11; y++) for (let x = -11; x <= 11; x++) if (x * x + y * y <= 121) { ctx.fillStyle = (x * x + y * y > 100) ? P.lgrey : (U.hash2(x, y, 4) < 0.08 ? P.grey : P.white); ctx.fillRect(mx + x, my + y, 1, 1); }
    // clouds
    for (let i = 0; i < 5; i++) {
      const cx = ((t * (3 + i) + i * 90) % (VW + 120)) - 60, cy = 18 + i * 9;
      ctx.fillStyle = i % 2 ? P.navy : '#1E2B44';
      ctx.fillRect(Math.round(cx), cy, 48, 3); ctx.fillRect(Math.round(cx) + 8, cy - 2, 26, 2); ctx.fillRect(Math.round(cx) + 14, cy + 3, 30, 2);
    }
    ctx.drawImage(menuStatic, 0, 0);
    // windows
    const ghostWin = Math.floor(t / 7) % windows.length;
    windows.forEach((w, i) => {
      let col = null;
      if (w.k < 0.12) col = Math.sin(t * 9 + i) > 0.2 ? P.amber : P.brown;
      else if (w.k < 0.2) col = Math.random() < 0.95 ? P.green : P.dgreen;
      else if (w.k < 0.3) col = P.dgrey;
      ctx.fillStyle = col || '#0F1420'; ctx.fillRect(w.x, w.y, 8, 9);
      ctx.fillStyle = P.black; ctx.fillRect(w.x + 3, w.y, 1, 9); ctx.fillRect(w.x, w.y + 4, 8, 1);
      if (i === ghostWin && (t % 7) > 3 && (t % 7) < 6) { // the Examiner, watching from a lit window
        ctx.fillStyle = P.amber; ctx.fillRect(w.x, w.y, 8, 9);
        ctx.drawImage(S.Sprites.monster.silhouette, 0, 0, 14, 12, w.x - 3, w.y + 1, 14, 12);
        ctx.fillStyle = P.black; ctx.fillRect(w.x - 3, w.y - 3, 14, 4); ctx.fillRect(w.x - 3, w.y + 9, 14, 4);
      }
    });
    // rain
    ctx.fillStyle = 'rgba(124,127,140,0.35)';
    for (let i = 0; i < 60; i++) {
      const x = (U.hash2(i, 9, 2) * VW + t * 40) % VW, y = (U.hash2(i, 8, 2) * VH + t * 160 + i * 13) % VH;
      ctx.fillRect(Math.round(x), Math.round(y), 1, 3);
    }
    // ground fog
    ctx.globalAlpha = 0.9;
    for (let k = 0; k < 2; k++) ctx.drawImage(fog, ((t * (6 + k * 4)) % (96 * 4)) - 96 * 4, 110 - k * 10, 96 * 8, 54 * 1.5);
    ctx.globalAlpha = 1;
    // lightning
    const lt = t % 13;
    if (lt > 12.2 && lt < 12.3 || lt > 12.45 && lt < 12.5) { ctx.fillStyle = 'rgba(199,197,184,0.25)'; ctx.fillRect(0, 0, VW, VH); }
    // title (drawn here so it stays pixel-perfect)
    const title = 'STUDY OR DIE';
    const jitter = Math.random() < 0.04 ? U.randInt(-2, 2) : 0;
    F.drawCentered(ctx, title, VW / 2 + jitter, 14, P.dred, 4, null);
    F.drawCentered(ctx, title, VW / 2 - 1 + jitter, 13, P.white, 4, null);
    for (let i = 0; i < 7; i++) { // blood drips
      const x = Math.floor(VW / 2 - 92 + U.hash2(i, 0, 11) * 184), len = 2 + Math.floor((t * (0.5 + U.hash2(i, 1, 11)) * 3) % 12);
      ctx.fillStyle = P.red; ctx.fillRect(x, 33, 1, len);
    }
    F.drawCentered(ctx, 'THE EXAMINATION IS NOT OVER', VW / 2, 40, P.grey, 1, null);
    ctx.drawImage(vignette, 0, 0);
    if (S.Save.settings.crt) ctx.drawImage(grain[Math.floor(t * 12) % 4], 0, 0);
  };
})(window.SOD);
