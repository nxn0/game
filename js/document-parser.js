/* document-parser.js — browser-side text extraction, no libraries.

   Supported:
   - .txt .md .markdown .csv .json .html .htm   → read as text (markdown/html cleaned)
   - .pdf   → minimal built-in PDF reader: FlateDecode streams (via DecompressionStream),
              object streams, ToUnicode CMaps, Tj/TJ text operators. Works for most
              text-based PDFs. Scanned PDFs or exotic font encodings are REPORTED as
              unreadable rather than guessed.
   - .docx .pptx .odt → built-in ZIP reader + XML text extraction
   - images → OCR only if the browser exposes TextDetector or an OCR provider is
              registered via SOD.OCR.register(fn). Otherwise clearly reported unavailable.

   parseFile(file) → Promise<{ ok, name, kind, text, topics[], warnings[], error? }> */
'use strict';
(function (S) {
  const Parser = S.DocParser = {};

  // ---------------- OCR integration point ----------------
  S.OCR = {
    provider: null, // async (blob) => string
    register(fn) { this.provider = fn; },
    available() { return !!this.provider || ('TextDetector' in window); },
    describe() {
      if (this.provider) return 'External OCR provider registered.';
      if ('TextDetector' in window) return "Browser TextDetector (experimental) available.";
      return 'OCR unavailable in this browser. Image notes cannot be read — paste the text instead, or register an OCR provider (see README).';
    }
  };

  const ext = (name) => (name.split('.').pop() || '').toLowerCase();

  Parser.parseFile = async function (file) {
    const e = ext(file.name);
    const base = { name: file.name, kind: e, text: '', topics: [], warnings: [], ok: false };
    try {
      if (['txt', 'text', 'csv', 'log', 'tex', 'rst'].includes(e)) {
        base.text = await file.text();
      } else if (['md', 'markdown'].includes(e)) {
        const r = Parser.cleanMarkdown(await file.text()); base.text = r.text; base.topics = r.topics;
      } else if (['html', 'htm'].includes(e)) {
        const r = Parser.cleanHTML(await file.text()); base.text = r.text; base.topics = r.topics;
      } else if (e === 'json') {
        base.text = Parser.jsonToText(await file.text());
      } else if (e === 'pdf') {
        const r = await Parser.parsePDF(await file.arrayBuffer()); base.text = r.text; base.warnings.push(...r.warnings);
      } else if (['docx', 'pptx', 'odt', 'odp'].includes(e)) {
        const r = await Parser.parseOfficeZip(await file.arrayBuffer(), e); base.text = r.text; base.warnings.push(...r.warnings);
      } else if (file.type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(e)) {
        base.kind = 'image';
        const r = await Parser.ocrImage(file); base.text = r.text; base.warnings.push(...r.warnings);
        if (!r.text) { base.error = r.warnings[0] || 'OCR unavailable.'; return base; }
      } else if (file.type.startsWith('text/')) {
        base.text = await file.text();
      } else {
        base.error = 'Unsupported file type ".' + e + '". Supported: TXT, MD, PDF, DOCX, PPTX, ODT, HTML, CSV, JSON, images (OCR when available).';
        return base;
      }
    } catch (err) {
      base.error = 'Could not read "' + file.name + '": ' + (err && err.message ? err.message : err);
      return base;
    }
    base.text = Parser.normalize(base.text);
    const words = base.text.split(/\s+/).filter(Boolean).length;
    if (words < 30) {
      base.error = 'Only ' + words + ' readable words were extracted from "' + file.name + '". ' + (base.warnings[0] || 'The file may be empty, scanned, or encoded in a way this parser cannot read.');
      return base;
    }
    if (!base.topics.length) base.topics = Parser.guessHeadings(base.text);
    base.ok = true;
    return base;
  };

  Parser.normalize = function (t) {
    return String(t).replace(/\r\n?/g, '\n').replace(/­/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
      .replace(/[–—]/g, ' - ').replace(/ﬁ/g, 'fi').replace(/ﬂ/g, 'fl').replace(/[\t\f\v]+/g, ' ')
      .replace(/-\n(?=[a-z])/g, '').replace(/[ ]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  };

  Parser.cleanMarkdown = function (md) {
    const topics = [];
    const text = md.replace(/```[\s\S]*?```/g, (m) => m.replace(/```\w*/g, ''))
      .split('\n').map((line) => {
        const h = line.match(/^\s{0,3}#{1,6}\s+(.*)$/);
        if (h) { topics.push(h[1].replace(/[#*_`]/g, '').trim()); return '\n' + h[1] + '\n'; }
        return line.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
          .replace(/^\s*[-*+]\s+/, '').replace(/^\s*\d+\.\s+/, '').replace(/^\s*>\s?/, '')
          .replace(/(\*\*|__|\*|_|`)/g, '').replace(/\|/g, ' ');
      }).join('\n');
    return { text, topics };
  };

  Parser.cleanHTML = function (html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script,style,noscript').forEach((n) => n.remove());
    const topics = Array.from(doc.querySelectorAll('h1,h2,h3')).map((h) => h.textContent.trim()).filter(Boolean);
    doc.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6,br,tr').forEach((n) => n.append('\n'));
    return { text: doc.body ? doc.body.textContent : '', topics };
  };

  Parser.jsonToText = function (s) {
    const out = [];
    const walk = (v, k) => {
      if (v == null) return;
      if (typeof v === 'string') out.push(k && isNaN(k) ? k + ': ' + v : v);
      else if (Array.isArray(v)) v.forEach((x) => walk(x));
      else if (typeof v === 'object') for (const kk in v) walk(v[kk], kk);
    };
    walk(JSON.parse(s));
    return out.join('\n');
  };

  // Lines that look like headings: short, Title Case or ALL CAPS, no final period.
  Parser.guessHeadings = function (text) {
    const out = [];
    for (const line of text.split('\n')) {
      const l = line.trim();
      if (l.length < 3 || l.length > 60 || /[.,;:]$/.test(l)) continue;
      const words = l.split(/\s+/);
      if (words.length > 8) continue;
      const caps = words.filter((w) => /^[A-Z0-9]/.test(w)).length;
      if (caps / words.length >= 0.6 && /[A-Za-z]{3}/.test(l)) out.push(l.replace(/^[\d.\s]+/, ''));
    }
    return Array.from(new Set(out)).slice(0, 30);
  };

  // ---------------- inflate helper ----------------
  async function inflate(bytes, format = 'deflate') {
    if (!('DecompressionStream' in window)) throw new Error('This browser lacks DecompressionStream; compressed files cannot be read.');
    const ds = new DecompressionStream(format);
    const writer = ds.writable.getWriter();
    writer.write(bytes).catch(() => { });
    writer.close().catch(() => { });
    const reader = ds.readable.getReader();
    const chunks = []; let total = 0;
    try {
      for (; ;) { const { value, done } = await reader.read(); if (done) break; chunks.push(value); total += value.length; }
    } catch (e) { if (!total) throw e; /* keep partial output on trailing garbage */ }
    const out = new Uint8Array(total); let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.length; }
    return out;
  }
  function latin1(bytes, start = 0, end = bytes.length) {
    let s = '';
    for (let i = start; i < end; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(end, i + 8192)));
    return s;
  }

  // ---------------- PDF ----------------
  Parser.parsePDF = async function (buf) {
    const bytes = new Uint8Array(buf);
    const src = latin1(bytes);
    const warnings = [];
    if (!src.startsWith('%PDF')) throw new Error('Not a PDF file.');
    if (/\/Encrypt\s/.test(src)) return { text: '', warnings: ['This PDF is encrypted/password-protected and cannot be read in the browser.'] };

    const objects = new Map(); // num -> { dict: string, data: Uint8Array|null }
    const objRe = /(\d+)\s+(\d+)\s+obj\b/g;
    let m;
    while ((m = objRe.exec(src))) {
      const num = +m[1]; const start = m.index + m[0].length;
      const end = src.indexOf('endobj', start);
      if (end < 0) break;
      const body = src.slice(start, end);
      const si = body.indexOf('stream');
      let dict = body, data = null;
      if (si >= 0 && /^stream\r?\n/.test(body.slice(si, si + 8))) {
        dict = body.slice(0, si);
        let ds = start + si + 6; if (src[ds] === '\r') ds++; if (src[ds] === '\n') ds++;
        let de = src.indexOf('endstream', ds); if (de < 0) de = end;
        while (de > ds && (src[de - 1] === '\n' || src[de - 1] === '\r')) de--;
        data = bytes.subarray(ds, de);
      }
      objects.set(num, { dict, data });
      objRe.lastIndex = end;
    }

    const decode = async (o) => {
      if (!o.data) return null;
      if (o.decoded !== undefined) return o.decoded;
      const filt = (o.dict.match(/\/Filter\s*(\[[^\]]*\]|\/\w+)/) || [])[1] || '';
      try {
        if (!filt) o.decoded = o.data;
        else if (/^\/FlateDecode$|^\[\s*\/FlateDecode\s*\]$/.test(filt.trim())) o.decoded = await inflate(o.data);
        else if (/ASCIIHexDecode/.test(filt) && !/Flate|LZW|DCT|85/.test(filt.replace('ASCIIHexDecode', ''))) {
          const hex = latin1(o.data).replace(/[^0-9a-fA-F]/g, ''); const out = new Uint8Array(hex.length >> 1);
          for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
          o.decoded = out;
        } else o.decoded = null; // images, LZW, etc. — not text
      } catch (e) { o.decoded = null; }
      return o.decoded;
    };

    // Expand object streams (PDF 1.5+) so fonts stored inside them are found.
    for (const [, o] of Array.from(objects)) {
      if (!/\/Type\s*\/ObjStm/.test(o.dict)) continue;
      const d = await decode(o); if (!d) continue;
      const s = latin1(d);
      const n = +(o.dict.match(/\/N\s+(\d+)/) || [])[1], first = +(o.dict.match(/\/First\s+(\d+)/) || [])[1];
      const nums = s.slice(0, first).trim().split(/\s+/).map(Number);
      for (let i = 0; i < n; i++) {
        const on = nums[i * 2], off = nums[i * 2 + 1], next = i + 1 < n ? nums[i * 2 + 3] : s.length - first;
        if (!objects.has(on)) objects.set(on, { dict: s.slice(first + off, first + next), data: null });
      }
    }

    // Fonts: resource name → font object → ToUnicode CMap
    const cmaps = new Map(); // fontObjNum -> { map: Map(code->str), bytes: 1|2 }
    for (const [num, o] of objects) {
      const tu = o.dict.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/);
      if (!tu) continue;
      const cm = objects.get(+tu[1]); if (!cm) continue;
      const d = await decode(cm); if (!d) continue;
      cmaps.set(num, parseCMap(latin1(d)));
    }
    const fontByName = new Map();
    const addFontDict = (txt) => { const re = /\/([^\s/<>\[\]()]+)\s+(\d+)\s+\d+\s+R/g; let mm; while ((mm = re.exec(txt))) if (!fontByName.has(mm[1])) fontByName.set(mm[1], +mm[2]); };
    for (const [, o] of objects) {
      const fm = o.dict.match(/\/Font\s*<<([\s\S]*?)>>/); if (fm) addFontDict(fm[1]);
      const fr = o.dict.match(/\/Font\s+(\d+)\s+\d+\s+R/); if (fr && objects.get(+fr[1])) addFontDict(objects.get(+fr[1]).dict);
    }

    // Order content streams by page order where possible.
    const contentNums = [];
    for (const [, o] of objects) {
      if (!/\/Type\s*\/Page\b/.test(o.dict)) continue;
      const c = o.dict.match(/\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/);
      if (!c) continue;
      const re = /(\d+)\s+\d+\s+R/g; let mm; while ((mm = re.exec(c[1]))) contentNums.push(+mm[1]);
    }
    const pages = [];
    const seen = new Set();
    const candidates = contentNums.length ? contentNums : Array.from(objects.keys());
    for (const n of candidates) {
      if (seen.has(n)) continue; seen.add(n);
      const o = objects.get(n); if (!o || !o.data) continue;
      const d = await decode(o); if (!d) continue;
      const s = latin1(d);
      if (!/\bBT\b/.test(s) || !/(Tj|TJ|'|")/.test(s)) continue;
      pages.push(extractContentText(s, fontByName, cmaps));
    }
    let text = pages.join('\n\n');
    const letters = (text.match(/[A-Za-zÀ-ɏͰ-ϿЀ-ӿ]/g) || []).length;
    const ratio = text.length ? letters / text.replace(/\s/g, '').length : 0;
    if (!pages.length) warnings.push('No text layer found. This PDF is probably scanned images — OCR would be needed.');
    else if (ratio < 0.55) {
      warnings.push('The PDF uses font encodings this lightweight parser cannot decode reliably. The extracted text looked like gibberish, so it was discarded. Try exporting the PDF as text, or paste the notes.');
      text = '';
    }
    return { text, warnings };
  };

  function parseCMap(s) {
    const map = new Map(); let bytes = 1;
    const cs = s.match(/begincodespacerange\s*<([0-9a-fA-F]+)>/); if (cs && cs[1].length >= 4) bytes = 2;
    const hexToStr = (h) => { let out = ''; for (let i = 0; i + 4 <= h.length; i += 4) out += String.fromCharCode(parseInt(h.substr(i, 4), 16)); if (h.length === 2) out = String.fromCharCode(parseInt(h, 16)); return out; };
    let b;
    const charRe = /beginbfchar([\s\S]*?)endbfchar/g;
    while ((b = charRe.exec(s))) { const re = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g; let mm; while ((mm = re.exec(b[1]))) map.set(parseInt(mm[1], 16), hexToStr(mm[2])); }
    const rangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
    while ((b = rangeRe.exec(s))) {
      const re = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<([0-9a-fA-F]+)>|\[([^\]]*)\])/g; let mm;
      while ((mm = re.exec(b[1]))) {
        const lo = parseInt(mm[1], 16), hi = parseInt(mm[2], 16);
        if (hi - lo > 5000) continue;
        if (mm[4] !== undefined) { const startCode = parseInt(mm[4], 16); for (let c = lo; c <= hi; c++) map.set(c, String.fromCharCode(startCode + (c - lo))); }
        else { const arr = (mm[5].match(/<([0-9a-fA-F]+)>/g) || []).map((x) => hexToStr(x.slice(1, -1))); for (let c = lo; c <= hi; c++) map.set(c, arr[c - lo] || ''); }
      }
    }
    return { map, bytes };
  }

  // Tokenise a content stream and pull text out of the text-showing operators.
  function extractContentText(s, fontByName, cmaps) {
    let out = '', cm = null, i = 0;
    let fs = 10, ta = 1, td = 1, lx = 0, ly = 0, cx = 0, cy = 0, started = false;
    const stack = [];
    const moveTo = (nx, ny) => {
      if (started) {
        if (Math.abs(ny - cy) > fs * Math.abs(td) * 0.5) out += '\n';
        else { const gap = nx - cx; if ((gap > fs * Math.abs(ta) * 0.18 || gap < -fs * Math.abs(ta) * 1.5) && !/\s$/.test(out)) out += ' '; }
      }
      lx = nx; ly = ny; cx = nx; cy = ny;
    };
    const show = (str) => { started = true; out += str; cx += str.length * fs * 0.5 * Math.abs(ta); };
    const n = s.length;
    const decodeStr = (raw) => {
      if (cm) {
        let r = '';
        if (cm.bytes === 2) { for (let k = 0; k + 1 < raw.length; k += 2) { const code = (raw.charCodeAt(k) << 8) | raw.charCodeAt(k + 1); r += cm.map.has(code) ? cm.map.get(code) : ''; } }
        else for (let k = 0; k < raw.length; k++) { const code = raw.charCodeAt(k); r += cm.map.has(code) ? cm.map.get(code) : raw[k]; }
        return r;
      }
      return raw.replace(/[\x00-\x08\x0E-\x1F]/g, '');
    };
    while (i < n) {
      const c = s[i];
      if (c === '(') { // literal string
        let depth = 1, j = i + 1, str = '';
        while (j < n && depth > 0) {
          const ch = s[j];
          if (ch === '\\') {
            const nx = s[j + 1];
            const esc = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' };
            if (esc[nx] !== undefined) { str += esc[nx]; j += 2; continue; }
            if (/[0-7]/.test(nx)) { const oct = s.substr(j + 1, 3).match(/^[0-7]{1,3}/)[0]; str += String.fromCharCode(parseInt(oct, 8)); j += 1 + oct.length; continue; }
            j += 2; continue;
          }
          if (ch === '(') depth++;
          else if (ch === ')') { depth--; if (!depth) break; }
          str += ch; j++;
        }
        stack.push({ str }); i = j + 1; continue;
      }
      if (c === '<' && s[i + 1] !== '<') {
        const j = s.indexOf('>', i); const hex = s.slice(i + 1, j).replace(/\s/g, '');
        let str = ''; for (let k = 0; k < hex.length; k += 2) str += String.fromCharCode(parseInt((hex.substr(k, 2) + '0').slice(0, 2), 16));
        stack.push({ str }); i = j + 1; continue;
      }
      if (c === '[') { stack.push({ arrStart: true }); i++; continue; }
      if (c === ']') {
        const arr = [];
        while (stack.length && !stack[stack.length - 1].arrStart) arr.unshift(stack.pop());
        stack.pop(); stack.push({ arr }); i++; continue;
      }
      if (c === '%') { while (i < n && s[i] !== '\n' && s[i] !== '\r') i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      let j = i; while (j < n && !/[\s()<>\[\]/%]/.test(s[j])) j++;
      if (c === '/') { j = i + 1; while (j < n && !/[\s()<>\[\]/%]/.test(s[j])) j++; stack.push({ name: s.slice(i + 1, j) }); i = j; continue; }
      if (j === i) { i++; continue; }
      const tok = s.slice(i, j); i = j;
      if (/^[-+.\d]+$/.test(tok)) { stack.push({ num: parseFloat(tok) }); continue; }
      // operator — track the text cursor so spaces/newlines come from real geometry,
      // not from every kerning reposition.
      const nums = () => stack.filter((x) => x.num !== undefined).map((x) => x.num);
      switch (tok) {
        case 'BT': ta = 1; td = 1; break;
        case 'Tf': {
          const nm = stack[stack.length - 2], sz = stack[stack.length - 1];
          if (sz && sz.num) fs = Math.abs(sz.num);
          const fo = nm && nm.name ? fontByName.get(nm.name) : null;
          cm = fo !== undefined && fo !== null ? cmaps.get(fo) || null : null;
          break;
        }
        case 'Tm': { const n = nums(); if (n.length >= 6) { ta = n[n.length - 6] || 1; td = n[n.length - 3] || 1; moveTo(n[n.length - 2], n[n.length - 1]); } break; }
        case 'Td': case 'TD': { const n = nums(); if (n.length >= 2) moveTo(lx + n[n.length - 2] * ta, ly + n[n.length - 1] * td); break; }
        case 'T*': moveTo(lx, ly - fs * td * 1.2); break;
        case 'Tj': case "'": case '"': {
          if (tok !== 'Tj') moveTo(lx, ly - fs * td * 1.2);
          const t = stack[stack.length - 1]; if (t && t.str !== undefined) show(decodeStr(t.str));
          break;
        }
        case 'TJ': {
          const t = stack[stack.length - 1];
          if (t && t.arr) for (const el of t.arr) {
            if (el.str !== undefined) show(decodeStr(el.str));
            else if (el.num !== undefined) { cx -= el.num / 1000 * fs * Math.abs(ta); if (el.num < -250 && !/\s$/.test(out)) out += ' '; }
          }
          break;
        }
        case 'ET': break;
        default: break;
      }
      stack.length = 0;
    }
    // Kerning leftovers: a lone capital split from its word ("W orld"), spaces before punctuation.
    return out.replace(/[ ]+\n/g, '\n').replace(/ ([.,;:!?)])/g, '$1').replace(/\b([B-HJ-Z]) (?=[a-z]{2,})/g, '$1');
  }

  // ---------------- ZIP (DOCX / PPTX / ODT) ----------------
  async function readZip(buf) {
    const b = new Uint8Array(buf), dv = new DataView(buf);
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('Not a valid ZIP-based document.');
    const count = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
    const entries = [];
    for (let k = 0; k < count; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nlen));
      entries.push({ name, method, csize, off });
      p += 46 + nlen + elen + clen;
    }
    return {
      names: entries.map((e) => e.name),
      async read(name) {
        const e = entries.find((x) => x.name === name); if (!e) return null;
        const ln = dv.getUint16(e.off + 26, true), le = dv.getUint16(e.off + 28, true);
        const start = e.off + 30 + ln + le; const data = b.subarray(start, start + e.csize);
        const raw = e.method === 0 ? data : await inflate(data, 'deflate-raw');
        return new TextDecoder().decode(raw);
      }
    };
  }

  function xmlText(xml, paraTag, textTag) {
    return xml.replace(new RegExp('</' + paraTag + '>', 'g'), '\n').replace(/<w:tab\/>/g, ' ').replace(/<w:br\/>/g, '\n')
      .replace(new RegExp('<(?!/?' + textTag + '[ >])[^>]+>', 'g'), '').replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
  }

  Parser.parseOfficeZip = async function (buf, e) {
    const zip = await readZip(buf); const warnings = [];
    let text = '';
    if (e === 'docx') {
      const x = await zip.read('word/document.xml'); if (!x) throw new Error('word/document.xml missing.');
      text = xmlText(x, 'w:p', 'w:t');
    } else if (e === 'pptx') {
      const slides = zip.names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
      for (const sl of slides) text += xmlText(await zip.read(sl), 'a:p', 'a:t') + '\n\n';
    } else {
      const x = await zip.read('content.xml'); if (!x) throw new Error('content.xml missing.');
      text = xmlText(x, 'text:p', 'text:span');
    }
    return { text, warnings };
  };

  // ---------------- Images (OCR hook) ----------------
  Parser.ocrImage = async function (file) {
    if (S.OCR.provider) {
      const text = await S.OCR.provider(file);
      return { text: text || '', warnings: text ? [] : ['OCR provider returned no text.'] };
    }
    if ('TextDetector' in window) {
      try {
        const bmp = await createImageBitmap(file);
        const res = await new window.TextDetector().detect(bmp);
        const text = res.map((r) => r.rawValue).join('\n');
        return { text, warnings: text ? ['Text read with the experimental browser TextDetector; check the preview for errors.'] : ['TextDetector found no text in this image.'] };
      } catch (err) {
        return { text: '', warnings: ['TextDetector failed: ' + err.message] };
      }
    }
    return { text: '', warnings: [S.OCR.describe()] };
  };
})(window.SOD);
