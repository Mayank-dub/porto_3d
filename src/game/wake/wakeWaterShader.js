// ============================================================================
// WAKE — Custom GLSL Sunset Shallow-Water Shader with 24-Entry Ripple Sonar
// Includes Distance-Based Fragment LOD (fades expensive multi-ripple loops,
// caustics & specular shimmer past 32–50 units into a cheap horizon tint).
// ============================================================================

import * as THREE from 'three';
import { ARENA_RADIUS, SAFE_SHRINE_RADIUS, MAX_RIPPLES } from './wakeConstants';

export const wakeWaterVertexShader = /* glsl */ `
  varying vec2 vWorldXZ;
  varying vec3 vWorldPos;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vWorldXZ = worldPos.xz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

export const wakeWaterFragmentShader = /* glsl */ `
  #define MAX_RIPPLES ${MAX_RIPPLES}

  uniform float uTime;
  uniform vec2 uPlayerPos;
  uniform float uSafeRadius;
  uniform float uArenaRadius;
  uniform vec3 uFogColor;                     // Synced to amber -> violet-indigo risk shift
  uniform vec4 uRipples[MAX_RIPPLES];         // (x, z, age, maxRadius)
  uniform float uRippleStrength[MAX_RIPPLES]; // strength / normalized amplitude
  uniform vec4 uShockwave;                    // (x, z, currentRadius, alpha)

  varying vec2 vWorldXZ;
  varying vec3 vWorldPos;

  float caustic(vec2 p, float t) {
    float a = sin(p.x * 0.42 + t * 0.85) * cos(p.y * 0.39 - t * 0.72);
    float b = sin((p.x + p.y) * 0.28 - t * 0.61) * cos((p.x - p.y) * 0.31 + t * 0.54);
    return smoothstep(0.15, 0.95, (a + b) * 0.5 + 0.5);
  }

  void main() {
    float distCenter = length(vWorldXZ);
    float camDist = length(cameraPosition.xz - vWorldXZ);

    // Distance LOD factor: 1.0 within 32u, smoothly fades to 0.0 by 50u
    float detailLOD = 1.0 - smoothstep(32.0, 50.0, camDist);

    // Warm golden-hour twilight water palette blended toward dynamic horizon fog
    vec3 shallowAmber = vec3(0.46, 0.29, 0.26);
    vec3 deepTwilight = mix(vec3(0.16, 0.14, 0.22), uFogColor * 0.92, 0.65);
    vec3 horizonPeach = vec3(0.88, 0.58, 0.40);
    vec3 safeGold = vec3(1.0, 0.84, 0.52);

    float depthT = clamp(distCenter / uArenaRadius, 0.0, 1.0);
    vec3 baseCol = mix(shallowAmber, deepTwilight, smoothstep(0.12, 0.92, depthT));

    // Cheap early-exit for far horizon pixels (> 50u from camera)
    if (detailLOD <= 0.01) {
      float edgeFadeFar = 1.0 - smoothstep(uArenaRadius - 3.5, uArenaRadius + 1.0, distCenter);
      vec3 flatHorizon = mix(uFogColor, baseCol, edgeFadeFar * 0.55);
      gl_FragColor = vec4(flatHorizon, 1.0);
      return;
    }

    // Specular sunset sheen & caustics scaled smoothly by distance LOD
    vec2 sunDir = normalize(vec2(-0.62, -0.78));
    float sheen = pow(max(dot(-sunDir, normalize(cameraPosition.xz - vWorldXZ + vec2(0.001))), 0.0), 4.0);
    float waveShimmer = sin(vWorldXZ.x * 0.7 + uTime * 1.4) * sin(vWorldXZ.y * 0.65 - uTime * 1.1) * 0.5 + 0.5;
    baseCol += horizonPeach * (0.08 + 0.14 * sheen) * (0.55 + 0.45 * waveShimmer) * detailLOD;

    float c = caustic(vWorldXZ, uTime);
    baseCol += vec3(0.95, 0.72, 0.48) * c * 0.075 * (1.0 - depthT * 0.65) * detailLOD;

    // Central Safe Shrine golden sanctuary halo
    float inSafe = 1.0 - smoothstep(uSafeRadius - 0.8, uSafeRadius + 0.15, distCenter);
    float safeRim = smoothstep(uSafeRadius - 0.28, uSafeRadius - 0.06, distCenter)
      * (1.0 - smoothstep(uSafeRadius + 0.06, uSafeRadius + 0.26, distCenter));
    baseCol = mix(baseCol, safeGold * 0.62, inSafe * 0.34);
    baseCol += safeGold * safeRim * (0.62 + 0.16 * sin(uTime * 2.8));

    // Arena boundary warning ring
    float boundRing = smoothstep(uArenaRadius - 0.85, uArenaRadius - 0.25, distCenter)
      * (1.0 - smoothstep(uArenaRadius - 0.15, uArenaRadius + 0.25, distCenter));
    baseCol += vec3(0.96, 0.45, 0.42) * boundRing * 0.65;

    // Shared 24-entry circular ripple sonar loop (faded smoothly via detailLOD)
    float rippleAccum = 0.0;
    float rippleInner = 0.0;
    for (int i = 0; i < MAX_RIPPLES; i++) {
      float strength = uRippleStrength[i];
      if (strength <= 0.01) continue;

      vec4 rp = uRipples[i];
      float age = rp.z;
      float maxR = max(rp.w, 0.5);
      float life = clamp(age / max(maxR / 9.5, 0.25), 0.0, 1.0);
      if (life >= 1.0) continue;

      float curR = mix(0.25, maxR, life);
      float d = length(vWorldXZ - rp.xy);

      float fade = (1.0 - life) * (1.0 - life) * strength;
      float band = 0.18 + life * 0.16;

      float ring1 = smoothstep(band, 0.0, abs(d - curR));
      float ring2 = smoothstep(band * 0.72, 0.0, abs(d - curR * 0.76)) * 0.48;

      rippleAccum += ring1 * fade;
      rippleInner += ring2 * fade;
    }

    vec3 rippleGold = vec3(1.0, 0.88, 0.64);
    vec3 rippleWhite = vec3(1.0, 0.98, 0.92);
    vec3 rCol = mix(rippleGold, rippleWhite, clamp(rippleAccum, 0.0, 1.0));
    baseCol += rCol * clamp(rippleAccum, 0.0, 1.45) * 0.82 * detailLOD;
    baseCol += rippleGold * clamp(rippleInner, 0.0, 0.9) * 0.42 * detailLOD;

    // Golden Shockwave Ring (Dash or 15+ Bank Stun Blast)
    if (uShockwave.w > 0.01) {
      float sd = length(vWorldXZ - uShockwave.xy);
      float sRing = smoothstep(1.1, 0.0, abs(sd - uShockwave.z));
      float sFill = (1.0 - smoothstep(0.0, max(uShockwave.z, 0.5), sd)) * 0.18;
      vec3 shockCol = vec3(1.0, 0.93, 0.68);
      baseCol += shockCol * (sRing * 1.15 + sFill) * uShockwave.w;
    }

    // Exponential-feel horizon blend matching FogExp2
    float edgeFade = 1.0 - smoothstep(uArenaRadius - 3.5, uArenaRadius + 0.8, distCenter);
    float fogFactor = 1.0 - exp(-pow(camDist * 0.0175, 2.0));
    baseCol = mix(uFogColor, baseCol, edgeFade);
    baseCol = mix(baseCol, uFogColor, clamp(fogFactor * 0.72, 0.0, 0.92));

    gl_FragColor = vec4(baseCol, 1.0);
  }
`;

export function createWakeWaterUniforms() {
  const strengths = new Float32Array(MAX_RIPPLES);
  return {
    uTime: { value: 0 },
    uPlayerPos: { value: new THREE.Vector2(0, 0) },
    uSafeRadius: { value: SAFE_SHRINE_RADIUS },
    uArenaRadius: { value: ARENA_RADIUS },
    uFogColor: { value: new THREE.Color('#3b2530') },
    uRipples: {
      value: Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4(0, 0, 99, 1)),
    },
    uRippleStrength: { value: strengths },
    uShockwave: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
}
