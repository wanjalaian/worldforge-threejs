import * as THREE from 'three';
import { createRng, tileableFbm2D } from './noise.js';

const barkCache = new Map();
const leafCache = new Map();
const nb3LeafCache = new Map();
const nb3BarkCache = new Map();
let groundCache = null;
let useNB3Photos = true;

export function setUseNB3Textures(enabled) {
  useNB3Photos = Boolean(enabled);
}

export function isUsingNB3Textures() {
  return useNB3Photos;
}

// Key out pure white studio background from NB3 botanical scans, defringe edges, and derive a normal map
function processNB3LeafImage(img) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, size, size);

  const imgData = ctx.getImageData(0, 0, size, size);
  const d = imgData.data;
  const hData = new Float32Array(size * size);

  for (let i = 0; i < size * size; i++) {
    const x = i % size;
    const y = (i / size) | 0;
    const p = i * 4;
    const r = d[p];
    const g = d[p + 1];
    const b = d[p + 2];

    // Kill any stray border pixels so rectangular card edges are NEVER visible
    const borderMargin = 14;
    if (x < borderMargin || x >= size - borderMargin || y < borderMargin || y >= size - borderMargin) {
      d[p + 3] = 0;
      hData[i] = 0;
      continue;
    }

    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
    const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;

    // Aggressive white/grey studio background removal + crisp leaf edge preservation
    const whiteness = lum * (1 - sat * 1.65);
    let alpha = 1.0;
    if (whiteness > 0.72) {
      alpha = 0.0;
    } else if (whiteness > 0.56) {
      alpha = clamp(1.0 - (whiteness - 0.56) / 0.16, 0, 1);
    }

    // Defringe semi-transparent edge pixels to eliminate white halo
    if (alpha > 0.01 && alpha < 0.99) {
      d[p] = clamp(Math.round((r - (1 - alpha) * 250) / alpha), 0, 255);
      d[p + 1] = clamp(Math.round((g - (1 - alpha) * 250) / alpha), 0, 255);
      d[p + 2] = clamp(Math.round((b - (1 - alpha) * 250) / alpha), 0, 255);
    }

    if (alpha > 0.05) {
      d[p] = clamp(Math.round(d[p] * 1.18), 0, 255);
      d[p + 1] = clamp(Math.round(d[p + 1] * 1.18), 0, 255);
      d[p + 2] = clamp(Math.round(d[p + 2] * 1.18), 0, 255);
    }

    d[p + 3] = Math.round(alpha * 255);
    hData[i] = alpha > 0.2 ? lum * 0.85 + 0.15 : 0;
  }

  ctx.putImageData(imgData, 0, 0);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  map.needsUpdate = true;

  const normalMap = heightToNormalTexture(hData, size, 1.8, false);
  return { map, normalMap, isNB3: true };
}

function processNB3BarkImage(img) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, size, size);

  const imgData = ctx.getImageData(0, 0, size, size);
  const d = imgData.data;
  const hData = new Float32Array(size * size);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);

  for (let i = 0; i < size * size; i++) {
    const p = i * 4;
    const lum = (d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114) / 255;
    hData[i] = lum;
    const rv = clamp(Math.round(lerp(245, 195, lum)), 0, 255);
    rImg.data[p] = rv;
    rImg.data[p + 1] = rv;
    rImg.data[p + 2] = rv;
    rImg.data[p + 3] = 255;
  }
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(hData, size, 3.2, true);
  normalMap.anisotropy = 4;
  return { map, normalMap, roughnessMap, isNB3: true };
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

