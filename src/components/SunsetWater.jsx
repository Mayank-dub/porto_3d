import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const waterVertexShader = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const waterFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uLodScale;
  uniform vec3 uSunDir;
  varying vec3 vWorldPos;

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

    // Natural glowing cumulus cloud formation concentrated in the upper-left sunlit quadrant (-p.x - p.y > 0)
    float sunlitPuff = smoothstep(12.0, -14.0, p.x + p.y * 1.1) * 0.35;
    float rawCloud = cloudFbm(cloudUV) + sunlitPuff;
    // Soft, broad-edged cumulus cloud mask with feathered gouache boundaries
    float cloudCoverage = smoothstep(0.40, 0.72, rawCloud);

    // 4. 5pm Evening Golden-Hour Color Harmony:
    // - Warm 5pm orange-yellowish sun glow and soft golden peach highlights:
    vec3 colPeachCream    = vec3(0.976, 0.824, 0.635); // #f9d2a2 (soft 5pm golden peach)
    vec3 colSunGlow       = vec3(1.000, 0.776, 0.443); // #ffc671 (5pm warm orange-yellowish glow)
    vec3 colPlumMauve     = vec3(0.459, 0.314, 0.337); // #755056 (gentle mauve midtones)
    vec3 colSlateLavender = vec3(0.455, 0.541, 0.639); // #748aa3 (cool twilight slate in shaded areas)

    // Directional transition: Upper-left sunbeam (1.0) -> Midtones (0.5) -> Foreground/shaded (0.0)
    float tZone = clamp((-p.x * 0.045 - p.y * 0.045) + 0.45, 0.0, 1.0);

    vec3 skyBase;
    if (tZone < 0.5) {
      skyBase = mix(colSlateLavender, colPlumMauve, tZone / 0.5);
    } else {
      skyBase = mix(colPlumMauve, colPeachCream, (tZone - 0.5) / 0.5);
    }

    // Cumulus clouds catch the sunlit golden-cream highlight in the upper-left
    vec3 cloudTint = mix(skyBase + vec3(0.08, 0.05, 0.07), colSunGlow, smoothstep(0.35, 0.85, tZone));
    vec3 reflectedSkyFilm = mix(skyBase, cloudTint, cloudCoverage * 0.82);

    // Soft, warm golden-peach sun gleam along low-frequency swells
    vec3 halfVec = normalize(uSunDir + viewDir);
    float NdotH = max(dot(normal, halfVec), 0.0);
    float softSunGleam = pow(NdotH, 22.0) * 0.35 + pow(NdotH, 68.0) * 0.65;

    // 5. Studio Ghibli Komorebi (Dappled Canopy Light on Water Surface):
    // Alternating bands of warm sunlight filtering through overhead tree boughs & cool canopy shade
    float komorebi = getKomorebi(p, uTime);

    // A. Sunlit patches: vibrant golden-hour sun warmth, bright sky film reflections, sparkling sun gleam
    // B. Cool canopy shade bands: sheltered under overhead foliage, tranquil cool slate-mauve twilight tone
    vec3 colCanopyShade = vec3(0.36, 0.42, 0.48); // cool forest slate-mauve canopy shade
    vec3 shadeFilm = mix(colCanopyShade, skyBase, 0.45);
    vec3 sunlitFilm = reflectedSkyFilm + colSunGlow * 0.16;
    reflectedSkyFilm = mix(shadeFilm, sunlitFilm, komorebi);

    // Sun gleam along surface waves is blocked by canopy branches in the shade, sparkling in light
    reflectedSkyFilm += colSunGlow * (softSunGleam * tZone * (0.12 + 0.88 * komorebi)) * detailLOD;

    // 6. Studio Ghibli Natural Pond Turbidity (Slightly Muddy Silt Water Body):
    // Warm earthy amber-umber with gentle olive-silt undertones
    vec3 colMuddySilt  = vec3(0.36, 0.29, 0.20); // #5c4a33 (warm suspended river silt)
    vec3 colMuddyShade = vec3(0.24, 0.20, 0.15); // #3d3326 (deep shaded muddy water)

    // Gentle organic silt turbidity drift across the pond
    float siltDrift = (sin(p.x * 0.18 + p.y * 0.15 + uTime * 0.10) * cos(p.x * 0.12 - p.y * 0.16 - uTime * 0.08) * 0.5 + 0.5) * detailLOD;
    vec3 waterBodyColor = mix(colMuddyShade, colMuddySilt, siltDrift * 0.6 + 0.4);

    // 7. Dual-Layer "Sky Reflection + Muddy Water Volume" Transparency:
    float NdotV = max(dot(viewDir, normal), 0.0);
    float fresnel = pow(1.0 - NdotV, 2.2);

    // Looking downward: warm slightly muddy water volume shows through;
    // At grazing angles (high fresnel) or cloud areas: sky reflection film dominates
    float skyReflectionWeight = clamp(fresnel * 1.35 + cloudCoverage * 0.50, 0.20, 1.0);
    vec3 finalWaterColor = mix(waterBodyColor, reflectedSkyFilm, skyReflectionWeight);

    // Balanced translucency: slightly muddy water veils the bed with soft organic turbidity
    float baseAlpha = mix(0.38, 0.46, komorebi) + siltDrift * 0.06 + cloudCoverage * 0.10;
    float alpha = mix(baseAlpha, 0.88, clamp(fresnel * 1.25, 0.0, 1.0));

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
