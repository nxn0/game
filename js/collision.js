/* collision.js — tile collision, line-of-sight, ray casting and A* pathfinding. */
'use strict';
(function (S) {
  const T = S.TILE, W = S.World;

  const Collision = S.Collision = {};

  // Does an axis-aligned box (centre x,y; half-size hw,hh) overlap a solid tile?
  Collision.boxHits = function (world, floor, x, y, hw, hh, who) {
    const x0 = Math.floor((x - hw) / T), x1 = Math.floor((x + hw - 0.001) / T);
    const y0 = Math.floor((y - hh) / T), y1 = Math.floor((y + hh - 0.001) / T);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (W.isSolid(floor, tx, ty, who, world)) return true;
    return false;
  };

  // Moves an entity with {x,y,hw,hh} by dx,dy, resolving each axis separately.
  // Returns true when movement was blocked on any axis.
  Collision.move = function (world, floor, ent, dx, dy, who) {
    let blocked = false;
    if (dx) {
      const nx = ent.x + dx;
      if (!Collision.boxHits(world, floor, nx, ent.y, ent.hw, ent.hh, who)) ent.x = nx;
      else {
        blocked = true;
        // slide around corners: nudge along the other axis if a small step frees us
        for (const n of [2, -2, 4, -4]) {
          if (!Collision.boxHits(world, floor, nx, ent.y + n, ent.hw, ent.hh, who)) { const st = Math.sign(n) * Math.min(Math.abs(dx), 1); if (!Collision.boxHits(world, floor, ent.x, ent.y + st, ent.hw, ent.hh, who)) ent.y += st; break; }
        }
      }
    }
    if (dy) {
      const ny = ent.y + dy;
      if (!Collision.boxHits(world, floor, ent.x, ny, ent.hw, ent.hh, who)) ent.y = ny;
      else {
        blocked = true;
        for (const n of [2, -2, 4, -4]) {
          if (!Collision.boxHits(world, floor, ent.x + n, ny, ent.hw, ent.hh, who)) { const st = Math.sign(n) * Math.min(Math.abs(dy), 1); if (!Collision.boxHits(world, floor, ent.x + st, ent.y, ent.hw, ent.hh, who)) ent.x += st; break; }
        }
      }
    }
    return blocked;
  };

  // Grid DDA ray: returns distance (px) until a blocking tile, capped at maxDist.
  Collision.castRay = function (floor, x, y, angle, maxDist, blockFn) {
    const dx = Math.cos(angle), dy = Math.sin(angle);
    let tx = Math.floor(x / T), ty = Math.floor(y / T);
    const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
    const tDeltaX = Math.abs(T / (dx || 1e-9)), tDeltaY = Math.abs(T / (dy || 1e-9));
    let tMaxX = dx > 0 ? ((tx + 1) * T - x) / dx : (x - tx * T) / -(dx || -1e-9);
    let tMaxY = dy > 0 ? ((ty + 1) * T - y) / dy : (y - ty * T) / -(dy || -1e-9);
    if (!isFinite(tMaxX)) tMaxX = Infinity; if (!isFinite(tMaxY)) tMaxY = Infinity;
    let dist = 0;
    for (let i = 0; i < 96; i++) {
      if (tMaxX < tMaxY) { dist = tMaxX; tMaxX += tDeltaX; tx += stepX; } else { dist = tMaxY; tMaxY += tDeltaY; ty += stepY; }
      if (dist >= maxDist) return maxDist;
      if (blockFn(floor, tx, ty)) return dist;
    }
    return maxDist;
  };

  Collision.lineOfSight = function (floor, x0, y0, x1, y1) {
    const d = Math.hypot(x1 - x0, y1 - y0);
    if (d < 1) return true;
    return Collision.castRay(floor, x0, y0, Math.atan2(y1 - y0, x1 - x0), d, W.blocksSight) >= d - 0.5;
  };

  // --------- A* on the tile grid (4-neighbour + safe diagonals) ---------
  Collision.findPath = function (world, floor, sx, sy, gx, gy, who = 'monster', maxNodes = 2500) {
    const w = floor.w, hgt = floor.h;
    const passable = (x, y) => !W.isSolid(floor, x, y, who, world);
    if (!passable(gx, gy)) { // pick the nearest passable tile to the goal
      let best = null, bd = 1e9;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (passable(gx + dx, gy + dy) && Math.abs(dx) + Math.abs(dy) < bd) { bd = Math.abs(dx) + Math.abs(dy); best = [gx + dx, gy + dy]; }
      if (!best) return null; [gx, gy] = best;
    }
    const key = (x, y) => y * w + x;
    const open = [key(sx, sy)];
    const g = new Map([[key(sx, sy), 0]]);
    const f = new Map([[key(sx, sy), Math.abs(gx - sx) + Math.abs(gy - sy)]]);
    const came = new Map();
    const closed = new Set();
    let visited = 0;
    while (open.length && visited++ < maxNodes) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (f.get(open[i]) < f.get(open[bi])) bi = i;
      const cur = open[bi]; open.splice(bi, 1);
      const cx = cur % w, cy = (cur / w) | 0;
      if (cx === gx && cy === gy) {
        const path = [];
        let k = cur;
        while (k !== undefined) { path.push({ x: k % w, y: (k / w) | 0 }); k = came.get(k); }
        return path.reverse();
      }
      closed.add(cur);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= hgt || !passable(nx, ny)) continue;
        if (dx && dy && (!passable(cx + dx, cy) || !passable(cx, cy + dy))) continue; // no corner cutting
        const nk = key(nx, ny);
        if (closed.has(nk)) continue;
        const ng = g.get(cur) + (dx && dy ? 1.414 : 1);
        if (!g.has(nk) || ng < g.get(nk)) {
          came.set(nk, cur); g.set(nk, ng);
          f.set(nk, ng + Math.abs(gx - nx) + Math.abs(gy - ny));
          if (!open.includes(nk)) open.push(nk);
        }
      }
    }
    return null;
  };
})(window.SOD);
