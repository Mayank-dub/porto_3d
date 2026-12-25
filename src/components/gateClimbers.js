import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Normalize geometry to non-indexed (position + normal + optional color) so mergeGeometries never fails
function prepPart(geo, wantColor = false) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (geo.index) geo.dispose();
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!wantColor && g.attributes.color) g.deleteAttribute('color');
  return g;
}

// Create a single gently cupped, pointed ivy leaf lying in local XZ facing outward (+Z)
function createIvyLeafGeometry(length, width, colorHex) {
  const c = new THREE.Color(colorHex);
  const w = width * 0.5;
  const l = length;

  // 4-triangle diamond-ovate leaf with slight mid-vein cup & natural droop
  const v0 = [0, 0, 0];                        // stem attachment
  const vL = [-w, 0.012 * l, l * 0.42];        // left lobe (slightly cupped up)
  const vR = [w, 0.012 * l, l * 0.42];         // right lobe
  const vM = [0, -0.028 * l, l * 0.48];        // center midrib crease
  const vT = [0, -0.18 * l, l];                // gently drooping pointed tip

  const positions = [
    ...v0, ...vL, ...vM,
    ...v0, ...vM, ...vR,
    ...vL, ...vT, ...vM,
    ...vM, ...vT, ...vR,
  ];
  const colors = [];
  for (let i = 0; i < 12; i++) {
    // Slightly brighten outer tips for soft dappled Ghibli shading
    const isTip = i === 7 || i === 10;
    const boost = isTip ? 1.16 : 1.0;
    colors.push(
      Math.min(1, c.r * boost),
      Math.min(1, c.g * boost),
      Math.min(1, c.b * boost)
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

// Deterministic pseudo-random helper so vines look organic yet stay identical every reload
function hash01(seed) {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Generates merged climbing vine stems, lush vertex-colored ivy leaves, and sparse sunset buds
 * wrapping tightly around a single vertical (or parent-tilted) pillar leg.
 *
 * @param {object} opts
 * @param {number} opts.yStart        Bottom Y (local) where vines emerge from waterline
 * @param {number} opts.yEnd          Top Y (local) — ~40% of total gate height
 * @param {function} opts.radiusAtY   (y) => pillar outer radius at height y
 * @param {number} [opts.strandCount] Number of spiraling vine stems per leg (default 2)
 * @param {number} [opts.stemRadius]  Main vine tube radius
 * @param {number} [opts.leafSize]    Base leaf length scale
 * @param {number} [opts.leavesPerStrand] Number of leaves scattered per vine strand
 * @param {number} [opts.turns]       Spiral turns from yStart -> yEnd
 * @param {number} [opts.seed]        Deterministic per-leg seed
 * @param {number} [opts.budCount]    Tiny cream/peach blossoms on upper half of vines
 * @returns {{ stemGeo: BufferGeometry, leafGeo: BufferGeometry, budGeo: BufferGeometry | null }}
 */
export function buildPillarClimbers({
  yStart = 0.0,
  yEnd = 1.85,
  radiusAtY,
  strandCount = 2,
  stemRadius = 0.014,
  leafSize = 0.14,
  leavesPerStrand = 22,
  turns = 1.85,
  seed = 1.0,
  budCount = 5,
}) {
  const stemParts = [];
  const leafParts = [];
  const budParts = [];

  const leafPalette = ['#2f5228', '#3e662e', '#4f7a34', '#668c3c', '#7fa149'];
  const budPalette = ['#ffe7d1', '#ffd0c4', '#fff2df'];

  const tmpPos = new THREE.Vector3();
  const tmpMat = new THREE.Matrix4();
  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();

  let budsPlaced = 0;

  for (let s = 0; s < strandCount; s++) {
    const startAngle = hash01(seed * 7.3 + s * 13.7) * Math.PI * 2;
    const dir = s % 2 === 0 ? 1 : -1;
    const strandTurns = turns * (0.82 + hash01(seed + s * 5.1) * 0.36);
    const strandTopFrac = s === 0 ? 1.0 : (0.76 + hash01(seed * 3.1 + s) * 0.22);
    const strandEndY = yStart + (yEnd - yStart) * strandTopFrac;

    // Sample smooth helical vine curve hugging tightly around the pillar
    const pts = [];
    const samples = 18;
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const y = THREE.MathUtils.lerp(yStart, strandEndY, t);
      const wobble = Math.sin(t * 9.5 + seed + s * 2.1) * 0.16;
      const ang = startAngle + dir * t * strandTurns * Math.PI * 2 + wobble;
      const r = radiusAtY(y) + stemRadius * 0.72 + Math.sin(t * 7.2 + s) * 0.008;
      pts.push(new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r));
    }

    const curve = new THREE.CatmullRomCurve3(pts);
    const thickness = stemRadius * (s === 0 ? 1.0 : 0.78);
    const tube = new THREE.TubeGeometry(curve, 22, thickness, 5, false);
    stemParts.push(prepPart(tube, false));

    // Populate lush overlapping ivy leaves along the spiral
    for (let l = 0; l < leavesPerStrand; l++) {
      const u = 0.04 + (l / Math.max(1, leavesPerStrand - 1)) * 0.93;
      curve.getPointAt(u, tmpPos);
      const outAng = Math.atan2(tmpPos.x, tmpPos.z);

      // Slight random fan outward on either side of the stem
      const sideSign = l % 2 === 0 ? 1 : -1;
      const jitter = (hash01(seed * 19.3 + s * 41 + l * 3.7) - 0.5) * 0.55;
      const scaleJitter = 0.74 + hash01(seed * 11.7 + s * 17 + l * 5.9) * 0.56;
      // Leaves taper subtly smaller near the delicate climbing tip
      const tipScale = 1.0 - Math.pow(u, 2.2) * 0.32;
      const lLen = leafSize * scaleJitter * tipScale;
      const lWid = lLen * 0.76;

      // Pick richer darker greens near the wet base, sunlit olive-sage higher up
      const colIdx = Math.min(
        leafPalette.length - 1,
        Math.floor((u * 0.72 + hash01(seed + l * 2.9 + s) * 0.28) * leafPalette.length)
      );
      const leaf = createIvyLeafGeometry(lLen, lWid, leafPalette[colIdx]);

      const pitch = 0.30 + hash01(seed + l * 7.1) * 0.42; // gentle natural downward droop
      const yaw = outAng + sideSign * (0.38 + Math.abs(jitter) * 0.55);
      const roll = sideSign * (0.18 + jitter * 0.45);
      tmpEuler.set(pitch, yaw, roll, 'YXZ');
      tmpQuat.setFromEuler(tmpEuler);

      // Offset slightly outside stem center so leaves sit cleanly on top of the vine
      const rOff = 0.014;
      tmpMat.compose(
        new THREE.Vector3(
          tmpPos.x + Math.sin(outAng) * rOff,
          tmpPos.y,
          tmpPos.z + Math.cos(outAng) * rOff
        ),
        tmpQuat,
        new THREE.Vector3(1, 1, 1)
      );
      leaf.applyMatrix4(tmpMat);
      leafParts.push(leaf);

      // Add sparse delicate cream/peach blossom buds on the sunlit upper half
      if (budsPlaced < budCount && u > 0.42 && l % Math.max(3, Math.floor(leavesPerStrand / 3)) === 1) {
        const bud = new THREE.DodecahedronGeometry(leafSize * 0.22, 0).toNonIndexed();
        if (bud.attributes.uv) bud.deleteAttribute('uv');
        const bc = new THREE.Color(budPalette[budsPlaced % budPalette.length]);
        const bCols = new Float32Array(bud.attributes.position.count * 3);
        for (let k = 0; k < bud.attributes.position.count; k++) {
          bCols[k * 3] = bc.r;
          bCols[k * 3 + 1] = bc.g;
          bCols[k * 3 + 2] = bc.b;
        }
        bud.setAttribute('color', new THREE.BufferAttribute(bCols, 3));
        bud.translate(
          tmpPos.x + Math.sin(outAng) * (rOff + 0.028),
          tmpPos.y + 0.015,
          tmpPos.z + Math.cos(outAng) * (rOff + 0.028)
        );
        budParts.push(bud);
        budsPlaced++;
      }
    }
  }

  const stemGeo = mergeGeometries(stemParts, false);
  stemParts.forEach((p) => p.dispose());
  stemGeo.computeVertexNormals();

  const leafGeo = mergeGeometries(leafParts, false);
  leafParts.forEach((p) => p.dispose());
  leafGeo.computeVertexNormals();

  const budGeo = budParts.length ? mergeGeometries(budParts, false) : null;
  if (budGeo) {
    budParts.forEach((p) => p.dispose());
    budGeo.computeVertexNormals();
  }

  return { stemGeo, leafGeo, budGeo };
}
