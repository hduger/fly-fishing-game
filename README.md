# Dead Drift

A stream fly fishing game for the browser. TypeScript, three.js and Vite, with every texture, fish, tree and sound generated in code.

Play it at https://hduger.github.io/fly-fishing-game/. Every push to `main` is tested, built and published there.

```bash
npm install
npm run dev      # http://localhost:5210
npm run build    # static site in dist/
npm test         # mending, casting rhythm, wading, nymphs and attacks
```

## How to play

| Action | Desktop | Touch |
| --- | --- | --- |
| Back cast, then forward cast | hold the mouse (or Space), then release | hold, then release |
| False cast to reach further | press again as the line straightens | same |
| Lay the line down | do nothing | same |
| Mend upstream / downstream | hold A / D, release in the green | Mend up / Mend down |
| Feed / strip line | W / S | Feed / Strip |
| Reel in, so you can move | R | Reel in |
| Wade out / back, upstream / downstream | W / S, A / D with the line in | Wade out / Back, Upstream / Downstream |
| Set the hook, then reel | click, then hold | same |
| See the current | V | Read water |
| Change fly | 1 to 4 | tap a fly |
| Dry flies or nymphs | T | Dry flies / Nymphs |
| Fish the nymph shallower / deeper | Q / E | minus / plus |
| Shoot whatever is on top of you | the key on screen: F, G, X or C | tap that letter |

Release each stroke when the line has straightened: more line out means a longer wait. When a hooked trout runs or jumps, let go.

Wade to get a better angle across the currents. Tap to take short, quiet steps; hold to stride, which is faster but pushes waves that trout feel and can cost you your footing in heavy water. Trout face upstream, so come up from behind them. Broken water hides you.

### Fishing a nymph

The biggest trout in each river hold near the bottom and never rise. Watch for the flash of a flank as they turn to feed, then send a weighted nymph down to them.

- Cast 3 or 4 metres upstream, so it has time to sink.
- Get it into the lower half of the water, which is the green part of the gauge. If it keeps snagging, fish shallower.
- Mend as usual. Drag on the indicator lifts the nymph.
- When the indicator dips, set the hook at once. A small bob is the nymph ticking the bottom; a trout pulls it under.

### Bears and mountain lions

Every few minutes, at random, one of them comes for you. You hear brush move and a growl behind you, then it knocks you flat. A key appears, and you have 1.5 seconds to press it and shoot.

- The key is different each time. Pressing one of the other three wastes the shot; any other key is ignored.
- If you miss, you wake up back on the bank. Your journal is never touched.
- While developing (`npm run dev`), Shift+B sends for a bear and Shift+L for a mountain lion.
- They leave you alone for the first 80 seconds, while you are fighting or landing a trout, and while the journal is open.

### On slow computers

The game watches its own frame rate and trades detail for speed: resolution first, then reflections, shadows, grass and distant trees. It has four levels (`LEVELS` in `src/render/scaler.ts`) and settles within a few seconds. If a browser is not using its graphics chip at all, the menu says so, because turning on hardware acceleration helps more than anything the game can do.

## Where things live

- `src/game/line.ts`: fly line physics. Drag comes from the current pulling on each part of the line.
- `src/game/game.ts`: casting, drift, fight and camera
- `src/game/nymph.ts`: how a weighted nymph sinks, drifts, ticks and snags under its indicator
- `src/game/wade.ts`: footing, depth, the noise you make, and how far off trout notice you
- `src/game/attack.ts`: when an animal attacks, the keys and the timing. `ambush.ts` stages it.
- `src/beasts/`: the bear and the mountain lion, sculpted from soft shapes, with a skeleton and fur
- `src/ui/throat.ts`: their growls and roars, worked out from how a throat makes sound
- `src/world/beats.ts`: the three stretches of river (currents, rocks, light, where trout hold)
- `src/fish/`: trout anatomy, skin painting and behaviour
- `src/render/`: water shader and image pipeline

In dev builds `window.dd` steps the game by hand, which is useful for debugging.
