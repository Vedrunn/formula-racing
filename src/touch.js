// Touch controls (phones / tablets; ?touch forces them on a desktop for testing).
//   left thumb : drag anywhere in the left part of the screen to steer (a floating slider, analog: a small drag is a small steering angle)
//   right thumb: GAS, BRAKE, BOOST (battery), DRIFT (handbrake), held with the thumb
//   top left   : menu, camera, back on track / reset, full screen
//   pit stop   : S M H chips (the 1 2 3 keys) while the car is in the pit lane
// Everything goes through the game's own inputs (window.FR.keys, and synthetic key presses for the one-shot actions), so game.js has no touch-specific code paths.
(function () {
  if (!window.FR_TOUCH) return;
  const doc = document, body = doc.body, root = doc.documentElement;
  const css = doc.createElement('style');
  css.textContent = `
  #tc{position:fixed;inset:0;z-index:12;pointer-events:none;display:none;font-family:var(--font);font-weight:800;color:var(--cream);-webkit-user-select:none;user-select:none}
  body.driving:not(.paused):not(.garage) #tc{display:block}
  #tc button{pointer-events:auto;touch-action:none;font:inherit;color:inherit;cursor:pointer;-webkit-appearance:none;appearance:none;padding:0;margin:0}
  #tcSteer{position:absolute;left:0;bottom:0;width:48%;height:76%;pointer-events:auto;touch-action:none}
  #tcSteer .base{position:absolute;width:150px;height:50px;margin:-25px 0 0 -75px;border-radius:25px;background:rgba(10,11,14,.3);border:2px solid rgba(244,244,242,.3);transition:opacity .25s,background .15s;pointer-events:none}
  #tcSteer.idle .base{opacity:.62} #tcSteer .base{opacity:1;background:rgba(10,11,14,.42)}
  #tcSteer .base svg{position:absolute;top:50%;width:17px;height:17px;margin-top:-8px;stroke:rgba(244,244,242,.65);fill:none;stroke-width:3;stroke-linecap:round;stroke-linejoin:round}
  #tcSteer .base svg.l{left:9px} #tcSteer .base svg.r{right:9px}
  #tcSteer .knob{position:absolute;left:50%;top:50%;width:38px;height:38px;margin:-19px 0 0 -19px;border-radius:50%;background:rgba(244,244,242,.82);box-shadow:0 2px 10px rgba(0,0,0,.45)}
  #tcSteer.on .knob{background:var(--gold)}
  #tcR{position:absolute;right:max(14px,env(safe-area-inset-right));bottom:max(12px,env(safe-area-inset-bottom));display:grid;grid-template-columns:66px 98px;grid-template-rows:38px 80px;gap:7px;grid-template-areas:"hb boost" "brk gas"}
  #tcR button{display:flex;align-items:center;justify-content:center;border-radius:13px;background:rgba(10,11,14,.44);border:2px solid rgba(244,244,242,.32);letter-spacing:.14em;font-size:11px;transition:transform .06s,background .06s}
  #tcR button.on{transform:scale(.95)}
  #tcGas{grid-area:gas;border-color:rgba(56,217,107,.8)!important;color:#9ff0b9;font-size:17px!important} #tcGas.on{background:rgba(56,217,107,.6)!important;color:#fff}
  #tcBrk{grid-area:brk;border-color:rgba(225,6,0,.85)!important;color:#ff9a94} #tcBrk.on{background:rgba(225,6,0,.65)!important;color:#fff}
  #tcBoost{grid-area:boost;border-color:rgba(79,195,255,.85)!important;color:#9be3ff} #tcBoost.on{background:rgba(79,195,255,.55)!important;color:#fff}
  #tcHb{grid-area:hb;border-color:rgba(255,210,63,.85)!important;color:#ffe98f;font-size:10px!important} #tcHb.on{background:rgba(255,210,63,.6)!important;color:#16181d}
  #tcTop{position:absolute;left:max(10px,env(safe-area-inset-left));top:6px;display:flex;gap:6px}
  #tcTop button{width:32px;height:32px;border-radius:50%;background:rgba(10,11,14,.5);border:1.5px solid rgba(244,244,242,.42);display:flex;align-items:center;justify-content:center}
  #tcTop button{position:relative} #tcTop button:active{background:rgba(244,244,242,.28)}
  #tcTop button.lit{border-color:#7fd3ff;color:#7fd3ff}
  #tcAsst[data-lv]::after{content:attr(data-lv);position:absolute;right:-3px;bottom:-3px;min-width:13px;height:13px;padding:0 3px;border-radius:7px;background:#7fd3ff;color:#06070a;font-size:9px;line-height:13px;letter-spacing:0;text-align:center}
  #tcTop svg{width:16px;height:16px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
  #tcTyres{position:absolute;left:50%;bottom:92px;transform:translateX(-50%);display:none;gap:10px;align-items:center}
  #tc.pit #tcTyres{display:flex}
  #tcTyres i{font-style:normal;font-size:9px;letter-spacing:.2em;color:rgba(244,244,242,.7);margin-right:2px}
  #tcTyres button{width:42px;height:42px;border-radius:50%;background:rgba(10,11,14,.7);border:4px solid var(--c);font-size:16px;letter-spacing:0}
  #tcTyres button.sel{background:var(--c);color:#111}
  html.touch #tl{display:none} html.touch #tyres small{display:none} html.touch #pauseBtn{display:none!important}
  html.touch #minimap,html.touch body #rMap{top:84px}
  `;
  doc.head.appendChild(css);

  const ICON = {
    menu: '<svg viewBox="0 0 24 24"><path d="M9 5v14M15 5v14"/></svg>',
    cam: '<svg viewBox="0 0 24 24"><path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    reset: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M4 4v5h5"/></svg>',
    full: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    line: '<svg viewBox="0 0 24 24"><path d="M3 18c4 0 4-12 9-12s5 12 9 12"/></svg>',
    aid: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M3 12h7M14 12h7M12 14v7"/></svg>',
    left: '<svg class="l" viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
    right: '<svg class="r" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  };
  const el = doc.createElement('div'); el.id = 'tc';
  el.innerHTML =
    '<div id="tcSteer" class="idle"><div class="base">' + ICON.left + ICON.right + '<b class="knob"></b></div></div>' +
    '<div id="tcR"><button id="tcBoost" data-hold="boost" type="button">BOOST</button><button id="tcHb" data-hold="hb" type="button">DRIFT</button><button id="tcBrk" data-hold="down" type="button">BRAKE</button><button id="tcGas" data-hold="up" type="button">GAS</button></div>' +
    '<div id="tcTop"><button data-key="Escape" type="button" aria-label="Menu">' + ICON.menu + '</button><button data-key="KeyC" type="button" aria-label="Camera">' + ICON.cam + '</button><button data-key="KeyR" type="button" aria-label="Back on track">' + ICON.reset + '</button><button id="tcLine" data-key="KeyL" type="button" aria-label="Racing line">' + ICON.line + '</button><button id="tcAsst" data-key="KeyH" type="button" aria-label="Driving aids">' + ICON.aid + '</button><button id="tcFs" type="button" aria-label="Full screen">' + ICON.full + '</button></div>' +
    '<div id="tcTyres"><i>NEXT TYRES</i><button data-key="Digit1" style="--c:#E10600" type="button">S</button><button data-key="Digit2" style="--c:#FFD23F" type="button">M</button><button data-key="Digit3" style="--c:#F3EEE2" type="button">H</button></div>';
  body.appendChild(el);

  // ---- one-shot actions: the same key events the keyboard would send
  const press = (code) => { const o = { code, key: code, bubbles: true, cancelable: true }; window.dispatchEvent(new KeyboardEvent('keydown', o)); window.dispatchEvent(new KeyboardEvent('keyup', o)); };
  el.querySelectorAll('[data-key]').forEach((b) => { b.addEventListener('click', (e) => { e.stopPropagation(); press(b.dataset.key); }); b.addEventListener('pointerdown', (e) => e.stopPropagation()); });

  // ---- held buttons -> game keys (the pump below writes them every frame, so a finger held across a pause / resume keeps working)
  const held = { up: 0, down: 0, hb: 0, boost: 0 }, wrote = { up: 0, down: 0, hb: 0, boost: 0 };
  el.querySelectorAll('[data-hold]').forEach((b) => {
    const n = b.dataset.hold;
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); try { b.setPointerCapture(e.pointerId); } catch (_) { /* not capturable */ } held[n] = 1; b.classList.add('on'); });
    const off = () => { held[n] = 0; b.classList.remove('on'); };
    b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('lostpointercapture', off);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  });

  // ---- steering: a floating slider. Touch down anywhere in the zone, drag sideways: the knob follows, the steering is analog.
  const zone = el.querySelector('#tcSteer'), base = zone.querySelector('.base'), knob = zone.querySelector('.knob');
  let steer = 0, wroteSteer = 0, sid = null, sx = 0;
  const travel = () => Math.max(50, Math.min(100, window.innerHeight * 0.2));   // px of drag for full lock
  function placeIdle() { const r = zone.getBoundingClientRect(); base.style.left = Math.max(92, r.width * 0.1 + 75) + 'px'; base.style.top = (r.height - 38) + 'px'; knob.style.transform = ''; }
  function steerTo(x) {
    const T = travel(), d = Math.max(-1, Math.min(1, (x - sx) / T)), a = Math.abs(d), dead = 0.04, v = a < dead ? 0 : Math.pow((a - dead) / (1 - dead), 1.6);   // gradual: a small drag is a small correction, full lock needs the full drag
    steer = Math.sign(d) * v; knob.style.transform = 'translateX(' + (d * 56) + 'px)';
  }
  zone.addEventListener('pointerdown', (e) => {
    if (sid !== null) return; e.preventDefault(); e.stopPropagation(); sid = e.pointerId; try { zone.setPointerCapture(sid); } catch (_) { /* not capturable */ }
    const r = zone.getBoundingClientRect(); sx = e.clientX; base.style.left = (e.clientX - r.left) + 'px'; base.style.top = Math.min(r.height - 36, Math.max(36, e.clientY - r.top)) + 'px'; zone.classList.remove('idle'); zone.classList.add('on'); steerTo(e.clientX);
  });
  zone.addEventListener('pointermove', (e) => { if (e.pointerId === sid) steerTo(e.clientX); });
  const steerOff = (e) => { if (e.pointerId !== sid) return; sid = null; steer = 0; zone.classList.remove('on'); zone.classList.add('idle'); placeIdle(); };
  zone.addEventListener('pointerup', steerOff); zone.addEventListener('pointercancel', steerOff); zone.addEventListener('lostpointercapture', steerOff);
  let placed = false; window.addEventListener('resize', () => { placed = false; });   // the layer is display:none until the first drive: place the idle slider once it has a size

  // ---- pump: touch state -> game keys, only while driving, and only touching a key we wrote (a keyboard on the same device still works)
  const tyres = Array.from(el.querySelectorAll('#tcTyres button')), lineBtn = el.querySelector('#tcLine'), asstBtn = el.querySelector('#tcAsst');
  let lastPit = false, lastCmp = '';
  (function pump() {
    requestAnimationFrame(pump);
    const F = window.FR, k = F && F.keys; if (!k) return;
    if (!body.classList.contains('driving') || body.classList.contains('paused') || body.classList.contains('garage')) return;
    if (!placed && sid === null && zone.offsetHeight > 0) { placeIdle(); placed = true; }
    for (const n in held) { if (held[n]) { k[n] = 1; wrote[n] = 1; } else if (wrote[n]) { k[n] = 0; wrote[n] = 0; } }
    if (steer || wroteSteer) { k.right = steer > 0 ? steer : 0; k.left = steer < 0 ? -steer : 0; wroteSteer = steer; }
    const AD = F.ASSIST && F.ASSIST(); if (AD) { lineBtn.classList.toggle('lit', AD.lineOn); asstBtn.classList.toggle('lit', AD.level > 0); if (AD.level) asstBtn.dataset.lv = AD.level > 1 ? 'H' : 'L'; else delete asstBtn.dataset.lv; }
    const S = F.S, pit = !!(S && S.inPit && F.getWorld && F.getWorld() === 'circuit'); if (pit !== lastPit) { lastPit = pit; el.classList.toggle('pit', pit); }
    if (pit && S.nextCmp !== lastCmp) { lastCmp = S.nextCmp; tyres.forEach((b) => b.classList.toggle('sel', 'SMH'[+b.dataset.key.slice(-1) - 1] === lastCmp)); }
  })();

  // ---- full screen (Android / iPad; iPhone Safari has none: Add to Home Screen gives it there) + landscape lock
  const fsOK = !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled), fsBtn = el.querySelector('#tcFs');
  const inFs = () => !!(doc.fullscreenElement || doc.webkitFullscreenElement);
  function toggleFs() {
    try {
      if (inFs()) { (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc); return; }
      const r = root.requestFullscreen || root.webkitRequestFullscreen, p = r.call(root, { navigationUI: 'hide' });
      const lock = () => { try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch (_) { /* not allowed */ } };
      if (p && p.then) p.then(lock).catch(() => {}); else lock();
    } catch (_) { /* the browser refused */ }
  }
  if (!fsOK) fsBtn.style.display = 'none'; else fsBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleFs(); });
  if (fsOK) { const btns = doc.querySelector('#menu .btns'); if (btns) { const b = doc.createElement('button'); b.type = 'button'; b.id = 'openFs'; b.textContent = 'Full screen'; b.addEventListener('click', (e) => { e.stopPropagation(); toggleFs(); }); btns.appendChild(b); } }

  // ---- housekeeping for a touch screen
  let unlocked = false;   // iOS only lets audio start from touchend / click: the first one resumes the (already built, suspended) audio context
  const unlock = () => { if (unlocked) return; const A = window.FR && window.FR.AUD; if (!A) return; unlocked = true; try { A.init(); } catch (_) { /* audio unavailable */ } };
  ['touchend', 'click'].forEach((t) => doc.addEventListener(t, unlock, { capture: true, passive: true }));
  doc.addEventListener('gesturestart', (e) => e.preventDefault());   // iOS pinch zoom
  doc.addEventListener('contextmenu', (e) => e.preventDefault());    // long press
  const live = () => body.classList.contains('driving') && !body.classList.contains('paused') && !body.classList.contains('garage');
  const autoPause = () => { if (live()) press('Escape'); };
  doc.addEventListener('visibilitychange', () => { if (doc.hidden) autoPause(); });
  const portrait = window.matchMedia('(orientation: portrait) and (max-width: 700px)');
  (portrait.addEventListener ? portrait.addEventListener.bind(portrait, 'change') : portrait.addListener.bind(portrait))(() => { if (portrait.matches) autoPause(); });
  window.FRTouch = { press, held, get steer() { return steer; } };
})();
