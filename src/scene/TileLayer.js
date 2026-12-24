import * as THREE from 'three';

const MIN_DRAW_ZOOM = 5; // below this the 4096-px globe texture is already sharper
const START_ZOOM = 2;
const ACTIVE_ALTITUDE = 1.2; // in body radii
const MAX_IN_FLIGHT = 8;
const MAX_CACHED = 500;
const MAX_LEAVES = 220;
// Tiles float a hair above the globe so it never pokes through. 4e-6 radii is
// ~25 m on Earth: well above depth-buffer resolution, invisible from above.
const MIN_LIFT = 4e-6;
const OVERLAY_LIFT = 4e-6;

const tmpV = new THREE.Vector3();
const tmpW = new THREE.Vector3();
const tmpSphere = new THREE.Sphere();
const frustum = new THREE.Frustum();
const projView = new THREE.Matrix4();

/** Unit vector for latitude/longitude (radians), matching THREE.SphereGeometry's UVs. */
export function latLonToVector(lat, lon, target = new THREE.Vector3()) {
  const c = Math.cos(lat);
  return target.set(c * Math.cos(lon), Math.sin(lat), -c * Math.sin(lon));
}

const mercatorLat = (y, n) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));

/**
 * Streams Web-Mercator map tiles onto a globe as a quadtree: the closer you
 * get, the finer the tiles, all the way down to street level. Because the
 * tiles live on the 3D globe there is no hand-off — space and map are one view.
 *
 * Each drawn tile is a small curved patch. Until its own image arrives it shows
 * the matching quarter (or sixteenth…) of an ancestor's image, so detail
 * sharpens in place instead of leaving holes.
 */
export class TileLayer {
  /**
   * @param body        Body whose spinGroup the tiles attach to
   * @param config      entry from SURFACE_MAPS
   * @param uniforms    uniforms shared with the globe material (night/water maps, sun, …)
   * @param makeMaterial function(sharedUniforms) -> tile ShaderMaterial
   */
  constructor(body, config, uniforms, makeMaterial) {
    this.body = body;
    this.config = config;
    this.uniforms = uniforms;
    this.makeMaterial = makeMaterial;
    this.group = new THREE.Group();
    this.group.name = `${body.id}-tiles`;
    body.spinGroup.add(this.group);
    this.loader = new THREE.TextureLoader().setCrossOrigin('anonymous');
    this.tiles = new Map();
    this.drawn = new Set();
    this.inFlight = 0;
    this.queue = [];
    this.active = false;
    this.setLayer(config.layers[0].id);
  }

  get layer() {
    return this.config.layers.find((l) => l.id === this.layerId);
  }

  setLayer(id) {
    if (id === this.layerId) return;
    this.layerId = id;
    for (const t of this.tiles.values()) this.#dispose(t);
    this.tiles.clear();
    this.drawn.clear();
    this.queue = [];
  }

  /** Per frame, after the camera has moved. */
  update({ camera, pxPerRadian, dpr = 1 }) {
    const R = this.body.radius;
    const camLocal = this.group.worldToLocal(tmpV.copy(camera.position)).divideScalar(R);
    const D = camLocal.length();
    const alt = D - 1;
    if (alt > ACTIVE_ALTITUDE) {
      if (this.active) this.#hideAll();
      return;
    }
    this.group.visible = true;
    const camDir = camLocal.clone().divideScalar(D);
    const horizon = Math.acos(Math.min(1, 1 / D));
    projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projView);
    const split = 300 / Math.min(Math.max(dpr, 1), 2);
    const maxZoom = this.layer.maxZoom;

