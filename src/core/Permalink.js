import * as THREE from 'three';
import { latLonToVector } from '../scene/TileLayer.js';

/**
 * Encodes the current view in the URL hash, e.g.
 *   #focus=earth&lat=40.78290&lon=-73.96540&alt=4.0
 *   #focus=solar-system&az=120.0&el=30.0&dist=1500
 *   …&t=2026-06-21T12:00Z&rate=0&tour=seasons&step=2
 *
 * Positions over a body are stored as latitude/longitude/altitude (km) in the
 * body's rotating frame, so a link to "above Paris" stays above Paris whatever
 * the time.
 */
const DEG = Math.PI / 180;

export function serializeView(app, { includeTime }) {
  const rig = app.rig;
  const f = rig.focus;
  const p = new URLSearchParams();
  p.set('focus', f.id);
  if (f.radius > 0 && f.kmPerUnit) {
    const { lat, lon } = f.latLonOf(app.camera.position);
    const altKm = rig.altitude * f.kmPerUnit;
    p.set('lat', lat.toFixed(5));
    p.set('lon', lon.toFixed(5));
    p.set('alt', altKm < 100 ? altKm.toFixed(2) : Math.round(altKm).toString());
  } else {
    const o = rig.offset;
    const d = o.length();
    p.set('az', (Math.atan2(-o.z, o.x) / DEG).toFixed(1));
    p.set('el', (Math.asin(THREE.MathUtils.clamp(o.y / d, -1, 1)) / DEG).toFixed(1));
    p.set('dist', Math.round(d).toString());
  }
  if (includeTime) {
    p.set('t', new Date(app.clock.time).toISOString().slice(0, 16) + 'Z');
    p.set('rate', String(app.clock.rate));
  }
  if (app.tours.active && !app.leftTourStop) {
    p.set('tour', app.tours.tour.id);
    p.set('step', String(app.tours.index));
  }
  return p.toString();
}

/** Apply a hash produced by serializeView. Returns false if it named nothing usable. */
export function applyView(app, hash) {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const f = app.universe.get(p.get('focus'));
  if (p.has('t')) {
    const t = Date.parse(p.get('t'));
    if (!Number.isNaN(t)) app.clock.time = t;
  }
  if (p.has('rate')) app.hud.setRate(Number(p.get('rate')) || 0);
  app.syncScene();
  if (f) {
    let offset;
    if (f.radius > 0 && p.has('lat')) {
      const local = latLonToVector(Number(p.get('lat')) * DEG, Number(p.get('lon')) * DEG);
      const alt = Math.max(Number(p.get('alt')) / f.kmPerUnit, f.minDistance - f.radius);
      offset = local.applyQuaternion(f.getSpinQuaternion(new THREE.Quaternion())).multiplyScalar(f.radius + alt);
    } else if (p.has('az')) {
      const az = Number(p.get('az')) * DEG, el = Number(p.get('el')) * DEG;
      const d = Math.min(Math.max(Number(p.get('dist')) || f.viewDistance, f.minDistance), f.maxDistance);
      offset = new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), -Math.cos(el) * Math.sin(az)).multiplyScalar(d);
    }
    if (offset && Number.isFinite(offset.x)) app.rig.jumpTo(f, offset);
  }
  if (p.has('tour')) app.tours.start(p.get('tour'), Number(p.get('step')) || 0);
  return !!f || p.has('tour');
}
