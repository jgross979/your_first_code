import * as THREE from 'three';

/*
 * Lighting is done in camera (view) space. World-space positions near Earth
 * are ~200 units from the origin, where 32-bit floats only resolve ~100 m —
 * fine from orbit, useless at street level. View-space positions are small
 * numbers, so they stay precise all the way down.
 */

const EARTH_VERT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  uniform vec4 uvTransform;          // xy = offset, zw = scale (tile fallback to a parent texture)
  #ifdef TILE
    attribute vec2 uvGlobal;         // equirectangular UV of this vertex, for night/water maps
  #endif
  varying vec2 vUv;
  varying vec2 vUvG;
  varying vec3 vNormalV;
  varying vec3 vViewPos;
  void main() {
    vUv = uv * uvTransform.zw + uvTransform.xy;
    #ifdef TILE
      vUvG = uvGlobal;
    #else
      vUvG = uv;
    #endif
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mv.xyz;
    vNormalV = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
  }
`;

const EARTH_FRAG = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform sampler2D dayMap;
  uniform sampler2D nightMap;
  uniform sampler2D waterMap;
  uniform vec3 sunView;              // sun position in view space
  uniform float nightFloor;          // how visible the night side is (raised near the ground)
  uniform float rimStrength;
  uniform float glint;               // ocean sun-glint strength (off near the ground, where it hides the map)
  varying vec2 vUv;
  varying vec2 vUvG;
  varying vec3 vNormalV;
  varying vec3 vViewPos;
  void main() {
    #include <logdepthbuf_fragment>
    vec3 N = normalize(vNormalV);
    vec3 L = normalize(sunView - vViewPos);
    vec3 V = normalize(-vViewPos);
    float ndl = dot(N, L);
    vec3 day = texture2D(dayMap, vUv).rgb;
    vec3 night = texture2D(nightMap, vUvG).rgb;
    float water = texture2D(waterMap, vUvG).r;

    float dayMix = smoothstep(-0.12, 0.18, ndl);
    vec3 lit = day * (max(ndl, 0.0) * 1.15 + 0.04);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 60.0) * water * 0.7 * glint * smoothstep(0.0, 0.1, ndl);
    lit += vec3(1.0, 0.95, 0.85) * spec;
    vec3 dark = night * vec3(1.0, 0.85, 0.6) * 1.6 + day * nightFloor;
    vec3 col = mix(dark, lit, dayMix);

    float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    col += vec3(0.30, 0.55, 1.0) * fres * (0.15 + 0.85 * smoothstep(-0.2, 0.4, ndl)) * 0.8 * rimStrength;

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Earth: daytime imagery blending into city lights on the night side, sun
 * glint on the oceans and an atmospheric rim. With `tile: true` the day image
 * is a map tile and night/water maps are sampled by global UV.
 */
export function createEarthMaterial({ day, night, water }, { tile = false } = {}) {
  return new THREE.ShaderMaterial({
    defines: tile ? { TILE: '' } : {},
    uniforms: {
      dayMap: { value: day },
      nightMap: { value: night },
      waterMap: { value: water },
      sunView: { value: new THREE.Vector3() },
      nightFloor: { value: 0.012 },
      rimStrength: { value: 1 },
      glint: { value: 1 },
      uvTransform: { value: new THREE.Vector4(0, 0, 1, 1) },
    },
    vertexShader: EARTH_VERT,
    fragmentShader: EARTH_FRAG,
  });
}

/** Backside shell that glows around the limb of a planet with an atmosphere. */
export function createAtmosphereMaterial(color = new THREE.Color(0.35, 0.6, 1.0), strength = 1.0) {
  return new THREE.ShaderMaterial({
    uniforms: {
      glowColor: { value: color },
      sunView: { value: new THREE.Vector3() },
      strength: { value: strength },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = mv.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 glowColor;
      uniform vec3 sunView;
      uniform float strength;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        #include <logdepthbuf_fragment>
        vec3 N = normalize(vNormalV);
        vec3 V = normalize(-vViewPos);
        vec3 L = normalize(sunView - vViewPos);
        // Back faces: x runs from 0 at the shell's outer edge to 1 at its centre;
        // the planet's limb sits at x ≈ 0.33 for a shell 6% larger than the planet.
        float x = clamp(-dot(N, V), 0.0, 1.0);
        float rim = smoothstep(0.0, 0.33, x) * (1.0 - 0.75 * smoothstep(0.33, 0.8, x));
        float sunSide = smoothstep(-0.35, 0.35, dot(N, L));
        float a = rim * rim * (0.08 + 0.92 * sunSide) * strength;
        gl_FragColor = vec4(glowColor * a, a);
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
}
