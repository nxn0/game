/* voice.js — the Examiner's voice (SpeechSynthesis) and the player's voice (SpeechRecognition).
   Both are optional browser features; everything degrades to text when unavailable.
   An external TTS/STT service can replace these by assigning SOD.Voice.speakImpl /
   SOD.Voice.listenImpl with the same signatures. */
'use strict';
(function (S) {
  const synth = window.speechSynthesis || null;
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let chosenVoice = null;

  function pickVoice() {
    if (!synth) return null;
    const vs = synth.getVoices();
    if (!vs.length) return null;
    // Prefer a low, English, male-ish or "whisper"-ish voice when the platform exposes one.
    const prefs = [/whisper/i, /daniel|fred|ralph|bruce|alex|google uk english male|male/i, /^en/i];
    for (const p of prefs) { const v = vs.find((x) => p.test(x.name) || p.test(x.lang)); if (v) return v; }
    return vs[0];
  }
  if (synth) { synth.onvoiceschanged = () => { chosenVoice = pickVoice(); }; chosenVoice = pickVoice(); }

  const Voice = S.Voice = {
    ttsSupported: !!synth,
    sttSupported: !!Rec,
    listening: false,
    speakImpl: null,
    listenImpl: null,

    /* Speaks in unsettling fragments: split on punctuation, vary rate/pitch per fragment,
       insert pauses, and layer a procedural murmur underneath (SpeechSynthesis output itself
       cannot be routed through Web Audio, so "distortion" is the layered murmur + delivery). */
    async speak(text, { onFragment } = {}) {
      const st = S.Save.settings;
      if (!st.voice || st.mute) return;
      if (Voice.speakImpl) return Voice.speakImpl(text);
      if (!synth) return;
      synth.cancel();
      const frags = String(text).replace(/["“”]/g, '').split(/(?<=[.?!,:;…])\s+/).filter(Boolean);
      S.Audio.monsterCall('murmur', 0, 0.25);
      for (let i = 0; i < frags.length; i++) {
        if (Voice._cancelled) break;
        if (onFragment) onFragment(i);
        await new Promise((resolve) => {
          const u = new SpeechSynthesisUtterance(frags[i]);
          if (!chosenVoice) chosenVoice = pickVoice();
          if (chosenVoice) u.voice = chosenVoice;
          u.pitch = Math.max(0, st.voicePitch + (Math.random() * 0.2 - 0.1));
          u.rate = Math.max(0.5, st.voiceRate + (i % 3 === 2 ? -0.15 : Math.random() * 0.12 - 0.06));
          u.volume = Math.min(1, st.master * 1.1);
          u.onend = u.onerror = () => resolve();
          synth.speak(u);
          setTimeout(resolve, 9000); // safety: some engines never fire onend
        });
        await new Promise((r) => setTimeout(r, 120 + Math.random() * 380));
      }
      Voice._cancelled = false;
    },
    cancel() { if (synth) { Voice._cancelled = true; synth.cancel(); setTimeout(() => { Voice._cancelled = false; }, 50); } },

    /* Starts recognition. Callbacks: onInterim(text), onFinal(text), onError(message), onEnd().
       Returns a stop() function. */
    listen({ onInterim, onFinal, onError, onEnd }) {
      if (Voice.listenImpl) return Voice.listenImpl({ onInterim, onFinal, onError, onEnd });
      if (!Rec) { onError && onError('Speech recognition is not supported in this browser. Type your answer instead.'); return () => { }; }
      if (!window.isSecureContext) { onError && onError('Microphone needs a secure context (https or localhost). Type your answer instead.'); return () => { }; }
      const r = new Rec();
      r.lang = navigator.language || 'en-US';
      r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
      Voice.listening = true;
      r.onresult = (e) => {
        let interim = '', final = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const t = e.results[i][0].transcript;
          if (e.results[i].isFinal) final += t; else interim += t;
        }
        if (interim && onInterim) onInterim(interim);
        if (final && onFinal) onFinal(final.trim());
      };
      r.onerror = (e) => {
        const msg = {
          'not-allowed': 'Microphone permission was denied. You can still type your answer.',
          'service-not-allowed': 'Speech service is blocked in this browser. Type your answer instead.',
          'no-speech': 'No speech heard. Try again or type.',
          'audio-capture': 'No microphone found. Type your answer instead.',
          network: 'Speech recognition needs a network connection in this browser. Type your answer instead.'
        }[e.error] || ('Speech recognition error: ' + e.error);
        onError && onError(msg);
      };
      r.onend = () => { Voice.listening = false; onEnd && onEnd(); };
      try { r.start(); } catch (err) { Voice.listening = false; onError && onError('Could not start the microphone: ' + err.message); }
      return () => { try { r.stop(); } catch (e) { /* ignore */ } };
    }
  };
})(window.SOD);
