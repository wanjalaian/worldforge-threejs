import * as THREE from 'three';

// Shared shader uniforms updated every frame
export function createSharedUniforms() {
  return {
    uTime: { value: 0 },
    uWindStrength: { value: 0.45 },
    uWindDir: { value: new THREE.Vector2(0.86, 0.51) },
    uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.5).normalize() },
    uSunColor: { value: new THREE.Color('#fff1d0') },
    uTranslucency: { value: 0.65 },
    uNormalBlend: { value: 0.72 },
  };
}

// Bark PBR material with vertex wind sway matching the foliage
export function createBarkMaterial(barkTextures, sharedUniforms) {
  const mat = new THREE.MeshStandardMaterial({
    map: barkTextures.map,
    normalMap: barkTextures.normalMap,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: barkTextures.roughnessMap,
    roughness: 0.94,
    metalness: 0.0,
    vertexColors: true,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uWindStrength = sharedUniforms.uWindStrength;
    shader.uniforms.uWindDir = sharedUniforms.uWindDir;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aWindWeight;
        uniform float uTime;
        uniform float uWindStrength;
        uniform vec2 uWindDir;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // Physically-based rigid cantilever wind (NO vertical sine-wave noodle ripple!)
        vec3 treeOrigin = vec3(modelMatrix[3][0], 0.0, modelMatrix[3][2]);
        #ifdef USE_INSTANCING
          treeOrigin = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
        #endif
        float treePhase = treeOrigin.x * 0.17 + treeOrigin.z * 0.13;
        float slowGust = 0.5 + 0.35 * sin(uTime * 0.72 + treePhase)
                             + 0.15 * sin(uTime * 1.63 + treePhase * 1.9);
        float bend = pow(clamp(aWindWeight, 0.0, 1.35), 2.1) * uWindStrength * 0.11 * slowGust;
        transformed.x += uWindDir.x * bend;
        transformed.z += uWindDir.y * bend;
        transformed.y -= bend * bend * 0.18;`
      );
  };
  mat.customProgramCacheKey = () => 'foliage-bark-v1';
  return mat;
}

// Foliage PBR material with:
// 1. Dual-frequency wind sway + leaf tip flutter
// 2. Unreal/SpeedTree spherical canopy normal blending
// 3. Subsurface Scattering (SSS) backlit translucency
export function createFoliageMaterial(leafTextures, sharedUniforms) {
  const mat = new THREE.MeshStandardMaterial({
    map: leafTextures.map,
    normalMap: leafTextures.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.68,
    metalness: 0.0,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uWindStrength = sharedUniforms.uWindStrength;
    shader.uniforms.uWindDir = sharedUniforms.uWindDir;
    shader.uniforms.uSunDir = sharedUniforms.uSunDir;
    shader.uniforms.uSunColor = sharedUniforms.uSunColor;
    shader.uniforms.uTranslucency = sharedUniforms.uTranslucency;
    shader.uniforms.uNormalBlend = sharedUniforms.uNormalBlend;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 aCanopyNormal;
        attribute float aInstanceWind;
        uniform float uTime;
        uniform float uWindStrength;
        uniform vec2 uWindDir;
        uniform float uNormalBlend;
        varying vec3 vWorldPos;`
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        // Blend flat leaf card normal toward smooth spherical canopy normal (Unreal/SpeedTree technique)
        vec3 localCanopyN = normalize(aCanopyNormal);
        #ifdef USE_INSTANCING
          mat3 invInst = mat3(instanceMatrix);
          // Transform world-space canopy normal into instance local space approximately via transpose
          vec3 instCanopyN = normalize(vec3(
            dot(invInst[0], localCanopyN),
            dot(invInst[1], localCanopyN),
            dot(invInst[2], localCanopyN)
          ));
          objectNormal = normalize(mix(objectNormal, instCanopyN, uNormalBlend));
        #else
          objectNormal = normalize(mix(objectNormal, localCanopyN, uNormalBlend));
        #endif`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 instOrigin = vec3(modelMatrix[3][0], 0.0, modelMatrix[3][2]);
        #ifdef USE_INSTANCING
          vec3 instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          instOrigin = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
        #else
          vec3 instPos = vec3(0.0);
        #endif
        // Coherent cantilever branch sway matching bark shader (zero vertical wave!)
        float treePhase = instOrigin.x * 0.17 + instOrigin.z * 0.13;
        float slowGust = 0.5 + 0.35 * sin(uTime * 0.72 + treePhase)
                             + 0.15 * sin(uTime * 1.63 + treePhase * 1.9);
        float primarySway = pow(clamp(aInstanceWind, 0.0, 1.35), 2.1) * uWindStrength * 0.11 * slowGust;

        // Subtle, crisp leaf-tip rustle (local high-frequency shimmer, not waving sheets)
        float leafSeed = fract(sin(dot(instPos.xz + position.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
        float rustle = sin(uTime * 4.6 + leafSeed) * 0.65 + sin(uTime * 7.9 + leafSeed * 1.7) * 0.35;
        float flutter = rustle * 0.016 * uWindStrength * (0.35 + 0.65 * slowGust) * uv.y;
        transformed.x += flutter;
        transformed.z += flutter * 0.75;
        transformed.y += sin(uTime * 5.8 + leafSeed) * 0.008 * uWindStrength * uv.y;`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        mvPosition.x += uWindDir.x * primarySway;
        mvPosition.z += uWindDir.y * primarySway;
        mvPosition.y -= primarySway * primarySway * 0.18;
        vec4 worldPos4 = modelMatrix * mvPosition;
        vWorldPos = worldPos4.xyz;
        mvPosition = viewMatrix * worldPos4;
        gl_Position = projectionMatrix * mvPosition;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uTranslucency;
        varying vec3 vWorldPos;`
      )
      .replace(
        '#include <dithering_fragment>',
        `// Subsurface scattering / backlit leaf translucency
        vec3 viewDirW = normalize(cameraPosition - vWorldPos);
        float backLight = pow(clamp(dot(viewDirW, -uSunDir), 0.0, 1.0), 3.0);
        float wrapRim = clamp(dot(vNormal, normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz)) * 0.5 + 0.5, 0.0, 1.0);
        vec3 sssTint = diffuseColor.rgb * uSunColor * (backLight * 1.15 + wrapRim * 0.16) * uTranslucency;
        gl_FragColor.rgb += sssTint;
        #include <dithering_fragment>`
      );
  };
  mat.customProgramCacheKey = () => 'foliage-leaf-sss-v1';
  return mat;
}

// Alpha-tested depth material so dappled sunlight leaf shadows match the real leaf silhouettes & wind!
export function createFoliageDepthMaterial(leafTextures, sharedUniforms) {
  const mat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: leafTextures.map,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uWindStrength = sharedUniforms.uWindStrength;
    shader.uniforms.uWindDir = sharedUniforms.uWindDir;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aInstanceWind;
        uniform float uTime;
        uniform float uWindStrength;
        uniform vec2 uWindDir;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 instOrigin = vec3(modelMatrix[3][0], 0.0, modelMatrix[3][2]);
        #ifdef USE_INSTANCING
          instOrigin = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
        #endif
        float treePhase = instOrigin.x * 0.17 + instOrigin.z * 0.13;
        float slowGust = 0.5 + 0.35 * sin(uTime * 0.72 + treePhase)
                             + 0.15 * sin(uTime * 1.63 + treePhase * 1.9);
        float primarySway = pow(clamp(aInstanceWind, 0.0, 1.35), 2.1) * uWindStrength * 0.11 * slowGust;`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        mvPosition.x += uWindDir.x * primarySway;
        mvPosition.z += uWindDir.y * primarySway;
        mvPosition.y -= primarySway * primarySway * 0.18;
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`
      );
  };
  mat.customProgramCacheKey = () => 'foliage-depth-v1';
  return mat;
}

