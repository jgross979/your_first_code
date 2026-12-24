import * as THREE from 'three';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { CameraRig } from './CameraRig.js';
import { SimClock } from './SimClock.js';
import { liveFacts, subsolarPoint } from './liveFacts.js';
import { serializeView, applyView } from './Permalink.js';
import { Universe } from '../scene/Universe.js';
import { TextureFactory, makeGlowTexture } from '../scene/TextureFactory.js';
import { createStarfield } from '../scene/Starfield.js';
import { latLonToVector } from '../scene/TileLayer.js';
import { InfoPanel } from '../ui/InfoPanel.js';
import { Hud } from '../ui/Hud.js';
import { ZoomLadder, ladderIndex } from '../ui/ZoomLadder.js';
import { TourPlayer } from '../ui/TourPlayer.js';

const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);
const tmpV = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

export class App {
  constructor(root) {
    this.root = root;
    const stage = root.querySelector('#stage');
    const $ = (s) => root.querySelector(s);

    // --- rendering ---------------------------------------------------------
    this.renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    stage.appendChild(this.renderer.domElement);
    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = 'label-layer';
    stage.appendChild(this.labels.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.01, 1e8);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.05));
    this.starfield = createStarfield();
    this.scene.add(this.starfield);

    // --- world -------------------------------------------------------------
    this.clock = new SimClock(3600);
    this.textures = new TextureFactory();
    this.universe = new Universe(this.scene, {
      textures: this.textures,
      glowTexture: makeGlowTexture(),
      dotTexture: makeGlowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.9)', 64),
      onLabelClick: (f) => this.goTo(f),
      onEarthReady: () => $('#loading')?.classList.add('done'),
    });
    this.earth = this.universe.get('earth');
    for (const b of this.universe.bodies) {
      const pr = b.id === 'sun' ? 30 : b.type === 'planet' || b.type === 'dwarf' ? 10 : b.parent?.id === 'earth' ? 8 : 1;
      b.requestDetail(pr);
    }

    // --- controls & UI -----------------------------------------------------
    this.rig = new CameraRig(this.camera, this.renderer.domElement);
    this.rig.onTap = (x, y) => {
      const hit = this.pick(x, y);
      if (hit && hit !== this.rig.focus) this.goTo(hit);
    };
    this.rig.onPinch = (ratio) => this.rig.zoomBy(ratio);
    stage.addEventListener('wheel', (e) => this.#onWheel(e), { passive: false });
    // Once you wander off a tour stop, links describe where you are, not the stop.
    for (const ev of ['pointerdown', 'wheel']) stage.addEventListener(ev, () => (this.leftTourStop = true), { passive: true });
    window.addEventListener('keydown', (e) => this.#onKey(e));

    const nav = (id) => this.goTo(this.universe.get(id));
    this.panel = new InfoPanel($('#info-panel'), { onNavigate: nav });
    this.hud = new Hud(root, { clock: this.clock, onNavigate: nav });
    this.hud.buildNavigator(this.universe);
    $('#info-toggle').addEventListener('click', () => this.panel.reopen(this.rig.focus));
    this.ladder = new ZoomLadder($('#ladder'), { onSelect: (r) => this.#onRung(r) });
    this.tours = new TourPlayer(
      { menuButton: $('#tours-toggle'), menu: $('#tours-menu'), card: $('#tour-card') },
      { onStep: (s) => this.runStep(s), onEnd: () => root.classList.remove('touring') },
    );
    this.#bindShare();
    this.#bindMapControls();

    window.addEventListener('resize', () => this.#resize());
    window.addEventListener('hashchange', () => applyView(this, location.hash));
    this.#resize();
    this.syncScene();
    // Start at the default view, then apply any link (which may fly somewhere from here).
    this.#placeInitialCamera();
    if (location.hash) applyView(this, location.hash);
    this.last = performance.now();
    this.lastHash = 0;
    this.lastLive = 0;
    this.renderer.setAnimationLoop(() => this.#frame());
  }

  // ------------------------------------------------------------ navigation --

  goTo(f, distance) {
    if (!f) return;
    this.rig.flyTo(f, distance ?? f.viewDistance);
  }

  /** Fly to a point above a body's surface (latitude/longitude in degrees). */
  flyToSurface(body, lat, lon, km, opts = {}) {
    const localDir = latLonToVector(lat * DEG, lon * DEG);
    const alt = Math.max(km / body.kmPerUnit, body.minDistance - body.radius);
    this.rig.flyTo(body, body.radius + alt, { localDir, ...opts });
  }

  /** Run one guided-tour stop (see src/data/tours.js). */
  runStep(step) {
    this.root.classList.add('touring');
    this.leftTourStop = false;
    if (step.date) this.clock.time = step.date === 'now' ? Date.now() : Date.parse(step.date);
    if (step.rate != null) this.hud.setRate(step.rate);
    const f = this.universe.get(step.target);
    if (!f) return;
    if (step.daylight && step.surface) {
      this.syncScene();
      this.#shiftClockToMorning(step.surface.lon);
    }
    this.syncScene();
    if (step.surface) return this.flyToSurface(f, step.surface.lat, step.surface.lon, step.surface.km);
    const distance = step.distance ?? (step.radii ? f.radius * step.radii : f.viewDistance);
    const dir = this.#viewDirection(f, step.view);
    this.rig.flyTo(f, distance, dir ? { dir } : {});
  }

  /** Move the clock (same day) so it is about 10:30 local solar time at `lon`. */
  #shiftClockToMorning(lon) {
    const ss = subsolarPoint(this.earth).lon;
    const target = lon + 22.5; // subsolar longitude when local solar time is 10:30
    const hours = (((((ss - target) % 360) + 540) % 360) - 180) / 15; // nearest way, ±12 h
    this.clock.time += hours * 3600e3;
  }

  #viewDirection(f, view) {
    if (!view) return null;
    const pos = f.worldPosition;
    if (pos.lengthSq() < 1) return view === 'above' ? new THREE.Vector3(0.3, 1, 0.2).normalize() : null;
    const toSun = pos.clone().negate().normalize();
    const side = new THREE.Vector3().crossVectors(UP, toSun).normalize();
    switch (view) {
      case 'day': return toSun.clone().add(side.clone().multiplyScalar(0.55)).add(UP.clone().multiplyScalar(0.25)).normalize();
      case 'night': return toSun.clone().negate().add(side.clone().multiplyScalar(0.3)).normalize();
      case 'side': return side.clone().add(UP.clone().multiplyScalar(0.12)).normalize();
      case 'above': return UP.clone().add(toSun.clone().multiplyScalar(0.25)).normalize();
      default: return null;
    }
  }

  #onRung(rung) {
    const a = rung.action;
    if (a.surface) {
      const { lat, lon } = this.#surfaceTarget();
      this.flyToSurface(this.earth, lat, lon, a.surface);
    } else if (a.planet) {
      const p = this.#currentPlanet();
      this.goTo(p, a.planet === 'view' ? p.viewDistance : p.zoomOutLimit * 0.7);
    } else if (a.region) {
      this.goTo(this.universe.get(a.region), a.distance);
    }
  }

  /** Where "Street/City/Country" should take you on Earth. */
  #surfaceTarget() {
    if (this.rig.focus === this.earth && this.rig.altitudeRadii < 1.5) return this.earth.latLonOf(this.camera.position);
    return this.lastSurface ?? this.earth.latLonOf(this.camera.position);
  }

  #currentPlanet() {
    const f = this.rig.fly?.target ?? this.rig.focus;
    if (f.type === 'planet' || f.type === 'dwarf') return f;
    if (f.type === 'moon') return f.parent;
    return this.earth;
  }

  /** The focusable under a screen point, if any. */
  pick(x, y) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const W = rect.width, H = rect.height;
    const px = x - rect.left, py = y - rect.top;
    const cam = this.camera;
    const pxPerRad = this.pxPerRadian;
    let onDisc = null, onDiscDist = Infinity;
    let near = null, nearScore = Infinity;
    for (const b of this.universe.bodies) {
      tmpV.copy(b.worldPosition).project(cam);
      if (tmpV.z > 1 || tmpV.z < -1) continue;
      const sx = (tmpV.x * 0.5 + 0.5) * W;
      const sy = (-tmpV.y * 0.5 + 0.5) * H;
      const dCam = cam.position.distanceTo(b.worldPosition);
      const pxR = (b.radius / dCam) * pxPerRad;
      if (!b.labelVisible && pxR < 2 && b !== this.rig.focus) continue;
      const d = Math.hypot(sx - px, sy - py);
      if (d <= pxR) {
        if (dCam < onDiscDist) (onDisc = b), (onDiscDist = dCam);
      } else {
        const thresh = Math.max(pxR * 1.15, 16);
        if (d < thresh && d / thresh < nearScore) (near = b), (nearScore = d / thresh);
      }
    }
    // When very close to the focus, it fills the view: the screen-centre test
    // above misses, but whatever is under the cursor is still the focus.
    return onDisc || near || (this.#surfacePointUnder(x, y) ? this.rig.focus : null);
  }

  #surfacePointUnder(x, y) {
    const f = this.rig.focus;
    if (!f?.radius) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, this.camera);
    return raycaster.ray.intersectSphere(new THREE.Sphere(f.worldPosition, f.radius), new THREE.Vector3());
  }

  #onWheel(e) {
    e.preventDefault();
    if (this.rig.flying) return;
    let dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
    dy = THREE.MathUtils.clamp(dy, -250, 250);
    const factor = Math.exp(dy * 0.0018);
    if (dy < 0) {
      const hit = this.pick(e.clientX, e.clientY);
      if (hit && hit !== this.rig.focus) return this.goTo(hit);
      // Close to a surface, zoom toward the cursor like a map does.
      const atMin = this.rig.targetAltitude <= this.rig.focus.minDistance - this.rig.focus.radius + 1e-12;
      if (this.rig.altitudeRadii < 2 && !atMin) {
        const p = this.#surfacePointUnder(e.clientX, e.clientY);
        if (p) this.rig.swingToward(p, 1 - factor);
      }
    }
    this.rig.zoomBy(factor);
  }

  #onKey(e) {
    if (e.target.closest?.('input, textarea')) return;
    if (e.key === 'Escape') {
      if (this.tours.active) this.tours.stop();
      else this.goTo(this.rig.focus?.focusParent);
    } else if (e.key === ' ') {
      e.preventDefault();
      this.hud.setRate(this.clock.rate ? 0 : 3600);
    } else if (e.key === 'ArrowRight' && this.tours.active) this.tours.next();
    else if (e.key === 'ArrowLeft' && this.tours.active) this.tours.prev();
    else if (e.key === '+' || e.key === '=') this.rig.zoomBy(0.7);
    else if (e.key === '-' || e.key === '_') this.rig.zoomBy(1.4);
    else if (e.key === ']') this.hud.cycleRate(1);
    else if (e.key === '[') this.hud.cycleRate(-1);
  }

  // ------------------------------------------------------------ share & map --

  #bindShare() {
    const $ = (s) => this.root.querySelector(s);
    const pop = $('#share-pop');
    const input = $('#share-url');
    const withTime = $('#share-time');
    const refresh = () => {
      input.value = location.href.split('#')[0] + '#' + serializeView(this, { includeTime: withTime.checked });
    };
    $('#share-btn').addEventListener('click', () => {
      const open = pop.classList.toggle('open');
      if (!open) return;
      withTime.checked = Math.abs(this.clock.time - Date.now()) > 3600e3;
      $('#share-time-label').textContent = this.clock.date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
      refresh();
      input.select();
    });
    withTime.addEventListener('change', refresh);
    $('#share-copy').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(input.value);
        this.toast('Link copied');
      } catch {
        input.select();
        this.toast('Press Ctrl/Cmd+C to copy');
      }
    });
    const native = $('#share-native');
    if (navigator.share) {
      native.hidden = false;
      native.addEventListener('click', () => navigator.share({ title: document.title, url: input.value }).catch(() => {}));
    }
    for (const ev of ['pointerdown', 'wheel']) pop.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  }

  #bindMapControls() {
    this.mapControls = this.root.querySelector('#map-controls');
    this.mapControls.addEventListener('click', (e) => {
      const b = e.target.closest('[data-layer]');
      if (b && this.earth.tileLayer) this.earth.tileLayer.setLayer(b.dataset.layer);
    });
    for (const ev of ['pointerdown', 'wheel']) this.mapControls.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  }

  #updateMapControls() {
    const tl = this.earth.tileLayer;
    const show = !!tl?.active;
    this.mapControls.classList.toggle('open', show);
    this.root.classList.toggle('on-map', show);
    if (!show) return;
    const key = tl.layerId;
    if (this.mapControls.dataset.layer === key) return;
    this.mapControls.dataset.layer = key;
    this.mapControls.innerHTML =
      `<div class="seg">${tl.config.layers.map((l) => `<button data-layer="${l.id}" class="${l.id === key ? 'on' : ''}">${l.name}</button>`).join('')}</div>` +
      `<div class="attrib">${tl.layer.attribution}</div>`;
  }

  toast(text) {
    const t = this.root.querySelector('#toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
  }

  // ------------------------------------------------------------------ loop --

  get pxPerRadian() {
    return this.viewH / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
  }

  /** Recompute positions for the current clock time. */
  syncScene() {
    this.universe.update({ days: this.clock.daysSinceJ2000 });
    this.scene.updateMatrixWorld();
    this.universe.syncPositions();
  }

  #placeInitialCamera() {
    const earth = this.earth;
    // Start on the day side, looking at Earth with the Sun off to one side.
    const toSun = earth.worldPosition.clone().negate().normalize();
    const side = new THREE.Vector3(0, 1, 0).cross(toSun).normalize();
    const offset = toSun.multiplyScalar(0.8).add(side.multiplyScalar(0.6)).add(new THREE.Vector3(0, 0.25, 0)).setLength(3.6);
    this.rig.jumpTo(earth, offset);
  }

  #resize() {
    const stage = this.root.querySelector('#stage');
    this.viewW = stage.clientWidth;
    this.viewH = stage.clientHeight;
    this.renderer.setSize(this.viewW, this.viewH);
    this.labels.setSize(this.viewW, this.viewH);
    this.camera.aspect = this.viewW / this.viewH;
    this.camera.updateProjectionMatrix();
  }

  #frame() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;

    this.clock.tick(dt);
    const frame = { days: this.clock.daysSinceJ2000, dt };
    this.universe.update(frame);
    this.scene.updateMatrixWorld();
    this.universe.syncPositions();

    this.rig.update(dt, this.viewH);
    this.camera.updateMatrixWorld();
    this.#transitions();

    const rig = this.rig;
    const focus = rig.fly?.target ?? rig.focus;
    Object.assign(frame, {
      cameraPos: this.camera.position,
      camera: this.camera,
      focus,
      pxPerRadian: this.pxPerRadian,
      dpr: this.renderer.getPixelRatio(),
    });
    this.universe.afterUpdate(frame);
    this.starfield.position.copy(this.camera.position);

    // Low over a mapped body: show where you are instead of the info panel.
    const altR = focus.radius ? (this.camera.position.distanceTo(focus.worldPosition) - focus.radius) / focus.radius : Infinity;
    let surface = null;
    if (focus.def.surfaceMap && altR < 0.25 && !rig.flying) {
      const ll = focus.latLonOf(this.camera.position);
      const ss = subsolarPoint(focus);
      const h = (((12 + (ll.lon - ss.lon) / 15) % 24) + 24) % 24;
      surface = { ...ll, solarTime: `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}` };
      this.lastSurface = ll;
    }

    const showInfo = !rig.flying && !surface && rig.distance < focus.infoRange;
    this.panel.update(showInfo ? focus : null);
    if (this.panel.shown && now - this.lastLive > 500) {
      this.lastLive = now;
      this.panel.updateLive(liveFacts(focus, this.universe, this.clock.date()), this.clock.date());
    }
    this.hud.update({ path: this.universe.pathTo(focus), focus, rig, surface });
    const alt = rig.flying ? Math.max(this.camera.position.distanceTo(focus.worldPosition) - focus.radius, 0) : rig.altitude;
    this.ladder.setPlanet(this.#currentPlanet());
    this.ladder.update(ladderIndex(focus, alt, this.camera.position.length()));
    this.#updateMapControls();

    if (now - this.lastHash > 1000 && !rig.flying) {
      this.lastHash = now;
      const hash = '#' + serializeView(this, { includeTime: Math.abs(this.clock.time - Date.now()) > 3600e3 });
      if (hash !== location.hash) history.replaceState(null, '', hash);
    }

    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  }

  /** Hand the focus up/down the hierarchy as you zoom out/in. */
  #transitions() {
    const rig = this.rig;
    const f = rig.focus;
    if (!f || rig.flying) return;
    if (f.focusParent && rig.distance > f.zoomOutLimit) {
      rig.setFocus(f.focusParent);
      return;
    }
    if (f.zoomInTarget && rig.zoomingIn && rig.distance < f.minDistance * 1.06) {
      rig.setFocus(f.zoomInTarget);
      f.zoomInTarget.requestDetail?.(100);
    }
  }
}