// Preload Nano Banana 3 photoreal botanical textures asynchronously
export async function preloadNB3Textures() {
  const leafJobs = [
    ['oak', '/textures/oak_sprig.jpg'],
    ['pine', '/textures/pine_sprig.jpg'],
    ['maple', '/textures/maple_sprig.jpg'],
    ['willow', '/textures/willow_sprig.jpg'],
  ];
  const barkJobs = [
    ['oak', '/textures/oak_bark.jpg'],
  ];

  let loadedCount = 0;
  await Promise.all([
    ...leafJobs.map(async ([style, url]) => {
      try {
        const img = await loadImage(url);
        nb3LeafCache.set(style, processNB3LeafImage(img));
        loadedCount++;
      } catch {
        // Fallback to procedural silently
      }
    }),
    ...barkJobs.map(async ([style, url]) => {
      try {
        const img = await loadImage(url);
        nb3BarkCache.set(style, processNB3BarkImage(img));
        loadedCount++;
      } catch {
        // Fallback to procedural silently
      }
    }),
  ]);
  return loadedCount;
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function heightToNormalTexture(heightData, size, strength = 2.6, wrap = true) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const sample = (x, y) => {
    const sx = wrap ? ((x % size) + size) % size : clamp(x, 0, size - 1);
    const sy = wrap ? ((y % size) + size) % size : clamp(y, 0, size - 1);
    return heightData[sy * size + sx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      data[idx] = clamp(Math.round((-dx * invLen * 0.5 + 0.5) * 255), 0, 255);
      data[idx + 1] = clamp(Math.round((-dy * invLen * 0.5 + 0.5) * 255), 0, 255);
      data[idx + 2] = clamp(Math.round((dz * invLen * 0.5 + 0.5) * 255), 0, 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function getBarkTextures(style = 'oak') {
  if (useNB3Photos && nb3BarkCache.has(style)) return nb3BarkCache.get(style);
  if (barkCache.has(style)) return barkCache.get(style);

  const size = 256;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d');
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);

  const heightData = new Float32Array(size * size);

  const palettes = {
    oak: {
      deep: [34, 27, 22],
      mid: [76, 62, 48],
      ridge: [112, 96, 79],
      accent: [72, 86, 56], // moss/lichen
      freqX: 16,
      freqY: 4,
      strength: 3.4,
    },
    pine: {
      deep: [44, 24, 18],
      mid: [116, 64, 42],
      ridge: [154, 92, 60],
      accent: [88, 68, 52],
      freqX: 12,
      freqY: 5,
      strength: 3.1,
    },
    birch: {
      deep: [42, 39, 36],
      mid: [204, 198, 188],
      ridge: [236, 232, 224],
      accent: [64, 58, 50],
      freqX: 4,
      freqY: 16,
      strength: 1.8,
    },
    willow: {
      deep: [38, 36, 28],
      mid: [84, 78, 60],
      ridge: [116, 108, 86],
      accent: [68, 88, 46],
      freqX: 18,
      freqY: 3,
      strength: 3.0,
    },
    shrub: {
      deep: [42, 34, 26],
      mid: [82, 68, 50],
      ridge: [108, 92, 68],
      accent: [74, 82, 54],
      freqX: 14,
      freqY: 4,
      strength: 2.2,
    },
  };

  const p = palettes[style] || palettes.oak;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const pIdx = idx * 4;

      let h = 0.5;
      let r = p.mid[0];
      let g = p.mid[1];
      let b = p.mid[2];
      let rough = 0.88;

      if (style === 'birch') {
        const paper = tileableFbm2D(u, v, 6, 8, 4, 21);
        const lenticelNoise = tileableFbm2D(u, v, 3, 28, 3, 77);
        const knot = tileableFbm2D(u, v, 5, 5, 4, 109);
        const isLenticel = lenticelNoise > 0.67 ? clamp((lenticelNoise - 0.67) * 7.5, 0, 1) : 0;
        const isDarkPatch = knot > 0.72 ? clamp((knot - 0.72) * 5.0, 0, 1) : 0;

        h = clamp(0.62 + (paper - 0.5) * 0.25 - isLenticel * 0.35 - isDarkPatch * 0.45, 0, 1);
        const baseT = clamp(paper, 0, 1);
        r = lerp(p.mid[0], p.ridge[0], baseT);
        g = lerp(p.mid[1], p.ridge[1], baseT);
        b = lerp(p.mid[2], p.ridge[2], baseT);

        const darkMix = clamp(Math.max(isLenticel * 0.85, isDarkPatch * 0.9), 0, 1);
        r = lerp(r, p.deep[0], darkMix);
        g = lerp(g, p.deep[1], darkMix);
        b = lerp(b, p.deep[2], darkMix);
        rough = lerp(0.74, 0.96, darkMix);
      } else {
        // Domain-warped vertical bark furrows
        const warp = tileableFbm2D(u, v, 4, 4, 3, 41) * 0.08;
        const furrow = tileableFbm2D(u + warp, v, p.freqX, p.freqY, 5, 19);
        const detail = tileableFbm2D(u, v, 32, 16, 3, 83);
        const moss = tileableFbm2D(u, v, 6, 6, 4, 131);

        // Sharpen crevices for realistic craggy bark
        let ridge = Math.pow(clamp(furrow, 0, 1), style === 'oak' ? 1.35 : 1.15);
        if (style === 'pine') {
          // Plated scaly breaks horizontally
          const plate = tileableFbm2D(u, v, 8, 12, 3, 53);
          ridge = ridge * 0.72 + (plate > 0.42 ? 0.28 : 0.05);
        }
        h = clamp(ridge * 0.8 + detail * 0.2, 0, 1);

        if (h < 0.45) {
          const t = h / 0.45;
          r = lerp(p.deep[0], p.mid[0], t);
          g = lerp(p.deep[1], p.mid[1], t);
          b = lerp(p.deep[2], p.mid[2], t);
        } else {
          const t = (h - 0.45) / 0.55;
          r = lerp(p.mid[0], p.ridge[0], t);
          g = lerp(p.mid[1], p.ridge[1], t);
          b = lerp(p.mid[2], p.ridge[2], t);
        }

        // Subtle moss / lichen accent in crevices
        const mossMask = clamp((moss - 0.58) * 3.2, 0, 1) * (1 - h * 0.65) * 0.45;
        r = lerp(r, p.accent[0], mossMask);
        g = lerp(g, p.accent[1], mossMask);
        b = lerp(b, p.accent[2], mossMask);
        rough = lerp(0.97, 0.78, h);
      }

      heightData[idx] = h;
      aImg.data[pIdx] = clamp(Math.round(r), 0, 255);
      aImg.data[pIdx + 1] = clamp(Math.round(g), 0, 255);
      aImg.data[pIdx + 2] = clamp(Math.round(b), 0, 255);
      aImg.data[pIdx + 3] = 255;

      const rv = clamp(Math.round(rough * 255), 0, 255);
      rImg.data[pIdx] = rv;
      rImg.data[pIdx + 1] = rv;
      rImg.data[pIdx + 2] = rv;
      rImg.data[pIdx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(heightData, size, p.strength, true);
  normalMap.anisotropy = 4;

  const result = { map, normalMap, roughnessMap };
  barkCache.set(style, result);
  return result;
}

// ---------- Botanical Leaf Sprig Drawing Helpers ----------

function drawOakLeaf(ctx, len, wid, shade) {
  ctx.save();
  // Lobed oak silhouette
  ctx.beginPath();
  ctx.moveTo(0, 0);
  const lobes = 4;
  for (let i = 0; i < lobes; i++) {
    const t0 = i / lobes;
    const t1 = (i + 0.55) / lobes;
    const t2 = (i + 1) / lobes;
    const wPeak = wid * Math.sin(t1 * Math.PI * 0.92 + 0.25) * 1.15;
    const wDip = wid * Math.sin(t2 * Math.PI * 0.92 + 0.25) * 0.52;
    ctx.quadraticCurveTo(wPeak * 1.1, -len * t1, wDip, -len * t2);
  }
  ctx.quadraticCurveTo(0, -len * 1.08, -wid * 0.22, -len * 0.96);
  for (let i = lobes - 1; i >= 0; i--) {
    const t1 = (i + 0.55) / lobes;
    const t0 = i / lobes;
    const wPeak = wid * Math.sin(t1 * Math.PI * 0.92 + 0.25) * 1.15;
    const wDip = wid * Math.sin(t0 * Math.PI * 0.92 + 0.25) * 0.52;
    ctx.quadraticCurveTo(-wPeak * 1.1, -len * t1, i === 0 ? 0 : -wDip, -len * t0);
  }
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, 0, 0, -len);
  const v0 = Math.round(168 * shade);
  const v1 = Math.round(238 * shade);
  grad.addColorStop(0, `rgb(${v0 - 12}, ${v0}, ${v0 - 18})`);
  grad.addColorStop(0.55, `rgb(${v1 - 16}, ${v1}, ${v1 - 24})`);
  grad.addColorStop(1, `rgb(${Math.min(255, v1 + 6)}, ${Math.min(255, v1 + 12)}, ${v1 - 12})`);
  ctx.fillStyle = grad;
  ctx.fill();

  // Midrib & lateral veins
  ctx.strokeStyle = `rgba(245, 250, 225, 0.35)`;
  ctx.lineWidth = Math.max(1.1, wid * 0.06);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -len * 0.95);
  for (let i = 1; i <= 4; i++) {
    const y = -len * (i * 0.2);
    const vw = wid * Math.sin((i / 4.5) * Math.PI) * 0.72;
    ctx.moveTo(0, y);
    ctx.lineTo(vw, y - len * 0.1);
    ctx.moveTo(0, y);
    ctx.lineTo(-vw, y - len * 0.1);
  }
  ctx.stroke();
  ctx.restore();
}

function drawMapleLeaf(ctx, len, wid, shade) {
  ctx.save();
  // 5-pointed palmate Japanese Maple leaf
  const angles = [-1.18, -0.58, 0, 0.58, 1.18];
  const lengths = [0.58, 0.86, 1.06, 0.86, 0.58];
  const widths = [0.16, 0.19, 0.21, 0.19, 0.16];

  const grad = ctx.createRadialGradient(0, -len * 0.2, 2, 0, -len * 0.35, len);
  const v0 = Math.round(188 * shade);
  const v1 = Math.round(248 * shade);
  grad.addColorStop(0, `rgb(${v0}, ${v0 - 10}, ${v0 - 12})`);
  grad.addColorStop(0.65, `rgb(${v1}, ${v1 - 8}, ${v1 - 14})`);
  grad.addColorStop(1, `rgb(255, 245, 232)`);
  ctx.fillStyle = grad;

  for (let i = 0; i < angles.length; i++) {
    ctx.save();
    ctx.rotate(angles[i]);
    const l = len * lengths[i];
    const w = wid * widths[i] * 2.1;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(w, -l * 0.38, w * 0.52, -l * 0.68);
    ctx.lineTo(0, -l);
    ctx.lineTo(-w * 0.52, -l * 0.68);
    ctx.quadraticCurveTo(-w, -l * 0.38, 0, 0);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 250, 235, 0.35)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -l * 0.88);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawOvateLeaf(ctx, len, wid, shade, serrated = true) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  if (serrated) {
    const teeth = 5;
    for (let i = 1; i <= teeth; i++) {
      const t = i / (teeth + 1);
      const w = Math.sin(t * Math.PI) * wid;
      ctx.lineTo(w * 1.05, -len * t);
      ctx.lineTo(w * 0.88, -len * (t + 0.04));
    }
    ctx.lineTo(0, -len);
    for (let i = teeth; i >= 1; i--) {
      const t = i / (teeth + 1);
      const w = Math.sin(t * Math.PI) * wid;
      ctx.lineTo(-w * 0.88, -len * (t + 0.04));
      ctx.lineTo(-w * 1.05, -len * t);
    }
  } else {
    ctx.bezierCurveTo(wid * 1.1, -len * 0.25, wid * 0.95, -len * 0.72, 0, -len);
    ctx.bezierCurveTo(-wid * 0.95, -len * 0.72, -wid * 1.1, -len * 0.25, 0, 0);
  }
  ctx.closePath();

  const grad = ctx.createLinearGradient(-wid, 0, wid, -len);
  const v0 = Math.round(165 * shade);
  const v1 = Math.round(240 * shade);
  grad.addColorStop(0, `rgb(${v0 - 10}, ${v0}, ${v0 - 15})`);
  grad.addColorStop(0.5, `rgb(${v1 - 12}, ${v1}, ${v1 - 18})`);
  grad.addColorStop(1, `rgb(${Math.min(255, v1 + 10)}, ${Math.min(255, v1 + 14)}, ${v1 - 8})`);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = 'rgba(248, 255, 232, 0.34)';
  ctx.lineWidth = Math.max(0.9, wid * 0.055);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -len * 0.92);
  ctx.stroke();
  ctx.restore();
}

