/* sprites.js — every character and item is a hand-placed pixel grid defined here.
   Grids are strings; each char maps to S.SPRITE_PAL ('.' = transparent).
   build() bakes them into small offscreen canvases once at start-up. */
'use strict';
(function (S) {
  const U = S.util;

  // ---------- PLAYER (12x16) ----------
  const HEAD_DOWN = [
    '....kkkk....', '...kbbbbk...', '..kbbbbbbk..', '..kbppppbk..', '..kpkppkpk..',
    '..kppppppk..', '...kppppk...', '..knnnnnnk..', '.knnnfnnnnk.', '.knnnfnnnnk.',
    '.kpnnnnnnpk.', '..knnnnnnk..'
  ];
  const HEAD_UP = [
    '....kkkk....', '...kbbbbk...', '..kbbbbbbk..', '..kbbbbbbk..', '..kbbbbbbk..',
    '..kpbbbbpk..', '...kppppk...', '..kaaaaaak..', '.knaAAAAank.', '.knaAAAAank.',
    '.kpaaaaaapk.', '..knnnnnnk..'
  ];
  const HEAD_SIDE = [
    '....kkkk....', '...kbbbbk...', '..kbbbbbbk..', '..kbbbpppk..', '..kbbppkpk..',
    '..kbpppppk..', '...kppppk...', '..kaknnnk...', '.kaaknnnnk..', '.kaaknnnnk..',
    '.kaaknpnk...', '..kknnnnk...'
  ];
  const LEGS_FRONT = [
    ['..kggggggk..', '..kggkkggk..', '..kgk..kgk..', '..kkk..kkk..'],
    ['..kggggggk..', '..kggkkggk..', '..kgk...kk..', '.kkk........'],
    ['..kggggggk..', '..kggkkggk..', '..kk...kgk..', '........kkk.']
  ];
  const LEGS_SIDE = [
    ['...kggggk...', '...kggggk...', '...kgkkgk...', '...kkk.kkk..'],
    ['...kggggk...', '..kggkkggk..', '.kgk....kgk.', '.kk......kk.'],
    ['...kggggk...', '...kggggk...', '...kggk.....', '...kkkk.....']
  ];

  // ---------- THE EXAMINER (14x26) ----------
  const EXAMINER = [
    '...kkkkkkkk...', '.kkbbbbbbbbkk.', '..kkkbbbbkkka.', '....kwwwwk..a.', '...kwwwwwwk.a.',
    '...kwrwwrwk...', '...kwgwwgwk...', '...kwwwwwwk...', '...kwkkkkwk...', '....kwwwwk....',
    '...kkbwwbkk...', '..kbbbbbbbbk..', '.kbnbbbbbbnbk.', '.kbnbbbbbbnbk.', 'kbbnbbbbbbnbbk',
    'kwbnbbbbbbnbwk', 'kwknbbbbbbnkwk', 'kwknbbbbbbnkwk', 'wwknbbbbbbnkww', 'w.knbbbbbbnk.w',
    'w.knbbbbbbnk.w', '..knbbbbbbnk..', '..kbbbbbbbbk..', '.kbbkbbbbkbbk.', '.kbk.kbbk.kbk.',
    '..k...kk...k..'
  ];
  const HEM_B = ['..kbbbbbbbbk..', '.kbbkbbbbkbbk.', 'kbk.kbbk.kbk..', '.k...kk...k...'];
  const HEM_C = ['..kbbbbbbbbk..', '.kbbkbbbbkbbk.', '..kbk.kbbk.kbk', '...k...kk...k.'];
  const ARMS_UP = [ // rows 11..21 replaced when attacking
    'w.kbbbbbbbbk.w', 'wkbnbbbbbbnbkw', 'wkbnbbbbbbnbkw', 'kbbnbbbbbbnbbk', '.kbnbbbbbbnbk.',
    '..knbbbbbbnk..', '..knbbbbbbnk..', '..knbbbbbbnk..', '..knbbbbbbnk..', '..knbbbbbbnk..', '..knbbbbbbnk..'
  ];

  // ---------- ITEMS (8x8) ----------
  const ITEMS = {
    battery: ['..kggk..', '.kkkkkk.', '.kaaaak.', '.kawwak.', '.kaaaak.', '.kAAAAk.', '.kAAAAk.', '.kkkkkk.'],
    key: ['........', '.kkk....', 'kaAak...', 'kA.Akkkk', 'kaAaaaak', '.kkk.kak', '.....k.k', '........'],
    basement_key: ['........', '.kkk....', 'kGgGk...', 'kg.gkkkk', 'kGgGGGGk', '.kkk.kGk', '.....k.k', '........'],
    keycard: ['........', 'kkkkkkkk', 'kwwwwwwk', 'kwrrwggk', 'kwrrwwwk', 'kwwggggk', 'kkkkkkkk', '........'],
    medkit: ['........', '.kkkkkk.', 'kwwrrwwk', 'kwrrrrwk', 'kwrrrrwk', 'kwwrrwwk', '.kkkkkk.', '........'],
    fuse: ['...kk...', '..kggk..', '.kwwwwk.', '.kwaawk.', '.kwaawk.', '.kwwwwk.', '..kggk..', '...kk...'],
    note: ['.kkkkk..', 'kwwwwwk.', 'kwggwwk.', 'kwwwwwk.', 'kwgggwk.', 'kwwwwwk.', 'kwggwwk.', 'kkkkkkk.']
  };

  function bake(rows, flip = false) {
    const h = rows.length, w = rows[0].length;
    const c = U.makeCanvas(w, h);
    const ctx = c.getContext('2d');
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const ch = rows[y][flip ? w - 1 - x : x];
        const col = S.SPRITE_PAL[ch];
        if (!col) continue;
        ctx.fillStyle = col; ctx.fillRect(x, y, 1, 1);
      }
    }
    return c;
  }

  function recolor(rows, map) {
    return rows.map((r) => r.replace(/./g, (ch) => (map[ch] !== undefined ? map[ch] : ch)));
  }

  const Sprites = S.Sprites = { player: {}, monster: {}, items: {}, raw: { EXAMINER, ITEMS } };

  Sprites.build = function () {
    // Player: dirs down/up/right/left × frames idle,walkA,walkB
    const dirs = { down: [HEAD_DOWN, LEGS_FRONT], up: [HEAD_UP, LEGS_FRONT], right: [HEAD_SIDE, LEGS_SIDE] };
    for (const d in dirs) {
      const [head, legs] = dirs[d];
      Sprites.player[d] = legs.map((l) => bake(head.concat(l)));
    }
    Sprites.player.left = [0, 1, 2].map((i) => bake(HEAD_SIDE.concat(LEGS_SIDE[i]), true));

    // Monster frames
    const withHem = (hem) => EXAMINER.slice(0, 22).concat(hem);
    const walkA = EXAMINER, walkB = withHem(HEM_B), walkC = withHem(HEM_C);
    const attack = EXAMINER.slice(0, 11).concat(ARMS_UP).concat(EXAMINER.slice(22));
    const stun = recolor(EXAMINER, { r: 'g' });
    const mframes = { walk: [walkA, walkB, walkA, walkC], attack: [attack], stun: [stun] };
    for (const k in mframes) {
      Sprites.monster[k] = mframes[k].map((r) => bake(r));
      Sprites.monster[k + '_flip'] = mframes[k].map((r) => bake(r, true));
    }
    Sprites.monster.silhouette = bake(recolor(EXAMINER, { w: 'k', b: 'k', n: 'k', g: 'k', a: 'k', r: 'r' }));
    for (const k in ITEMS) Sprites.items[k] = bake(ITEMS[k]);
  };

  /* Pixel art for the DOM: converts a sprite grid into a single CSS box-shadow,
     so portraits in menus/encounters are literally drawn pixel-by-pixel in CSS. */
  Sprites.toBoxShadow = function (rows, px) {
    const parts = [];
    for (let y = 0; y < rows.length; y++) {
      for (let x = 0; x < rows[y].length; x++) {
        const col = S.SPRITE_PAL[rows[y][x]];
        if (col) parts.push(((x + 1) * px) + 'px ' + ((y + 1) * px) + 'px 0 0 ' + col);
      }
    }
    return parts.join(',');
  };

  Sprites.mountCSSPixelArt = function (el, rows, px) {
    el.innerHTML = '';
    el.style.width = rows[0].length * px + 'px';
    el.style.height = rows.length * px + 'px';
    el.style.position = el.style.position || 'relative';
    const dot = document.createElement('div');
    dot.className = 'css-pixel-art';
    dot.style.cssText = 'position:absolute;left:' + -px + 'px;top:' + -px + 'px;width:' + px + 'px;height:' + px + 'px;box-shadow:' + Sprites.toBoxShadow(rows, px);
    el.appendChild(dot);
  };
})(window.SOD);
