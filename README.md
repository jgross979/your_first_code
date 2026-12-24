# Cosmic Zoom

An interactive, zoomable universe in the browser. Start at a spinning Earth and scroll in —
satellite and street-map tiles stream onto the globe, so you can dive in one continuous zoom
from orbit to street level. Scroll out to see the whole solar system — every planet, its major
moons, the asteroid and Kuiper belts — and keep going until the Sun is just one star among its
neighbours. Zoom into any planet, moon or star and an info panel teaches you about it.

* **Zoom ladder** (left edge) — shows where you are on the scale from a street to the nearest
  stars; click any rung to jump there.
* **"Right now" facts** — computed live from the simulation clock: where the Sun is overhead,
  the season, the Moon's phase, how far each planet is and how long its light takes, where to
  look for it in tonight's sky. Change the date and they change.
* **Guided tours** (▶ Tours) — a tour of the planets, why we have seasons, how far the nearest
  star is, ocean worlds, and a dive from orbit to famous places.
* **Shareable links** (🔗 Share) — the URL always describes the current view (place, altitude,
  optionally date/time, tour step), so any view can be bookmarked or sent.

## Run it

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # static site in dist/
```

The included GitHub Actions workflow (`.github/workflows/deploy.yml`) publishes `dist/` to
GitHub Pages on every push to `master` (or `main`) (enable Pages → "GitHub Actions" in the repo settings).

## Controls

| Action | Mouse / keyboard | Touch |
| --- | --- | --- |
| Spin / orbit | drag | one-finger drag |
| Zoom | scroll wheel, `+` / `-` | pinch |
| Zoom *into* something | scroll with the pointer on it | tap it |
| Fly to anything | click a name, or ☰ Explore | tap |
| Zoom out one level | `Esc`, or the breadcrumb at the top | breadcrumb |
| Time speed | bottom bar, `[` / `]`, `Space` to pause | bottom bar |
| Jump to a scale | zoom ladder on the left | zoom ladder |
| Tour: next / back / exit | `→` / `←` / `Esc`, or the caption buttons | caption buttons |

## What's real

* **Positions and lighting.** The clock starts at the current date. Planets are placed by
  their real mean orbital longitudes, Earth's rotation uses sidereal time, and the Sun lights
  everything from the right direction — so day and night on the globe match reality.
* **Sizes** of planets and moons relative to each other are true (the Sun is shrunk).
* **Distances are compressed** (otherwise everything would be an invisible dot). Orbits use
  `40 + 150·AU^0.7` scene units; moons are spaced by the square root of their real distance;
  stars use `6000 + 4000·light-years`. Star *directions* are real (RA/Dec).
* **Altitude readouts and facts** in the panels are real values. "Right now" facts use the
  real (uncompressed) geometry with circular orbits, so they are approximate — typically within
  a few degrees, more for Mercury and Mars, whose orbits are noticeably oval.

Earth imagery is NASA Blue Marble / Black Marble (public domain, via the MIT-licensed
`three-globe` examples). Other bodies are procedurally generated in a web worker.
Map tiles: Esri World Imagery (+ Esri boundaries & places labels) and OpenStreetMap — please
respect their usage policies if you deploy this somewhere busy.

## How it's built (and how to extend it)

```
src/
  data/            ← plain data: bodies, facts, info text, stars, map tile sources
    solarSystem.js   Sun, planets, moons + all the info-panel content
    stars.js         nearby stars + the "Solar Neighbourhood" region
    mapLayers.js     tiled surface maps (satellite / streets)
    tours.js         guided tours — plain data, one object per tour
  scales/          ← one module per zoom scale, registered in scales/index.js
    solarSystemScale.js
    stellarNeighborhoodScale.js
  scene/           ← Three.js building blocks
    Body.js          a focusable body (mesh, orbit, label, marker) / Region
    Universe.js      builds all scales and links them into one hierarchy
    TextureFactory.js + workers/textureWorker.js   procedural textures
    earthMaterials.js  day/night Earth shader (view-space, precise at street level) + atmosphere
    TileLayer.js     streams Web-Mercator map tiles onto a globe as a quadtree
  core/
    App.js           render loop, picking, scale transitions, tours/ladder/share wiring
    CameraRig.js     focus-based orbit camera: exponential zoom, arcing fly-to, north-up near ground
    liveFacts.js     "Right now" facts computed from the simulation
    Permalink.js     view ⇄ URL hash
  ui/              ← breadcrumb, time bar, navigator, info panel, zoom ladder, tour player
```

### Street-level precision

Going from light-years to metres in one scene needs some care with 32-bit floats on the GPU:
shaders light in camera (view) space, each map tile is a small mesh positioned at its own
centre, the depth buffer is logarithmic, and tiles float a few metres above the globe so the
two never fight. The camera's near plane and drag speed scale with altitude.

### The zoom hierarchy

Everything the camera can centre on is a **focusable**: a body (star, planet, moon) or an
abstract **region** (`solar-system`, `local-neighborhood`). Each one has a `focusParent`.
Zooming out past a focusable's `zoomOutLimit` hands the camera to its parent; regions have a
`zoomInTarget` that takes over when you zoom all the way in. Scrolling with the pointer on a
body flies to it.

```
Solar Neighbourhood ─┬─ Solar System ─┬─ Sun
                     │                ├─ Earth ─ Moon        (map tiles near the surface)
                     │                ├─ Jupiter ─ Io, Europa, …
                     │                └─ …
                     └─ Proxima Centauri, Sirius, Vega, …
```

### Recipes

* **Add a moon / fact / section** – edit `src/data/solarSystem.js`. The info panel renders
  `info.subtitle`, `summary`, `facts`, `sections` and `funFacts` automatically.
* **Use a real texture for a body** – replace its `appearance` with a new style, or load an
  image the way `Body.#loadEarth` does.
* **Add a new procedural look** – add a function to `STYLES` in `workers/textureWorker.js`.
* **Give another body a surface map** – add an entry to `src/data/mapLayers.js` (any
  Web-Mercator `{z}/{x}/{y}` tile source served with CORS) and set `surfaceMap: '<id>'` on the body.
* **Write a tour** – append an object to `src/data/tours.js`. Each step names a `target` and,
  optionally, a distance (`radii` or `distance`), a `surface: { lat, lon, km }` point, a `view`
  (`day`, `night`, `side`, `above`), a `date`, a time `rate`, and the caption `title`/`text`.
* **Add a live fact** – add a line to `liveFacts()` in `src/core/liveFacts.js`; bodies expose
  `realPosition()` (km, Sun at the origin) and `latLonOf(point)`.
* **Add a zoom-ladder rung** – add an entry to `RUNGS` in `src/ui/ZoomLadder.js` and extend
  `ladderIndex()` so the marker knows where it sits.
* **Add a bigger scale (e.g. the Milky Way)** – create `src/scales/milkyWayScale.js` returning
  `{ group, focusables, update, afterUpdate }` with a `milky-way` region, set
  `focusParent: 'milky-way'` and a finite `zoomOutLimit` on the `local-neighborhood` region,
  and register it in `src/scales/index.js`. For very large scales, consider placing the scale's
  content relative to the camera (floating origin) to keep float precision.
