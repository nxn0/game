/* world.js — level data (tile maps, rooms, doors, lights, objects, story notes)
   and the mutable world state built from it.

   Tile legend
   #  wall            .  floor           w  window (wall)    B  blackboard (wall)
   F  chained doors   P  pipes (wall)    d  student desk     T  table
   C  computer desk   b  bookshelf       k  cabinet          L  locker (hide)
   j  crates          s  stairs          X  service gate     ~  puddle (noisy)
   r  rubble          0-9 doors (see DOORS) */
'use strict';
(function (S) {
  const MAP_F1 = [
    '###BBBBBBBB#######w##w##w##w#######w#####w#####w####',
    '#..............#...............#bbb.bbbbb.bbbbb.bbb#',
    '#....TTTT......#.CCC.CCC.CCC...#...................#',
    '#..............#...............#.bbbb.bbbb.bbbb....#',
    '#.dd.dd.dd.dd..#.CCC.CCC.CCC...#...................#',
    '#..............#...............8.bbbb.bbbb.bbbb....#',
    '#.dd.dd.dd.dd..#.CCC.CCC.CCC...#...................#',
    '#..............#...............#.TTT...TTT...TTT...#',
    '#.dd.dd.dd.dd..#kk..........LLL#...................#',
    '#..............#...............#.bbbb.....bbbb..kk.#',
    '#LLL.......kk..#k.............k#...................#',
    '#######1###############2#################3##########',
    '#..LL......LL....LL..........LL....LL..........LL..#',
    'F.............r.......................r............#',
    '#j.......................~~~......................j#',
    '######4#############5############6###########7######',
    '#kkk.....jjkk#CCCCC.....kkkk#jj......kk#...........#',
    '#............#..............#..........#...........#',
    '#jj..kkk...jj#..ddd.....kk..#j.......LL#.j.......j.#',
    '#............#..............#..........#...........#',
    '#.jj....jj...#L............L#kk..~~....#...........#',
    '#............#..............#..........#...rr......#',
    '#kk..jjj..kkk#..TT......TT..#jj......kk#....sss....#',
    '#............#..............#..........#....sss....#',
    '#j.........jj#..............#LL.......j#...........#',
    '#jjj.~~...jjj#kk....LL....kk#jjj....kkk#jj.......LL#',
    '####################################################'
  ];
  const MAP_B1 = [
    '####################################################',
    '#.......LL######################PPPPPPPPPPPPPPPPPPP#',
    '#..sss....######################...................#',
    '#..sss.........................#................~..#',
    '#.....................~~~..........kkk.....kkk.....#',
    '#..............................#...kkk.....kkk.....#',
    '#........k########...###########...kkk.....kkk.....#',
    '#jj.......########...###########...................#',
    '##################...###########.......~~..........#',
    '##################...###########.~~.....~......LL..#',
    '##################.~.###########jj.................#',
    '#.............####.~.#########################.#####',
    '#.bbbb.bbbb.bb####...#################jj........LL.#',
    '#.............####.r.#################.............#',
    '#.bbbb.bbbb.bb####...#################.............#',
    '#.............####...#################.............X',
    '#.bbbb.bbbb.bb#...........r..........#.............X',
    '#........................r...........9.............X',
    '#.............#...............r......#.............#',
    '#kk...........########################.............#',
    '#L.........kkk########################jjj......kkkk#',
    '####################################################'
  ];

  const ROOMS = {
    F1: [
      { name: 'Classroom 1B', x0: 1, y0: 1, x1: 14, y1: 10, floor: 'lino' },
      { name: 'Computer Lab', x0: 16, y0: 1, x1: 30, y1: 10, floor: 'tile' },
      { name: 'Library', x0: 32, y0: 1, x1: 50, y1: 10, floor: 'wood' },
      { name: 'Main Hallway', x0: 0, y0: 12, x1: 51, y1: 14, floor: 'checker' },
      { name: 'Storage Room', x0: 1, y0: 16, x1: 12, y1: 25, floor: 'concrete' },
      { name: 'Security Office', x0: 14, y0: 16, x1: 27, y1: 25, floor: 'carpet' },
      { name: 'Janitor Closet', x0: 29, y0: 16, x1: 38, y1: 25, floor: 'concrete' },
      { name: 'Stairwell', x0: 40, y0: 16, x1: 50, y1: 25, floor: 'tile' }
    ],
    B1: [
      { name: 'Stair Landing', x0: 1, y0: 1, x1: 9, y1: 7, floor: 'concrete' },
      { name: 'Underground Corridor', x0: 10, y0: 3, x1: 31, y1: 5, floor: 'concrete' },
      { name: 'Underground Corridor', x0: 18, y0: 6, x1: 20, y1: 15, floor: 'concrete' },
      { name: 'Underground Corridor', x0: 14, y0: 16, x1: 36, y1: 18, floor: 'concrete' },
      { name: 'Boiler Room', x0: 32, y0: 1, x1: 50, y1: 11, floor: 'tile' },
      { name: 'Records Archive', x0: 1, y0: 11, x1: 13, y1: 20, floor: 'wood' },
      { name: 'Exit Area', x0: 37, y0: 12, x1: 50, y1: 20, floor: 'checker' }
    ]
  };

  // Door definitions, keyed by the digit used in the map.
  const DOORS = {
    F1: {
      1: { name: 'Classroom 1B' },
      2: { name: 'Computer Lab' },
      3: { name: 'Library' },
      4: { name: 'Storage Room', lock: 'storage_key' },
      5: { name: 'Security Office', lock: 'keycard' },
      6: { name: 'Janitor Closet' },
      7: { name: 'Stairwell', lock: 'basement_key' },
      8: { name: 'Loose Shelf', hidden: true, monsterBlocked: true }
    },
    B1: {
      9: { name: 'Exit Area' }
    }
  };

  // Lights: tile coords, radius px, type. power:true → only lit once power is restored.
  const LIGHTS = {
    F1: [
      { x: 4, y: 4, r: 64, type: 'flicker' }, { x: 11, y: 8, r: 48, type: 'steady' },
      { x: 23, y: 5, r: 56, type: 'steady' },
      { x: 37, y: 3, r: 60, type: 'dead' }, { x: 45, y: 8, r: 64, type: 'flicker' },
      { x: 5, y: 13, r: 50, type: 'steady' }, { x: 19, y: 13, r: 52, type: 'flicker' },
      { x: 33, y: 13, r: 50, type: 'steady' }, { x: 46, y: 13, r: 52, type: 'strobe' },
      { x: 6, y: 21, r: 52, type: 'flicker' }, { x: 20, y: 20, r: 70, type: 'steady' },
      { x: 45, y: 19, r: 48, type: 'red' }
    ],
    B1: [
      { x: 5, y: 4, r: 40, type: 'red' }, { x: 25, y: 4, r: 36, type: 'red' },
      { x: 19, y: 11, r: 32, type: 'red' }, { x: 7, y: 15, r: 36, type: 'red' },
      { x: 41, y: 5, r: 70, type: 'flicker', power: true }, { x: 26, y: 17, r: 50, type: 'steady', power: true },
      { x: 44, y: 16, r: 72, type: 'alarm', power: true }, { x: 44, y: 16, r: 30, type: 'red' }
    ]
  };

  /* Objects in the world. tags: 'easy' = only on Easy, 'optional' = removed on Hard+,
     'rare' = removed on Nightmare only. */
  const ENTITIES = {
    F1: [
      { id: 'n_intro', type: 'note', note: 'intro', x: 6, y: 2 },
      { id: 'board', type: 'blackboard', x: 5, y: 0 },
      { id: 'bat_class', type: 'item', item: 'battery', x: 11, y: 10, tags: ['optional'] },
      { id: 'med_class', type: 'item', item: 'medkit', x: 12, y: 10, tags: ['easy'] },
      { id: 'shelf_key', type: 'search', x: 44, y: 9, gives: 'storage_key', text: 'Behind a row of swollen textbooks: a small brass key tagged STORAGE.' },
      { id: 'n_shelf', type: 'note', note: 'shelf', x: 33, y: 7 },
      { id: 'n_lib', type: 'note', note: 'library', x: 40, y: 7 },
      { id: 'bat_lib', type: 'item', item: 'battery', x: 49, y: 9, tags: ['rare'] },
      { id: 'terminal', type: 'terminal', x: 26, y: 4 },
      { id: 'n_lab', type: 'note', note: 'lab', x: 18, y: 6 },
      { id: 'bat_lab', type: 'item', item: 'battery', x: 16, y: 8 },
      { id: 'n_hall', type: 'note', note: 'hall', x: 24, y: 13 },
      { id: 'med_hall', type: 'item', item: 'medkit', x: 49, y: 13, tags: ['optional'] },
      { id: 'bat_hall', type: 'item', item: 'battery', x: 13, y: 13, tags: ['easy'] },
      { id: 'fuse', type: 'item', item: 'fuse', x: 11, y: 22 },
      { id: 'bat_sto', type: 'item', item: 'battery', x: 5, y: 18 },
      { id: 'bat_sto2', type: 'item', item: 'battery', x: 6, y: 18, tags: ['optional'] },
      { id: 'med_sto', type: 'item', item: 'medkit', x: 2, y: 22, tags: ['rare'] },
      { id: 'n_sto', type: 'note', note: 'storage', x: 6, y: 24 },
      { id: 'cams', type: 'cams', x: 16, y: 16 },
      { id: 'breaker', type: 'breaker', x: 26, y: 16 },
      { id: 'basement_key', type: 'item', item: 'basement_key', x: 17, y: 18 },
      { id: 'n_sec', type: 'note', note: 'security', x: 25, y: 18 },
      { id: 'med_sec', type: 'item', item: 'medkit', x: 14, y: 25 },
      { id: 'bat_jan', type: 'item', item: 'battery', x: 37, y: 16 },
      { id: 'n_jan', type: 'note', note: 'janitor', x: 36, y: 23 },
      { id: 'n_stair', type: 'note', note: 'stairwell', x: 42, y: 24 },
      { id: 'front_door', type: 'examine', x: 0, y: 13, text: 'The front doors. Chained from the OUTSIDE. Someone wanted you kept in.' },
      { id: 'stairs_down', type: 'stairs', x: 45, y: 22, to: 'B1', arrive: { x: 4, y: 5 } }
    ],
    B1: [
      { id: 'stairs_up', type: 'stairs', x: 4, y: 2, to: 'F1', arrive: { x: 45, y: 24 } },
      { id: 'n_landing', type: 'note', note: 'landing', x: 2, y: 5 },
      { id: 'bat_boiler', type: 'item', item: 'battery', x: 44, y: 5 },
      { id: 'n_boiler', type: 'note', note: 'boiler', x: 48, y: 4 },
      { id: 'n_archive', type: 'note', note: 'archive', x: 8, y: 18 },
      { id: 'med_arch', type: 'item', item: 'medkit', x: 1, y: 19, tags: ['optional'] },
      { id: 'bat_arch', type: 'item', item: 'battery', x: 12, y: 20, tags: ['rare'] },
      { id: 'n_exit', type: 'note', note: 'exit', x: 40, y: 14 },
      { id: 'gate', type: 'gate', x: 51, y: 16 }
    ]
  };

  const NOTES = {
    intro: { title: "Note on the teacher's desk", text: "If you're reading this, you fell asleep in the revision session too.\n\nThe doors locked at 23:00. The front entrance is chained from OUTSIDE.\n\nSomething walks these halls. It asks questions. It does not accept silence.\n\nThe old SERVICE GATE in the basement is the only way out. It needs power, and the stairwell is locked.\n\nDon't run unless you have to. It hears running.\n— M." },
    shelf: { title: 'Torn page, library table', text: "The shelf in the WEST WALL of the library isn't a shelf. Push it. It swings through into the computer lab.\n\nIt can't follow you through. It's too tall.\n— M." },
    library: { title: 'Laminated card: LIBRARY RULES', text: "RULE 7. SILENCE.\n\nSomeone has written underneath in red pen:\n\"It listens for feet more than anything. Walk. Turn your light off when it is close. It sees the beam before it sees you.\"" },
    lab: { title: 'IT ticket #4471', text: "Faculty terminal will only print access cards for users who pass the AUTHENTICATION QUIZ.\n\nQuiz content is pulled from the CURRENT COURSE MATERIAL.\n\nPlease stop asking IT to disable it. We can't. It won't let us." },
    hall: { title: 'Proctor notice', text: "CANDIDATES FOUND OUTSIDE THE EXAMINATION HALL WILL BE EXAMINED WHERE THEY STAND.\n\nCORRECT ANSWERS WILL BE REWARDED WITH TIME." },
    storage: { title: 'Inventory sheet', text: "FUSE 30A ............ 4  (3 crossed out)\nBATTERY, D ......... 12 (most crossed out)\n\nNote: the breaker for the SERVICE GATE is in the Security Office. No fuse, no power. No power, no gate." },
    security: { title: "Night guard's log", text: "02:14  It's on camera 3 again. Standing perfectly still. It turned to look straight into the lens.\n\n02:31  Lockers. It walks right past the lockers if you're quiet.\n\n02:40  Basement key is on my desk if anyone finds this. I'm not going down there.\n\n02:41  It's asking me something through the door." },
    janitor: { title: 'Scrawl on a mop bucket', text: "Someone keeps leaving batteries in here.\nThe light up there died weeks ago.\nYou learn to work in the dark." },
    stairwell: { title: 'Maintenance placard', text: "SERVICE GATE (B1)\n\nThe motor takes a long time to wind the gate open once powered, and it is LOUD.\n\nPersonnel are advised to wait in a safe location while the gate opens." },
    landing: { title: 'Memo, water-damaged', text: "It started as Dr. Halloway's proctoring program. A voice in the exam hall that caught cheaters.\n\nThen they gave it a body so it could walk the aisles.\n\nThen it stopped letting anyone leave until they knew the material." },
    boiler: { title: 'Chalk on a pipe', text: "GAP IN THE SOUTH WALL → EXIT AREA\n\n(if it's between you and the gate, go round)" },
    archive: { title: 'Research abstract, Experiment 9', text: "\"Recall under acute threat produced retention rates of 94%.\"\n\nApproved by the board.\n\nSomeone has scratched into the cover: IT'S STILL GRADING US." },
    exit: { title: 'Final note', text: "You knew enough to get here.\n\nThe lever is on the gate. Once it starts, it won't stop, and neither will IT.\n\nDon't stop moving.\n— M." }
  };

  const SOLID = new Set(['#', 'w', 'B', 'F', 'P', 'd', 'T', 'C', 'b', 'k', 'L', 'j']);
  const WALLS = new Set(['#', 'w', 'B', 'F', 'P']);
  const SIGHT_BLOCK = new Set(['#', 'w', 'B', 'F', 'P', 'b', 'L']);

  const World = S.World = { NOTES, ROOMS, SOLID, WALLS };

  World.isDoorChar = (c) => c >= '0' && c <= '9';
  World.isWallChar = (c) => WALLS.has(c);

  World.create = function (difficultyKey) {
    const w = { floors: {}, flags: { power: false, gateOpening: false, gateProgress: 0, gateOpen: false, visitedB1: false } };
    for (const fid of ['F1', 'B1']) {
      const map = fid === 'F1' ? MAP_F1 : MAP_B1;
      const grid = map.map((row) => row.split(''));
      const doors = {};
      for (let y = 0; y < grid.length; y++) {
        for (let x = 0; x < grid[y].length; x++) {
          const c = grid[y][x];
          if (World.isDoorChar(c)) {
            const def = DOORS[fid][c] || { name: 'Door' };
            const vertical = World.isWallChar(grid[y - 1] ? grid[y - 1][x] : '#') && World.isWallChar(grid[y + 1] ? grid[y + 1][x] : '#');
            doors[c] = {
              id: c, x, y, name: def.name, lock: def.lock || null, locked: !!def.lock,
              hidden: !!def.hidden, discovered: !def.hidden, monsterBlocked: !!def.monsterBlocked,
              open: false, vertical, anim: 0
            };
          }
        }
      }
      const entities = ENTITIES[fid].filter((e) => {
        const t = e.tags || [];
        if (t.includes('easy') && difficultyKey !== 'easy') return false;
        if (t.includes('optional') && (difficultyKey === 'hard' || difficultyKey === 'nightmare')) return false;
        if (t.includes('rare') && difficultyKey === 'nightmare') return false;
        return true;
      }).map((e) => Object.assign({ taken: false }, e));
      w.floors[fid] = {
        id: fid, name: fid === 'F1' ? 'Ground Floor' : 'Basement', grid, w: grid[0].length, h: grid.length,
        rooms: ROOMS[fid], doors, entities, lights: LIGHTS[fid].map((l) => Object.assign({ level: 1, timer: Math.random() * 3 }, l)),
        mapCanvas: null, lightPolys: null, navNodes: null
      };
    }
    World.buildNavNodes(w);
    return w;
  };

  World.tile = function (floor, tx, ty) {
    if (ty < 0 || ty >= floor.h || tx < 0 || tx >= floor.w) return '#';
    return floor.grid[ty][tx];
  };

  World.doorAt = function (floor, tx, ty) {
    const c = World.tile(floor, tx, ty);
    return World.isDoorChar(c) ? floor.doors[c] : null;
  };

  // who: 'player' | 'monster' | 'light'
  World.isSolid = function (floor, tx, ty, who, world) {
    const c = World.tile(floor, tx, ty);
    if (World.isDoorChar(c)) {
      const d = floor.doors[c];
      if (who === 'monster') return d.locked || d.monsterBlocked || (d.hidden && !d.discovered);
      return !d.open;
    }
    if (c === 'X') return !(world && world.flags.gateOpen);
    return SOLID.has(c);
  };

  World.blocksSight = function (floor, tx, ty) {
    const c = World.tile(floor, tx, ty);
    if (World.isDoorChar(c)) return !floor.doors[c].open;
    if (c === 'X') return false;
    return SIGHT_BLOCK.has(c);
  };

  World.roomAt = function (floor, tx, ty) {
    for (const r of floor.rooms) if (tx >= r.x0 && tx <= r.x1 && ty >= r.y0 && ty <= r.y1) return r;
    return null;
  };

  World.lightOn = function (light, world) {
    if (light.power && !world.flags.power) return false;
    return light.type !== 'dead';
  };

  // Points the monster wanders between: a few walkable tiles in every room.
  World.buildNavNodes = function (w) {
    for (const fid in w.floors) {
      const f = w.floors[fid]; const nodes = [];
      for (const r of f.rooms) {
        const cand = [];
        for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) if (!World.isSolid(f, x, y, 'monster')) cand.push({ x, y, room: r.name });
        S.util.shuffle(cand);
        nodes.push(...cand.slice(0, Math.max(2, Math.floor(cand.length / 25))));
      }
      f.navNodes = nodes;
    }
  };

  // Entity lookup helpers
  World.entityById = function (w, id) {
    for (const fid in w.floors) for (const e of w.floors[fid].entities) if (e.id === id) return e;
    return null;
  };

  // Serialisable world state for saves.
  World.serialize = function (w) {
    const out = { flags: Object.assign({}, w.flags), floors: {} };
    for (const fid in w.floors) {
      const f = w.floors[fid];
      out.floors[fid] = {
        doors: Object.fromEntries(Object.entries(f.doors).map(([k, d]) => [k, { open: d.open, locked: d.locked, discovered: d.discovered }])),
        taken: f.entities.filter((e) => e.taken).map((e) => e.id),
        used: f.entities.filter((e) => e.used).map((e) => e.id)
      };
    }
    return out;
  };

  World.restore = function (w, data) {
    Object.assign(w.flags, data.flags || {});
    for (const fid in data.floors || {}) {
      const f = w.floors[fid]; const d = data.floors[fid];
      if (!f) continue;
      for (const k in d.doors) if (f.doors[k]) Object.assign(f.doors[k], d.doors[k]);
      for (const e of f.entities) { e.taken = d.taken.includes(e.id); e.used = (d.used || []).includes(e.id); }
    }
  };
})(window.SOD);
