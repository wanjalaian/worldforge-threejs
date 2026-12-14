import * as THREE from 'three';
import { ForestBatchRenderer } from './optimizer.js';
import {
  FEATURED_LOCATIONS,
  geocodeLocation,
  fetchOSMWorld,
  buildRealWorldScene,
  getFacadeTexture,
} from './osmWorldBuilder.js';
import { PRESETS } from './presets.js';

// Agent-friendly World & City Builder + Interactive Painter
export class WorldEngine {
  constructor({ scene, renderer, camera, sharedUniforms, onStatus, onStatsChange }) {
    this.scene = scene;
    this.renderer = renderer;
    this.camera = camera;
    this.sharedUniforms = sharedUniforms;
    this.onStatus = onStatus || (() => {});
    this.onStatsChange = onStatsChange || (() => {});

    this.root = new THREE.Group();
    this.root.name = 'WorldBuilderRoot';
    this.root.visible = false;
    scene.add(this.root);

    // Wide terrain base for city/forest worlds
    const worldGroundGeo = new THREE.CircleGeometry(240, 64);
    worldGroundGeo.rotateX(-Math.PI * 0.5);
    const worldGroundMat = new THREE.MeshStandardMaterial({
      color: '#3a4a36',
      roughness: 0.96,
      metalness: 0.0,
    });
    this.worldGround = new THREE.Mesh(worldGroundGeo, worldGroundMat);
    this.worldGround.name = 'WorldTerrainBase';
    this.worldGround.receiveShadow = true;
    this.root.add(this.worldGround);

    // Batched multi-species 3-tier LOD forest renderer
    this.forest = new ForestBatchRenderer(renderer, sharedUniforms);
    this.root.add(this.forest.group);

    // OSM city meshes & user-painted buildings
    this.cityGroup = null;
    this.paintedBuildingsGroup = new THREE.Group();
    this.paintedBuildingsGroup.name = 'PaintedBuildings';
    this.root.add(this.paintedBuildingsGroup);
    this.paintedBuildings = [];

    // Interactive brush ring cursor
    const ringGeo = new THREE.RingGeometry(0.92, 1.0, 40);
    ringGeo.rotateX(-Math.PI * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#76e08c',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.brushCursor = new THREE.Mesh(ringGeo, ringMat);
    this.brushCursor.position.y = 0.14;
    this.brushCursor.visible = false;
    this.root.add(this.brushCursor);

    this.currentLocation = null;
    this.lastCityStats = { buildings: 0, trees: 0, source: 'none' };
  }

  setVisible(visible) {
    this.root.visible = visible;
    if (!visible) this.brushCursor.visible = false;
  }

  setProfile(profileKey) {
    this.forest.setProfile(profileKey);
  }

  invalidateFoliagePrototypes() {
    this.forest.invalidatePrototypes();
  }

  clearCity() {
    if (this.cityGroup) {
      this.root.remove(this.cityGroup);
      this.cityGroup.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) obj.material.dispose();
      });
      this.cityGroup = null;
    }
    this.clearPaintedBuildings();
    this.forest.clear();
    this.lastCityStats = { buildings: 0, trees: 0, source: 'none' };
  }

  clearPaintedBuildings() {
    while (this.paintedBuildingsGroup.children.length > 0) {
      const m = this.paintedBuildingsGroup.children[0];
      this.paintedBuildingsGroup.remove(m);
      if (m.geometry) m.geometry.dispose();
      if (m.material) m.material.dispose();
    }
    this.paintedBuildings = [];
  }

  async loadLocation(queryOrPreset) {
    let lat, lon, label, biome = 'temperate';
    if (typeof queryOrPreset === 'string') {
      const preset = FEATURED_LOCATIONS.find(
        (l) => l.id === queryOrPreset || l.label.toLowerCase() === queryOrPreset.toLowerCase()
      );
      if (preset) {
        ({ lat, lon, label, biome } = preset);
      } else {
        this.onStatus(`Searching "${queryOrPreset}"...`);
        const geo = await geocodeLocation(queryOrPreset);
        lat = geo.lat;
        lon = geo.lon;
        label = geo.label;
      }
    } else {
      ({ lat, lon, label = `${lat.toFixed(3)}, ${lon.toFixed(3)}`, biome = 'temperate' } = queryOrPreset);
    }

    this.onStatus(`Fetching real OSM map for ${label}...`);
    const osm = await fetchOSMWorld(lat, lon, 210);

    this.clearCity();
    this.currentLocation = { lat, lon, label, biome };

    const built = buildRealWorldScene(osm, lat, lon, biome);
    this.cityGroup = built.cityGroup;
    this.root.add(this.cityGroup);

    for (const sp of built.foliageSpawns) {
      this.forest.addInstance(sp);
    }
    this.forest.rebuildAllMeshes();
    this.lastCityStats = built.stats;

    const srcNote = built.stats.source === 'osm' ? 'Live OSM' : 'Procedural City Fallback';
    this.onStatus(`${label} loaded (${built.stats.buildings} buildings · ${built.stats.trees} plants · ${srcNote})`);
    this.onStatsChange();
    return { location: this.currentLocation, stats: built.stats };
  }

  // Spawn a single procedural building at (x, z)
  spawnBuilding({ x = 0, z = 0, width = 12, depth = 12, height = 18, color = '#cfd4da' } = {}) {
    const geo = new THREE.BoxGeometry(width, height, depth);
    // Scale wall UVs to architectural floor scale (~12m per tile)
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * (width / 12), uv.getY(i) * (height / 12));
    }
    const mat = new THREE.MeshStandardMaterial({
      map: getFacadeTexture(),
      color,
      roughness: 0.72,
      metalness: 0.14,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, height * 0.5, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.paintedBuildingsGroup.add(mesh);

    const rec = { x, z, width, depth, height, color, mesh };
    this.paintedBuildings.push(rec);
    this.onStatsChange();
    return rec;
  }

  // Scatter a natural biome cluster of trees/bushes/ferns
  scatterBiome({ species = 'englishOak', x = 0, z = 0, radius = 14, count = 6, scaleMin = 0.75, scaleMax = 1.25 } = {}) {
    const list = Array.isArray(species) ? species : [species];
    for (let i = 0; i < count; i++) {
      const r = Math.sqrt(Math.random()) * radius;
      const a = Math.random() * Math.PI * 2;
      const sp = list[Math.floor(Math.random() * list.length)];
      this.forest.addInstance({
        species: sp,
        x: x + Math.cos(a) * r,
        y: 0,
        z: z + Math.sin(a) * r,
        scale: scaleMin + Math.random() * (scaleMax - scaleMin),
        rotY: Math.random() * Math.PI * 2,
      });
    }
    this.forest.rebuildAllMeshes();
    this.onStatsChange();
  }

  eraseAt(x, z, radius = 12) {
    const removedTrees = this.forest.removeNear(x, z, radius);
    const r2 = radius * radius;
    let removedB = 0;
    this.paintedBuildings = this.paintedBuildings.filter((b) => {
      const dx = b.x - x;
      const dz = b.z - z;
      if (dx * dx + dz * dz <= r2) {
        this.paintedBuildingsGroup.remove(b.mesh);
        b.mesh.geometry.dispose();
        b.mesh.material.dispose();
        removedB++;
        return false;
      }
      return true;
    });
    if (removedTrees > 0) this.forest.rebuildAllMeshes();
    if (removedTrees > 0 || removedB > 0) this.onStatsChange();
    return { removedTrees, removedBuildings: removedB };
  }

  // Declarative Agent World Spec: load a full world from JSON!
  async applyWorldSpec(spec) {
    if (!spec || typeof spec !== 'object') throw new Error('Invalid WorldSpec JSON');

    if (spec.location) {
      await this.loadLocation(spec.location);
    } else if (spec.clear !== false) {
      this.clearCity();
    }

    if (Array.isArray(spec.biomes)) {
      for (const b of spec.biomes) this.scatterBiome(b);
    }

    if (Array.isArray(spec.foliage)) {
      for (const f of spec.foliage) this.forest.addInstance(f);
      this.forest.rebuildAllMeshes();
    }

    if (Array.isArray(spec.buildings)) {
      for (const b of spec.buildings) this.spawnBuilding(b);
    }

    this.onStatsChange();
    return this.exportWorldSpec();
  }

  exportWorldSpec() {
    return {
      version: '2.0',
      location: this.currentLocation,
      foliage: this.forest.instances.map(({ species, x, y, z, scale, rotY }) => ({
        species,
        x: Number(x.toFixed(2)),
        y: Number(y.toFixed(2)),
        z: Number(z.toFixed(2)),
        scale: Number(scale.toFixed(2)),
        rotY: Number(rotY.toFixed(2)),
      })),
      buildings: this.paintedBuildings.map(({ x, z, width, depth, height, color }) => ({
        x: Number(x.toFixed(2)),
        z: Number(z.toFixed(2)),
        width: Number(width.toFixed(1)),
        depth: Number(depth.toFixed(1)),
        height: Number(height.toFixed(1)),
        color,
      })),
    };
  }

  getAgentSchema() {
    return {
      description: 'Declarative JSON World Spec for Foliage & World Studio 2.0 (Three.js)',
      availableSpecies: Object.keys(PRESETS),
      featuredLocations: FEATURED_LOCATIONS.map((l) => l.label),
      exampleSpec: {
        location: 'Central Park, NY',
        biomes: [
          { species: ['japaneseMaple', 'floweringBush'], x: 0, z: 0, radius: 18, count: 14 },
        ],
        buildings: [
          { x: 35, z: -25, width: 14, depth: 14, height: 28, color: '#cfd6de' },
        ],
      },
      methods: [
        'WORLD_API.setMode("world" | "lab")',
        'WORLD_API.loadLocation("Shibuya, Tokyo" | { lat, lon, label })',
        'WORLD_API.applyWorldSpec(jsonSpec)',
        'WORLD_API.exportWorldSpec()',
        'WORLD_API.scatterBiome({ species, x, z, radius, count })',
        'WORLD_API.spawnFoliage({ species, x, z, scale })',
        'WORLD_API.spawnBuilding({ x, z, width, depth, height })',
        'WORLD_API.setPerfProfile("balanced555x" | "ultra" | "turbo")',
        'WORLD_API.getPerformanceReport()',
      ],
    };
  }

  update(camera) {
    if (!this.root.visible) return;
    this.forest.updateLODs(camera);
  }
}
