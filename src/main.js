import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { PRESETS } from './presets.js';
import {
  getBarkTextures,
  getLeafTextures,
  getGroundTextures,
  preloadNB3Textures,
  setUseNB3Textures,
  isUsingNB3Textures,
} from './textures.js';
import { generateFoliageData, createLeafClusterGeometry } from './foliageGenerator.js';
import {
  createSharedUniforms,
  createBarkMaterial,
  createFoliageMaterial,
  createFoliageDepthMaterial,
} from './shaders.js';
import { createRng, randRange } from './noise.js';
import { PERF_PROFILES, ForestBatchRenderer } from './optimizer.js';
import { FEATURED_LOCATIONS } from './osmWorldBuilder.js';
import { WorldEngine } from './worldEngine.js';
import { preloadArchNB3Textures } from './archTextures.js';
import { ARCH_PRESETS, generateEnterableBuilding } from './buildingGenerator.js';
import { FirstPersonController } from './firstPersonController.js';
import { FPSShooterSandbox, buildShowcaseGrid } from './fpsSandbox.js';

// ---------- Renderer & Scene ----------
const container = document.getElementById('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
let activePerfKey = 'balanced555x';
let activeMode = 'lab'; // 'lab' | 'arch' | 'world' | 'showcase'

renderer.setPixelRatio(Math.min(window.devicePixelRatio, PERF_PROFILES[activePerfKey].pixelRatioLab));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2('#b9c9d4', 0.011);

// Procedural PMREM Image-Based Lighting (IBL) so wood floors, glass, steel & gunmetal have real PBR reflections!
const pmremGen = new THREE.PMREMGenerator(renderer);
const envRT = pmremGen.fromScene(new RoomEnvironment(), 0.04);
scene.environment = envRT.texture;
scene.environmentIntensity = 0.55;
pmremGen.dispose();

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 520);
camera.position.set(10.5, 5.4, 12.2);
scene.add(camera);

// ---------- Unreal-Style Cinematic Post-Processing (Bloom + Filmic Color Grading + Vignette) ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.34, // strength (boosted at sunset & night!)
  0.55, // radius
  0.88  // threshold (only bright sky/sun/lights/muzzle flash bloom)
);
composer.addPass(bloomPass);

const FilmicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uContrast: { value: 1.09 },
    uSaturation: { value: 1.12 },
    uVignette: { value: 0.24 },
    uWarmth: { value: 0.04 },
    uNight: { value: 0.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;
    uniform float uWarmth;
    uniform float uNight;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;

      // Filmic S-curve contrast around perceptual mid-grey
      col = max(vec3(0.0), (col - 0.18) * uContrast + 0.18);

      // Subtle split-toning: cool cinematic shadows + warm sunlit highlights
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = mix(vec3(0.94, 0.97, 1.06), vec3(0.86, 0.93, 1.14), uNight);
      vec3 highTint = vec3(1.0 + uWarmth, 1.0 + uWarmth * 0.45, 1.0 - uWarmth * 0.55);
      col *= mix(shadowTint, highTint, smoothstep(0.08, 0.72, lum));

      // Gentle saturation boost
      float l2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l2), col, uSaturation);

      // Optical lens vignette
      vec2 d = vUv - 0.5;
      float vig = 1.0 - dot(d, d) * uVignette * 2.2;
      col *= clamp(vig, 0.62, 1.0);

      gl_FragColor = vec4(col, tex.a);
    }
  `,
};
const filmicPass = new ShaderPass(FilmicGradeShader);
composer.addPass(filmicPass);
composer.addPass(new OutputPass());

// ---------- Floating Atmospheric Dust Motes (Day) -> Glowing Fireflies (Night!) ----------
const moteCount = 220;
const motePos = new Float32Array(moteCount * 3);
const motePhase = new Float32Array(moteCount);
const moteRng = createRng(777);
for (let i = 0; i < moteCount; i++) {
  motePos[i * 3] = randRange(moteRng, -52, 52);
  motePos[i * 3 + 1] = randRange(moteRng, 0.6, 11.5);
  motePos[i * 3 + 2] = randRange(moteRng, -38, 38);
  motePhase[i] = moteRng() * Math.PI * 2;
}
const moteGeo = new THREE.BufferGeometry();
moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
const moteMat = new THREE.PointsMaterial({
  color: 0xffe9b5,
  size: 0.14,
  transparent: true,
  opacity: 0.45,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});
const atmosphericMotes = new THREE.Points(moteGeo, moteMat);
atmosphericMotes.frustumCulled = false;
scene.add(atmosphericMotes);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 1.2;
controls.maxDistance = 260;
controls.target.set(0, 3.6, 0);

// ---------- Shared Uniforms ----------
const sharedUniforms = createSharedUniforms();

// ---------- Unreal-Caliber Volumetric Cloud & Rayleigh/Mie Atmospheric Skybox ----------
const skyUniforms = {
  uSunDir: sharedUniforms.uSunDir,
  uTime: sharedUniforms.uTime,
  uNightFactor: { value: 0.0 },
  uTopColor: { value: new THREE.Color('#1d4b8f') },
  uHorizonColor: { value: new THREE.Color('#cfe2f0') },
  uGroundColor: { value: new THREE.Color('#2a3529') },
  uSunColor: { value: new THREE.Color('#fff2d6') },
};

const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: skyUniforms,
  vertexShader: `
    varying vec3 vWorldDir;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldDir = normalize(wp.xyz);
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: `
    uniform vec3 uSunDir;
    uniform float uTime;
    uniform float uNightFactor;
    uniform vec3 uTopColor;
    uniform vec3 uHorizonColor;
    uniform vec3 uGroundColor;
    uniform vec3 uSunColor;
    varying vec3 vWorldDir;

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash21(i);
      float b = hash21(i + vec2(1.0, 0.0));
      float c = hash21(i + vec2(0.0, 1.0));
      float d = hash21(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    float fbmCloud(vec2 p) {
      float v = 0.0;
      float amp = 0.52;
      mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
      for (int i = 0; i < 5; i++) {
        v += amp * vnoise(p);
        p = rot * p * 2.06 + vec2(11.3, 7.1);
        amp *= 0.5;
      }
      return v;
    }

    void main() {
      vec3 d = normalize(vWorldDir);
      vec3 sunD = normalize(uSunDir);
      float h = d.y;
      float sunDot = max(dot(d, sunD), 0.0);

      // 1. Physically-inspired Rayleigh zenith-to-horizon gradient + warm sun-side Mie glow
      vec3 skyCol = mix(uHorizonColor, uTopColor, pow(clamp(h, 0.0, 1.0), 0.48));
      float horizonGlow = pow(1.0 - clamp(abs(h), 0.0, 1.0), 4.0);
      skyCol += uSunColor * pow(sunDot, 5.0) * (0.24 + 0.38 * horizonGlow);
      // Crisp solar disc + corona (or cool silver moon at night!)
      skyCol += uSunColor * pow(sunDot, 64.0) * mix(0.55, 0.22, uNightFactor);
      skyCol += uSunColor * smoothstep(0.9985, 0.9996, sunDot) * mix(3.2, 2.0, uNightFactor);

      // Twinkling Starfield at Night!
      if (uNightFactor > 0.05 && h > 0.03) {
        vec2 starGrid = floor((d.xz / (h + 0.35)) * 180.0);
        float rnd = hash21(starGrid);
        if (rnd > 0.993) {
          float twinkle = 0.55 + 0.45 * sin(uTime * (2.5 + rnd * 6.0) + rnd * 90.0);
          skyCol += vec3(0.85, 0.92, 1.0) * twinkle * uNightFactor * smoothstep(0.03, 0.25, h) * 1.4;
        }
      }

      // 2. Layered Drifting Volumetric Cumulus + High Cirrus Clouds (above horizon)
      if (h > 0.015) {
        vec2 skyUV = d.xz / (h + 0.16);
        vec2 windDrift = vec2(uTime * 0.014, uTime * 0.006);

        // Main cumulus cloud layer
        float cBase = fbmCloud(skyUV * 0.85 + windDrift);
        float cDensity = smoothstep(0.46, 0.78, cBase);

        // Directional self-shadowing: sample slightly toward sun for bright sunlit tops & cool shaded undersides
        vec2 sunStep = sunD.xz / (max(sunD.y, 0.15) + 0.35) * 0.14;
        float cTowardSun = fbmCloud((skyUV + sunStep) * 0.85 + windDrift);
        float lightTrans = clamp(1.0 - (cTowardSun - cBase) * 2.8, 0.25, 1.0);

        vec3 cloudShadow = mix(uTopColor * 0.65, uHorizonColor * 0.78, 0.65);
        vec3 cloudLit = mix(vec3(1.0, 0.99, 0.97), uSunColor * 1.15, 0.45);
        cloudLit = mix(cloudLit, vec3(0.24, 0.31, 0.46), uNightFactor * 0.85);
        cloudShadow = mix(cloudShadow, vec3(0.05, 0.07, 0.13), uNightFactor * 0.9);
        // Silver lining around the sun/moon
        cloudLit += uSunColor * pow(sunDot, 10.0) * mix(0.65, 0.28, uNightFactor);
        vec3 cloudCol = mix(cloudShadow, cloudLit, lightTrans);

        // High wispy cirrus layer
        float cirrus = smoothstep(0.58, 0.85, fbmCloud(skyUV * 1.9 - windDrift * 0.6)) * 0.32;
        float horizonFade = smoothstep(0.015, 0.18, h);

        skyCol = mix(skyCol, mix(skyCol, cloudLit, 0.7), cirrus * horizonFade);
        skyCol = mix(skyCol, cloudCol, cDensity * horizonFade * 0.92);
      }

      // 3. Soft distant mountain/terrain horizon band below eye level
      if (h <= 0.025) {
        float ang = atan(d.z, d.x);
        float mtn = 0.014 * sin(ang * 5.0 + 1.1) + 0.009 * sin(ang * 11.0 - 0.5) + 0.005 * sin(ang * 23.0);
        float mtnMask = smoothstep(mtn + 0.004, mtn - 0.002, h);
        vec3 distantMtnCol = mix(uHorizonColor * 0.72, uTopColor * 0.52, 0.45);
        skyCol = mix(skyCol, distantMtnCol, mtnMask * 0.75);
      }
      if (h < 0.0) {
        skyCol = mix(skyCol, uGroundColor, pow(clamp(-h, 0.0, 1.0), 0.38));
      }

      gl_FragColor = vec4(skyCol, 1.0);
    }
  `,
});
const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(360, 32, 20), skyMat);
scene.add(skyMesh);