function drawBlossom(ctx, x, y, r, colorHex) {
  ctx.save();
  ctx.translate(x, y);
  for (let i = 0; i < 5; i++) {
    ctx.save();
    ctx.rotate((i / 5) * Math.PI * 2);
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.62, r * 0.42, r * 0.62, 0, 0, Math.PI * 2);
    ctx.fillStyle = colorHex;
    ctx.fill();
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
  ctx.fillStyle = '#ffe27a';
  ctx.fill();
  ctx.restore();
}

export function getLeafTextures(style = 'oak', blossoms = false, blossomColor = '#f6a6c1') {
  if (useNB3Photos && !blossoms && nb3LeafCache.has(style)) {
    return nb3LeafCache.get(style);
  }
  const key = `${style}_${blossoms ? blossomColor : 'none'}`;
  if (leafCache.has(key)) return leafCache.get(key);

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const rng = createRng(style.split('').reduce((acc, c) => acc * 31 + c.charCodeAt(0), 79));

  const drawTwigLine = (x0, y0, x1, y1, w0, w1) => {
    ctx.save();
    ctx.strokeStyle = '#6c5842';
    ctx.lineCap = 'round';
    ctx.lineWidth = (w0 + w1) * 0.5;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) * 0.5 + (rng() - 0.5) * 14, (y0 + y1) * 0.5, x1, y1);
    ctx.stroke();
    ctx.restore();
  };

  if (style === 'pine') {
    // Realistic radiating pine needle shoots (NOT a flat triangle!)
    const shoots = [
      { x0: 256, y0: 470, x1: 256, y1: 110 },
      { x0: 256, y0: 360, x1: 120, y1: 175 },
      { x0: 256, y0: 350, x1: 392, y1: 170 },
      { x0: 256, y0: 260, x1: 150, y1: 115 },
      { x0: 256, y0: 255, x1: 366, y1: 112 },
    ];
    for (const s of shoots) {
      drawTwigLine(s.x0, s.y0, s.x1, s.y1, 7, 3);
      const steps = 16;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const bx = lerp(s.x0, s.x1, t);
        const by = lerp(s.y0, s.y1, t);
        const baseAngle = Math.atan2(s.y1 - s.y0, s.x1 - s.x0);
        const needles = 8;
        for (let n = 0; n < needles; n++) {
          const spread = ((n / (needles - 1)) - 0.5) * 2.15 + (rng() - 0.5) * 0.25;
          const ang = baseAngle + spread;
          const len = (54 + rng() * 34) * (1 - t * 0.28);
          const shade = 0.72 + rng() * 0.34;
          const v = Math.round(218 * shade);
          ctx.strokeStyle = `rgb(${v - 18}, ${Math.min(255, v + 8)}, ${v - 20})`;
          ctx.lineWidth = 2.6 + rng() * 1.4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + Math.cos(ang) * len, by + Math.sin(ang) * len);
          ctx.stroke();
        }
      }
    }
  } else if (style === 'willow') {
    // Cascading hanging willow frond curtain (anchored at top, hanging down)
    const strands = [148, 206, 256, 306, 364];
    for (const sx of strands) {
      const topY = 26 + rng() * 24;
      const botY = 472 + rng() * 24;
      const sway = (rng() - 0.5) * 24;
      drawTwigLine(sx, topY, sx + sway, botY, 3.2, 1.4);
      const pairs = 15;
      for (let i = 0; i < pairs; i++) {
        const t = i / (pairs - 1);
        const lx = lerp(sx, sx + sway, t);
        const ly = lerp(topY + 12, botY - 12, t);
        for (const side of [-1, 1]) {
          ctx.save();
          ctx.translate(lx, ly);
          ctx.rotate(Math.PI + side * (0.35 + rng() * 0.32));
          drawOvateLeaf(ctx, 56 + rng() * 26, 7.5 + rng() * 3, 0.78 + rng() * 0.28, false);
          ctx.restore();
        }
      }
    }
  } else if (style === 'fern') {
    // Detailed botanical pinnate fern frond (base at bottom center, tip at top)
    drawTwigLine(256, 496, 256, 34, 8, 2);
    const pairs = 20;
    for (let i = 0; i < pairs; i++) {
      const t = i / (pairs - 1);
      const y = lerp(455, 52, t);
      const envelope = Math.sin(Math.pow(t, 0.72) * Math.PI * 0.94 + 0.12);
      const pinnaLen = 195 * envelope + 18;
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(256, y);
        ctx.rotate(side * (1.26 - t * 0.42));
        drawOvateLeaf(ctx, pinnaLen, Math.max(9, 24 * envelope), 0.78 + t * 0.22 + (rng() - 0.5) * 0.08, true);
        ctx.restore();
      }
    }
    // Tip leaflet
    ctx.save();
    ctx.translate(256, 54);
    drawOvateLeaf(ctx, 42, 12, 0.96, true);
    ctx.restore();
  } else {
    // Broadleaf woody sprig (oak, maple, birch, bush)
    drawTwigLine(256, 488, 256, 130, 8, 2.5);
    drawTwigLine(256, 360, 145, 225, 5, 2);
    drawTwigLine(256, 330, 368, 208, 5, 2);
    drawTwigLine(256, 245, 175, 132, 4, 1.8);
    drawTwigLine(256, 232, 340, 126, 4, 1.8);

    const nodes = [
      { x: 256, y: 130, a: 0, s: 1.05 },
      { x: 256, y: 185, a: -0.62, s: 1.0 },
      { x: 256, y: 192, a: 0.62, s: 1.0 },
      { x: 145, y: 225, a: -0.92, s: 0.96 },
      { x: 186, y: 274, a: -1.25, s: 0.9 },
      { x: 196, y: 252, a: -0.45, s: 0.88 },
      { x: 368, y: 208, a: 0.92, s: 0.96 },
      { x: 325, y: 260, a: 1.25, s: 0.9 },
      { x: 315, y: 242, a: 0.48, s: 0.88 },
      { x: 175, y: 132, a: -0.58, s: 0.92 },
      { x: 208, y: 175, a: -1.05, s: 0.85 },
      { x: 340, y: 126, a: 0.58, s: 0.92 },
      { x: 304, y: 168, a: 1.02, s: 0.85 },
      { x: 256, y: 295, a: -0.82, s: 0.92 },
      { x: 256, y: 302, a: 0.82, s: 0.92 },
      { x: 256, y: 382, a: -1.12, s: 0.82 },
      { x: 256, y: 386, a: 1.12, s: 0.82 },
      { x: 256, y: 240, a: 0.12, s: 0.94 },
    ];

    for (const n of nodes) {
      ctx.save();
      ctx.translate(n.x + (rng() - 0.5) * 14, n.y + (rng() - 0.5) * 14);
      ctx.rotate(n.a + (rng() - 0.5) * 0.25);
      const shade = 0.78 + rng() * 0.26;
      if (style === 'oak') {
        drawOakLeaf(ctx, 118 * n.s, 48 * n.s, shade);
      } else if (style === 'maple') {
        drawMapleLeaf(ctx, 112 * n.s, 52 * n.s, shade);
      } else if (style === 'birch') {
        drawOvateLeaf(ctx, 98 * n.s, 38 * n.s, shade, true);
      } else {
        // Dense bush leaves
        drawOvateLeaf(ctx, 82 * n.s, 34 * n.s, shade, false);
        ctx.rotate(0.45);
        drawOvateLeaf(ctx, 68 * n.s, 28 * n.s, shade * 0.94, false);
      }
      ctx.restore();
    }

    if (blossoms) {
      const blossomSpots = [
        [205, 185], [308, 178], [255, 132], [168, 245], [346, 232], [256, 265],
      ];
      for (const [bx, by] of blossomSpots) {
        drawBlossom(ctx, bx + (rng() - 0.5) * 20, by + (rng() - 0.5) * 20, 18 + rng() * 7, blossomColor);
      }
    }
  }

  // Derive subtle normal map from leaf luminance & alpha so specular catches leaf curvature
  const imgData = ctx.getImageData(0, 0, size, size).data;
  const hData = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const a = imgData[i * 4 + 3] / 255;
    const lum = (imgData[i * 4] * 0.3 + imgData[i * 4 + 1] * 0.59 + imgData[i * 4 + 2] * 0.11) / 255;
    hData[i] = a > 0.1 ? lum * 0.8 + 0.2 : 0;
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  map.needsUpdate = true;

  const normalMap = heightToNormalTexture(hData, size, 1.5, false);

  const result = { map, normalMap };
  leafCache.set(key, result);
  return result;
}

