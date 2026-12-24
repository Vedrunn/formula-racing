# Formula Racing

An arcade single-seater racing game that runs in the browser (Three.js, no build step).

**Play:** https://vedrunn.github.io/formula-racing/

- Fourteen circuits in very different places:

| Circuit | Setting |
| --- | --- |
| Amber Valley | Rice valley, golden hour |
| Cloudline Pass | Mountain switchbacks, sunrise |
| Thunder Oval | Banked oval, high noon |
| Dusk Crossing | Figure-eight flyover, dusk |
| Ardennes Monza | Forest, crisp morning |
| Suzuka Harbor | Harbour town by the sea |
| Austin Interlagos | Dry hills, golden sunset |
| Silverstone Zandvoort | North Sea coast, banked corners |
| Imola Baku | Waterfront city, twilight |
| Spielberg Montreal | Alpine climb by the water |
| Neon City | Street circuit, floodlit night |
| Red Mesa | Desert hairpins between sandstone buttes |
| Frostfell | Snow forest with a frozen lake |
| Azure Bay | Harbour coast with a tunnel above the sea |

- Race up to 9 AI rivals at five levels (Rookie, Amateur, Pro, Elite, Legend), or practise alone
- F1 race rules: points 25-18-15-12-10-8-6-4-2-1, soft / medium / hard tyres with the two-compound rule (races of 5+ laps), AI pit stops and strategies, sector times (purple / green / yellow), forgiving track limits (the whole car must be clear of the white line and the kerb for 0.8 s; that deletes the lap; 4 warnings, then a black-and-white flag and 3 s penalties), blue flags, a battery with Boost and 2026-style Overtake Mode (within 1 s at the line)
- Nine rivals with their own driving styles: they plan a pass and commit to a side, defend once per straight, leave room side by side, make mistakes, and cope differently with rain and worn tyres
- Dry or wet: less grip, spray from the cars ahead, slower rivals
- Garage with liveries, pit stops, open field mode

## Controls

| Key | Action |
| --- | --- |
| W / S | Throttle, brake, reverse |
| A / D | Steer |
| Space | Handbrake, slide it |
| Shift | Boost: battery power (charges under braking) |
| 1 / 2 / 3 | Next tyres in the pit: soft, medium, hard |
| I | Timing tower: gap to leader / interval |
| C | Camera |
| Esc / P | Pause menu: settings, restart, quit |
| R | Recover onto the track (in a race) |
| T | Choose the circuit |
| G | Garage: stats and livery |
| F | Open field: runway, ramps, boost |
| Q | Graphics quality: ULTRA, HIGH, MEDIUM, LOW (the game picks one by itself until you press this) |
| L | Racing line on / off (pale = flat out, yellow = lift, red = brake; it follows your speed: the faster you are for the corner ahead, the earlier and the redder it gets) |
| H | Driving aids: off / low / high (steering help and auto-braking, and they move over for other cars; hold the throttle on high for a clean, steady lap; assisted laps never count as records) |

Pit lane is to the right of the start straight: stop in box 5 for fresh tyres.

## Phones and tablets

Play in landscape. Touch devices get on-screen controls: drag in the left half to steer (analog), GAS / BRAKE / BOOST / DRIFT on the right, and menu / camera / back-on-track / full-screen buttons top left. In the pit lane, tap S / M / H to choose the next tyres. The race setup is a step-by-step wizard instead of one big panel.

Phones default to driving aids ON (high); the race setup has an ASSISTED / NOT ASSISTED step and the pause menu has the off / low / high choice. The racing line is on for everyone (button on phones, `L` on desktop).

Phones start in a lighter profile (smaller textures and shadows, no MSAA, fewer rivals built up front, open field built on first use). If a browser ever kills the page while loading, the next load starts in an even lighter profile automatically. URL switches: `?lite` / `?lite=2` force the light profiles, `?full` forces the desktop one, `?touch` shows the touch controls on a desktop (for testing).

## Graphics and speed

The game draws only what is in front of the camera, and skips scenery, trees and cars hidden behind something else (`src/cull.js`). Still scenery is joined into a few big pieces at load (`src/batch.js`). The quality level is chosen from a short measurement at load and then follows the graphics card; pressing `Q` puts you in charge. `?q=ultra`, `?q=high`, `?q=medium` or `?q=low` locks a level from the address bar. On a fast screen (above 80 Hz) the automatic choice favours smoothness over detail.

Once the big ground pictures are on the graphics card their originals are freed, so a new one must be marked with `once()` only if it is never painted again. Panels over the running game use a plain dark background, because a blurred one costs time in every frame.

## Run locally

```
node serve.mjs
```

then open http://localhost:5173