// ---------- Lighting ----------
const sunLight = new THREE.DirectionalLight('#fff2d4', 3.1);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 1;
sunLight.shadow.camera.far = 160;
sunLight.shadow.camera.left = -16;
sunLight.shadow.camera.right = 16;
sunLight.shadow.camera.top = 18;
sunLight.shadow.camera.bottom = -14;
sunLight.shadow.bias = -0.0005;
sunLight.shadow.normalBias = 0.025;
scene.add(sunLight);

const hemiLight = new THREE.HemisphereLight('#a8d0fa', '#4b5b3c', 1.15);
scene.add(hemiLight);

const rimLight = new THREE.DirectionalLight('#dce8f7', 0.65);
rimLight.position.set(-10, 7, -10);
scene.add(rimLight);

// ---------- Lab Ground + Grass Tufts ----------
const groundGroup = new THREE.Group();
scene.add(groundGroup);

const groundTex = getGroundTextures();
const groundGeo = new THREE.CircleGeometry(65, 64);
groundGeo.rotateX(-Math.PI * 0.5);
const groundMat = new THREE.MeshStandardMaterial({
  map: groundTex.map,
  normalMap: groundTex.normalMap,
  normalScale: new THREE.Vector2(0.85, 0.85),
  roughness: 0.94,
  metalness: 0.0,
});
const groundMesh = new THREE.Mesh(groundGeo, groundMat);
groundMesh.receiveShadow = true;
groundGroup.add(groundMesh);

function buildGroundGrass() {
  const bladeGeo = new THREE.BufferGeometry();
  const verts = [];
  const norms = [];
  const idx = [];
  let vOff = 0;
  for (let b = 0; b < 3; b++) {
    const ang = (b / 3) * Math.PI + b * 0.35;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const lean = 0.07;
    verts.push(
      -0.022 * ca, 0, -0.022 * sa,
      0.022 * ca, 0, 0.022 * sa,
      -0.012 * ca + lean * sa, 0.18, -0.012 * sa - lean * ca,
      0.012 * ca + lean * sa, 0.18, 0.012 * sa - lean * ca,
      lean * 2.2 * sa, 0.36, -lean * 2.2 * ca
    );
    for (let k = 0; k < 5; k++) norms.push(0, 1, 0);
    idx.push(vOff, vOff + 1, vOff + 2, vOff + 1, vOff + 3, vOff + 2, vOff + 2, vOff + 3, vOff + 4);
    vOff += 5;
  }
  bladeGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  bladeGeo.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
  bladeGeo.setIndex(idx);
  bladeGeo.computeVertexNormals();

  const grassMat = new THREE.MeshStandardMaterial({
    color: '#4e7535',
    roughness: 0.82,
    side: THREE.DoubleSide,
  });

  const count = 380;
  const mesh = new THREE.InstancedMesh(bladeGeo, grassMat, count);
  mesh.receiveShadow = true;
  const rng = createRng(9911);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const r = Math.pow(rng(), 0.65) * 11 + 0.6;
    const a = rng() * Math.PI * 2;
    dummy.position.set(Math.cos(a) * r, -0.02, Math.sin(a) * r);
    dummy.rotation.set(randRange(rng, -0.15, 0.15), rng() * Math.PI * 2, randRange(rng, -0.15, 0.15));
    dummy.scale.setScalar(randRange(rng, 0.6, 1.45));
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    col.setHSL(randRange(rng, 0.22, 0.29), randRange(rng, 0.32, 0.52), randRange(rng, 0.22, 0.36));
    mesh.setColorAt(i, col);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}
const labGrassMesh = buildGroundGrass();
groundGroup.add(labGrassMesh);

// ---------- DOM References ----------
const elPresetList = document.getElementById('preset-list');
const elPresetBar = document.getElementById('preset-bar');
const elInspector = document.getElementById('inspector');
const elBtnOpenPanel = document.getElementById('btn-open-panel');
const elSeedDisplay = document.getElementById('seed-display');
const elStatFps = document.getElementById('stat-fps');
const elStatTris = document.getElementById('stat-tris');
const elStatLeaves = document.getElementById('stat-leaves');
const elStatLeavesLabel = document.getElementById('stat-leaves-label');
const elStatCalls = document.getElementById('stat-calls');
const elToast = document.getElementById('toast');
const elWorldSearch = document.getElementById('world-search-bar');
const elPainterPalette = document.getElementById('painter-palette');
const elAgentDrawer = document.getElementById('agent-drawer');
const elAgentJsonInput = document.getElementById('agent-json-input');

const elArchInspector = document.getElementById('arch-inspector');
const elArchPresetBar = document.getElementById('arch-preset-bar');
const elArchPresetList = document.getElementById('arch-preset-list');
const elFpHud = document.getElementById('fp-hud');
const elFpFloorLabel = document.getElementById('fp-floor-label');
const elFpPrompt = document.getElementById('fp-prompt');
const elBtnFpsShooter = document.getElementById('btn-fps-shooter');
const elFpScore = document.getElementById('fp-score');

let toastTimer = null;
function showToast(msg, ms = 2600) {
  elToast.textContent = msg;
  elToast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => elToast.classList.remove('show'), ms);
}

// ---------- Lab Single-Plant State ----------
let activePresetKey = 'englishOak';
let params = { ...PRESETS[activePresetKey], useNB3Photo: true };
let skeletonOnly = false;
let currentFps = 60;

const plantGroup = new THREE.Group();
scene.add(plantGroup);

let woodMesh = null;
let leafMesh = null;
let lastLeafCount = 0;
let lastTriCount = 0;

// ---------- Architecture Lab State ----------
let activeArchKey = 'modernLoft';
let archParams = { ...ARCH_PRESETS[activeArchKey] };
const archRoot = new THREE.Group();
archRoot.visible = false;
scene.add(archRoot);

let currentBuilding = null;
const archForest = new ForestBatchRenderer(renderer, sharedUniforms);
archRoot.add(archForest.group);

