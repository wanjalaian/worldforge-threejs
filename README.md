# WORLDFORGE — Procedural Botanicals, Enterable Architecture & Real-World City Engine (Three.js)

An ultra-optimized, agent-friendly 3D world-building studio in pure **Three.js + Vite**, built to run smoothly even on mid-tier Intel MacBook GPUs (AMD Radeon Pro 555X).

## Features

- **Realistic Procedural Foliage (`src/foliageGenerator.js`, `src/textures.js`, `src/shaders.js`)**
  - 7 botanical species: *English Oak, Scots Pine, Japanese Maple, Silver Birch, Weeping Willow, Flowering Bush, Forest Fern*.
  - Fluted root flare, golden-angle phyllotaxis branching, 5-plane deeply arched 3D sprig clusters, photoreal NB3 botanical & bark scans, spherical canopy normal blending, backlit subsurface scattering (SSS), rigid cantilever wind, and dappled alpha-tested shadows.
  - 3-tier species instancing (`LOD0` / `LOD1` 3D meshes + single 2-triangle cylindrical `LOD2` horizon impostors).
- **Enterable Multi-Story Architecture (`src/buildingGenerator.js`, `src/archTextures.js`)**
  - 5 styles (*Modern Glass Loft, Brick Brownstone, Kyoto Pavilion, Sunlit Villa, Forest Cabin*) with parametric stories, width/depth, wall materials, and 4 roof types (*Flat Parapet with walkable rooftop access, Gabled, Hipped, Pagoda*).
  - Real see-through window cutouts, auto-opening hinged front doors, coherent furnished interiors, walkable staircases with floor cutouts, and destructible interior props & glass windows.
- **First-Person Walk-Through & FPS Sandbox (`src/firstPersonController.js`, `src/fpsSandbox.js`)**
  - **Showcase Grid**: All 7 botanical species + all 5 enterable buildings arranged along a walkable limestone promenade.
  - Press **`F`** to walk (`WASD`, `Shift` sprint, `Space` jump, `E` doors), **`G`** to arm the sculpted MK18-style carbine (**Left-Click** shoot with brass shell ejection & reciprocating bolt, **Right-Click** ADS holographic sight, **`I`** weapon inspect), and **`N`** to cycle **Day → Sunset → Night** (twinkling stars, moonlight, glowing interior lights & fireflies).
- **Real-World OSM City Builder & Agent World API (`src/osmWorldBuilder.js`, `src/worldEngine.js`)**
  - Search any real place on Earth via OpenStreetMap (Nominatim + Overpass API) to generate extruded buildings, roads, parks, water, and realistic instanced trees.
  - Interactive Biome & Building Painter + declarative `window.WORLD_API` & JSON World Spec drawer for AI agents.
  - Export any sculpted tree or enterable building directly to **`.GLB`**.
- **Cinematic Post-Processing & Astryx-Inspired Spatial HUD (`index.html`, `src/style.css`, `src/main.js`)**
  - Volumetric cloud & Rayleigh/Mie skybox, PMREM IBL reflections, `UnrealBloomPass`, filmic split-tone color grading, and GPU optimization profiles (`555X Balanced`, `Ultra Visuals`, `Max FPS`).

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:5178` in your browser.
