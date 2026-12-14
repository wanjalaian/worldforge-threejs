import * as THREE from 'three';
import { createRng, randRange } from './noise.js';

export const FEATURED_LOCATIONS = [
  { id: 'central_park', label: 'Central Park, NY', lat: 40.7712, lon: -73.9742, biome: 'temperate' },
  { id: 'shibuya', label: 'Shibuya, Tokyo', lat: 35.6595, lon: 139.7004, biome: 'japan' },
  { id: 'nairobi', label: 'Westlands, Nairobi', lat: -1.2647, lon: 36.8019, biome: 'tropical' },
  { id: 'paris', label: 'Champ de Mars, Paris', lat: 48.8556, lon: 2.2986, biome: 'europe' },
];

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

let facadeTexCache = null;

// Procedural architectural facade texture (glass + concrete mullions + warm lit windows)
export function getFacadeTexture() {
  if (facadeTexCache) return facadeTexCache;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Architectural concrete/stone base
  ctx.fillStyle = '#c8c6be';
  ctx.fillRect(0, 0, size, size);

  const cols = 8;
  const rows = 8;
  const cw = size / cols;
  const ch = size / rows;
  const rng = createRng(404);

  for (let r = 0; r < rows; r++) {
    // Floor slab ledge
    ctx.fillStyle = 'rgba(40, 44, 52, 0.25)';
    ctx.fillRect(0, r * ch, size, 4);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.fillRect(0, r * ch + 4, size, 2);

    for (let c = 0; c < cols; c++) {
      const x = c * cw + 6;
      const y = r * ch + 10;
      const w = cw - 12;
      const h = ch - 18;

      // Window glass: mix of cool sky-reflecting panes & warm interior-lit offices
      const lit = rng();
      const grad = ctx.createLinearGradient(x, y, x, y + h);
      if (lit > 0.72) {
        grad.addColorStop(0, '#ffe4a8');
        grad.addColorStop(1, '#c89b5c');
      } else if (lit > 0.35) {
        grad.addColorStop(0, '#4d657c');
        grad.addColorStop(1, '#263442');
      } else {
        grad.addColorStop(0, '#334556');
        grad.addColorStop(1, '#1b242e');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, w, h);

      // Subtle vertical mullion & window frame
      ctx.strokeStyle = 'rgba(25, 30, 36, 0.55)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, h);
      ctx.beginPath();
      ctx.moveTo(x + w * 0.5, y);
      ctx.lineTo(x + w * 0.5, y + h);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  facadeTexCache = tex;
  return tex;
}

// Project lat/lon to local world meters (x = East, z = South)
function latLonToLocal(lat, lon, originLat, originLon) {
  const latRad = (originLat * Math.PI) / 180;
  const metersPerDegLat = 111132.92;
  const metersPerDegLon = 111320 * Math.cos(latRad);
  return {
    x: (lon - originLon) * metersPerDegLon,
    z: -(lat - originLat) * metersPerDegLat,
  };
}

export async function geocodeLocation(query) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Geocoder error ${res.status}`);
  const data = await res.json();
  if (!data || data.length === 0) throw new Error(`Location not found: "${query}"`);
  return {
    lat: parseFloat(data[0].lat),
    lon: parseFloat(data[0].lon),
    label: data[0].display_name.split(',').slice(0, 2).join(', '),
  };
}

export async function fetchOSMWorld(lat, lon, radiusMeters = 210) {
  const query = `
    [out:json][timeout:14];
    (
      way["building"](around:${radiusMeters},${lat},${lon});
      way["highway"~"primary|secondary|tertiary|residential|pedestrian|footway|path"](around:${radiusMeters},${lat},${lon});
      way["leisure"="park"](around:${radiusMeters},${lat},${lon});
      way["landuse"~"forest|grass|meadow|recreation_ground"](around:${radiusMeters},${lat},${lon});
      way["natural"="water"](around:${radiusMeters},${lat},${lon});
      node["natural"="tree"](around:${radiusMeters},${lat},${lon});
    );
    out body;
    >;
    out skel qt;
  `;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 13000);
      const res = await fetch(endpoint, {
        method: 'POST',
        body: `data=${encodeURIComponent(query)}`,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (!res.ok) continue;
      const json = await res.json();
      if (json && Array.isArray(json.elements) && json.elements.length > 0) {
        return { elements: json.elements, source: 'osm' };
      }
    } catch {
      // Try next mirror
    }
  }

  // Resilient procedural fallback if Overpass is unreachable or rate-limited
  return { elements: null, source: 'procedural_fallback' };
}

// Point-in-polygon helper for scattering realistic trees inside OSM parks
function pointInPoly(px, pz, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, zi = poly[i].z;
    const xj = poly[j].x, zj = poly[j].z;
    const intersect = (zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// Parse OSM elements into merged, 1-draw-call-per-layer Three.js meshes + foliage placements!
export function buildRealWorldScene(osmResult, originLat, originLon, biome = 'temperate') {
  const rng = createRng(Math.abs(Math.round((originLat * 1000 + originLon * 1000) * 13)) || 1337);

  const bPos = [], bNorm = [], bUv = [], bCol = [], bIdx = [];
  let bVerts = 0;

  const rPos = [], rNorm = [], rIdx = [];
  let rVerts = 0;

  const pPos = [], pNorm = [], pIdx = [];
  let pVerts = 0;

  const wPos = [], wNorm = [], wIdx = [];
  let wVerts = 0;

  const foliageSpawns = [];
  const buildingBoxes = [];

  const biomePalettes = {
    japan: ['japaneseMaple', 'englishOak', 'scotsPine', 'floweringBush', 'forestFern'],
    tropical: ['englishOak', 'weepingWillow', 'floweringBush', 'forestFern'],
    europe: ['englishOak', 'silverBirch', 'floweringBush', 'weepingWillow'],
    temperate: ['englishOak', 'scotsPine', 'silverBirch', 'japaneseMaple', 'floweringBush', 'forestFern'],
  };
  const speciesPool = biomePalettes[biome] || biomePalettes.temperate;

  const buildingTints = [
    new THREE.Color('#d8d2c7'), // warm limestone
    new THREE.Color('#b6c2cc'), // steel/glass blue-grey
    new THREE.Color('#c8a894'), // muted terracotta
    new THREE.Color('#c6c8c4'), // concrete
    new THREE.Color('#9fa7b0'), // slate office
  ];

  function addExtrudedBuilding(pts, height) {
    if (pts.length < 3) return;
    // Compute 2D bounding box & skip degenerate polygons
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    if (maxX - minX < 2 || maxZ - minZ < 2) return;
    buildingBoxes.push({ minX: minX - 2.5, maxX: maxX + 2.5, minZ: minZ - 2.5, maxZ: maxZ + 2.5 });

    const tint = buildingTints[Math.floor(rng() * buildingTints.length)];
    const shade = 0.86 + rng() * 0.22;
    const cr = tint.r * shade;
    const cg = tint.g * shade;
    const cb = tint.b * shade;

    // Extrude walls
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;

      const nx = -dz / len;
      const nz = dx / len;
      const uLen = len / 12;
      const vLen = height / 12;

      const base = bVerts;
      bPos.push(
        a.x, 0, a.z,
        b.x, 0, b.z,
        b.x, height, b.z,
        a.x, height, a.z
      );
      for (let k = 0; k < 4; k++) {
        bNorm.push(nx, 0, nz);
        const ao = k < 2 ? 0.78 : 1.0;
        bCol.push(cr * ao, cg * ao, cb * ao);
      }
      bUv.push(0, 0, uLen, 0, uLen, vLen, 0, vLen);
      bIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      bVerts += 4;
    }

    // Flat roof via THREE.ShapeUtils.triangulateShape
    const shapePts = pts.map((p) => new THREE.Vector2(p.x, p.z));
    const tris = THREE.ShapeUtils.triangulateShape(shapePts, []);
    const roofBase = bVerts;
    for (const p of pts) {
      bPos.push(p.x, height, p.z);
      bNorm.push(0, 1, 0);
      bUv.push(0.02, 0.02);
      bCol.push(cr * 0.65, cg * 0.65, cb * 0.68);
    }
    for (const t of tris) {
      bIdx.push(roofBase + t[0], roofBase + t[2], roofBase + t[1]);
    }
    bVerts += pts.length;
  }

  function addRoadStrip(pts, width, yElev = 0.06) {
    if (pts.length < 2) return;
    const hw = width * 0.5;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;
      const px = (-dz / len) * hw;
      const pz = (dx / len) * hw;

      const base = rVerts;
      rPos.push(
        a.x - px, yElev, a.z - pz,
        a.x + px, yElev, a.z + pz,
        b.x + px, yElev, b.z + pz,
        b.x - px, yElev, b.z - pz
      );
      for (let k = 0; k < 4; k++) rNorm.push(0, 1, 0);
      rIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      rVerts += 4;
    }
  }

  function addFlatPolygon(pts, targetPos, targetNorm, targetIdx, vertCounterObj, yElev) {
    if (pts.length < 3) return;
    const shapePts = pts.map((p) => new THREE.Vector2(p.x, p.z));
    const tris = THREE.ShapeUtils.triangulateShape(shapePts, []);
    const base = vertCounterObj.count;
    for (const p of pts) {
      targetPos.push(p.x, yElev, p.z);
      targetNorm.push(0, 1, 0);
    }
    for (const t of tris) {
      targetIdx.push(base + t[0], base + t[2], base + t[1]);
    }
    vertCounterObj.count += pts.length;
  }

  const parkPolys = [];

  if (osmResult.elements) {
    const nodes = new Map();
    for (const el of osmResult.elements) {
      if (el.type === 'node') nodes.set(el.id, el);
    }

    for (const el of osmResult.elements) {
      if (el.type === 'node' && el.tags?.natural === 'tree') {
        const p = latLonToLocal(el.lat, el.lon, originLat, originLon);
        if (Math.hypot(p.x, p.z) < 200) {
          foliageSpawns.push({
            species: speciesPool[Math.floor(rng() * Math.min(3, speciesPool.length))],
            x: p.x,
            y: 0,
            z: p.z,
            scale: randRange(rng, 0.78, 1.25),
            rotY: rng() * Math.PI * 2,
          });
        }
      } else if (el.type === 'way' && el.nodes && el.tags) {
        const pts = [];
        for (const nid of el.nodes) {
          const nd = nodes.get(nid);
          if (nd) pts.push(latLonToLocal(nd.lat, nd.lon, originLat, originLon));
        }
        if (pts.length < 2) continue;

        if (el.tags.building) {
          if (pts.length >= 4 && pts[0].x === pts[pts.length - 1].x && pts[0].z === pts[pts.length - 1].z) {
            pts.pop();
          }
          let h = 10 + rng() * 14;
          if (el.tags.height) {
            const parsed = parseFloat(el.tags.height);
            if (!Number.isNaN(parsed) && parsed > 2) h = Math.min(parsed, 110);
          } else if (el.tags['building:levels']) {
            const lvls = parseFloat(el.tags['building:levels']);
            if (!Number.isNaN(lvls) && lvls > 0) h = Math.min(lvls * 3.4, 110);
          }
          addExtrudedBuilding(pts, h);
        } else if (el.tags.highway) {
          const hw = el.tags.highway;
          const width = hw === 'primary' ? 9.5 : hw === 'secondary' ? 7.2 : hw === 'tertiary' ? 5.6 : hw === 'residential' ? 4.5 : 2.2;
          addRoadStrip(pts, width, hw === 'footway' || hw === 'path' ? 0.08 : 0.05);
        } else if (el.tags.leisure === 'park' || ['forest', 'grass', 'meadow', 'recreation_ground'].includes(el.tags.landuse)) {
          if (pts.length >= 4 && pts[0].x === pts[pts.length - 1].x && pts[0].z === pts[pts.length - 1].z) pts.pop();
          const cObj = { count: pVerts };
          addFlatPolygon(pts, pPos, pNorm, pIdx, cObj, 0.03);
          pVerts = cObj.count;
          parkPolys.push(pts);
        } else if (el.tags.natural === 'water') {
          if (pts.length >= 4 && pts[0].x === pts[pts.length - 1].x && pts[0].z === pts[pts.length - 1].z) pts.pop();
          const cObj = { count: wVerts };
          addFlatPolygon(pts, wPos, wNorm, wIdx, cObj, 0.04);
          wVerts = cObj.count;
        }
      }
    }
  } else {
    // Procedural realistic city-park fallback (central green park surrounded by avenues & urban skyline)
    addRoadStrip([{ x: -130, z: -48 }, { x: 130, z: -48 }], 8.5, 0.05);
    addRoadStrip([{ x: -130, z: 48 }, { x: 130, z: 48 }], 8.5, 0.05);
    addRoadStrip([{ x: -55, z: -130 }, { x: -55, z: 130 }], 8.5, 0.05);
    addRoadStrip([{ x: 55, z: -130 }, { x: 55, z: 130 }], 8.5, 0.05);

    const centralPark = [
      { x: -46, z: -40 }, { x: 46, z: -40 }, { x: 46, z: 40 }, { x: -46, z: 40 },
    ];
    const cObj = { count: pVerts };
    addFlatPolygon(centralPark, pPos, pNorm, pIdx, cObj, 0.03);
    pVerts = cObj.count;
    parkPolys.push(centralPark);

    // Surrounding city blocks
    const blocks = [
      [-105, -95], [-72, -95], [-20, -95], [22, -95], [75, -95], [105, -95],
      [-105, -20], [-82, 18], [82, -22], [92, 18],
      [-105, 85], [-68, 88], [-18, 86], [26, 88], [82, 85],
    ];
    for (const [bx, bz] of blocks) {
      const bw = randRange(rng, 16, 28);
      const bd = randRange(rng, 14, 24);
      const bh = randRange(rng, 10, 44);
      addExtrudedBuilding([
        { x: bx - bw * 0.5, z: bz - bd * 0.5 },
        { x: bx + bw * 0.5, z: bz - bd * 0.5 },
        { x: bx + bw * 0.5, z: bz + bd * 0.5 },
        { x: bx - bw * 0.5, z: bz + bd * 0.5 },
      ], bh);
    }
  }

  // Auto-populate parks with lush realistic trees, bushes, and ferns (capped at ~140 for buttery 555X FPS!)
  const isInsideBuilding = (x, z) =>
    buildingBoxes.some((b) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ);

  const targetTrees = Math.max(0, 115 - foliageSpawns.length);
  if (parkPolys.length > 0 && targetTrees > 0) {
    let attempts = 0;
    let added = 0;
    while (added < targetTrees && attempts < targetTrees * 8) {
      attempts++;
      const poly = parkPolys[Math.floor(rng() * parkPolys.length)];
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const p of poly) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }
      const x = randRange(rng, minX, maxX);
      const z = randRange(rng, minZ, maxZ);
      if (Math.hypot(x, z) > 175 || isInsideBuilding(x, z)) continue;
      if (!pointInPoly(x, z, poly)) continue;

      const sp = speciesPool[Math.floor(rng() * speciesPool.length)];
      foliageSpawns.push({
        species: sp,
        x,
        y: 0,
        z,
        scale: sp === 'floweringBush' || sp === 'forestFern' ? randRange(rng, 0.85, 1.45) : randRange(rng, 0.72, 1.25),
        rotY: rng() * Math.PI * 2,
      });
      added++;
    }
  }

  // If a dense urban district has few mapped parks/trees, add tasteful boulevard street trees outside buildings
  if (foliageSpawns.length < 35) {
    let attempts = 0;
    while (foliageSpawns.length < 48 && attempts < 260) {
      attempts++;
      const x = randRange(rng, -95, 95);
      const z = randRange(rng, -95, 95);
      if (isInsideBuilding(x, z)) continue;
      const sp = speciesPool[Math.floor(rng() * speciesPool.length)];
      foliageSpawns.push({
        species: sp,
        x,
        y: 0,
        z,
        scale: randRange(rng, 0.75, 1.15),
        rotY: rng() * Math.PI * 2,
      });
    }
  }

  // Build final ultra-low-draw-call Three.js Group
  const cityGroup = new THREE.Group();
  cityGroup.name = 'RealWorldCity';

  if (bVerts > 0) {
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
    bGeo.setAttribute('normal', new THREE.Float32BufferAttribute(bNorm, 3));
    bGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bUv, 2));
    bGeo.setAttribute('color', new THREE.Float32BufferAttribute(bCol, 3));
    bGeo.setIndex(bIdx);
    const bMat = new THREE.MeshStandardMaterial({
      map: getFacadeTexture(),
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.14,
    });
    const bMesh = new THREE.Mesh(bGeo, bMat);
    bMesh.name = 'OSMBuildings';
    bMesh.castShadow = true;
    bMesh.receiveShadow = true;
    cityGroup.add(bMesh);
  }

  if (rVerts > 0) {
    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
    rGeo.setAttribute('normal', new THREE.Float32BufferAttribute(rNorm, 3));
    rGeo.setIndex(rIdx);
    const rMat = new THREE.MeshStandardMaterial({
      color: '#34383e',
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const rMesh = new THREE.Mesh(rGeo, rMat);
    rMesh.name = 'OSMRoads';
    rMesh.receiveShadow = true;
    cityGroup.add(rMesh);
  }

  if (pVerts > 0) {
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
    pGeo.setAttribute('normal', new THREE.Float32BufferAttribute(pNorm, 3));
    pGeo.setIndex(pIdx);
    const pMat = new THREE.MeshStandardMaterial({
      color: '#3e5e32',
      roughness: 0.95,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const pMesh = new THREE.Mesh(pGeo, pMat);
    pMesh.name = 'OSMParks';
    pMesh.receiveShadow = true;
    cityGroup.add(pMesh);
  }

  if (wVerts > 0) {
    const wGeo = new THREE.BufferGeometry();
    wGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
    wGeo.setAttribute('normal', new THREE.Float32BufferAttribute(wNorm, 3));
    wGeo.setIndex(wIdx);
    const wMat = new THREE.MeshStandardMaterial({
      color: '#2b5d78',
      roughness: 0.18,
      metalness: 0.35,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const wMesh = new THREE.Mesh(wGeo, wMat);
    wMesh.name = 'OSMWater';
    wMesh.receiveShadow = true;
    cityGroup.add(wMesh);
  }

  return {
    cityGroup,
    foliageSpawns,
    stats: {
      buildings: buildingBoxes.length,
      trees: foliageSpawns.length,
      source: osmResult.source,
    },
  };
}