function disposeCurrentBuilding() {
  if (currentBuilding) {
    archRoot.remove(currentBuilding.group);
    if (currentBuilding.group.userData?.dispose) {
      currentBuilding.group.userData.dispose();
    }
    currentBuilding = null;
  }
}

function rebuildArchitecture() {
  disposeCurrentBuilding();
  currentBuilding = generateEnterableBuilding(archParams);
  archRoot.add(currentBuilding.group);

  // Surrounding realistic landscaping trees & bushes
  archForest.clear();
  if (archParams.surroundTrees) {
    const hw = archParams.width * 0.5;
    const hd = archParams.depth * 0.5;
    const landscaping = [
      { species: 'englishOak', x: -hw - 6.5, z: -hd + 1, scale: 1.05 },
      { species: 'japaneseMaple', x: hw + 5.8, z: hd - 1.5, scale: 1.0 },
      { species: 'scotsPine', x: hw + 7.5, z: -hd - 4.5, scale: 0.95 },
      { species: 'silverBirch', x: -hw - 5.5, z: hd + 3.5, scale: 0.92 },
      { species: 'floweringBush', x: -hw + 1.5, z: hd + 2.4, scale: 1.05 },
      { species: 'floweringBush', x: hw - 1.5, z: hd + 2.4, scale: 1.0 },
      { species: 'forestFern', x: -hw - 2.2, z: hd + 1.8, scale: 1.1 },
      { species: 'forestFern', x: hw + 2.2, z: hd + 1.8, scale: 1.1 },
    ];
    for (const sp of landscaping) archForest.addInstance(sp);
    archForest.rebuildAllMeshes();
  }

  if (fpController.isActive() && activeMode === 'arch') {
    fpController.setBuilding(currentBuilding);
  }
  updateStatsDOM();
}

// ---------- Showcase Grid State (Walkable Plaza of ALL 7 Plants + ALL 5 Enterable Buildings) ----------
const showcaseRoot = new THREE.Group();
showcaseRoot.visible = false;
scene.add(showcaseRoot);

const showcaseGroundGeo = new THREE.CircleGeometry(140, 64);
showcaseGroundGeo.rotateX(-Math.PI * 0.5);
const showcaseGround = new THREE.Mesh(
  showcaseGroundGeo,
  new THREE.MeshStandardMaterial({ color: '#394c34', roughness: 0.96 })
);
showcaseGround.receiveShadow = true;
showcaseRoot.add(showcaseGround);

const showcaseForest = new ForestBatchRenderer(renderer, sharedUniforms);
showcaseRoot.add(showcaseForest.group);

let showcaseData = null;
function ensureShowcaseBuilt() {
  if (showcaseData) return;
  showcaseData = buildShowcaseGrid({
    forestRenderer: showcaseForest,
    buildingFactory: generateEnterableBuilding,
    archPresets: ARCH_PRESETS,
    foliagePresets: PRESETS,
  });
  showcaseRoot.add(showcaseData.group);
  showcaseForest.rebuildAllMeshes();
}

// ---------- World & City Builder Engine ----------
let worldBooted = false;
const worldEngine = new WorldEngine({
  scene,
  renderer,
  camera,
  sharedUniforms,
  onStatus: (msg) => showToast(msg, 3200),
  onStatsChange: () => {
    updateStatsDOM();
    if (!elAgentDrawer.classList.contains('hidden')) {
      elAgentJsonInput.value = JSON.stringify(worldEngine.exportWorldSpec(), null, 2);
    }
  },
});

// ---------- First-Person Walk-Through Controller & FPS Shooter Sandbox ----------
const fpsSandbox = new FPSShooterSandbox({
  scene,
  camera,
  onScoreChange: ({ score, hits }) => {
    elFpScore.textContent = `${score} PTS (${hits} hits)`;
  },
});

const fpController = new FirstPersonController({
  camera,
  domElement: renderer.domElement,
  onExit: () => {
    elFpHud.classList.add('hidden');
    controls.enabled = activeTool === 'orbit' || activeMode !== 'world';
    fpsSandbox.setEnabled(false);
    fpsSandbox.clearTargets();
    elBtnFpsShooter.textContent = 'Blaster: OFF';
    elFpScore.classList.add('hidden');
    showToast('Returned to Orbit Camera');
  },
  onHudUpdate: ({ floorLabel, prompt }) => {
    elFpFloorLabel.textContent = floorLabel;
    elFpPrompt.textContent = prompt || (fpsSandbox.isEnabled() ? 'Click to fire rail-carbine · G to holster' : 'Click & drag or click to look · G for Blaster');
  },
});

function toggleFPSShooter(forceState) {
  if (!fpController.isActive()) {
    enterWalkMode();
  }
  const next = typeof forceState === 'boolean' ? forceState : !fpsSandbox.isEnabled();
  fpsSandbox.setEnabled(next);
  elBtnFpsShooter.textContent = next ? 'Blaster: ON' : 'Blaster: OFF';
  elFpScore.classList.toggle('hidden', !next);

  if (next) {
    let spawns = null;
    if (activeMode === 'showcase' && showcaseData) {
      spawns = showcaseData.targetSpawns;
    } else if (activeMode === 'arch') {
      spawns = [
        new THREE.Vector3(-8, 2.2, 12),
        new THREE.Vector3(8, 2.4, 12),
        new THREE.Vector3(-12, 3.0, 2),
        new THREE.Vector3(12, 2.8, 2),
        new THREE.Vector3(0, 4.5, 16),
        new THREE.Vector3(-10, 2.5, -10),
        new THREE.Vector3(10, 2.5, -10),
        new THREE.Vector3(0, 5.2, -14),
      ];
    } else {
      spawns = [
        new THREE.Vector3(-14, 2.5, -12),
        new THREE.Vector3(14, 2.8, -12),
        new THREE.Vector3(-18, 3.2, 8),
        new THREE.Vector3(18, 2.6, 8),
        new THREE.Vector3(0, 3.6, -20),
        new THREE.Vector3(-8, 2.4, 18),
        new THREE.Vector3(10, 3.0, 18),
        new THREE.Vector3(0, 4.5, 24),
      ];
    }
    fpsSandbox.spawnTargets(spawns);
    showToast('FPS Blaster ARMED — Left-click to shoot patrolling targets!');
  } else {
    fpsSandbox.clearTargets();
    showToast('FPS Blaster holstered');
  }
}

function enterWalkMode() {
  if (fpController.isActive()) {
    fpController.exit();
    return;
  }
  // If user is in single-tree Botanical Lab, jump them straight into the Showcase Grid so they can walk around ALL trees & enterable buildings!
  if (activeMode === 'lab') {
    setMode('showcase');
  }

  controls.enabled = false;
  elFpHud.classList.remove('hidden');

  if (activeMode === 'arch' && currentBuilding) {
    const sp = currentBuilding.spawnPoint;
    fpController.enter({
      position: new THREE.Vector3(sp.x, sp.y, sp.z),
      lookAt: new THREE.Vector3(0, 1.8, 0),
      buildingRef: currentBuilding,
    });
  } else if (activeMode === 'showcase' && showcaseData) {
    const sp = showcaseData.spawnPoint;
    fpController.enter({
      position: new THREE.Vector3(sp.x, sp.y, sp.z),
      lookAt: new THREE.Vector3(0, 2.0, -18),
      buildingRef: showcaseData,
    });
  } else {
    fpController.enter({
      position: new THREE.Vector3(0, 0, 24),
      lookAt: new THREE.Vector3(0, 2.0, 0),
      buildingRef: null,
    });
  }
  showToast('Walk Mode: WASD to move · E for doors · G for FPS Blaster · F to exit', 3400);
}

document.getElementById('btn-walk-mode')?.addEventListener('click', enterWalkMode);
document.getElementById('btn-arch-walk')?.addEventListener('click', enterWalkMode);
document.getElementById('btn-exit-walk')?.addEventListener('click', () => fpController.exit());
elBtnFpsShooter?.addEventListener('click', () => toggleFPSShooter());

window.addEventListener('keydown', (e) => {
  if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
  if (e.code === 'KeyG' && fpController.isActive()) {
    toggleFPSShooter();
  } else if (e.code === 'KeyF' && !fpController.isActive()) {
    enterWalkMode();
  } else if (e.code === 'KeyN') {
    cycleTimeOfDay();
  }
});

