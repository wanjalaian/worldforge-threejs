import * as THREE from 'three';
import { createRng, tileableFbm2D } from './noise.js';

const TEXTURE_SIZE = 512;
const archCache = new Map();
let nb3PreloadPromise = null;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Sobel 3x3 normal map generator from a tileable scalar heightfield
function heightToNormalCanvas(hData, size, strength = 2.0) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const out = img.data;

  const sample = (x, y) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return hData[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const tc = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const ml = sample(x - 1, y);
      const mr = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const bc = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * strength;
      const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * strength;
      const dz = 1.0;

      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = dz * invLen;

      const p = (y * size + x) * 4;
      out[p] = clamp(Math.round((nx * 0.5 + 0.5) * 255), 0, 255);
      out[p + 1] = clamp(Math.round((ny * 0.5 + 0.5) * 255), 0, 255);
      out[p + 2] = clamp(Math.round((nz * 0.5 + 0.5) * 255), 0, 255);
      out[p + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

function makeCanvasTexture(canvas, isSRGB = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (isSRGB) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function generateProceduralArch(style) {
  const size = TEXTURE_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const hData = new Float32Array(size * size);

  let roughness = 0.84;
  let normalStrength = 2.0;

  if (style === 'brick') {
    roughness = 0.86;
    normalStrength = 3.2;
    const rows = 12;
    const cols = 6;
    const rowH = size / rows;
    const colW = size / cols;
    const mortarPx = 3.5;

    // Precompute per-brick hue/value variation
    const rng = createRng(4011);
    const brickPalette = [];
    for (let r = 0; r < rows; r++) {
      brickPalette[r] = [];
      for (let c = 0; c < cols; c++) {
        const tone = rng();
        brickPalette[r][c] = {
          dr: (tone - 0.5) * 44 + (rng() - 0.5) * 18,
          dg: (tone - 0.5) * 26 + (rng() - 0.5) * 12,
          db: (tone - 0.5) * 20 + (rng() - 0.5) * 10,
          hOff: (rng() - 0.5) * 0.14,
        };
      }
    }

    for (let y = 0; y < size; y++) {
      const v = y / size;
      const row = Math.floor(y / rowH) % rows;
      const localY = y - Math.floor(y / rowH) * rowH;
      const stagger = (row % 2) * (colW * 0.5);

      for (let x = 0; x < size; x++) {
        const u = x / size;
        const sx = (x + stagger) % size;
        const col = Math.floor(sx / colW) % cols;
        const localX = sx - Math.floor(sx / colW) * colW;

        const edgeY = Math.min(localY, rowH - localY);
        const edgeX = Math.min(localX, colW - localX);
        const edgeDist = Math.min(edgeX, edgeY);

        const nCoarse = tileableFbm2D(u, v, 8, 8, 3, 17);
        const nFine = tileableFbm2D(u, v, 32, 32, 2, 53);
        const jitter = (nFine - 0.5) * 1.4;
        const brickMask = smoothstep(mortarPx * 0.55, mortarPx * 1.35, edgeDist + jitter);

        const bv = brickPalette[row][col];
        const bR = clamp(152 + bv.dr + (nCoarse - 0.5) * 28 + (nFine - 0.5) * 16, 40, 235);
        const bG = clamp(82 + bv.dg + (nCoarse - 0.5) * 18 + (nFine - 0.5) * 12, 25, 200);
        const bB = clamp(62 + bv.db + (nCoarse - 0.5) * 14 + (nFine - 0.5) * 10, 20, 185);

        const mR = 178 + (nFine - 0.5) * 24;
        const mG = 172 + (nFine - 0.5) * 22;
        const mB = 160 + (nFine - 0.5) * 20;

        const p = (y * size + x) * 4;
        d[p] = clamp(Math.round(lerp(mR, bR, brickMask)), 0, 255);
        d[p + 1] = clamp(Math.round(lerp(mG, bG, brickMask)), 0, 255);
        d[p + 2] = clamp(Math.round(lerp(mB, bB, brickMask)), 0, 255);
        d[p + 3] = 255;

        const brickH = 0.72 + bv.hOff + (nCoarse - 0.5) * 0.14 + (nFine - 0.5) * 0.1;
        hData[y * size + x] = lerp(0.18 + nFine * 0.08, brickH, brickMask);
      }
    }
  } else if (style === 'concrete') {
    roughness = 0.82;
    normalStrength = 1.8;
    const panelCols = 2;
    const panelRows = 4;
    const panelW = size / panelCols;
    const panelH = size / panelRows;

    for (let y = 0; y < size; y++) {
      const v = y / size;
      const ly = y % panelH;
      const seamY = Math.min(ly, panelH - ly);

      for (let x = 0; x < size; x++) {
        const u = x / size;
        const lx = x % panelW;
        const seamX = Math.min(lx, panelW - lx);
        const seamDist = Math.min(seamX, seamY);
        const seam = smoothstep(0.8, 2.8, seamDist);

        // Subtle tie-rod dimples
        const cx1 = lx - panelW * 0.25;
        const cx2 = lx - panelW * 0.75;
        const cy = ly - panelH * 0.5;
        const dHole = Math.min(Math.hypot(cx1, cy), Math.hypot(cx2, cy));
        const hole = smoothstep(2.5, 5.2, dHole);

        const nBroad = tileableFbm2D(u, v, 4, 4, 4, 91);
        const nMid = tileableFbm2D(u, v, 16, 16, 3, 131);
        const nFine = tileableFbm2D(u, v, 48, 48, 2, 173);

        const base = 178 + (nBroad - 0.5) * 32 + (nMid - 0.5) * 18 + (nFine - 0.5) * 14;
        const shade = lerp(0.74, 1.0, seam) * lerp(0.76, 1.0, hole);

        const p = (y * size + x) * 4;
        d[p] = clamp(Math.round(base * shade * 1.01), 0, 255);
        d[p + 1] = clamp(Math.round(base * shade * 1.0), 0, 255);
        d[p + 2] = clamp(Math.round(base * shade * 0.97), 0, 255);
        d[p + 3] = 255;

        hData[y * size + x] = (0.55 + (nMid - 0.5) * 0.16 + (nFine - 0.5) * 0.12) * lerp(0.3, 1.0, seam) * lerp(0.25, 1.0, hole);
      }
    }
  } else if (style === 'stucco') {
    roughness = 0.88;
    normalStrength = 2.1;

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const trowel = tileableFbm2D(u, v, 6, 6, 4, 211);
        const sand = tileableFbm2D(u, v, 40, 40, 3, 251);
        const micro = tileableFbm2D(u, v, 96, 96, 2, 293);

        const tone = 226 + (trowel - 0.5) * 20 + (sand - 0.5) * 14 + (micro - 0.5) * 10;
        const p = (y * size + x) * 4;
        d[p] = clamp(Math.round(tone * 1.02), 0, 255);
        d[p + 1] = clamp(Math.round(tone * 0.985), 0, 255);
        d[p + 2] = clamp(Math.round(tone * 0.92), 0, 255);
        d[p + 3] = 255;

        hData[y * size + x] = 0.5 + (trowel - 0.5) * 0.25 + (sand - 0.5) * 0.2 + (micro - 0.5) * 0.12;
      }
    }
  } else if (style === 'cedar') {
    roughness = 0.76;
    normalStrength = 2.5;
    const planks = 10;
    const plankH = size / planks;
    const rng = createRng(7013);
    const plankTone = Array.from({ length: planks }, () => ({
      shift: (rng() - 0.5) * 32,
      phase: rng() * 10,
      hOff: (rng() - 0.5) * 0.12,
    }));

    for (let y = 0; y < size; y++) {
      const v = y / size;
      const pi = Math.floor(y / plankH) % planks;
      const ly = y - Math.floor(y / plankH) * plankH;
      const edgeY = Math.min(ly, plankH - ly);
      const bevel = smoothstep(0.9, 3.2, edgeY);
      const pt = plankTone[pi];

      for (let x = 0; x < size; x++) {
        const u = x / size;
        const grain = tileableFbm2D(u, (v * 3.5 + pt.phase) % 1, 4, 28, 4, 331 + pi * 7);
        const streak = Math.sin((ly / plankH) * Math.PI * 5 + grain * 6.5) * 0.5 + 0.5;
        const fine = tileableFbm2D(u, v, 12, 64, 2, 389);

        const gMix = grain * 0.65 + streak * 0.25 + fine * 0.1;
        const r = clamp(148 + pt.shift + (gMix - 0.5) * 56, 48, 225);
        const g = clamp(94 + pt.shift * 0.68 + (gMix - 0.5) * 38, 30, 175);
        const b = clamp(54 + pt.shift * 0.42 + (gMix - 0.5) * 24, 18, 130);

        const shade = lerp(0.45, 1.0, bevel);
        const p = (y * size + x) * 4;
        d[p] = clamp(Math.round(r * shade), 0, 255);
        d[p + 1] = clamp(Math.round(g * shade), 0, 255);
        d[p + 2] = clamp(Math.round(b * shade), 0, 255);
        d[p + 3] = 255;

        hData[y * size + x] = lerp(0.12, 0.68 + pt.hOff + (gMix - 0.5) * 0.22, bevel);
      }
    }
  } else if (style === 'woodFloor') {
    roughness = 0.46;
    normalStrength = 1.9;
    const planksX = 8;
    const plankW = size / planksX;
    const plankLen = size / 2;
    const rng = createRng(8821);
    const tones = Array.from({ length: planksX * 2 }, () => ({
      shift: (rng() - 0.5) * 28,
      seed: Math.floor(rng() * 500) + 11,
      offset: rng() * plankLen,
    }));

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const col = Math.floor(x / plankW) % planksX;
        const stagger = (col % 2) * (plankLen * 0.5) + (col % 3) * (plankLen * 0.25);
        const sy = (y + stagger) % size;
        const row = Math.floor(sy / plankLen) % 2;
        const lx = x - Math.floor(x / plankW) * plankW;
        const ly = sy - Math.floor(sy / plankLen) * plankLen;

        const seamX = smoothstep(0.8, 2.3, Math.min(lx, plankW - lx));
        const seamY = smoothstep(0.8, 2.3, Math.min(ly, plankLen - ly));
        const seam = Math.min(seamX, seamY);

        const td = tones[col * 2 + row];
        const grain = tileableFbm2D(u, v, 24, 4, 4, td.seed);
        const rings = Math.sin((lx / plankW) * Math.PI * 7 + grain * 5.2) * 0.5 + 0.5;
        const gVal = grain * 0.68 + rings * 0.32;

        const r = clamp(168 + td.shift + (gVal - 0.5) * 44, 70, 235);
        const g = clamp(122 + td.shift * 0.78 + (gVal - 0.5) * 34, 48, 195);
        const b = clamp(78 + td.shift * 0.55 + (gVal - 0.5) * 24, 30, 145);

        const shade = lerp(0.46, 1.0, seam);
        const p = (y * size + x) * 4;
        d[p] = clamp(Math.round(r * shade), 0, 255);
        d[p + 1] = clamp(Math.round(g * shade), 0, 255);
        d[p + 2] = clamp(Math.round(b * shade), 0, 255);
        d[p + 3] = 255;

        hData[y * size + x] = lerp(0.18, 0.72 + (gVal - 0.5) * 0.16, seam);
      }
    }
  } else if (style === 'plaster') {
    roughness = 0.9;
    normalStrength = 0.8;

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const n1 = tileableFbm2D(u, v, 6, 6, 3, 509);
        const n2 = tileableFbm2D(u, v, 32, 32, 2, 541);
        const tone = 240 + (n1 - 0.5) * 10 + (n2 - 0.5) * 6;

        const p = (y * size + x) * 4;
        d[p] = clamp(Math.round(tone * 1.0), 0, 255);
        d[p + 1] = clamp(Math.round(tone * 0.99), 0, 255);
        d[p + 2] = clamp(Math.round(tone * 0.96), 0, 255);
        d[p + 3] = 255;

        hData[y * size + x] = 0.5 + (n1 - 0.5) * 0.12 + (n2 - 0.5) * 0.08;
      }
    }
  } else if (style === 'roofTile') {
    roughness = 0.78;
    normalStrength = 3.4;
    const cols = 10;
    const rows = 8;
    const colW = size / cols;
    const rowH = size / rows;
    const rng = createRng(9901);
    const tileVar = Array.from({ length: rows * cols }, () => (rng() - 0.5) * 28);

    for (let y = 0; y < size; y++) {
      const v = y / size;
      const rIdx = Math.floor(y / rowH) % rows;
      const ly = (y - Math.floor(y / rowH) * rowH) / rowH;

      for (let x = 0; x < size; x++) {
        const u = x / size;
        const cIdx = Math.floor(x / colW) % cols;
        const lx = (x - Math.floor(x / colW) * colW) / colW;

        // Barrel curve across each tile
        const arch = Math.sin(lx * Math.PI);
        const overlap = smoothstep(0.0, 0.14, ly);
        const n = tileableFbm2D(u, v, 16, 16, 3, 613);
        const tv = tileVar[rIdx * cols + cIdx];

        const shade = (0.72 + arch * 0.28) * lerp(0.55, 1.0, overlap);
        const r = clamp((176 + tv + (n - 0.5) * 22) * shade, 40, 235);
        const g = clamp((92 + tv * 0.6 + (n - 0.5) * 16) * shade, 24, 175);
        const b = clamp((58 + tv * 0.4 + (n - 0.5) * 12) * shade, 18, 140);

        const p = (y * size + x) * 4;
        d[p] = clamp(Math.round(r), 0, 255);
        d[p + 1] = clamp(Math.round(g), 0, 255);
        d[p + 2] = clamp(Math.round(b), 0, 255);
        d[p + 3] = 255;

        hData[y * size + x] = (0.25 + arch * 0.55 + (1 - ly) * 0.2) * lerp(0.4, 1.0, overlap);
      }
    }
  } else if (style === 'slateRoof') {
    roughness = 0.72;
    normalStrength = 2.6;
    const cols = 8;
    const rows = 10;
    const colW = size / cols;
    const rowH = size / rows;
    const rng = createRng(6329);
    const tileVar = Array.from({ length: rows * cols }, () => ({
      dv: (rng() - 0.5) * 24,
      dh: (rng() - 0.5) * 0.12,
    }));

    for (let y = 0; y < size; y++) {
      const v = y / size;
      const rIdx = Math.floor(y / rowH) % rows;
      const ly = y - Math.floor(y / rowH) * rowH;
      const stagger = (rIdx % 2) * (colW * 0.5);

      for (let x = 0; x < size; x++) {
        const u = x / size;
        const sx = (x + stagger) % size;
        const cIdx = Math.floor(sx / colW) % cols;
        const lx = sx - Math.floor(sx / colW) * colW;

        const gapX = smoothstep(0.8, 2.4, Math.min(lx, colW - lx));
        const lapY = smoothstep(0.0, 4.5, ly);
        const n = tileableFbm2D(u, v, 14, 14, 3, 709);
        const tv = tileVar[rIdx * cols + cIdx];

        const base = (66 + tv.dv + (n - 0.5) * 18) * lerp(0.58, 1.0, gapX) * lerp(0.64, 1.0, lapY);
        const p = (y * size + x) * 4;
        d[p] = clamp(Math.round(base * 0.94), 0, 255);
        d[p + 1] = clamp(Math.round(base * 1.0), 0, 255);
        d[p + 2] = clamp(Math.round(base * 1.12), 0, 255);
        d[p + 3] = 255;

        hData[y * size + x] = (0.55 + tv.dh + (n - 0.5) * 0.15 + (1 - ly / rowH) * 0.18) * lerp(0.35, 1.0, gapX) * lerp(0.45, 1.0, lapY);
      }
    }
  } else if (style === 'glass') {
    roughness = 0.08;
    normalStrength = 0.25;

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const sheen = 0.5 + 0.5 * Math.sin((u * 0.7 + v * 0.3) * Math.PI * 2);
        const n = tileableFbm2D(u, v, 4, 4, 2, 811);
        const p = (y * size + x) * 4;
        d[p] = clamp(Math.round(196 + sheen * 24 + (n - 0.5) * 8), 0, 255);
        d[p + 1] = clamp(Math.round(220 + sheen * 20 + (n - 0.5) * 8), 0, 255);
        d[p + 2] = clamp(Math.round(232 + sheen * 16 + (n - 0.5) * 8), 0, 255);
        d[p + 3] = 255;

        hData[y * size + x] = 0.5 + (n - 0.5) * 0.04;
      }
    }
  } else if (style === 'furnitureWood') {
    // Smooth fine-grain solid walnut for interior furniture (ZERO exterior plank seams!)
    roughness = 0.42;
    normalStrength = 0.85;
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const warp = tileableFbm2D(u, v, 3, 6, 3, 701) * 0.14;
        const grain = Math.sin((u + warp) * Math.PI * 16) * 0.5 + 0.5;
        const fine = tileableFbm2D(u, v, 14, 4, 3, 733);
        const t = grain * 0.55 + fine * 0.45;
        const p = (y * size + x) * 4;
        d[p] = clamp(Math.round(86 + t * 52), 0, 255);
        d[p + 1] = clamp(Math.round(54 + t * 36), 0, 255);
        d[p + 2] = clamp(Math.round(32 + t * 22), 0, 255);
        d[p + 3] = 255;
        hData[y * size + x] = 0.35 + t * 0.35;
      }
    }
  } else {
    // Fallback to concrete if an unknown style is passed
    return generateProceduralArch('concrete');
  }

  ctx.putImageData(img, 0, 0);
  const normalCanvas = heightToNormalCanvas(hData, size, normalStrength);

  // Derive a real PBR roughnessMap from surface height (crevices/grout/seams = matte 0.96, raised wood/clay = satin/varied)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const h = hData[i];
    const rVal = clamp(roughness + (0.55 - h) * 0.36, 0.22, 0.98);
    const rv = Math.round(rVal * 255);
    const p = i * 4;
    rImg.data[p] = rv;
    rImg.data[p + 1] = rv;
    rImg.data[p + 2] = rv;
    rImg.data[p + 3] = 255;
  }
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: makeCanvasTexture(canvas, true),
    normalMap: makeCanvasTexture(normalCanvas, false),
    roughnessMap: makeCanvasTexture(roughCanvas, false),
    roughness: 1.0,
  };
}

