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
      paddy: { a: 0, b: 0, keep: 0 },
      env: { flora: { flowers: 0.4, tint: [1.1, 0.98, 0.8] } },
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
      id: 'ardennes', ref: 63.5, name: 'Ardennes Monza', tag: 'Spa × Monza / crisp morning',
      desc: 'Monza\'s Variante del Rettifilo chicane and sweeping Parabolica fused with Spa\'s climbing Eau Rouge, Kemmel Straight, Les Combes, Pouhon, and Bus Stop chicane.',
      feat: ['Spa × Monza', 'Eau Rouge climb', '3 chicanes', 'Pouhon sweep'],
      ctrl: [[-60,0], [100,0], [280,0], [345,0], [392,14], [420,56], [462,82], [512,68], [550,35], [600,45], [632,88], [625,148], [662,205], [685,275], [685,375], [678,470], [645,530], [585,552], [532,515], [482,478], [422,495], [378,548], [308,582], [225,582], [150,545], [115,482], [135,415], [195,375], [242,328], [230,268], [170,238], [92,248], [22,295], [-55,365], [-145,405], [-240,405], [-318,370], [-355,305], [-338,238], [-275,205], [-248,155], [-292,108], [-338,72], [-335,24], [-280,3], [-200,0], [-150,0], [-105,0]],
      hills: [[655, 240, 28, 130, 120], [260, 560, 14, 140, 90], [-90, 290, -7, 95, 75], [840, 260, 32, 130, 150], [260, 780, 26, 160, 110], [-610, 240, 24, 120, 130], [220, -320, 20, 150, 95]], near: 3,
      humps: [[820, 1.4, 32]],
      stands: [[195, -1], [1410, -1]],
      paddy: { a: 0, b: 0, keep: 0 },
      env: { valley: ['village', 'rocks', 'birds'], flora: { tint: [0.9, 0.95, 0.85] }, mix: { grove: [['oak', 0.5], ['spruce', 0.4], ['bush', 0.1]], stand: [['spruce', 0.92], ['oak', 0.05], ['bush', 0.03]], mixed: [['spruce', 0.66], ['oak', 0.24], ['bush', 0.1]] }, verge: [['spruce', 0.35], ['bush', 0.65]], house: { roofs: [[0.3, 0.31, 0.35], [0.24, 0.25, 0.3], [0.36, 0.34, 0.36]] } },
      trees: { k: 1.55, avenue: 0.12, grove: 0.32, stand: 0.88, singles: 220 },
      look: { sun: [0.68, 0.38, -0.62], sunCol: 0xfff0d4, sunI: 2.9, hemi: [0xb9d6f4, 0x3b4836, 0.58], fog: { col: 0xc8d8e6, near: 260, far: 2800 }, exposure: 1.02, vig: 0.38, grade: 0.65,
        sky: { mid: [0.24, 0.46, 0.84], zen: [0.03, 0.14, 0.48], glow: [0.95, 0.72, 0.42], glow2: [1.0, 0.85, 0.6], glowK: 0.95, cloud: [0.48, 0.84, 0.82], cloudDark: [0.6, 0.66, 0.76], cloudLit: [1.6, 1.48, 1.32] } },
    },
    {
      id: 'suzukaco', ref: 64.5, name: 'Suzuka Harbor', tag: 'Suzuka × Monaco / Riviera afternoon',
      desc: 'Suzuka\'s rhythmic 4-apex Esses, 90° figure-eight flyover, and 130R fused with Monaco\'s tight Fairmont Hairpin and Swimming Pool chicane.',
      feat: ['Suzuka × Monaco', '90° Crossover', '4-apex Esses', 'Fairmont hairpin'],
      ctrl: [[-60,0], [100,0], [280,0], [350,0], [415,18], [462,65], [468,128], [412,175], [352,212], [352,272], [418,308], [478,350], [478,415], [422,462], [348,472], [278,435], [208,412], [130,410], [55,410], [-20,410], [-95,410], [-175,418], [-245,452], [-285,508], [-278,568], [-228,610], [-158,618], [-80,610], [-10,588], [48,548], [68,482], [68,410], [68,332], [52,262], [0,215], [-78,195], [-148,232], [-220,275], [-298,262], [-348,210], [-338,142], [-282,106], [-278,52], [-248,12], [-195,0], [-150,0], [-105,0]],
      hills: [[425, 250, 12, 110, 125], [-210, 520, 11, 95, 85], [700, 260, 26, 125, 130], [-520, 420, 24, 120, 120], [140, 840, 26, 170, 95], [160, -320, 18, 150, 85]], near: 2,
      humps: [],
      bridge: { upper: 2, rise: 7.4, lowerDip: 2.2, ramp: 145, half: 26 },
      stands: [[220, -1], [950, -1]],
      paddy: { a: 0, b: 0, keep: 0 },
      env: { horizon: 0, valley: ['rocks', 'birds'], sea: { z: -98, y: -4.5 }, city: { lit: 0.12, count: 150, town: [300, 340, 300], street: 0.1 }, palms: true, avenue: 'palm', mix: { grove: [['oak', 0.45], ['palm', 0.25], ['bush', 0.3]], stand: [['poplar', 0.4], ['oak', 0.4], ['bush', 0.2]], mixed: [['oak', 0.4], ['palm', 0.15], ['poplar', 0.2], ['bush', 0.25]] } },
      trees: { k: 1.05, avenue: 0.28, grove: 0.55, stand: 0.72, singles: 135 },
      look: { sun: [-0.42, 0.58, -0.7], sunCol: 0xffe9c2, sunI: 3.1, hemi: [0xc4def8, 0x4c4838, 0.62], fog: { col: 0xd6e1ea, near: 420, far: 3600 }, exposure: 1.0, vig: 0.36, grade: 0.68,
        sky: { mid: [0.22, 0.52, 0.9], zen: [0.02, 0.16, 0.56], glow: [0.85, 0.62, 0.32], glow2: [1.0, 0.82, 0.52], glowK: 0.85, cloud: [0.54, 0.88, 0.72], cloudDark: [0.68, 0.74, 0.84], cloudLit: [1.55, 1.48, 1.38] } },
    },
    {
      id: 'intercota', ref: 61.5, name: 'Austin Interlagos', tag: 'COTA × Interlagos / golden sunset',
      desc: 'COTA\'s blind uphill Turn 1 hairpin, sweeping Esses, and technical Stadium infield paired with Interlagos\'s plunging Senna S and uphill run to the line.',
      feat: ['COTA × Interlagos', 'Blind T1 hairpin', 'Senna S', 'Stadium infield'],
      ctrl: [[-60,0], [100,0], [280,0], [355,0], [415,14], [458,58], [455,118], [405,155], [335,148], [268,158], [232,210], [272,262], [348,282], [395,335], [378,402], [312,438], [245,408], [182,428], [138,495], [75,555], [-20,585], [-125,595], [-235,588], [-312,550], [-338,482], [-295,425], [-220,405], [-145,398], [-82,358], [-80,290], [-138,248], [-212,268], [-272,315], [-342,292], [-392,232], [-398,155], [-370,78], [-312,24], [-235,2], [-150,0], [-105,0]],
      hills: [[455, 88, 28, 100, 95], [235, 220, -8, 85, 85], [-260, 490, 15, 110, 100], [690, 240, 24, 120, 130], [200, 840, 26, 170, 95], [-590, 260, 24, 120, 130], [180, -320, 20, 150, 90]], near: 3,
      humps: [[1020, 1.3, 36]],
      stands: [[235, -1], [1160, -1]],
      paddy: { a: 0, b: 0, keep: 0 },
      env: { valley: ['rocks', 'birds', 'windfarm', 'pylons'], rock: 0x96785c, flora: { flowers: 0, tint: [1.32, 1.0, 0.66] }, treeHSL: { oak: [[0.17, 0.25], [0.24, 0.38], [0.42, 0.62]], bush: [[0.14, 0.22], [0.2, 0.34], [0.42, 0.66]] }, mix: { grove: [['oak', 0.7], ['bush', 0.3]], stand: [['oak', 0.55], ['bush', 0.45]], mixed: [['oak', 0.5], ['bush', 0.5]] }, avenue: 'oak' },
      trees: { k: 0.95, avenue: 0.18, grove: 0.5, stand: 0.72, singles: 130 },
      look: { sun: [-0.82, 0.2, -0.54], sunCol: 0xffa45e, sunI: 2.75, hemi: [0xb8a2c8, 0x4a3528, 0.5], fog: { col: 0xdca88a, near: 300, far: 3000 }, exposure: 1.06, vig: 0.45, grade: 0.92,
        sky: { mid: [0.42, 0.36, 0.62], zen: [0.06, 0.1, 0.34], glow: [1.0, 0.42, 0.18], glow2: [1.0, 0.64, 0.32], glowK: 1.35, cloud: [0.46, 0.84, 0.86], cloudDark: [0.42, 0.3, 0.42], cloudLit: [1.72, 0.82, 0.46] } },
      terrain: { tint: [1.26, 0.98, 0.72], slopeCol: [0.68, 0.52, 0.38], snow: 300 },
    },
    {
      id: 'silverzand', ref: 55.6, name: 'Silverstone Zandvoort', tag: 'Silverstone × Zandvoort / North Sea',
      desc: 'Zandvoort\'s 16° banked Tarzan hairpin, Hugenholtz and Luyendyk bowls fused with Silverstone\'s flat-out Maggotts-Becketts-Chapel S-complex and Vale chicane.',
      feat: ['Silverstone × Zandvoort', '16° banking', 'Tarzan hairpin', 'Maggotts-Becketts'],
      ctrl: [[-60,0], [100,0], [280,0], [355,0], [422,18], [468,68], [465,132], [415,178], [342,182], [268,178], [202,208], [188,270], [238,318], [318,328], [385,368], [395,438], [338,492], [258,505], [192,455], [132,402], [65,435], [-10,492], [-105,528], [-210,535], [-310,518], [-382,472], [-408,400], [-372,332], [-298,298], [-262,242], [-312,185], [-382,142], [-395,75], [-348,22], [-275,2], [-195,0], [-150,0], [-105,0]],
      hills: [[440, 120, 12, 100, 105], [290, 440, 11, 105, 90], [-380, 240, 11, 105, 110], [720, 220, 16, 130, 140], [-640, 260, 16, 120, 130], [120, 780, 15, 180, 90], [180, -320, 14, 150, 90]], near: 3,
      humps: [],
      bank: { max: 16, k0: 0.0045, k1: 0.011, wall: 2.0 },
      stands: [[210, -1], [1050, -1]],
      paddy: { a: 0, b: 0, keep: 0 },
      env: { valley: ['village', 'birds', 'windfarm'], sea: { z: -104, y: -4, boats: 14 }, horizon: 0, dust: [0.74, 0.66, 0.48], drift: [0.66, 0.55, 0.38], flora: { flowers: 0, dens: 0.8, tint: [1.28, 1.05, 0.72] }, mix: { grove: [['bush', 0.8], ['oak', 0.2]], stand: [['bush', 0.7], ['spruce', 0.3]], mixed: [['bush', 0.85], ['spruce', 0.15]] }, avenue: 'bush' },
      trees: { k: 0.65, avenue: 0.15, grove: 0.45, stand: 0.65, singles: 85 },
      look: { sun: [0.46, 0.56, -0.68], sunCol: 0xfff4e0, sunI: 2.85, hemi: [0xc4d4e6, 0x5c5848, 0.66], fog: { col: 0xcad5df, near: 320, far: 3000 }, exposure: 1.0, vig: 0.36, grade: 0.6,
        sky: { mid: [0.38, 0.52, 0.72], zen: [0.1, 0.22, 0.46], glow: [0.82, 0.76, 0.64], glow2: [0.95, 0.9, 0.8], glowK: 0.75, cloud: [0.42, 0.8, 0.88], cloudDark: [0.62, 0.66, 0.72], cloudLit: [1.48, 1.46, 1.42] } },
      terrain: { tint: [1.28, 1.08, 0.78], slopeCol: [1.35, 1.12, 0.8], snow: 360 },
    },
    {
      id: 'imolabaku', ref: 62.4, name: 'Imola Baku', tag: 'Imola × Baku / Caspian twilight',
      desc: 'Imola\'s Tamburello chicane, Tosa hairpin, Acque Minerali dip, and Variante Alta combined with Baku\'s 700 m waterfront straight and tight Castle switchbacks.',
      feat: ['Imola × Baku', 'Tosa hairpin', 'Castle switchbacks', 'Floodlights'],
      ctrl: [[-60,0], [100,0], [280,0], [345,0], [405,16], [445,68], [502,108], [568,78], [628,108], [668,168], [662,238], [608,282], [538,272], [472,250], [410,282], [395,350], [442,405], [505,442], [505,512], [442,560], [368,558], [308,508], [242,508], [160,540], [55,548], [-55,548], [-165,548], [-275,540], [-352,502], [-385,438], [-352,375], [-282,352], [-220,315], [-222,250], [-282,215], [-355,200], [-392,145], [-380,80], [-330,28], [-255,4], [-185,0], [-150,0], [-105,0]],
      hills: [[640, 210, -7, 85, 80], [470, 440, 15, 95, 95], [-320, 340, 13, 95, 95], [820, 240, 24, 130, 140], [140, 820, 22, 180, 95], [-620, 280, 24, 120, 130], [200, -320, 18, 150, 90]], near: 3,
      humps: [[960, 1.1, 30]],
      stands: [[205, -1], [790, -1], [1390, -1]],
      
      paddy: { a: 0, b: 0, keep: 0 },
      env: { horizon: 0, valley: [], sea: { z: -98, y: -4.5, boats: 26 }, city: { lit: 0.44, count: 210, street: 0.55, screens: 0.25 }, lamps: 34, palms: true, avenue: 'palm', verge: [['palm', 0.4], ['bush', 0.6]], woods: 0.3 },
      trees: { k: 0.9, avenue: 0.3, grove: 0.5, stand: 0.65, singles: 115 },
      look: { sun: [-0.84, 0.16, 0.52], sunCol: 0xff9858, sunI: 2.55, hemi: [0x8e92c2, 0x3d2e2c, 0.48], fog: { col: 0xd4a08e, near: 260, far: 2800 }, exposure: 1.1, vig: 0.48, grade: 0.96,
        sky: { mid: [0.32, 0.3, 0.58], zen: [0.04, 0.06, 0.28], glow: [1.0, 0.38, 0.18], glow2: [1.0, 0.6, 0.3], glowK: 1.35, cloud: [0.45, 0.84, 0.85], cloudDark: [0.34, 0.25, 0.42], cloudLit: [1.68, 0.76, 0.44] } },
      terrain: { tint: [1.06, 0.94, 0.8], slopeCol: [0.64, 0.54, 0.44], snow: 320 },
    },
    {
      id: 'redbullgilles', ref: 51.6, name: 'Spielberg Montreal', tag: 'Red Bull Ring × Montreal / Alpine afternoon',
      desc: 'Red Bull Ring\'s steep +34 m alpine climb to the Turn 3 hilltop hairpin fused with Montreal\'s Casino S-chicanes, Épingle hairpin, and Wall-of-Champions final flick.',
      feat: ['Red Bull × Montreal', '+34 m Alpine climb', '2 hairpins', 'Wall of Champions'],
      ctrl: [[-60,0], [100,0], [280,0], [345,0], [405,18], [445,68], [458,155], [472,255], [485,365], [475,435], [425,478], [358,470], [315,418], [292,348], [242,302], [175,305], [122,358], [72,412], [8,432], [-65,435], [-132,475], [-205,478], [-258,432], [-258,365], [-212,322], [-252,265], [-318,255], [-380,222], [-408,160], [-385,98], [-328,68], [-288,42], [-265,12], [-212,0], [-180,0], [-150,0], [-105,0]],
      hills: [[465, 425, 34, 130, 125], [-160, 425, 16, 120, 95], [700, 320, 36, 140, 145], [140, 780, 34, 180, 110], [-580, 260, 28, 125, 130], [200, -320, 22, 150, 95]], near: 2,
      humps: [[640, 1.35, 34]],
      stands: [[195, -1], [460, -1], [1110, -1]],
      paddy: { a: 0, b: 0, keep: 0 },
      env: { valley: ['village', 'rocks', 'birds'], sea: { z: -100, y: -4, boats: 9, lighthouse: false }, mix: { grove: [['oak', 0.4], ['spruce', 0.5], ['bush', 0.1]], stand: [['spruce', 0.94], ['bush', 0.06]], mixed: [['spruce', 0.75], ['oak', 0.15], ['bush', 0.1]] }, verge: [['spruce', 0.3], ['bush', 0.7]] },
      trees: { k: 1.65, avenue: 0.08, grove: 0.25, stand: 0.9, singles: 230 },
      look: { sun: [0.52, 0.62, -0.58], sunCol: 0xfff3dc, sunI: 3.15, hemi: [0xb9d8f8, 0x364a32, 0.58], fog: { col: 0xcbdce8, near: 360, far: 3400 }, exposure: 0.99, vig: 0.35, grade: 0.62,
        sky: { mid: [0.2, 0.48, 0.88], zen: [0.02, 0.13, 0.5], glow: [0.8, 0.66, 0.4], glow2: [0.95, 0.84, 0.58], glowK: 0.8, cloud: [0.5, 0.86, 0.78], cloudDark: [0.64, 0.7, 0.8], cloudLit: [1.58, 1.52, 1.44] } },
      terrain: { tint: [0.92, 1.06, 0.86], slopeCol: [0.58, 0.58, 0.56], snow: 225 },
    },
    {
      id: 'neon', ref: 70.2, name: 'Neon City', tag: 'Street circuit / floodlit night',
      desc: 'Ninety-degree corners between lit towers, walls on both sides and a kilometre flat out down the harbour boulevard into the tightest braking zone on the calendar.',
      feat: ['Night race', 'Street walls', 'Long boulevard', '90 degree turns'],
      ctrl: [[-60,0], [100,0], [280,0], [346.5,0], [413,0], [421.5,2.3], [427.7,8.5], [430,17], [430,64.5], [430,112], [432.4,121], [439,127.6], [448,130], [509,130], [570,130], [577.7,131.5], [584.1,135.9], [588.5,142.3], [590,150], [590,226.7], [590,303.3], [590,380], [588.5,387.7], [584.1,394.1], [577.7,398.5], [570,400], [485.7,400], [401.3,400], [317,400], [308.5,397.7], [302.3,391.5], [300,383], [300,325], [300,267], [297.7,258.5], [291.5,252.3], [283,250], [210,250], [137,250], [128.5,252.3], [122.3,258.5], [120,267], [120,331.7], [120,396.3], [120,461], [117.5,470.5], [110.5,477.5], [101,480], [15.4,480], [-70.2,480], [-79.6,481.3], [-88.3,485.2], [-141.7,518.8], [-150.4,522.7], [-159.8,524], [-232.5,524], [-305.3,524], [-378,524], [-386.4,522.3], [-393.6,517.6], [-398.3,510.4], [-400,502], [-400,423.7], [-400,345.3], [-400,267], [-397.7,258.5], [-391.5,252.3], [-383,250], [-315,250], [-247,250], [-238.5,247.7], [-232.3,241.5], [-230,233], [-230,165.3], [-230,97.7], [-230,30], [-228.5,20.7], [-224.3,12.4], [-217.6,5.7], [-209.3,1.5], [-200,0], [-130,0]],
      hills: [[250, 420, 5, 160, 110], [-300, 380, -3, 120, 90]], near: 2, humps: [],
      stands: [[215, -1]],
      paddy: { a: 0, b: 0, keep: 0 }, trees: { k: 0.4, avenue: 1, grove: 0, stand: 0, singles: 0 },
      terrain: { tint: [0.8, 0.82, 0.88], slopeCol: [0.6, 0.6, 0.6], hills: 0.12, snow: 9999 },
      env: { ground: 'paving', horizon: 0, valley: [], flora: false, woods: 0, dust: [0.42, 0.42, 0.42], city: { lit: 0.56, count: 300, screens: 0.4 }, lamps: 30 },
      look: { night: true, flare: 0, sun: [-0.35, 0.86, -0.38], sunCol: 0xdfe8ff, sunI: 1.15, hemi: [0x8fa2d8, 0x5a4a3c, 0.5], fog: { col: 0x1b1d33, near: 160, far: 2300 }, exposure: 1.18, vig: 0.42, grade: 0.35,
        sky: { mid: [0.022, 0.03, 0.075], zen: [0.004, 0.007, 0.024], glow: [0.02, 0.025, 0.04], glow2: [0.05, 0.06, 0.09], glowK: 0.6, cloud: [0.5, 0.92, 0.7], cloudDark: [0.05, 0.045, 0.075], cloudLit: [0.1, 0.1, 0.15], stars: 0.8, disc: 0.35 } },
    },
    {
      id: 'mesa', ref: 77.3, name: 'Red Mesa', tag: 'Desert canyon / hard sun',
      desc: 'Flat out across the desert floor, then hard on the brakes: five tight hairpins between sandstone buttes, joined by long fast sweeps, with sand on the asphalt wherever you run wide.',
      feat: ['Heavy braking', 'Rock buttes', 'Sandy edges', 'Crests'],
      ctrl: [[-60,0], [100,0], [280,0], [368.1,0], [456.1,0], [544.2,0], [552.8,2], [559.8,7.4], [563.7,15.4], [582,92.4], [600.3,169.4], [601.8,178.4], [601.8,187.5], [600.5,196.5], [597.8,205.2], [593.8,213.4], [588.7,220.9], [582.4,227.6], [575.2,233.2], [512.2,275.2], [449.2,317.2], [443.6,323.1], [441.2,330.8], [442.4,338.8], [447.1,345.5], [507.6,400.5], [568.1,455.6], [628.7,510.6], [633.5,517], [635.8,524.7], [635.1,532.8], [631.6,540], [625.7,545.5], [571.7,579.8], [517.7,614.2], [463.7,648.6], [455.3,652.8], [446.2,655.2], [436.9,655.7], [427.6,654.3], [418.8,651.1], [410.8,646.2], [404,639.7], [356.9,584.7], [309.7,529.6], [262.5,474.6], [256.5,469.9], [249.3,467.7], [241.7,468.4], [234.9,471.9], [164.6,527.5], [94.2,583], [86.4,588.2], [77.8,592.2], [68.8,594.7], [59.4,595.9], [50,595.5], [40.8,593.7], [32,590.4], [23.7,585.8], [-39.6,543.6], [-102.9,501.4], [-110.7,496.7], [-119.1,492.9], [-127.8,489.9], [-136.7,487.8], [-145.8,486.6], [-155,486.3], [-164.2,487], [-173.2,488.7], [-182.1,491.2], [-190.6,494.6], [-198.7,498.9], [-261.3,536.1], [-324,573.3], [-386.6,610.5], [-449.2,647.7], [-457.1,650.1], [-465.3,648.8], [-472,643.9], [-475.9,636.5], [-493.4,566.4], [-511,496.2], [-528.5,426], [-530,417.2], [-530.2,408.3], [-529.1,399.5], [-526.7,390.9], [-523,382.8], [-518.2,375.3], [-512.3,368.6], [-505.5,362.9], [-497.9,358.2], [-429.8,322.8], [-361.7,287.5], [-293.5,252.2], [-287,246.5], [-283.9,238.3], [-285,229.7], [-290,222.6], [-338.2,180.8], [-386.4,138.9], [-434.6,97.1], [-440.2,89.9], [-442.7,81.2], [-441.9,72.2], [-437.7,64.1], [-430.8,58.2], [-386.2,32.4], [-341.6,6.7], [-333.7,3], [-325.3,0.8], [-316.6,0], [-188.3,0]],
      hills: [[560, 380, 15, 120, 120], [250, 540, -5, 110, 80], [-420, 380, 13, 110, 120], [60, 560, 7, 90, 70], [-520, -180, 18, 120, 110], [760, 60, 16, 110, 120], [200, -300, 14, 170, 80], [-300, 760, 16, 150, 70]], near: 4, humps: [[1202, 1.2, 34]],
      stands: [[210, -1]],
      paddy: { a: 0, b: 0, keep: 0 }, trees: { k: 0.5, avenue: 0, grove: 1, stand: 1, singles: 90 },
      terrain: { tint: [0.92, 0.55, 0.37], slopeCol: [0.86, 0.42, 0.24], rock: [0.8, 0.36, 0.2], alp: [0.78, 0.37, 0.22], hills: 0.75, snow: 9999 },
      env: { ground: 'sand', horizon: 0, valley: ['rocks', 'birds'], rock: 0x9c5a3c, dust: [0.66, 0.4, 0.25], mesas: 34, cacti: 260, drift: [0.44, 0.2, 0.105], woods: 0.12, flora: { dens: 0.22, flowers: 0, tint: [1.25, 0.92, 0.62] },
        mix: { grove: [['bush', 1]], stand: [['bush', 1]], mixed: [['bush', 1]] }, verge: [['bush', 1]], treeHSL: { bush: [[0.12, 0.2], [0.16, 0.3], [0.5, 0.78]] } },
      look: { sun: [-0.6, 0.55, -0.58], sunCol: 0xffe2bc, sunI: 3.1, hemi: [0xbcd4f2, 0x9a6240, 0.62], fog: { col: 0xe0bf9f, near: 420, far: 4200 }, exposure: 0.92, vig: 0.4, grade: 0.55,
        sky: { mid: [0.26, 0.48, 0.82], zen: [0.03, 0.14, 0.46], glow: [0.9, 0.6, 0.36], glow2: [1.0, 0.8, 0.55], glowK: 0.8, cloud: [0.6, 0.95, 0.5], cloudDark: [0.8, 0.7, 0.64], cloudLit: [1.5, 1.38, 1.25] } },
    },
    {
      id: 'frost', ref: 70.2, name: 'Frostfell', tag: 'Snow forest / winter morning',
      desc: 'Snowbanks, dark spruce and a frozen lake in the middle of the lap. Two heavy hairpins, a climb through the trees and a long run home past the cabins.',
      feat: ['Snow', 'Frozen lake', 'Forest climb', 'Low sun'],
      ctrl: [[-60,0], [100,0], [280,0], [340.8,0], [401.5,0], [462.3,0], [469.6,1.5], [475.7,5.6], [479.8,11.8], [506.8,77.3], [533.8,142.8], [536.3,151.1], [537.2,159.7], [536.4,168.4], [534,176.7], [530,184.4], [524.6,191.2], [478.6,239], [432.7,286.8], [428.3,294.9], [428.8,304.1], [434,311.7], [484,353.3], [533.9,394.9], [583.8,436.5], [589.3,443.1], [592.2,451.2], [592,459.8], [588.8,467.8], [555.8,519.9], [522.9,572], [490,624.2], [484.6,630.4], [477.7,634.8], [469.8,637], [461.5,636.8], [375.4,621.8], [289.3,606.8], [280.2,604.8], [271.3,601.7], [262.8,597.8], [254.7,593], [247.2,587.3], [240.3,581], [234.1,573.9], [228.7,566.2], [183.2,494.3], [137.8,422.4], [132,416.5], [124.3,413.7], [116,414.4], [37.9,439.1], [-40.2,463.7], [-49.1,467.6], [-56.9,473.4], [-63.4,480.7], [-68.1,489.2], [-101.2,567.8], [-134.2,646.3], [-139.1,653.1], [-146.3,657.2], [-154.6,657.7], [-229,646.3], [-303.3,634.9], [-377.6,623.4], [-385.4,621.3], [-392.5,617.5], [-398.6,612.3], [-403.4,605.7], [-406.6,598.3], [-431.8,515.5], [-457,432.7], [-459.1,423.3], [-459.6,413.7], [-458.6,404.2], [-456.1,395], [-452.2,386.2], [-446.9,378.2], [-440.4,371.2], [-432.9,365.3], [-381.2,330.8], [-329.5,296.3], [-277.8,261.9], [-271.7,254.3], [-271.2,244.5], [-276.5,236.3], [-323.3,197.2], [-370.2,158.2], [-417.1,119.1], [-422.8,112.4], [-425.9,104.1], [-426.1,95.3], [-423.3,86.9], [-417.9,79.9], [-380.4,45.8], [-342.9,11.7], [-336.3,6.7], [-328.8,3], [-320.9,0.8], [-312.6,0], [-186.3,0]],
      hills: [[540, 460, 19, 110, 110], [430, 250, -5, 80, 80], [-420, 480, 14, 110, 120], [-300, 210, -3, 80, 70], [740, 160, 26, 110, 140], [-620, 160, 24, 90, 130], [120, 790, 28, 200, 80], [200, -300, 22, 170, 90]], near: 4, humps: [],
      stands: [[205, -1]],
      paddy: { a: 0, b: 0, keep: 0 }, trees: { k: 1.7, avenue: 0, grove: 0.1, stand: 0.95, singles: 230 },
      terrain: { tint: [1.0, 1.02, 1.05], slopeCol: [0.8, 0.84, 0.9], rock: [0.46, 0.47, 0.5], alp: [0.72, 0.77, 0.86], hills: 1.15, snow: 170 },
      env: { ground: 'snow', valley: ['village', 'rocks', 'birds'], rock: 0x6c7078, dust: [0.92, 0.95, 1.0], lakes: [[110, 205, 150, 88, 'ice']], drift: [0.86, 0.9, 0.96], snowfall: 1, snowTrees: 0.92, flora: { dens: 0.1, flowers: 0, tint: [1.3, 0.95, 0.7] },
        house: { walls: [[0.5, 0.3, 0.2], [0.62, 0.38, 0.24], [0.42, 0.28, 0.2], [0.7, 0.2, 0.16]], roofs: [[1.15, 1.2, 1.28], [1.1, 1.16, 1.25]] },
        mix: { grove: [['spruce', 0.9], ['bush', 0.1]], stand: [['spruce', 0.94], ['bush', 0.06]], mixed: [['spruce', 0.86], ['bush', 0.14]] }, verge: [['spruce', 0.5], ['bush', 0.5]] },
      look: { sun: [0.62, 0.27, -0.72], sunCol: 0xffdcb4, sunI: 2.5, hemi: [0xb4ccf0, 0x8fa0b8, 0.62], fog: { col: 0xc9d5e4, near: 220, far: 2400 }, exposure: 0.92, vig: 0.4, grade: 0.35,
        sky: { mid: [0.36, 0.52, 0.78], zen: [0.07, 0.18, 0.44], glow: [1.0, 0.66, 0.4], glow2: [1.0, 0.82, 0.6], glowK: 0.9, cloud: [0.44, 0.84, 0.86], cloudDark: [0.62, 0.68, 0.78], cloudLit: [1.5, 1.36, 1.24] } },
    },
    {
      id: 'azure', ref: 64.6, name: 'Azure Bay', tag: 'Harbour coast / bright morning',
      desc: 'Out along the marina, up through the terraces and into a pillared gallery above the sea. Yachts on the left, palms on the right, and very little room at the harbour hairpin.',
      feat: ['Sea front', 'Tunnel', 'Harbour', 'Palms'],
      ctrl: [[-60,0], [100,0], [280,0], [369.5,0], [378.1,1.4], [385.6,5.6], [391.4,11.9], [394.8,19.9], [408.5,76.2], [422.1,132.6], [425.4,141.7], [430.4,150], [436.9,157.2], [444.8,162.9], [453.7,166.8], [463.1,168.9], [536.4,177.7], [609.6,186.4], [617.8,188.4], [625.3,192.2], [631.8,197.6], [636.7,204.5], [640,212.2], [641.3,220.6], [645,305.9], [648.7,391.2], [647.6,399.5], [643.8,406.9], [637.6,412.6], [629.8,415.7], [621.5,416], [554.7,406.8], [487.9,397.5], [478.3,398.5], [470.2,404], [465.7,412.6], [450.2,476.8], [434.6,540.9], [431.4,548.8], [425.9,555.4], [418.7,559.9], [410.5,562.2], [350.7,568.8], [290.8,575.5], [282,575.7], [273.3,574.6], [264.8,572.1], [256.9,568.2], [249.7,563.2], [243.4,557], [238.1,550], [234.1,542.1], [205.6,474.5], [177.1,406.9], [172.9,400.1], [166.9,394.9], [159.6,391.8], [151.7,391], [82.6,394.9], [13.5,398.7], [5.4,400.1], [-2.1,403.5], [-8.6,408.5], [-13.6,415], [-17,422.5], [-34.8,479.4], [-52.6,536.2], [-56.1,543.9], [-61.6,550.3], [-68.5,555.1], [-76.5,558], [-84.9,558.6], [-155.9,554.7], [-226.8,550.7], [-297.8,546.8], [-307,545.3], [-315.7,542], [-323.5,536.9], [-330.1,530.4], [-335.2,522.6], [-338.7,514], [-362,430.4], [-385.3,346.9], [-386.1,339.4], [-384.6,332], [-380.9,325.5], [-375.4,320.4], [-305.8,274.7], [-236.2,229], [-230,222.5], [-227.3,213.9], [-228.6,205.1], [-233.6,197.6], [-288.2,146.5], [-342.8,95.4], [-348.9,88], [-352.8,79.2], [-354.2,69.7], [-353.1,60.2], [-349.5,51.3], [-343.7,43.7], [-312.3,12.3], [-305.9,7.1], [-298.7,3.2], [-290.8,0.8], [-282.6,0], [-171.3,0]],
      hills: [[250, 500, 20, 130, 90], [520, 300, 7, 80, 80], [-240, 470, 16, 110, 100], [-560, 300, 30, 110, 150], [-20, 760, 34, 220, 90], [500, 780, 30, 150, 80]], near: 3, humps: [],
      stands: [[210, -1]],
      paddy: { a: 0, b: 0, keep: 0 }, trees: { k: 1.0, avenue: 0.45, grove: 0.8, stand: 0.9, singles: 130 },
      terrain: { tint: [1.12, 1.0, 0.8], slopeCol: [0.98, 0.88, 0.72], rock: [0.86, 0.8, 0.7], hills: 0.9, snow: 9999 },
      env: { horizon: 0, valley: ['rocks', 'birds'], rock: 0xa89a84, city: { lit: 0.12, count: 210, town: [270, 330, 330], street: 0.16 }, sea: { z: -98, x: 735, y: -5 }, tunnel: [[0.258, 0.302, -1]], palms: true, avenue: 'palm', verge: [['palm', 0.35], ['bush', 0.65]],
        mix: { grove: [['palm', 0.5], ['oak', 0.15], ['bush', 0.35]], stand: [['poplar', 0.35], ['oak', 0.35], ['bush', 0.3]], mixed: [['palm', 0.25], ['oak', 0.35], ['poplar', 0.1], ['bush', 0.3]] },
        house: { walls: [[1.0, 0.97, 0.92], [1.0, 0.86, 0.66], [0.98, 0.76, 0.62], [0.98, 0.93, 0.8]], roofs: [[0.86, 0.42, 0.26], [0.8, 0.36, 0.22], [0.9, 0.5, 0.32]] }, treeHSL: { poplar: [[0.27, 0.33], [0.24, 0.36], [0.34, 0.5]] } },
      look: { sun: [0.5, 0.6, -0.62], sunCol: 0xfff1da, sunI: 3.3, hemi: [0xc2dcff, 0x7a6a50, 0.62], fog: { col: 0xcfe0ee, near: 500, far: 4600 }, exposure: 0.95, vig: 0.34, grade: 0.5,
        sky: { mid: [0.2, 0.5, 0.9], zen: [0.02, 0.15, 0.54], glow: [0.8, 0.66, 0.42], glow2: [0.95, 0.86, 0.62], glowK: 0.8, cloud: [0.56, 0.92, 0.7], cloudDark: [0.7, 0.76, 0.86], cloudLit: [1.55, 1.5, 1.42] } },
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
  #circuits{justify-content:flex-start;overflow-y:auto} #circuits>*{flex-shrink:0} #circuits>:first-child{margin-top:auto} #circuits>:last-child{margin-bottom:auto}   /* centred when it fits, scrolls from the first card when it does not */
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