// Left-click fires the blaster when FPS Shooter Mode is armed
renderer.domElement.addEventListener('mousedown', (e) => {
  if (e.button === 0 && fpController.isActive() && fpsSandbox.isEnabled()) {
    const hitMeshes = [];
    if (activeMode === 'arch' && currentBuilding) hitMeshes.push(currentBuilding.group);
    if (activeMode === 'showcase' && showcaseData) hitMeshes.push(showcaseData.group, showcaseGround);
    if (activeMode === 'world' && worldEngine.cityGroup) hitMeshes.push(worldEngine.cityGroup, worldEngine.worldGround);
    fpsSandbox.fire(hitMeshes);
  }
});

// ---------- Day / Golden Hour / Night Lighting & Sky ----------
let timeOfDay = 'day'; // 'day' | 'sunset' | 'night'
const elBtnTimeOfDay = document.getElementById('btn-time-of-day');

function setTimeOfDay(mode) {
  timeOfDay = ['day', 'sunset', 'night'].includes(mode) ? mode : 'day';
  if (timeOfDay === 'day') {
    params.sunElevation = 36;
    params.sunAzimuth = 52;
  } else if (timeOfDay === 'sunset') {
    params.sunElevation = 8;
    params.sunAzimuth = 68;
  } else {
    params.sunElevation = 28; // Moonlight angle
    params.sunAzimuth = 215;
  }
  if (elBtnTimeOfDay) {
    elBtnTimeOfDay.textContent = timeOfDay === 'day' ? 'Day' : timeOfDay === 'sunset' ? 'Sunset' : 'Night';
  }
  updateSunAndSky();
  // Boost warm interior PointLights & glowing ceilings at Night / Sunset!
  const lightMult = timeOfDay === 'night' ? 2.4 : timeOfDay === 'sunset' ? 1.5 : 1.0;
  scene.traverse((obj) => {
    if (obj.isPointLight && obj !== fpsSandbox._muzzleLight) {
      if (obj.userData.baseIntensity === undefined) obj.userData.baseIntensity = obj.intensity;
      obj.intensity = obj.userData.baseIntensity * lightMult;
    }
  });
  showToast(
    timeOfDay === 'night'
      ? 'Night Mode ON — Interior lights & moonlight active (Press N to cycle)'
      : timeOfDay === 'sunset'
      ? 'Golden Hour Sunset (Press N for Night)'
      : 'Daylight Mode'
  );
}

function cycleTimeOfDay() {
  const order = ['day', 'sunset', 'night'];
  setTimeOfDay(order[(order.indexOf(timeOfDay) + 1) % order.length]);
}

elBtnTimeOfDay?.addEventListener('click', cycleTimeOfDay);

function updateSunAndSky() {
  const elevRad = THREE.MathUtils.degToRad(params.sunElevation);
  const azimRad = THREE.MathUtils.degToRad(params.sunAzimuth);
  const sunDir = new THREE.Vector3(
    Math.cos(elevRad) * Math.sin(azimRad),
    Math.sin(elevRad),
    Math.cos(elevRad) * Math.cos(azimRad)
  ).normalize();

  sharedUniforms.uSunDir.value.copy(sunDir);
  const sunDist = activeMode === 'world' || activeMode === 'showcase' ? 85 : 32;
  sunLight.position.copy(sunDir).multiplyScalar(sunDist);

  if (timeOfDay === 'night') {
    skyUniforms.uNightFactor.value = 1.0;
    const moonCol = new THREE.Color('#8db2e8');
    sunLight.color.copy(moonCol);
    sunLight.intensity = 0.42;
    sharedUniforms.uSunColor.value.copy(moonCol);

    skyUniforms.uTopColor.value.set('#050914');
    skyUniforms.uHorizonColor.value.set('#111d34');
    skyUniforms.uGroundColor.value.set('#080c14');
    skyUniforms.uSunColor.value.set('#c4dcff');
    scene.fog.color.set('#0f1a2e');
    scene.fog.density = activeMode === 'world' || activeMode === 'showcase' ? 0.0055 : 0.011;
    hemiLight.color.set('#1f3257');
    hemiLight.groundColor.set('#0e131a');
    hemiLight.intensity = 0.28;
    rimLight.intensity = 0.14;
    scene.environmentIntensity = 0.12;
    renderer.toneMappingExposure = 1.16;
    bloomPass.strength = 0.72;
    bloomPass.threshold = 0.76;
    filmicPass.uniforms.uNight.value = 1.0;
    filmicPass.uniforms.uWarmth.value = 0.02;
    moteMat.color.setHex(0xb8ff7a); // Glowing fireflies at night!
    moteMat.opacity = 0.85;
    moteMat.size = 0.2;
    return;
  }

  skyUniforms.uNightFactor.value = 0.0;
  const t = THREE.MathUtils.clamp((params.sunElevation - 4) / 42, 0, 1);
  // Dramatic 4:1 Key-to-Fill cinematic sunlight ratio (strong sculptural sun, deeper cool shadows!)
  const sunCol = new THREE.Color('#ff9652').lerp(new THREE.Color('#fff0d4'), Math.pow(t, 0.55));
  sunLight.color.copy(sunCol);
  sunLight.intensity = THREE.MathUtils.lerp(3.1, 3.85, t);
  sharedUniforms.uSunColor.value.copy(sunCol);

  const skyTop = new THREE.Color('#192b4f').lerp(new THREE.Color('#235699'), t);
  const skyHor = new THREE.Color('#e69b6c').lerp(new THREE.Color('#c8dce8'), Math.pow(t, 0.55));
  skyUniforms.uTopColor.value.copy(skyTop);
  skyUniforms.uHorizonColor.value.copy(skyHor);
  skyUniforms.uGroundColor.value.set('#222c21');
  skyUniforms.uSunColor.value.copy(sunCol);
  scene.fog.color.copy(skyHor);
  scene.fog.density = activeMode === 'world' || activeMode === 'showcase' ? 0.0044 : 0.01;
  hemiLight.color.copy(skyTop).lerp(skyHor, 0.5);
  hemiLight.groundColor.set('#303c26');
  hemiLight.intensity = THREE.MathUtils.lerp(0.48, 0.68, t);
  rimLight.intensity = 0.42;
  scene.environmentIntensity = THREE.MathUtils.lerp(0.24, 0.34, t);
  renderer.toneMappingExposure = 1.08;
  bloomPass.strength = THREE.MathUtils.lerp(0.52, 0.32, t);
  bloomPass.threshold = 0.88;
  filmicPass.uniforms.uNight.value = 0.0;
  filmicPass.uniforms.uWarmth.value = THREE.MathUtils.lerp(0.08, 0.035, t);
  moteMat.color.setHex(0xffe8b0);
  moteMat.opacity = 0.38;
  moteMat.size = 0.14;
}

function updateShaderParams() {
  sharedUniforms.uWindStrength.value = params.windStrength;
  sharedUniforms.uTranslucency.value = params.translucency;
  sharedUniforms.uNormalBlend.value = params.normalBlend;
}

function applyPerfProfile(profileKey) {
  activePerfKey = PERF_PROFILES[profileKey] ? profileKey : 'balanced555x';
  const prof = PERF_PROFILES[activePerfKey];
  const isHeavy = activeMode === 'world' || activeMode === 'showcase';
  const pr = isHeavy ? prof.pixelRatioWorld : prof.pixelRatioLab;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, pr));

  const shSize = isHeavy ? prof.shadowSizeWorld : prof.shadowSizeLab;
  if (sunLight.shadow.mapSize.width !== shSize) {
    sunLight.shadow.mapSize.set(shSize, shSize);
    if (sunLight.shadow.map) {
      sunLight.shadow.map.dispose();
      sunLight.shadow.map = null;
    }
  }
  const extent = isHeavy ? 85 : activeMode === 'arch' ? 28 : 14;
  sunLight.shadow.camera.left = -extent;
  sunLight.shadow.camera.right = extent;
  sunLight.shadow.camera.top = extent;
  sunLight.shadow.camera.bottom = -extent;
  sunLight.shadow.camera.far = isHeavy ? 240 : 90;
  sunLight.shadow.camera.updateProjectionMatrix();

  worldEngine.setProfile(activePerfKey);
  archForest.setProfile(activePerfKey);
  showcaseForest.setProfile(activePerfKey);
  const sel = document.getElementById('ctrl-perfProfile');
  if (sel) sel.value = activePerfKey;
}

