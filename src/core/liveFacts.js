import * as THREE from 'three';
import { AU_KM } from '../scene/Body.js';

/**
 * "Right now" facts computed from the simulation clock: real distances,
 * light-travel times, the Moon's phase, where to look in the sky…
 * They change as you move through time.
 *
 * Positions use circular orbits, so values are approximate (typically within
 * a few percent for distances; Mars and Mercury, with stretched orbits, more).
 */

const C_KM_S = 299792.458;
const DEG = 180 / Math.PI;
const a = new THREE.Vector3();
const b = new THREE.Vector3();
const c = new THREE.Vector3();

/** Ecliptic longitude (degrees, 0–360) of a scene-space vector. */
const eclLon = (v) => ((Math.atan2(-v.z, v.x) * DEG) % 360 + 360) % 360;
const wrap180 = (d) => ((d + 540) % 360) - 180;

export function fmtDistance(km) {
  if (km < 1e6) return `${Math.round(km).toLocaleString()} km`;
  if (km < 1e9) return `${(km / 1e6).toFixed(km < 1e8 ? 1 : 0)} million km`;
  if (km < 1e12) return `${(km / 1e9).toFixed(2)} billion km`;
  return `${(km / 1e12).toFixed(1)} trillion km`;
}

export function fmtLightTime(seconds) {
  if (seconds < 1) return `${(seconds * 1000).toFixed(0)} ms`;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 2 : 1)} s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`;
  if (seconds < 86400 * 2) return `${Math.floor(seconds / 3600)} h ${Math.round((seconds % 3600) / 60)} min`;
  const years = seconds / (365.25 * 86400);
  return years < 1 ? `${Math.round(seconds / 86400)} days` : `${years.toFixed(1)} years`;
}

const fmtLatLon = ({ lat, lon }) =>
  `${Math.abs(lat).toFixed(1)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(1)}° ${lon >= 0 ? 'E' : 'W'}`;

/** Where to look for a planet, from its angle from the Sun as seen from Earth. */
export function skyVisibility(body, earth) {
  earth.realPosition(a);
  body.realPosition(b).sub(a); // planet as seen from Earth
  c.copy(a).negate(); // Sun as seen from Earth
  const elong = wrap180(eclLon(b) - eclLon(c));
  const abs = Math.abs(elong);
  if (abs < 15) return { key: 'hidden', text: 'Too close to the Sun to see right now' };
  if (abs > 150) return { key: 'night', text: 'Up all night — rises at sunset (near opposition)' };
  return elong > 0
    ? { key: 'evening', text: `Evening sky — look west after sunset (${Math.round(abs)}° from the Sun)` }
    : { key: 'morning', text: `Morning sky — look east before sunrise (${Math.round(abs)}° from the Sun)` };
}

export function moonPhase(moon, earth) {
  earth.realPosition(a);
  moon.realPosition(b);
  const toSun = c.copy(b).negate().normalize();
  const toEarth = a.clone().sub(b).normalize();
  const phaseAngle = Math.acos(THREE.MathUtils.clamp(toSun.dot(toEarth), -1, 1));
  const lit = (1 + Math.cos(phaseAngle)) / 2;
  const elong = wrap180(eclLon(b.clone().sub(a)) - eclLon(a.clone().negate()));
  const waxing = elong > 0;
  let name;
  if (lit < 0.03) name = 'New Moon';
  else if (lit > 0.97) name = 'Full Moon';
  else if (Math.abs(lit - 0.5) < 0.04) name = waxing ? 'First quarter' : 'Last quarter';
  else name = `${waxing ? 'Waxing' : 'Waning'} ${lit < 0.5 ? 'crescent' : 'gibbous'}`;
  return { name, lit, waxing };
}

/** Latitude/longitude where the Sun is directly overhead. */
export function subsolarPoint(earth) {
  return earth.latLonOf(new THREE.Vector3(0, 0, 0));
}

function season(earth) {
  earth.realPosition(a);
  const sunLon = eclLon(a.negate()); // the Sun's ecliptic longitude
  const q = Math.round(sunLon / 90) % 4;
  if (Math.abs(sunLon - Math.round(sunLon / 90) * 90) < 2.5) {
    return [
      'March equinox — spring begins in the north, autumn in the south',
      'June solstice — summer begins in the north, winter in the south',
      'September equinox — autumn begins in the north, spring in the south',
      'December solstice — winter begins in the north, summer in the south',
    ][q];
  }
  const north = ['spring', 'summer', 'autumn', 'winter'][Math.floor(sunLon / 90) % 4];
  const south = { spring: 'autumn', summer: 'winter', autumn: 'spring', winter: 'summer' }[north];
  return `${cap(north)} in the north, ${south} in the south`;
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);

/**
 * Facts for the info panel. Returns [label, value] pairs.
 * @param focus     the focusable being viewed
 * @param universe  for looking up Earth, Moon, planets
 * @param date      the simulation date
 */
export function liveFacts(focus, universe, date) {
  const earth = universe.get('earth');
  const moon = universe.get('moon');
  const out = [];
  const year = date.getUTCFullYear() + date.getUTCMonth() / 12;

  if (focus.id === 'earth') {
    out.push(['Sun directly overhead at', fmtLatLon(subsolarPoint(earth))]);
    out.push(['Season', season(earth)]);
    const p = moonPhase(moon, earth);
    out.push(['Tonight\'s Moon', `${p.name}, ${Math.round(p.lit * 100)}% lit`]);
    out.push(['Sunlight reaching us left the Sun', `${fmtLightTime((earth.realPosition(a).length()) / C_KM_S)} ago`]);
  } else if (focus.id === 'moon') {
    const p = moonPhase(moon, earth);
    out.push(['Phase seen from Earth', `${p.name} — ${Math.round(p.lit * 100)}% lit`]);
    out.push(['A radio signal from Earth takes', fmtLightTime(moon.def.orbit.km / C_KM_S)]);
  } else if (focus.id === 'sun') {
    const d = earth.realPosition(a).length();
    out.push(['Distance from Earth', fmtDistance(d)]);
    out.push(['Its light takes', `${fmtLightTime(d / C_KM_S)} to reach Earth`]);
    out.push(['Directly overhead on Earth at', fmtLatLon(subsolarPoint(earth))]);
  } else if (focus.type === 'star') {
    const ly = focus.def.ly;
    out.push(['Distance', fmtDistance(ly * 9.4607e12)]);
    out.push(['The light you see left it in', `${Math.floor(year - ly)} (${ly} years ago)`]);
  } else if (focus.id === 'solar-system') {
    const lists = { evening: [], morning: [], night: [] };
    for (const id of ['mercury', 'venus', 'mars', 'jupiter', 'saturn']) {
      const v = skyVisibility(universe.get(id), earth);
      lists[v.key]?.push(universe.get(id).name);
    }
    out.push(['Planets in the evening sky', lists.evening.join(', ') || '—']);
    out.push(['Planets in the morning sky', lists.morning.join(', ') || '—']);
    if (lists.night.length) out.push(['Up all night', lists.night.join(', ')]);
    const nep = universe.get('neptune').realPosition(a).length();
    out.push(['Sunlight takes to reach Neptune', fmtLightTime(nep / C_KM_S)]);
  } else if (focus.id === 'local-neighborhood') {
    const prox = universe.get('proxima');
    out.push(['Light from Proxima Centauri left it in', `${Math.floor(year - prox.def.ly)}`]);
    out.push(['Voyager 1 would need', '≈ 73,000 years to get there']);
  } else if (focus.def.orbit && earth) {
    const d = focus.realPosition(a).sub(earth.realPosition(b)).length();
    out.push(['Distance from Earth', fmtDistance(d)]);
    out.push(['Light (and radio) takes', fmtLightTime(d / C_KM_S)]);
    if (focus.parent?.id === 'sun' && focus.id !== 'earth') {
      const scope = ['uranus', 'neptune', 'pluto'].includes(focus.id) ? (focus.id === 'pluto' ? ' · needs a large telescope' : ' · needs binoculars or a telescope') : '';
      out.push(['Where to look', skyVisibility(focus, earth).text + scope]);
    }
    if (focus.def.orbit.au) out.push(['From the Sun', `${(focus.realPosition(a).length() / AU_KM).toFixed(2)} AU`]);
  }
  return out;
}
