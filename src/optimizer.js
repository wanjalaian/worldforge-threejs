import * as THREE from 'three';
import { PRESETS } from './presets.js';
import { generateFoliageData, createLeafClusterGeometry } from './foliageGenerator.js';
import { getBarkTextures, getLeafTextures } from './textures.js';
import {
  createBarkMaterial,
  createFoliageMaterial,
  createFoliageDepthMaterial,
} from './shaders.js';

export const PERF_PROFILES = {
  balanced555x: {
    id: 'balanced555x',
    label: '555X Balanced',
    pixelRatioLab: 1.5,
    pixelRatioWorld: 1.25,
    shadowSizeLab: 2048,
    shadowSizeWorld: 1024,
    lod1Dist: 42,
    lod2Dist: 125,
    leafBudgetMult: 0.72,
    worldCastShadows: true,
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra Visuals',
    pixelRatioLab: 2.0,
    pixelRatioWorld: 1.6,
    shadowSizeLab: 2048,
    shadowSizeWorld: 2048,
    lod1Dist: 65,
    lod2Dist: 170,
    leafBudgetMult: 1.0,
    worldCastShadows: true,
  },
  turbo: {
    id: 'turbo',
    label: 'Max FPS',
    pixelRatioLab: 1.15,
    pixelRatioWorld: 1.0,
    shadowSizeLab: 1024,
    shadowSizeWorld: 512,
    lod1Dist: 26,
    lod2Dist: 85,
    leafBudgetMult: 0.45,
    worldCastShadows: false,
  },
};

// Bake an InstancedMesh of leaf sprigs into a single static BufferGeometry for a species prototype
// so an entire forest of that species can be drawn in ONE InstancedMesh draw call!
function bakeLeafCanopyGeometry(leafGeo, data) {
  const count = data.leafCount;
  if (count === 0) return null;

  const srcPos = leafGeo.attributes.position;
  const srcNorm = leafGeo.attributes.normal;
  const srcUv = leafGeo.attributes.uv;
  const srcIdx = leafGeo.index;
  const vPer = srcPos.count;
  const iPer = srcIdx ? srcIdx.count : vPer;

  const pos = new Float32Array(count * vPer * 3);
  const norm = new Float32Array(count * vPer * 3);
  const uv = new Float32Array(count * vPer * 2);
  const col = new Float32Array(count * vPer * 3);
  const canopyN = new Float32Array(count * vPer * 3);
  const wind = new Float32Array(count * vPer);
  const idx = new Uint32Array(count * iPer);

  const m4 = new THREE.Matrix4();
  const nm3 = new THREE.Matrix3();
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    m4.fromArray(data.leafMatrices, i * 16);
    nm3.getNormalMatrix(m4);
    const cr = data.leafColors[i * 3];
    const cg = data.leafColors[i * 3 + 1];
    const cb = data.leafColors[i * 3 + 2];
    const cnx = data.leafCanopyNormals[i * 3];
    const cny = data.leafCanopyNormals[i * 3 + 1];
    const cnz = data.leafCanopyNormals[i * 3 + 2];
    const w = data.leafWinds[i];

    const vBase = i * vPer;
    for (let j = 0; j < vPer; j++) {
      v.fromBufferAttribute(srcPos, j).applyMatrix4(m4);
      n.fromBufferAttribute(srcNorm, j).applyMatrix3(nm3).normalize();
      const o3 = (vBase + j) * 3;
      const o2 = (vBase + j) * 2;
      pos[o3] = v.x;
      pos[o3 + 1] = v.y;
      pos[o3 + 2] = v.z;
      norm[o3] = n.x;
      norm[o3 + 1] = n.y;
      norm[o3 + 2] = n.z;
      uv[o2] = srcUv.getX(j);
      uv[o2 + 1] = srcUv.getY(j);
      col[o3] = cr;
      col[o3 + 1] = cg;
      col[o3 + 2] = cb;
      canopyN[o3] = cnx;
      canopyN[o3 + 1] = cny;
      canopyN[o3 + 2] = cnz;
      wind[vBase + j] = w;
    }

    const iBase = i * iPer;
    if (srcIdx) {
      for (let k = 0; k < iPer; k++) idx[iBase + k] = vBase + srcIdx.getX(k);
    } else {
      for (let k = 0; k < iPer; k++) idx[iBase + k] = vBase + k;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aCanopyNormal', new THREE.BufferAttribute(canopyN, 3));
  geo.setAttribute('aInstanceWind', new THREE.BufferAttribute(wind, 1));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  return geo;
}

// Create a single camera-facing Y-axis billboard quad (2 triangles!) for distant LOD2 trees (>115m)
// No intersecting X-sheets = zero dark cross seams AND 2x faster than a 4-tri cross-card!
function createSingleBillboardGeometry(width, height) {
  const hw = width * 0.52;
  const positions = new Float32Array([
    -hw, 0, 0,   hw, 0, 0,   hw, height, 0,  -hw, height, 0,
  ]);
  const normals = new Float32Array([
    0, 0.25, 1,  0, 0.25, 1,  0, 0.25, 1,  0, 0.25, 1,
  ]);
  const uvs = new Float32Array([
    0, 0,  1, 0,  1, 1,  0, 1,
  ]);
  const indices = [0, 1, 2, 0, 2, 3];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

// Bake a 256x256 impostor snapshot of a species prototype using an offscreen WebGLRenderTarget
function bakeSpeciesImpostor(renderer, woodGeo, barkMat, leafGeo, leafMat) {
  const tempScene = new THREE.Scene();
  const dirLight = new THREE.DirectionalLight('#fff4de', 2.8);
  dirLight.position.set(10, 14, 12);
  tempScene.add(dirLight);
  tempScene.add(new THREE.HemisphereLight('#a8d0fa', '#4b5b3c', 1.3));

  const group = new THREE.Group();
  const wMesh = new THREE.Mesh(woodGeo, barkMat);
  group.add(wMesh);
  if (leafGeo) {
    const lMat = new THREE.MeshStandardMaterial({
      map: leafMat.map,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.72,
      vertexColors: true,
    });
    const lMesh = new THREE.Mesh(leafGeo, lMat);
    group.add(lMesh);
  }
  tempScene.add(group);

  const box = new THREE.Box3().setFromObject(group);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.z, size.y * 0.85, 1.5);
  const halfH = Math.max(size.y * 0.54, 0.8);
  const halfW = maxDim * 0.58;
  const orthoCam = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.1, 60);
  orthoCam.position.set(0, center.y, 20);
  orthoCam.lookAt(0, center.y, 0);

  const rt = new THREE.WebGLRenderTarget(256, 256, {
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: true,
  });

  const prevTarget = renderer.getRenderTarget();
  const prevClearAlpha = renderer.getClearAlpha();
  const prevClearColor = renderer.getClearColor(new THREE.Color());

  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(tempScene, orthoCam);

  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevClearColor, prevClearAlpha);

  return {
    texture: rt.texture,
    renderTarget: rt,
    width: halfW * 2,
    height: halfH * 2,
  };
}

