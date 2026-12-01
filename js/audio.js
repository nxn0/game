/* audio.js — 100% procedural sound with the Web Audio API. No audio files.
   Buses: master → (music, sfx, ambience). Positional cues use stereo panning,
   distance attenuation and a low-pass "wall muffle" filter. */
'use strict';
(function (S) {
  const U = S.util;
  const A = S.Audio = { ready: false, muted: false };
  let ctx, master, musicBus, sfxBus, ambBus, reverb, reverbSend, noiseBuf;
  let breath = null, buzz = null, drone = null, chase = null, motor = null;
  let heartbeatTimer = 0, heartbeatRate = 0, heartbeatVol = 0;

  A.init = function () {
    if (A.ready) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { console.warn('Web Audio unsupported'); return; }
    ctx = new AC();
    master = ctx.createGain(); master.connect(ctx.destination);
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4;
    comp.connect(master);
    musicBus = ctx.createGain(); musicBus.connect(comp);
    sfxBus = ctx.createGain(); sfxBus.connect(comp);
    ambBus = ctx.createGain(); ambBus.connect(comp);
    // Generated impulse response → cavernous reverb
    reverb = ctx.createConvolver();
    const len = ctx.sampleRate * 2.6, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    reverb.buffer = ir;
    reverbSend = ctx.createGain(); reverbSend.gain.value = 0.35;
    reverbSend.connect(reverb); reverb.connect(comp);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    A.ready = true;
    A.applySettings(S.Save ? S.Save.settings : null);
  };

  A.applySettings = function (st) {
    if (!A.ready || !st) return;
    A.muted = !!st.mute;
    const t = ctx.currentTime;
    master.gain.setTargetAtTime(A.muted ? 0 : st.master, t, 0.05);
    musicBus.gain.setTargetAtTime(st.music, t, 0.05);
    sfxBus.gain.setTargetAtTime(st.sfx, t, 0.05);
    ambBus.gain.setTargetAtTime(st.sfx * 0.9, t, 0.05);
  };

  // ---------- building blocks ----------
  function noise(dur, when = 0) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    s.start(ctx.currentTime + when, Math.random() * 1.5); s.stop(ctx.currentTime + when + dur + 0.05);
    return s;
  }
  function env(gainNode, t0, a, peak, d) {
    const g = gainNode.gain; g.setValueAtTime(0.0001, t0); g.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t0 + a); g.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  }
  function out(node, pan = 0, wet = 0.2, bus = sfxBus) {
    const p = ctx.createStereoPanner(); p.pan.value = U.clamp(pan, -1, 1);
    node.connect(p); p.connect(bus);
    if (wet > 0) { const w = ctx.createGain(); w.gain.value = wet; p.connect(w); w.connect(reverbSend); }
    return p;
  }
  function filt(type, freq, q = 1) { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; return f; }
  function osc(type, freq) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq; return o; }
  function shaper(amount) {
    const ws = ctx.createWaveShaper(); const n = 1024, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = i / n * 2 - 1; c[i] = ((1 + amount) * x) / (1 + amount * Math.abs(x)); }
    ws.curve = c; return ws;
  }
  const ok = () => A.ready && !A.muted;

  // ---------- one-shots ----------
  A.step = function (surface, vol = 0.3, pan = 0, heavy = false) {
    if (!ok()) return;
    const t = ctx.currentTime, g = ctx.createGain();
    const n = noise(0.25);
    let f;
    if (surface === 'water') f = filt('bandpass', 1400, 0.7);
    else if (surface === 'carpet') f = filt('lowpass', 380, 0.5);
    else if (surface === 'wood') f = filt('bandpass', 320 + Math.random() * 60, 3);
    else f = filt('bandpass', heavy ? 260 : 900 + Math.random() * 300, heavy ? 1.5 : 1.2);
    n.connect(f); f.connect(g);
    env(g, t, 0.005, vol * (heavy ? 1.6 : 1), surface === 'water' ? 0.22 : heavy ? 0.18 : 0.07);
    out(g, pan, heavy ? 0.4 : 0.15);
    if (heavy) { const o = osc('sine', 70), og = ctx.createGain(); o.frequency.exponentialRampToValueAtTime(38, t + 0.2); o.connect(og); env(og, t, 0.005, vol * 0.8, 0.22); out(og, pan, 0.3); o.start(t); o.stop(t + 0.3); }
  };

  A.door = function (opening = true, pan = 0, vol = 0.5) {
    if (!ok()) return;
    const t = ctx.currentTime;
    const o = osc('sawtooth', opening ? 180 : 140), f = filt('bandpass', 900, 8), g = ctx.createGain();
    o.frequency.setValueAtTime(opening ? 160 : 230, t); o.frequency.linearRampToValueAtTime(opening ? 260 : 120, t + 0.45);
    o.connect(f); f.connect(g); env(g, t, 0.05, vol * 0.25, 0.45); out(g, pan, 0.3); o.start(t); o.stop(t + 0.6);
    const n = noise(0.2, 0.42), nf = filt('lowpass', 300), ng = ctx.createGain();
    n.connect(nf); nf.connect(ng); env(ng, t + 0.42, 0.005, vol * 0.9, 0.2); out(ng, pan, 0.4);
  };

  A.locked = function () {
    if (!ok()) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 3; i++) { const n = noise(0.06, i * 0.07), f = filt('bandpass', 1800, 4), g = ctx.createGain(); n.connect(f); f.connect(g); env(g, t + i * 0.07, 0.002, 0.35, 0.05); out(g, 0, 0.1); }
  };

  A.pickup = function () {
    if (!ok()) return;
    const t = ctx.currentTime;
    [523, 784].forEach((fr, i) => { const o = osc('square', fr), f = filt('lowpass', 2000), g = ctx.createGain(); o.connect(f); f.connect(g); env(g, t + i * 0.08, 0.005, 0.08, 0.15); out(g, 0, 0.2); o.start(t + i * 0.08); o.stop(t + i * 0.08 + 0.2); });
  };

  A.ui = function (kind = 'move') {
    if (!ok()) return;
    const t = ctx.currentTime, o = osc('square', kind === 'select' ? 660 : kind === 'back' ? 220 : 440), g = ctx.createGain();
    o.connect(g); env(g, t, 0.002, 0.05, kind === 'select' ? 0.12 : 0.05); out(g, 0, 0, sfxBus); o.start(t); o.stop(t + 0.15);
  };

  A.click = function () { // flashlight switch
    if (!ok()) return;
    const t = ctx.currentTime, n = noise(0.03), f = filt('highpass', 3000), g = ctx.createGain();
    n.connect(f); f.connect(g); env(g, t, 0.001, 0.3, 0.02); out(g, 0, 0);
  };

  A.impact = function (pan = 0, vol = 0.6) { // distant bang somewhere in the building
    if (!ok()) return;
    const t = ctx.currentTime, n = noise(0.8), f = filt('lowpass', 180), g = ctx.createGain();
    n.connect(f); f.connect(g); env(g, t, 0.01, vol, 0.7); out(g, pan, 0.9);
    const o = osc('sine', 55), og = ctx.createGain(); o.frequency.exponentialRampToValueAtTime(30, t + 0.6); o.connect(og); env(og, t, 0.01, vol * 0.7, 0.6); out(og, pan, 0.8); o.start(t); o.stop(t + 0.8);
  };

  A.creak = function (pan = 0, vol = 0.25) {
    if (!ok()) return;
    const t = ctx.currentTime, o = osc('sawtooth', 90), f = filt('bandpass', 700, 12), g = ctx.createGain();
    o.frequency.setValueAtTime(80, t); o.frequency.linearRampToValueAtTime(110 + Math.random() * 60, t + 1.2);
    o.connect(f); f.connect(g); env(g, t, 0.3, vol * 0.3, 1.1); out(g, pan, 0.8); o.start(t); o.stop(t + 1.6);
  };

  A.whisper = function (pan = 0, vol = 0.2, dur = 1.6) {
    if (!ok()) return;
    const t = ctx.currentTime, n = noise(dur), f = filt('bandpass', 2600, 2), g = ctx.createGain(), am = ctx.createGain();
    const lfo = osc('square', 7 + Math.random() * 5), lg = ctx.createGain(); lg.gain.value = 0.5; am.gain.value = 0.5;
    lfo.connect(lg); lg.connect(am.gain);
    n.connect(f); f.connect(am); am.connect(g); env(g, t, 0.3, vol, dur - 0.3); out(g, pan, 0.6);
    lfo.start(t); lfo.stop(t + dur);
  };

  // Monster vocalisation: formant-filtered buzz with vibrato, distortion and reverb.
  A.monsterCall = function (kind = 'growl', pan = 0, vol = 0.5, muffled = false) {
    if (!ok()) return;
    const t = ctx.currentTime;
    const dur = kind === 'shriek' ? 1.4 : kind === 'murmur' ? 1.8 : 1.2;
    const base = kind === 'shriek' ? 320 : kind === 'murmur' ? 110 : 62;
    const g = ctx.createGain(), mix = ctx.createGain(); mix.gain.value = 1;
    const ws = shaper(kind === 'growl' ? 30 : 8);
    const lp = filt('lowpass', muffled ? 500 : 4000);
    [0, 7, -5].forEach((det) => {
      const o = osc('sawtooth', base); o.detune.value = det * 3;
      if (kind === 'shriek') o.frequency.exponentialRampToValueAtTime(base * 2.4, t + dur);
      if (kind === 'growl') o.frequency.linearRampToValueAtTime(base * 0.8, t + dur);
      const vib = osc('sine', kind === 'growl' ? 23 : 6), vg = ctx.createGain(); vg.gain.value = base * (kind === 'growl' ? 0.15 : 0.04);
      vib.connect(vg); vg.connect(o.frequency); o.connect(mix); o.start(t); o.stop(t + dur + 0.1); vib.start(t); vib.stop(t + dur + 0.1);
    });
    const f1 = filt('bandpass', kind === 'shriek' ? 1200 : 700, 6), f2 = filt('bandpass', kind === 'shriek' ? 2600 : 1150, 8);
    if (kind === 'murmur') { // syllable-like formant movement
      for (let i = 0; i < 7; i++) { const tt = t + i * 0.24; f1.frequency.setValueAtTime(300 + Math.random() * 600, tt); f2.frequency.setValueAtTime(800 + Math.random() * 1400, tt); }
    }
    mix.connect(ws); ws.connect(f1); ws.connect(f2); f1.connect(lp); f2.connect(lp); lp.connect(g);
    env(g, t, kind === 'shriek' ? 0.05 : 0.2, vol * 0.5, dur);
    out(g, pan, 0.7);
  };

  A.encounterSting = function () {
    if (!ok()) return;
    const t = ctx.currentTime;
    [55, 58.3, 82.4, 87.3, 349, 370].forEach((fr, i) => {
      const o = osc(i < 4 ? 'sawtooth' : 'triangle', fr), f = filt('lowpass', 1400), g = ctx.createGain();
      o.connect(f); f.connect(g); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.9); g.gain.setValueAtTime(0.09, t + 0.9); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
      out(g, (i % 2 ? 0.3 : -0.3), 0.6, musicBus); o.start(t); o.stop(t + 2.8);
    });
    A.impact(0, 0.9);
  };

  A.correct = function () {
    if (!ok()) return;
    const t = ctx.currentTime;
    [392, 466, 587, 784].forEach((fr, i) => { const o = osc('triangle', fr), g = ctx.createGain(); o.connect(g); env(g, t + i * 0.09, 0.01, 0.12, 0.7); out(g, 0, 0.5, musicBus); o.start(t + i * 0.09); o.stop(t + i * 0.09 + 0.9); });
  };

  A.wrong = function () {
    if (!ok()) return;
    const t = ctx.currentTime;
    const o = osc('sawtooth', 110), o2 = osc('sawtooth', 116), g = ctx.createGain(), ws = shaper(20);
    o.connect(ws); o2.connect(ws); ws.connect(g); env(g, t, 0.01, 0.2, 0.8); out(g, 0, 0.4); o.start(t); o2.start(t); o.stop(t + 0.9); o2.stop(t + 0.9);
    A.monsterCall('shriek', 0, 0.6);
  };

  A.alarm = function () { // terminal failure beeps — loud, attracts the monster
    if (!ok()) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 4; i++) { const o = osc('square', i % 2 ? 880 : 660), g = ctx.createGain(); o.connect(g); env(g, t + i * 0.18, 0.005, 0.12, 0.15); out(g, 0, 0.5); o.start(t + i * 0.18); o.stop(t + i * 0.18 + 0.17); }
  };

  A.terminalBeep = function () {
    if (!ok()) return;
    const t = ctx.currentTime, o = osc('square', 1200), g = ctx.createGain(); o.connect(g); env(g, t, 0.002, 0.05, 0.05); out(g, 0, 0.1); o.start(t); o.stop(t + 0.08);
  };

  A.staticBurst = function (vol = 0.15, dur = 0.3) {
    if (!ok()) return;
    const t = ctx.currentTime, n = noise(dur), f = filt('highpass', 1500), g = ctx.createGain();
    n.connect(f); f.connect(g); env(g, t, 0.005, vol, dur); out(g, 0, 0);
  };

  A.powerOn = function () {
    if (!ok()) return;
    const t = ctx.currentTime;
    A.impact(0, 1);
    const o = osc('sawtooth', 40), f = filt('lowpass', 200), g = ctx.createGain();
    o.frequency.exponentialRampToValueAtTime(120, t + 1.5); o.connect(f); f.connect(g); env(g, t, 0.4, 0.25, 1.4); out(g, 0, 0.6); o.start(t); o.stop(t + 2);
  };

  // ---------- continuous layers ----------
  A.startAmbience = function () {
    if (!A.ready || drone) return;
    const t = ctx.currentTime;
    const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const lp = filt('lowpass', 140), ng = ctx.createGain(); ng.gain.value = 0.18;
    n.connect(lp); lp.connect(ng); ng.connect(ambBus); n.start(t);
    const o1 = osc('sine', 49), o2 = osc('sine', 49.6), og = ctx.createGain(); og.gain.value = 0.05;
    o1.connect(og); o2.connect(og); og.connect(ambBus); o1.start(t); o2.start(t);
    drone = { stop() { [n, o1, o2].forEach((s) => s.stop()); } };

    // fluorescent buzz (gain driven by proximity to a lit fixture)
    const b1 = osc('sawtooth', 120), b2 = osc('square', 240), bf = filt('bandpass', 1800, 3), bg = ctx.createGain(); bg.gain.value = 0;
    b1.connect(bf); b2.connect(bf); bf.connect(bg); bg.connect(ambBus); b1.start(t); b2.start(t);
    buzz = { gain: bg, stop() { b1.stop(); b2.stop(); } };

    // monster breathing (gain/pan/muffle driven per frame)
    const bn = ctx.createBufferSource(); bn.buffer = noiseBuf; bn.loop = true;
    const bp = filt('bandpass', 520, 1.4), mf = filt('lowpass', 3000), bgn = ctx.createGain(), pan = ctx.createStereoPanner();
    bgn.gain.value = 0; bn.connect(bp); bp.connect(mf); mf.connect(bgn); bgn.connect(pan); pan.connect(sfxBus); bn.start(t);
    const wet = ctx.createGain(); wet.gain.value = 0.25; pan.connect(wet); wet.connect(reverbSend);
    breath = { gain: bgn, pan, muffle: mf, stop() { bn.stop(); } };
  };

  A.stopAll = function () {
    if (!A.ready) return;
    [drone, buzz, breath].forEach((x) => x && x.stop());
    drone = buzz = breath = null;
    A.setChase(0); A.setMotor(false);
    heartbeatRate = 0;
  };

  A.setBuzz = function (level) { if (buzz) buzz.gain.gain.setTargetAtTime(level * 0.025, ctx.currentTime, 0.03); };

  A.setBreathing = function (vol, pan, muffled, phase) {
    if (!breath) return;
    const t = ctx.currentTime;
    const cycle = Math.pow(Math.max(0, Math.sin(phase)), 3); // inhale/exhale
    breath.gain.gain.setTargetAtTime(vol * cycle * 0.5, t, 0.06);
    breath.pan.pan.setTargetAtTime(U.clamp(pan, -1, 1), t, 0.1);
    breath.muffle.frequency.setTargetAtTime(muffled ? 450 : 3200, t, 0.1);
  };

  A.setHeartbeat = function (intensity) {
    heartbeatRate = intensity > 0.05 ? 0.9 - intensity * 0.5 : 0;
    heartbeatVol = intensity;
  };

  // Chase music: scheduled pulse + dissonant stabs; intensity 0..1
  A.setChase = function (intensity) {
    if (!A.ready) return;
    if (intensity <= 0) { if (chase) { chase.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.8); const c = chase; setTimeout(() => c.stop(), 3500); chase = null; } return; }
    if (!chase) {
      const g = ctx.createGain(); g.gain.value = 0; g.connect(musicBus);
      const o = osc('sawtooth', 41.2), o2 = osc('sawtooth', 43.65), lp = filt('lowpass', 220, 4), dg = ctx.createGain(); dg.gain.value = 0.18;
      o.connect(lp); o2.connect(lp); lp.connect(dg); dg.connect(g); o.start(); o2.start();
      const lfo = osc('sine', 4.66), lg = ctx.createGain(); lg.gain.value = 120; lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
      chase = { gain: g, next: ctx.currentTime + 0.1, beat: 0, stop() { o.stop(); o2.stop(); lfo.stop(); } };
    }
    chase.intensity = intensity;
    chase.gain.gain.setTargetAtTime(intensity * 0.9, ctx.currentTime, 0.4);
  };

  A.setMotor = function (on) {
    if (!A.ready) return;
    if (on && !motor) {
      const t = ctx.currentTime, o = osc('sawtooth', 47), n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
      const lp = filt('lowpass', 400), g = ctx.createGain(); g.gain.value = 0.0001; g.gain.exponentialRampToValueAtTime(0.35, t + 1);
      const lfo = osc('square', 3), lg = ctx.createGain(); lg.gain.value = 0.12; lfo.connect(lg); lg.connect(g.gain);
      o.connect(lp); n.connect(lp); lp.connect(g); out(g, 0.6, 0.7); o.start(); n.start(); lfo.start();
      motor = { stop() { g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.2); setTimeout(() => { o.stop(); n.stop(); lfo.stop(); }, 1000); } };
    } else if (!on && motor) { motor.stop(); motor = null; }
  };

  // Called every frame from the engine for scheduled/rhythmic layers.
  A.update = function (dt) {
    if (!A.ready || A.muted) return;
    const t = ctx.currentTime;
    if (heartbeatRate > 0) {
      heartbeatTimer -= dt;
      if (heartbeatTimer <= 0) {
        heartbeatTimer = heartbeatRate;
        [0, 0.16].forEach((d, i) => { const o = osc('sine', i ? 48 : 58), g = ctx.createGain(); o.frequency.exponentialRampToValueAtTime(34, t + d + 0.15); o.connect(g); env(g, t + d, 0.01, 0.35 * heartbeatVol * (i ? 0.7 : 1), 0.16); out(g, 0, 0, musicBus); o.start(t + d); o.stop(t + d + 0.25); });
      }
    }
    if (chase) {
      while (chase.next < t + 0.15) {
        const bt = chase.next, b = chase.beat++;
        const k = osc('sine', 90), kg = ctx.createGain(); k.frequency.setValueAtTime(90, bt); k.frequency.exponentialRampToValueAtTime(35, bt + 0.12); k.connect(kg); env(kg, bt, 0.003, 0.5, 0.14); out(kg, 0, 0.1, musicBus); k.start(bt); k.stop(bt + 0.2);
        if (b % 8 === 6 || (chase.intensity > 0.7 && b % 4 === 2)) {
          [233, 247, 349].forEach((fr) => { const o = osc('sawtooth', fr * (b % 16 === 6 ? 1 : 1.06)), f = filt('lowpass', 1800), g = ctx.createGain(); o.connect(f); f.connect(g); env(g, bt, 0.005, 0.05, 0.25); out(g, 0, 0.5, musicBus); o.start(bt); o.stop(bt + 0.3); });
        }
        chase.next += 60 / 150 / 1;
      }
    }
  };

  A.now = () => (ctx ? ctx.currentTime : 0);
})(window.SOD);
