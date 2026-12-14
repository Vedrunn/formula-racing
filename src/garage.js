// Garage: car stats (a 30-point budget over five stats) and livery colours / finish / number.
// preload() runs before the car is built (applies saved colours without a repaint); init() wires the panel to the live car.
window.FRGarage = (function () {
  'use strict';
  const BUDGET = 30, MIN = 1, MAX = 10;
  const KEY_STATS = 'fr.stats', KEY_LIV = 'fr.livery';
  const STATS = [
    { name: 'POWER', hint: 'acceleration', fmt: (r) => '0-100 in ' + r.t100.toFixed(1) + ' s' },
    { name: 'TOP SPEED', hint: 'top end', fmt: (r) => Math.round(r.top) + ' km/h' },
    { name: 'HANDLING', hint: 'turn-in', fmt: (r) => 'turn rate ' + Math.round(r.yaw) + ' deg/s' },
    { name: 'GRIP', hint: 'tyres', fmt: (r) => 'grip ' + Math.round(r.grip) + '%' },
    { name: 'BRAKES', hint: 'stopping', fmt: (r) => '100-0 in ' + Math.round(r.stop) + ' m' },
  ];
  const PRESETS = [
    { name: 'BALANCED', v: [6, 6, 6, 6, 6] }, { name: 'SPEEDSTER', v: [8, 9, 4, 5, 4] },
    { name: 'CORNERING', v: [5, 4, 8, 8, 5] }, { name: 'ROCKET', v: [10, 5, 4, 5, 6] },
  ];
  const TEAMS = [
    { name: 'RACE WHITE', body: '#eceef1', swoosh: '#d0101e', accent: '#15171c', trim: '#ffffff', tyre: '#f2c500' },
    { name: 'GOLD', body: '#ecb94f', swoosh: '#16452b', accent: '#9fc24a', trim: '#F3EEE2', tyre: '#f2c500' },
    { name: 'ROSSO', body: '#d3231b', swoosh: '#15171b', accent: '#f2e14b', trim: '#f4f1ea', tyre: '#ffffff' },
    { name: 'SILVER ARROW', body: '#b9bec6', swoosh: '#1d2a3a', accent: '#00c2a8', trim: '#eef1f5', tyre: '#00c2a8' },
    { name: 'PAPAYA', body: '#ff8a1c', swoosh: '#0f2a52', accent: '#3fb6ff', trim: '#f6efe3', tyre: '#3fb6ff' },
    { name: 'ROYAL', body: '#2250c8', swoosh: '#0b1230', accent: '#ffd23a', trim: '#f3f3f3', tyre: '#ffd23a' },
    { name: 'STEALTH', body: '#2b2d32', swoosh: '#101114', accent: '#d9ff3a', trim: '#d6d6d6', tyre: '#d9ff3a' },
  ];
  const COLOURS = [['body', 'BODY'], ['swoosh', 'SWOOSH'], ['accent', 'ACCENT'], ['trim', 'TRIM'], ['tyre', 'TYRE BAND']];
  const FINISHES = [['gloss', 'GLOSS'], ['satin', 'SATIN'], ['matte', 'MATTE']];
  const HEX = /^#[0-9a-f]{6}$/i;

  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode: set-up just isn't remembered */ } };
  const validStats = (a) => Array.isArray(a) && a.length === 5 && a.every((n) => Number.isInteger(n) && n >= MIN && n <= MAX) && a.reduce((x, y) => x + y, 0) <= BUDGET;

  let stats = [6, 6, 6, 6, 6], liv = null, car = null, api = null, repaintT = 0;
  const api0 = () => window.FR_LIVERY_API;
  const defaultLiv = () => ({ pal: Object.assign({}, api0().DEFAULT), tyre: TEAMS[0].tyre, finish: 'gloss' });

  function preload() {
    const s = read(KEY_STATS); if (validStats(s)) stats = s;
    liv = defaultLiv(); const l = read(KEY_LIV);
    if (l && l.pal) {
      ['body', 'swoosh', 'accent', 'trim'].forEach((k) => { if (HEX.test(l.pal[k] || '')) liv.pal[k] = l.pal[k]; });
      if (/^\d{1,2}$/.test(l.pal.num || '')) liv.pal.num = l.pal.num;
      if (HEX.test(l.tyre || '')) liv.tyre = l.tyre;
      if (FINISHES.some((f) => f[0] === l.finish)) liv.finish = l.finish;
    }
    api0().set(liv.pal);
    const G = window.W && window.W.CAR_LIV && window.W.CAR_LIV.F; if (G) { G.ring = liv.tyre; G.rimAcc = liv.pal.accent; }
    return { stats: stats.slice(), finish: liv.finish };
  }

  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const $ = (id) => document.getElementById(id);

  function init(a) {
    api = a; car = a.car;

    // ---------- tabs
    const tabs = { stats: $('gStats'), livery: $('gLivery'), sound: $('gSound') };
    document.querySelectorAll('#gTabs button').forEach((b) => b.addEventListener('click', () => {
      document.querySelectorAll('#gTabs button').forEach((x) => x.classList.toggle('on', x === b));
      Object.keys(tabs).forEach((k) => tabs[k].classList.toggle('hide', k !== b.dataset.tab));
    }));

    // ---------- stats tab
    const gs = tabs.stats; gs.textContent = '';
    const pool = el('div', 'pool'); const poolN = el('b'); pool.append(el('span', null, 'POINTS LEFT '), poolN, el('span', 'dim', ' / ' + BUDGET)); gs.append(pool);
    const rows = STATS.map((def, i) => {
      const row = el('div', 'srow'), head = el('div', 'shead'), name = el('span', 'sname', def.name), val = el('span', 'sval');
      const minus = el('button', 'pm', '-'), plus = el('button', 'pm', '+'), segs = el('div', 'segs'), cells = [];
      for (let k = 0; k < MAX; k++) { const c = el('i'); c.addEventListener('click', () => setStat(i, k + 1)); segs.append(c); cells.push(c); }
      minus.addEventListener('click', () => setStat(i, stats[i] - 1)); plus.addEventListener('click', () => setStat(i, stats[i] + 1));
      head.append(name, val); row.append(head, el('div', 'sctl'));
      row.querySelector('.sctl').append(minus, segs, plus); gs.append(row);
      return { cells, val, minus, plus };
    });
    const presetBox = el('div', 'chips'); presetBox.append(el('span', 'lbl', 'PRESETS'));
    PRESETS.forEach((p) => { const b = el('button', 'chip', p.name); b.addEventListener('click', () => { stats = p.v.slice(); commitStats(true); }); presetBox.append(b); });
    gs.append(presetBox);
    gs.append(el('p', 'note', 'Every stat is relative to the default car (6 each). Moving points between stats is free: a faster car turns and stops worse.'));
    const used = () => stats.reduce((x, y) => x + y, 0);
    function setStat(i, v) { v = Math.max(MIN, Math.min(MAX, v)); const d = v - stats[i]; if (!d || used() + d > BUDGET) return; stats[i] = v; commitStats(false); }
    function commitStats() {
      write(KEY_STATS, stats); api.applyStats(stats); const r = api.calc(stats), left = BUDGET - used();
      poolN.textContent = left; pool.classList.toggle('zero', left === 0);
      rows.forEach((row, i) => {
        row.cells.forEach((c, k) => c.classList.toggle('on', k < stats[i])); row.val.textContent = STATS[i].fmt(r);
        row.minus.disabled = stats[i] <= MIN; row.plus.disabled = stats[i] >= MAX || left <= 0;
      });
    }
    commitStats();

    // ---------- livery tab
    const gl = tabs.livery; gl.textContent = '';
    const teamBox = el('div', 'chips'); teamBox.append(el('span', 'lbl', 'TEAM COLOURS'));
    TEAMS.forEach((t) => {
      const b = el('button', 'chip team'); const sw = el('span', 'sw'); sw.style.background = 'linear-gradient(90deg,' + t.body + ' 0 50%,' + t.swoosh + ' 50% 75%,' + t.accent + ' 75%)'; b.append(sw, el('span', null, t.name));
      b.addEventListener('click', () => { liv.pal.body = t.body; liv.pal.swoosh = t.swoosh; liv.pal.accent = t.accent; liv.pal.trim = t.trim; liv.tyre = t.tyre; syncInputs(); commitLivery(); }); teamBox.append(b);
    });
    gl.append(teamBox);
    const inputs = {};
    COLOURS.forEach(([k, label]) => {
      const row = el('label', 'crow'), inp = el('input'), code = el('span', 'dim code'); inp.type = 'color'; row.append(el('span', 'sname', label), code, inp); gl.append(row); inputs[k] = { inp, code };
      inp.addEventListener('input', () => { if (k === 'tyre') liv.tyre = inp.value; else liv.pal[k] = inp.value; code.textContent = inp.value.toUpperCase(); commitLivery(); });
    });
    const fin = el('div', 'chips'); fin.append(el('span', 'lbl', 'FINISH')); const finBtns = {};
    FINISHES.forEach(([k, label]) => { const b = el('button', 'chip', label); b.addEventListener('click', () => { liv.finish = k; car.setFinish(k); syncInputs(); write(KEY_LIV, liv); }); fin.append(b); finBtns[k] = b; });
    gl.append(fin);
    const numRow = el('label', 'crow'), num = el('input', 'num'); num.type = 'text'; num.maxLength = 2; num.inputMode = 'numeric'; num.autocomplete = 'off'; num.spellcheck = false;
    numRow.append(el('span', 'sname', 'RACE NUMBER'), el('span', 'dim code', '0-99'), num); gl.append(numRow);
    num.addEventListener('input', () => { num.value = num.value.replace(/\D/g, '').slice(0, 2); if (!num.value) return; liv.pal.num = String(parseInt(num.value, 10)); commitLivery(); });
    const reset = el('button', 'chip wide', 'RESET LIVERY'); reset.addEventListener('click', () => { liv = defaultLiv(); car.setFinish('gloss'); syncInputs(); commitLivery(); }); gl.append(reset);
    gl.append(el('p', 'note', 'The whole car is repainted from these five colours: stripes, honeycomb, wing, helmet and the rim.'));
    function syncInputs() {
      COLOURS.forEach(([k]) => { const v = k === 'tyre' ? liv.tyre : liv.pal[k]; inputs[k].inp.value = v; inputs[k].code.textContent = v.toUpperCase(); });
      num.value = liv.pal.num; Object.keys(finBtns).forEach((k) => finBtns[k].classList.toggle('on', k === liv.finish));
    }
    // repainting the 4096 px canvases takes a moment: coalesce colour-picker drags into one trailing repaint
    function commitLivery() {
      write(KEY_LIV, liv); api0().set(liv.pal); car.trim.ring = liv.tyre; car.trim.rimAcc = liv.pal.accent; car.setFinish(liv.finish);
      clearTimeout(repaintT); repaintT = setTimeout(() => car.redraw(), 140);
    }
    syncInputs();

    // ---------- sound tab: engine voice (synth + real F1 recordings layered over it), level, a scripted rev to hear it
    if (a.audio && tabs.sound) {
      const au = a.audio, gsn = tabs.sound; gsn.textContent = '';
      gsn.append(el('div', 'lbl', 'ENGINE VOICE'));
      const list = el('div', 'vlist'), opts = au.voices.map((v, i) => { const b = el('button', 'vopt', v.name); b.type = 'button'; b.append(el('small', null, v.note)); b.addEventListener('click', () => { au.setVoice(i); sync(); au.demoRev(); }); list.append(b); return b; });
      gsn.append(list);
      const lrow = el('div', 'sctl'), lm = el('button', 'pm', '-'), lp = el('button', 'pm', '+'), lsegs = el('div', 'segs'), lcells = [];
      lsegs.style.gridTemplateColumns = 'repeat(' + au.levels + ',1fr)'; for (let k = 0; k < au.levels; k++) { const c = el('i'); c.addEventListener('click', () => { au.setLevel(k); sync(); }); lsegs.append(c); lcells.push(c); }
      lm.addEventListener('click', () => { au.setLevel(au.level - 1); sync(); }); lp.addEventListener('click', () => { au.setLevel(au.level + 1); sync(); });
      lrow.append(lm, lsegs, lp); gsn.append(el('div', 'lbl', 'REAL ENGINE LEVEL'), lrow);
      const hear = el('button', 'chip wide', 'HEAR IT (REV)'); hear.type = 'button'; hear.addEventListener('click', () => au.demoRev()); gsn.append(hear);
      const note = el('p', 'note'); gsn.append(note);
      function sync() { opts.forEach((b, i) => b.classList.toggle('on', i === au.voice)); lcells.forEach((c, k) => c.classList.toggle('on', k <= au.level)); lm.disabled = au.level <= 0; lp.disabled = au.level >= au.levels - 1; note.textContent = au.realError ? 'Real engine files did not load; the synth plays alone.' : au.realReady ? 'The recording is layered over the built-in engine and pitch-locked to it. Press E while driving to switch. Turn the volume up with + (the garage also needs sound on: M).' : 'Loading the engine recordings...'; }
      sync(); gsn.addEventListener('pointerenter', sync); document.querySelectorAll('#gTabs button').forEach((b) => b.addEventListener('click', sync));
    }

    // ---------- view buttons, drag to orbit, close
    document.querySelectorAll('#gView button').forEach((b) => b.addEventListener('click', () => {
      document.querySelectorAll('#gView button').forEach((x) => x.classList.toggle('on', x === b)); api.setView(b.dataset.v);
    }));
    let drag = null; const stage = $('gStage');
    stage.addEventListener('pointerdown', (e) => { drag = e.clientX; stage.setPointerCapture(e.pointerId); document.querySelectorAll('#gView button').forEach((x) => x.classList.remove('on')); });
    stage.addEventListener('pointermove', (e) => { if (drag == null) return; api.drag(-(e.clientX - drag) * 0.008); drag = e.clientX; });
    const end = () => { drag = null; }; stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
    $('gDone').addEventListener('click', () => api.close());
    window.FRGarage.api = { stats: () => stats.slice(), liv: () => JSON.parse(JSON.stringify(liv)), setStat, commitStats, commitLivery };
  }
  return { preload, init };
})();
