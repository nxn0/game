/* tiles.js — procedural pixel-art tiles. Every tile is painted pixel-by-pixel with a
   deterministic hash so the facility looks hand-made but identical every run.
   The static map is baked once per floor into a single canvas. */
'use strict';
(function (S) {
  const P = S.PAL, U = S.util, T = S.TILE, W = S.World;

  // Pixel painter bound to a context + tile origin.
  function painter(ctx, ox, oy) {
    return {
      px(x, y, c) { if (x < 0 || y < 0 || x >= T || y >= T) return; ctx.fillStyle = c; ctx.fillRect(ox + x, oy + y, 1, 1); },
      rect(x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(ox + x, oy + y, w, h); }
    };
  }
  const h = U.hash2;

  // ---------------- FLOORS ----------------
  function floor(p, style, tx, ty, seed) {
    const r = (x, y, s = 0) => h(tx * 16 + x, ty * 16 + y, seed + s);
    switch (style) {
      case 'lino': {
        p.rect(0, 0, T, T, P.navy);
        for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const v = r(x, y); if (v < 0.08) p.px(x, y, P.dblue); else if (v > 0.985) p.px(x, y, P.dgrey); }
        p.rect(0, 15, T, 1, P.dblue); p.rect(15, 0, 1, T, P.dblue);
        break;
      }
      case 'checker': {
        const dark = (tx + ty) % 2 === 0;
        p.rect(0, 0, T, T, dark ? P.dblue : P.navy);
        for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const v = r(x, y); if (v < 0.05) p.px(x, y, dark ? P.navy : P.dgrey); }
        if (r(0, 0, 9) < 0.25) { let x = Math.floor(r(1, 1, 9) * 12), y = 0; while (y < T) { p.px(x, y, P.black); y++; if (r(x, y, 3) < 0.4) x += r(x, y, 4) < 0.5 ? -1 : 1; } }
        break;
      }
      case 'wood': {
        for (let y = 0; y < T; y++) {
          const plank = Math.floor((ty * 16 + y) / 4);
          const off = Math.floor(h(plank, 0, seed) * 16);
          for (let x = 0; x < T; x++) {
            let c = (plank % 2) ? P.brown : '#5C4227';
            if (y % 4 === 3) c = P.black;
            else if (((tx * 16 + x + off) % 24) === 0) c = P.black;
            else if (r(x, y) < 0.07) c = '#4A3520';
            p.px(x, y, c);
          }
        }
        break;
      }
      case 'tile': {
        p.rect(0, 0, T, T, P.dgrey);
        for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
          if (x % 8 === 7 || y % 8 === 7) p.px(x, y, P.black);
          else if (r(x, y) < 0.06) p.px(x, y, P.grey);
        }
        if (r(2, 2, 5) < 0.2) { const cx = 1 + Math.floor(r(3, 3) * 5); p.rect(cx, cx, 2, 1, P.black); p.px(cx + 2, cx + 1, P.black); }
        break;
      }
      case 'carpet': {
        for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) p.px(x, y, ((x + y) % 4 === 0) ? P.black : (r(x, y) < 0.15 ? '#45161D' : P.dred));
        break;
      }
      default: { // concrete
        p.rect(0, 0, T, T, P.dgrey);
        for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const v = r(x, y); if (v < 0.1) p.px(x, y, '#25283A'); else if (v > 0.96) p.px(x, y, P.grey); }
        if (r(5, 5, 7) < 0.15) { let x = 0, y = Math.floor(r(6, 6) * 16); while (x < T) { p.px(x, y, P.black); x++; if (r(x, y, 8) < 0.3) y += r(x, 2, 8) < 0.5 ? -1 : 1; } }
      }
    }
    // occasional stains
    if (h(tx, ty, seed + 77) < 0.04) {
      const cx = 4 + Math.floor(h(tx, ty, 3) * 8), cy = 4 + Math.floor(h(tx, ty, 4) * 8);
      for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (x * x + y * y < 8 + h(x, y, tx) * 4) p.px(cx + x, cy + y, h(x, y, ty) < 0.7 ? P.dred : '#45161D');
    }
  }

  // ---------------- WALLS ----------------
  function wallTop(p, tx, ty, floor, fid) {
    p.rect(0, 0, T, T, P.black);
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) if (h(tx * 16 + x, ty * 16 + y, 11) < 0.05) p.px(x, y, P.dblue);
    // outline edges that border walkable space so rooms read clearly
    const open = (dx, dy) => !W.isWallChar(W.tile(floor, tx + dx, ty + dy)) && !W.isDoorChar(W.tile(floor, tx + dx, ty + dy));
    if (open(-1, 0)) p.rect(0, 0, 1, T, P.dgrey);
    if (open(1, 0)) p.rect(15, 0, 1, T, P.dgrey);
    if (open(0, -1)) p.rect(0, 0, T, 1, P.dgrey);
  }

  function wallFace(p, tx, ty, fid) {
    const r = (x, y, s = 0) => h(tx * 16 + x, ty * 16 + y, 21 + s);
    p.rect(0, 0, T, 3, P.dgrey); p.rect(0, 3, T, 1, P.black);
    if (fid === 'B1') { // concrete block wall
      for (let y = 4; y < 15; y++) for (let x = 0; x < T; x++) {
        const row = Math.floor((y - 4) / 4); const off = row % 2 ? 4 : 0;
        let c = (y - 4) % 4 === 3 || (x + off) % 8 === 7 ? P.black : P.grey;
        if (c === P.grey && r(x, y) < 0.18) c = P.lgrey;
        if (c === P.grey && r(x, y, 1) < 0.08) c = P.dgrey;
        p.px(x, y, c);
      }
    } else { // institutional painted wall + wainscot
      for (let y = 4; y < 15; y++) for (let x = 0; x < T; x++) {
        let c = y < 10 ? P.green : P.dgreen;
        if (y === 10) c = P.black;
        if (y < 10 && r(x, y) < 0.06) c = P.dgreen; // peeling
        if (y < 10 && r(x, y, 2) < 0.02) c = P.white;
        p.px(x, y, c);
      }
    }
    p.rect(0, 15, T, 1, P.black);
    if (r(0, 0, 5) < 0.12) { const x = 2 + Math.floor(r(1, 0, 5) * 12); for (let y = 4; y < 4 + 3 + Math.floor(r(2, 0, 5) * 8); y++) p.px(x, y, P.dred); }
  }

  function windowFace(p) {
    p.rect(0, 0, T, 3, P.dgrey); p.rect(0, 3, T, 13, P.dgreen);
    p.rect(2, 4, 12, 10, P.black); p.rect(3, 5, 10, 8, P.navy);
    p.px(4, 6, P.white); p.px(5, 6, P.lgrey); p.px(4, 7, P.lgrey); // moonlight glint
    for (let x = 5; x < 13; x += 3) p.rect(x, 5, 1, 8, P.black); // bars
    p.rect(3, 9, 10, 1, P.black);
    p.rect(0, 15, T, 1, P.black);
  }

  function boardFace(p, tx) {
    wallFace(p, tx, 0, 'F1');
    p.rect(0, 4, T, 10, P.brown); p.rect(0, 5, T, 8, '#22382A');
    for (let i = 0; i < 6; i++) { const x = Math.floor(h(tx, i, 31) * 15), y = 6 + Math.floor(h(i, tx, 32) * 6); p.rect(x, y, 1 + Math.floor(h(x, y, 1) * 3), 1, P.white); }
    p.rect(0, 13, T, 1, P.amber);
  }

  function pipesFace(p, tx) {
    wallFace(p, tx, 0, 'B1');
    p.rect(0, 5, T, 3, P.lgrey); p.rect(0, 6, T, 1, P.grey); p.rect(0, 8, T, 1, P.black);
    p.rect(0, 10, T, 2, P.brown); p.rect(0, 12, T, 1, P.black);
    if (tx % 3 === 0) { p.rect(6, 4, 3, 5, P.grey); p.rect(6, 4, 3, 1, P.black); }
    if (h(tx, 1, 41) < 0.4) p.px(Math.floor(h(tx, 2, 41) * 16), 9, P.white);
  }

  function frontDoor(p) {
    p.rect(0, 0, T, T, P.brown);
    p.rect(0, 0, T, 1, P.black); p.rect(0, 15, T, 1, P.black); p.rect(7, 0, 2, T, P.black);
    for (let i = 0; i < T; i += 2) { p.px(i, i, P.lgrey); p.px(i + 1, i, P.grey); p.px(15 - i, i, P.lgrey); } // chains
    p.rect(6, 6, 4, 4, P.grey); p.rect(7, 7, 2, 2, P.black);
  }

  // ---------------- FURNITURE ----------------
  function furniture(p, c, tx, ty, fid) {
    const r = (s) => h(tx, ty, 100 + s);
    switch (c) {
      case 'd': // student desk + chair
        p.rect(1, 2, 14, 8, P.black); p.rect(2, 3, 12, 6, P.brown); p.rect(2, 3, 12, 1, P.amber);
        if (r(1) < 0.5) { p.rect(4 + Math.floor(r(2) * 4), 4, 4, 3, P.white); p.rect(5 + Math.floor(r(2) * 4), 5, 2, 1, P.grey); }
        p.rect(2, 10, 1, 2, P.black); p.rect(13, 10, 1, 2, P.black);
        p.rect(5, 11, 6, 4, P.black); p.rect(6, 12, 4, 2, P.grey);
        break;
      case 'T': // table
        p.rect(0, 2, 16, 11, P.black); p.rect(0, 3, 16, 8, P.brown); p.rect(0, 3, 16, 1, P.amber);
        if (r(1) < 0.6) p.rect(3 + Math.floor(r(2) * 6), 5, 5, 4, P.white);
        if (r(3) < 0.3) { p.rect(11, 4, 2, 2, P.red); }
        p.rect(1, 11, 1, 3, P.black); p.rect(14, 11, 1, 3, P.black);
        break;
      case 'C': // computer desk with CRT (screen glow drawn dynamically)
        p.rect(0, 6, 16, 9, P.black); p.rect(0, 7, 16, 6, P.grey); p.rect(0, 7, 16, 1, P.lgrey);
        p.rect(3, 0, 10, 9, P.black); p.rect(4, 1, 8, 6, P.dgrey); p.rect(5, 2, 6, 4, P.black);
        p.rect(3, 10, 10, 2, P.dgrey);
        for (let i = 0; i < 4; i++) p.px(4 + i * 2, 10, P.lgrey);
        break;
      case 'b': { // bookshelf
        p.rect(0, 0, T, T, P.black); p.rect(1, 1, 14, 14, '#3A2A18');
        const cols = [P.red, P.green, P.navy, P.amber, P.white, P.grey, P.dred, P.dgreen];
        for (let s = 0; s < 3; s++) {
          const y0 = 1 + s * 5;
          p.rect(1, y0 + 4, 14, 1, P.brown);
          let x = 1;
          while (x < 15) {
            const w = 1 + Math.floor(h(tx * 30 + x, ty * 9 + s, 51) * 2);
            if (h(x, s, tx + ty * 7) < 0.15) { x += w; continue; } // gap
            const ht = 3 + Math.floor(h(x, s, 61 + tx) * 2);
            p.rect(x, y0 + 4 - ht, Math.min(w, 15 - x), ht, cols[Math.floor(h(x, s * 5, tx * 3 + ty) * cols.length)]);
            x += w;
          }
        }
        break;
      }
      case 'k': // filing cabinet
        p.rect(1, 0, 14, 16, P.black); p.rect(2, 1, 12, 14, P.grey); p.rect(2, 1, 12, 1, P.lgrey);
        for (let y = 5; y < 15; y += 5) p.rect(2, y, 12, 1, P.black);
        for (let y = 2; y < 15; y += 5) p.rect(6, y + 1, 4, 1, P.lgrey);
        if (r(1) < 0.3) p.rect(10, 7, 2, 4, P.dred);
        break;
      case 'L': // locker
        p.rect(1, 0, 14, 16, P.black); p.rect(2, 1, 12, 15, P.navy); p.rect(2, 1, 12, 1, P.grey);
        p.rect(7, 1, 1, 15, P.black);
        for (let y = 3; y < 7; y += 2) { p.rect(3, y, 3, 1, P.black); p.rect(9, y, 3, 1, P.black); }
        p.px(6, 9, P.lgrey); p.px(9, 9, P.lgrey);
        if (r(1) < 0.25) p.rect(3, 11, 3, 2, P.dred);
        break;
      case 'j': // crates & boxes
        if (r(1) < 0.5) {
          p.rect(1, 2, 14, 13, P.black); p.rect(2, 3, 12, 11, P.brown);
          for (let i = 0; i < 12; i++) { p.px(2 + i, 3 + Math.floor(i * 11 / 12), '#4A3520'); p.px(13 - i, 3 + Math.floor(i * 11 / 12), '#4A3520'); }
          p.rect(2, 3, 12, 1, P.amber);
        } else {
          p.rect(0, 5, 9, 10, P.black); p.rect(1, 6, 7, 8, P.amber); p.rect(1, 9, 7, 1, P.brown);
          p.rect(7, 1, 9, 9, P.black); p.rect(8, 2, 7, 7, '#9A6E3A'); p.rect(11, 2, 1, 7, P.brown);
        }
        break;
    }
  }

  function stairs(p, tx, ty) {
    for (let y = 0; y < T; y++) {
      const step = Math.floor(y / 4);
      const shade = [P.grey, P.dgrey, '#25283A', P.black][(step + ty * 4) % 4 === 3 ? 3 : step];
      p.rect(0, y, T, 1, (y % 4 === 0) ? P.lgrey : shade);
    }
    p.rect(0, 0, 1, T, P.black); p.rect(15, 0, 1, T, P.black);
  }

  function puddle(p, tx, ty) {
    for (let y = 2; y < 14; y++) for (let x = 1; x < 15; x++) {
      const dx = (x - 8) / 7, dy = (y - 8) / 6;
      if (dx * dx + dy * dy + h(x, y, tx + ty) * 0.3 < 1) p.px(x, y, '#0E1626');
    }
    p.px(5, 6, P.lgrey); p.px(6, 6, P.grey); p.px(10, 10, P.grey);
  }

  function rubble(p, tx, ty) {
    for (let i = 0; i < 14; i++) {
      const x = Math.floor(h(i, tx, 71) * 14), y = Math.floor(h(ty, i, 72) * 14);
      p.rect(x, y, 2, 1 + (i % 2), i % 3 ? P.grey : P.black);
    }
  }

  // ---------------- BAKE FLOOR ----------------
  S.Tiles = {
    floorStyleAt(floor, tx, ty) {
      const room = W.roomAt(floor, tx, ty);
      if (room) return room.floor;
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const r = W.roomAt(floor, tx + dx, ty + dy); if (r) return r.floor; }
      return 'concrete';
    },

    bake(floor) {
      const c = U.makeCanvas(floor.w * T, floor.h * T);
      const ctx = c.getContext('2d');
      const seed = floor.id === 'F1' ? 1 : 2;
      for (let ty = 0; ty < floor.h; ty++) {
        for (let tx = 0; tx < floor.w; tx++) {
          const ch = floor.grid[ty][tx];
          const p = painter(ctx, tx * T, ty * T);
          const below = W.tile(floor, tx, ty + 1);
          const faceVisible = !W.isWallChar(below) && !W.isDoorChar(below) && ty + 1 < floor.h;
          if (ch === '#') { faceVisible ? wallFace(p, tx, ty, floor.id) : wallTop(p, tx, ty, floor, floor.id); continue; }
          if (ch === 'w') { faceVisible ? windowFace(p) : wallTop(p, tx, ty, floor); continue; }
          if (ch === 'B') { boardFace(p, tx); continue; }
          if (ch === 'P') { pipesFace(p, tx); continue; }
          if (ch === 'F') { frontDoor(p); continue; }
          if (W.isDoorChar(ch)) {
            const d = floor.doors[ch];
            if (d.hidden) { wallTop(p, tx, ty, floor); continue; }
            floor_(p, this.floorStyleAt(floor, tx, ty), tx, ty, seed); continue;
          }
          if (ch === 'X') { floor_(p, 'concrete', tx, ty, seed); continue; }
          floor_(p, this.floorStyleAt(floor, tx, ty), tx, ty, seed);
          if (ch === 's') stairs(p, tx, ty);
          else if (ch === '~') puddle(p, tx, ty);
          else if (ch === 'r') rubble(p, tx, ty);
          else if (ch !== '.') furniture(p, ch, tx, ty, floor.id);
        }
      }
      return c;
    },

    // Dynamic: doors (open / closed / locked / hidden)
    drawDoor(ctx, d, x, y) {
      const p = painter(ctx, x, y);
      if (d.hidden) {
        if (!d.discovered) { // cracked wall hint
          p.px(7, 3, P.dgrey); p.px(8, 4, P.dgrey); p.px(7, 5, P.dgrey); p.px(8, 6, P.dgrey); p.px(8, 7, P.dgrey);
          return;
        }
        if (d.open) { p.rect(1, 0, 14, 16, P.black); p.rect(1, 0, 2, 16, '#3A2A18'); return; }
        p.rect(1, 0, 14, 16, '#3A2A18'); p.rect(2, 2, 12, 2, P.red); p.rect(2, 7, 12, 2, P.green); p.rect(2, 12, 12, 2, P.navy);
        return;
      }
      if (d.vertical) {
        if (d.open) { p.rect(0, 0, 3, 16, P.brown); p.rect(0, 0, 1, 16, P.black); return; }
        p.rect(5, 0, 6, 16, P.black); p.rect(6, 0, 4, 16, P.grey); p.rect(6, 7, 4, 2, P.lgrey);
        return;
      }
      if (d.open) { // swung door seen edge-on
        p.rect(0, 0, 3, 16, P.black); p.rect(1, 0, 2, 15, P.brown);
        return;
      }
      p.rect(0, 0, T, T, P.black);
      p.rect(1, 1, 14, 15, d.locked ? '#4A3520' : P.brown);
      p.rect(3, 3, 10, 4, P.black); p.rect(4, 4, 8, 2, d.locked ? P.dgrey : P.navy);
      p.rect(3, 9, 10, 1, '#4A3520');
      p.rect(12, 9, 2, 2, d.locked ? P.red : P.amber);
    },

    drawGate(ctx, x, y, progress, t) {
      const p = painter(ctx, x, y);
      const lift = Math.floor(progress * 16);
      p.rect(0, 0, T, T, P.black);
      for (let yy = 0; yy < 16 - lift; yy++) {
        for (let xx = 0; xx < 16; xx++) {
          const bar = xx % 4 === 1 || xx % 4 === 2;
          if (bar) p.px(xx, yy, yy % 6 === 0 ? P.lgrey : P.grey);
          if (yy === 15 - lift) p.px(xx, yy, (Math.floor((xx + t * 8) / 2) % 2) ? P.amber : P.black);
        }
      }
    }
  };
  // (alias used inside bake – keeps the switch above readable)
  function floor_(p, style, tx, ty, seed) { floor(p, style, tx, ty, seed); }
})(window.SOD);
