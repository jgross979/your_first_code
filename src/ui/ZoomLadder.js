/**
 * A vertical "powers of ten" ladder: where you are on the scale from a street
 * to the nearest stars, and a way to jump to any rung.
 *
 * Rungs are listed smallest first. `action` tells App what clicking does:
 *   { surface: km }            fly to that altitude above Earth's surface
 *   { planet: 'view'|'system'} the current planet, close up or with its moons
 *   { region: id, distance }   a region at a given distance
 */
export const RUNGS = [
  { id: 'street', label: 'Street', hint: 'about 2 km across', action: { surface: 1.2 } },
  { id: 'city', label: 'City', hint: 'about 40 km across', action: { surface: 25 } },
  { id: 'country', label: 'Country', hint: 'about 2,500 km across', action: { surface: 1600 } },
  { id: 'planet', label: 'Planet', hint: 'Earth is 12,742 km wide', action: { planet: 'view' } },
  { id: 'moons', label: 'Planet & moons', hint: 'the Moon is 384,400 km away', action: { planet: 'system' } },
  { id: 'inner', label: 'Inner planets', hint: 'Sun to Mars: 228 million km', action: { region: 'solar-system', distance: 480 } },
  { id: 'system', label: 'Solar System', hint: 'Sun to Pluto: 6 billion km', action: { region: 'solar-system', distance: 2600 } },
  { id: 'stars', label: 'Nearby stars', hint: 'nearest star: 4.2 light-years', action: { region: 'local-neighborhood', distance: 90000 } },
];

const lerpLog = (x, x0, x1, i0, i1) => i0 + ((Math.log(x) - Math.log(x0)) / (Math.log(x1) - Math.log(x0))) * (i1 - i0);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Continuous rung index (0 = street … 7 = stars) for the current view. */
export function ladderIndex(focus, altitude, cameraDistFromOrigin) {
  if (focus.radius > 0 && focus.type !== 'star') {
    const R = focus.radius;
    const r = (R + altitude) / R;
    if (r < 4) {
      if (focus.def.surfaceMap && focus.kmPerUnit) {
        const km = altitude * focus.kmPerUnit;
        const top = 3 * focus.def.radiusKm;
        if (km <= 1.2) return 0;
        if (km < 25) return lerpLog(km, 1.2, 25, 0, 1);
        if (km < 1600) return lerpLog(km, 25, 1600, 1, 2);
        return lerpLog(km, 1600, top, 2, 3);
      }
      return clamp(lerpLog(r, 1.03, 4, 2, 3), 2, 3);
    }
    const rMoons = Math.max(6, (focus.zoomOutLimit / R) * 0.75);
    return clamp(lerpLog(r, 4, rMoons, 3, 4), 3, 4.4);
  }
  const d = cameraDistFromOrigin;
  if (d < 480) return clamp(lerpLog(d, 60, 480, 4.5, 5), 4.5, 5); // the Sun sits among the inner planets
  if (d < 2600) return lerpLog(d, 480, 2600, 5, 6);
  return clamp(lerpLog(d, 2600, 90000, 6, 7), 6, 7.3);
}

export class ZoomLadder {
  constructor(el, { onSelect }) {
    this.el = el;
    el.innerHTML = `
      <div class="ladder-track"></div>
      <div class="ladder-marker" aria-hidden="true"></div>
      <ol>${[...RUNGS]
        .reverse()
        .map((r) => `<li><button data-rung="${r.id}" title="${r.hint}"><span class="tick"></span><span class="name">${r.label}</span><span class="hint">${r.hint}</span></button></li>`)
        .join('')}</ol>`;
    this.marker = el.querySelector('.ladder-marker');
    this.buttons = RUNGS.map((r) => el.querySelector(`[data-rung="${r.id}"]`));
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-rung]');
      if (b) onSelect(RUNGS.find((r) => r.id === b.dataset.rung));
    });
    for (const ev of ['pointerdown', 'wheel']) el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
    this.current = -1;
  }

  /** Re-word the "Planet" rungs for the planet you are at. */
  setPlanet(p) {
    if (p === this.planet) return;
    this.planet = p;
    const set = (id, text) => {
      const b = this.buttons[RUNGS.findIndex((r) => r.id === id)];
      b.title = text;
      b.querySelector('.hint').textContent = text;
    };
    const km = Math.round(p.def.radiusKm * 2).toLocaleString();
    set('planet', `${p.name} is ${km} km wide`);
    const moons = p.focusChildren.filter((c) => c.type === 'moon');
    if (p.id === 'earth') set('moons', 'the Moon is 384,400 km away');
    else set('moons', moons.length ? `${p.name} and ${moons.length === 1 ? 'its moon' : `${moons.length} of its moons`}` : `${p.name} has no moons`);
  }

  update(index) {
    const i0 = clamp(Math.floor(index), 0, RUNGS.length - 1);
    const i1 = clamp(i0 + 1, 0, RUNGS.length - 1);
    const t = clamp(index - i0, 0, 1);
    const y = (b) => b.offsetTop + b.offsetHeight / 2;
    const top = y(this.buttons[i0]) + (y(this.buttons[i1]) - y(this.buttons[i0])) * t;
    this.marker.style.transform = `translateY(${top.toFixed(1)}px)`;
    const nearest = clamp(Math.round(index), 0, RUNGS.length - 1);
    if (nearest !== this.current) {
      this.buttons[this.current]?.classList.remove('cur');
      this.buttons[nearest].classList.add('cur');
      this.current = nearest;
    }
  }
}
