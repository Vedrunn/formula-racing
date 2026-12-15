# Formula Racing

An arcade single-seater racing game that runs in the browser (Three.js, no build step).

**Play:** https://vedrunn.github.io/formula-racing/

- Four circuits: Amber Valley, Cloudline Pass, Thunder Oval, Dusk Crossing
- Race up to 9 AI rivals at five levels (Rookie, Amateur, Pro, Elite, Legend), or practise alone
- F1 race rules: points 25-18-15-12-10-8-6-4-2-1, soft / medium / hard tyres with the two-compound rule (races of 5+ laps), AI pit stops and strategies, sector times (purple / green / yellow), track limits (lap deleted, black-and-white flag, 5 s penalties), blue flags, a battery with Boost and 2026-style Overtake Mode (within 1 s at the line)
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
| Q | Graphics quality |

Pit lane is to the right of the start straight: stop in box 5 for fresh tyres.

## Run locally

```
node serve.mjs
```

then open http://localhost:5173
