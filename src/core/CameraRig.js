import * as THREE from 'three';

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpQ2 = new THREE.Quaternion();
const tmpS = new THREE.Spherical();
const IDENTITY = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);
const axisQ = new THREE.Quaternion();
const bodyQ = new THREE.Quaternion();

/**
 * The camera's "pole": ecliptic north from afar (so a planet's axial tilt is
 * visible), blending to the body's own north pole close in (so maps are north-up).
 */
function poleQuaternion(f, altitude, target) {
  f.getAxisQuaternion(bodyQ);
  if (!f.radius) return target.copy(bodyQ);
  const t = 1 - THREE.MathUtils.smoothstep(altitude / f.radius, 0.4, 1.6);
  return target.slerpQuaternions(IDENTITY, bodyQ, t);
}

/**
 * Orbit camera that always circles a "focus" (a body or region).
 *
 * - Zoom is by altitude above the focus surface and is exponential, so the
 *   same wheel takes you from street level to light-years away.
 * - Close to a body the camera co-rotates with its surface, so the ground
 *   doesn't slide away underneath you.
 * - `setFocus` changes the centre without moving; `flyTo` animates along an
 *   arc, optionally landing above a given point on a body's surface.
 */
export class CameraRig {
  constructor(camera, dom) {
    this.camera = camera;
    this.dom = dom;
    this.focus = null;
    this.offset = new THREE.Vector3(0, 0, 10);
    this.altitude = 10;
    this.targetAltitude = 10;
    this.lookOffset = new THREE.Vector3();
    this.lookPoint = new THREE.Vector3();
    this.prevSpin = new THREE.Quaternion();
    this.velocity = { x: 0, y: 0 };
    this.fly = null;
    this.lastZoomIn = 0;
    this.lastZoomOut = 0;
    this.pointers = new Map();
    this.dragDistance = 0;
    this.#bindPointer();
  }

  get flying() {
    return !!this.fly;
  }
  get distance() {
    return this.offset.length();
  }
  get zoomingIn() {
    return performance.now() - this.lastZoomIn < 350;
  }
  /** Altitude in units of the focus radius (Infinity for regions). */
  get altitudeRadii() {
    return this.focus?.radius ? this.altitude / this.focus.radius : Infinity;
  }

  // --------------------------------------------------------------- focus --

  /** Change what we orbit without moving the camera. */
  setFocus(f) {
    if (this.focus === f) return;
    const cam = this.camera.position;
    this.offset.copy(cam).sub(f.worldPosition);
    this.lookOffset.copy(this.lookPoint).sub(f.worldPosition);
    this.focus = f;
    this.altitude = this.targetAltitude = Math.max(this.offset.length() - f.radius, 1e-9);
    f.getSpinQuaternion(this.prevSpin);
    this.onFocusChange?.(f);
  }

  /** Place the camera at a given offset from a focus (no animation). */
  jumpTo(f, offset) {
    this.fly = null;
    this.focus = f;
    this.offset.copy(offset);
    this.lookOffset.set(0, 0, 0);
    this.altitude = this.targetAltitude = offset.length() - f.radius;
    f.getSpinQuaternion(this.prevSpin);
    this.camera.position.copy(f.worldPosition).add(offset);
    this.lookPoint.copy(f.worldPosition);
    this.camera.up.copy(Y).applyQuaternion(poleQuaternion(f, this.altitude, axisQ));
    this.onFocusChange?.(f);
  }

