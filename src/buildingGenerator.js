import * as THREE from 'three';
import { getArchTexture } from './archTextures.js';
import { createLeafClusterGeometry } from './foliageGenerator.js';
import { getLeafTextures } from './textures.js';

export const ARCH_PRESETS = {
  modernLoft: {
    name: 'Modern Glass Loft',
    category: 'Contemporary',
    stories: 2,
    width: 12,
    depth: 10,
    floorHeight: 3.4,
    wallMaterial: 'concrete',
    roofStyle: 'flat',
    interiorLights: true,
    surroundTrees: true,
    accentColor: '#2d333b',
  },
  brooklynBrownstone: {
    name: 'Brick Brownstone',
    category: 'Urban',
    stories: 3,
    width: 10,
    depth: 12,
    floorHeight: 3.3,
    wallMaterial: 'brick',
    roofStyle: 'flat',
    interiorLights: true,
    surroundTrees: true,
    accentColor: '#3a3532',
  },
  kyotoPavilion: {
    name: 'Kyoto Pavilion',
    category: 'Timber',
    stories: 2,
    width: 13,
    depth: 10,
    floorHeight: 3.2,
    wallMaterial: 'stucco',
    roofStyle: 'pagoda',
    interiorLights: true,
    surroundTrees: true,
    accentColor: '#2a221d',
  },
  mediterraneanVilla: {
    name: 'Sunlit Villa',
    category: 'Mediterranean',
    stories: 2,
    width: 14,
    depth: 11,
    floorHeight: 3.4,
    wallMaterial: 'stucco',
    roofStyle: 'hipped',
    interiorLights: true,
    surroundTrees: true,
    accentColor: '#8c4a2e',
  },
  nordicCabin: {
    name: 'Forest Cabin',
    category: 'Nordic',
    stories: 2,
    width: 11,
    depth: 9.5,
    floorHeight: 3.2,
    wallMaterial: 'cedar',
    roofStyle: 'gabled',
    interiorLights: true,
    surroundTrees: true,
    accentColor: '#262b30',
  },
};

const PLINTH_H = 0.25;
const WALL_T = 0.28;
const SLAB_T = 0.22;
const DOOR_W = 1.5;
const DOOR_H = 2.35;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// ---------------------------------------------------------------------------
// Lightweight Geometry Batcher (merges static geometry per material bucket
// to keep draw calls around 12-16 for smooth 60fps on Radeon Pro 555X)
// ---------------------------------------------------------------------------
function mergeGeometryList(list, includeColors = false) {
  if (!list.length) return null;

  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of list) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const col = includeColors ? new Float32Array(totalVerts * 3) : null;
  const idx = new Uint32Array(totalIdx);

  let vOff = 0;
  let iOff = 0;

  for (const g of list) {
    const pAttr = g.attributes.position;
    const nAttr = g.attributes.normal;
    const uAttr = g.attributes.uv;
    const cAttr = g.attributes.color;
    const count = pAttr.count;

    pos.set(pAttr.array, vOff * 3);
    if (nAttr) {
      norm.set(nAttr.array, vOff * 3);
    }
    if (uAttr) {
      uv.set(uAttr.array, vOff * 2);
    }
    if (includeColors) {
      if (cAttr) {
        col.set(cAttr.array, vOff * 3);
      } else {
        col.fill(1, vOff * 3, (vOff + count) * 3);
      }
    }

    if (g.index) {
      const src = g.index.array;
      for (let i = 0; i < src.length; i++) {
        idx[iOff + i] = src[i] + vOff;
      }
      iOff += src.length;
    } else {
      for (let i = 0; i < count; i++) {
        idx[iOff + i] = vOff + i;
      }
      iOff += count;
    }

    vOff += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (includeColors) {
    merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  merged.setIndex(new THREE.BufferAttribute(idx, 1));
  merged.computeBoundingSphere();
  return merged;
}

// Re-project box UVs into real-world meters so brick/concrete/wood never stretch
function applyWorldBoxUV(geo, sx, sy, sz, uvScale = 0.5) {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));

    if (ny > nx && ny > nz) {
      uv.setXY(i, x * uvScale, z * uvScale);
    } else if (nx > nz) {
      uv.setXY(i, z * uvScale, y * uvScale);
    } else {
      uv.setXY(i, x * uvScale, y * uvScale);
    }
  }
  uv.needsUpdate = true;
}

function paintGeometryColor(geo, hexColor) {
  const c = new THREE.Color(hexColor);
  const count = geo.attributes.position.count;
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

function createBatcher() {
  const buckets = new Map();
  const getList = (key) => {
    if (!buckets.has(key)) buckets.set(key, []);
    return buckets.get(key);
  };

  return {
    addBox(bucket, cx, cy, cz, sx, sy, sz, opts = {}) {
      if (sx <= 0.001 || sy <= 0.001 || sz <= 0.001) return;
      const g = new THREE.BoxGeometry(sx, sy, sz);
      if (opts.rx || opts.ry || opts.rz) {
        const m = new THREE.Matrix4().makeRotationFromEuler(
          new THREE.Euler(opts.rx || 0, opts.ry || 0, opts.rz || 0)
        );
        g.applyMatrix4(m);
      }
      g.translate(cx, cy, cz);
      applyWorldBoxUV(g, sx, sy, sz, opts.uvScale ?? 0.45);
      if (opts.color !== undefined) {
        paintGeometryColor(g, opts.color);
      }
      getList(bucket).push(g);
    },

    addCylinder(bucket, cx, cy, cz, rTop, rBot, h, segs = 10, opts = {}) {
      const g = new THREE.CylinderGeometry(rTop, rBot, h, segs);
      if (opts.rx || opts.ry || opts.rz) {
        const m = new THREE.Matrix4().makeRotationFromEuler(
          new THREE.Euler(opts.rx || 0, opts.ry || 0, opts.rz || 0)
        );
        g.applyMatrix4(m);
      }
      g.translate(cx, cy, cz);
      if (opts.color !== undefined) {
        paintGeometryColor(g, opts.color);
      }
      getList(bucket).push(g);
    },

    addCustom(bucket, geo, opts = {}) {
      if (opts.color !== undefined) {
        paintGeometryColor(geo, opts.color);
      }
      getList(bucket).push(geo);
    },

    // Soft, pillowed organic rounded cushion/bolster/mattress (replaces harsh 90-deg boxes!)
    addRoundedBox(bucket, cx, cy, cz, sx, sy, sz, opts = {}) {
      if (sx <= 0.001 || sy <= 0.001 || sz <= 0.001) return;
      const g = new THREE.SphereGeometry(0.5, 14, 10);
      const pos = g.attributes.position;
      const softness = opts.softness ?? 0.34; // lower = rounder pillow, higher = softer-bevel cushion
      const exp = 2.0 - Math.min(0.85, softness);
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i) * 2;
        const vy = pos.getY(i) * 2;
        const vz = pos.getZ(i) * 2;
        const px = Math.sign(vx) * Math.pow(Math.abs(vx), exp) * 0.5 * sx;
        const py = Math.sign(vy) * Math.pow(Math.abs(vy), exp) * 0.5 * sy;
        const pz = Math.sign(vz) * Math.pow(Math.abs(vz), exp) * 0.5 * sz;
        pos.setXYZ(i, px, py, pz);
      }
      g.computeVertexNormals();
      if (opts.rx || opts.ry || opts.rz) {
        const m = new THREE.Matrix4().makeRotationFromEuler(
          new THREE.Euler(opts.rx || 0, opts.ry || 0, opts.rz || 0)
        );
        g.applyMatrix4(m);
      }
      g.translate(cx, cy, cz);
      if (opts.color !== undefined) paintGeometryColor(g, opts.color);
      getList(bucket).push(g);
    },

    // Smooth curved dome lampshade / ceramic vase via LatheGeometry
    addLathe(bucket, cx, cy, cz, profilePts, segs = 14, opts = {}) {
      const pts = profilePts.map(([r, y]) => new THREE.Vector2(r, y));
      const g = new THREE.LatheGeometry(pts, segs);
      g.translate(cx, cy, cz);
      if (opts.color !== undefined) paintGeometryColor(g, opts.color);
      getList(bucket).push(g);
    },

    // Real botanical indoor potted plant (uses our actual realistic fern fronds + smooth ceramic pot — AND is destructible!)
    addPottedPlant(cx, baseY, cz, scale = 1.0) {
      // Queue for real destructible potted plant assembly in group
      if (!this._pottedPlants) this._pottedPlants = [];
      this._pottedPlants.push({ cx, baseY, cz, scale });
    },

    // Queue a destructible tabletop ceramic vase or glowing lamp
    addDestructibleProp(type, cx, baseY, cz, opts = {}) {
      if (!this._destructibles) this._destructibles = [];
      this._destructibles.push({ type, cx, baseY, cz, ...opts });
    },

    build(group, materials) {
      let drawCalls = 0;
      let triangles = 0;
      const createdGeometries = [];

      for (const [key, list] of buckets.entries()) {
        const matDef = materials[key];
        if (!matDef || !list.length) continue;
        const merged = mergeGeometryList(list, Boolean(matDef.vertexColors));
        if (!merged) continue;
        createdGeometries.push(merged);

        const mesh = new THREE.Mesh(merged, matDef.material);
        mesh.name = `arch_${key}`;
        mesh.castShadow = matDef.castShadow !== false;
        mesh.receiveShadow = matDef.receiveShadow !== false;
        group.add(mesh);

        drawCalls += 1;
        triangles += merged.index ? merged.index.count / 3 : merged.attributes.position.count / 3;
      }

      return { drawCalls, triangles: Math.round(triangles), createdGeometries };
    },
  };
}

