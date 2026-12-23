# Dead Drift

A stream fly fishing game for the browser. TypeScript, three.js and Vite, with every texture, fish, tree and sound generated in code.

```bash
npm install
npm run dev      # http://localhost:5210
npm run build    # static site in dist/
npm test         # mending, casting rhythm and wading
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

Release each stroke when the line has straightened: more line out means a longer wait. When a hooked trout runs or jumps, let go.

Wade to get a better angle across the currents. Tap to take short, quiet steps; hold to stride, which is faster but pushes waves that trout feel and can cost you your footing in heavy water. Trout face upstream, so come up from behind them. Broken water hides you.

## Where things live

- `src/game/line.ts`: fly line physics. Drag comes from the current pulling on each part of the line.
- `src/game/game.ts`: casting, drift, fight and camera
- `src/game/wade.ts`: footing, depth, the noise you make, and how far off trout notice you
- `src/world/beats.ts`: the three stretches of river (currents, rocks, light, where trout hold)
- `src/fish/`: trout anatomy, skin painting and behaviour
- `src/render/`: water shader and image pipeline

In dev builds `window.dd` steps the game by hand, which is useful for debugging.