  /**
   * Animate to a focus.
   * @param f         target focusable
   * @param distance  final distance from its centre
   * @param opts.dir       final direction from the centre (world space)
   * @param opts.localDir  final direction in the body's rotating frame (lands over a surface point)
   * @param opts.duration  seconds (default: depends on how far it is)
   */
  flyTo(f, distance = f.viewDistance, opts = {}) {
    const from = this.camera.position.clone();
    const tp = f.worldPosition;
    const R = f.radius;
    const startDist = Math.max(from.distanceTo(tp), 1e-9);
    const startDir = from.clone().sub(tp).divideScalar(startDist);
    let endDir = opts.dir ? opts.dir.clone().normalize() : startDir.clone();
    if (!opts.dir && !opts.localDir) {
      // Approaching from directly behind (as seen from the Sun) lands on the night side.
      if (R > 0 && tp.lengthSq() > 1) {
        const toSun = tp.clone().negate().normalize();
        if (endDir.dot(toSun) < -0.2) endDir.lerp(toSun, 0.6).normalize();
      }
      // Regions read best from above their plane rather than edge-on.
      if (f.def.viewElevation != null) {
        const h = new THREE.Vector3(endDir.x, 0, endDir.z);
        if (h.lengthSq() < 1e-8) h.set(1, 0, 0);
        h.normalize();
        const el = THREE.MathUtils.degToRad(f.def.viewElevation);
        endDir.copy(h.multiplyScalar(Math.cos(el))).add(new THREE.Vector3(0, Math.sin(el), 0));
      }
    }
    if (opts.localDir) endDir = opts.localDir.clone().applyQuaternion(f.getSpinQuaternion(tmpQ));
    const angle = startDir.angleTo(endDir);
    const startAlt = Math.max(startDist - R, 1e-9);
    const endAlt = Math.max(distance - R, 1e-9);
    const auto = 0.7 + Math.abs(Math.log(startAlt / endAlt)) * 0.12 + angle * 0.45;
    this.fly = {
      target: f,
      fromLook: this.lookPoint.clone(),
      startDir,
      endDir,
      localDir: opts.localDir?.clone() ?? null,
      startAlt,
      endAlt,
      angle,
      startUp: this.camera.up.clone(),
      t: 0,
      duration: opts.duration ?? Math.min(4, auto),
    };
    f.requestDetail?.(100);
    this.velocity.x = this.velocity.y = 0;
    this.onFlyStart?.(f);
  }

  // ---------------------------------------------------------------- zoom --

  zoomBy(factor) {
    if (!this.focus || this.fly) return;
    const f = this.focus;
    const minAlt = Math.max(f.minDistance - f.radius, 1e-9);
    const maxAlt = f.maxDistance - f.radius;
    this.targetAltitude = THREE.MathUtils.clamp(this.targetAltitude * factor, minAlt, maxAlt);
    if (factor < 1) this.lastZoomIn = performance.now();
    else this.lastZoomOut = performance.now();
  }

  /** Swing the camera a fraction `t` of the way toward being above `worldPoint`. */
  swingToward(worldPoint, t) {
    if (!this.focus || this.fly) return;
    const dir = tmpV.copy(worldPoint).sub(this.focus.worldPosition).normalize();
    const q = tmpQ.setFromUnitVectors(this.offset.clone().normalize(), dir);
    tmpQ2.copy(IDENTITY).slerp(q, t);
    this.offset.applyQuaternion(tmpQ2);
  }

  // -------------------------------------------------------------- update --

  update(dt, viewportH) {
    const cam = this.camera;
    if (this.fly) return this.#updateFlight(dt);

    const f = this.focus;
    if (!f) return;
    const R = f.radius;

    // Co-rotate with the surface when close.
    f.getSpinQuaternion(tmpQ);
    if (R > 0 && this.altitude < R * 3) {
      const delta = tmpQ.clone().multiply(this.prevSpin.clone().invert());
      this.offset.applyQuaternion(delta);
    }
    this.prevSpin.copy(tmpQ);

    // Inertial orbiting.
    if (!this.pointers.size) {
      const decay = Math.exp(-dt * 5);
      this.velocity.x *= decay;
      this.velocity.y *= decay;
      if (Math.abs(this.velocity.x) + Math.abs(this.velocity.y) > 1e-3) {
        this.#rotate(this.velocity.x * dt * 60, this.velocity.y * dt * 60, viewportH);
      }
    }

    // Exponential (log-space) easing of altitude.
    const k = 1 - Math.exp(-dt * 8);
    this.altitude = Math.exp(THREE.MathUtils.lerp(Math.log(this.altitude), Math.log(this.targetAltitude), k));
    this.offset.setLength(R + this.altitude);

    this.lookOffset.multiplyScalar(Math.exp(-dt * 4));
    cam.position.copy(f.worldPosition).add(this.offset);
    this.lookPoint.copy(f.worldPosition).add(this.lookOffset);
    // North up: the focus's spin axis is "up" (ecliptic north for regions).
    // Eased, so handing focus between a tilted planet and its region doesn't snap the view.
    const up = tmpV.copy(Y).applyQuaternion(poleQuaternion(f, this.altitude, axisQ));
    cam.up.lerp(up, 1 - Math.exp(-dt * 3)).normalize();
    cam.lookAt(this.lookPoint);
    this.#updateClip(this.altitude);
  }

