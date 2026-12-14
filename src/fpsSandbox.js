import * as THREE from 'three';

const CENTER_NDC = new THREE.Vector2(0, 0);
const UP_AXIS = new THREE.Vector3(0, 1, 0);

const BOTANICAL_ORDER = [
  'englishOak',
  'scotsPine',
  'japaneseMaple',
  'silverBirch',
  'weepingWillow',
  'floweringBush',
  'forestFern',
];

const ARCH_ORDER = [
  'modernLoft',
  'brooklynBrownstone',
  'kyotoPavilion',
  'mediterraneanVilla',
  'nordicCabin',
];

const DEFAULT_TARGET_SPAWNS = [
  { x: -28, y: 2.6, z: 5.5 },
  { x: -10, y: 2.2, z: 6.5 },
  { x: 10, y: 2.4, z: 6.5 },
  { x: 28, y: 2.8, z: 5.5 },
  { x: -30, y: 4.4, z: -7.5 },
  { x: -10, y: 4.8, z: -8.5 },
  { x: 10, y: 4.6, z: -8.5 },
  { x: 30, y: 4.2, z: -7.5 },
];

// ---------------------------------------------------------------------------
// Procedural Canvas Textures for Showcase Grid (Stone Pavers & Name Plaques)
// ---------------------------------------------------------------------------

function createPaverTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Warm architectural limestone base
  ctx.fillStyle = '#c8c2b4';
  ctx.fillRect(0, 0, size, size);

  const cols = 4;
  const rows = 8;
  const cellW = size / cols;
  const cellH = size / rows;

  // Deterministic pseudo-random helper
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cellW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * cellW + offset;
      const y = r * cellH;
      const shade = Math.round(186 + (rand() - 0.5) * 24);
      const warm = Math.round(shade - 6 + rand() * 5);
      const cool = Math.round(shade - 15 + rand() * 4);
      ctx.fillStyle = `rgb(${shade}, ${warm}, ${cool})`;
      ctx.fillRect(x + 2, y + 2, cellW - 4, cellH - 4);

      // Subtle mineral speckle
      ctx.fillStyle = 'rgba(70, 66, 58, 0.08)';
      for (let s = 0; s < 14; s++) {
        ctx.fillRect(
          x + 4 + rand() * (cellW - 8),
          y + 4 + rand() * (cellH - 8),
          2,
          2
        );
      }
    }
  }

  // Subtle grout lines
  ctx.strokeStyle = 'rgba(72, 68, 60, 0.35)';
  ctx.lineWidth = 2;
  for (let r = 0; r <= rows; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * cellH);
    ctx.lineTo(size, r * cellH);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createMulchTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#3c2e22';
  ctx.fillRect(0, 0, size, size);

  let seed = 9187;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 3 + rand() * 8;
    const h = 2 + rand() * 4;
    const l = Math.round(42 + rand() * 36);
    ctx.fillStyle = `rgb(${l + 14}, ${l + 2}, ${Math.max(12, l - 10)})`;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI);
    ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPlaqueTexture(title, subtitle, accentHex = '#10f2c4') {
  const width = 512;
  const height = 176;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // Frosted dark obsidian card background
  ctx.fillStyle = '#11161f';
  ctx.fillRect(0, 0, width, height);

  // Subtle top highlight gradient
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.18)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Crisp border frame
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, width - 8, height - 8);

  // Left accent bar
  ctx.fillStyle = accentHex;
  ctx.fillRect(16, 22, 8, height - 44);

  // Category pill / subtitle
  ctx.font = '600 24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = accentHex;
  ctx.textBaseline = 'top';
  ctx.fillText((subtitle || 'SPECIMEN').toUpperCase(), 42, 28);

  // Main title
  ctx.font = '700 44px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = '#f4f7fb';
  ctx.textBaseline = 'top';
  ctx.fillText(title || 'Untitled', 42, 74, width - 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createNamePlaque({ title, subtitle, accentHex, width = 2.4, height = 0.82, y = 1.15 }) {
  const holder = new THREE.Group();
  const tex = createPlaqueTexture(title, subtitle, accentHex);

  // Sleek anodized post
  const postGeo = new THREE.CylinderGeometry(0.035, 0.045, y - height * 0.4, 8);
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x202630,
    metalness: 0.75,
    roughness: 0.35,
  });
  const post = new THREE.Mesh(postGeo, postMat);
  post.position.y = (y - height * 0.4) * 0.5;
  post.castShadow = true;
  post.receiveShadow = true;
  holder.add(post);

  // Backing plate
  const frameGeo = new THREE.BoxGeometry(width + 0.08, height + 0.08, 0.06);
  const frame = new THREE.Mesh(frameGeo, postMat);
  frame.position.y = y;
  frame.castShadow = true;
  holder.add(frame);

  // Front & back readable face planes
  const faceGeo = new THREE.PlaneGeometry(width, height);
  const faceMat = new THREE.MeshBasicMaterial({ map: tex });
  const frontFace = new THREE.Mesh(faceGeo, faceMat);
  frontFace.position.set(0, y, 0.034);
  holder.add(frontFace);

  const backFace = new THREE.Mesh(faceGeo, faceMat);
  backFace.position.set(0, y, -0.034);
  backFace.rotation.y = Math.PI;
  holder.add(backFace);

  holder.userData.dispose = () => {
    postGeo.dispose();
    frameGeo.dispose();
    faceGeo.dispose();
    postMat.dispose();
    faceMat.dispose();
    tex.dispose();
  };

  return holder;
}

// ---------------------------------------------------------------------------
// 1. FPSShooterSandbox
// ---------------------------------------------------------------------------

export class FPSShooterSandbox {
  constructor({ scene, camera, onScoreChange } = {}) {
    this.scene = scene || null;
    this.camera = camera || null;
    this.onScoreChange = typeof onScoreChange === 'function' ? onScoreChange : null;

    this.enabled = false;
    this.score = 0;
    this.hits = 0;
    this.shots = 0;

    this.targets = [];
    this.tracers = [];
    this.particles = [];

    this._raycaster = new THREE.Raycaster();
    this._raycaster.far = 160;
    this._muzzleWorldPos = new THREE.Vector3();
    this._tmpVecA = new THREE.Vector3();
    this._tmpVecB = new THREE.Vector3();
    this._tmpQuat = new THREE.Quaternion();

    // Procedural weapon animation state (MK18 / HK416 Tactical Carbine)
    this._baseWeaponPos = new THREE.Vector3(0.22, -0.21, -0.42);
    this._adsWeaponPos = new THREE.Vector3(0.0, -0.106, -0.30);
    this._isADS = false;
    this._adsBlend = 0;
    this._baseFov = camera ? camera.fov : 45;
    this._swayTime = 0;
    this._bobTime = 0;
    this._bobBlend = 0;
    this._recoilPos = 0;
    this._recoilPitch = 0;
    this._boltKick = 0;
    this._inspectTimer = 0;
    this._inspectDuration = 2.8;
    this._muzzleFlashTimer = 0;
    this._fireCooldown = 0;
    this._clockTime = 0;

    // Right-click Aim Down Sights (ADS) listeners
    this._onContextMenu = (e) => {
      if (this.enabled) e.preventDefault();
    };
    this._onMouseDownADS = (e) => {
      if (this.enabled && e.button === 2) this._isADS = true;
    };
    this._onMouseUpADS = (e) => {
      if (e.button === 2) this._isADS = false;
    };
    this._onKeyDownInspect = (e) => {
      if (this.enabled && e.code === 'KeyI' && !e.repeat) {
        if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
        this.triggerInspect();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('contextmenu', this._onContextMenu);
      window.addEventListener('mousedown', this._onMouseDownADS);
      window.addEventListener('mouseup', this._onMouseUpADS);
      window.addEventListener('keydown', this._onKeyDownInspect);
    }

    // WebAudio lazy context
    this._audioCtx = null;
    this._noiseBuffer = null;

    // Shared reusable geometries/materials for particles, brass casings & tracers
    this._sparkGeo = new THREE.BoxGeometry(0.045, 0.045, 0.045);
    this._shellGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.032, 7);
    this._shellMat = new THREE.MeshStandardMaterial({
      color: 0xd9a84e,
      metalness: 0.92,
      roughness: 0.22,
    });
    this._shardGeo = new THREE.OctahedronGeometry(0.14, 0);
    this._tracerGeo = new THREE.CylinderGeometry(0.011, 0.011, 1, 6, 1, true);

    // Build Reality-Based Textured MK18 / HK416 Tactical Carbine Viewmodel
    this.weaponGroup = this._buildWeaponViewmodel();
    this.weaponGroup.visible = false;

    if (this.camera) {
      this.camera.add(this.weaponGroup);
    }
  }

