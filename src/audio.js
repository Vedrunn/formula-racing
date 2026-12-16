// Synthesised audio + real F1 engine loops. v4 adds a layer of real recordings over the synth (assets/audio/eng_*.wav, cut from the user's own engine recordings,
//  pitch-flattened and seamlessly looped offline); each loop is resampled so its harmonics land on the synth's firing frequency (rpm / 20), so the two never beat.
// v3: v2's calm mix plus exhaust formants, stereo width, overrun burble, limiter flutter, kerb rumble, crowd, wall slapback, FM tyre squeal.
//  - Engine: a band-limited harmonic wave (PeriodicWave with a gentle 1/n roll-off, not saw+distortion) at the firing frequency (3 pulses / rev),
//    a sine sub for body, a soft detuned "bark" layer, a very quiet high whine that follows the revs, light pitch jitter, a lowpass that opens with throttle.
//  - A short synthetic room reverb glues everything; a limiter keeps peaks in check.
//  - Master volume (default 45%) is user-controlled: M mutes, - / + change it. The choice is remembered. `?mute` in the URL forces silence (used for testing).
//  - probe() taps the signal BEFORE the volume/mute gain, so it can be measured (level, pitch, brightness) with the speakers silent.
window.FRAudio = function (U) {
  'use strict';
  const { rnd, clamp } = U;
  let ctx = null, bus = null, out = null, an = null, nbuf = null, revSend = null, slapSend = null, lastT = 0, burbleAcc = 0, gravelAcc = 0;
  const forced = /[?&]mute\b/.test(window.location.search);
  const store = { get(k, d) { try { const v = window.localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* private mode: fine */ } } };
  let muted = forced || store.get('fr.muted', '0') === '1', vol = clamp(parseFloat(store.get('fr.vol', '0.5')), 0, 1);
  const E = { real: {} };

  // ---- real engine recordings. R = rpm at which a loop plays at its natural speed = 20 * m * f0 (f0 = the loop's fixed pitch, m a whole number), i.e. the synth's firing
  //      frequency (rpm / 20) lands exactly on a multiple of the loop's pitch. Voices: 1 wail (clean steady engine), 2 high-rev pulls, 3 deep roar, 4 rev ladder, 5 Spa flyby.
  const LOOPS = [
    { tag: 'w1', v: 1, R: 11684 }, { tag: 'e1', v: 2, R: 11242 }, { tag: 'd1', v: 3, R: 13628 },
    { tag: 't0', v: 4, R: 8844 }, { tag: 't1', v: 4, R: 9715 }, { tag: 't2', v: 4, R: 11095 }, { tag: 't3', v: 4, R: 13690 }, { tag: 't4', v: 4, R: 15909 },
    { tag: 'r1', v: 5, R: 11434 }, { tag: 'r2', v: 5, R: 11432 },
  ];
  const VOICES = [
    { name: 'SYNTH ONLY', note: 'the built-in synthesised engine' },
    { name: 'REAL 1 · WAIL', note: 'clean high-revving engine (from the engine compilation)' },
    { name: 'REAL 2 · PULL', note: 'second engine of the compilation, a full-throttle pull' },
    { name: 'REAL 3 · ROAR', note: 'deeper multi-cylinder engine with a lower pitch' },
    { name: 'REAL 4 · REV LADDER', note: 'engine recorded across a long rev sweep: the timbre changes as the revs climb' },
    { name: 'REAL 5 · SPA FLYBY', note: 'the Spa Red Bull pass-by recording' },
  ];
  const LEVELS = [0.5, 0.75, 1.0, 1.3], RBASE = 1.0;
  let voice = clamp(parseInt(store.get('fr.voice', '1'), 10) || 0, 0, VOICES.length - 1), lvl = clamp(parseInt(store.get('fr.realLvl', '2'), 10), 0, LEVELS.length - 1), demo = null;
  if (!(lvl >= 0)) lvl = 2;
  const demoState = (k) => { // a scripted rev: pull up to the limiter, hold, then lift and fall away (used by the garage "hear it" button)
    const e = (x) => x * x * (3 - 2 * x);
    if (k < 0.55) return { rpm: 4800 + 9500 * e(k / 0.55), thr: 1 };
    if (k < 0.68) return { rpm: 14300 + 150 * Math.sin(k * 90), thr: 1 };
    return { rpm: 14300 - 8300 * e((k - 0.68) / 0.32), thr: 0 };
  };
  function weights(v, rpm) { // per-loop gain for a voice at this rpm (the real layer fades in above ~6.5k rpm; the synth carries everything below)
    const w = new Array(LOOPS.length).fill(0), fade = clamp((rpm - 6500) / 3200), idx = []; LOOPS.forEach((L, i) => { if (L.v === v) idx.push(i); });
    if (!idx.length) return w;
    if (v === 5) { idx.forEach((i) => (w[i] = fade * 0.72)); return w; }                 // two uncorrelated loops of one recording: summed power stays about 1
    if (idx.length === 1) { w[idx[0]] = fade; return w; }
    const refs = idx.map((i) => LOOPS[i].R);                                              // rev ladder: equal-power crossfade along log(rpm)
    if (rpm <= refs[0]) { w[idx[0]] = fade; return w; }
    if (rpm >= refs[refs.length - 1]) { w[idx[idx.length - 1]] = fade; return w; }
    for (let k = 0; k < refs.length - 1; k++) if (rpm < refs[k + 1]) { const u = Math.log(rpm / refs[k]) / Math.log(refs[k + 1] / refs[k]); w[idx[k]] = Math.cos(u * Math.PI / 2) * fade; w[idx[k + 1]] = Math.sin(u * Math.PI / 2) * fade; break; }
    return w;
  }

  const now = () => ctx.currentTime;
  const curve = (k) => { const n = 1024, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i * 2) / n - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); } return c; };
  const loopNoise = () => { const s = ctx.createBufferSource(); s.buffer = nbuf; s.loop = true; s.start(0, rnd(0, 1.5)); return s; };
  const gainNode = (v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const filt = (type, f, q) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q != null) b.Q.value = q; return b; };
  function impulse(sec, decay) { // small bright-ish room: decaying noise, softened by a one-pole lowpass
    const len = Math.floor(ctx.sampleRate * sec), buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); let y = 0; for (let i = 0; i < len; i++) { const t = i / ctx.sampleRate; y += ((Math.random() * 2 - 1) - y) * 0.32; d[i] = y * Math.exp(-t / decay) * (1 - Math.exp(-t * 90)); } }
    return buf;
  }
  function init(quiet) {
    if (ctx) { if (!quiet && ctx.state === 'suspended') ctx.resume(); return; }
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (quiet) { try { ctx.suspend(); } catch (e) { /* stays suspended anyway */ } }   // prepare(): build everything now, make no sound until the first key press (init() then resumes)
    // `out` starts at its final gain (0 when muted) BEFORE anything is connected, so a muted start can never leak.
    out = gainNode(muted ? 0 : vol); out.connect(ctx.destination);
    bus = gainNode(0.4);   // overall trim: about -8 dB under the previous mix (it was too loud)
    const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -16; lim.knee.value = 10; lim.ratio.value = 10; lim.attack.value = 0.003; lim.release.value = 0.2;
    bus.connect(lim); lim.connect(out);
    an = ctx.createAnalyser(); an.fftSize = 4096; an.smoothingTimeConstant = 0; lim.connect(an);
    nbuf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate); const nd = nbuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const conv = ctx.createConvolver(); conv.buffer = impulse(0.9, 0.24); const rvOut = gainNode(0.3); revSend = gainNode(1); revSend.connect(conv); conv.connect(rvOut); rvOut.connect(bus);

    // ---- engine
    const N = 22, imag = new Float32Array(N), real = new Float32Array(N);
    for (let n = 1; n < N; n++) imag[n] = Math.pow(n, -0.92) * (n === 2 ? 1.2 : n === 3 ? 1.15 : n === 4 ? 1.1 : 1) * (1 - n / (N + 2));   // richer top end than before: a screaming engine, not a hum
    const wave = ctx.createPeriodicWave(real, imag);
    E.mix = gainNode(1); E.sat = ctx.createWaveShaper(); E.sat.curve = curve(1.6); E.lp = filt('lowpass', 2000, 0.6); E.hs = filt('highshelf', 3600); E.hs.gain.value = -2; E.g = gainNode(0);
    const osc = (type, g, wv) => { const o = ctx.createOscillator(); if (wv) o.setPeriodicWave(wv); else o.type = type; o.frequency.value = 150; const n = gainNode(g); o.connect(n); n.connect(E.mix); o.start(); return o; };
    E.main = osc(null, 0.62, wave); E.sub = osc('sine', 0.46); E.bark = osc(null, 0.16, wave);
    E.whine = ctx.createOscillator(); E.whine.type = 'sine'; E.whine.frequency.value = 2000; E.whineGain = gainNode(0); E.whine.connect(E.whineGain); E.whineGain.connect(E.mix); E.whine.start();
    const lfo = ctx.createOscillator(); lfo.frequency.value = 6.3; const lg = gainNode(7); lfo.connect(lg); lg.connect(E.main.detune); lg.connect(E.bark.detune); lfo.start(); // +-7 cents of life
    // exhaust formants: fixed resonances (like a tuned pipe) that the harmonics sweep through as the revs change; they open with the throttle
    E.fm = [[550, 3.2, 0.34], [1250, 4.2, 0.22], [2400, 5, 0.12]].map((f) => { const b = filt('bandpass', f[0], f[1]), g = gainNode(f[2]); E.sat.connect(b); b.connect(g); g.connect(E.lp); return g; });
    E.mix.connect(E.sat); E.sat.connect(E.lp); E.lp.connect(E.hs);
    // rev-limiter flutter: an LFO that bites a notch out of the gain, switched on near the limit
    E.flut = gainNode(1); E.fo = ctx.createOscillator(); E.fo.type = 'square'; E.fo.frequency.value = 21; E.fa = gainNode(0); E.fo.connect(E.fa); E.fa.connect(E.flut.gain); E.fo.start();
    E.hs.connect(E.flut); E.flut.connect(E.g); E.g.connect(bus); const es = gainNode(0.5); E.g.connect(es); es.connect(revSend);
    // stereo width: two short, hard-panned delays of the engine (Haas), so it is not a mono blob in the middle
    [[0.0093, -0.85], [0.0147, 0.85]].forEach((w) => { const d = ctx.createDelay(0.05); d.delayTime.value = w[0]; const sg = gainNode(0.3), pn = ctx.createStereoPanner(); pn.pan.value = w[1]; E.g.connect(d); d.connect(sg); sg.connect(pn); pn.connect(bus); });
    // real engine layer: loops -> highpass -> lowpass -> flutter -> gain -> bus (+ reverb send, + the same Haas width as the synth); loops are decoded in the background
    { const R = E.real; R.hp = filt('highpass', 70, 0.7); R.lp = filt('lowpass', 6000, 0.6); R.flut = gainNode(1); R.g = gainNode(0); R.hp.connect(R.lp); R.lp.connect(R.flut); R.flut.connect(R.g); R.g.connect(bus);
      E.fa.connect(R.flut.gain); const rs = gainNode(0.32); R.g.connect(rs); rs.connect(revSend);
      [[0.0113, -0.7], [0.0171, 0.7]].forEach((w) => { const d = ctx.createDelay(0.05); d.delayTime.value = w[0]; const sg = gainNode(0.22), pn = ctx.createStereoPanner(); pn.pan.value = w[1]; R.g.connect(d); d.connect(sg); sg.connect(pn); pn.connect(bus); }); }
    loadReal();
    // wall slapback: a short echo that crashes / knocks / scrapes feed
    slapSend = gainNode(1); const sd = ctx.createDelay(0.5); sd.delayTime.value = 0.135; const sfb = gainNode(0.28), sl = filt('lowpass', 2400), sout = gainNode(0.55);
    slapSend.connect(sd); sd.connect(sl); sl.connect(sfb); sfb.connect(sd); sl.connect(sout); sout.connect(bus); sout.connect(revSend);
    // intake / mechanical hiss
    E.nb = filt('bandpass', 900, 0.6); E.ng = gainNode(0); loopNoise().connect(E.nb); E.nb.connect(E.ng); E.ng.connect(bus);
    // tyre squeal: narrow noise with a fast flutter
    E.tb = filt('bandpass', 1800, 5); E.tb2 = filt('bandpass', 3300, 7); E.tg = gainNode(0); const tn = loopNoise(); tn.connect(E.tb); tn.connect(E.tb2); E.tb.connect(E.tg); E.tb2.connect(E.tg); E.tg.connect(bus);
    const fl = ctx.createOscillator(); fl.frequency.value = 12.5; const fg = gainNode(0.012); fl.connect(fg); fg.connect(E.tg.gain); fl.start();
    // the whistle in a squeal: two FM voices a fifth-ish apart that beat against each other, wobbling slowly
    E.sqg = gainNode(0); E.sqBP = filt('bandpass', 1500, 0.8); E.sqBP.connect(E.sqg); E.sqg.connect(bus); E.sqg.connect(revSend);
    E.sq = [1, 1.496].map((r) => { const c = ctx.createOscillator(), m = ctx.createOscillator(), md = gainNode(520); c.type = 'sine'; m.type = 'sine'; m.connect(md); md.connect(c.frequency); const cg = gainNode(r === 1 ? 0.6 : 0.4); c.connect(cg); cg.connect(E.sqBP); c.start(); m.start(); return { c, m, r }; });
    const sw = ctx.createOscillator(); sw.frequency.value = 5.3; const swg = gainNode(28); sw.connect(swg); E.sq.forEach((v) => swg.connect(v.c.detune)); swg.gain.value = 40; sw.start();
    // wind
    E.wl = filt('lowpass', 420); E.wg = gainNode(0); loopNoise().connect(E.wl); E.wl.connect(E.wg); E.wg.connect(bus);
    // grass rumble
    E.gl = filt('lowpass', 170, 0.7); E.gg = gainNode(0); loopNoise().connect(E.gl); E.gl.connect(E.gg); E.gg.connect(bus);
    // kerbs: a low saw pulsing at the stripe rate (stripes are 2.6 m long), softened and thumpy
    E.ko = ctx.createOscillator(); E.ko.type = 'sawtooth'; E.ko.frequency.value = 12; E.kl = filt('lowpass', 240, 0.8); E.kg = gainNode(0); E.ko.connect(E.kl); E.kl.connect(E.kg); E.kg.connect(bus); E.ko.start();
    E.kn = filt('bandpass', 150, 1.2); E.kng = gainNode(0); loopNoise().connect(E.kn); E.kn.connect(E.kng); E.kng.connect(bus);
    // crowd: a murmur (two noise bands that drift) that swells near the grandstand
    E.cb = filt('bandpass', 650, 0.5); E.cb2 = filt('bandpass', 1500, 0.7); E.cg = gainNode(0); const cn = loopNoise(); cn.connect(E.cb); cn.connect(E.cb2); E.cb.connect(E.cg); E.cb2.connect(E.cg); E.cg.connect(bus); E.cg.connect(revSend);
    const cl = ctx.createOscillator(); cl.frequency.value = 0.23; const clg = gainNode(260); cl.connect(clg); clg.connect(E.cb.frequency); cl.start();
    // wall scrape
    E.sb = filt('bandpass', 2600, 3); E.sg = gainNode(0); loopNoise().connect(E.sb); E.sb.connect(E.sg); E.sg.connect(bus); E.sg.connect(revSend); E.sg.connect(slapSend);
    // turbocharger / MGU-H spool whistle (spools smoothly with throttle & revs)
    E.turbo = ctx.createOscillator(); E.turbo.type = 'sine'; E.turbo.frequency.value = 2400; E.turboG = gainNode(0); E.turbo.connect(E.turboG); E.turboG.connect(bus); E.turbo.start();
    E.turboAir = filt('bandpass', 3600, 4.5); E.turboAirG = gainNode(0); loopNoise().connect(E.turboAir); E.turboAir.connect(E.turboAirG); E.turboAirG.connect(bus);
    // straight-cut F1 gearbox transmission whine (speed + load linked, crispest in Halo cam)
    E.gear = ctx.createOscillator(); E.gear.type = 'triangle'; E.gear.frequency.value = 600; E.gearBp = filt('bandpass', 950, 2.2); E.gearG = gainNode(0); E.gear.connect(E.gearBp); E.gearBp.connect(E.gearG); E.gearG.connect(bus); E.gear.start();
    // MGU-K electric hybrid boost deploy & regenerative braking whine
    E.ers = ctx.createOscillator(); E.ers.type = 'sine'; E.ers.frequency.value = 900;
    E.ers2 = ctx.createOscillator(); E.ers2.type = 'triangle'; E.ers2.frequency.value = 1350;
    E.ersLp = filt('bandpass', 1800, 1.4); E.ersG = gainNode(0); const e2g = gainNode(0.32);
    E.ers.connect(E.ersLp); E.ers2.connect(e2g); e2g.connect(E.ersLp); E.ersLp.connect(E.ersG); E.ersG.connect(bus); E.ers.start(); E.ers2.start();
    // gravel trap crunch layer (coarse mid-high stone rumble, separate from soft grass)
    E.grvBp = filt('bandpass', 720, 0.9); E.grvG = gainNode(0); loopNoise().connect(E.grvBp); E.grvBp.connect(E.grvG); E.grvG.connect(bus);
    // rival cars: three voices for the nearest AI engines (harmonic wave -> formant -> lowpass -> gain -> pan -> bus + reverb). Pitch carries the Doppler shift.
    { const pw = ctx.createPeriodicWave(new Float32Array(16), Float32Array.from({ length: 16 }, (_, n) => (n ? 1 / Math.pow(n, 1.08) : 0)));
      E.tr = [0, 1, 2].map(() => { const o = ctx.createOscillator(), o2 = ctx.createOscillator(), lp = filt('lowpass', 2200, 0.7), pk = filt('peaking', 1100, 2.0), g = gainNode(0), pn = ctx.createStereoPanner(), w = gainNode(0.55);
        pk.gain.value = 4; o.setPeriodicWave(pw); o2.setPeriodicWave(pw); const g2 = gainNode(0.38); o.connect(pk); o2.connect(g2); g2.connect(pk); pk.connect(lp); lp.connect(g); g.connect(pn); pn.connect(bus); g.connect(w); w.connect(revSend); o.start(); o2.start(); return { o, o2, lp, g, pn }; }); }
  }
  function burst(f0, f1, dur, gain, type = 'lowpass', q = 0.7, wet = 0.25, sl = 0) {
    if (!ctx) return; const s = ctx.createBufferSource(); s.buffer = nbuf; s.loop = true;
    const f = filt(type, f0, q), g = gainNode(0.0001), t = now(); f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus); const w = gainNode(wet); g.connect(w); w.connect(revSend); if (sl && slapSend) { const w2 = gainNode(sl); g.connect(w2); w2.connect(slapSend); } s.start(t, rnd(0, 2)); s.stop(t + dur + 0.05);
  }
  // a slowly swelling band of noise (crowd roar): attack over 30% of the time, then fade
  function swell(f0, f1, q, dur, gain, wet) {
    if (!ctx) return; const s = ctx.createBufferSource(); s.buffer = nbuf; s.loop = true; const f = filt('bandpass', f0, q), g = gainNode(0.0001), t = now();
    f.frequency.setValueAtTime(f0, t); f.frequency.linearRampToValueAtTime(f1, t + dur * 0.5); f.frequency.linearRampToValueAtTime(f0 * 1.1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + dur * 0.3); g.gain.linearRampToValueAtTime(gain * 0.7, t + dur * 0.55); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus); const w = gainNode(wet); g.connect(w); w.connect(revSend); s.start(t, rnd(0, 2)); s.stop(t + dur + 0.05);
  }
  function tone(f0, f1, dur, gain, type = 'sine', wet = 0.2) {
    if (!ctx) return; const o = ctx.createOscillator(), g = gainNode(0.0001), t = now(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus); const w = gainNode(wet); g.connect(w); w.connect(revSend); o.start(t); o.stop(t + dur + 0.05);
  }
  async function loadReal() {
    const R = E.real; if (R.loading || R.ready) return; R.loading = true;
    try {
      await Promise.all(LOOPS.map(async (L) => { const res = await fetch('assets/audio/eng_' + L.tag + '.wav'); if (!res.ok) throw new Error('eng_' + L.tag + ' ' + res.status); L.buf = await ctx.decodeAudioData(await res.arrayBuffer()); }));
      LOOPS.forEach((L) => { const src = ctx.createBufferSource(); src.buffer = L.buf; src.loop = true; const g = gainNode(0); src.connect(g); g.connect(R.hp); src.start(0, rnd(0, L.buf.duration)); L.src = src; L.g = g; L.hot = false; });
      R.ready = true;
    } catch (e) { R.error = String(e && e.message || e); }   // no files / no network: the synth carries on alone
  }
  function realUpdate(s, t, thr, duck) {
    const R = E.real; if (!R.ready) return; const rpm = s.rpm, ws = voice > 0 && !s.menu ? weights(voice, rpm) : null;
    LOOPS.forEach((L, i) => { const w = ws ? ws[i] : 0; L.g.gain.setTargetAtTime(w, t, 0.06); if (w > 0.002 || L.hot) { L.src.playbackRate.setTargetAtTime(clamp(rpm / L.R, 0.45, 1.5), t, 0.03); L.hot = w > 0.002; } });
    R.g.gain.setTargetAtTime(RBASE * LEVELS[lvl] * (0.2 + 0.8 * thr) * duck, t, 0.07);
    R.lp.frequency.setTargetAtTime(2200 + 9000 * (0.2 + 0.8 * thr), t, 0.09);        // opens on throttle, dull on lift like the synth
  }
  // loading-screen step: build the whole synth graph and decode the real engine loops while the context is suspended, so dropping in costs only a resume()
  async function prepare() {
    if (ctx) return; init(true);
    const t0 = performance.now(); while (!(E.real.ready || E.real.error) && performance.now() - t0 < 6000) await new Promise((r) => setTimeout(r, 40));
  }
  let held = false;   // game paused: the output fades out without touching the mute setting
  const setOut = () => { if (out) out.gain.setTargetAtTime(muted || held ? 0 : vol, now(), 0.04); };
  return {
    init, prepare, get on() { return !!ctx; }, get muted() { return muted; }, get vol() { return vol; }, get outGain() { return out ? out.gain.value : 0; },
    pause(on) { held = !!on; setOut(); },
    setMuted(m) { muted = !!m || forced; store.set('fr.muted', muted ? '1' : '0'); setOut(); return muted; },
    toggle() { return this.setMuted(!muted); },
    voices: VOICES, get voice() { return voice; }, get level() { return lvl; }, get levels() { return LEVELS.length; }, get realReady() { return !!E.real.ready; }, get realError() { return E.real.error || null; },
    setVoice(v) { voice = clamp(Math.round(v), 0, VOICES.length - 1); store.set('fr.voice', String(voice)); return voice; },
    cycleVoice() { return this.setVoice((voice + 1) % VOICES.length); },
    setLevel(l) { lvl = clamp(Math.round(l), 0, LEVELS.length - 1); store.set('fr.realLvl', String(lvl)); return lvl; },
    demoRev() { init(); demo = { t0: now(), dur: 6.5 }; },   // a scripted rev for the garage (audible only when the sound is on)
    volume(delta) { vol = clamp(Math.round((vol + delta) * 20) / 20, 0, 1); store.set('fr.vol', String(vol)); if (muted && delta > 0 && !forced) { muted = false; store.set('fr.muted', '0'); } setOut(); return vol; },
    traffic(list) {   // [{ rpm, gain (0..1 after distance), pan (-1..1), doppler (pitch factor) }] for the two nearest rival cars
      if (!ctx || !E.tr) return; const t = now();
      E.tr.forEach((v, i) => { const c = list && list[i]; const g = c ? clamp(c.gain) : 0, f = c ? (c.rpm / 20) * (c.doppler || 1) : 200;
        v.g.gain.setTargetAtTime(g * 0.09, t, 0.08); v.o.frequency.setTargetAtTime(f, t, 0.03); v.o2.frequency.setTargetAtTime(f * 2.003, t, 0.03); v.lp.frequency.setTargetAtTime(600 + 2600 * g, t, 0.1); v.pn.pan.setTargetAtTime(c ? clamp(c.pan, -1, 1) * 0.8 : 0, t, 0.08); });
    },
    update(s) {
      if (!ctx) return; if (demo) { const k = (now() - demo.t0) / demo.dur; if (k >= 1) demo = null; else s = Object.assign({}, s, demoState(k), { menu: false, sp: 0.6, shiftT: 0, slip: 0, scrape: 0 }); }
      const t = now(), dtA = clamp(t - lastT, 0, 0.1), fire = s.rpm / 20, thr = s.thr, sp = s.sp, duck = s.shiftT > 0 ? 0.35 : 1, onboard = s.cam === 1 ? 1 : 0; lastT = t;
      E.main.frequency.setTargetAtTime(fire, t, 0.022); E.bark.frequency.setTargetAtTime(fire * 2.004, t, 0.022); E.sub.frequency.setTargetAtTime(fire * 0.5, t, 0.028);
      E.whine.frequency.setTargetAtTime(1500 + s.rpm * 0.13, t, 0.05); E.whineGain.gain.setTargetAtTime((0.006 + 0.016 * thr) * clamp((s.rpm - 6000) / 6000) * (onboard ? 1.25 : 1), t, 0.08);
      E.g.gain.setTargetAtTime((0.075 + 0.105 * thr) * duck * (s.menu ? 0.5 : 1) * (1 - 0.38 * (voice > 0 && E.real.ready && !s.menu ? clamp((s.rpm - 6500) / 3500) : 0)), t, 0.08);   // the recording carries part of the sound once it is in
      E.lp.frequency.setTargetAtTime(900 + s.rpm * 0.27 * (0.45 + 0.55 * thr) + thr * (onboard ? 3100 : 2600), t, 0.09);   // opens on throttle, darker on lift
      E.ng.gain.setTargetAtTime((0.003 + sp * 0.01 + thr * 0.009) * (onboard ? 1.35 : 1), t, 0.08); E.nb.frequency.setTargetAtTime(750 + s.rpm * 0.11, t, 0.08);
      E.tg.gain.setTargetAtTime(s.slip * 0.082, t, 0.045); E.tb.frequency.setTargetAtTime(1500 + s.slip * 420 + sp * 520, t, 0.06);
      // wind rush + slipstream aerodynamic buffeting
      const draft = s.draft || 0;
      E.wg.gain.setTargetAtTime((Math.pow(sp, 1.5) * 0.072 + draft * sp * 0.045) * (s.menu ? 0 : 1), t, 0.12);
      E.wl.frequency.setTargetAtTime(260 + sp * 640 + draft * 260, t, 0.12);
      // grass vs gravel trap rumble
      const grv = s.gravel ? 1 : 0;
      E.gg.gain.setTargetAtTime((s.grass ? 1 : 0) * clamp(sp * 1.5) * (grv ? 0.16 : 0.11), t, 0.07);
      E.grvG.gain.setTargetAtTime(grv * clamp(sp * 1.6) * 0.13, t, 0.05);
      if (grv && sp > 0.12 && !s.menu) {
        gravelAcc += dtA * 22 * clamp(sp * 2);
        while (gravelAcc >= 1) { gravelAcc -= 1; burst(rnd(1600, 3800), rnd(500, 1100), rnd(0.025, 0.055), rnd(0.025, 0.055), 'bandpass', 2.4, 0.15); }
      } else gravelAcc = 0;
      E.sg.gain.setTargetAtTime(s.scrape * 0.08, t, 0.04);
      // turbocharger spool (lagged behind throttle for authentic turbo rise & fall)
      const rpm01 = clamp((s.rpm - 4500) / 10000), boostLoad = clamp(thr * 0.75 + (s.deploy ? 0.3 : 0));
      E.turbo.frequency.setTargetAtTime(1900 + rpm01 * 2400 + boostLoad * 700, t, 0.22);
      E.turboG.gain.setTargetAtTime((s.menu ? 0 : 1) * (0.004 + 0.011 * boostLoad) * rpm01 * (onboard ? 1.35 : 0.9), t, 0.2);
      E.turboAir.frequency.setTargetAtTime(2800 + rpm01 * 2600, t, 0.18);
      E.turboAirG.gain.setTargetAtTime((s.menu ? 0 : 1) * 0.012 * boostLoad * rpm01, t, 0.18);
      // straight-cut F1 gearbox whine
      const gHz = 420 + sp * 1180 + (s.gear || 1) * 55;
      E.gear.frequency.setTargetAtTime(gHz, t, 0.04); E.gearBp.frequency.setTargetAtTime(gHz * 1.15, t, 0.05);
      E.gearG.gain.setTargetAtTime((s.menu ? 0 : 1) * clamp(sp * 1.4) * (0.01 + 0.012 * thr) * (onboard ? 1.65 : 0.85) * duck, t, 0.06);
      // MGU-K electric deploy / regen harvest whine
      const dep = s.deploy ? 1 : 0, harv = !dep && s.harvest ? 1 : 0;
      const ersHz = dep ? 820 + sp * 1350 + (s.otm ? 220 : 0) : 520 + sp * 950;
      E.ers.frequency.setTargetAtTime(ersHz, t, 0.05); E.ers2.frequency.setTargetAtTime(ersHz * 1.5, t, 0.05); E.ersLp.frequency.setTargetAtTime(ersHz * 1.3, t, 0.06);
      E.ersG.gain.setTargetAtTime((s.menu ? 0 : 1) * (dep ? (s.otm ? 0.036 : 0.026) : harv ? 0.014 * clamp(sp * 1.5) : 0) * (onboard ? 1.3 : 1), t, 0.06);
      // formants open with the throttle
      [0.34, 0.22, 0.12].forEach((b, i) => E.fm[i].gain.setTargetAtTime(b * (0.35 + 0.65 * thr) * (s.menu ? 0.6 : 1), t, 0.1));
      // rev limiter: the notch flutter bites in near the top of the range
      const lim = s.rpm > 14500 && thr > 0.5; E.flut.gain.setTargetAtTime(lim ? 0.85 : 1, t, 0.02); E.fa.gain.setTargetAtTime(lim ? 0.15 : 0, t, 0.02);
      // overrun burble: lifting off at high revs, the exhaust crackles
      if (!s.menu && thr < 0.2 && s.rpm > 8500 && sp > 0.25) {
        burbleAcc += dtA * 14 * clamp((s.rpm - 8500) / 5000);
        while (burbleAcc >= 1) { burbleAcc -= 1; if (Math.random() < 0.58) burst(rnd(650, 1650), rnd(140, 290), rnd(0.035, 0.085), rnd(0.032, 0.072), 'bandpass', 1.6, 0.3); }
      } else burbleAcc = 0;
      // kerbs (stripes are 2.6 m long, so the pulse rate is speed / 2.6) and crowd
      const spd = s.spd || 0, kk = (s.kerb || 0) * clamp(spd / 25);
      E.ko.frequency.setTargetAtTime(clamp(spd / 2.6, 5, 32), t, 0.04); E.kg.gain.setTargetAtTime(kk * 0.125, t, 0.035); E.kng.gain.setTargetAtTime(kk * 0.1, t, 0.035);
      E.cg.gain.setTargetAtTime((s.menu ? 0 : 1) * (s.crowd || 0) * 0.048, t, 0.35);
      // squeal whistle (FM pair), only once the tyres really let go
      const sf = 900 + sp * 600 + s.slip * 250; E.sq.forEach((v) => { v.c.frequency.setTargetAtTime(sf * v.r, t, 0.05); v.m.frequency.setTargetAtTime(sf * v.r * 0.5, t, 0.05); });
      E.sqg.gain.setTargetAtTime(clamp((s.slip - 0.26) / 0.5) * 0.055, t, 0.045);
      realUpdate(s, t, thr, duck);
    },
    coin() { tone(988, 988, 0.08, 0.05, 'sine', 0.3); setTimeout(() => { if (!held && !muted) tone(1319, 1319, 0.16, 0.05, 'sine', 0.35); }, 70); },
    boost() { burst(320, 2800, 0.45, 0.085, 'bandpass', 1.0, 0.35); tone(240, 740, 0.38, 0.055, 'sawtooth', 0.3); },
    wastegate() { // subtle turbo blow-off flutter on sudden high-RPM lift
      if (!ctx || held || muted) return;
      for (let i = 0; i < 3; i++) setTimeout(() => { if (!held && !muted) burst(2600 - i * 320, 1400 - i * 180, 0.055, 0.022 * (1 - i * 0.25), 'bandpass', 4.5, 0.2); }, i * 55);
    },
    plankSpark() { // titanium skid-block zing over high-speed compressions
      if (!ctx || held || muted) return;
      burst(rnd(3400, 5200), rnd(1800, 2600), rnd(0.05, 0.1), 0.042, 'bandpass', 3.2, 0.25, 0.2);
      tone(rnd(1900, 2500), rnd(1300, 1700), 0.06, 0.015, 'triangle', 0.2);
    },
    wheelGun(dur = 0.22) { // authentic F1 pneumatic impact wrench burst
      if (!ctx || held || muted) return;
      const t = now(), o = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = gainNode(180), bp = filt('bandpass', 1280, 2.2), g = gainNode(0.0001);
      o.type = 'sawtooth'; o.frequency.setValueAtTime(rnd(940, 1080), t); o.frequency.linearRampToValueAtTime(rnd(1150, 1340), t + dur * 0.7);
      lfo.type = 'square'; lfo.frequency.value = rnd(58, 74); lfo.connect(lg); lg.connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.095, t + 0.015); g.gain.setValueAtTime(0.085, t + dur * 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(bp); bp.connect(g); g.connect(bus); const w = gainNode(0.35); g.connect(w); w.connect(revSend);
      o.start(t); lfo.start(t); o.stop(t + dur + 0.03); lfo.stop(t + dur + 0.03);
      burst(2400, 1100, dur * 0.9, 0.04, 'bandpass', 1.8, 0.25);
    },
    jackDrop() { // solid chassis drop off the pit jacks
      if (!ctx || held || muted) return;
      tone(115, 42, 0.18, 0.16, 'sine', 0.25); burst(420, 120, 0.14, 0.1, 'lowpass', 0.8, 0.2, 0.2);
    },
    cheer(k = 1) { // lap done: a swell of crowd roar plus scattered claps
      swell(600, 1100, 0.6, 2.4, 0.1 * k, 0.5); swell(1200, 2000, 0.9, 1.9, 0.055 * k, 0.5);
      for (let i = 0; i < 9; i++) setTimeout(() => { if (!held && !muted) burst(rnd(1800, 3200), 900, 0.035, 0.03 * k, 'bandpass', 1.2, 0.4); }, rnd(80, 1500));
    },
    // up-shift: seamless ignition-cut brap + sharp crack at high revs; down-shift: crisp throttle blip + mechanical thump
    shift(up = true, rpm = 10000, hi = 0.5) {
      if (up) { burst(560, 150, 0.085 + 0.04 * (1 - hi), 0.07, 'lowpass', 0.75, 0.2); tone(125, 58, 0.11, 0.075); burst(2000 + 1300 * hi, 550, 0.038, 0.05 + 0.085 * hi, 'bandpass', 1.3, 0.3, 0.35); if (hi > 0.45) setTimeout(() => { if (!held && !muted) burst(950, 240, 0.055, 0.055 * hi, 'bandpass', 1.5, 0.3); }, 60); }
      else { tone(160, 290, 0.1, 0.055, 'triangle', 0.15); burst(780, 210, 0.075, 0.068, 'lowpass', 0.85, 0.2); setTimeout(() => { if (!held && !muted) tone(115, 68, 0.09, 0.06); }, 140); }
    },
    pop(k = 1) { burst(rnd(900, 1400), 260, 0.1, 0.12 * k, 'bandpass', 1.4, 0.3); },
    crash(v) {
      const k = clamp(v / 24, 0.15, 1);
      tone(95, 34, 0.5, 0.34 * k, 'sine', 0.25); burst(1300, 150, 0.5, 0.26 * k, 'lowpass', 0.7, 0.35, 0.5); burst(3600, 1500, 0.14, 0.1 * k, 'bandpass', 1.1, 0.4, 0.4);
      tone(rnd(560, 680), 540, 0.35, 0.035 * k, 'sine', 0.5); tone(rnd(1100, 1250), 1050, 0.28, 0.02 * k, 'sine', 0.5);   // metallic ring
    },
    knock(v) { const k = clamp(v / 40, 0.2, 1); tone(rnd(260, 330), 130, 0.1, 0.12 * k, 'triangle', 0.15); burst(2600, 1100, 0.05, 0.07 * k, 'bandpass', 1.4, 0.15, 0.4); },
    beep(f, dur = 0.12, g = 0.25) { tone(f, f, dur, g * 0.2, 'sine', 0.3); tone(f * 2, f * 2, dur * 0.7, g * 0.06, 'sine', 0.3); },
    probe(fft) { // level (dBFS, before the volume control), pitch, and how "bright/harsh" the signal is (share of energy above 4 kHz); fft = a finer window for peak analysis
      if (!an) return null; if (fft && an.fftSize !== fft) an.fftSize = fft; const n = an.fftSize, td = new Float32Array(n), fd = new Float32Array(an.frequencyBinCount); an.getFloatTimeDomainData(td); an.getFloatFrequencyData(fd);
      let sum = 0, peak = 0; for (let i = 0; i < n; i++) { sum += td[i] * td[i]; peak = Math.max(peak, Math.abs(td[i])); }
      let bi = 0, bv = -Infinity, pw = 0, hf = 0, cw = 0; const hzPer = ctx.sampleRate / n;
      for (let i = 2; i < fd.length; i++) { const p = Math.pow(10, fd[i] / 10); pw += p; cw += p * i * hzPer; if (i * hzPer > 4000) hf += p; if (fd[i] > bv) { bv = fd[i]; bi = i; } }
      const peaks = []; if (fft) { const pk = []; for (let i = 3; i < fd.length - 3; i++) if (fd[i] > fd[i - 1] && fd[i] >= fd[i + 1] && fd[i] > bv - 38) pk.push([i * hzPer, fd[i]]); pk.sort((a, b) => b[1] - a[1]); pk.slice(0, 16).sort((a, b) => a[0] - b[0]).forEach((q) => peaks.push([Math.round(q[0] * 10) / 10, Math.round(q[1])])); an.fftSize = 4096; }
      return { peaks, rmsDb: +(20 * Math.log10(Math.sqrt(sum / n) + 1e-9)).toFixed(1), peakDb: +(20 * Math.log10(peak + 1e-9)).toFixed(1), peakHz: Math.round(bi * hzPer), centroidHz: Math.round(cw / (pw || 1)), hfPct: +(100 * hf / (pw || 1)).toFixed(1), muted, vol, outGain: out.gain.value };
    },
  };
};
