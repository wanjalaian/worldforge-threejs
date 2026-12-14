import * as THREE from 'three';
import { createRng, randRange, noise3D } from './noise.js';

const GOLDEN_ANGLE = 2.399963229728653; // ~137.508 deg
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Compute crown length multiplier based on normalized height t along parent trunk
function crownProfile(t, shape) {
  switch (shape) {
    case 'conical':
      return clamp(1.15 - t * 0.78, 0.22, 1.15);
    case 'layered':
      return 0.65 + 0.45 * Math.sin(t * Math.PI * 0.9 + 0.2) + 0.14 * Math.sin(t * 14.0);
    case 'oval':
      return 0.42 + 0.68 * Math.sin(t * Math.PI * 0.92 + 0.15);
    case 'dome':
    default:
      return 0.55 + 0.55 * Math.sin(Math.pow(t, 0.7) * Math.PI * 0.92 + 0.22);
  }
}

// Create a single curved 3D leaf cluster geometry (not a flat quad!)
export function createLeafClusterGeometry(leafStyle) {
  if (leafStyle === 'fern') {
    // Arched 3D pinnate fern frond with central V-camber and graceful droop
    const segsLen = 8;
    const segsWid = 2;
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i <= segsLen; i++) {
      const t = i / segsLen; // 0 at base -> 1 at tip
      const z = t * 1.35;
      const archY = Math.sin(t * Math.PI * 0.78) * 0.42 - t * t * 0.36;
      const width = 0.48 * (0.28 + 0.72 * Math.sin(Math.pow(t, 0.65) * Math.PI * 0.92 + 0.1));

      for (let j = 0; j <= segsWid; j++) {
        const s = j / segsWid; // 0 left, 0.5 center, 1 right
        const x = (s - 0.5) * 2 * width;
        const camberY = -Math.abs(s - 0.5) * 0.08;
        positions.push(x, archY + camberY, z);
        normals.push((s - 0.5) * 0.3, 1, -t * 0.35);
        uvs.push(s, t);
      }
    }

    const row = segsWid + 1;
    for (let i = 0; i < segsLen; i++) {
      for (let j = 0; j < segsWid; j++) {
        const a = i * row + j;
        const b = a + 1;
        const c = (i + 1) * row + j;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  if (leafStyle === 'willow') {
    // 4 gracefully arched, outward-splayed cascading willow frond streams (replaces stiff flat curtains!)
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];
    let vOff = 0;

    const fronds = [
      { ang: 0.0,   flare: 0.32, len: 1.32, halfW: 0.36 },
      { ang: 1.57,  flare: 0.28, len: 1.24, halfW: 0.34 },
      { ang: 3.14,  flare: 0.34, len: 1.28, halfW: 0.36 },
      { ang: 4.71,  flare: 0.26, len: 1.18, halfW: 0.32 },
    ];
    for (const f of fronds) {
      const ca = Math.cos(f.ang);
      const sa = Math.sin(f.ang);
      const rows = 5;
      for (let r = 0; r <= rows; r++) {
        const t = r / rows; // 0 top anchor -> 1 trailing tip
        // Fountain-like curve: arches gently outward then cascades down
        const y = 0.08 * Math.sin(t * Math.PI * 0.5) - t * t * 0.35 - t * f.len * 0.78;
        const out = Math.sin(Math.min(1, t * 1.35) * Math.PI * 0.5) * f.flare;
        const hw = f.halfW * (0.7 + 0.35 * Math.sin(t * Math.PI * 0.85));
        for (let c = 0; c <= 1; c++) {
          const sx = c === 0 ? -hw : hw;
          const x = sx * ca + out * sa;
          const z = sx * sa - out * ca;
          positions.push(x, y, z);
          normals.push(sa * 0.8, 0.35, -ca * 0.8);
          uvs.push(c, 1 - t);
        }
      }
      for (let r = 0; r < rows; r++) {
        const a = vOff + r * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, c, b, b, c, d);
      }
      vOff += (rows + 1) * 2;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  // Broadleaf / Pine / Bush: 5 deeply arched, radially-staggered 3D botanical sprigs
  // Eliminates the "flat intersecting sheets" look from every angle (including ground-up FPS view!)
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  let vOff = 0;

  const planes = [
    { rotY: 0.0,  tiltX: 0.48, rollZ: 0.12, arch: 0.28, cup: 0.22, scale: 0.92, offset: [0, 0, 0] },
    { rotY: 1.26, tiltX: 0.62, rollZ: -0.18, arch: 0.30, cup: 0.24, scale: 0.86, offset: [0.06, 0.08, -0.04] },
    { rotY: 2.51, tiltX: 0.54, rollZ: 0.22, arch: 0.26, cup: 0.22, scale: 0.88, offset: [-0.06, 0.12, 0.05] },
    { rotY: 3.77, tiltX: 0.72, rollZ: -0.15, arch: 0.32, cup: 0.25, scale: 0.82, offset: [0.04, 0.04, 0.06] },
    { rotY: 5.03, tiltX: 0.32, rollZ: 0.08, arch: 0.24, cup: 0.20, scale: 0.78, offset: [-0.03, 0.18, -0.05] },
  ];

  const m = new THREE.Matrix4();
  const qY = new THREE.Quaternion();
  const qX = new THREE.Quaternion();
  const qZ = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const Z_AXIS = new THREE.Vector3(0, 0, 1);

  for (const pl of planes) {
    qY.setFromAxisAngle(UP, pl.rotY);
    qX.setFromAxisAngle(RIGHT, pl.tiltX);
    qZ.setFromAxisAngle(Z_AXIS, pl.rollZ);
    m.makeRotationFromQuaternion(qY.multiply(qX).multiply(qZ));

    // 3x3 deeply arched & V-folded sprig card (organic 3D botanical bend, never a flat sheet)
    const gs = 2;
    for (let iy = 0; iy <= gs; iy++) {
      const ty = iy / gs; // 0 bottom (stem) -> 1 top (tip)
      for (let ix = 0; ix <= gs; ix++) {
        const tx = ix / gs; // 0 left -> 1 right
        const dx = tx - 0.5;
        const lx = dx * 0.96 * pl.scale;
        const ly = (ty - 0.12) * 0.96 * pl.scale;
        // Strong organic arch droop toward tip + V-camber across leaf blade width
        const archZ = Math.sin(ty * Math.PI * 0.85) * pl.arch * pl.scale - ty * ty * pl.arch * 0.65 * pl.scale;
        const cupZ = -Math.abs(dx) * pl.cup * pl.scale;
        const lz = archZ + cupZ;

        v.set(lx, ly, lz).applyMatrix4(m);
        v.x += pl.offset[0];
        v.y += pl.offset[1];
        v.z += pl.offset[2];
        n.set(dx * 0.65, 0.45 + ty * 0.25, 0.9).normalize().applyMatrix4(m);
        positions.push(v.x, v.y, v.z);
        normals.push(n.x, n.y, n.z);
        uvs.push(tx, ty);
      }
    }

    const row = gs + 1;
    for (let iy = 0; iy < gs; iy++) {
      for (let ix = 0; ix < gs; ix++) {
        const a = vOff + iy * row + ix;
        const b = a + 1;
        const c = vOff + (iy + 1) * row + ix;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
    vOff += row * row;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

// Main procedural botanical generator: returns merged wood BufferGeometry + leaf instance transforms
export function generateFoliageData(params) {
  const rng = createRng(params.seed);

  // Accumulators for merged wood BufferGeometry
  const woodPos = [];
  const woodNorm = [];
  const woodUv = [];
  const woodColor = [];
  const woodWind = [];
  const woodIndices = [];
  let woodVertCount = 0;

  // Leaf spawn points collected from outer branches/twigs
  const leafAnchors = [];

  const maxH = Math.max(1.2, params.trunkHeight);

  // Helper to extrude a curved, tapered, organic branch tube and optionally spawn child branches
  function buildBranch({
    origin,
    direction,
    length,
    radiusStart,
    radiusEnd,
    level,
    parentWind,
    radialSegs,
    lengthSegs,
    isTrunk = false,
  }) {
    const dir = direction.clone().normalize();
    const pos = origin.clone();
    const stepLen = length / lengthSegs;

    // Initial orthonormal frame via stable perpendicular vector
    let side = Math.abs(dir.y) < 0.92 ? new THREE.Vector3().crossVectors(dir, UP).normalize() : new THREE.Vector3().crossVectors(dir, RIGHT).normalize();
    let bitangent = new THREE.Vector3().crossVectors(side, dir).normalize();

    const spinePoints = [];
    const spineDirs = [];
    const spineRadii = [];
    const spineWinds = [];

    const noisePhase = randRange(rng, 0, 100);
    const rootPhase = randRange(rng, 0, Math.PI * 2);
    const prevDir = dir.clone();
    const rotQuat = new THREE.Quaternion();

    for (let i = 0; i <= lengthSegs; i++) {
      const t = i / lengthSegs;

      // Radius taper + fluted organic root flare at trunk base
      let r = lerp(radiusStart, radiusEnd, Math.pow(t, 0.85));
      if (isTrunk && params.rootFlare > 0 && t < 0.28) {
        const flareT = Math.pow(1 - t / 0.28, 2.2);
        r *= 1 + params.rootFlare * flareT * 0.95;
      }

      const heightNorm = clamp(pos.y / maxH, 0, 1.5);
      const windW = clamp(parentWind + Math.pow(heightNorm, 1.45) * 0.72 + level * 0.14 * t, 0, 1.35);

      spinePoints.push(pos.clone());
      spineDirs.push(dir.clone());
      spineRadii.push(r);
      spineWinds.push(windW);

      // Parallel transport frame to prevent twist
      if (i > 0) {
        rotQuat.setFromUnitVectors(prevDir, dir);
        side.applyQuaternion(rotQuat).normalize();
        bitangent.crossVectors(side, dir).normalize();
        prevDir.copy(dir);
      }

      // Emit ring vertices
      const vCoord = (t * length) / Math.max(0.18, radiusStart * 5.2);
      // Natural AO: dark near ground contact & branch forks, lighter toward upper crown
      const baseAO = isTrunk ? lerp(0.54, 0.95, clamp(t * 4.0, 0, 1)) : lerp(0.68, 0.98, clamp(t * 2.2, 0, 1));
      const levelAO = clamp(1.0 - level * 0.05, 0.78, 1.0);
      const ao = baseAO * levelAO;

      for (let j = 0; j <= radialSegs; j++) {
        const u = j / radialSegs;
        const theta = u * Math.PI * 2;
        const ct = Math.cos(theta);
        const st = Math.sin(theta);

        // Fluted root buttresses on trunk base
        let localR = r;
        if (isTrunk && params.rootFlare > 0 && t < 0.25) {
          const flareT = Math.pow(1 - t / 0.25, 2.0);
          const flute = Math.sin(theta * params.rootCount + rootPhase) * 0.5 + 0.5;
          localR *= 1 + params.rootFlare * flareT * flute * 0.52;
        }

        const nx = side.x * ct + bitangent.x * st;
        const ny = side.y * ct + bitangent.y * st;
        const nz = side.z * ct + bitangent.z * st;

        woodPos.push(pos.x + nx * localR, pos.y + ny * localR, pos.z + nz * localR);
        woodNorm.push(nx, ny, nz);
        woodUv.push(u * Math.max(1, Math.round(radiusStart * 6)), vCoord);
        // Slight vertical sun tint + AO
        woodColor.push(ao, ao * 0.99, ao * 0.97);
        woodWind.push(windW);
      }

      // Advance spine
      if (i < lengthSegs) {
        const gn = params.gnarliness * (0.45 + level * 0.35);
        const nx = noise3D(pos.x * 0.75 + noisePhase, pos.y * 0.75, pos.z * 0.75);
        const ny = noise3D(pos.x * 0.75, pos.y * 0.75 + noisePhase, pos.z * 0.75);
        const nz = noise3D(pos.x * 0.75, pos.y * 0.75, pos.z * 0.75 + noisePhase);

        dir.x += nx * gn * 0.34;
        dir.y += ny * gn * 0.16;
        dir.z += nz * gn * 0.34;

        // Phototropism (reaching upward toward light) vs gravity droop
        if (!isTrunk) {
          const droopAmt = params.droop * (0.28 + t * 0.95) * (level >= 2 ? 1.25 : 0.85);
          dir.y -= droopAmt * 0.35;
          dir.y += params.phototropism * (1 - t * 0.35) * 0.22;
        } else {
          // Slight gentle upward correction for trunks
          dir.y += 0.18;
        }

        dir.normalize();
        pos.addScaledVector(dir, stepLen);
      }
    }

    // Stitch ring triangles
    const ringStride = radialSegs + 1;
    for (let i = 0; i < lengthSegs; i++) {
      for (let j = 0; j < radialSegs; j++) {
        const a = woodVertCount + i * ringStride + j;
        const b = a + 1;
        const c = a + ringStride;
        const d = c + 1;
        woodIndices.push(a, c, b, b, c, d);
      }
    }
    woodVertCount += (lengthSegs + 1) * ringStride;

    // Spawn child branches if within branchLevels
    if (level < params.branchLevels) {
      const childCount =
        level === 0
          ? params.branchDensity
          : level === 1
          ? params.subBranchDensity
          : params.twigDensity;

      const startT = isTrunk ? params.branchStart : 0.24;
      const endT = isTrunk ? 0.96 : 0.95;
      let phi = randRange(rng, 0, Math.PI * 2);

      for (let b = 0; b < childCount; b++) {
        const frac = childCount > 1 ? b / (childCount - 1) : 0.5;
        const t = clamp(lerp(startT, endT, frac) + randRange(rng, -0.04, 0.04), startT * 0.85, 0.98);
        const fIdx = t * lengthSegs;
        const i0 = Math.min(lengthSegs - 1, Math.floor(fIdx));
        const i1 = i0 + 1;
        const alpha = fIdx - i0;

        const bOrigin = new THREE.Vector3().lerpVectors(spinePoints[i0], spinePoints[i1], alpha);
        const pDir = new THREE.Vector3().lerpVectors(spineDirs[i0], spineDirs[i1], alpha).normalize();
        const pRad = lerp(spineRadii[i0], spineRadii[i1], alpha);
        const pWind = lerp(spineWinds[i0], spineWinds[i1], alpha);

        // Golden-angle phyllotaxis around parent axis
        phi += GOLDEN_ANGLE + randRange(rng, -0.38, 0.38);

        // Build perpendicular frame around parent tangent
        const perpA = Math.abs(pDir.y) < 0.92
          ? new THREE.Vector3().crossVectors(pDir, UP).normalize()
          : new THREE.Vector3().crossVectors(pDir, RIGHT).normalize();
        const perpB = new THREE.Vector3().crossVectors(pDir, perpA).normalize();
        const radialDir = new THREE.Vector3()
          .addScaledVector(perpA, Math.cos(phi))
          .addScaledVector(perpB, Math.sin(phi))
          .normalize();

        const angleRad = THREE.MathUtils.degToRad(
          clamp(params.branchAngle + randRange(rng, -11, 11) - (isTrunk ? t * 14 : 0), 15, 86)
        );
        const childDir = new THREE.Vector3()
          .addScaledVector(pDir, Math.cos(angleRad))
          .addScaledVector(radialDir, Math.sin(angleRad))
          .normalize();

        const profileMult = isTrunk ? crownProfile(frac, params.crownShape) : lerp(1.05, 0.58, frac);
        const childLen = length * params.branchLengthRatio * profileMult * randRange(rng, 0.82, 1.18);
        const childRadStart = Math.max(0.008, pRad * params.branchRadiusRatio * randRange(rng, 0.85, 1.05));
        const childRadEnd = Math.max(0.004, childRadStart * (level + 1 >= params.branchLevels ? 0.25 : 0.42));

        buildBranch({
          origin: bOrigin,
          direction: childDir,
          length: childLen,
          radiusStart: childRadStart,
          radiusEnd: childRadEnd,
          level: level + 1,
          parentWind: pWind,
          radialSegs: level === 0 ? 7 : level === 1 ? 5 : 4,
          lengthSegs: level === 0 ? 7 : level === 1 ? 5 : 4,
          isTrunk: false,
        });
      }
    }

    // Attach leaf anchors on outermost levels (and tip of parent branches)
    const shouldCarryLeaves =
      level >= params.branchLevels ||
      (params.branchLevels >= 2 && level === params.branchLevels - 1);

    if (shouldCarryLeaves) {
      const count = level >= params.branchLevels
        ? Math.max(2, Math.round(params.leafDensity * 0.52))
        : Math.max(1, Math.round(params.leafDensity * 0.22));

      for (let k = 0; k < count; k++) {
        const t = clamp(lerp(0.28, 1.0, (k + randRange(rng, 0, 0.9)) / count), 0.15, 1.0);
        const fIdx = t * lengthSegs;
        const i0 = Math.min(lengthSegs - 1, Math.floor(fIdx));
        const i1 = i0 + 1;
        const alpha = fIdx - i0;

        const lPos = new THREE.Vector3().lerpVectors(spinePoints[i0], spinePoints[i1], alpha);
        const lDir = new THREE.Vector3().lerpVectors(spineDirs[i0], spineDirs[i1], alpha).normalize();
        const lWind = lerp(spineWinds[i0], spineWinds[i1], alpha);

        // Slight offset around twig
        const jitter = params.leafSize * 0.24;
        lPos.x += randRange(rng, -jitter, jitter);
        lPos.y += randRange(rng, -jitter * 0.7, jitter * 0.85);
        lPos.z += randRange(rng, -jitter, jitter);

        leafAnchors.push({
          pos: lPos,
          dir: lDir,
          wind: lWind,
          scale: params.leafSize * randRange(rng, 0.76, 1.24),
        });
      }
    }
  }

  // ---------- Plant Type Dispatch ----------
  if (params.plantType === 'fern') {
    // Forest Fern Cluster: short woody basal rhizome + lush radiating arched fronds
    const frondCount = Math.max(8, Math.round(params.stemCount + params.leafDensity * 0.8));
    // Small woody crown mound at center
    buildBranch({
      origin: new THREE.Vector3(0, -0.04, 0),
      direction: new THREE.Vector3(0, 1, 0),
      length: 0.18,
      radiusStart: 0.14,
      radiusEnd: 0.08,
      level: 1,
      parentWind: 0,
      radialSegs: 7,
      lengthSegs: 3,
      isTrunk: false,
    });
    // Clear any accidental leaves from the rhizome
    leafAnchors.length = 0;

    let phi = randRange(rng, 0, Math.PI * 2);
    for (let i = 0; i < frondCount; i++) {
      const ringT = i / frondCount; // inner upright -> outer sprawling
      phi += GOLDEN_ANGLE + randRange(rng, -0.18, 0.18);
      const pitch = lerp(0.18, 0.88, ringT) + randRange(rng, -0.08, 0.08);
      const dir = new THREE.Vector3(
        Math.cos(phi) * Math.sin(pitch),
        Math.cos(pitch),
        Math.sin(phi) * Math.sin(pitch)
      ).normalize();

      leafAnchors.push({
        pos: new THREE.Vector3(Math.cos(phi) * 0.05, 0.06 + (1 - ringT) * 0.05, Math.sin(phi) * 0.05),
        dir,
        yaw: phi,
        pitch: lerp(-0.55, 0.15 + params.droop * 0.5, ringT),
        wind: 0.35 + ringT * 0.55,
        scale: params.leafSize * lerp(0.68, 1.25, Math.sin(ringT * Math.PI * 0.75 + 0.35)) * randRange(rng, 0.9, 1.12),
      });
    }
  } else {
    // Tree, Willow, or Multi-Stem Bush
    const stems = Math.max(1, Math.round(params.stemCount));
    for (let s = 0; s < stems; s++) {
      let origin = new THREE.Vector3(0, -0.04, 0);
      let dir = new THREE.Vector3(0, 1, 0);
      let h = params.trunkHeight;
      let r = params.trunkRadius;

      if (stems > 1) {
        const ang = (s / stems) * Math.PI * 2 + randRange(rng, -0.35, 0.35);
        const spread = params.plantType === 'bush' ? randRange(rng, 0.25, 0.65) : randRange(rng, 0.12, 0.28);
        origin.set(Math.cos(ang) * r * 1.4, -0.04, Math.sin(ang) * r * 1.4);
        dir.set(Math.cos(ang) * spread, 1, Math.sin(ang) * spread).normalize();
        h *= randRange(rng, 0.78, 1.08);
        r *= randRange(rng, 0.72, 1.02);
      } else {
        dir.set(randRange(rng, -0.04, 0.04), 1, randRange(rng, -0.04, 0.04)).normalize();
      }

      buildBranch({
        origin,
        direction: dir,
        length: h,
        radiusStart: r,
        radiusEnd: Math.max(0.015, r * (1 - params.trunkTaper)),
        level: 0,
        parentWind: 0,
        radialSegs: params.plantType === 'bush' ? 6 : 11,
        lengthSegs: params.plantType === 'bush' ? 6 : 12,
        isTrunk: true,
      });
    }
  }

  // Assemble merged wood BufferGeometry
  const woodGeometry = new THREE.BufferGeometry();
  woodGeometry.setAttribute('position', new THREE.Float32BufferAttribute(woodPos, 3));
  woodGeometry.setAttribute('normal', new THREE.Float32BufferAttribute(woodNorm, 3));
  woodGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(woodUv, 2));
  woodGeometry.setAttribute('color', new THREE.Float32BufferAttribute(woodColor, 3));
  woodGeometry.setAttribute('aWindWeight', new THREE.Float32BufferAttribute(woodWind, 1));
  woodGeometry.setIndex(woodIndices);
  woodGeometry.computeVertexNormals();
  woodGeometry.computeBoundingSphere();

  // Compute canopy centroid & radius for Unreal/SpeedTree spherical normal blending + inner AO
  const canopyCenter = new THREE.Vector3();
  if (leafAnchors.length > 0) {
    for (const a of leafAnchors) canopyCenter.add(a.pos);
    canopyCenter.divideScalar(leafAnchors.length);
  }
  let maxCanopyDist = 0.001;
  for (const a of leafAnchors) {
    const d = a.pos.distanceTo(canopyCenter);
    if (d > maxCanopyDist) maxCanopyDist = d;
  }

  // Cap leaf count cleanly so performance stays locked at 60 FPS on Radeon 555X
  const maxLeaves = 4200;
  let finalAnchors = leafAnchors;
  if (leafAnchors.length > maxLeaves) {
    const stride = leafAnchors.length / maxLeaves;
    finalAnchors = [];
    for (let i = 0; i < maxLeaves; i++) {
      finalAnchors.push(leafAnchors[Math.floor(i * stride)]);
    }
  }

  // Prepare per-instance data for InstancedMesh
  const count = finalAnchors.length;
  const matrices = new Float32Array(count * 16);
  const colors = new Float32Array(count * 3);
  const canopyNormals = new Float32Array(count * 3);
  const instanceWinds = new Float32Array(count);

  const baseCol = new THREE.Color(params.leafColor);
  const tipCol = new THREE.Color(params.leafTipColor);
  const tmpCol = new THREE.Color();
  const hsl = { h: 0, s: 0, l: 0 };

  const dummy = new THREE.Object3D();
  const outVec = new THREE.Vector3();
  const qAlign = new THREE.Quaternion();

  for (let i = 0; i < count; i++) {
    const a = finalAnchors[i];

    // Outward vector from canopy center for spherical normal & AO
    outVec.subVectors(a.pos, canopyCenter);
    const distNorm = clamp(outVec.length() / maxCanopyDist, 0, 1);
    if (outVec.lengthSq() < 1e-5) outVec.set(0, 1, 0);
    else outVec.normalize();
    // Gentle skyward lift for natural overhead lighting
    outVec.y = clamp(outVec.y * 0.85 + 0.35, -0.3, 1.0);
    outVec.normalize();

    canopyNormals[i * 3] = outVec.x;
    canopyNormals[i * 3 + 1] = outVec.y;
    canopyNormals[i * 3 + 2] = outVec.z;
    instanceWinds[i] = a.wind;

    // Orient leaf cluster naturally
    dummy.position.copy(a.pos);
    if (params.leafStyle === 'fern') {
      dummy.rotation.set(a.pitch || 0, (a.yaw || 0) - Math.PI * 0.5, randRange(rng, -0.1, 0.1), 'YXZ');
    } else if (params.leafStyle === 'willow') {
      // Willow curtains always hang downward under gravity
      dummy.rotation.set(randRange(rng, -0.12, 0.12), randRange(rng, 0, Math.PI * 2), randRange(rng, -0.12, 0.12));
    } else {
      // Align with twig direction + organic spherical tilt
      qAlign.setFromUnitVectors(UP, a.dir);
      dummy.quaternion.copy(qAlign);
      dummy.rotateY(randRange(rng, 0, Math.PI * 2));
      dummy.rotateX(randRange(rng, -0.55, 0.55));
      dummy.rotateZ(randRange(rng, -0.45, 0.45));
    }
    dummy.scale.setScalar(a.scale);
    dummy.updateMatrix();
    dummy.matrix.toArray(matrices, i * 16);

    // Rich botanical color variation: deeper inside crown, sunlit tips outside.
    // When using photoreal NB3 scans (oak/pine/maple), bias toward neutral white tint + canopy AO
    // so the real photo leaf colors stay luminous instead of double-multiplying dark!
    const sunMix = clamp(distNorm * 0.65 + clamp(outVec.y, 0, 1) * 0.45 + randRange(rng, -0.18, 0.18), 0, 1);
    const canopyAO = lerp(0.58, 1.08, clamp(distNorm * 0.72 + (outVec.y * 0.5 + 0.5) * 0.35, 0, 1));
    const isPhotoSpecies = params.useNB3Photo !== false && !params.blossoms && ['oak', 'pine', 'maple', 'willow'].includes(params.leafStyle);

    if (params.blossoms && distNorm > 0.45 && rng() < 0.2) {
      // Dedicated luminous blossom clusters on outer sunlit tips
      tmpCol.set(params.blossomColor).lerp(new THREE.Color('#ffffff'), randRange(rng, 0.08, 0.25));
    } else if (isPhotoSpecies) {
      // Subtle warm sunlit lift + natural inner-canopy AO over real NB3 botanical scan
      tmpCol.copy(baseCol).lerp(tipCol, sunMix);
      tmpCol.lerp(new THREE.Color('#ffffff'), 0.68);
      const jitter = 1 + randRange(rng, -0.09, 0.1);
      tmpCol.multiplyScalar(clamp(canopyAO * jitter, 0.52, 1.12));
    } else {
      tmpCol.copy(baseCol).lerp(tipCol, sunMix);
      tmpCol.getHSL(hsl);
      const v = params.leafColorVariation;
      hsl.h = (hsl.h + randRange(rng, -v * 0.14, v * 0.14) + 1) % 1;
      hsl.s = clamp(hsl.s + randRange(rng, -v * 0.25, v * 0.22), 0.12, 1.0);
      hsl.l = clamp(hsl.l * canopyAO + randRange(rng, -v * 0.08, v * 0.08), 0.08, 0.86);
      tmpCol.setHSL(hsl.h, hsl.s, hsl.l);
    }

    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }

  return {
    woodGeometry,
    leafCount: count,
    leafMatrices: matrices,
    leafColors: colors,
    leafCanopyNormals: canopyNormals,
    leafWinds: instanceWinds,
    canopyCenter,
  };
}