// Manages hundreds of world-placed trees/bushes across all species in minimal GPU draw calls + 3-tier LOD!
export class ForestBatchRenderer {
  constructor(renderer, sharedUniforms) {
    this.renderer = renderer;
    this.sharedUniforms = sharedUniforms;
    this.group = new THREE.Group();
    this.group.name = 'InstancedWorldFoliage';
    this.prototypes = new Map();
    this.instances = []; // { id, species, x, y, z, scale, rotY, colorTint }
    this.meshesBySpecies = new Map();
    this.dirty = false;
    this.profile = PERF_PROFILES.balanced555x;

    this._dummy = new THREE.Object3D();
    this._col = new THREE.Color();
  }

  setProfile(profileKey) {
    this.profile = PERF_PROFILES[profileKey] || PERF_PROFILES.balanced555x;
    this.rebuildAllMeshes();
  }

  // Lazily build & cache LOD0, LOD1, and LOD2 impostor prototype for a species
  getPrototype(speciesKey) {
    if (this.prototypes.has(speciesKey)) return this.prototypes.get(speciesKey);

    const basePreset = PRESETS[speciesKey] || PRESETS.englishOak;

    // LOD0: crisp world-optimized hero tree (slightly leaner density than single-tree Lab for smooth forests)
    const lod0Params = {
      ...basePreset,
      leafDensity: Math.max(4, Math.round(basePreset.leafDensity * 0.65)),
      leafSize: basePreset.leafSize * 1.12,
    };
    const lod0Data = generateFoliageData(lod0Params);
    const leafCardGeo = createLeafClusterGeometry(basePreset.leafStyle);
    const lod0LeafGeo = bakeLeafCanopyGeometry(leafCardGeo, lod0Data);

    // LOD1: mid-distance (45% fewer leaves, 1.38x larger sprigs, 1 fewer branch level)
    const lod1Params = {
      ...basePreset,
      branchLevels: Math.max(1, basePreset.branchLevels - 1),
      leafDensity: Math.max(3, Math.round(basePreset.leafDensity * 0.36)),
      leafSize: basePreset.leafSize * 1.48,
    };
    const lod1Data = generateFoliageData(lod1Params);
    const lod1LeafGeo = bakeLeafCanopyGeometry(leafCardGeo, lod1Data);
    leafCardGeo.dispose();

    const barkTex = getBarkTextures(basePreset.barkStyle);
    const barkMat = createBarkMaterial(barkTex, this.sharedUniforms);

    const leafTex = getLeafTextures(basePreset.leafStyle, basePreset.blossoms, basePreset.blossomColor);
    const leafMat = createFoliageMaterial(leafTex, this.sharedUniforms);
    leafMat.vertexColors = true;
    const depthMat = createFoliageDepthMaterial(leafTex, this.sharedUniforms);

    // LOD2: baked 2-triangle cylindrical camera-facing impostor (for distant horizon trees > 115m!)
    const imp = bakeSpeciesImpostor(this.renderer, lod0Data.woodGeometry, barkMat, lod0LeafGeo, leafMat);
    const lod2Geo = createSingleBillboardGeometry(imp.width, imp.height);
    const lod2Mat = new THREE.MeshBasicMaterial({
      map: imp.texture,
      alphaTest: 0.38,
      side: THREE.DoubleSide,
    });

    const proto = {
      speciesKey,
      lod0WoodGeo: lod0Data.woodGeometry,
      lod0LeafGeo,
      lod1WoodGeo: lod1Data.woodGeometry,
      lod1LeafGeo,
      lod2Geo,
      lod2Mat,
      barkMat,
      leafMat,
      depthMat,
      impostorRT: imp.renderTarget,
    };
    this.prototypes.set(speciesKey, proto);
    return proto;
  }