  _createWeaponTextures() {
    // 1. Bead-blasted anodized gunmetal texture + micro-scratches
    const makeGunmetal = (baseHex, wearAlpha = 0.09) => {
      const s = 256;
      const c = document.createElement('canvas');
      c.width = s; c.height = s;
      const ctx = c.getContext('2d');
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, s, s);
      let seed = 1031;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
      // Fine anodized metallic grain
      for (let i = 0; i < 3600; i++) {
        const v = Math.round(28 + rnd() * 34);
        ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.16)`;
        ctx.fillRect(rnd() * s, rnd() * s, 2, 2);
      }
      // Subtle machined brushing & wear streaks
      ctx.strokeStyle = `rgba(180,192,205,${wearAlpha})`;
      ctx.lineWidth = 1;
      for (let i = 0; i < 45; i++) {
        const y = rnd() * s;
        ctx.beginPath();
        ctx.moveTo(rnd() * s, y);
        ctx.lineTo(rnd() * s, y + (rnd() - 0.5) * 4);
        ctx.stroke();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    // 2. Diamond-knurled stippled tactical polymer bump/albedo
    const makeStipple = (baseHex) => {
      const s = 256;
      const c = document.createElement('canvas');
      c.width = s; c.height = s;
      const ctx = c.getContext('2d');
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, s, s);
      const step = 8;
      for (let y = 0; y < s; y += step) {
        for (let x = 0; x < s; x += step) {
          ctx.fillStyle = 'rgba(0,0,0,0.28)';
          ctx.beginPath();
          ctx.moveTo(x + step * 0.5, y);
          ctx.lineTo(x + step, y + step * 0.5);
          ctx.lineTo(x + step * 0.5, y + step);
          ctx.lineTo(x, y + step * 0.5);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.06)';
          ctx.fillRect(x + 2, y + 2, 2, 2);
        }
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(3, 3);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    return {
      gunmetalMap: makeGunmetal('#1d2126', 0.11),
      steelMap: makeGunmetal('#3c424a', 0.18),
      fdePolymerMap: makeStipple('#5e5242'),
      blackPolymerMap: makeStipple('#1b1d20'),
    };
  }

  _buildWeaponViewmodel() {
    const root = new THREE.Group();
    root.name = 'fps_mk18_carbine';
    root.position.copy(this._baseWeaponPos);

    const wTex = this._createWeaponTextures();

    const receiverMat = new THREE.MeshStandardMaterial({
      map: wTex.gunmetalMap,
      bumpMap: wTex.gunmetalMap,
      bumpScale: 0.003,
      metalness: 0.82,
      roughness: 0.34,
    });

    const barrelSteelMat = new THREE.MeshStandardMaterial({
      map: wTex.steelMap,
      bumpMap: wTex.steelMap,
      bumpScale: 0.002,
      metalness: 0.9,
      roughness: 0.25,
    });

    const fdeMat = new THREE.MeshStandardMaterial({
      map: wTex.fdePolymerMap,
      bumpMap: wTex.fdePolymerMap,
      bumpScale: 0.005,
      metalness: 0.08,
      roughness: 0.72,
    });

    const polymerMat = new THREE.MeshStandardMaterial({
      map: wTex.blackPolymerMap,
      bumpMap: wTex.blackPolymerMap,
      bumpScale: 0.005,
      metalness: 0.06,
      roughness: 0.78,
    });

    const boltMat = new THREE.MeshStandardMaterial({
      map: wTex.steelMap,
      color: 0x9aa4b0,
      metalness: 0.94,
      roughness: 0.2,
    });

    const sightGlassMat = new THREE.MeshBasicMaterial({
      color: 0x70d8ff,
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const reticleMat = new THREE.MeshBasicMaterial({
      color: 0xff2a3c,
      side: THREE.DoubleSide,
    });

    const laserDotMat = new THREE.MeshBasicMaterial({ color: 0x22ff7a });

    const addPart = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = root) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.castShadow = false;
      m.receiveShadow = false;
      m.frustumCulled = false;
      parent.add(m);
      return m;
    };

    // Helper to extrude sleek beveled 2D silhouettes (in YZ plane, extruded along X!)
    const addExtrudedProfile = (pts, widthX, mat, x = 0, y = 0, z = 0, bevel = 0.004, parent = root) => {
      const shape = new THREE.Shape();
      shape.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: widthX,
        bevelEnabled: bevel > 0,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 2,
      });
      // Center along Z (extrude depth) then rotate Y by +90deg so shape X maps to -Z (forward) and depth maps to X!
      geo.translate(0, 0, -widthX * 0.5);
      geo.rotateY(Math.PI * 0.5);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.frustumCulled = false;
      parent.add(m);
      return m;
    };

    // --- 1. Sculpted Beveled AR-15 / HK416 Upper & Lower Receiver ---
    // Shape coords: [forward(-Z), up(+Y)]
    addExtrudedProfile([
      [-0.14, 0.044], [0.12, 0.044], [0.135, 0.025], [0.135, -0.006],
      [-0.14, -0.006],
    ], 0.044, receiverMat, 0, 0, 0, 0.005); // Sculpted chamfered upper

    addExtrudedProfile([
      [-0.105, -0.004], [0.10, -0.004], [0.10, -0.042], [0.065, -0.048],
      [0.025, -0.048], [0.005, -0.066], [-0.078, -0.066], [-0.098, -0.036],
    ], 0.040, receiverMat, 0, 0, 0, 0.004); // Sculpted lower + angled magwell

    // Forward assist plunger & brass deflector
    addPart(new THREE.CylinderGeometry(0.0085, 0.0095, 0.03, 10), receiverMat, 0.029, 0.016, 0.09, 0, 0, -0.5);
    addPart(new THREE.CylinderGeometry(0.006, 0.011, 0.02, 6), receiverMat, 0.029, 0.018, 0.052, 0, 0, Math.PI * 0.5);
    // Ambidextrous charging handle
    addPart(new THREE.BoxGeometry(0.048, 0.01, 0.016), barrelSteelMat, 0, 0.038, 0.146);

    // Reciprocating Steel Bolt Carrier (inside recessed ejection port)
    addPart(new THREE.BoxGeometry(0.006, 0.022, 0.072), polymerMat, 0.023, 0.02, 0.002); // dark port recess
    this._boltCarrier = addPart(new THREE.BoxGeometry(0.012, 0.019, 0.064), boltMat, 0.024, 0.02, 0.004);
    this._boltBaseZ = 0.004;
    this._ejectAnchor = new THREE.Object3D();
    this._ejectAnchor.position.set(0.038, 0.022, 0.004);
    root.add(this._ejectAnchor);

    // --- 2. Octagonal Chamfered Free-Float M-LOK Handguard (FDE) ---
    const hgGeo = new THREE.CylinderGeometry(0.0285, 0.0295, 0.295, 8);
    hgGeo.rotateX(Math.PI * 0.5);
    hgGeo.rotateZ(Math.PI / 8); // flat top & sides!
    addPart(hgGeo, fdeMat, 0, 0.016, -0.285);
    // Machined M-LOK ventilation slots on sides
    for (let i = 0; i < 4; i++) {
      const sz = -0.18 - i * 0.06;
      addPart(new THREE.BoxGeometry(0.056, 0.009, 0.034), receiverMat, 0, 0.016, sz);
    }
    // Full-length machined Picatinny top rail teeth
    addPart(new THREE.BoxGeometry(0.022, 0.008, 0.54), receiverMat, 0, 0.048, -0.15);
    for (let i = 0; i < 16; i++) {
      addPart(new THREE.BoxGeometry(0.024, 0.0045, 0.011), barrelSteelMat, 0, 0.053, 0.09 - i * 0.032);
    }

    // --- 3. Fluted Steel Barrel + Tactical Suppressor / Compensator ---
    addPart(new THREE.CylinderGeometry(0.011, 0.0125, 0.36, 14), barrelSteelMat, 0, 0.016, -0.39, Math.PI * 0.5, 0, 0);
    // Sleek matte-black tactical suppressor / muzzle brake with vented rings
    addPart(new THREE.CylinderGeometry(0.021, 0.021, 0.145, 16), receiverMat, 0, 0.016, -0.585, Math.PI * 0.5, 0, 0);
    addPart(new THREE.CylinderGeometry(0.0225, 0.0225, 0.014, 16), barrelSteelMat, 0, 0.016, -0.525, Math.PI * 0.5, 0, 0);
    addPart(new THREE.CylinderGeometry(0.015, 0.019, 0.018, 16), barrelSteelMat, 0, 0.016, -0.662, Math.PI * 0.5, 0, 0);

    // --- 4. Side-Mounted PEQ-15 Laser Module (FDE) ---
    addPart(new THREE.BoxGeometry(0.03, 0.022, 0.076), fdeMat, 0.032, 0.034, -0.35);
    addPart(new THREE.CylinderGeometry(0.006, 0.006, 0.015, 10), receiverMat, 0.036, 0.035, -0.392, Math.PI * 0.5, 0, 0);
    addPart(new THREE.CircleGeometry(0.0036, 10), laserDotMat, 0.036, 0.035, -0.40);

    // --- 5. Sculpted Curved 30-Round Polymer PMAG ---
    addExtrudedProfile([
      [0.02, -0.05], [0.082, -0.05], [0.094, -0.14], [0.118, -0.225],
      [0.056, -0.238], [0.032, -0.145],
    ], 0.028, fdeMat, 0, 0, 0, 0.004);
    // PMAG bottom floorplate
    addPart(new THREE.BoxGeometry(0.036, 0.012, 0.068), polymerMat, 0, -0.232, -0.088, -0.22, 0, 0);

    // --- 6. Ergonomic Beveled Pistol Grip & Angled Foregrip ---
    addExtrudedProfile([
      [-0.088, -0.04], [-0.046, -0.04], [-0.072, -0.148], [-0.116, -0.155],
    ], 0.032, polymerMat, 0, 0, 0, 0.005);
    // Trigger guard + curved trigger
    addPart(new THREE.BoxGeometry(0.014, 0.005, 0.058), receiverMat, 0, -0.066, 0.042);
    addPart(new THREE.BoxGeometry(0.0045, 0.022, 0.006), barrelSteelMat, 0, -0.053, 0.05, 0.25, 0, 0);
    // Sculpted angled foregrip
    addExtrudedProfile([
      [0.21, -0.008], [0.34, -0.008], [0.305, -0.048], [0.225, -0.032],
    ], 0.028, polymerMat, 0, 0, 0, 0.004);

    // --- 7. Buffer Tube & Beveled SOPMOD Buttstock ---
    addPart(new THREE.CylinderGeometry(0.0155, 0.0155, 0.22, 12), receiverMat, 0, 0.014, 0.23, Math.PI * 0.5, 0, 0);
    addExtrudedProfile([
      [-0.19, 0.032], [-0.365, 0.032], [-0.375, -0.078], [-0.29, -0.052], [-0.21, -0.012],
    ], 0.040, fdeMat, 0, 0, 0, 0.006);
    addPart(new THREE.BoxGeometry(0.048, 0.112, 0.018), polymerMat, 0, -0.022, 0.378);

    // --- 8. Sculpted EOTech EXPS3 Holographic Optic (Curved Arch Hood!) ---
    const sightZ = 0.01;
    const sightY = 0.095;
    addPart(new THREE.BoxGeometry(0.042, 0.02, 0.084), receiverMat, 0, 0.063, sightZ);
    // Curved arch hood using extruded U-arch
    addPart(new THREE.BoxGeometry(0.006, 0.044, 0.042), receiverMat, -0.022, sightY, sightZ + 0.006);
    addPart(new THREE.BoxGeometry(0.006, 0.044, 0.042), receiverMat, 0.022, sightY, sightZ + 0.006);
    addPart(new THREE.CylinderGeometry(0.024, 0.024, 0.042, 14, 1, true, 0, Math.PI), receiverMat, 0, sightY + 0.016, sightZ + 0.006, Math.PI * 0.5, 0, 0);
    addPart(new THREE.CylinderGeometry(0.013, 0.013, 0.04, 12), receiverMat, 0, 0.072, sightZ - 0.034, 0, 0, Math.PI * 0.5);
    addPart(new THREE.PlaneGeometry(0.038, 0.038), sightGlassMat, 0, sightY, sightZ + 0.008);
    addPart(new THREE.CircleGeometry(0.0022, 10), reticleMat, 0, sightY, sightZ + 0.01);
    addPart(new THREE.RingGeometry(0.0095, 0.0112, 24), reticleMat, 0, sightY, sightZ + 0.009);

    // --- 9. Muzzle Anchor & Warm Ballistic Muzzle Flash ---
    this._muzzleAnchor = new THREE.Object3D();
    this._muzzleAnchor.position.set(0, 0.016, -0.68);
    root.add(this._muzzleAnchor);

    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffc864,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this._muzzleFlashGroup = new THREE.Group();
    this._muzzleFlashGroup.position.copy(this._muzzleAnchor.position);
    this._muzzleFlashGroup.visible = false;

    const flashPlane1 = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.065), flashMat);
    const flashPlane2 = new THREE.Mesh(new THREE.PlaneGeometry(0.065, 0.24), flashMat);
    const flashPlane3 = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.055), flashMat);
    flashPlane3.rotation.z = Math.PI * 0.25;
    const flashCore = new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 8), flashMat);
    flashPlane1.frustumCulled = false;
    flashPlane2.frustumCulled = false;
    flashPlane3.frustumCulled = false;
    flashCore.frustumCulled = false;
    this._muzzleFlashGroup.add(flashPlane1, flashPlane2, flashPlane3, flashCore);
    root.add(this._muzzleFlashGroup);

    this._muzzleLight = new THREE.PointLight(0xffb44c, 0, 7.5, 2.0);
    this._muzzleLight.position.set(0, 0.03, -0.68);
    root.add(this._muzzleLight);

    return root;
  }

  _ensureAudio() {
    if (typeof window === 'undefined') return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;

    if (!this._audioCtx) {
      try {
        this._audioCtx = new Ctx();
      } catch {
        return null;
      }
    }
    if (this._audioCtx.state === 'suspended') {
      this._audioCtx.resume().catch(() => {});
    }

    if (!this._noiseBuffer && this._audioCtx) {
      const sr = this._audioCtx.sampleRate;
      const len = Math.floor(sr * 0.14);
      const buf = this._audioCtx.createBuffer(1, len, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
      }
      this._noiseBuffer = buf;
    }

    return this._audioCtx;
  }

  _playShotSound() {
    const ctx = this._ensureAudio();
    if (!ctx) return;

    const now = ctx.currentTime;

    // 1. Punchy sub-railgun thump
    const thumpOsc = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thumpOsc.type = 'triangle';
    thumpOsc.frequency.setValueAtTime(215, now);
    thumpOsc.frequency.exponentialRampToValueAtTime(48, now + 0.11);
    thumpGain.gain.setValueAtTime(0.28, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    thumpOsc.connect(thumpGain);
    thumpGain.connect(ctx.destination);
    thumpOsc.start(now);
    thumpOsc.stop(now + 0.13);

    // 2. High-energy rail chirp
    const zingOsc = ctx.createOscillator();
    const zingFilter = ctx.createBiquadFilter();
    const zingGain = ctx.createGain();
    zingOsc.type = 'sawtooth';
    zingOsc.frequency.setValueAtTime(1480, now);
    zingOsc.frequency.exponentialRampToValueAtTime(280, now + 0.085);
    zingFilter.type = 'bandpass';
    zingFilter.frequency.setValueAtTime(1200, now);
    zingFilter.Q.value = 2.4;
    zingGain.gain.setValueAtTime(0.11, now);
    zingGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    zingOsc.connect(zingFilter);
    zingFilter.connect(zingGain);
    zingGain.connect(ctx.destination);
    zingOsc.start(now);
    zingOsc.stop(now + 0.1);

    // 3. Filtered noise crack
    if (this._noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this._noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2200, now);
      filter.Q.value = 1.2;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.18, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(now);
      noise.stop(now + 0.08);
    }
  }

  _playHitSound() {
    const ctx = this._ensureAudio();
    if (!ctx) return;

    const now = ctx.currentTime;

    // Crisp ascending dual-tone confirmation chime
    const tones = [
      { freq: 880, start: 0, dur: 0.12, gain: 0.16 },
      { freq: 1318.5, start: 0.045, dur: 0.16, gain: 0.15 },
    ];
    for (const t of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(t.freq, now + t.start);
      gain.gain.setValueAtTime(t.gain, now + t.start);
      gain.gain.exponentialRampToValueAtTime(0.001, now + t.start + t.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + t.start);
      osc.stop(now + t.start + t.dur + 0.01);
    }
  }

  setEnabled(bool) {
    this.enabled = Boolean(bool);
    this.weaponGroup.visible = this.enabled;

    if (this.enabled && this.camera && this.scene && !this.camera.parent) {
      this.scene.add(this.camera);
    }

    if (!this.enabled) {
      this._recoilPos = 0;
      this._recoilPitch = 0;
      this._muzzleFlashTimer = 0;
      this._muzzleFlashGroup.visible = false;
      this._muzzleLight.intensity = 0;
    }
  }

  isEnabled() {
    return this.enabled;
  }

  spawnTargets(boundsOrPoints) {
    this.clearTargets();
    if (!this.scene) return;

    let spawnPoints = [];

    if (Array.isArray(boundsOrPoints) && boundsOrPoints.length > 0) {
      spawnPoints = boundsOrPoints.map((pt) => {
        if (Array.isArray(pt)) {
          return { x: Number(pt[0]) || 0, y: Number(pt[1]) || 2.5, z: Number(pt[2]) || 0 };
        }
        return {
          x: typeof pt.x === 'number' ? pt.x : 0,
          y: typeof pt.y === 'number' ? pt.y : 2.5,
          z: typeof pt.z === 'number' ? pt.z : 0,
        };
      });
    } else if (
      boundsOrPoints &&
      typeof boundsOrPoints === 'object' &&
      typeof boundsOrPoints.minX === 'number' &&
      typeof boundsOrPoints.maxX === 'number'
    ) {
      const minX = boundsOrPoints.minX;
      const maxX = boundsOrPoints.maxX;
      const minZ = typeof boundsOrPoints.minZ === 'number' ? boundsOrPoints.minZ : -20;
      const maxZ = typeof boundsOrPoints.maxZ === 'number' ? boundsOrPoints.maxZ : 20;
      const baseY = typeof boundsOrPoints.y === 'number' ? boundsOrPoints.y : 2.8;

      for (let i = 0; i < 8; i++) {
        const col = i % 4;
        const row = Math.floor(i / 4);
        const tx = minX + ((col + 0.5) / 4) * (maxX - minX);
        const tz = minZ + ((row + 0.35) / 2) * (maxZ - minZ);
        spawnPoints.push({
          x: tx,
          y: baseY + (i % 3) * 0.85,
          z: tz,
        });
      }
    } else {
      spawnPoints = DEFAULT_TARGET_SPAWNS.map((p) => ({ ...p }));
    }

    const coreGeo = new THREE.OctahedronGeometry(0.42, 0);
    const ringGeo = new THREE.TorusGeometry(0.68, 0.036, 8, 28);
    const outerRingGeo = new THREE.TorusGeometry(0.79, 0.022, 6, 24);
    const hitboxGeo = new THREE.SphereGeometry(0.86, 8, 8);

    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xff4d6d,
      emissive: 0xff2a55,
      emissiveIntensity: 1.65,
      roughness: 0.2,
      metalness: 0.35,
    });

    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x18ffd2,
      emissive: 0x0ee8bd,
      emissiveIntensity: 1.8,
      roughness: 0.2,
      metalness: 0.25,
    });

    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x1e2530,
      metalness: 0.82,
      roughness: 0.3,
    });

    const hitboxMat = new THREE.MeshBasicMaterial({
      visible: false,
    });

    this._sharedDroneResources = {
      geometries: [coreGeo, ringGeo, outerRingGeo, hitboxGeo],
      materials: [coreMat, ringMat, armorMat, hitboxMat],
    };

    spawnPoints.forEach((pt, idx) => {
      const group = new THREE.Group();
      group.name = `fps_target_drone_${idx}`;
      group.position.set(pt.x, pt.y, pt.z);

      const core = new THREE.Mesh(coreGeo, coreMat);
      core.castShadow = false;
      core.receiveShadow = false;

      const neonRing = new THREE.Mesh(ringGeo, ringMat);
      neonRing.rotation.x = Math.PI * 0.35;

      const armorRing = new THREE.Mesh(outerRingGeo, armorMat);
      armorRing.rotation.x = -Math.PI * 0.28;
      armorRing.rotation.y = Math.PI * 0.25;

      const hitbox = new THREE.Mesh(hitboxGeo, hitboxMat);

      group.add(core, neonRing, armorRing, hitbox);
      this.scene.add(group);

      const drone = {
        id: idx,
        group,
        core,
        neonRing,
        armorRing,
        hitbox,
        home: new THREE.Vector3(pt.x, pt.y, pt.z),
        phase: idx * 1.17,
        patrolSpeed: 0.72 + (idx % 4) * 0.16,
        patrolAmpX: 1.7 + (idx % 3) * 0.55,
        patrolAmpZ: 0.9 + ((idx + 1) % 3) * 0.4,
        bobAmp: 0.32 + (idx % 2) * 0.14,
        alive: true,
        respawnTimer: 0,
        spawnPop: 1,
      };

      hitbox.userData.targetDrone = drone;
      core.userData.targetDrone = drone;
      neonRing.userData.targetDrone = drone;
      armorRing.userData.targetDrone = drone;

      this.targets.push(drone);
    });
  }

  clearTargets() {
    for (const drone of this.targets) {
      if (drone.group && drone.group.parent) {
        drone.group.parent.remove(drone.group);
      }
    }
    this.targets = [];

    if (this._sharedDroneResources) {
      for (const g of this._sharedDroneResources.geometries) g.dispose();
      for (const m of this._sharedDroneResources.materials) m.dispose();
      this._sharedDroneResources = null;
    }
  }

  _spawnTracer(startPos, endPos) {
    if (!this.scene) return;

    const dir = this._tmpVecA.subVectors(endPos, startPos);
    const length = dir.length();
    if (length < 0.05) return;

    const mat = new THREE.MeshBasicMaterial({
      color: 0x38ffd0,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const mesh = new THREE.Mesh(this._tracerGeo, mat);
    mesh.position.copy(startPos).addScaledVector(dir, 0.5);
    mesh.scale.set(1, length, 1);

    dir.normalize();
    this._tmpQuat.setFromUnitVectors(UP_AXIS, dir);
    mesh.quaternion.copy(this._tmpQuat);
    mesh.frustumCulled = false;

    this.scene.add(mesh);
    this.tracers.push({
      mesh,
      material: mat,
      age: 0,
      lifetime: 0.12,
    });
  }

  _spawnImpactSparks(point, normal = null, colorHex = 0x45ffd8, count = 9) {
    if (!this.scene) return;

    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this._sparkGeo, mat);
      mesh.position.copy(point);

      const vx = (Math.random() - 0.5) * 6.5 + (normal ? normal.x * 3.5 : 0);
      const vy = Math.random() * 4.5 + 1.0 + (normal ? normal.y * 2.5 : 0);
      const vz = (Math.random() - 0.5) * 6.5 + (normal ? normal.z * 3.5 : 0);

      this.scene.add(mesh);
      this.particles.push({
        mesh,
        material: mat,
        vel: new THREE.Vector3(vx, vy, vz),
        spin: new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14
        ),
        age: 0,
        lifetime: 0.24 + Math.random() * 0.18,
        gravity: -12.0,
      });
    }
  }

  _spawnDroneBurst(origin) {
    if (!this.scene) return;

    const palette = [0xff4d6d, 0x18ffd2, 0xffbe3d, 0x52fff0];
    for (let i = 0; i < 14; i++) {
      const color = palette[i % palette.length];
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this._shardGeo, mat);
      mesh.position.copy(origin);
      const scale = 0.65 + Math.random() * 0.75;
      mesh.scale.setScalar(scale);

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI;
      const speed = 3.8 + Math.random() * 6.2;

      this.scene.add(mesh);
      this.particles.push({
        mesh,
        material: mat,
        vel: new THREE.Vector3(
          Math.sin(phi) * Math.cos(theta) * speed,
          Math.abs(Math.cos(phi)) * speed + 2.2,
          Math.sin(phi) * Math.sin(theta) * speed
        ),
        spin: new THREE.Vector3(
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 16
        ),
        age: 0,
        lifetime: 0.48 + Math.random() * 0.28,
        gravity: -14.5,
      });
    }
  }

  fire(extraHitMeshes = []) {
    if (!this.enabled || !this.camera) return null;
    if (this._fireCooldown > 0) return null;

    this._fireCooldown = 0.12;
    this.shots += 1;

    // Trigger recoil kickback, reciprocating bolt carrier, brass shell ejection & muzzle flash
    this._recoilPos = this._isADS ? 0.038 : 0.058;
    this._recoilPitch = this._isADS ? 0.048 : 0.082;
    this._boltKick = 0.055;
    this._muzzleFlashTimer = 0.055;
    this._muzzleFlashGroup.visible = true;
    this._muzzleFlashGroup.rotation.z = Math.random() * Math.PI;
    this._muzzleLight.intensity = 5.2;
    this._playShotSound();

    // Eject spinning brass 5.56 shell casing out of the right ejection port
    if (this._ejectAnchor && this.scene) {
      const ejectPos = new THREE.Vector3();
      this._ejectAnchor.getWorldPosition(ejectPos);
      const rightDir = new THREE.Vector3(1, 0.55, 0.15).applyQuaternion(this.camera.quaternion).normalize();
      const shell = new THREE.Mesh(this._shellGeo, this._shellMat);
      shell.position.copy(ejectPos);
      shell.quaternion.copy(this.camera.quaternion);
      this.scene.add(shell);
      this.particles.push({
        mesh: shell,
        material: null, // shared brass mat (do not dispose)
        vel: rightDir.multiplyScalar(2.4 + Math.random() * 0.9),
        spin: new THREE.Vector3(18 + Math.random() * 14, 10 + Math.random() * 12, 16),
        age: 0,
        lifetime: 0.75,
        gravity: -11.5,
      });
    }

    // Update camera world matrices & raycast from screen center
    this.camera.updateMatrixWorld(true);
    this._raycaster.setFromCamera(CENTER_NDC, this.camera);

    // 1. Check patrolling target drones
    const droneHitMeshes = [];
    for (const d of this.targets) {
      if (d.alive && d.group.visible) {
        droneHitMeshes.push(d.hitbox);
      }
    }
    const droneHits = droneHitMeshes.length
      ? this._raycaster.intersectObjects(droneHitMeshes, false)
      : [];

    // 2. Check extra world/building raycast targets
    const worldCandidates = [];
    if (Array.isArray(extraHitMeshes)) {
      for (const obj of extraHitMeshes) {
        if (obj && obj !== this.weaponGroup) worldCandidates.push(obj);
      }
    } else if (extraHitMeshes && extraHitMeshes !== this.weaponGroup) {
      worldCandidates.push(extraHitMeshes);
    }

    const worldHits = worldCandidates.length
      ? this._raycaster.intersectObjects(worldCandidates, true).filter((h) => {
          if (!h.object || !h.object.visible) return false;
          // Ignore weapon viewmodel or drone hitboxes
          if (h.object.userData?.targetDrone) return false;
          let p = h.object;
          while (p) {
            if (p === this.weaponGroup) return false;
            p = p.parent;
          }
          return true;
        })
      : [];

    const nearestDroneHit = droneHits[0] || null;
    const nearestWorldHit = worldHits[0] || null;

    let hitTarget = false;
    let hitPoint = null;

    const droneIsCloser =
      nearestDroneHit &&
      (!nearestWorldHit || nearestDroneHit.distance <= nearestWorldHit.distance + 0.15);

    if (droneIsCloser) {
      hitTarget = true;
      hitPoint = nearestDroneHit.point.clone();
      const drone = nearestDroneHit.object.userData?.targetDrone;
      if (drone && drone.alive) {
        drone.alive = false;
        drone.respawnTimer = 2.5;
        drone.group.visible = false;

        this._spawnDroneBurst(drone.group.position);
        this._spawnImpactSparks(hitPoint, null, 0xff5a79, 10);
        this._playHitSound();

        this.hits += 1;
        this.score += 100;
      }
    } else if (nearestWorldHit) {
      hitPoint = nearestWorldHit.point.clone();
      let worldNormal = null;
      if (nearestWorldHit.face?.normal) {
        worldNormal = nearestWorldHit.face.normal
          .clone()
          .transformDirection(nearestWorldHit.object.matrixWorld);
      }

      // Check if we hit a destructible prop (potted plant, ceramic vase, glass window!)
      const dest = nearestWorldHit.object.userData?.destructible;
      if (dest && dest.root && dest.root.visible) {
        dest.root.visible = false;
        this._spawnImpactSparks(hitPoint, worldNormal, dest.color || 0xffe4b5, 16);
        this._spawnDroneBurst(hitPoint);
        this._playHitSound();
        this.hits += 1;
        this.score += 50;
        hitTarget = true;
      } else {
        this._spawnImpactSparks(hitPoint, worldNormal, 0xffcc66, 8);
      }
    } else {
      hitPoint = this._raycaster.ray.origin
        .clone()
        .addScaledVector(this._raycaster.ray.direction, 85);
    }

    // Spawn bright laser tracer from muzzle to hit point
    this._muzzleAnchor.getWorldPosition(this._muzzleWorldPos);
    this._spawnTracer(this._muzzleWorldPos, hitPoint);

    if (this.onScoreChange) {
      this.onScoreChange({
        score: this.score,
        hits: this.hits,
        shots: this.shots,
      });
    }

    return {
      hitTarget,
      hitPoint,
      score: this.score,
      hits: this.hits,
      shots: this.shots,
    };
  }

  triggerInspect() {
    this._inspectTimer = this._inspectDuration;
    this._isADS = false;
  }

  update(dt, isMoving = false) {
    const clampedDt = Math.min(Math.max(dt || 0.016, 0.001), 0.1);
    this._clockTime += clampedDt;

    if (this._fireCooldown > 0) {
      this._fireCooldown = Math.max(0, this._fireCooldown - clampedDt);
    }

    // 1. Update weapon procedural sway, walk bob, recoil recovery & muzzle flash
    if (this.enabled) {
      this._swayTime += clampedDt;
      const targetBobBlend = isMoving ? 1 : 0;
      this._bobBlend += (targetBobBlend - this._bobBlend) * (1 - Math.exp(-10 * clampedDt));
      if (isMoving) {
        this._bobTime += clampedDt * 8.6;
      }

      // Smooth Right-Click ADS (Aim Down Sights) interpolation + FOV zoom
      const targetAds = this._isADS ? 1 : 0;
      this._adsBlend += (targetAds - this._adsBlend) * (1 - Math.exp(-15 * clampedDt));
      if (this.camera) {
        const targetFov = this._baseFov - this._adsBlend * 12;
        if (Math.abs(this.camera.fov - targetFov) > 0.05) {
          this.camera.fov = targetFov;
          this.camera.updateProjectionMatrix();
        }
      }

      // Exponential recoil & bolt carrier recovery
      const recDecay = Math.exp(-18 * clampedDt);
      this._recoilPos *= recDecay;
      this._recoilPitch *= recDecay;
      this._boltKick *= Math.exp(-26 * clampedDt);
      if (this._recoilPos < 0.0004) this._recoilPos = 0;
      if (this._recoilPitch < 0.0004) this._recoilPitch = 0;
      if (this._boltCarrier) {
        this._boltCarrier.position.z = this._boltBaseZ + this._boltKick;
      }

      // Idle breathing + walk bob figure-8 (damped during ADS for crisp aiming)
      const swayScale = 1 - this._adsBlend * 0.78;
      const idleX = Math.sin(this._swayTime * 1.45) * 0.0032 * swayScale;
      const idleY = Math.cos(this._swayTime * 2.1) * 0.0036 * swayScale;
      const bobX = Math.cos(this._bobTime * 0.5) * 0.013 * this._bobBlend * swayScale;
      const bobY = Math.abs(Math.sin(this._bobTime * 0.5)) * -0.015 * this._bobBlend * swayScale;

      const bx = THREE.MathUtils.lerp(this._baseWeaponPos.x, this._adsWeaponPos.x, this._adsBlend);
      const by = THREE.MathUtils.lerp(this._baseWeaponPos.y, this._adsWeaponPos.y, this._adsBlend);
      const bz = THREE.MathUtils.lerp(this._baseWeaponPos.z, this._adsWeaponPos.z, this._adsBlend);

      // Smooth I-key Weapon Inspect animation (tilts & rolls carbine across view to inspect both sides!)
      let inspX = 0, inspY = 0, inspZ = 0, inspRX = 0, inspRY = 0, inspRZ = 0;
      if (this._inspectTimer > 0) {
        this._inspectTimer = Math.max(0, this._inspectTimer - clampedDt);
        const p = 1 - this._inspectTimer / this._inspectDuration; // 0 -> 1
        // Smooth ease-in-out envelope
        const env = Math.sin(Math.min(1, p * 4.5) * Math.PI * 0.5) * Math.sin(Math.min(1, (1 - p) * 4.5) * Math.PI * 0.5);
        const flip = Math.sin(p * Math.PI * 2.0);
        inspX = -0.14 * env;
        inspY = 0.045 * env;
        inspZ = 0.04 * env;
        inspRX = 0.14 * env;
        inspRY = (0.78 + 0.32 * flip) * env;
        inspRZ = (0.45 * flip - 0.18) * env;
      }

      this.weaponGroup.position.set(
        bx + idleX + bobX + inspX,
        by + idleY + bobY + inspY,
        bz + this._recoilPos + inspZ
      );
      this.weaponGroup.rotation.set(
        this._recoilPitch + inspRX,
        -bobX * 1.1 + inspRY,
        -bobX * 1.5 + inspRZ
      );

      if (this._muzzleFlashTimer > 0) {
        this._muzzleFlashTimer -= clampedDt;
        const frac = Math.max(0, this._muzzleFlashTimer / 0.065);
        this._muzzleLight.intensity = 4.6 * frac;
        this._muzzleFlashGroup.scale.setScalar(0.65 + frac * 0.55);
        if (this._muzzleFlashTimer <= 0) {
          this._muzzleFlashGroup.visible = false;
          this._muzzleLight.intensity = 0;
        }
      }
    }

    // 2. Update fading laser tracer bolts
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.age += clampedDt;
      const t = tr.age / tr.lifetime;
      if (t >= 1) {
        if (tr.mesh.parent) tr.mesh.parent.remove(tr.mesh);
        tr.material.dispose();
        this.tracers.splice(i, 1);
      } else {
        tr.material.opacity = (1 - t) * 0.95;
        const thickness = 1 - t * 0.55;
        tr.mesh.scale.x = thickness;
        tr.mesh.scale.z = thickness;
      }
    }

    // 3. Update impact sparks & drone explosion shards
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += clampedDt;
      const t = p.age / p.lifetime;
      if (t >= 1) {
        if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
        if (p.material) p.material.dispose();
        this.particles.splice(i, 1);
      } else {
        p.vel.y += p.gravity * clampedDt;
        p.mesh.position.addScaledVector(p.vel, clampedDt);
        if (p.mesh.position.y < 0.04) {
          p.mesh.position.y = 0.04;
          p.vel.y *= -0.35;
          p.vel.x *= 0.72;
          p.vel.z *= 0.72;
        }
        p.mesh.rotation.x += p.spin.x * clampedDt;
        p.mesh.rotation.y += p.spin.y * clampedDt;
        p.mesh.rotation.z += p.spin.z * clampedDt;
        if (p.material) p.material.opacity = 1 - t;
      }
    }

    // 4. Update patrolling Holographic Target Drones & respawn timers
    for (const drone of this.targets) {
      if (!drone.alive) {
        drone.respawnTimer -= clampedDt;
        if (drone.respawnTimer <= 0) {
          drone.alive = true;
          drone.spawnPop = 0.05;
          drone.group.visible = true;
          drone.group.scale.setScalar(0.05);
        }
        continue;
      }

      if (drone.spawnPop < 1) {
        drone.spawnPop = Math.min(1, drone.spawnPop + clampedDt * 4.2);
        const eased = 1 - Math.pow(1 - drone.spawnPop, 3);
        drone.group.scale.setScalar(eased);
      }

      const t = this._clockTime * drone.patrolSpeed + drone.phase;
      drone.group.position.set(
        drone.home.x + Math.sin(t) * drone.patrolAmpX,
        drone.home.y + Math.sin(t * 1.9) * drone.bobAmp,
        drone.home.z + Math.cos(t * 0.75) * drone.patrolAmpZ
      );

      drone.core.rotation.y += clampedDt * 2.1;
      drone.core.rotation.x += clampedDt * 0.9;
      drone.neonRing.rotation.z += clampedDt * 2.6;
      drone.armorRing.rotation.y -= clampedDt * 1.4;
    }
  }

  dispose() {
    this.setEnabled(false);
    this.clearTargets();

    for (const tr of this.tracers) {
      if (tr.mesh.parent) tr.mesh.parent.remove(tr.mesh);
      tr.material.dispose();
    }
    this.tracers = [];

    for (const p of this.particles) {
      if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
      p.material.dispose();
    }
    this.particles = [];

    if (this.weaponGroup.parent) {
      this.weaponGroup.parent.remove(this.weaponGroup);
    }
    this.weaponGroup.traverse((obj) => {
      if (obj.isMesh) {
        obj.geometry?.dispose?.();
        obj.material?.dispose?.();
      }
    });

    this._sparkGeo.dispose();
    this._shardGeo.dispose();
    this._tracerGeo.dispose();

    if (this._audioCtx && typeof this._audioCtx.close === 'function') {
      this._audioCtx.close().catch(() => {});
      this._audioCtx = null;
    }
  }
}

// ---------------------------------------------------------------------------
// 2. buildShowcaseGrid
// ---------------------------------------------------------------------------

export function buildShowcaseGrid({
  forestRenderer,
  buildingFactory,
  archPresets = {},
  foliagePresets = {},
} = {}) {
  const group = new THREE.Group();
  group.name = 'showcase_plaza_grid';

  const ownedGeometries = [];
  const ownedMaterials = [];
  const ownedTextures = [];
  const disposableNodes = [];

  const trackGeo = (g) => {
    ownedGeometries.push(g);
    return g;
  };
  const trackMat = (m) => {
    ownedMaterials.push(m);
    return m;
  };

  // --- A. Paved Stone Promenade Walkways (y = 0.02) ---
  const paverTex = createPaverTexture();
  ownedTextures.push(paverTex);

  const mainPaverTex = paverTex.clone();
  mainPaverTex.needsUpdate = true;
  mainPaverTex.repeat.set(22, 2.2);
  ownedTextures.push(mainPaverTex);

  const aislePaverTex = paverTex.clone();
  aislePaverTex.needsUpdate = true;
  aislePaverTex.repeat.set(1.2, 3.0);
  ownedTextures.push(aislePaverTex);

  const southPathTex = paverTex.clone();
  southPathTex.needsUpdate = true;
  southPathTex.repeat.set(18, 1.0);
  ownedTextures.push(southPathTex);

  const mainWalkMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: mainPaverTex,
      roughness: 0.84,
      metalness: 0.04,
    })
  );

  const aisleWalkMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: aislePaverTex,
      roughness: 0.84,
      metalness: 0.04,
    })
  );

  const southWalkMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: southPathTex,
      roughness: 0.84,
      metalness: 0.04,
    })
  );

  const curbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8e8a80,
      roughness: 0.78,
      metalness: 0.08,
    })
  );

  const trimDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262d38,
      roughness: 0.45,
      metalness: 0.65,
    })
  );

  const lanternGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff0d0,
      emissive: 0xffd28a,
      emissiveIntensity: 1.4,
      roughness: 0.25,
    })
  );

  // Central East-West Boulevard (x: -52..+52, z: -4..+4)
  const mainWalkGeo = trackGeo(new THREE.BoxGeometry(104, 0.04, 8.0));
  const mainWalk = new THREE.Mesh(mainWalkGeo, mainWalkMat);
  mainWalk.position.set(0, 0.02, 0);
  mainWalk.receiveShadow = true;
  group.add(mainWalk);

  // North & South Boulevard Curbs
  const curbLongGeo = trackGeo(new THREE.BoxGeometry(104.4, 0.09, 0.28));
  const northCurb = new THREE.Mesh(curbLongGeo, curbMat);
  northCurb.position.set(0, 0.045, -4.12);
  northCurb.receiveShadow = true;
  const southCurb = new THREE.Mesh(curbLongGeo, curbMat);
  southCurb.position.set(0, 0.045, 4.12);
  southCurb.receiveShadow = true;
  group.add(northCurb, southCurb);

  // Central Welcome Medallion at (0, 0.045, 0)
  const medallionGeo = trackGeo(new THREE.CylinderGeometry(2.8, 2.9, 0.03, 32));
  const medallion = new THREE.Mesh(medallionGeo, curbMat);
  medallion.position.set(0, 0.035, 0);
  medallion.receiveShadow = true;
  group.add(medallion);

  const innerRingGeo = trackGeo(new THREE.RingGeometry(2.0, 2.22, 32));
  const innerRing = new THREE.Mesh(innerRingGeo, trimDarkMat);
  innerRing.rotation.x = -Math.PI * 0.5;
  innerRing.position.set(0, 0.052, 0);
  group.add(innerRing);

  // South Botanical Viewing Promenade (z = 10.2, spanning x = -42..+42)
  const southPathGeo = trackGeo(new THREE.BoxGeometry(84, 0.04, 3.2));
  const southPath = new THREE.Mesh(southPathGeo, southWalkMat);
  southPath.position.set(0, 0.02, 10.2);
  southPath.receiveShadow = true;
  group.add(southPath);

  // Cross-aisles connecting Boulevard -> Architecture Row (x = -40, -20, 0, +20, +40)
  const northAisleGeo = trackGeo(new THREE.BoxGeometry(3.6, 0.04, 9.2));
  for (let i = 0; i < 5; i++) {
    const bx = -40 + i * 20;
    const aisle = new THREE.Mesh(northAisleGeo, aisleWalkMat);
    aisle.position.set(bx, 0.02, -8.5);
    aisle.receiveShadow = true;
    group.add(aisle);
  }

  // Cross-aisles connecting Boulevard -> Botanical Promenade (x = -36, -12, +12, +36)
  const southConnectorGeo = trackGeo(new THREE.BoxGeometry(3.0, 0.04, 5.2));
  for (const cx of [-36, -12, 12, 36]) {
    const conn = new THREE.Mesh(southConnectorGeo, aisleWalkMat);
    conn.position.set(cx, 0.02, 6.4);
    conn.receiveShadow = true;
    group.add(conn);
  }

  // Sleek Architectural Bollard Lanterns along Boulevard edges (zero extra PointLights!)
  const bollardBodyGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.09, 0.85, 8));
  const bollardCapGeo = trackGeo(new THREE.CylinderGeometry(0.082, 0.082, 0.14, 8));
  for (let x = -44; x <= 44; x += 11) {
    for (const z of [-4.45, 4.45]) {
      const body = new THREE.Mesh(bollardBodyGeo, trimDarkMat);
      body.position.set(x, 0.425, z);
      body.castShadow = true;
      const cap = new THREE.Mesh(bollardCapGeo, lanternGlowMat);
      cap.position.set(x, 0.78, z);
      group.add(body, cap);
    }
  }

  // --- B. Botanical Row (South/Left side of boulevard, z = 16, x = -36 to +36 every 12m) ---
  const mulchTex = createMulchTexture();
  ownedTextures.push(mulchTex);
  const mulchMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: mulchTex,
      roughness: 0.96,
      metalness: 0.0,
    })
  );

  const bedStoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa8a296,
      roughness: 0.8,
      metalness: 0.05,
    })
  );

  if (forestRenderer && typeof forestRenderer.clear === 'function') {
    forestRenderer.clear();
  }

  const botanicalKeys = BOTANICAL_ORDER.filter(
    (k) => !foliagePresets || Object.keys(foliagePresets).length === 0 || Boolean(foliagePresets[k])
  );
  const speciesList = botanicalKeys.length > 0 ? botanicalKeys : BOTANICAL_ORDER;

  speciesList.forEach((speciesKey, i) => {
    const x = -36 + i * 12;
    const z = 16;
    const preset = foliagePresets?.[speciesKey] || {};
    const isSmall = speciesKey === 'floweringBush' || speciesKey === 'forestFern';
    const bedRadius = isSmall ? 1.85 : 2.55;

    // Low circular stone garden bed
    const rimGeo = trackGeo(new THREE.CylinderGeometry(bedRadius, bedRadius + 0.14, 0.24, 24));
    const rim = new THREE.Mesh(rimGeo, bedStoneMat);
    rim.position.set(x, 0.12, z);
    rim.castShadow = true;
    rim.receiveShadow = true;
    group.add(rim);

    // Rich mulch soil disc
    const soilGeo = trackGeo(new THREE.CylinderGeometry(bedRadius - 0.18, bedRadius - 0.18, 0.26, 20));
    const soil = new THREE.Mesh(soilGeo, mulchMat);
    soil.position.set(x, 0.13, z);
    soil.receiveShadow = true;
    group.add(soil);

    // Register botanical specimen with forestRenderer
    if (forestRenderer && typeof forestRenderer.addInstance === 'function') {
      forestRenderer.addInstance({
        id: `showcase_${speciesKey}`,
        species: speciesKey,
        x,
        y: 0.22,
        z,
        scale: 1.0,
        rotY: i * 0.85,
        tint: 1.0,
      });
    }

    // Floating/pedestal name plaque facing -Z toward the central boulevard
    const plaque = createNamePlaque({
      title: preset.name || speciesKey,
      subtitle: preset.category || 'Botanical',
      accentHex: '#34d399',
      width: 2.35,
      height: 0.78,
      y: 1.08,
    });
    plaque.position.set(x, 0, z - bedRadius - 0.95);
    plaque.rotation.y = Math.PI; // Front face points toward -Z (boulevard)
    group.add(plaque);
    disposableNodes.push(plaque);
  });

  if (forestRenderer && typeof forestRenderer.rebuildAllMeshes === 'function') {
    forestRenderer.rebuildAllMeshes();
  }

  // --- C. Architecture Row (North/Right side of boulevard, z = -18, x = -40 to +40 every 20m) ---
  const buildings = [];
  const colliders = [];
  const doorColliderLinks = [];

  const archKeys = ARCH_ORDER.filter(
    (k) => !archPresets || Object.keys(archPresets).length === 0 || Boolean(archPresets[k])
  );
  const buildingKeys = archKeys.length > 0 ? archKeys : ARCH_ORDER;

  buildingKeys.forEach((archKey, i) => {
    const bx = -40 + i * 20;
    const bz = -18;
    const preset = archPresets?.[archKey] || { name: archKey };

    let building = null;
    if (typeof buildingFactory === 'function') {
      building = buildingFactory({
        ...preset,
        interiorLights: true,
        surroundTrees: false,
      });
    }

    if (!building) return;

    // Front door in buildingGenerator is at local +Z, so rotation.y = 0 faces +Z toward the boulevard!
    building.group.position.set(bx, 0, bz);
    group.add(building.group);

    // Aggregate building colliders translated into world space
    if (Array.isArray(building.colliders)) {
      for (const srcCol of building.colliders) {
        const worldCol = {
          minX: srcCol.minX + bx,
          maxX: srcCol.maxX + bx,
          minY: srcCol.minY,
          maxY: srcCol.maxY,
          minZ: srcCol.minZ + bz,
          maxZ: srcCol.maxZ + bz,
          isDoor: Boolean(srcCol.isDoor),
          disabled: Boolean(srcCol.disabled),
        };
        colliders.push(worldCol);

        if (srcCol.isDoor) {
          doorColliderLinks.push({
            srcCol,
            worldCol,
            origMinY: srcCol.minY,
            origMaxY: srcCol.maxY,
            building,
          });
        }
      }
    }

    const halfD = building.bounds ? building.bounds.maxZ : (preset.depth || 10) * 0.5;
    const doorWorldPos = new THREE.Vector3(bx, 0.25, bz + halfD);

    buildings.push({
      key: archKey,
      x: bx,
      z: bz,
      building,
      doorWorldPos,
    });

    // Architectural name plaque beside the front entrance steps, facing +Z toward the boulevard
    const plaque = createNamePlaque({
      title: preset.name || archKey,
      subtitle: `${preset.category || 'Architecture'} · ${preset.stories || 2}F`,
      accentHex: '#38bdf8',
      width: 2.65,
      height: 0.84,
      y: 1.15,
    });
    plaque.position.set(bx + 3.2, 0, bz + halfD + 1.9);
    group.add(plaque);
    disposableNodes.push(plaque);
  });

  // --- D. Unified Multi-Building Elevation & Door Helpers ---
  const localPosScratch = new THREE.Vector3();
  const lastPlayerPos = new THREE.Vector3(0, 0, 3.5);
  const nearestDoorPosition = new THREE.Vector3(0, 0.25, -13);
  let nearestDoorState = buildings[2]?.building?.doorState || { isOpen: false, angle: 0 };

  function getFloorHeightAt(x, z, currentY = 0) {
    let bestHeight = 0.0;
    for (const entry of buildings) {
      const lx = x - entry.x;
      const lz = z - entry.z;
      const b = entry.building;
      if (b?.bounds) {
        // Fast footprint + front-steps AABB pre-check
        if (
          lx < b.bounds.minX - 1.5 ||
          lx > b.bounds.maxX + 1.5 ||
          lz < b.bounds.minZ - 1.5 ||
          lz > b.bounds.maxZ + 2.0
        ) {
          continue;
        }
      }
      if (typeof b?.getFloorHeightAt === 'function') {
        const h = b.getFloorHeightAt(lx, lz, currentY);
        if (typeof h === 'number' && Number.isFinite(h) && h > bestHeight) {
          bestHeight = h;
        }
      }
    }
    return bestHeight;
  }

  function updateDoors(dt, playerPos) {
    if (playerPos) {
      lastPlayerPos.set(playerPos.x ?? 0, playerPos.y ?? 0, playerPos.z ?? 0);
    }

    let closestDistSq = Infinity;
    for (const entry of buildings) {
      const b = entry.building;
      if (typeof b?.updateDoor === 'function') {
        if (playerPos) {
          localPosScratch.set(
            (playerPos.x ?? 0) - entry.x,
            playerPos.y ?? 0,
            (playerPos.z ?? 0) - entry.z
          );
          b.updateDoor(dt, localPosScratch);
        } else {
          b.updateDoor(dt, null);
        }
      }

      if (playerPos) {
        const dx = (playerPos.x ?? 0) - entry.doorWorldPos.x;
        const dz = (playerPos.z ?? 0) - entry.doorWorldPos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < closestDistSq) {
          closestDistSq = dSq;
          nearestDoorPosition.copy(entry.doorWorldPos);
          if (b?.doorState) {
            nearestDoorState = b.doorState;
          }
        }
      }
    }

    // Sync per-building open door state onto world-space door colliders
    // so each of the 5 doors independently lets the player walk through when open!
    for (const link of doorColliderLinks) {
      const isOpen =
        Boolean(link.srcCol.disabled) || (link.building.doorState?.angle ?? 0) > 0.65;
      link.worldCol.disabled = isOpen;
      if (isOpen) {
        link.worldCol.minY = -999;
        link.worldCol.maxY = -998;
      } else {
        link.worldCol.minY = link.origMinY;
        link.worldCol.maxY = link.origMaxY;
      }
    }
  }

  function toggleNearestDoor(playerPos) {
    const pos = playerPos || lastPlayerPos;
    let closest = null;
    let closestDistSq = Infinity;

    for (const entry of buildings) {
      const dx = (pos.x ?? 0) - entry.doorWorldPos.x;
      const dz = (pos.z ?? 0) - entry.doorWorldPos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < closestDistSq) {
        closestDistSq = dSq;
        closest = entry;
      }
    }

    if (closest && closestDistSq <= 64 && typeof closest.building?.toggleDoor === 'function') {
      const res = closest.building.toggleDoor();
      nearestDoorPosition.copy(closest.doorWorldPos);
      if (closest.building.doorState) {
        nearestDoorState = closest.building.doorState;
      }
      return res;
    }
    return false;
  }

  // 8 tactical target drone positions around the plaza, between the trees, and outside upper windows
  const targetSpawns = [
    { x: -30, y: 2.6, z: 7.5 },   // Between Oak & Pine along Botanical Promenade
    { x: -6, y: 2.3, z: 7.5 },    // Between Maple & Birch
    { x: 18, y: 2.5, z: 7.5 },    // Between Willow & Flowering Bush
    { x: 34, y: 2.7, z: 5.0 },    // East plaza flank
    { x: -32, y: 4.8, z: -8.5 },  // Outside Modern Loft / Brownstone 2nd-floor windows
    { x: -10, y: 5.2, z: -9.0 },  // Outside Brownstone / Kyoto Pavilion upper windows
    { x: 10, y: 4.8, z: -9.0 },   // Outside Kyoto Pavilion / Villa upper windows
    { x: 32, y: 4.6, z: -8.5 },   // Outside Mediterranean Villa / Nordic Cabin upper windows
  ];

  function dispose() {
    for (const entry of buildings) {
      entry.building?.group?.userData?.dispose?.();
    }
    for (const node of disposableNodes) {
      node.userData?.dispose?.();
    }
    for (const g of ownedGeometries) g.dispose();
    for (const m of ownedMaterials) m.dispose();
    for (const t of ownedTextures) t.dispose();
  }

  group.userData.dispose = dispose;

  return {
    group,
    buildings,
    getFloorHeightAt,
    colliders,
    updateDoors,
    toggleNearestDoor,
    // Drop-in compatibility aliases for FirstPersonController
    updateDoor: updateDoors,
    toggleDoor: toggleNearestDoor,
    doorPosition: nearestDoorPosition,
    get doorState() {
      return nearestDoorState;
    },
    targetSpawns,
    spawnPoint: { x: 0, y: 0, z: 3.5 },
    dispose,
  };
}
