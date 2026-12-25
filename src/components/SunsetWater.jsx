import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const waterVertexShader = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec4 vClipPos;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vec4 clipPos = projectionMatrix * viewMatrix * worldPos;
    vClipPos = clipPos;
    gl_Position = clipPos;
  }
`;

const waterFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uLodScale;
  uniform vec3 uSunDir;
  varying vec3 vWorldPos;
  varying vec4 vClipPos;

  // 2D Hash & Value Noise for Painterly Cumulus Clouds
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  // Multi-octave fBm for broad, billowing cumulus cloud shapes
  float cloudFbm(vec2 p) {
    float v = 0.0;
    v += 0.58 * noise(p);
    v += 0.28 * noise(p * 2.02 + vec2(13.5, 42.1));
    v += 0.14 * noise(p * 4.05 + vec2(89.2, 17.8));
    return v;
  }

  // -------------------------------------------------------------
  // Studio Ghibli Komorebi: Dappled Canopy Sunlight
  // Simulates light filtering through unseen overhead branches & leaves:
  // - Alternating diagonal canopy bands along sun axis
  // - Broken, dappled leaf apertures with organic penumbra
  // - Gentle breeze flutter drifting the light flecks
  // -------------------------------------------------------------
  vec2 komorebiRot(vec2 v, float a) {
    float c = cos(a), s = sin(a);
    return vec2(v.x * c - v.y * s, v.x * s + v.y * c);
  }

  float getKomorebi(vec2 p, float time) {
    // 1. Gentle breeze fluttering the overhead canopy leaves
    vec2 breeze = vec2(
      sin(time * 0.75 + p.y * 0.22) * 0.32 + cos(time * 1.35) * 0.08,
      cos(time * 0.65 + p.x * 0.20) * 0.32 + sin(time * 1.20) * 0.08
    );
    vec2 kp = p + breeze;

    // 2. Alternating diagonal canopy bands cast by primary tree boughs
    // Sun direction: (-0.68, -0.73). Band axis is orthogonal: (-0.73, 0.68)
    float bandCoord = kp.x * -0.73 + kp.y * 0.68;
    float sunCoord  = kp.x *  0.68 + kp.y *  0.73;

    // Broad bough lanes (wavelength ~14-18m across the pond)
    float b1 = sin(bandCoord * 0.32 + sin(sunCoord * 0.20) * 1.5);
    float b2 = sin(bandCoord * 0.65 + 1.2) * 0.35;
    float band = clamp((b1 + b2) * 0.5 + 0.5, 0.0, 1.0);

    // 3. Broken, overlapping leaf cluster apertures
    vec2 p1 = kp * 0.75;
    vec2 p2 = komorebiRot(kp * 1.35, 0.78) + vec2(4.2, 7.9);
    vec2 p3 = komorebiRot(kp * 2.20, 1.35) + vec2(12.7, 3.4);

    float n1 = sin(p1.x) * cos(p1.y);
    float n2 = sin(p2.x + cos(p2.y * 1.2)) * cos(p2.y + sin(p2.x * 1.1));
    float n3 = sin(p3.x * 1.1) * cos(p3.y * 1.1);
    float leafNoise = (n1 * 0.50 + n2 * 0.35 + n3 * 0.15) * 0.5 + 0.5;

    // 4. Modulate canopy bands with leaf apertures:
    float threshold = 0.64 - band * 0.38;
    float sharpness = 0.26;
    return smoothstep(threshold - sharpness * 0.5, threshold + sharpness * 0.5, leafNoise);
  }

  // Crisp, bright pearl-like water twinkling (fast 1-hash + multiply pulse for smooth mobile FPS)
  float softTwinkleLayer(vec2 p, float scale, float speed, float time) {
    vec2 uv = p * scale;
    vec2 cell = floor(uv);
    vec2 f = fract(uv);

    float h1 = hash(cell);
    float h2 = fract(h1 * 17.31);
    float h3 = fract(h1 * 43.17);

    // Organic cell offset + slow ripple drift so pearls float naturally on the water
    vec2 center = vec2(0.18 + 0.64 * h1, 0.18 + 0.64 * h2);
    center += vec2(sin(time * 0.26 + h3 * 6.2831), cos(time * 0.22 + h1 * 6.2831)) * 0.04;

    float d = length(f - center);
    float halo = smoothstep(0.078, 0.0, d);
    float core = smoothstep(0.040, 0.012, d);

    // Dense scattering with crisp pearl flash (fast multiplies replace exp2/log2 pow)
    float sparsity = smoothstep(0.15, 0.56, h3);
    float s = sin(time * speed + h1 * 37.0 + h2 * 19.0) * 0.5 + 0.5;
    float s2 = s * s;
    float s4 = s2 * s2;
    float pulse = s4 * s4 * s2 * s;
    return (halo * 0.28 + core * 1.25) * pulse * sparsity;
  }

  void main() {
    vec2 p = vWorldPos.xz;
    float camDist = length(cameraPosition - vWorldPos);
    // Match exact PondWorld scene horizon fog (#df9c70) so transitions are 100% invisible
    vec3 fogColor = vec3(0.875, 0.612, 0.439);

    // Wide, continuous distance LOD fade (laptop is 20% gentler than mobile: ×1.2, zero seam!)
    float midStart = mix(24.0, 28.8, uLodScale);
    float farCut   = mix(52.0, 62.4, uLodScale);
    if (camDist >= farCut) {
      gl_FragColor = vec4(fogColor, 1.0);
      return;
    }
    float fogFactor = smoothstep(midStart, farCut, camDist);
    float detailLOD = 1.0 - fogFactor;

    // 1. Subtle, low-frequency water ripples (gentle swell wavelengths ~7-14m)
    // Low frequencies gently warp the reflected cloud shapes like wet gouache paint
    float w1 = sin(p.x * 0.45 + uTime * 0.40) * cos(p.y * 0.40 + uTime * 0.35);
    float w2 = sin((p.x * 0.70 + p.y * 0.65) * 0.85 - uTime * 0.55) * 0.55;
    float w3 = cos((p.x * 0.50 - p.y * 0.80) * 1.10 + uTime * 0.70) * 0.35;

    // Gentle normal gradient perturbation
    vec2 waveGrad = vec2((w1 + w2) * 0.024, (w2 + w3) * 0.024);
    vec3 normal = normalize(vec3(waveGrad.x, 1.0, waveGrad.y));

    // 2. View vector & reflection ray
    vec3 viewDir = normalize(cameraPosition - vWorldPos);

    // 3. Painterly Cumulus Cloud Reflections:
    // Broad scale (p * 0.038) + gentle wet gouache distortion
    vec2 warp = waveGrad * 2.8 + vec2(w1, w2) * 0.06;
    vec2 cloudUV = p * 0.038 + warp + vec2(uTime * 0.005, uTime * 0.002);

    // Natural glowing cumulus cloud puff anchored to screen top-left (NW) so clouds stay bathed in sunlight
    float sunlitPuff = smoothstep(0.85, 0.05, length((vClipPos.xy / max(vClipPos.w, 0.0001) * 0.5 + 0.5) - vec2(0.12, 0.88))) * 0.32;
    float rawCloud = cloudFbm(cloudUV) + sunlitPuff;
    // Soft, broad-edged cumulus cloud mask with feathered gouache boundaries
    float cloudCoverage = smoothstep(0.40, 0.72, rawCloud);

    // 4. 6-Stop Evening Twilight Gradient (blue-dominant from SE sweeping NW):
    //    SE Dark Blue -> Blue -> Pinkish -> Very Slight Reddish -> Orange -> NW Yellow
    vec3 colDarkBlue     = vec3(0.095, 0.195, 0.435); // #18326f (rich deep twilight blue at SE)
    vec3 colTwilightBlue = vec3(0.245, 0.485, 0.840); // #3f7cd6 (vivid evening blue dominating SE half)
    vec3 colEveningPink  = vec3(0.941, 0.584, 0.722); // #f095b8 (soft pinkish)
    vec3 colSlightRed    = vec3(0.898, 0.424, 0.435); // #e56c6f (very slight warm reddish blush)
    vec3 colSunsetOrange = vec3(1.000, 0.576, 0.251); // #ff9340 (sunset orange)
    vec3 colSunsetYellow = vec3(1.000, 0.855, 0.400); // #ffda66 (luminous golden yellow at NW)
    vec3 colSunGlow      = vec3(1.000, 0.820, 0.450); // #ffd173 (warm sun highlight)

    // Screen-space UV so the 6-stop twilight glow follows the screen diagonally NW -> SE
    // (0,1) = top-left (NW yellow), (1,0) = bottom-right (SE blue-dominant)
    vec2 screenUV = vClipPos.xy / max(vClipPos.w, 0.0001) * 0.5 + 0.5;
    float axis = ((1.0 - screenUV.x) + screenUV.y) * 0.5;
    // Tilt contour gently: blue reaches slightly higher in SW corner, slightly lower in NE corner
    float swLift = (1.0 - screenUV.x) * (1.0 - screenUV.y) * 0.22;
    float neDrop = screenUV.x * screenUV.y * 0.22;
    // Very broad, gentle SE pull so the deepening stays seamless
    float seCornerPull = smoothstep(1.05, 0.0, length(screenUV - vec2(1.0, 0.0))) * 0.16;
    float tZone = clamp(axis - seCornerPull - swLift + neDrop, 0.0, 1.0);

    // Wide overlapping watercolor transitions for subtle NW -> SE color change
    float bBlue   = smoothstep(0.08, 0.54, tZone);
    float bPink   = smoothstep(0.32, 0.72, tZone);
    float bRed    = smoothstep(0.52, 0.80, tZone);
    float bOrange = smoothstep(0.64, 0.92, tZone);
    float bYellow = smoothstep(0.76, 1.00, tZone);

    vec3 skyBase = mix(colDarkBlue, colTwilightBlue, bBlue);
    skyBase = mix(skyBase, colEveningPink, bPink);
    skyBase = mix(skyBase, colSlightRed, bRed * 0.48); // whisper-soft reddish blush
    skyBase = mix(skyBase, colSunsetOrange, bOrange);
    skyBase = mix(skyBase, colSunsetYellow, bYellow);

    // Cumulus clouds catch golden-yellow in NW, warm rose/peach mid-pond, cool twilight blue near SW
    vec3 cloudHighlight = mix(vec3(0.44, 0.60, 0.86), vec3(1.00, 0.80, 0.86), bPink);
    cloudHighlight = mix(cloudHighlight, colSunGlow, bOrange);
    cloudHighlight = mix(cloudHighlight, vec3(1.00, 0.94, 0.72), bYellow);
    vec3 cloudTint = mix(skyBase, cloudHighlight, 0.55);
    vec3 reflectedSkyFilm = mix(skyBase, cloudTint, cloudCoverage * 0.72);

    // Soft, warm golden-peach sun gleam along low-frequency swells
    vec3 halfVec = normalize(uSunDir + viewDir);
    float NdotH = max(dot(normal, halfVec), 0.0);
    float softSunGleam = pow(NdotH, 22.0) * 0.35 + pow(NdotH, 68.0) * 0.65;

    // 5. Studio Ghibli Komorebi (Dappled Canopy Light on Water Surface):
    float komorebi = getKomorebi(p, uTime);
    vec3 colCanopyShade = mix(skyBase * 0.70, vec3(0.20, 0.28, 0.46), 0.32);
    vec3 shadeFilm = mix(colCanopyShade, skyBase, 0.55);
    vec3 sunlitFilm = reflectedSkyFilm + colSunGlow * (0.14 * bYellow + 0.09 * bOrange + 0.04 * bPink);
    reflectedSkyFilm = mix(shadeFilm, sunlitFilm, komorebi);

    // Sun gleam sparkles strongest toward the yellow/orange NW horizon
    reflectedSkyFilm += colSunGlow * (softSunGleam * smoothstep(0.25, 0.98, tZone) * (0.18 + 0.82 * komorebi)) * detailLOD;

    // 6. Subtle Translucent Pond Water Body softly tinted by the evening sky reflection
    vec3 colMuddySilt  = vec3(0.36, 0.29, 0.20); // warm suspended river silt
    vec3 colMuddyShade = vec3(0.24, 0.20, 0.15); // deep shaded pond floor tint
    float siltDrift = (sin(p.x * 0.18 + p.y * 0.15 + uTime * 0.10) * cos(p.x * 0.12 - p.y * 0.16 - uTime * 0.08) * 0.5 + 0.5) * detailLOD;
    vec3 waterBodyColor = mix(colMuddyShade, colMuddySilt, siltDrift * 0.6 + 0.4);
    waterBodyColor = mix(waterBodyColor, skyBase * 0.78, mix(0.72, 0.46, bPink));

    // 7. Dual-Layer "Sky Gradient Reflection + Translucent Pond Volume":
    float NdotV = max(dot(viewDir, normal), 0.0);
    float fresnel = pow(1.0 - NdotV, 2.2);

    // Stronger reflection weight on the SE side so the pond reads blue-dominant while staying translucent
    float baseRefl = mix(0.56, 0.40, bPink);
    float skyReflectionWeight = clamp(baseRefl + fresnel * 1.15 + cloudCoverage * 0.35, baseRefl, 1.0);
    vec3 finalWaterColor = mix(waterBodyColor, reflectedSkyFilm, skyReflectionWeight);

    // Balanced translucency keeps koi, pebbles, and caustics clearly visible beneath the colored surface
    float baseAlpha = mix(0.46, 0.54, komorebi) + (1.0 - bPink) * 0.06 + siltDrift * 0.04 + cloudCoverage * 0.07;
    float alpha = mix(baseAlpha, 0.90, clamp(fresnel * 1.25, 0.0, 1.0));

    // 8. Crisp Pearlescent Water Twinkling (2 layers & distance cutoff on mobile, 3 on desktop)
    float twMaxDist = mix(26.0, 42.0, uLodScale);
    if (camDist < twMaxDist) {
      float twFade = 1.0 - smoothstep(twMaxDist * 0.65, twMaxDist, camDist);
      float tw1 = softTwinkleLayer(p + waveGrad * 2.0, 1.55, 0.78, uTime);
      float tw2 = softTwinkleLayer(p + vec2(3.7, 9.1) + waveGrad * 1.6, 2.65, 1.02, uTime + 11.4);
      float tw3 = uLodScale > 0.5
        ? softTwinkleLayer(p + vec2(-5.2, 4.3) + waveGrad * 1.3, 3.85, 1.28, uTime + 23.8)
        : 0.0;
      float twSum = uLodScale > 0.5
        ? (tw1 * 0.85 + tw2 * 0.78 + tw3 * 0.68)
        : (tw1 * 0.95 + tw2 * 0.92);
      float twMask = twSum * detailLOD * twFade * smoothstep(0.4, 2.2, camDist);
      twMask *= mix(0.88, 1.25, komorebi * 0.50 + tZone * 0.50);
      vec3 pearlBase = vec3(1.00, 0.99, 0.985);
      vec3 pearlTint = mix(vec3(0.92, 0.96, 1.00), vec3(1.00, 0.96, 0.90), smoothstep(0.25, 0.90, tZone));
      vec3 twColor = mix(pearlBase, pearlTint, 0.25);
      finalWaterColor += twColor * twMask * 0.95;
      alpha = min(1.0, alpha + twMask * 0.34);
    }

    // Subtle continuous horizon fade blending smoothly to 100% fogColor at farCut (zero hard ring)
    finalWaterColor = mix(finalWaterColor, fogColor, fogFactor);
    alpha = mix(alpha, 1.0, fogFactor);

    gl_FragColor = vec4(finalWaterColor, alpha);
  }
`;

export function SunsetWater({ onWaterClick }) {
  const waterMatRef = useRef();

  const isMobile = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(
      window.matchMedia?.('(pointer: coarse)').matches ||
      (navigator?.maxTouchPoints || 0) > 1
    );
  }, []);

  const waterUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uLodScale: { value: isMobile ? 0.0 : 1.0 },
      // Low-angle directional sun toward the upper-left
      uSunDir: { value: new THREE.Vector3(-0.65, 0.28, -0.70).normalize() },
    }),
    [isMobile]
  );

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    if (waterMatRef.current) {
      waterMatRef.current.uniforms.uTime.value += dt;
    }
  });

  return (
    <group>
      {/* Glossy Translucent Reflective Water Surface at y = 0 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} onPointerDown={onWaterClick}>
        <planeGeometry args={[80, 80]} />
        <shaderMaterial
          ref={waterMatRef}
          vertexShader={waterVertexShader}
          fragmentShader={waterFragmentShader}
          uniforms={waterUniforms}
          transparent
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

export default SunsetWater;