  #updateFlight(dt) {
    const fl = this.fly;
    const cam = this.camera;
    const f = fl.target;
    fl.t = Math.min(1, fl.t + dt / fl.duration);
    const e = easeInOut(fl.t);
    const tp = f.worldPosition;
    if (fl.localDir) fl.endDir.copy(fl.localDir).applyQuaternion(f.getSpinQuaternion(tmpQ));

    // Direction: rotate along the great circle from start to end.
    const q = tmpQ.setFromUnitVectors(fl.startDir, fl.endDir);
    tmpQ2.copy(IDENTITY).slerp(q, e);
    const dir = tmpV.copy(fl.startDir).applyQuaternion(tmpQ2);
    // Altitude: log-interpolated, with an arc that lifts off for long hops over a body.
    let alt = Math.exp(THREE.MathUtils.lerp(Math.log(fl.startAlt), Math.log(fl.endAlt), e));
    if (f.radius > 0) alt = Math.max(alt, Math.sin(Math.PI * e) * fl.angle * 0.7 * f.radius);
    cam.position.copy(tp).addScaledVector(dir, f.radius + alt);
    this.lookPoint.copy(fl.fromLook).lerp(tp, easeInOut(Math.min(1, fl.t * 1.6)));
    const endUp = tmpV.copy(Y).applyQuaternion(poleQuaternion(f, alt, axisQ));
    cam.up.copy(fl.startUp).lerp(endUp, e).normalize();
    cam.lookAt(this.lookPoint);
    this.#updateClip(alt);

    if (fl.t >= 1) {
      this.fly = null;
      this.focus = f;
      this.offset.copy(cam.position).sub(tp);
      this.lookOffset.set(0, 0, 0);
      this.altitude = this.targetAltitude = Math.max(this.offset.length() - f.radius, 1e-9);
      f.getSpinQuaternion(this.prevSpin);
      this.onFocusChange?.(f);
      this.onFlyEnd?.(f);
    }
  }

  #updateClip(alt) {
    const near = THREE.MathUtils.clamp(alt * 0.05, 1e-9, 5);
    if (Math.abs(near - this.camera.near) / this.camera.near > 0.05) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Rotation in radians per pixel, so dragging feels like grabbing the surface. */
  #radPerPixel(viewportH) {
    const f = this.focus;
    if (!f || f.radius === 0) return 0.004;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    return THREE.MathUtils.clamp((this.altitude * 2 * tanHalf) / (viewportH * f.radius), 1e-12, 0.006);
  }

  /** Orbit around the focus's own axis, like spinning a globe on its stand. */
  #rotate(dx, dy, viewportH) {
    const k = this.#radPerPixel(viewportH);
    const q = poleQuaternion(this.focus, this.altitude, axisQ);
    tmpV.copy(this.offset).applyQuaternion(q.clone().invert());
    tmpS.setFromVector3(tmpV);
    tmpS.theta -= dx * k;
    tmpS.phi = THREE.MathUtils.clamp(tmpS.phi - dy * k, 1e-4, Math.PI - 1e-4);
    this.offset.setFromSpherical(tmpS).applyQuaternion(q);
  }

  // ------------------------------------------------------------- pointer --

  #bindPointer() {
    const el = this.dom;
    let pinch = 0;
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.dragDistance = 0;
      this.velocity.x = this.velocity.y = 0;
      if (this.pointers.size === 2) pinch = this.#pinchDist();
    });
    el.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (this.pointers.size === 1 && !this.fly) {
        this.dragDistance += Math.abs(dx) + Math.abs(dy);
        this.#rotate(dx, dy, el.clientHeight);
        this.velocity.x = dx;
        this.velocity.y = dy;
        this.lastMove = performance.now();
      } else if (this.pointers.size === 2) {
        const d = this.#pinchDist();
        if (pinch > 0 && d > 0) this.onPinch?.(pinch / d, this.#pinchCenter());
        pinch = d;
        this.dragDistance += 10;
      }
    });
    const up = (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      pinch = 0;
      if (performance.now() - (this.lastMove || 0) > 80 || this.pointers.size) this.velocity.x = this.velocity.y = 0;
      if (this.pointers.size === 0 && this.dragDistance < 6) this.onTap?.(e.clientX, e.clientY);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  #pinchDist() {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }
  #pinchCenter() {
    const [a, b] = [...this.pointers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
}