    // --- choose tiles (quadtree, coarse to fine) ---------------------------
    const leaves = [];
    const n0 = 1 << START_ZOOM;
    const stack = [];
    for (let x = 0; x < n0; x++) for (let y = 0; y < n0; y++) stack.push([START_ZOOM, x, y]);
    while (stack.length) {
      const [z, x, y] = stack.pop();
      const t = this.#tile(z, x, y);
      const ang = Math.acos(Math.min(1, Math.max(-1, t.center.dot(camDir))));
      if (ang - t.angRadius > horizon + 0.02) continue; // over the horizon
      tmpSphere.center.copy(t.center).multiplyScalar(R);
      this.group.localToWorld(tmpSphere.center);
      tmpSphere.radius = t.chord * R * 1.1;
      if (!frustum.intersectsSphere(tmpSphere)) continue;
      const dist = Math.max(alt, tmpW.copy(camLocal).sub(t.center).length() - t.chord);
      const px = (t.edge / dist) * pxPerRadian;
      if (px > split && z < maxZoom && leaves.length + stack.length < MAX_LEAVES) {
        const cz = z + 1, cx = x * 2, cy = y * 2;
        stack.push([cz, cx, cy], [cz, cx + 1, cy], [cz, cx, cy + 1], [cz, cx + 1, cy + 1]);
      } else if (z >= MIN_DRAW_ZOOM) {
        t.px = px;
        leaves.push(t);
      }
    }