// ---------- Lab Single-Plant Builder ----------
function disposePlant() {
  if (woodMesh) {
    plantGroup.remove(woodMesh);
    woodMesh.geometry.dispose();
    woodMesh.material.dispose();
    woodMesh = null;
  }
  if (leafMesh) {
    plantGroup.remove(leafMesh);
    leafMesh.geometry.dispose();
    leafMesh.material.dispose();
    if (leafMesh.customDepthMaterial) leafMesh.customDepthMaterial.dispose();
    leafMesh = null;
  }
}

function rebuildPlant() {
  disposePlant();
  params.useNB3Photo = isUsingNB3Textures();
  const data = generateFoliageData(params);

  const barkTex = getBarkTextures(params.barkStyle);
  const barkMat = createBarkMaterial(barkTex, sharedUniforms);
  woodMesh = new THREE.Mesh(data.woodGeometry, barkMat);
  woodMesh.name = 'WoodSkeleton';
  woodMesh.castShadow = true;
  woodMesh.receiveShadow = true;
  plantGroup.add(woodMesh);

  const leafCount = data.leafCount;
  lastLeafCount = leafCount;

  const woodTris = data.woodGeometry.index ? data.woodGeometry.index.count / 3 : 0;
  let leafTris = 0;

  if (leafCount > 0) {
    const leafGeo = createLeafClusterGeometry(params.leafStyle);
    leafGeo.setAttribute('aCanopyNormal', new THREE.InstancedBufferAttribute(data.leafCanopyNormals, 3));
    leafGeo.setAttribute('aInstanceWind', new THREE.InstancedBufferAttribute(data.leafWinds, 1));

    const leafTex = getLeafTextures(params.leafStyle, params.blossoms, params.blossomColor);
    const leafMat = createFoliageMaterial(leafTex, sharedUniforms);
    const depthMat = createFoliageDepthMaterial(leafTex, sharedUniforms);

    leafMesh = new THREE.InstancedMesh(leafGeo, leafMat, leafCount);
    leafMesh.name = 'FoliageSprigs';
    leafMesh.castShadow = true;
    leafMesh.receiveShadow = true;
    leafMesh.customDepthMaterial = depthMat;
    leafMesh.visible = !skeletonOnly;

    const mat4 = new THREE.Matrix4();
    const col = new THREE.Color();
    for (let i = 0; i < leafCount; i++) {
      mat4.fromArray(data.leafMatrices, i * 16);
      leafMesh.setMatrixAt(i, mat4);
      col.setRGB(data.leafColors[i * 3], data.leafColors[i * 3 + 1], data.leafColors[i * 3 + 2]);
      leafMesh.setColorAt(i, col);
    }
    leafMesh.instanceMatrix.needsUpdate = true;
    if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true;
    leafMesh.computeBoundingSphere();

    plantGroup.add(leafMesh);
    leafTris = (leafGeo.index ? leafGeo.index.count / 3 : 0) * leafCount;
  }

  lastTriCount = Math.round(woodTris + (skeletonOnly ? 0 : leafTris));
  updateStatsDOM();
  updateShaderParams();
  updateSunAndSky();
}

// ---------- Smooth Camera Framing ----------
let camTargetGoal = new THREE.Vector3(0, 3.6, 0);
let camPosGoal = new THREE.Vector3(10.5, 5.4, 12.2);
let camLerpFrames = 0;

function framePlantForPreset() {
  const box = new THREE.Box3().setFromObject(plantGroup);
  if (box.isEmpty()) return;
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const radius = Math.max(size.x, size.y, size.z) * 0.64;
  const dist = Math.max(2.8, radius * 2.45);
  camTargetGoal.set(0, Math.max(0.45, center.y * 0.96), 0);
  camPosGoal.set(dist * 0.72, Math.max(1.2, center.y + radius * 0.25), dist * 0.86);
  camLerpFrames = 36;
}

function frameArchitecture() {
  const h = archParams.stories * archParams.floorHeight;
  camTargetGoal.set(0, h * 0.45, 0);
  camPosGoal.set(archParams.width * 1.15, h * 0.82 + 4.5, archParams.depth * 1.45 + 6);
  camLerpFrames = 36;
}

function frameWorldAerial() {
  camTargetGoal.set(0, 2, 0);
  camPosGoal.set(68, 52, 74);
  camLerpFrames = 36;
}

function frameShowcaseAerial() {
  camTargetGoal.set(0, 3, -2);
  camPosGoal.set(44, 24, 46);
  camLerpFrames = 36;
}

// ---------- 4-Mode Switcher (Botanical | Architecture | Real World | Showcase Grid) ----------
function setMode(mode) {
  if (fpController.isActive()) fpController.exit();

  activeMode = ['lab', 'arch', 'world', 'showcase'].includes(mode) ? mode : 'lab';
  const isLab = activeMode === 'lab';
  const isArch = activeMode === 'arch';
  const isWorld = activeMode === 'world';
  const isShowcase = activeMode === 'showcase';

  document.getElementById('mode-lab')?.classList.toggle('active', isLab);
  document.getElementById('mode-arch')?.classList.toggle('active', isArch);
  document.getElementById('mode-world')?.classList.toggle('active', isWorld);
  document.getElementById('mode-showcase')?.classList.toggle('active', isShowcase);

  plantGroup.visible = isLab;
  labGrassMesh.visible = isLab;
  groundGroup.visible = (isLab && document.getElementById('ctrl-ground')?.checked !== false) || isArch;
  archRoot.visible = isArch;
  worldEngine.setVisible(isWorld);
  showcaseRoot.visible = isShowcase;

  elPresetBar.classList.toggle('hidden', !isLab);
  elInspector.classList.toggle('hidden', !isLab);
  elBtnOpenPanel.classList.toggle('hidden', !isLab || !elInspector.classList.contains('collapsed'));

  elArchInspector.classList.toggle('hidden', !isArch);
  elArchPresetBar.classList.toggle('hidden', !isArch);

  elWorldSearch.classList.toggle('hidden', !isWorld);
  elPainterPalette.classList.toggle('hidden', !isWorld);

  elStatLeavesLabel.textContent = isLab ? 'sprigs' : isArch ? 'stories' : 'plants';
  applyPerfProfile(activePerfKey);
  updateSunAndSky();

  if (isLab) {
    framePlantForPreset();
  } else if (isArch) {
    if (!currentBuilding) rebuildArchitecture();
    frameArchitecture();
  } else if (isShowcase) {
    ensureShowcaseBuilt();
    frameShowcaseAerial();
    showToast('Showcase Grid: All 7 plants & 5 enterable buildings — press F to Walk or G for Blaster!', 3800);
  } else if (isWorld) {
    frameWorldAerial();
    if (!worldBooted) {
      worldBooted = true;
      worldEngine.loadLocation('central_park').catch((e) => showToast(e.message));
    }
  }
  updateStatsDOM();
}

document.getElementById('mode-lab')?.addEventListener('click', () => setMode('lab'));
document.getElementById('mode-arch')?.addEventListener('click', () => setMode('arch'));
document.getElementById('mode-world')?.addEventListener('click', () => setMode('world'));
document.getElementById('mode-showcase')?.addEventListener('click', () => setMode('showcase'));

document.getElementById('ctrl-perfProfile')?.addEventListener('change', (e) => {
  applyPerfProfile(e.target.value);
  showToast(`Profile: ${PERF_PROFILES[activePerfKey].label}`);
});

// ---------- Architecture Lab UI Wiring ----------
function renderArchPresetButtons() {
  if (!elArchPresetList) return;
  elArchPresetList.innerHTML = '';
  for (const [key, preset] of Object.entries(ARCH_PRESETS)) {
    const btn = document.createElement('button');
    btn.className = `preset-btn${key === activeArchKey ? ' active' : ''}`;
    btn.innerHTML = `<span class="p-name">${preset.name}</span><span class="p-cat">${preset.category}</span>`;
    btn.addEventListener('click', () => {
      activeArchKey = key;
      archParams = { ...preset };
      syncArchControls();
      rebuildArchitecture();
      frameArchitecture();
      renderArchPresetButtons();
    });
    elArchPresetList.appendChild(btn);
  }
}