// Create a sloped roof quad (double-sided thickness via 2 triangles or extruded slab)
function makeSlopedQuadGeo(p0, p1, p2, p3, uvScale = 0.45) {
  // p0..p3 ordered CCW looking from outside
  const g = new THREE.BufferGeometry();
  const positions = new Float32Array([
    p0[0], p0[1], p0[2],
    p1[0], p1[1], p1[2],
    p2[0], p2[1], p2[2],
    p3[0], p3[1], p3[2],
  ]);

  const vA = new THREE.Vector3(...p0);
  const vB = new THREE.Vector3(...p1);
  const vC = new THREE.Vector3(...p2);
  const edge1 = new THREE.Vector3().subVectors(vB, vA);
  const edge2 = new THREE.Vector3().subVectors(vC, vA);
  const n = new THREE.Vector3().crossVectors(edge1, edge2).normalize();

  const normals = new Float32Array([
    n.x, n.y, n.z,
    n.x, n.y, n.z,
    n.x, n.y, n.z,
    n.x, n.y, n.z,
  ]);

  const uLen = vA.distanceTo(vB) * uvScale;
  const vLen = vA.distanceTo(new THREE.Vector3(...p3)) * uvScale;
  const uvs = new Float32Array([
    0, 0,
    uLen, 0,
    uLen, vLen,
    0, vLen,
  ]);

  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

function makeTriangleGeo(p0, p1, p2, uvScale = 0.45) {
  const g = new THREE.BufferGeometry();
  const positions = new Float32Array([
    p0[0], p0[1], p0[2],
    p1[0], p1[1], p1[2],
    p2[0], p2[1], p2[2],
  ]);
  const vA = new THREE.Vector3(...p0);
  const vB = new THREE.Vector3(...p1);
  const vC = new THREE.Vector3(...p2);
  const n = new THREE.Vector3()
    .crossVectors(new THREE.Vector3().subVectors(vB, vA), new THREE.Vector3().subVectors(vC, vA))
    .normalize();

  const normals = new Float32Array([
    n.x, n.y, n.z,
    n.x, n.y, n.z,
    n.x, n.y, n.z,
  ]);

  const uvs = new Float32Array([
    p0[2] * uvScale, p0[1] * uvScale,
    p1[2] * uvScale, p1[1] * uvScale,
    p2[2] * uvScale, p2[1] * uvScale,
  ]);

  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex([0, 1, 2]);
  return g;
}

// ---------------------------------------------------------------------------
// Segmented Wall Builder with Real Cutouts (Windows & Doors)
// ---------------------------------------------------------------------------
function buildSegmentedWall(batcher, colliders, cfg) {
  const {
    axis,        // 'x' (wall runs along X at fixed Z) or 'z' (wall runs along Z at fixed X)
    fixedCoord,  // center coordinate of wall on perpendicular axis
    outSign,     // +1 or -1 pointing toward exterior
    minSpan,
    maxSpan,
    baseY,
    height,
    thickness = WALL_T,
    openings = [], // [{ min, max, sillY, topY, type: 'window' | 'door', mullions?: number }]
    isExterior = true,
    storyIndex = 0,
  } = cfg;

  const sorted = [...openings].sort((a, b) => a.min - b.min);
  const topY = baseY + height;
  let windowCount = 0;

  const placeWallSegment = (sMin, sMax, yMin, yMax) => {
    const len = sMax - sMin;
    const h = yMax - yMin;
    if (len <= 0.02 || h <= 0.02) return;
    const sMid = (sMin + sMax) * 0.5;
    const yMid = (yMin + yMax) * 0.5;

    if (isExterior) {
      // Split outer architectural cladding & inner warm plaster lining
      const outT = thickness * 0.62;
      const inT = thickness * 0.38;
      const outCoord = fixedCoord + outSign * (thickness * 0.5 - outT * 0.5);
      const inCoord = fixedCoord - outSign * (thickness * 0.5 - inT * 0.5);

      if (axis === 'x') {
        batcher.addBox('exterior', sMid, yMid, outCoord, len, h, outT, { uvScale: 0.42 });
        batcher.addBox('plaster', sMid, yMid, inCoord, len, h, inT, { uvScale: 0.35 });
      } else {
        batcher.addBox('exterior', outCoord, yMid, sMid, outT, h, len, { uvScale: 0.42 });
        batcher.addBox('plaster', inCoord, yMid, sMid, inT, h, len, { uvScale: 0.35 });
      }
    } else {
      if (axis === 'x') {
        batcher.addBox('plaster', sMid, yMid, fixedCoord, len, h, thickness, { uvScale: 0.35 });
      } else {
        batcher.addBox('plaster', fixedCoord, yMid, sMid, thickness, h, len, { uvScale: 0.35 });
      }
    }
  };

  // Build piers, sills, lintels, frames & glass
  let cursor = minSpan;
  for (const op of sorted) {
    const oMin = clamp(op.min, minSpan + 0.05, maxSpan - 0.05);
    const oMax = clamp(op.max, oMin + 0.2, maxSpan - 0.05);
    const oSill = clamp(op.sillY, baseY, topY - 0.2);
    const oTop = clamp(op.topY, oSill + 0.2, topY);

    // Solid pier before opening
    if (oMin > cursor + 0.02) {
      placeWallSegment(cursor, oMin, baseY, topY);
    }

    // Sill below opening
    if (oSill > baseY + 0.02) {
      placeWallSegment(oMin, oMax, baseY, oSill);
    }

    // Lintel above opening
    if (topY > oTop + 0.02) {
      placeWallSegment(oMin, oMax, oTop, topY);
    }

    const oMid = (oMin + oMax) * 0.5;
    const oW = oMax - oMin;
    const oH = oTop - oSill;
    const oYMid = (oSill + oTop) * 0.5;
    const frameT = 0.065;
    const frameD = thickness + 0.03;

    if (op.type === 'window') {
      windowCount += 1;
      // Perimeter dark aluminum/timber window frame + protruding sill
      if (axis === 'x') {
        // Top & bottom frame bars
        batcher.addBox('accent', oMid, oTop - frameT * 0.5, fixedCoord, oW, frameT, frameD);
        batcher.addBox('accent', oMid, oSill + frameT * 0.5, fixedCoord, oW, frameT, frameD);
        // Protruding exterior sill ledge
        batcher.addBox('accent', oMid, oSill - 0.02, fixedCoord + outSign * (thickness * 0.5 + 0.05), oW + 0.14, 0.055, 0.14);
        // Left & right jambs
        batcher.addBox('accent', oMin + frameT * 0.5, oYMid, fixedCoord, frameT, oH, frameD);
        batcher.addBox('accent', oMax - frameT * 0.5, oYMid, fixedCoord, frameT, oH, frameD);
        // Optional center mullion
        const mCount = op.mullions ?? (oW > 1.8 ? 1 : 0);
        for (let m = 1; m <= mCount; m++) {
          const mx = oMin + (oW * m) / (mCount + 1);
          batcher.addBox('accent', mx, oYMid, fixedCoord, 0.045, oH - frameT * 2, frameD * 0.72);
        }
        // Translucent glass pane
        batcher.addBox('glass', oMid, oYMid, fixedCoord, oW - frameT * 1.6, oH - frameT * 1.6, 0.025);
      } else {
        batcher.addBox('accent', fixedCoord, oTop - frameT * 0.5, oMid, frameD, frameT, oW);
        batcher.addBox('accent', fixedCoord, oSill + frameT * 0.5, oMid, frameD, frameT, oW);
        batcher.addBox('accent', fixedCoord + outSign * (thickness * 0.5 + 0.05), oSill - 0.02, oMid, 0.14, 0.055, oW + 0.14);
        batcher.addBox('accent', fixedCoord, oYMid, oMin + frameT * 0.5, frameD, oH, frameT);
        batcher.addBox('accent', fixedCoord, oYMid, oMax - frameT * 0.5, frameD, oH, frameT);
        const mCount = op.mullions ?? (oW > 1.8 ? 1 : 0);
        for (let m = 1; m <= mCount; m++) {
          const mz = oMin + (oW * m) / (mCount + 1);
          batcher.addBox('accent', fixedCoord, oYMid, mz, frameD * 0.72, oH - frameT * 2, 0.045);
        }
        batcher.addBox('glass', fixedCoord, oYMid, oMid, 0.025, oH - frameT * 1.6, oW - frameT * 1.6);
      }
    } else if (op.type === 'door') {
      // Door jambs & header casing
      const jambT = 0.07;
      if (axis === 'x') {
        batcher.addBox('accent', oMin + jambT * 0.5, oYMid, fixedCoord, jambT, oH, frameD);
        batcher.addBox('accent', oMax - jambT * 0.5, oYMid, fixedCoord, jambT, oH, frameD);
        batcher.addBox('accent', oMid, oTop - jambT * 0.5, fixedCoord, oW + 0.08, jambT, frameD + 0.02);
      } else {
        batcher.addBox('accent', fixedCoord, oYMid, oMin + jambT * 0.5, frameD, oH, jambT);
        batcher.addBox('accent', fixedCoord, oYMid, oMax - jambT * 0.5, frameD, oH, jambT);
        batcher.addBox('accent', fixedCoord, oTop - jambT * 0.5, oMid, frameD + 0.02, jambT, oW + 0.08);
      }
    }

    cursor = oMax;
  }

  // Final solid pier after last opening
  if (maxSpan > cursor + 0.02) {
    placeWallSegment(cursor, maxSpan, baseY, topY);
  }

  // Interior baseboard along wall bottom (skipping door openings)
  if (isExterior || true) {
    const bbH = 0.11;
    const bbD = 0.025;
    let bCur = minSpan;
    const doorOps = sorted.filter((o) => o.type === 'door');
    for (const dOp of doorOps) {
      if (dOp.min > bCur + 0.05) {
        const len = dOp.min - bCur;
        const mid = (bCur + dOp.min) * 0.5;
        if (axis === 'x') {
          batcher.addBox('accent', mid, baseY + bbH * 0.5, fixedCoord - outSign * (thickness * 0.5 + bbD * 0.5), len, bbH, bbD);
        } else {
          batcher.addBox('accent', fixedCoord - outSign * (thickness * 0.5 + bbD * 0.5), baseY + bbH * 0.5, mid, bbD, bbH, len);
        }
      }
      bCur = dOp.max;
    }
    if (maxSpan > bCur + 0.05) {
      const len = maxSpan - bCur;
      const mid = (bCur + maxSpan) * 0.5;
      if (axis === 'x') {
        batcher.addBox('accent', mid, baseY + bbH * 0.5, fixedCoord - outSign * (thickness * 0.5 + bbD * 0.5), len, bbH, bbD);
      } else {
        batcher.addBox('accent', fixedCoord - outSign * (thickness * 0.5 + bbD * 0.5), baseY + bbH * 0.5, mid, bbD, bbH, len);
      }
    }
  }

  // Collision boxes: solid spans split ONLY by door openings (so windows stay solid)
  const doorGaps = sorted.filter((o) => o.type === 'door');
  let cCur = minSpan;
  const pushCollider = (sMin, sMax) => {
    if (sMax - sMin <= 0.05) return;
    if (axis === 'x') {
      colliders.push({
        minX: sMin,
        maxX: sMax,
        minZ: fixedCoord - thickness * 0.5,
        maxZ: fixedCoord + thickness * 0.5,
        minY: baseY,
        maxY: topY,
        story: storyIndex,
      });
    } else {
      colliders.push({
        minX: fixedCoord - thickness * 0.5,
        maxX: fixedCoord + thickness * 0.5,
        minZ: sMin,
        maxZ: sMax,
        minY: baseY,
        maxY: topY,
        story: storyIndex,
      });
    }
  };

  for (const dOp of doorGaps) {
    pushCollider(cCur, dOp.min);
    cCur = dOp.max;
  }
  pushCollider(cCur, maxSpan);

  return windowCount;
}

// ---------------------------------------------------------------------------
// Roof Builders (4 Distinct Architectural Styles)
// ---------------------------------------------------------------------------
function buildRoof(batcher, { roofStyle, width, depth, roofBaseY, wallMaterial, roofCutout = null }) {
  const halfW = width * 0.5;
  const halfD = depth * 0.5;

  if (roofStyle === 'flat') {
    const parapetH = 0.72;
    const parapetT = 0.3;

    // Recessed roof slab (with open stairwell cutout so you see sky climbing up onto the roof!)
    if (roofCutout) {
      const { intMinX, intMaxX, intMinZ, intMaxZ, cutoutMinX, cutoutMaxX, cutoutMinZ, cutoutMaxZ } = roofCutout;
      const leftW = cutoutMinX - intMinX;
      batcher.addBox('roof', intMinX + leftW * 0.5, roofBaseY + 0.06, 0, leftW + 0.3, 0.14, depth - 0.1, { uvScale: 0.35 });
      const rightW = cutoutMaxX - cutoutMinX;
      const rearD = cutoutMinZ - intMinZ;
      if (rearD > 0.05) {
        batcher.addBox('roof', cutoutMinX + rightW * 0.5, roofBaseY + 0.06, intMinZ + rearD * 0.5, rightW + 0.2, 0.14, rearD + 0.2, { uvScale: 0.35 });
      }
      const frontD = intMaxZ - cutoutMaxZ;
      if (frontD > 0.05) {
        batcher.addBox('roof', cutoutMinX + rightW * 0.5, roofBaseY + 0.06, cutoutMaxZ + frontD * 0.5, rightW + 0.2, 0.14, frontD + 0.2, { uvScale: 0.35 });
      }
    } else {
      batcher.addBox('roof', 0, roofBaseY + 0.06, 0, width - 0.1, 0.14, depth - 0.1, { uvScale: 0.35 });
    }

    // 4 perimeter parapet walls + dark coping cap
    batcher.addBox('exterior', 0, roofBaseY + parapetH * 0.5, halfD - parapetT * 0.5, width, parapetH, parapetT, { uvScale: 0.42 });
    batcher.addBox('exterior', 0, roofBaseY + parapetH * 0.5, -halfD + parapetT * 0.5, width, parapetH, parapetT, { uvScale: 0.42 });
    batcher.addBox('exterior', -halfW + parapetT * 0.5, roofBaseY + parapetH * 0.5, 0, parapetT, parapetH, depth - parapetT * 2, { uvScale: 0.42 });
    batcher.addBox('exterior', halfW - parapetT * 0.5, roofBaseY + parapetH * 0.5, 0, parapetT, parapetH, depth - parapetT * 2, { uvScale: 0.42 });

    const capY = roofBaseY + parapetH + 0.035;
    batcher.addBox('accent', 0, capY, halfD - parapetT * 0.5, width + 0.08, 0.07, parapetT + 0.08);
    batcher.addBox('accent', 0, capY, -halfD + parapetT * 0.5, width + 0.08, 0.07, parapetT + 0.08);
    batcher.addBox('accent', -halfW + parapetT * 0.5, capY, 0, parapetT + 0.08, 0.07, depth - parapetT * 2);
    batcher.addBox('accent', halfW - parapetT * 0.5, capY, 0, parapetT + 0.08, 0.07, depth - parapetT * 2);

    // Architectural Rooftop Skylight
    const skyW = Math.min(3.4, width * 0.3);
    const skyD = Math.min(2.4, depth * 0.24);
    batcher.addBox('accent', -0.6, roofBaseY + 0.24, 0.2, skyW, 0.24, skyD);
    batcher.addBox('glass', -0.6, roofBaseY + 0.37, 0.2, skyW - 0.18, 0.04, skyD - 0.18);

    // Sleek HVAC / Mechanical unit
    batcher.addBox('accent', halfW - 2.0, roofBaseY + 0.46, -halfD + 1.8, 1.35, 0.72, 0.95);
    batcher.addBox('ceramic', halfW - 2.0, roofBaseY + 0.83, -halfD + 1.8, 1.15, 0.05, 0.75, { color: '#707882' });

    // Rooftop timber planter boxes along front parapet
    for (const px of [-halfW + 2.2, halfW - 2.2]) {
      batcher.addBox('timber', px, roofBaseY + 0.34, halfD - 1.0, 2.2, 0.46, 0.72);
      batcher.addBox('fabric', px, roofBaseY + 0.62, halfD - 1.0, 1.95, 0.26, 0.52, { color: '#4c7046' });
    }

    return roofBaseY + parapetH + 0.15;
  }

  if (roofStyle === 'gabled') {
    const eave = 0.68;
    const ridgeH = Math.min(3.1, depth * 0.28);
    const rx = halfW + eave;
    const rz = halfD + eave;
    const y0 = roofBaseY - 0.08;
    const yPeak = roofBaseY + ridgeH;

    // Two pitched roof slopes (south & north) with thickness via underside soffit
    batcher.addCustom('roof', makeSlopedQuadGeo([-rx, y0, rz], [rx, y0, rz], [rx, yPeak, 0], [-rx, yPeak, 0], 0.55));
    batcher.addCustom('roof', makeSlopedQuadGeo([rx, y0, -rz], [-rx, y0, -rz], [-rx, yPeak, 0], [rx, yPeak, 0], 0.55));
    // Underside soffit planes
    batcher.addCustom('accent', makeSlopedQuadGeo([rx, y0 - 0.08, rz], [-rx, y0 - 0.08, rz], [-rx, yPeak - 0.1, 0], [rx, yPeak - 0.1, 0], 0.4));
    batcher.addCustom('accent', makeSlopedQuadGeo([-rx, y0 - 0.08, -rz], [rx, y0 - 0.08, -rz], [rx, yPeak - 0.1, 0], [-rx, yPeak - 0.1, 0], 0.4));

    // Ridge beam & fascia trim
    batcher.addBox('accent', 0, yPeak + 0.04, 0, width + eave * 2 + 0.08, 0.14, 0.18);
    batcher.addBox('accent', 0, y0 - 0.02, rz, width + eave * 2, 0.16, 0.09);
    batcher.addBox('accent', 0, y0 - 0.02, -rz, width + eave * 2, 0.16, 0.09);

    // Solid triangular gable end walls at -halfW and +halfW
    batcher.addCustom('exterior', makeTriangleGeo([halfW, roofBaseY, halfD], [halfW, roofBaseY, -halfD], [halfW, yPeak - 0.06, 0], 0.42));
    batcher.addCustom('exterior', makeTriangleGeo([-halfW, roofBaseY, -halfD], [-halfW, roofBaseY, halfD], [-halfW, yPeak - 0.06, 0], 0.42));
    // Interior gable closure
    batcher.addCustom('plaster', makeTriangleGeo([halfW - WALL_T, roofBaseY, -halfD], [halfW - WALL_T, roofBaseY, halfD], [halfW - WALL_T, yPeak - 0.14, 0], 0.35));
    batcher.addCustom('plaster', makeTriangleGeo([-halfW + WALL_T, roofBaseY, halfD], [-halfW + WALL_T, roofBaseY, -halfD], [-halfW + WALL_T, yPeak - 0.14, 0], 0.35));

    // Chimney on rear-left slope
    batcher.addBox('exterior', -halfW + 2.0, roofBaseY + ridgeH * 0.72, -halfD * 0.35, 0.78, ridgeH * 0.9, 0.78, { uvScale: 0.45 });
    batcher.addBox('accent', -halfW + 2.0, roofBaseY + ridgeH * 1.18, -halfD * 0.35, 0.92, 0.09, 0.92);

    return yPeak + 0.3;
  }

  if (roofStyle === 'hipped') {
    const eave = 0.78;
    const ridgeH = Math.min(2.7, Math.min(width, depth) * 0.24);
    const rx = halfW + eave;
    const rz = halfD + eave;
    const ridgeHalfW = Math.max(0.6, halfW - halfD * 0.55);
    const y0 = roofBaseY - 0.06;
    const yPeak = roofBaseY + ridgeH;

    // 4 sloped hip faces
    // South
    batcher.addCustom('roof', makeSlopedQuadGeo([-rx, y0, rz], [rx, y0, rz], [ridgeHalfW, yPeak, 0], [-ridgeHalfW, yPeak, 0], 0.6));
    // North
    batcher.addCustom('roof', makeSlopedQuadGeo([rx, y0, -rz], [-rx, y0, -rz], [-ridgeHalfW, yPeak, 0], [ridgeHalfW, yPeak, 0], 0.6));
    // East hip triangle
    batcher.addCustom('roof', makeTriangleGeo([rx, y0, rz], [rx, y0, -rz], [ridgeHalfW, yPeak, 0], 0.6));
    // West hip triangle
    batcher.addCustom('roof', makeTriangleGeo([-rx, y0, -rz], [-rx, y0, rz], [-ridgeHalfW, yPeak, 0], 0.6));

    // Soffit cornice underside
    batcher.addBox('accent', 0, y0 - 0.04, 0, rx * 2, 0.1, rz * 2);
    // Ridge terracotta cap
    batcher.addBox('accent', 0, yPeak + 0.04, 0, ridgeHalfW * 2 + 0.12, 0.13, 0.2);

    return yPeak + 0.2;
  }

  // 'pagoda' — Japanese double-tiered wide overhanging curved eaves with exposed timber rafters
  const addPagodaTier = (baseY, w, d, overhang, tierH, ridgeHalfW) => {
    const hw = w * 0.5 + overhang;
    const hd = d * 0.5 + overhang;
    const midW = w * 0.5 + overhang * 0.45;
    const midD = d * 0.5 + overhang * 0.45;
    const yEave = baseY - 0.14;
    const yMid = baseY + tierH * 0.34;
    const yTop = baseY + tierH;

    // Lower flared eave skirts (swept outward gently)
    batcher.addCustom('roof', makeSlopedQuadGeo([-hw, yEave, hd], [hw, yEave, hd], [midW, yMid, midD], [-midW, yMid, midD], 0.55));
    batcher.addCustom('roof', makeSlopedQuadGeo([hw, yEave, -hd], [-hw, yEave, -hd], [-midW, yMid, -midD], [midW, yMid, -midD], 0.55));
    batcher.addCustom('roof', makeSlopedQuadGeo([hw, yEave, hd], [hw, yEave, -hd], [midW, yMid, -midD], [midW, yMid, midD], 0.55));
    batcher.addCustom('roof', makeSlopedQuadGeo([-hw, yEave, -hd], [-hw, yEave, hd], [-midW, yMid, midD], [-midW, yMid, -midD], 0.55));

    // Upper steeper hip slope
    batcher.addCustom('roof', makeSlopedQuadGeo([-midW, yMid, midD], [midW, yMid, midD], [ridgeHalfW, yTop, 0], [-ridgeHalfW, yTop, 0], 0.55));
    batcher.addCustom('roof', makeSlopedQuadGeo([midW, yMid, -midD], [-midW, yMid, -midD], [-ridgeHalfW, yTop, 0], [ridgeHalfW, yTop, 0], 0.55));
    batcher.addCustom('roof', makeTriangleGeo([midW, yMid, midD], [midW, yMid, -midD], [ridgeHalfW, yTop, 0], 0.55));
    batcher.addCustom('roof', makeTriangleGeo([-midW, yMid, -midD], [-midW, yMid, midD], [-ridgeHalfW, yTop, 0], 0.55));

    // Exposed dark timber rafters under eaves
    const rafterCountX = Math.max(6, Math.floor(w / 1.1));
    for (let i = 0; i <= rafterCountX; i++) {
      const rx = -w * 0.5 + (w * i) / rafterCountX;
      batcher.addBox('accent', rx, yEave + 0.04, d * 0.5 + overhang * 0.5, 0.08, 0.09, overhang + 0.25);
      batcher.addBox('accent', rx, yEave + 0.04, -(d * 0.5 + overhang * 0.5), 0.08, 0.09, overhang + 0.25);
    }
    const rafterCountZ = Math.max(5, Math.floor(d / 1.1));
    for (let i = 0; i <= rafterCountZ; i++) {
      const rz = -d * 0.5 + (d * i) / rafterCountZ;
      batcher.addBox('accent', w * 0.5 + overhang * 0.5, yEave + 0.04, rz, overhang + 0.25, 0.09, 0.08);
      batcher.addBox('accent', -(w * 0.5 + overhang * 0.5), yEave + 0.04, rz, overhang + 0.25, 0.09, 0.08);
    }

    // Dark fascia rim & ridge beam
    batcher.addBox('accent', 0, yEave, hd, hw * 2 + 0.08, 0.09, 0.08);
    batcher.addBox('accent', 0, yEave, -hd, hw * 2 + 0.08, 0.09, 0.08);
    batcher.addBox('accent', hw, yEave, 0, 0.08, 0.09, hd * 2);
    batcher.addBox('accent', -hw, yEave, 0, 0.08, 0.09, hd * 2);
    batcher.addBox('accent', 0, yTop + 0.05, 0, ridgeHalfW * 2 + 0.5, 0.16, 0.22);

    return yTop;
  };

  const mainPeak = addPagodaTier(roofBaseY, width, depth, 1.3, 2.5, Math.max(1.2, width * 0.24));
  return mainPeak + 0.25;
}

// ---------------------------------------------------------------------------
// Interior Furnishings (Ground Floor & Upper Floors)
// ---------------------------------------------------------------------------
function buildGroundFloorFurniture(batcher, { halfW, halfD, floorY, floorHeight, stairMinX }) {
  const intMinX = -halfW + WALL_T;
  const intMinZ = -halfD + WALL_T;
  const intMaxZ = halfD - WALL_T;
  const y = floorY;

  // 1. LIVING LOUNGE (front-left)
  const loungeCX = intMinX + Math.min(2.8, (stairMinX - intMinX) * 0.34);
  const loungeCZ = Math.min(intMaxZ - 2.3, 1.9);

  // Warm organic oval woven area rug
  const rugGeo1 = new THREE.CylinderGeometry(1.75, 1.75, 0.022, 28);
  rugGeo1.scale(1.12, 1, 0.82);
  rugGeo1.translate(loungeCX, y + 0.012, loungeCZ);
  batcher.addCustom('fabric', rugGeo1, { color: '#d8cbb8' });
  const rugGeo2 = new THREE.CylinderGeometry(1.52, 1.52, 0.024, 28);
  rugGeo2.scale(1.12, 1, 0.82);
  rugGeo2.translate(loungeCX, y + 0.014, loungeCZ);
  batcher.addCustom('fabric', rugGeo2, { color: '#c4b197' });

  // Plush Organic L-Sofa (soft pillowed cushions, rounded bolsters & tilted throw pillows)
  const sofaZ = loungeCZ - 0.72;
  // Low walnut base with tapered round legs
  batcher.addRoundedBox('timber', loungeCX - 0.1, y + 0.16, sofaZ, 2.52, 0.14, 0.88, { softness: 0.5 });
  batcher.addRoundedBox('timber', loungeCX - 0.94, y + 0.16, sofaZ + 0.82, 0.88, 0.14, 0.92, { softness: 0.5 });
  for (const [lx, lz] of [
    [loungeCX - 1.25, sofaZ - 0.34], [loungeCX + 1.05, sofaZ - 0.34],
    [loungeCX + 1.05, sofaZ + 0.34], [loungeCX - 1.25, sofaZ + 1.18], [loungeCX - 0.58, sofaZ + 1.18],
  ]) {
    batcher.addCylinder('timber', lx, y + 0.06, lz, 0.032, 0.022, 0.12, 8);
  }
  // Plush individual rounded seat cushions
  batcher.addRoundedBox('fabric', loungeCX - 0.92, y + 0.33, sofaZ + 0.04, 0.84, 0.24, 0.8, { color: '#5d6a73', softness: 0.32 });
  batcher.addRoundedBox('fabric', loungeCX - 0.08, y + 0.33, sofaZ + 0.04, 0.84, 0.24, 0.8, { color: '#5a666f', softness: 0.32 });
  batcher.addRoundedBox('fabric', loungeCX + 0.76, y + 0.33, sofaZ + 0.04, 0.84, 0.24, 0.8, { color: '#5d6a73', softness: 0.32 });
  batcher.addRoundedBox('fabric', loungeCX - 0.94, y + 0.33, sofaZ + 0.84, 0.84, 0.24, 0.88, { color: '#5a666f', softness: 0.32 });
  // Plush rounded backrest cushions & curved armrest bolster
  batcher.addRoundedBox('fabric', loungeCX - 0.92, y + 0.62, sofaZ - 0.32, 0.82, 0.46, 0.24, { color: '#4f5b64', softness: 0.28, rx: -0.1 });
  batcher.addRoundedBox('fabric', loungeCX - 0.08, y + 0.62, sofaZ - 0.32, 0.82, 0.46, 0.24, { color: '#4d5861', softness: 0.28, rx: -0.1 });
  batcher.addRoundedBox('fabric', loungeCX + 0.76, y + 0.62, sofaZ - 0.32, 0.82, 0.46, 0.24, { color: '#4f5b64', softness: 0.28, rx: -0.1 });
  batcher.addRoundedBox('fabric', loungeCX - 1.33, y + 0.48, sofaZ + 0.42, 0.2, 0.4, 1.72, { color: '#4b565f', softness: 0.26 });
  // Soft puffy throw pillows
  batcher.addRoundedBox('fabric', loungeCX - 0.96, y + 0.56, sofaZ - 0.11, 0.42, 0.38, 0.17, { color: '#c97b4b', ry: 0.28, rx: -0.18, softness: 0.15 });
  batcher.addRoundedBox('fabric', loungeCX + 0.76, y + 0.56, sofaZ - 0.11, 0.42, 0.38, 0.17, { color: '#d9a45b', ry: -0.24, rx: -0.15, softness: 0.15 });

  // Sculpted organic oval oak coffee table with splayed tapered legs
  const tblX = loungeCX + 0.22;
  const tblZ = loungeCZ + 0.48;
  const tblTop = new THREE.CylinderGeometry(0.62, 0.60, 0.055, 24);
  tblTop.scale(1.18, 1, 0.72);
  tblTop.translate(tblX, y + 0.37, tblZ);
  batcher.addCustom('timber', tblTop);
  for (const [dx, dz] of [[-0.42, -0.2], [0.42, -0.2], [-0.42, 0.2], [0.42, 0.2]]) {
    batcher.addCylinder('timber', tblX + dx, y + 0.18, tblZ + dz, 0.028, 0.018, 0.36, 8, {
      rx: dz * 0.22,
      rz: -dx * 0.14,
    });
  }
  // Destructible ceramic amphora vase + art book on coffee table
  batcher.addRoundedBox('fabric', tblX - 0.22, y + 0.42, tblZ + 0.02, 0.34, 0.045, 0.24, { color: '#b5563c', ry: 0.15, softness: 0.65 });
  batcher.addDestructibleProp('ceramicVase', tblX + 0.24, y + 0.4, tblZ - 0.05);

  // Lush indoor potted ficus plant beside the sofa!
  batcher.addPottedPlant(loungeCX + 1.55, y, sofaZ - 0.15, 1.15);

  // Warm sculptural tripod floor lamp next to left lounge corner
  const flX = loungeCX - 1.55;
  const flZ = sofaZ - 0.25;
  batcher.addCylinder('timber', flX, y + 0.72, flZ, 0.022, 0.032, 1.44, 8);
  batcher.addCylinder('timber', flX, y + 0.02, flZ, 0.22, 0.24, 0.035, 14);
  batcher.addLathe('emissive', flX, y + 1.32, flZ, [
    [0.14, 0.32], [0.24, 0.0], [0.22, 0.0], [0.13, 0.30],
  ], 16);

  // 2. KITCHENETTE (rear-left)
  const kitX = intMinX + 1.9;
  const kitBackZ = intMinZ + 0.38;
  // Back counter cabinetry & stone countertop
  batcher.addBox('accent', kitX, y + 0.44, kitBackZ, 3.2, 0.88, 0.66);
  batcher.addBox('ceramic', kitX, y + 0.9, kitBackZ, 3.28, 0.06, 0.72, { color: '#ebe6de' });
  // Upper wall cabinets
  batcher.addBox('timber', kitX, y + 2.05, intMinZ + 0.22, 3.1, 0.72, 0.38);

  // Kitchen Island
  const islZ = intMinZ + 2.05;
  batcher.addBox('accent', kitX + 0.1, y + 0.44, islZ, 2.35, 0.88, 0.82);
  batcher.addBox('ceramic', kitX + 0.1, y + 0.91, islZ, 2.52, 0.07, 0.98, { color: '#f0ece4' });
  // 2 Bar Stools on front side of island
  for (const sx of [kitX - 0.45, kitX + 0.65]) {
    const sz = islZ + 0.66;
    batcher.addCylinder('timber', sx, y + 0.64, sz, 0.17, 0.17, 0.05, 10);
    batcher.addCylinder('accent', sx, y + 0.31, sz, 0.025, 0.035, 0.62, 6);
    batcher.addCylinder('accent', sx, y + 0.02, sz, 0.18, 0.18, 0.03, 10);
  }
  // Twin sculpted dome pendant lamps hanging over kitchen island
  const ceilY = y + floorHeight - SLAB_T;
  for (const px of [kitX - 0.4, kitX + 0.6]) {
    batcher.addCylinder('accent', px, ceilY - 0.48, islZ, 0.012, 0.012, 0.96, 6);
    batcher.addLathe('accent', px, ceilY - 1.08, islZ, [
      [0.04, 0.2], [0.16, 0.15], [0.22, 0.0], [0.20, 0.0], [0.14, 0.13],
    ], 16);
    batcher.addRoundedBox('emissive', px, ceilY - 1.03, islZ, 0.14, 0.12, 0.14, { softness: 0.05 });
  }

  // 3. STUDY CORNER (rear-center, between kitchenette & staircase)
  const studyX = Math.min(stairMinX - 1.35, Math.max(kitX + 2.5, 0.9));
  const deskZ = intMinZ + 0.65;
  if (studyX > kitX + 1.8 && studyX < stairMinX - 0.65) {
    // Modern timber desk
    batcher.addBox('timber', studyX, y + 0.74, deskZ, 1.45, 0.055, 0.68);
    batcher.addBox('accent', studyX - 0.66, y + 0.36, deskZ, 0.05, 0.72, 0.62);
    batcher.addBox('accent', studyX + 0.66, y + 0.36, deskZ, 0.05, 0.72, 0.62);
    // Desk chair
    batcher.addBox('fabric', studyX, y + 0.44, deskZ + 0.62, 0.48, 0.07, 0.46, { color: '#3f474f' });
    batcher.addBox('fabric', studyX, y + 0.74, deskZ + 0.84, 0.46, 0.54, 0.07, { color: '#3f474f' });
    batcher.addCylinder('accent', studyX, y + 0.21, deskZ + 0.62, 0.03, 0.03, 0.42, 6);
    batcher.addCylinder('accent', studyX, y + 0.02, deskZ + 0.62, 0.24, 0.24, 0.03, 8);
    // Warm desk lamp
    batcher.addCylinder('accent', studyX + 0.5, y + 0.92, deskZ - 0.15, 0.02, 0.08, 0.32, 8);
    batcher.addCylinder('emissive', studyX + 0.5, y + 1.12, deskZ - 0.15, 0.09, 0.14, 0.16, 8);
  }

  // Tall architectural bookshelf against left wall near study/lounge transition
  const shelfZ = -0.35;
  batcher.addBox('timber', intMinX + 0.22, y + 1.12, shelfZ, 0.38, 2.24, 1.3);
  const bookColors = ['#b5523b', '#3e627a', '#c99c4a', '#4d6b53', '#8c5a4c'];
  for (let row = 0; row < 4; row++) {
    const ry = y + 0.34 + row * 0.48;
    batcher.addBox('fabric', intMinX + 0.26, ry + 0.12, shelfZ - 0.26, 0.26, 0.24, 0.46, {
      color: bookColors[row % bookColors.length],
    });
    batcher.addBox('fabric', intMinX + 0.26, ry + 0.1, shelfZ + 0.28, 0.26, 0.2, 0.38, {
      color: bookColors[(row + 2) % bookColors.length],
    });
  }
}

function buildUpperFloorFurniture(batcher, { halfW, halfD, floorY, stairMinX }) {
  const intMinX = -halfW + WALL_T;
  const intMinZ = -halfD + WALL_T;
  const intMaxZ = halfD - WALL_T;
  const y = floorY;

  // 1. MODERN PLATFORM BED (left-center, facing right/panoramic view)
  const bedX = intMinX + 1.45;
  const bedZ = -0.35;

  // Soft oval woven rug under bed
  const bedRug = new THREE.CylinderGeometry(1.55, 1.55, 0.022, 26);
  bedRug.scale(1.1, 1, 1.02);
  bedRug.translate(bedX + 0.25, y + 0.012, bedZ);
  batcher.addCustom('fabric', bedRug, { color: '#d4cab9' });

  // Walnut platform base & wide rounded headboard against left wall
  batcher.addRoundedBox('timber', bedX, y + 0.16, bedZ, 2.25, 0.2, 1.85, { softness: 0.55 });
  batcher.addRoundedBox('timber', intMinX + 0.15, y + 0.68, bedZ, 0.14, 1.12, 2.45, { softness: 0.45 });
  // Plush rounded mattress & soft draped duvet
  batcher.addRoundedBox('ceramic', bedX + 0.04, y + 0.37, bedZ, 2.12, 0.25, 1.74, { color: '#f2efe9', softness: 0.32 });
  batcher.addRoundedBox('fabric', bedX + 0.32, y + 0.42, bedZ, 1.48, 0.24, 1.82, { color: '#6b7d8a', softness: 0.28 });
  // Fluffy rounded pillows
  batcher.addRoundedBox('ceramic', intMinX + 0.58, y + 0.56, bedZ - 0.42, 0.48, 0.17, 0.66, { color: '#faf7f2', softness: 0.12, rz: 0.14 });
  batcher.addRoundedBox('ceramic', intMinX + 0.58, y + 0.56, bedZ + 0.42, 0.48, 0.17, 0.66, { color: '#faf7f2', softness: 0.12, rz: 0.14 });

  // Corner potted plant in bedroom
  batcher.addPottedPlant(intMinX + 0.65, y, intMaxZ - 0.75, 1.05);

  // Bedside tables + glowing warm bedside lamps
  for (const dz of [-1.24, 1.24]) {
    batcher.addBox('timber', intMinX + 0.36, y + 0.26, bedZ + dz, 0.52, 0.48, 0.52);
    batcher.addCylinder('accent', intMinX + 0.36, y + 0.58, bedZ + dz, 0.04, 0.07, 0.18, 8);
    batcher.addCylinder('emissive', intMinX + 0.36, y + 0.76, bedZ + dz, 0.11, 0.15, 0.22, 10);
  }

  // 2. TALL BOOKSHELF along rear wall
  const bsX = Math.min(stairMinX - 2.1, intMinX + 2.4);
  batcher.addBox('timber', bsX, y + 1.12, intMinZ + 0.24, 1.5, 2.24, 0.4);
  const colors = ['#a85842', '#4a6978', '#c7a258', '#5a735c'];
  for (let row = 0; row < 4; row++) {
    const ry = y + 0.36 + row * 0.46;
    batcher.addBox('fabric', bsX - 0.28, ry + 0.11, intMinZ + 0.28, 0.52, 0.22, 0.26, { color: colors[row % 4] });
    batcher.addBox('fabric', bsX + 0.32, ry + 0.1, intMinZ + 0.28, 0.46, 0.2, 0.26, { color: colors[(row + 1) % 4] });
  }

  // 3. PANORAMIC WINDOW READING NOOK (plush curved armchair + round side table)
  const nookX = intMinX + 2.1;
  const nookZ = intMaxZ - 1.35;
  batcher.addCylinder('timber', nookX, y + 0.16, nookZ, 0.36, 0.28, 0.14, 14);
  batcher.addRoundedBox('fabric', nookX, y + 0.36, nookZ, 0.78, 0.24, 0.76, { color: '#b87a4b', ry: 0.35, softness: 0.22 });
  batcher.addRoundedBox('fabric', nookX - 0.14, y + 0.68, nookZ - 0.22, 0.76, 0.56, 0.22, { color: '#a86b3e', ry: 0.35, rx: -0.14, softness: 0.2 });
  // Small round side table
  batcher.addCylinder('timber', nookX + 0.82, y + 0.48, nookZ - 0.15, 0.28, 0.28, 0.04, 12);
  batcher.addCylinder('accent', nookX + 0.82, y + 0.24, nookZ - 0.15, 0.03, 0.04, 0.48, 8);
}

// ---------------------------------------------------------------------------
// Main Procedural Enterable Building Generator
// ---------------------------------------------------------------------------
export function generateEnterableBuilding(params = {}) {
  const cfg = {
    ...ARCH_PRESETS.modernLoft,
    ...params,
  };

  const stories = Math.max(1, Math.min(4, Math.round(cfg.stories || 2)));
  const width = Math.max(8, Number(cfg.width) || 12);
  const depth = Math.max(8, Number(cfg.depth) || 10);
  const floorHeight = Math.max(2.9, Number(cfg.floorHeight) || 3.4);
  const wallMaterialKey = cfg.wallMaterial || 'concrete';
  const roofStyle = cfg.roofStyle || 'flat';
  const interiorLights = cfg.interiorLights !== false;
  const accentColor = cfg.accentColor || '#2d333b';

  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  const intMinX = -halfW + WALL_T;
  const intMaxX = halfW - WALL_T;
  const intMinZ = -halfD + WALL_T;
  const intMaxZ = halfD - WALL_T;

  const group = new THREE.Group();
  group.name = `Building_${cfg.name || 'Custom'}`;

  const batcher = createBatcher();
  const colliders = [];
  let windowCount = 0;

  // --- Materials (reusing cached PBR textures from archTextures.js) ---
  const extTex = getArchTexture(wallMaterialKey);
  const plasterTex = getArchTexture('plaster');
  const floorTex = getArchTexture('woodFloor');
  const concreteTex = getArchTexture('concrete');
  const furnitureWoodTex = getArchTexture('furnitureWood');
  const glassTex = getArchTexture('glass');
  const roofTexKey = roofStyle === 'hipped' ? 'roofTile' : roofStyle === 'flat' ? 'concrete' : 'slateRoof';
  const roofTex = getArchTexture(roofTexKey);

  const exteriorMat = new THREE.MeshStandardMaterial({
    map: extTex.map,
    normalMap: extTex.normalMap,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: extTex.roughnessMap,
    roughness: 0.92,
    metalness: 0.04,
  });

  const plasterMat = new THREE.MeshStandardMaterial({
    map: plasterTex.map,
    normalMap: plasterTex.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: plasterTex.roughnessMap,
    roughness: 0.92,
    metalness: 0.02,
    color: 0xf6f2ea,
  });

  const woodFloorMat = new THREE.MeshStandardMaterial({
    map: floorTex.map,
    normalMap: floorTex.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: floorTex.roughnessMap,
    roughness: 0.72,
    metalness: 0.05,
  });

  const foundationMat = new THREE.MeshStandardMaterial({
    map: concreteTex.map,
    normalMap: concreteTex.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.88,
    metalness: 0.04,
    color: 0xb6b2aa,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentColor),
    roughness: 0.42,
    metalness: 0.35,
  });

  const glassMat = new THREE.MeshStandardMaterial({
    map: glassTex.map,
    color: 0xd8eef7,
    opacity: 0.24,
    transparent: true,
    roughness: 0.08,
    metalness: 0.2,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const roofMat = new THREE.MeshStandardMaterial({
    map: roofTex.map,
    normalMap: roofTex.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: roofTex.roughness,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });

  const timberMat = new THREE.MeshStandardMaterial({
    map: furnitureWoodTex.map,
    normalMap: furnitureWoodTex.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.42,
    metalness: 0.04,
  });

  const fabricMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.02,
  });

  const ceramicMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.34,
    metalness: 0.05,
  });

  const emissiveMat = new THREE.MeshStandardMaterial({
    color: 0xfff7e6,
    emissive: new THREE.Color(0xffdfa6),
    emissiveIntensity: interiorLights ? 1.45 : 0.15,
    roughness: 0.2,
    metalness: 0.0,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4ad5c,
    roughness: 0.26,
    metalness: 0.85,
  });

  // -------------------------------------------------------------------------
  // 1. Foundation Plinth & Front Entry Steps
  // -------------------------------------------------------------------------
  batcher.addBox('foundation', 0, (PLINTH_H - 0.03) * 0.5, 0, width + 0.32, PLINTH_H - 0.03, depth + 0.32, { uvScale: 0.38 });

  // Two wide architectural entry steps leading from z = halfD + 1.15 up to front door at z = halfD
  const stepW = 2.4;
  batcher.addBox('foundation', 0, PLINTH_H * 0.25, halfD + 0.82, stepW + 0.2, PLINTH_H * 0.5, 0.68, { uvScale: 0.4 });
  batcher.addBox('foundation', 0, PLINTH_H * 0.5, halfD + 0.34, stepW, PLINTH_H, 0.48, { uvScale: 0.4 });

  // Sleek entrance canopy overhang above front door
  batcher.addBox('accent', 0, PLINTH_H + DOOR_H + 0.22, halfD + 0.55, DOOR_W + 1.1, 0.12, 1.15);

  // -------------------------------------------------------------------------
  // 2. Staircase & Stairwell Cutout Parameters (shared with getFloorHeightAt)
  // -------------------------------------------------------------------------
  const hasStairs = stories > 1;
  const stairMinX = halfW - 2.1;
  const stairMaxX = halfW - 0.35;
  const stairBottomZ = Math.min(intMaxZ - 1.65, 2.15);
  const stairTopZ = Math.max(intMinZ + 1.65, -2.85);
  const cutoutMinX = stairMinX - 0.08;
  const cutoutMaxX = intMaxX;
  const cutoutMinZ = stairTopZ;
  const cutoutMaxZ = stairBottomZ + 0.35;

  // -------------------------------------------------------------------------
  // 3. Multi-Story Construction Loop
  // -------------------------------------------------------------------------
  const pointLights = [];

  for (let s = 0; s < stories; s++) {
    const floorY = PLINTH_H + s * floorHeight;
    const ceilY = floorY + floorHeight - SLAB_T;

    // --- Floor Slab (with REAL stairwell cutout on stories s >= 1) ---
    if (s === 0 || !hasStairs) {
      batcher.addBox('woodFloor', 0, floorY - 0.015, 0, width - WALL_T * 1.6, 0.03, depth - WALL_T * 1.6, { uvScale: 0.45 });
    } else {
      const slabCenterY = floorY - SLAB_T * 0.5;
      // Left main floor slab
      const leftW = cutoutMinX - intMinX;
      batcher.addBox('woodFloor', intMinX + leftW * 0.5, floorY - 0.025, 0, leftW, 0.05, intMaxZ - intMinZ, { uvScale: 0.45 });
      batcher.addBox('plaster', intMinX + leftW * 0.5, slabCenterY - 0.025, 0, leftW, SLAB_T - 0.05, intMaxZ - intMinZ, { uvScale: 0.35 });

      // Rear landing slab (at top of stairs, z <= cutoutMinZ)
      const rightW = cutoutMaxX - cutoutMinX;
      const rearD = cutoutMinZ - intMinZ;
      if (rearD > 0.05) {
        batcher.addBox('woodFloor', cutoutMinX + rightW * 0.5, floorY - 0.025, intMinZ + rearD * 0.5, rightW, 0.05, rearD, { uvScale: 0.45 });
        batcher.addBox('plaster', cutoutMinX + rightW * 0.5, slabCenterY - 0.025, intMinZ + rearD * 0.5, rightW, SLAB_T - 0.05, rearD, { uvScale: 0.35 });
      }

      // Front landing slab (in front of stairs, z >= cutoutMaxZ)
      const frontD = intMaxZ - cutoutMaxZ;
      if (frontD > 0.05) {
        batcher.addBox('woodFloor', cutoutMinX + rightW * 0.5, floorY - 0.025, cutoutMaxZ + frontD * 0.5, rightW, 0.05, frontD, { uvScale: 0.45 });
        batcher.addBox('plaster', cutoutMinX + rightW * 0.5, slabCenterY - 0.025, cutoutMaxZ + frontD * 0.5, rightW, SLAB_T - 0.05, frontD, { uvScale: 0.35 });
      }

      // Architectural Stairwell Safety Guardrail ONLY along the open drop side (leaving generous turn-in clearance at both ends!)
      const railH = 0.96;
      const safeMinZ = cutoutMinZ + 0.55;
      const safeMaxZ = cutoutMaxZ - 0.45;
      const cutLen = Math.max(0.6, safeMaxZ - safeMinZ);
      const cutMidZ = (safeMinZ + safeMaxZ) * 0.5;
      const railX = cutoutMinX - 0.06;
      batcher.addBox('accent', railX, floorY + railH, cutMidZ, 0.055, 0.055, cutLen);
      const postCount = Math.max(2, Math.ceil(cutLen / 1.1));
      for (let p = 0; p <= postCount; p++) {
        const pz = safeMinZ + (cutLen * p) / postCount;
        batcher.addBox('accent', railX, floorY + railH * 0.5, pz, 0.04, railH, 0.04);
      }
      batcher.addBox('glass', railX, floorY + railH * 0.5, cutMidZ, 0.02, railH - 0.14, cutLen - 0.08);
      // Guardrail collider leaves wide open turn-in space at both top & bottom stair landings!
      colliders.push({
        minX: railX - 0.05,
        maxX: railX + 0.05,
        minZ: safeMinZ + 0.1,
        maxZ: safeMaxZ - 0.1,
        minY: floorY + 0.25,
        maxY: floorY + railH + 0.3,
        story: s,
      });
    }

    // --- Interior Top Ceiling on highest story (leave stairwell cutout open on flat roofs for roof access!) ---
    if (s === stories - 1) {
      if (roofStyle === 'flat' && hasStairs) {
        const roofY = floorY + floorHeight;
        const leftW = cutoutMinX - intMinX;
        batcher.addBox('plaster', intMinX + leftW * 0.5, ceilY + SLAB_T * 0.5, 0, leftW, SLAB_T, intMaxZ - intMinZ, { uvScale: 0.35 });
        const rightW = cutoutMaxX - cutoutMinX;
        const rearD = cutoutMinZ - intMinZ;
        if (rearD > 0.05) {
          batcher.addBox('plaster', cutoutMinX + rightW * 0.5, ceilY + SLAB_T * 0.5, intMinZ + rearD * 0.5, rightW, SLAB_T, rearD, { uvScale: 0.35 });
        }
        const frontD = intMaxZ - cutoutMaxZ;
        if (frontD > 0.05) {
          batcher.addBox('plaster', cutoutMinX + rightW * 0.5, ceilY + SLAB_T * 0.5, cutoutMaxZ + frontD * 0.5, rightW, SLAB_T, frontD, { uvScale: 0.35 });
        }

        // Top staircase flight leading straight out onto the rooftop terrace!
        const stepsCount = 14;
        const flightLen = stairBottomZ - stairTopZ;
        const stepRise = floorHeight / stepsCount;
        const stepRun = flightLen / stepsCount;
        const stairW = stairMaxX - stairMinX;
        const stairMidX = (stairMinX + stairMaxX) * 0.5;
        for (let st = 0; st < stepsCount; st++) {
          const sy = floorY + (st + 1) * stepRise - 0.03;
          const sz = stairBottomZ - (st + 0.5) * stepRun;
          batcher.addBox('timber', stairMidX, sy, sz, stairW, 0.06, stepRun + 0.05);
        }
        // Rooftop guardrail around the stairwell opening (open at rear landing z <= cutoutMinZ to step onto roof!)
        const railH = 0.98;
        const cutLen = cutoutMaxZ - cutoutMinZ;
        const cutMidZ = (cutoutMinZ + cutoutMaxZ) * 0.5;
        batcher.addBox('accent', cutoutMinX, roofY + railH, cutMidZ, 0.06, 0.06, cutLen + 0.06);
        batcher.addBox('glass', cutoutMinX, roofY + railH * 0.5, cutMidZ, 0.02, railH - 0.14, cutLen - 0.08);
        batcher.addBox('accent', cutoutMinX + rightW * 0.5, roofY + railH, cutoutMaxZ, rightW, 0.06, 0.06);
      } else {
        batcher.addBox('plaster', 0, ceilY + SLAB_T * 0.5, 0, width - WALL_T * 1.4, SLAB_T, depth - WALL_T * 1.4, { uvScale: 0.35 });
      }
    }

    // --- Exterior Walls with Real See-Through Window & Door Cutouts ---
    const winSill = floorY + (s === 0 ? 0.85 : 0.78);
    const winTop = floorY + Math.min(floorHeight - 0.48, 2.58);
    const isModern = wallMaterialKey === 'concrete' || wallMaterialKey === 'cedar';
    const bigWinW = isModern ? Math.min(3.0, width * 0.25) : Math.min(2.1, width * 0.19);

    // South (Front) Wall at z = +halfD - WALL_T * 0.5
    const southOpenings = [];
    if (s === 0) {
      // Front Doorway at x = 0
      southOpenings.push({ min: -DOOR_W * 0.5, max: DOOR_W * 0.5, sillY: floorY, topY: floorY + DOOR_H, type: 'door' });
      // Large left lounge window & right foyer window
      const leftSpanMid = (-halfW + WALL_T - DOOR_W * 0.5) * 0.5;
      const leftW = Math.min(bigWinW, Math.max(1.3, (halfW - DOOR_W * 0.5 - 1.2)));
      southOpenings.push({ min: leftSpanMid - leftW * 0.5, max: leftSpanMid + leftW * 0.5, sillY: winSill, topY: winTop, type: 'window' });

      const rightSpanMid = (DOOR_W * 0.5 + halfW - WALL_T) * 0.5;
      const rightW = Math.min(bigWinW * 0.85, Math.max(1.2, (halfW - DOOR_W * 0.5 - 1.2)));
      southOpenings.push({ min: rightSpanMid - rightW * 0.5, max: rightSpanMid + rightW * 0.5, sillY: winSill, topY: winTop, type: 'window' });
    } else {
      // Upper floor panoramic front windows
      const panW = Math.min(3.4, width * 0.28);
      southOpenings.push({ min: -halfW * 0.5 - panW * 0.45, max: -halfW * 0.5 + panW * 0.55, sillY: winSill, topY: winTop, type: 'window', mullions: 1 });
      southOpenings.push({ min: halfW * 0.5 - panW * 0.55, max: halfW * 0.5 + panW * 0.45, sillY: winSill, topY: winTop, type: 'window', mullions: 1 });
    }

    windowCount += buildSegmentedWall(batcher, colliders, {
      axis: 'x',
      fixedCoord: halfD - WALL_T * 0.5,
      outSign: 1,
      minSpan: -halfW,
      maxSpan: halfW,
      baseY: floorY,
      height: floorHeight,
      openings: southOpenings,
      isExterior: true,
      storyIndex: s,
    });

    // North (Rear) Wall at z = -halfD + WALL_T * 0.5
    // Keep a solid structural pier around x = 0..+0.9 so upper-floor hall partition NEVER slices a window!
    const hallWallX = s > 0 ? Math.min(0.65, cutoutMinX - 1.35) : 0.0;
    const northLeftMin = -halfW + WALL_T + 0.7;
    const northLeftMax = Math.min(-0.65, northLeftMin + bigWinW);
    const northRightMin = Math.max(hallWallX + 0.55, 1.35);
    const northRightMax = Math.min(halfW - WALL_T - 0.6, northRightMin + bigWinW * 0.85);
    const northOpenings = [];
    if (northLeftMax - northLeftMin > 0.9) {
      northOpenings.push({ min: northLeftMin, max: northLeftMax, sillY: s === 0 ? floorY + 1.1 : winSill, topY: winTop, type: 'window' });
    }
    if (northRightMax - northRightMin > 0.9) {
      northOpenings.push({ min: northRightMin, max: northRightMax, sillY: winSill, topY: winTop, type: 'window' });
    }
    windowCount += buildSegmentedWall(batcher, colliders, {
      axis: 'x',
      fixedCoord: -halfD + WALL_T * 0.5,
      outSign: -1,
      minSpan: -halfW,
      maxSpan: halfW,
      baseY: floorY,
      height: floorHeight,
      openings: northOpenings,
      isExterior: true,
      storyIndex: s,
    });

    // West (Left) Wall at x = -halfW + WALL_T * 0.5
    const sideWinW = Math.min(2.6, depth * 0.24);
    const westOpenings = [
      { min: -depth * 0.26 - sideWinW * 0.42, max: -depth * 0.26 + sideWinW * 0.42, sillY: winSill, topY: winTop, type: 'window' },
      { min: depth * 0.24 - sideWinW * 0.46, max: depth * 0.24 + sideWinW * 0.46, sillY: winSill, topY: winTop, type: 'window' },
    ];
    windowCount += buildSegmentedWall(batcher, colliders, {
      axis: 'z',
      fixedCoord: -halfW + WALL_T * 0.5,
      outSign: -1,
      minSpan: -halfD + WALL_T,
      maxSpan: halfD - WALL_T,
      baseY: floorY,
      height: floorHeight,
      openings: westOpenings,
      isExterior: true,
      storyIndex: s,
    });

    // East (Right) Wall at x = +halfW - WALL_T * 0.5 (tall stairwell window!)
    const eastOpenings = [
      { min: -depth * 0.18 - sideWinW * 0.45, max: -depth * 0.18 + sideWinW * 0.45, sillY: winSill, topY: winTop, type: 'window' },
      { min: depth * 0.26 - sideWinW * 0.35, max: depth * 0.26 + sideWinW * 0.35, sillY: winSill, topY: winTop, type: 'window' },
    ];
    windowCount += buildSegmentedWall(batcher, colliders, {
      axis: 'z',
      fixedCoord: halfW - WALL_T * 0.5,
      outSign: 1,
      minSpan: -halfD + WALL_T,
      maxSpan: halfD - WALL_T,
      baseY: floorY,
      height: floorHeight,
      openings: eastOpenings,
      isExterior: true,
      storyIndex: s,
    });

    // Subtle exterior floor-line architectural belt band (and Kyoto pagoda mid-skirt eave)
    if (s > 0) {
      if (roofStyle === 'pagoda') {
        const sk = 0.72;
        batcher.addBox('roof', 0, floorY + 0.04, halfD + sk * 0.45, width + sk * 1.9, 0.12, sk, { rx: 0.22, uvScale: 0.55 });
        batcher.addBox('roof', 0, floorY + 0.04, -(halfD + sk * 0.45), width + sk * 1.9, 0.12, sk, { rx: -0.22, uvScale: 0.55 });
        batcher.addBox('roof', halfW + sk * 0.45, floorY + 0.04, 0, sk, 0.12, depth + sk * 1.9, { rz: -0.22, uvScale: 0.55 });
        batcher.addBox('roof', -(halfW + sk * 0.45), floorY + 0.04, 0, sk, 0.12, depth + sk * 1.9, { rz: 0.22, uvScale: 0.55 });
      } else {
        batcher.addBox('accent', 0, floorY - 0.04, halfD + 0.03, width + 0.12, 0.14, 0.06);
        batcher.addBox('accent', 0, floorY - 0.04, -halfD - 0.03, width + 0.12, 0.14, 0.06);
        batcher.addBox('accent', halfW + 0.03, floorY - 0.04, 0, 0.06, 0.14, depth + 0.12);
        batcher.addBox('accent', -halfW - 0.03, floorY - 0.04, 0, 0.06, 0.14, depth + 0.12);
      }
    }

    // --- Interior Partition Walls with Open 1.5m Doorways (aligned to solid exterior piers, NEVER slicing windows!) ---
    if (s === 0) {
      // Ground floor partition at z = 0.0 (hits solid pier between West windows!)
      const partZ = 0.0;
      const partMaxX = Math.min(0.95, stairMinX - 1.35);
      if (partMaxX - intMinX > 2.6) {
        buildSegmentedWall(batcher, colliders, {
          axis: 'x',
          fixedCoord: partZ,
          outSign: 1,
          minSpan: intMinX,
          maxSpan: partMaxX,
          baseY: floorY,
          height: floorHeight - SLAB_T,
          thickness: 0.16,
          openings: [
            { min: partMaxX - 2.25, max: partMaxX - 0.75, sillY: floorY, topY: floorY + 2.28, type: 'door' },
          ],
          isExterior: false,
          storyIndex: s,
        });
      }
      buildGroundFloorFurniture(batcher, { halfW, halfD, floorY, floorHeight, stairMinX });
    } else {
      // Upper floor partition aligned strictly to the solid North pier at hallWallX!
      if (hallWallX - intMinX > 2.8) {
        buildSegmentedWall(batcher, colliders, {
          axis: 'z',
          fixedCoord: hallWallX,
          outSign: 1,
          minSpan: intMinZ,
          maxSpan: Math.min(intMaxZ - 1.6, 1.2),
          baseY: floorY,
          height: floorHeight - SLAB_T,
          thickness: 0.16,
          openings: [
            { min: intMinZ + 0.55, max: intMinZ + 2.05, sillY: floorY, topY: floorY + 2.28, type: 'door' },
          ],
          isExterior: false,
          storyIndex: s,
        });
      }
      buildUpperFloorFurniture(batcher, { halfW, halfD, floorY, stairMinX });
    }

    // --- Walkable Staircase (stories > 1 and s < stories - 1) ---
    if (hasStairs && s < stories - 1) {
      const steps = 15;
      const runLen = stairBottomZ - stairTopZ;
      const stairW = stairMaxX - stairMinX;
      const stairMidX = (stairMinX + stairMaxX) * 0.5;
      const treadD = (runLen / steps) + 0.05;
      const risePerStep = floorHeight / steps;

      for (let i = 0; i < steps; i++) {
        const frac = (i + 0.5) / steps;
        const ty = floorY + (i + 1) * risePerStep - 0.03;
        const tz = stairBottomZ - frac * runLen;
        batcher.addBox('woodFloor', stairMidX, ty, tz, stairW, 0.06, treadD, { uvScale: 0.5 });
      }

      // Twin angled dark steel stringer beams
      const slopeLen = Math.hypot(runLen, floorHeight);
      const slopeAngle = Math.atan2(floorHeight, runLen);
      const midY = floorY + floorHeight * 0.5 - 0.12;
      const midZ = (stairBottomZ + stairTopZ) * 0.5;
      batcher.addBox('accent', stairMinX + 0.12, midY, midZ, 0.09, 0.24, slopeLen, { rx: slopeAngle });
      batcher.addBox('accent', stairMaxX - 0.12, midY, midZ, 0.09, 0.24, slopeLen, { rx: slopeAngle });

      // Sleek inner handrail + balusters
      const railOffsetY = 0.94;
      batcher.addBox('accent', stairMinX + 0.04, midY + railOffsetY + 0.1, midZ, 0.055, 0.055, slopeLen, { rx: slopeAngle });
      for (let b = 0; b <= 5; b++) {
        const bf = b / 5;
        const bz = stairBottomZ - bf * runLen;
        const by = floorY + bf * floorHeight + railOffsetY * 0.5;
        batcher.addBox('accent', stairMinX + 0.04, by, bz, 0.035, railOffsetY, 0.035);
      }
    }

    // --- Recessed Emissive Ceiling Light Panels & Warm PointLight ---
    const panelY = ceilY - 0.025;
    batcher.addBox('accent', -halfW * 0.28, panelY + 0.01, halfD * 0.18, 1.35, 0.04, 0.55);
    batcher.addBox('emissive', -halfW * 0.28, panelY - 0.015, halfD * 0.18, 1.25, 0.02, 0.45);

    batcher.addBox('accent', halfW * 0.15, panelY + 0.01, -halfD * 0.22, 1.15, 0.04, 0.55);
    batcher.addBox('emissive', halfW * 0.15, panelY - 0.015, -halfD * 0.22, 1.05, 0.02, 0.45);

    if (interiorLights) {
      const lightDist = Math.max(width, depth) * 1.55;
      const pl = new THREE.PointLight(0xffe0b2, 15, lightDist, 1.7);
      pl.position.set(-halfW * 0.12, ceilY - 0.38, 0.0);
      pl.castShadow = false;
      group.add(pl);
      pointLights.push(pl);
    }
  }

  // -------------------------------------------------------------------------
  // 4. Roof Assembly
  // -------------------------------------------------------------------------
  const roofBaseY = PLINTH_H + stories * floorHeight;
  const totalHeight = buildRoof(batcher, {
    roofStyle,
    width,
    depth,
    roofBaseY,
    wallMaterial: wallMaterialKey,
    roofCutout: roofStyle === 'flat' && hasStairs
      ? { intMinX, intMaxX, intMinZ, intMaxZ, cutoutMinX, cutoutMaxX, cutoutMinZ, cutoutMaxZ }
      : null,
  });

  // -------------------------------------------------------------------------
  // 5. Finalize Batched Static Meshes
  // -------------------------------------------------------------------------
  const built = batcher.build(group, {
    exterior: { material: exteriorMat, castShadow: true, receiveShadow: true },
    plaster: { material: plasterMat, castShadow: false, receiveShadow: true },
    woodFloor: { material: woodFloorMat, castShadow: false, receiveShadow: true },
    foundation: { material: foundationMat, castShadow: true, receiveShadow: true },
    accent: { material: accentMat, castShadow: true, receiveShadow: true },
    glass: { material: glassMat, castShadow: false, receiveShadow: false },
    roof: { material: roofMat, castShadow: true, receiveShadow: true },
    timber: { material: timberMat, castShadow: true, receiveShadow: true },
    fabric: { material: fabricMat, vertexColors: true, castShadow: true, receiveShadow: true },
    ceramic: { material: ceramicMat, vertexColors: true, castShadow: true, receiveShadow: true },
    emissive: { material: emissiveMat, castShadow: false, receiveShadow: false },
  });

  // -------------------------------------------------------------------------
  // 6. Interactive Hinged Front Door (on doorPivot at left jamb)
  // -------------------------------------------------------------------------
  const doorPivot = new THREE.Group();
  doorPivot.name = 'FrontDoorPivot';
  const doorZ = halfD - WALL_T * 0.5;
  doorPivot.position.set(-DOOR_W * 0.5 + 0.04, PLINTH_H, doorZ);

  const leafW = DOOR_W - 0.08;
  const leafH = DOOR_H - 0.06;
  const leafT = 0.065;

  // Timber door leaf with cutout-style inset glass sidelight
  const doorLeafGeo = new THREE.BoxGeometry(leafW * 0.68, leafH, leafT);
  const doorLeaf = new THREE.Mesh(doorLeafGeo, timberMat);
  doorLeaf.position.set(leafW * 0.34, leafH * 0.5, 0);
  doorLeaf.castShadow = true;
  doorLeaf.receiveShadow = true;
  doorPivot.add(doorLeaf);

  // Outer right stile & top/bottom rails around vertical glass sidelight
  const stileGeo = new THREE.BoxGeometry(leafW * 0.14, leafH, leafT);
  const rightStile = new THREE.Mesh(stileGeo, timberMat);
  rightStile.position.set(leafW - leafW * 0.07, leafH * 0.5, 0);
  rightStile.castShadow = true;
  doorPivot.add(rightStile);

  const railGeo = new THREE.BoxGeometry(leafW * 0.22, 0.22, leafT);
  const topRail = new THREE.Mesh(railGeo, timberMat);
  topRail.position.set(leafW * 0.77, leafH - 0.11, 0);
  const botRail = new THREE.Mesh(railGeo, timberMat);
  botRail.position.set(leafW * 0.77, 0.11, 0);
  doorPivot.add(topRail, botRail);

  // Vertical glass sidelight inside door
  const sideGlassGeo = new THREE.BoxGeometry(leafW * 0.18, leafH - 0.44, 0.02);
  const sideGlass = new THREE.Mesh(sideGlassGeo, glassMat);
  sideGlass.position.set(leafW * 0.77, leafH * 0.5, 0);
  doorPivot.add(sideGlass);

  // Architectural brass pull handles (both exterior & interior)
  const handleGeo = new THREE.BoxGeometry(0.032, 0.58, 0.14);
  const handle = new THREE.Mesh(handleGeo, brassMat);
  handle.position.set(leafW - 0.12, 1.05, 0);
  doorPivot.add(handle);

  group.add(doorPivot);

  // --- 6b. Real Botanical Destructible Potted Plants & Ceramic Vases (Shootable!) ---
  const fernTex = getLeafTextures('fern');
  const indoorFernGeo = createLeafClusterGeometry('fern');
  const indoorFernMat = new THREE.MeshStandardMaterial({
    map: fernTex.map,
    normalMap: fernTex.normalMap,
    color: 0x5c9646,
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    roughness: 0.62,
  });
  const potGlazeMat = new THREE.MeshStandardMaterial({
    color: 0xe6dfd3,
    roughness: 0.24,
    metalness: 0.06,
  });
  const soilMat = new THREE.MeshStandardMaterial({ color: 0x2b2119, roughness: 0.96 });

  for (const pp of batcher._pottedPlants || []) {
    const pGroup = new THREE.Group();
    pGroup.position.set(pp.cx, pp.baseY, pp.cz);
    pGroup.userData.destructible = { type: 'plant', color: 0x589642, root: pGroup };

    const s = pp.scale || 1.0;
    const potPts = [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.15 * s, 0),
      new THREE.Vector2(0.22 * s, 0.24 * s),
      new THREE.Vector2(0.19 * s, 0.39 * s),
      new THREE.Vector2(0.16 * s, 0.39 * s),
      new THREE.Vector2(0.14 * s, 0.34 * s),
    ];
    const potMesh = new THREE.Mesh(new THREE.LatheGeometry(potPts, 22), potGlazeMat);
    potMesh.castShadow = true;
    potMesh.receiveShadow = true;
    potMesh.userData.destructible = pGroup.userData.destructible;
    pGroup.add(potMesh);

    const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.15 * s, 0.14 * s, 0.03 * s, 14), soilMat);
    soil.position.y = 0.34 * s;
    soil.userData.destructible = pGroup.userData.destructible;
    pGroup.add(soil);

    // 10 real arching botanical fern fronds radiating from the pot!
    const frondCount = 10;
    for (let i = 0; i < frondCount; i++) {
      const ang = (i / frondCount) * Math.PI * 2 + (i % 2) * 0.28;
      const frond = new THREE.Mesh(indoorFernGeo, indoorFernMat);
      frond.position.set(0, 0.34 * s, 0);
      frond.rotation.set(-0.62 - (i % 3) * 0.2, ang, (i % 2 === 0 ? 1 : -1) * 0.08, 'YXZ');
      frond.scale.setScalar((0.52 + (i % 3) * 0.12) * s);
      frond.userData.destructible = pGroup.userData.destructible;
      pGroup.add(frond);
    }
    group.add(pGroup);
  }

  for (const dp of batcher._destructibles || []) {
    if (dp.type === 'ceramicVase') {
      const vasePts = [
        new THREE.Vector2(0.01, 0),
        new THREE.Vector2(0.06, 0),
        new THREE.Vector2(0.105, 0.09),
        new THREE.Vector2(0.085, 0.18),
        new THREE.Vector2(0.045, 0.24),
        new THREE.Vector2(0.058, 0.27),
      ];
      const vaseMesh = new THREE.Mesh(new THREE.LatheGeometry(vasePts, 20), potGlazeMat);
      vaseMesh.position.set(dp.cx, dp.baseY, dp.cz);
      vaseMesh.castShadow = true;
      vaseMesh.userData.destructible = { type: 'ceramic', color: 0xe6dfd3, root: vaseMesh };
      group.add(vaseMesh);
    }
  }

  // Make building windows shatterable when shot!
  const glassMesh = group.getObjectByName('arch_glass');
  if (glassMesh) {
    glassMesh.userData.destructible = { type: 'glass', color: 0xa8e6ff, root: glassMesh };
  }

  // Dynamic Door Collider (marked with isDoor: true)
  const doorCollider = {
    minX: -DOOR_W * 0.5,
    maxX: DOOR_W * 0.5,
    minZ: halfD - WALL_T,
    maxZ: halfD,
    minY: PLINTH_H,
    maxY: PLINTH_H + DOOR_H,
    isDoor: true,
    disabled: false,
  };
  colliders.push(doorCollider);

  const OPEN_ANGLE = (105 * Math.PI) / 180; // Swings cleanly inward into foyer
  const doorState = {
    isOpen: false,
    manualOpen: false,
    angle: 0,
    targetAngle: 0,
  };

  function toggleDoor() {
    doorState.manualOpen = !doorState.manualOpen;
    doorState.isOpen = doorState.manualOpen;
    doorState.targetAngle = doorState.isOpen ? OPEN_ANGLE : 0;
    return doorState.isOpen;
  }

  function updateDoor(dt, playerPos) {
    if (playerPos) {
      const dx = playerPos.x;
      const dz = playerPos.z - halfD;
      const dy = (playerPos.y ?? 0) - PLINTH_H;
      const dist = Math.hypot(dx, dz);
      const onGroundLevel = dy > -1.0 && dy < 2.2;

      if (onGroundLevel && dist <= 3.2) {
        doorState.isOpen = true;
        doorState.targetAngle = OPEN_ANGLE;
      } else if (!doorState.manualOpen && dist > 3.7) {
        doorState.isOpen = false;
        doorState.targetAngle = 0;
      }
    }

    const step = 1 - Math.exp(-7.5 * Math.min(dt || 0.016, 0.1));
    doorState.angle += (doorState.targetAngle - doorState.angle) * step;
    if (Math.abs(doorState.targetAngle - doorState.angle) < 0.002) {
      doorState.angle = doorState.targetAngle;
    }

    // Positive Y rotation swings +X door leaf toward -Z (inward)
    doorPivot.rotation.y = doorState.angle;
    doorCollider.disabled = doorState.angle > 0.65;
  }

  // -------------------------------------------------------------------------
  // 7. Walkable Floor & Stair Elevation Solver
  // -------------------------------------------------------------------------
  function getFloorHeightAt(x, z, currentY = 0) {
    // Outside building footprint
    const insideFootprint = Math.abs(x) <= halfW && Math.abs(z) <= halfD;
    if (!insideFootprint) {
      // Front entry steps ramp (smooth from z = halfD + 1.15 -> y=0 up to z = halfD -> y=0.25)
      if (Math.abs(x) <= 1.35 && z >= halfD - 0.02 && z <= halfD + 1.2) {
        const t = clamp((halfD + 1.15 - z) / 1.15, 0, 1);
        return t * PLINTH_H;
      }
      return 0.0;
    }

    // Inside building: gather all valid walkable heights at (x, z)
    const candidates = [PLINTH_H]; // Ground floor always exists

    const inCutout =
      hasStairs &&
      x >= cutoutMinX - 0.02 &&
      x <= cutoutMaxX + 0.28 &&
      z >= cutoutMinZ &&
      z <= cutoutMaxZ;

    // Upper floor slabs + walkable flat rooftop terrace (excluding stairwell cutout!)
    const maxWalkStory = roofStyle === 'flat' && hasStairs ? stories : stories - 1;
    for (let s = 1; s <= maxWalkStory; s++) {
      if (!inCutout) {
        candidates.push(PLINTH_H + s * floorHeight + (s === stories ? 0.13 : 0));
      }
    }

    // Staircase linear ramps for every flight (including top flight up to flat rooftop!)
    const maxFlight = roofStyle === 'flat' && hasStairs ? stories : stories - 1;
    if (
      hasStairs &&
      x >= stairMinX - 0.12 &&
      x <= stairMaxX + 0.25 &&
      z >= stairTopZ - 0.18 &&
      z <= stairBottomZ + 0.18
    ) {
      const t = clamp((stairBottomZ - z) / (stairBottomZ - stairTopZ), 0, 1);
      for (let s = 0; s < maxFlight; s++) {
        candidates.push(PLINTH_H + s * floorHeight + t * floorHeight);
      }
    }

    // Pick highest walkable surface within step-up tolerance of currentY
    const stepTol = 0.95;
    let best = -Infinity;
    for (const h of candidates) {
      if (h <= currentY + stepTol && h > best) {
        best = h;
      }
    }

    if (best === -Infinity) {
      best = Math.min(...candidates);
    }
    return best;
  }

  // -------------------------------------------------------------------------
  // 8. Clean Resource Disposal
  // -------------------------------------------------------------------------
  const doorGeometries = [doorLeafGeo, stileGeo, railGeo, sideGlassGeo, handleGeo];
  const ownedMaterials = [
    exteriorMat,
    plasterMat,
    woodFloorMat,
    foundationMat,
    accentMat,
    glassMat,
    roofMat,
    timberMat,
    fabricMat,
    ceramicMat,
    emissiveMat,
    brassMat,
  ];

  group.userData.dispose = () => {
    for (const g of built.createdGeometries) g.dispose();
    for (const g of doorGeometries) g.dispose();
    for (const m of ownedMaterials) m.dispose();
  };

  const bounds = {
    minX: -halfW,
    maxX: halfW,
    minZ: -halfD,
    maxZ: halfD,
    minY: 0,
    maxY: totalHeight,
  };

  const spawnPoint = {
    x: 0,
    y: 0,
    z: depth * 0.5 + 5.2,
  };

  const stats = {
    preset: cfg.name,
    stories,
    width,
    depth,
    floorHeight,
    totalHeight: Number(totalHeight.toFixed(2)),
    drawCalls: built.drawCalls + 5, // batched static meshes + door assembly
    triangles: built.triangles + 60,
    colliderCount: colliders.length,
    windowCount,
    pointLights: pointLights.length,
  };

  return {
    group,
    doorPivot,
    doorState,
    toggleDoor,
    updateDoor,
    getFloorHeightAt,
    colliders,
    bounds,
    spawnPoint,
    stats,
  };
}
