// Circuit catalogue + picker. Every circuit shares the start straight (x = -60 .. 280 on z = 0, pit lane and grandstand on it) and differs in layout, elevation, banking, bridges,
// scenery and mood (sun, sky, haze). game.js reads window.FRCircuits.current; the picker stores the choice in localStorage and reloads (the world is built once, at load).
// Layouts were designed with a turtle (straights + arcs), closed onto the start straight, and checked for length, minimum radius, self-clearance and crossings.
(function () {
  'use strict';
  const AMBER_CTRL = [[-60, 0], [100, 0], [280, 0], [303, 3], [325, 12], [344, 26], [358, 45], [367, 67], [370, 90], [370, 127], [367, 144], [357, 159], [342, 169], [325, 172], [230, 172], [150, 172], [90, 172], [78, 174], [69, 181], [62, 190], [60, 202], [62, 214], [69, 223], [78, 230], [90, 232], [150, 232], [230, 232], [317, 235], [332, 245], [342, 260], [345, 277], [345, 300], [342, 315], [333, 328], [320, 337], [305, 340], [210, 340], [110, 340], [30, 336], [-10, 326], [-40, 318], [-75, 324], [-105, 340], [-178, 337], [-195, 328], [-208, 315], [-217, 298], [-220, 280], [-224, 236], [-241, 190], [-232, 144], [-218, 104], [-220, 70], [-218, 52], [-211, 35], [-200, 20], [-185, 9], [-168, 2], [-150, 0], [-105, 0]];

  const LIST = [
    {
      id: 'amber', ref: 45.0, name: 'Amber Valley', tag: 'Rice valley / golden hour',
      desc: 'The home circuit: a flowing valley lap with flooded paddies, a hairpin on the infield U and a rollercoaster back straight.',
      feat: ['Elevation', 'Hairpin', 'Rice paddies'],
      ctrl: AMBER_CTRL,
      hills: [[340, 100, 16, 70, 85], [225, 5, -5.5, 32, 40], [150, 205, -5.5, 70, 42], [120, 340, 1.4, 15, 30], [-20, 330, -3.6, 40, 30], [-215, 200, 12.5, 50, 80], [-340, 60, 14, 90, 90], [160, -190, 12, 110, 80],
        [520, 300, 16, 90, 110], [60, 480, 13, 130, 90], [-520, 330, 22, 120, 120], [720, -60, 24, 130, 120], [330, -330, 18, 140, 100], [780, 520, 20, 110, 120]], near: 6,
      humps: [[1470, 1.15, 10]],
      paddy: { a: 0.3, b: 0.72, keep: 1 },
      trees: { k: 1, avenue: 0.22, grove: 0.55, stand: 0.8, singles: 160 },
      look: { sun: [-0.55, 0.3, -0.78], sunCol: 0xffd7a2, sunI: 2.6, hemi: [0xbfd4f0, 0x4a3f26, 0.5], fog: { col: 0xd2c3a6, near: 500, far: 3400 }, exposure: 1.0, vig: 0.42, grade: 0.8, sky: {} },
    },
    {
      id: 'cloudline', ref: 63.5, name: 'Cloudline Pass', tag: 'Mountain switchbacks / sunrise',
      desc: 'A stack of hairpins climbs the mountain face into the mist, then a long fast descent drops back to the valley. Narrow, steep, and the sun is right in your eyes.',
      feat: ['Big climb', '5 hairpins', 'Sunrise mist'],
      ctrl: [[-60,0], [100,0], [280,0], [360,0], [370,1.1], [379.5,4.5], [388.1,9.8], [395.2,16.9], [400.5,25.5], [403.9,35], [405,45], [405,65], [404.2,72.1], [401.8,78.9], [398,85], [393,90], [386.9,93.8], [380.1,96.2], [373,97], [283,97], [266.3,97.9], [249.7,100.5], [233.2,103.1], [216.5,104], [141.5,104], [66.5,104], [58.8,104.9], [51.6,107.7], [45.2,112], [40.1,117.8], [36.5,124.6], [34.7,132.1], [34.7,139.8], [36.5,147.3], [40.1,154.2], [45.2,159.9], [51.6,164.3], [58.8,167.1], [66.5,168], [156.5,168], [246.5,168], [336.5,168], [344.1,168.9], [351.3,171.7], [357.7,176], [362.8,181.8], [366.4,188.6], [368.2,196.1], [368.2,203.8], [366.4,211.3], [362.8,218.2], [357.7,223.9], [351.3,228.3], [344.1,231.1], [336.5,232], [216.5,232], [203.4,231.4], [190.4,229.7], [177.4,228], [164.4,227.4], [34.4,227.4], [26.7,228.4], [19.5,231.1], [13.2,235.5], [8,241.3], [4.5,248.1], [2.6,255.6], [2.6,263.3], [4.5,270.8], [8,277.6], [13.2,283.4], [19.5,287.8], [26.7,290.5], [34.4,291.4], [124.4,291.4], [214.4,291.4], [304.4,291.4], [312.5,292.4], [320.2,295.3], [326.9,300], [332.4,306.1], [336.2,313.4], [338.1,321.3], [338.1,329.5], [336.2,337.5], [332.4,344.7], [326.9,350.9], [320.2,355.5], [312.5,358.4], [304.4,359.4], [206.5,359.4], [108.6,359.4], [10.8,359.4], [-87.1,359.4], [-185,359.4], [-209.5,356.7], [-232.7,348.5], [-253.6,335.4], [-271,318], [-284.1,297.2], [-292.2,273.9], [-295,249.4], [-295,174.7], [-295,100], [-292.5,77.7], [-285.1,56.6], [-273.2,37.7], [-257.3,21.8], [-238.4,9.9], [-217.2,2.5], [-195,0], [-150,0], [-105,0]],
      hills: [[200, 345, 44, 230, 100], [245, 225, 6, 30, 40], [-470, 330, 26, 130, 130], [690, 150, 30, 130, 120], [560, 540, 26, 120, 120], [-120, 660, 24, 150, 100], [250, -310, 22, 140, 90], [-520, -120, 24, 110, 100]], near: 2,
      humps: [],
      paddy: { a: 0.08, b: 0.3, keep: 0.45 },
      trees: { k: 1.5, avenue: 0.04, grove: 0.22, stand: 0.82, singles: 200 },
      look: { sun: [0.86, 0.13, 0.36], sunCol: 0xffb47c, sunI: 2.5, hemi: [0xb4c0e6, 0x3d3a40, 0.56], fog: { col: 0xd6bfc4, near: 70, far: 1500 }, exposure: 1.08, vig: 0.46, grade: 0.9,
        sky: { mid: [0.34, 0.45, 0.76], zen: [0.07, 0.13, 0.4], glow: [1.0, 0.42, 0.2], glow2: [1.0, 0.62, 0.34], glowK: 1.25, cloud: [0.46, 0.84, 0.9], cloudDark: [0.5, 0.4, 0.5], cloudLit: [1.7, 0.86, 0.66] } },
    },
    {
      id: 'thunder', ref: 53.0, name: 'Thunder Oval', tag: 'Banked oval / high noon',
      desc: 'A NASCAR-style oval, flat out: two 20 degree banked turns, an 800 m front straight and a dog-leg on the back. Stay in it all lap and the wall is the only thing you have to respect.',
      feat: ['20 degree banking', 'Flat out', 'Grandstands', 'Floodlights'],
      ctrl: [[-60,0], [100,0], [280,0], [380,0], [480,0], [580,0], [624.5,5], [666.8,19.8], [704.7,43.6], [736.4,75.3], [760.2,113.2], [775,155.5], [780,200], [775,244.5], [760.2,286.8], [736.4,324.7], [704.7,356.4], [666.8,380.2], [624.5,395], [580,400], [490,400], [450.8,401.5], [411.8,406.2], [372.8,410.8], [333.6,412.3], [249.5,412.3], [165.4,412.3], [81.3,412.3], [-2.8,412.3], [-86.8,412.3], [-170.9,412.3], [-255,412.3], [-300.9,407.1], [-344.5,391.9], [-383.5,367.3], [-416.2,334.7], [-440.8,295.6], [-456,252], [-461.2,206.2], [-456,160.3], [-440.8,116.7], [-416.2,77.6], [-383.5,45], [-344.5,20.4], [-300.9,5.2], [-255,0], [-180,0], [-150,0], [-105,0]],
      hills: [[-580, -260, 22, 100, 100], [-600, 640, 20, 120, 110], [200, 780, 18, 160, 70], [840, 760, 20, 100, 100], [860, -250, 18, 100, 90]], near: 0,
      humps: [],
      bank: { max: 20, k0: 0.0022, k1: 0.0045, wall: 1.9 },
      clear: [[-215, 25, 535, 385]],
      stands: [[150, -1], [235, -1], [345, -1], [410, -1], [470, -1], [1000, -1], [1290, -1], [1420, -1]],   // front straight, outside of T1-T2, back straight, outside of T3-T4
      towers: 120, scoreboard: [150, 52],
      paddy: { a: 0.25, b: 0.7, keep: 0.8 },
      trees: { k: 0.55, avenue: 0.4, grove: 0.6, stand: 0.8, singles: 70 },
      look: { sun: [0.22, 0.84, -0.32], sunCol: 0xfff3de, sunI: 3.3, hemi: [0xc9dcf5, 0x5b5a45, 0.64], fog: { col: 0xd3deec, near: 800, far: 5200 }, exposure: 0.96, vig: 0.34, grade: 0.55,
        sky: { mid: [0.27, 0.5, 0.88], zen: [0.03, 0.15, 0.52], glow: [0.5, 0.42, 0.3], glow2: [0.8, 0.72, 0.5], glowK: 0.7, cloud: [0.6, 0.9, 0.7], cloudDark: [0.72, 0.76, 0.86], cloudLit: [1.5, 1.45, 1.4] } },
    },
    {
      id: 'dusk', ref: 46.0, name: 'Dusk Crossing', tag: 'Figure-eight flyover / dusk',
      desc: 'The lap crosses over itself: the bottom loop climbs onto a concrete flyover and the next time round you drive straight under it. Dusk, long shadows, and traffic crossing your path.',
      feat: ['Flyover bridge', 'Loop', 'Dusk'],
      ctrl: [[-60,0], [100,0], [280,0], [370,0], [384.5,1.7], [398.1,6.8], [410.3,14.9], [420.2,25.6], [427.3,38.3], [431.2,52.3], [431.8,66.9], [429,81.2], [422.9,94.4], [413.8,105.8], [336.1,183.6], [326.1,195.7], [318.7,209.6], [314.2,224.6], [312.6,240.2], [311.1,255.8], [306.5,270.8], [299.1,284.6], [289.2,296.8], [239.7,346.3], [225,358.6], [208.4,368.2], [190.4,374.7], [172.4,381.3], [155.8,390.9], [141.1,403.2], [79.8,464.5], [18.5,525.8], [-42.8,587], [-50.9,597.4], [-56.4,609.3], [-59,622.2], [-58.5,635.4], [-54.9,648.1], [-48.5,659.6], [-39.5,669.2], [-28.6,676.5], [-16.2,681.1], [-3.2,682.6], [36.8,682.6], [51.9,680.9], [66.2,675.6], [78.9,667.1], [89.2,655.9], [96.7,642.7], [100.8,628], [101.4,612.8], [98.4,597.9], [92,584], [82.6,572.1], [19,508.4], [-8.3,474.5], [-27.5,435.4], [-46.8,396.4], [-74.1,362.4], [-116.5,320], [-128.5,309.9], [-142.1,302.1], [-156.8,296.7], [-171.6,291.3], [-185.2,283.5], [-197.2,273.4], [-282.8,187.8], [-298.8,167.5], [-309.6,144], [-314.7,118.6], [-313.7,92.8], [-306.6,67.9], [-294,45.3], [-276.5,26.3], [-255,12], [-230.7,3], [-205,0], [-150,0], [-105,0]],
      hills: [[-250, 520, 9, 70, 70], [330, 520, 8, 70, 60], [-560, 300, 24, 120, 140], [700, 380, 24, 120, 130], [150, -330, 20, 150, 80], [120, 900, 22, 160, 60]], near: 2,
      humps: [[560, 2.4, 45], [2150, 2.2, 45]],
      bridge: { upper: 2, rise: 7.2, lowerDip: 2.4, ramp: 175, half: 27 },
      paddy: { a: 0.25, b: 0.65, keep: 0.8 },
      trees: { k: 1.1, avenue: 0.2, grove: 0.55, stand: 0.8, singles: 150 },
      look: { sun: [-0.78, 0.14, 0.6], sunCol: 0xff8f52, sunI: 2.4, hemi: [0x9486b8, 0x3a2b30, 0.46], fog: { col: 0xdb9d88, near: 260, far: 2700 }, exposure: 1.12, vig: 0.5, grade: 1.0,
        sky: { mid: [0.4, 0.31, 0.56], zen: [0.06, 0.08, 0.3], glow: [1.0, 0.34, 0.16], glow2: [1.0, 0.55, 0.28], glowK: 1.4, cloud: [0.44, 0.82, 0.9], cloudDark: [0.34, 0.24, 0.4], cloudLit: [1.7, 0.7, 0.42] } },
    },
    {
      id: 'ardennes', ref: 58.3, name: 'Ardennes Monza', tag: 'Spa × Monza / crisp morning',
      desc: 'Monza\'s temple-of-speed chicane and sweeping Parabolica fused with Spa\'s climbing Eau Rouge sweep, Kemmel Straight, and Pouhon double-left.',
      feat: ['Spa × Monza', 'Eau Rouge climb', 'Parabolica', 'High speed'],
      ctrl: [[-60,0], [100,0], [280,0], [360,0], [400,8], [430,34], [450,68], [485,84], [555,88], [620,115], [665,168], [680,235], [660,305], [595,370], [490,430], [360,475], [220,505], [80,520], [-10,520], [-70,492], [-100,445], [-85,392], [-40,360], [20,345], [55,305], [40,255], [-20,225], [-115,225], [-210,255], [-300,290], [-380,275], [-435,225], [-455,155], [-440,85], [-395,32], [-325,6], [-240,0], [-150,0], [-105,0]],
      hills: [[635, 220, 26, 130, 120], [280, 480, 12, 140, 85], [-100, 250, -6, 95, 70], [820, 240, 32, 130, 150], [260, 740, 26, 160, 110], [-610, 240, 24, 120, 130], [220, -320, 20, 150, 95]], near: 3,
      humps: [[820, 1.4, 32]],
      stands: [[195, -1], [1410, -1]],
      paddy: { a: 0.08, b: 0.35, keep: 0.5 },
      trees: { k: 1.55, avenue: 0.12, grove: 0.32, stand: 0.88, singles: 220 },
      look: { sun: [0.68, 0.38, -0.62], sunCol: 0xfff0d4, sunI: 2.9, hemi: [0xb9d6f4, 0x3b4836, 0.58], fog: { col: 0xc8d8e6, near: 260, far: 2800 }, exposure: 1.02, vig: 0.38, grade: 0.65,
        sky: { mid: [0.24, 0.46, 0.84], zen: [0.03, 0.14, 0.48], glow: [0.95, 0.72, 0.42], glow2: [1.0, 0.85, 0.6], glowK: 0.95, cloud: [0.48, 0.84, 0.82], cloudDark: [0.6, 0.66, 0.76], cloudLit: [1.6, 1.48, 1.32] } },
    },
    {
      id: 'suzukaco', ref: 61.8, name: 'Suzuka Harbor', tag: 'Suzuka × Monaco / Riviera afternoon',
      desc: 'Suzuka\'s rhythmic Esses, 90° figure-eight flyover, and 130R fused with Monaco\'s tight Fairmont Hairpin and Swimming Pool flick.',
      feat: ['Suzuka × Monaco', 'Crossover bridge', 'Esses', 'Hairpin'],
      ctrl: [[-60,0], [100,0], [280,0], [355,0], [410,18], [448,60], [452,115], [418,165], [372,200], [355,250], [385,300], [435,345], [440,405], [395,445], [320,445], [240,415], [165,392], [100,390], [35,390], [-35,390], [-115,390], [-190,405], [-245,445], [-255,500], [-220,550], [-150,575], [-65,585], [20,575], [80,535], [102,465], [100,390], [98,315], [80,250], [30,205], [-45,190], [-125,205], [-210,195], [-290,165], [-345,115], [-360,55], [-330,14], [-260,0], [-150,0], [-105,0]],
      hills: [[415, 240, 11, 110, 125], [-190, 500, 10, 95, 85], [680, 260, 26, 125, 130], [-520, 420, 24, 120, 120], [140, 820, 26, 170, 95], [160, -320, 18, 150, 85]], near: 2,
      humps: [],
      bridge: { upper: 2, rise: 7.4, lowerDip: 2.2, ramp: 145, half: 26 },
      stands: [[220, -1], [950, -1]],
      paddy: { a: 0.22, b: 0.55, keep: 0.65 },
      trees: { k: 1.05, avenue: 0.28, grove: 0.55, stand: 0.72, singles: 135 },
      look: { sun: [-0.42, 0.58, -0.7], sunCol: 0xffe9c2, sunI: 3.1, hemi: [0xc4def8, 0x4c4838, 0.62], fog: { col: 0xd6e1ea, near: 420, far: 3600 }, exposure: 1.0, vig: 0.36, grade: 0.68,
        sky: { mid: [0.22, 0.52, 0.9], zen: [0.02, 0.16, 0.56], glow: [0.85, 0.62, 0.32], glow2: [1.0, 0.82, 0.52], glowK: 0.85, cloud: [0.54, 0.88, 0.72], cloudDark: [0.68, 0.74, 0.84], cloudLit: [1.55, 1.48, 1.38] } },
    },
    {
      id: 'intercota', ref: 60.2, name: 'Austin Interlagos', tag: 'COTA × Interlagos / golden sunset',
      desc: 'COTA\'s blind uphill Turn 1 climb and triple-apex stadium sweep paired with Interlagos\'s plunging Senna S, Curva do Sol, and uphill run to the line.',
      feat: ['COTA × Interlagos', 'Blind T1 climb', 'Senna S', 'Stadium'],
      ctrl: [[-60,0], [100,0], [280,0], [370,0], [430,12], [472,48], [482,102], [455,150], [400,172], [325,178], [260,200], [215,245], [205,305], [240,355], [310,395], [370,445], [385,510], [345,570], [265,600], [150,605], [20,590], [-95,565], [-185,515], [-235,445], [-230,370], [-175,320], [-100,300], [-40,265], [-35,210], [-95,175], [-185,180], [-275,215], [-360,215], [-420,170], [-435,100], [-405,38], [-340,6], [-250,0], [-150,0], [-105,0]],
      hills: [[465, 90, 26, 100, 95], [210, 290, -8, 85, 85], [-190, 480, 14, 110, 100], [690, 240, 24, 120, 130], [200, 840, 26, 170, 95], [-590, 260, 24, 120, 130], [180, -320, 20, 150, 90]], near: 3,
      humps: [[1020, 1.3, 36]],
      stands: [[235, -1], [1160, -1]],
      paddy: { a: 0.14, b: 0.45, keep: 0.55 },
      trees: { k: 0.95, avenue: 0.18, grove: 0.5, stand: 0.72, singles: 130 },
      look: { sun: [-0.82, 0.2, -0.54], sunCol: 0xffa45e, sunI: 2.75, hemi: [0xb8a2c8, 0x4a3528, 0.5], fog: { col: 0xdca88a, near: 300, far: 3000 }, exposure: 1.06, vig: 0.45, grade: 0.92,
        sky: { mid: [0.42, 0.36, 0.62], zen: [0.06, 0.1, 0.34], glow: [1.0, 0.42, 0.18], glow2: [1.0, 0.64, 0.32], glowK: 1.35, cloud: [0.46, 0.84, 0.86], cloudDark: [0.42, 0.3, 0.42], cloudLit: [1.72, 0.82, 0.46] } },
    },
  ];

  // ---- pick: ?circuit=id wins (tests, links), else the saved choice, else Amber Valley
  const KEY = 'fr.circuit';
  let saved = null; try { saved = localStorage.getItem(KEY); } catch (e) { /* storage blocked */ }
  const m = /[?&]circuit=([a-z0-9]+)/i.exec(location.search), want = m ? m[1].toLowerCase() : saved;
  const current = LIST.find((c) => c.id === want) || LIST[0];

  // ---- measured facts (length, corner count) from the same spline the game builds
  const T = window.THREE;
  function measure(c) {
    if (c.stats) return c.stats;
    const curve = new T.CatmullRomCurve3(c.ctrl.map((p) => new T.Vector3(p[0], 0, p[1])), true, 'centripetal'); curve.arcLengthDivisions = 2000;
    const len = curve.getLength(), n = 360, pts = curve.getSpacedPoints(n), out = pts.slice(0, n).map((p) => [p.x, p.z]);
    // corners: runs of curvature tighter than r = 240 m that turn the car by 30+ degrees (a banked 180 is one corner); a gap of 45 m ends a run
    const step = len / n, ks = []; let minR = 1e9;
    for (let i = 0; i < n; i++) { const a = pts[(i + n - 1) % n], b = pts[i], d = pts[(i + 1) % n], v1x = b.x - a.x, v1z = b.z - a.z, v2x = d.x - b.x, v2z = d.z - b.z, l1 = Math.hypot(v1x, v1z), l2 = Math.hypot(v2x, v2z), k = (v1x * v2z - v1z * v2x) / (l1 * l2) / ((l1 + l2) / 2); ks.push(k); if (Math.abs(k) > 1e-6) minR = Math.min(minR, 1 / Math.abs(k)); }
    let corners = 0, run = null;
    for (let i = 0; i < n; i++) {
      const k = ks[i], tight = Math.abs(k) > 1 / 240;
      if (tight && run && Math.sign(k) !== run.sign) { if (Math.abs(run.turn) > 0.52) corners++; run = null; }
      if (tight) { if (!run) run = { sign: Math.sign(k), turn: 0, gap: 0 }; run.turn += k * step; run.gap = 0; }
      else if (run) { run.gap += step; if (run.gap > 45) { if (Math.abs(run.turn) > 0.52) corners++; run = null; } }
    }
    if (run && Math.abs(run.turn) > 0.52) corners++;
    return (c.stats = { len, corners, minR, outline: out });
  }
  LIST.forEach((c) => { c.stats = null; });

  // ---- picker UI
  const css = document.createElement('style');
  css.textContent = `
  #circuits{position:fixed;inset:0;z-index:40;display:none;flex-direction:column;justify-content:center;padding:4vh 5vw;background:radial-gradient(120% 90% at 75% 0%,rgba(22,30,42,.95) 0%,rgba(8,10,14,.97) 55%,#05070a 100%);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);overflow:auto;font-variant-numeric:tabular-nums}
  #circuits.open{display:flex}
  #circuits h2{margin:0 0 4px;font-size:clamp(36px,5vw,66px);line-height:.9;letter-spacing:.01em}
  #circuits h2 em{font-style:normal;color:var(--gold)}
  #circuits .sub{font-size:15px;letter-spacing:.2em;color:rgba(243,238,226,.58);text-transform:uppercase;margin:0 0 22px}
  #cGrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(255px,1fr));gap:16px;max-width:1500px}
  .cCard{position:relative;display:flex;flex-direction:column;text-align:left;font:inherit;font-weight:800;color:var(--cream);background:linear-gradient(180deg,rgba(22,25,33,.82),rgba(12,14,19,.88));border:1px solid rgba(255,255,255,.12);border-radius:6px;cursor:pointer;padding:0;overflow:hidden;transition:transform .16s,background .16s,border-color .16s,box-shadow .16s}
  .cCard:hover,.cCard:focus-visible{background:linear-gradient(180deg,rgba(30,34,44,.9),rgba(16,19,26,.94));border-color:rgba(255,255,255,.28);transform:translateY(-4px);box-shadow:0 16px 36px rgba(0,0,0,.5);outline:none}
  .cCard.on{border-color:var(--gold);box-shadow:0 0 0 1px var(--gold) inset,0 14px 32px rgba(0,0,0,.45)}
  .cCard canvas{display:block;width:100%;aspect-ratio:16/10;background:rgba(0,0,0,.32)}
  .cCard .sky{height:5px}
  .cCard .in{padding:14px 16px 16px}
  .cCard .nm{font-size:25px;letter-spacing:.03em;line-height:1}
  .cCard .tg{margin-top:5px;font-size:12px;letter-spacing:.18em;color:var(--gold);text-transform:uppercase}
  .cCard .st{display:flex;gap:14px;margin:10px 0 8px;font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:rgba(243,238,226,.65);flex-wrap:wrap}
  .cCard .st b{display:block;font-size:21px;color:var(--cream);letter-spacing:.02em}
  .cCard .st .rec b{color:var(--leaf)}
  .cCard .st .pod b{color:var(--gold)}
  .cCard .ds{font-size:13px;letter-spacing:.02em;line-height:1.32;color:rgba(243,238,226,.6);font-weight:700;min-height:4.8em}
  .cCard .ft{display:flex;flex-wrap:wrap;gap:5px;margin-top:10px}
  .cCard .ft i{font-style:normal;font-size:11px;letter-spacing:.14em;text-transform:uppercase;padding:3px 7px 2px;border-radius:2px;background:rgba(56,217,107,.12);border:1px solid rgba(56,217,107,.38);color:var(--leaf)}
  .cCard .cur{position:absolute;right:10px;top:10px;font-size:11px;letter-spacing:.2em;text-transform:uppercase;background:var(--gold);color:var(--ink);padding:4px 8px 3px;border-radius:2px;display:none}
  .cCard.on .cur{display:block}
  #cFoot{display:flex;gap:18px;align-items:center;margin-top:20px;font-size:14px;letter-spacing:.14em;text-transform:uppercase;color:rgba(243,238,226,.55)}
  #cClose{font:inherit;font-weight:800;font-size:16px;letter-spacing:.14em;text-transform:uppercase;color:var(--cream);background:rgba(243,238,226,.07);border:1px solid rgba(243,238,226,.22);border-radius:4px;padding:9px 18px 7px;cursor:pointer}
  #cClose:hover{background:rgba(243,238,226,.16)}
  #openCircuit{display:block;padding:9px 18px 8px;font:inherit;font-weight:800;font-size:17px;width:max-content;background:rgba(225,6,0,.18);color:var(--cream);border:1px solid rgba(225,6,0,.65);border-radius:4px;cursor:pointer;letter-spacing:.14em;text-transform:uppercase;transition:background .15s,border-color .15s}
  #openCircuit:hover{background:rgba(225,6,0,.35);border-color:var(--hot)}
  `;
  document.head.appendChild(css);

  const css2 = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0');
  const rgb = (a) => 'rgb(' + a.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)).join(',') + ')';
  let root = null, grid = null, cards = [], sel = 0;
  function drawOutline(cv, c) {
    const s = measure(c), W = cv.width = 480, H = cv.height = 300, x = cv.getContext('2d'), pad = 34;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; s.outline.forEach((p) => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); });
    const k = Math.min((W - pad * 2) / (x1 - x0), (H - pad * 2) / (z1 - z0)), ox = (W - (x1 - x0) * k) / 2 - x0 * k, oz = (H - (z1 - z0) * k) / 2 - z0 * k, P = (p) => [p[0] * k + ox, p[1] * k + oz];
    x.clearRect(0, 0, W, H); x.lineJoin = 'round'; x.lineCap = 'round';
    x.strokeStyle = 'rgba(0,0,0,.55)'; x.lineWidth = 12; x.beginPath(); s.outline.forEach((p, i) => { const q = P(p); i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); x.closePath(); x.stroke();
    x.strokeStyle = '#FFD23F'; x.lineWidth = 6; x.stroke();
    x.strokeStyle = '#2a2d22'; x.lineWidth = 2.2; x.stroke();
    // banked sections: the outline thickens in orange where the circuit is banked; the bridge crossing gets a marker
    if (c.bank) { x.strokeStyle = 'rgba(232,80,26,.9)'; x.lineWidth = 2.6; x.setLineDash([2, 5]); x.stroke(); x.setLineDash([]); }
    const st = P(s.outline[Math.round(s.outline.length * 0.0)]); x.fillStyle = '#E10600'; x.beginPath(); x.arc(st[0], st[1], 7, 0, Math.PI * 2); x.fill(); x.strokeStyle = '#F3EEE2'; x.lineWidth = 2; x.stroke();
    if (c.bridge) {
      const o = s.outline; let best = null; for (let i = 0; i < o.length; i++) for (let j = i + 40; j < o.length - 40; j++) { const d = Math.hypot(o[i][0] - o[j][0], o[i][1] - o[j][1]); if (!best || d < best.d) best = { d, i, j }; }
      if (best) { const q = P(o[best.i]); x.fillStyle = '#38D96B'; x.beginPath(); x.rect(q[0] - 7, q[1] - 7, 14, 14); x.fill(); x.strokeStyle = '#050705'; x.lineWidth = 2; x.stroke(); }
    }
  }
  function build() {
    root = document.createElement('div'); root.id = 'circuits';
    root.innerHTML = '<h2>Choose your <em>circuit.</em></h2><p class="sub">Same car, same pit lane, different lap. The choice is remembered. The world reloads when you pick.</p><div id="cGrid"></div><div id="cFoot"><button id="cClose" type="button">Close (Esc)</button><span>Arrows / click to choose, Enter to go</span></div>';
    document.body.appendChild(root); grid = root.querySelector('#cGrid');
    const fmtLap = (t) => { const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2); };
    LIST.forEach((c, i) => {
      const s = measure(c), b = document.createElement('button'); b.type = 'button'; b.className = 'cCard' + (c === current ? ' on' : ''); b.dataset.i = i;
      const sk = c.look.sky || {}, fogc = css2(c.look.fog.col), mid = rgb(sk.mid || [0.30, 0.46, 0.80]), zen = rgb(sk.zen || [0.045, 0.14, 0.42]);
      let bestLap = 0, bestPod = 99;
      try { bestLap = +localStorage.getItem('fr.best.' + c.id) || 0; bestPod = +localStorage.getItem('fr.podium.' + c.id) || 99; } catch (e) {}
      const recHtml = (bestLap ? '<span class="rec"><b>' + fmtLap(bestLap) + '</b>best</span>' : '') + (bestPod < 99 ? '<span class="pod"><b>P' + bestPod + '</b>finish</span>' : '');
      b.innerHTML = '<canvas></canvas><div class="sky" style="background:linear-gradient(90deg,' + zen + ',' + mid + ',' + fogc + ',' + css2(c.look.sunCol) + ')"></div><div class="in"><div class="nm">' + c.name + '</div><div class="tg">' + c.tag + '</div><div class="st"><span><b>' + (s.len / 1000).toFixed(2) + '</b>km</span><span><b>' + s.corners + '</b>turns</span>' + recHtml + '</div><div class="ds">' + c.desc + '</div><div class="ft">' + c.feat.map((f) => '<i>' + f + '</i>').join('') + '</div></div><div class="cur">Current</div>';
      grid.appendChild(b); cards.push(b); drawOutline(b.querySelector('canvas'), c);
      b.addEventListener('click', (e) => { e.stopPropagation(); pick(i); });
    });
    root.querySelector('#cClose').addEventListener('click', (e) => { e.stopPropagation(); close(); });
    root.addEventListener('click', (e) => e.stopPropagation()); root.addEventListener('pointerdown', (e) => e.stopPropagation());
  }
  function mark() { cards.forEach((b, i) => b.classList.toggle('focus', i === sel)); if (cards[sel]) cards[sel].focus({ preventScroll: false }); }
  function open() { if (!root) build(); sel = Math.max(0, LIST.indexOf(current)); root.classList.add('open'); api.isOpen = true; mark(); }
  function close() { if (root) root.classList.remove('open'); api.isOpen = false; }
  function pick(i) {
    const c = LIST[i]; if (!c) return;
    if (c === current) { close(); return; }
    try { localStorage.setItem(KEY, c.id); } catch (e) { /* the ?circuit= parameter still works */ }
    // keep every other query parameter (?mute etc.) but drop an explicit ?circuit=, which would override the choice
    const q = location.search.replace(/([?&])circuit=[^&]*&?/i, '$1').replace(/[?&]$/, ''); location.href = location.pathname + q + location.hash;
  }
  window.addEventListener('keydown', (e) => {
    if (!api.isOpen) return;
    e.stopImmediatePropagation(); e.preventDefault();
    if (e.code === 'Escape' || e.code === 'KeyT') close();
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') { sel = (sel + 1) % LIST.length; mark(); }
    else if (e.code === 'ArrowLeft' || e.code === 'KeyA') { sel = (sel + LIST.length - 1) % LIST.length; mark(); }
    else if (e.code === 'Enter' || e.code === 'Space') pick(sel);
  }, true);
  const btn = document.getElementById('openCircuit');
  if (btn) { btn.textContent = 'Circuit / ' + current.name; btn.addEventListener('click', (e) => { e.stopPropagation(); open(); }); }
  const hudT = document.querySelector('#tl .t'); if (hudT) hudT.innerHTML = 'FORMULA <i>RACING</i> / ' + current.name.toUpperCase();
  const lc = document.getElementById('ldCircuit'); if (lc) lc.textContent = 'Circuit / ' + current.name + '  -  ' + current.tag;
  const api = { list: LIST, current, open, close, isOpen: false, measure };
  window.FRCircuits = api;
})();