function syncArchControls() {
  const map = {
    'arch-stories': [archParams.stories, `${archParams.stories}`],
    'arch-width': [archParams.width, `${archParams.width.toFixed(1)}m`],
    'arch-depth': [archParams.depth, `${archParams.depth.toFixed(1)}m`],
    'arch-floorHeight': [archParams.floorHeight, `${archParams.floorHeight.toFixed(1)}m`],
  };
  for (const [id, [val, txt]] of Object.entries(map)) {
    const el = document.getElementById(id);
    const out = document.getElementById(`val-${id}`);
    if (el) el.value = val;
    if (out) out.textContent = txt;
  }
  const wm = document.getElementById('arch-wallMaterial');
  if (wm) wm.value = archParams.wallMaterial;
  const rs = document.getElementById('arch-roofStyle');
  if (rs) rs.value = archParams.roofStyle;
  const il = document.getElementById('arch-interiorLights');
  if (il) il.checked = Boolean(archParams.interiorLights);
  const st = document.getElementById('arch-surroundTrees');
  if (st) st.checked = Boolean(archParams.surroundTrees);
}

let archRebuildTimer = null;
function scheduleArchRebuild() {
  clearTimeout(archRebuildTimer);
  archRebuildTimer = setTimeout(() => rebuildArchitecture(), 40);
}

for (const [id, prop, suffix] of [
  ['arch-stories', 'stories', ''],
  ['arch-width', 'width', 'm'],
  ['arch-depth', 'depth', 'm'],
  ['arch-floorHeight', 'floorHeight', 'm'],
]) {
  document.getElementById(id)?.addEventListener('input', (e) => {
    const v = Number(e.target.value);
    archParams[prop] = v;
    const out = document.getElementById(`val-${id}`);
    if (out) out.textContent = suffix ? `${v.toFixed(1)}${suffix}` : String(v);
    scheduleArchRebuild();
  });
}