  clear() {
    this.instances = [];
    this.rebuildAllMeshes();
  }

  addInstance(inst) {
    this.instances.push({
      id: inst.id || `f_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      species: PRESETS[inst.species] ? inst.species : 'englishOak',
      x: inst.x ?? 0,
      y: inst.y ?? 0,
      z: inst.z ?? 0,
      scale: inst.scale ?? 1.0,
      rotY: inst.rotY ?? Math.random() * Math.PI * 2,
      tint: inst.tint ?? (0.88 + Math.random() * 0.22),
    });
    this.dirty = true;
  }

  removeNear(x, z, radius) {
    const r2 = radius * radius;
    const before = this.instances.length;
    this.instances = this.instances.filter((it) => {
      const dx = it.x - x;
      const dz = it.z - z;
      return dx * dx + dz * dz > r2;
    });
    if (this.instances.length !== before) {
      this.dirty = true;
    }
    return before - this.instances.length;
  }

  rebuildAllMeshes() {
    // Clear existing InstancedMeshes (keep cached prototypes!)
    for (const entry of this.meshesBySpecies.values()) {
      for (const m of Object.values(entry)) {
        if (m) this.group.remove(m);
      }
    }
    this.meshesBySpecies.clear();

    // Group instances by species
    const bySpecies = new Map();
    for (const inst of this.instances) {
      if (!bySpecies.has(inst.species)) bySpecies.set(inst.species, []);
      bySpecies.get(inst.species).push(inst);
    }

    const castShadow = this.profile.worldCastShadows;

    for (const [speciesKey, list] of bySpecies.entries()) {
      const proto = this.getPrototype(speciesKey);
      const maxN = list.length;

      const lod0Wood = new THREE.InstancedMesh(proto.lod0WoodGeo, proto.barkMat, maxN);
      lod0Wood.castShadow = castShadow;
      lod0Wood.receiveShadow = true;
      lod0Wood.frustumCulled = false;

      const lod0Leaf = proto.lod0LeafGeo
        ? new THREE.InstancedMesh(proto.lod0LeafGeo, proto.leafMat, maxN)
        : null;
      if (lod0Leaf) {
        lod0Leaf.castShadow = castShadow;
        lod0Leaf.receiveShadow = true;
        lod0Leaf.customDepthMaterial = proto.depthMat;
        lod0Leaf.frustumCulled = false;
      }

      const lod1Wood = new THREE.InstancedMesh(proto.lod1WoodGeo, proto.barkMat, maxN);
      lod1Wood.castShadow = false;
      lod1Wood.receiveShadow = true;
      lod1Wood.frustumCulled = false;

      const lod1Leaf = proto.lod1LeafGeo
        ? new THREE.InstancedMesh(proto.lod1LeafGeo, proto.leafMat, maxN)
        : null;
      if (lod1Leaf) {
        lod1Leaf.castShadow = false;
        lod1Leaf.receiveShadow = true;
        lod1Leaf.frustumCulled = false;
      }

      const lod2Imp = new THREE.InstancedMesh(proto.lod2Geo, proto.lod2Mat, maxN);
      lod2Imp.castShadow = false;
      lod2Imp.receiveShadow = false;
      lod2Imp.frustumCulled = false;

      this.group.add(lod0Wood, lod1Wood, lod2Imp);
      if (lod0Leaf) this.group.add(lod0Leaf);
      if (lod1Leaf) this.group.add(lod1Leaf);

      this.meshesBySpecies.set(speciesKey, {
        list,
        lod0Wood,
        lod0Leaf,
        lod1Wood,
        lod1Leaf,
        lod2Imp,
      });
    }

    this.dirty = false;
  }

  // Fast per-frame LOD bucketing by squared camera distance
  updateLODs(camera) {
    if (this.dirty) this.rebuildAllMeshes();
    if (this.meshesBySpecies.size === 0) return;

    const cx = camera.position.x;
    const cz = camera.position.z;
    const d1Sq = this.profile.lod1Dist * this.profile.lod1Dist;
    const d2Sq = this.profile.lod2Dist * this.profile.lod2Dist;

    const dummy = this._dummy;
    const col = this._col;

    for (const entry of this.meshesBySpecies.values()) {
      let c0 = 0;
      let c1 = 0;
      let c2 = 0;

      for (let i = 0; i < entry.list.length; i++) {
        const it = entry.list[i];
        const dx = it.x - cx;
        const dz = it.z - cz;
        const distSq = dx * dx + dz * dz;

        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.rotY, 0);
        dummy.scale.setScalar(it.scale);
        dummy.updateMatrix();

        col.setRGB(it.tint, it.tint, it.tint);

        if (distSq < d1Sq) {
          entry.lod0Wood.setMatrixAt(c0, dummy.matrix);
          if (entry.lod0Leaf) {
            entry.lod0Leaf.setMatrixAt(c0, dummy.matrix);
            entry.lod0Leaf.setColorAt(c0, col);
          }
          c0++;
        } else if (distSq < d2Sq) {
          entry.lod1Wood.setMatrixAt(c1, dummy.matrix);
          if (entry.lod1Leaf) {
            entry.lod1Leaf.setMatrixAt(c1, dummy.matrix);
            entry.lod1Leaf.setColorAt(c1, col);
          }
          c1++;
        } else {
          // Distant horizon LOD2: rotate single 2-tri impostor quad smoothly to face camera around Y axis!
          dummy.rotation.set(0, Math.atan2(cx - it.x, cz - it.z), 0);
          dummy.updateMatrix();
          entry.lod2Imp.setMatrixAt(c2, dummy.matrix);
          entry.lod2Imp.setColorAt(c2, col);
          c2++;
        }
      }

      entry.lod0Wood.count = c0;
      entry.lod0Wood.instanceMatrix.needsUpdate = true;
      if (entry.lod0Leaf) {
        entry.lod0Leaf.count = c0;
        entry.lod0Leaf.instanceMatrix.needsUpdate = true;
        if (entry.lod0Leaf.instanceColor) entry.lod0Leaf.instanceColor.needsUpdate = true;
      }

      entry.lod1Wood.count = c1;
      entry.lod1Wood.instanceMatrix.needsUpdate = true;
      if (entry.lod1Leaf) {
        entry.lod1Leaf.count = c1;
        entry.lod1Leaf.instanceMatrix.needsUpdate = true;
        if (entry.lod1Leaf.instanceColor) entry.lod1Leaf.instanceColor.needsUpdate = true;
      }

      entry.lod2Imp.count = c2;
      entry.lod2Imp.instanceMatrix.needsUpdate = true;
      if (entry.lod2Imp.instanceColor) entry.lod2Imp.instanceColor.needsUpdate = true;
    }
  }

  // Reload cached prototypes when NB3 photo textures finish loading
  invalidatePrototypes() {
    for (const proto of this.prototypes.values()) {
      proto.lod0WoodGeo.dispose();
      if (proto.lod0LeafGeo) proto.lod0LeafGeo.dispose();
      proto.lod1WoodGeo.dispose();
      if (proto.lod1LeafGeo) proto.lod1LeafGeo.dispose();
      proto.lod2Geo.dispose();
      proto.lod2Mat.dispose();
      proto.barkMat.dispose();
      proto.leafMat.dispose();
      proto.depthMat.dispose();
      proto.impostorRT.dispose();
    }
    this.prototypes.clear();
    this.dirty = true;
  }

  getTotalCount() {
    return this.instances.length;
  }
}