export function getGroundTextures() {
  if (groundCache) return groundCache;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const hData = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const pIdx = idx * 4;

      const soil = tileableFbm2D(u, v, 8, 8, 5, 303);
      const moss = tileableFbm2D(u, v, 5, 5, 4, 419);
      const grain = tileableFbm2D(u, v, 24, 24, 3, 521);

      const h = soil * 0.65 + grain * 0.35;
      hData[idx] = h;

      // Rich forest meadow floor: loamy soil + mossy grass patches
      const grassMix = clamp((moss - 0.36) * 2.4, 0, 1);
      const r = lerp(lerp(56, 82, h), lerp(48, 84, h), grassMix);
      const g = lerp(lerp(46, 68, h), lerp(68, 106, h), grassMix);
      const b = lerp(lerp(36, 50, h), lerp(36, 52, h), grassMix);

      img.data[pIdx] = clamp(Math.round(r), 0, 255);
      img.data[pIdx + 1] = clamp(Math.round(g), 0, 255);
      img.data[pIdx + 2] = clamp(Math.round(b), 0, 255);
      img.data[pIdx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(14, 14);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const normalMap = heightToNormalTexture(hData, size, 2.0, true);
  normalMap.repeat.set(14, 14);

  groundCache = { map, normalMap };
  return groundCache;
}