function applyPhotoToEntry(entry, img, normalStrength) {
  const size = TEXTURE_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, size, size);

  const imgData = ctx.getImageData(0, 0, size, size);
  const d = imgData.data;
  const hData = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const p = i * 4;
    hData[i] = (d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114) / 255;
  }

  const normalCanvas = heightToNormalCanvas(hData, size, normalStrength);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const h = hData[i];
    // Darker mortar/plank seams -> very rough; brighter clay/wood -> satin reflection
    const rv = clamp(Math.round((0.94 - h * 0.56) * 255), 55, 250);
    const p = i * 4;
    rImg.data[p] = rv;
    rImg.data[p + 1] = rv;
    rImg.data[p + 2] = rv;
    rImg.data[p + 3] = 255;
  }
  rCtx.putImageData(rImg, 0, 0);

  // Upgrade existing CanvasTexture instances in-place so active materials pick up the photo immediately
  entry.map.image = canvas;
  entry.map.needsUpdate = true;
  entry.normalMap.image = normalCanvas;
  entry.normalMap.needsUpdate = true;
  if (entry.roughnessMap) {
    entry.roughnessMap.image = roughCanvas;
    entry.roughnessMap.needsUpdate = true;
  }
}

function loadImageSilent(url) {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function getArchTexture(style) {
  const key = style || 'concrete';
  if (!archCache.has(key)) {
    archCache.set(key, generateProceduralArch(key));
  }
  return archCache.get(key);
}

export function preloadArchNB3Textures() {
  if (nb3PreloadPromise) return nb3PreloadPromise;

  const targets = [
    { style: 'brick', url: '/textures/brick_wall.jpg', normalStrength: 2.8 },
    { style: 'woodFloor', url: '/textures/wood_floor.jpg', normalStrength: 1.7 },
  ];

  nb3PreloadPromise = Promise.all(
    targets.map(async ({ style, url, normalStrength }) => {
      const img = await loadImageSilent(url);
      if (!img) return { style, loaded: false };
      const entry = getArchTexture(style);
      applyPhotoToEntry(entry, img, normalStrength);
      return { style, loaded: true };
    })
  );

  return nb3PreloadPromise;
}