document.getElementById('arch-wallMaterial')?.addEventListener('change', (e) => {
  archParams.wallMaterial = e.target.value;
  rebuildArchitecture();
});
document.getElementById('arch-roofStyle')?.addEventListener('change', (e) => {
  archParams.roofStyle = e.target.value;
  rebuildArchitecture();
});
document.getElementById('arch-interiorLights')?.addEventListener('change', (e) => {
  archParams.interiorLights = e.target.checked;
  rebuildArchitecture();
});
document.getElementById('arch-surroundTrees')?.addEventListener('change', (e) => {
  archParams.surroundTrees = e.target.checked;
  rebuildArchitecture();
});
document.getElementById('btn-arch-door')?.addEventListener('click', () => {
  if (currentBuilding) {
    currentBuilding.toggleDoor();
    showToast(currentBuilding.doorState.targetOpen > 0.5 ? 'Front door opened' : 'Front door closed');
  }
});
document.getElementById('btn-arch-export-glb')?.addEventListener('click', () => {
  if (!currentBuilding) return;
  showToast('Exporting enterable building .GLB...');
  const exporter = new GLTFExporter();
  exporter.parse(
    currentBuilding.group,
    (binary) => {
      const blob = new Blob([binary], { type: 'model/gltf-binary' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeArchKey}_${archParams.stories}f.glb`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`Exported ${a.download}`);
    },
    () => showToast('Export failed'),
    { binary: true }
  );
});

// ---------- World Painter Raycasting ----------
let activeTool = 'orbit';
let brushRadius = 14;
const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hitPoint = new THREE.Vector3();
let isPainting = false;
let lastPaintPos = new THREE.Vector3(9999, 0, 9999);

document.querySelectorAll('#tool-grid .tool-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    activeTool = btn.dataset.tool;
    document.querySelectorAll('#tool-grid .tool-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    if (!fpController.isActive()) controls.enabled = activeTool === 'orbit';
    worldEngine.brushCursor.visible = activeMode === 'world' && activeTool !== 'orbit';
    worldEngine.brushCursor.material.color.set(
      activeTool === 'erase' ? '#ef5b5b' : activeTool === 'building' ? '#70b8ff' : '#76e08c'
    );
  });
});

document.getElementById('ctrl-brushRadius')?.addEventListener('input', (e) => {
  brushRadius = Number(e.target.value);
  const out = document.getElementById('val-brushRadius');
  if (out) out.textContent = `${brushRadius}m`;
  worldEngine.brushCursor.scale.setScalar(brushRadius);
});
worldEngine.brushCursor.scale.setScalar(brushRadius);

function applyPaintStroke(x, z) {
  if (activeTool === 'erase') {
    worldEngine.eraseAt(x, z, brushRadius);
  } else if (activeTool === 'building') {
    const w = 10 + Math.random() * 14;
    const d = 10 + Math.random() * 14;
    const h = 10 + Math.random() * 34;
    const tints = ['#d8d2c7', '#b6c2cc', '#c8a894', '#c6c8c4', '#9fa7b0'];
    worldEngine.spawnBuilding({
      x, z, width: w, depth: d, height: h,
      color: tints[Math.floor(Math.random() * tints.length)],
    });
  } else if (PRESETS[activeTool]) {
    const count = activeTool === 'floweringBush' || activeTool === 'forestFern' ? 5 : 3;
    worldEngine.scatterBiome({ species: activeTool, x, z, radius: brushRadius * 0.72, count });
  }
}

function updatePointerRay(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, camera);
  return raycaster.ray.intersectPlane(groundPlane, hitPoint);
}

renderer.domElement.addEventListener('pointermove', (e) => {
  if (activeMode !== 'world' || activeTool === 'orbit' || fpController.isActive()) return;
  if (updatePointerRay(e)) {
    worldEngine.brushCursor.visible = true;
    worldEngine.brushCursor.position.set(hitPoint.x, 0.16, hitPoint.z);
    if (isPainting && hitPoint.distanceTo(lastPaintPos) > Math.max(4, brushRadius * 0.5)) {
      applyPaintStroke(hitPoint.x, hitPoint.z);
      lastPaintPos.copy(hitPoint);
    }
  }
});

renderer.domElement.addEventListener('pointerdown', (e) => {
  if (activeMode !== 'world' || activeTool === 'orbit' || fpController.isActive() || e.button !== 0) return;
  if (updatePointerRay(e)) {
    isPainting = true;
    applyPaintStroke(hitPoint.x, hitPoint.z);
    lastPaintPos.copy(hitPoint);
  }
});

window.addEventListener('pointerup', () => {
  isPainting = false;
});

document.getElementById('btn-scatter-grove')?.addEventListener('click', () => {
  worldEngine.scatterBiome({
    species: ['englishOak', 'scotsPine', 'japaneseMaple', 'silverBirch', 'floweringBush', 'forestFern'],
    x: (Math.random() - 0.5) * 40,
    z: (Math.random() - 0.5) * 40,
    radius: 26,
    count: 18,
  });
  showToast('Scattered 18 mixed trees, bushes & ferns');
});

document.getElementById('btn-clear-world')?.addEventListener('click', () => {
  worldEngine.clearCity();
  updateStatsDOM();
  showToast('Cleared world canvas');
});

const elLocationChips = document.getElementById('location-chips');
if (elLocationChips) {
  for (const loc of FEATURED_LOCATIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'loc-chip';
    btn.textContent = loc.label;
    btn.addEventListener('click', () => {
      worldEngine.loadLocation(loc).catch((e) => showToast(e.message));
    });
    elLocationChips.appendChild(btn);
  }
}

document.getElementById('location-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = document.getElementById('location-input')?.value.trim();
  if (!q) return;
  try {
    await worldEngine.loadLocation(q);
  } catch (err) {
    showToast(err.message || 'Location lookup failed');
  }
});

// ---------- Agent JSON Drawer & window.WORLD_API ----------
document.getElementById('btn-agent-drawer')?.addEventListener('click', () => {
  const opening = elAgentDrawer.classList.contains('hidden');
  elAgentDrawer.classList.toggle('hidden');
  if (opening) {
    const spec = worldEngine.exportWorldSpec();
    elAgentJsonInput.value = JSON.stringify(
      spec.foliage.length > 0 || spec.location ? spec : worldEngine.getAgentSchema().exampleSpec,
      null,
      2
    );
  }
});

document.getElementById('btn-close-agent')?.addEventListener('click', () => {
  elAgentDrawer.classList.add('hidden');
});

document.getElementById('btn-apply-world-json')?.addEventListener('click', async () => {
  try {
    const spec = JSON.parse(elAgentJsonInput.value);
    if (activeMode !== 'world') setMode('world');
    await worldEngine.applyWorldSpec(spec);
    showToast('Applied Agent World JSON spec');
  } catch (err) {
    showToast(`JSON error: ${err.message}`);
  }
});

document.getElementById('btn-copy-schema')?.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(JSON.stringify(worldEngine.getAgentSchema(), null, 2));
    showToast('Copied Agent World API schema');
  } catch {
    showToast('Could not access clipboard');
  }
});

window.WORLD_API = {
  getSchema: () => worldEngine.getAgentSchema(),
  setMode: (mode) => setMode(mode),
  enterWalkMode: () => enterWalkMode(),
  exitWalkMode: () => fpController.exit(),
  toggleFPSShooter: (enabled) => toggleFPSShooter(enabled),
  buildArchitecture: (overrides) => {
    setMode('arch');
    archParams = { ...archParams, ...overrides };
    syncArchControls();
    rebuildArchitecture();
  },
  setPerfProfile: (profile) => applyPerfProfile(profile),
  setNB3Textures: (enabled) => {
    setUseNB3Textures(enabled);
    rebuildPlant();
    worldEngine.invalidateFoliagePrototypes();
    archForest.invalidatePrototypes();
    showcaseForest.invalidatePrototypes();
  },
  loadLocation: async (queryOrCoords) => {
    if (activeMode !== 'world') setMode('world');
    return worldEngine.loadLocation(queryOrCoords);
  },
  applyWorldSpec: async (spec) => {
    if (activeMode !== 'world') setMode('world');
    return worldEngine.applyWorldSpec(spec);
  },
  exportWorldSpec: () => worldEngine.exportWorldSpec(),
  scatterBiome: (opts) => worldEngine.scatterBiome(opts),
  spawnFoliage: (opts) => {
    worldEngine.forest.addInstance(opts);
    worldEngine.forest.rebuildAllMeshes();
    updateStatsDOM();
  },
  spawnBuilding: (opts) => worldEngine.spawnBuilding(opts),
  clearWorld: () => worldEngine.clearCity(),
  getPerformanceReport: () => ({
    mode: activeMode,
    profile: activePerfKey,
    fps: currentFps,
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    worldPlants: activeMode === 'showcase' ? showcaseForest.getTotalCount() : worldEngine.forest.getTotalCount(),
    nb3TexturesActive: isUsingNB3Textures(),
    walkMode: fpController.isActive(),
    fpsBlaster: fpsSandbox.isEnabled(),
  }),
};

// ---------- Botanical Lab UI Wiring ----------
function updateStatsDOM() {
  if (activeMode === 'world' || activeMode === 'showcase') {
    const tris = renderer.info.render.triangles;
    elStatTris.textContent = tris >= 1000 ? `${(tris / 1000).toFixed(1)}k` : String(tris);
    elStatLeaves.textContent = String(
      activeMode === 'showcase' ? showcaseForest.getTotalCount() : worldEngine.forest.getTotalCount()
    );
  } else if (activeMode === 'arch') {
    const tris = renderer.info.render.triangles;
    elStatTris.textContent = tris >= 1000 ? `${(tris / 1000).toFixed(1)}k` : String(tris);
    elStatLeaves.textContent = String(archParams.stories);
  } else {
    elStatTris.textContent = lastTriCount >= 1000 ? `${(lastTriCount / 1000).toFixed(1)}k` : String(lastTriCount);
    elStatLeaves.textContent = String(skeletonOnly ? 0 : lastLeafCount);
  }
  elSeedDisplay.textContent = `SEED ${params.seed}`;
}

function renderPresetButtons() {
  elPresetList.innerHTML = '';
  for (const [key, preset] of Object.entries(PRESETS)) {
    const btn = document.createElement('button');
    btn.className = `preset-btn${key === activePresetKey ? ' active' : ''}`;
    btn.innerHTML = `<span class="p-name">${preset.name}</span><span class="p-cat">${preset.category}</span>`;
    btn.addEventListener('click', () => {
      activePresetKey = key;
      params = { ...preset, useNB3Photo: isUsingNB3Textures() };
      syncControlsFromParams();
      rebuildPlant();
      framePlantForPreset();
      renderPresetButtons();
    });
    elPresetList.appendChild(btn);
  }
}

const SLIDER_KEYS = [
  'trunkHeight', 'trunkRadius', 'stemCount', 'rootFlare', 'gnarliness',
  'branchLevels', 'branchDensity', 'branchStart', 'branchAngle', 'droop', 'phototropism',
  'leafDensity', 'leafSize', 'leafColorVariation', 'translucency', 'normalBlend',
  'windStrength', 'sunElevation', 'sunAzimuth',
];
const SHADER_ONLY_KEYS = new Set(['translucency', 'normalBlend', 'windStrength', 'sunElevation', 'sunAzimuth']);
const SELECT_KEYS = ['plantType', 'barkStyle', 'crownShape', 'leafStyle'];
const COLOR_KEYS = ['leafColor', 'leafTipColor', 'blossomColor'];

function formatVal(key, val) {
  if (key === 'branchAngle' || key === 'sunElevation' || key === 'sunAzimuth') return `${Math.round(val)}°`;
  if (Number.isInteger(Number(val)) && ['stemCount', 'branchLevels', 'branchDensity', 'leafDensity'].includes(key)) {
    return String(Math.round(val));
  }
  return Number(val).toFixed(2);
}

function syncControlsFromParams() {
  for (const key of SLIDER_KEYS) {
    const input = document.getElementById(`ctrl-${key}`);
    const out = document.getElementById(`val-${key}`);
    if (input) input.value = params[key];
    if (out) out.textContent = formatVal(key, params[key]);
  }
  for (const key of SELECT_KEYS) {
    const sel = document.getElementById(`ctrl-${key}`);
    if (sel) sel.value = params[key];
  }
  for (const key of COLOR_KEYS) {
    const col = document.getElementById(`ctrl-${key}`);
    if (col) col.value = params[key];
  }
  const elBlossoms = document.getElementById('ctrl-blossoms');
  if (elBlossoms) elBlossoms.checked = Boolean(params.blossoms);
  elSeedDisplay.textContent = `SEED ${params.seed}`;
}

let rebuildTimeout = null;
function scheduleRebuild() {
  clearTimeout(rebuildTimeout);
  rebuildTimeout = setTimeout(() => rebuildPlant(), 35);
}

for (const key of SLIDER_KEYS) {
  const input = document.getElementById(`ctrl-${key}`);
  const out = document.getElementById(`val-${key}`);
  if (!input) continue;
  input.addEventListener('input', () => {
    const num = Number(input.value);
    params[key] = num;
    if (out) out.textContent = formatVal(key, num);
    if (SHADER_ONLY_KEYS.has(key)) {
      updateShaderParams();
      if (key === 'sunElevation' || key === 'sunAzimuth') updateSunAndSky();
    } else {
      scheduleRebuild();
    }
  });
}

for (const key of SELECT_KEYS) {
  const sel = document.getElementById(`ctrl-${key}`);
  if (!sel) continue;
  sel.addEventListener('change', () => {
    params[key] = sel.value;
    rebuildPlant();
  });
}

for (const key of COLOR_KEYS) {
  const col = document.getElementById(`ctrl-${key}`);
  if (!col) continue;
  col.addEventListener('input', () => {
    params[key] = col.value;
    scheduleRebuild();
  });
}

document.getElementById('ctrl-nb3Photo')?.addEventListener('change', (e) => {
  setUseNB3Textures(e.target.checked);
  rebuildPlant();
  worldEngine.invalidateFoliagePrototypes();
  archForest.invalidatePrototypes();
  showcaseForest.invalidatePrototypes();
  showToast(e.target.checked ? 'NB3 Photoreal Textures ON' : 'Procedural Canvas Textures ON');
});

document.getElementById('ctrl-blossoms')?.addEventListener('change', (e) => {
  params.blossoms = e.target.checked;
  rebuildPlant();
});

document.getElementById('ctrl-ground')?.addEventListener('change', (e) => {
  if (activeMode === 'lab') groundGroup.visible = e.target.checked;
});

document.getElementById('btn-randomize')?.addEventListener('click', () => {
  params.seed = Math.floor(Math.random() * 90000) + 1000;
  elSeedDisplay.textContent = `SEED ${params.seed}`;
  rebuildPlant();
});

const btnSkeleton = document.getElementById('btn-skeleton');
btnSkeleton?.addEventListener('click', () => {
  skeletonOnly = !skeletonOnly;
  btnSkeleton.classList.toggle('active', skeletonOnly);
  if (leafMesh) leafMesh.visible = !skeletonOnly;
  updateStatsDOM();
});

document.getElementById('btn-toggle-panel')?.addEventListener('click', () => {
  elInspector.classList.add('collapsed');
  document.body.classList.add('panel-collapsed');
  elBtnOpenPanel.classList.remove('hidden');
});
elBtnOpenPanel?.addEventListener('click', () => {
  elInspector.classList.remove('collapsed');
  document.body.classList.remove('panel-collapsed');
  elBtnOpenPanel.classList.add('hidden');
});

document.getElementById('btn-copy-json')?.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(JSON.stringify(params, null, 2));
    showToast('Preset JSON copied to clipboard');
  } catch {
    showToast('Could not access clipboard');
  }
});

// Export Botanical Plant to .GLB
document.getElementById('btn-export-glb')?.addEventListener('click', () => {
  showToast('Exporting .GLB...');
  const exportGroup = new THREE.Group();
  exportGroup.name = (params.name || 'Foliage').replace(/\s+/g, '_');

  if (woodMesh) {
    const woodClone = new THREE.Mesh(
      woodMesh.geometry.clone(),
      new THREE.MeshStandardMaterial({
        map: woodMesh.material.map,
        normalMap: woodMesh.material.normalMap,
        roughness: 0.92,
        vertexColors: true,
      })
    );
    woodClone.name = 'WoodSkeleton';
    exportGroup.add(woodClone);
  }

  if (leafMesh && leafMesh.visible && leafMesh.count > 0) {
    const srcGeo = leafMesh.geometry;
    const srcPos = srcGeo.attributes.position;
    const srcNorm = srcGeo.attributes.normal;
    const srcUv = srcGeo.attributes.uv;
    const srcIdx = srcGeo.index;
    const vPerInst = srcPos.count;
    const count = leafMesh.count;

    const mergedPos = new Float32Array(count * vPerInst * 3);
    const mergedNorm = new Float32Array(count * vPerInst * 3);
    const mergedUv = new Float32Array(count * vPerInst * 2);
    const mergedCol = new Float32Array(count * vPerInst * 3);
    const idxPerInst = srcIdx ? srcIdx.count : vPerInst;
    const mergedIdx = new Uint32Array(count * idxPerInst);

    const mat4 = new THREE.Matrix4();
    const normMat = new THREE.Matrix3();
    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    const c = new THREE.Color();

    for (let i = 0; i < count; i++) {
      leafMesh.getMatrixAt(i, mat4);
      normMat.getNormalMatrix(mat4);
      if (leafMesh.instanceColor) leafMesh.getColorAt(i, c);
      else c.setRGB(1, 1, 1);

      const vBase = i * vPerInst;
      for (let j = 0; j < vPerInst; j++) {
        v.fromBufferAttribute(srcPos, j).applyMatrix4(mat4);
        n.fromBufferAttribute(srcNorm, j).applyMatrix3(normMat).normalize();
        const o3 = (vBase + j) * 3;
        const o2 = (vBase + j) * 2;
        mergedPos[o3] = v.x;
        mergedPos[o3 + 1] = v.y;
        mergedPos[o3 + 2] = v.z;
        mergedNorm[o3] = n.x;
        mergedNorm[o3 + 1] = n.y;
        mergedNorm[o3 + 2] = n.z;
        mergedUv[o2] = srcUv.getX(j);
        mergedUv[o2 + 1] = srcUv.getY(j);
        mergedCol[o3] = c.r;
        mergedCol[o3 + 1] = c.g;
        mergedCol[o3 + 2] = c.b;
      }

      if (srcIdx) {
        const iBase = i * idxPerInst;
        for (let k = 0; k < idxPerInst; k++) {
          mergedIdx[iBase + k] = vBase + srcIdx.getX(k);
        }
      }
    }

    const bakedGeo = new THREE.BufferGeometry();
    bakedGeo.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
    bakedGeo.setAttribute('normal', new THREE.BufferAttribute(mergedNorm, 3));
    bakedGeo.setAttribute('uv', new THREE.BufferAttribute(mergedUv, 2));
    bakedGeo.setAttribute('color', new THREE.BufferAttribute(mergedCol, 3));
    bakedGeo.setIndex(new THREE.BufferAttribute(mergedIdx, 1));

    const leafClone = new THREE.Mesh(
      bakedGeo,
      new THREE.MeshStandardMaterial({
        map: leafMesh.material.map,
        normalMap: leafMesh.material.normalMap,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        roughness: 0.68,
        vertexColors: true,
      })
    );
    leafClone.name = 'FoliageCanopy';
    exportGroup.add(leafClone);
  }

  const exporter = new GLTFExporter();
  exporter.parse(
    exportGroup,
    (binary) => {
      const blob = new Blob([binary], { type: 'model/gltf-binary' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${exportGroup.name.toLowerCase()}_seed${params.seed}.glb`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`Exported ${a.download}`);
    },
    (err) => {
      console.error(err);
      showToast('Export failed — see console');
    },
    { binary: true }
  );
});