    // --- draw each leaf with the best image available ----------------------
    const now = performance.now();
    const drawn = new Set();
    this.queue.length = 0;
    for (const t of leaves) {
      t.lastUsed = now;
      if (!t.tex && !t.loading && !t.failed) this.queue.push({ t, kind: 'base', pri: -t.z * 1000 + t.px });
      let src = t;
      while (src && !src.tex) src = src.z > MIN_DRAW_ZOOM ? this.#tile(src.z - 1, src.x >> 1, src.y >> 1, false) : null;
      if (!src) continue;
      src.lastUsed = now;
      this.#show(t, src);
      drawn.add(t);
      if (this.layer.overlay && t.tex) {
        if (t.overlayTex) this.#showOverlay(t);
        else if (!t.overlayLoading && !t.overlayFailed) this.queue.push({ t, kind: 'overlay', pri: -t.z * 1000 - 500 });
      }
    }
    for (const t of this.drawn) {
      if (!drawn.has(t)) {
        if (t.mesh) t.mesh.visible = false;
        if (t.overlayMesh) t.overlayMesh.visible = false;
      }
    }
    this.drawn = drawn;
    this.active = drawn.size > 0;
    this.#pump();
    this.#evict();
  }

  // ----------------------------------------------------------------- tiles --

  #tile(z, x, y, create = true) {
    const key = `${z}/${x}/${y}`;
    let t = this.tiles.get(key);
    if (t || !create) return t;
    const n = 1 << z;
    const lon0 = (x / n) * Math.PI * 2 - Math.PI;
    const lon1 = ((x + 1) / n) * Math.PI * 2 - Math.PI;
    const latN = mercatorLat(y, n), latS = mercatorLat(y + 1, n);
    const center = latLonToVector(mercatorLat(y + 0.5, n), (lon0 + lon1) / 2);
    let angRadius = 0;
    for (const [la, lo] of [[latN, lon0], [latN, lon1], [latS, lon0], [latS, lon1]]) {
      angRadius = Math.max(angRadius, center.angleTo(latLonToVector(la, lo, tmpW)));
    }
    t = {
      key, z, x, y, center, angRadius,
      chord: 2 * Math.sin(angRadius / 2),
      edge: (lon1 - lon0) * Math.cos(mercatorLat(y + 0.5, n)),
      lastUsed: 0,
    };
    this.tiles.set(key, t);
    return t;
  }

  #geometry(t) {
    const { z, x, y } = t;
    const n = 1 << z;
    const segs = Math.max(4, Math.min(32, Math.round(128 / 2 ** (z - 2))));
    const step = (Math.PI * 2) / n / segs;
    const lift = Math.max(1.5 * (step * step) / 8, MIN_LIFT);
    const R = this.body.radius * (1 + lift);
    const origin = t.center.clone().multiplyScalar(R);
    const count = (segs + 1) * (segs + 1);
    const pos = new Float32Array(count * 3);
    const nrm = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    const uvG = new Float32Array(count * 2);
    const v = new THREE.Vector3();
    let k = 0;
    for (let j = 0; j <= segs; j++) {
      const lat = mercatorLat(y + j / segs, n);
      for (let i = 0; i <= segs; i++) {
        const lon = ((x + i / segs) / n) * Math.PI * 2 - Math.PI;
        latLonToVector(lat, lon, v);
        nrm.set([v.x, v.y, v.z], k * 3);
        pos.set([v.x * R - origin.x, v.y * R - origin.y, v.z * R - origin.z], k * 3);
        uv.set([i / segs, 1 - j / segs], k * 2);
        uvG.set([(lon + Math.PI) / (Math.PI * 2), (lat + Math.PI / 2) / Math.PI], k * 2);
        k++;
      }
    }
    const idx = [];
    for (let j = 0; j < segs; j++) {
      for (let i = 0; i < segs; i++) {
        const a = j * (segs + 1) + i, b = a + 1, c = a + segs + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('uvGlobal', new THREE.BufferAttribute(uvG, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    t.origin = origin;
    return g;
  }

  #show(t, src) {
    if (!t.mesh) {
      t.geometry = this.#geometry(t);
      t.mesh = new THREE.Mesh(t.geometry, this.makeMaterial(this.uniforms));
      t.mesh.position.copy(t.origin);
      t.mesh.frustumCulled = false;
      this.group.add(t.mesh);
    }
    const u = t.mesh.material.uniforms;
    if (u.dayMap.value !== src.tex) u.dayMap.value = src.tex;
    const dz = t.z - src.z;
    const s = 1 / (1 << dz);
    const rx = t.x - src.x * (1 << dz);
    const ry = t.y - src.y * (1 << dz);
    u.uvTransform.value.set(rx * s, 1 - (ry + 1) * s, s, s);
    t.mesh.visible = true;
  }

  #showOverlay(t) {
    if (!t.overlayMesh) {
      t.overlayMesh = new THREE.Mesh(
        t.geometry,
        new THREE.MeshBasicMaterial({ map: t.overlayTex, transparent: true, depthWrite: false, toneMapped: false }),
      );
      const k = 1 + OVERLAY_LIFT;
      t.overlayMesh.position.copy(t.origin).multiplyScalar(k);
      t.overlayMesh.scale.setScalar(k);
      t.overlayMesh.frustumCulled = false;
      t.overlayMesh.renderOrder = 1;
      this.group.add(t.overlayMesh);
    }
    t.overlayMesh.visible = true;
  }

  #hideAll() {
    this.group.visible = false;
    this.active = false;
    this.queue.length = 0;
  }

  // --------------------------------------------------------------- loading --

  #url(template, t) {
    return template.replace('{z}', t.z).replace('{x}', t.x).replace('{y}', t.y);
  }

  #pump() {
    if (this.inFlight >= MAX_IN_FLIGHT || !this.queue.length) return;
    this.queue.sort((a, b) => b.pri - a.pri);
    const layerId = this.layerId;
    while (this.inFlight < MAX_IN_FLIGHT && this.queue.length) {
      const { t, kind } = this.queue.shift();
      const overlay = kind === 'overlay';
      const url = this.#url(overlay ? this.layer.overlay : this.layer.url, t);
      if (overlay) t.overlayLoading = true;
      else t.loading = true;
      this.inFlight++;
      this.loader.load(
        url,
        (tex) => {
          this.inFlight--;
          if (layerId !== this.layerId || !this.tiles.has(t.key)) return tex.dispose();
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 8;
          tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
          if (overlay) (t.overlayTex = tex), (t.overlayLoading = false);
          else (t.tex = tex), (t.loading = false);
        },
        undefined,
        () => {
          this.inFlight--;
          if (overlay) (t.overlayFailed = true), (t.overlayLoading = false);
          else (t.failed = true), (t.loading = false);
        },
      );
    }
  }

  #evict() {
    if (this.tiles.size <= MAX_CACHED) return;
    const old = [...this.tiles.values()]
      .filter((t) => !this.drawn.has(t) && !t.loading && !t.overlayLoading)
      .sort((a, b) => a.lastUsed - b.lastUsed);
    for (const t of old.slice(0, this.tiles.size - MAX_CACHED)) {
      this.#dispose(t);
      this.tiles.delete(t.key);
    }
  }

  #dispose(t) {
    t.tex?.dispose();
    t.overlayTex?.dispose();
    t.geometry?.dispose();
    t.mesh?.material.dispose();
    t.overlayMesh?.material.dispose();
    if (t.mesh) this.group.remove(t.mesh);
    if (t.overlayMesh) this.group.remove(t.overlayMesh);
  }
}