// ---------- Resize & Animation Loop ----------
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

let frameCount = 0;
let lastFpsTime = performance.now();
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;
  sharedUniforms.uTime.value = elapsed;

  if (fpController.isActive()) {
    fpController.update(dt);
    fpsSandbox.update(dt, true);
  } else {
    if (camLerpFrames > 0) {
      controls.target.lerp(camTargetGoal, 0.12);
      camera.position.lerp(camPosGoal, 0.12);
      camLerpFrames--;
    }
    controls.update();
    if (activeMode === 'arch' && currentBuilding) {
      currentBuilding.updateDoor(dt, null);
    }
  }

  if (activeMode === 'world') {
    worldEngine.update(camera);
  } else if (activeMode === 'arch') {
    archForest.updateLODs(camera);
  } else if (activeMode === 'showcase') {
    showcaseForest.updateLODs(camera);
  }

  // Gentle drift for sunlit dust motes / night fireflies
  const mp = moteGeo.attributes.position;
  for (let i = 0; i < moteCount; i++) {
    const ph = motePhase[i];
    mp.setY(i, mp.getY(i) + Math.sin(elapsed * 0.9 + ph) * 0.004);
    mp.setX(i, mp.getX(i) + Math.cos(elapsed * 0.5 + ph) * 0.005);
  }
  mp.needsUpdate = true;

  if (activePerfKey === 'turbo') {
    renderer.render(scene, camera);
  } else {
    composer.render();
  }

  frameCount++;
  const now = performance.now();
  if (now - lastFpsTime >= 500) {
    currentFps = Math.round((frameCount * 1000) / (now - lastFpsTime));
    elStatFps.textContent = String(currentFps);
    elStatCalls.textContent = String(renderer.info.render.calls);
    if (activeMode !== 'lab') updateStatsDOM();
    frameCount = 0;
    lastFpsTime = now;
  }
}

// ---------- Boot ----------
renderPresetButtons();
renderArchPresetButtons();
syncControlsFromParams();
syncArchControls();
rebuildPlant();
// Boot into dramatic golden-afternoon Showcase Grid so shadows, bloom, and volumetric clouds pop immediately!
params.sunElevation = 21;
params.sunAzimuth = 58;
setMode('showcase');
animate();

// Upgrade smoothly to NB3 photoreal botanical & architectural scans once decoded
Promise.all([preloadNB3Textures(), preloadArchNB3Textures()]).then(([foliageCount]) => {
  if (foliageCount > 0) {
    rebuildPlant();
    worldEngine.invalidateFoliagePrototypes();
    archForest.invalidatePrototypes();
    showcaseForest.invalidatePrototypes();
    showToast(`Loaded NB3 photoreal botanical & architectural textures`);
  }
});
