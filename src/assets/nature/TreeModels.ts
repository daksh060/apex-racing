import * as T from 'three';
import { bakeVertexAO, loftAlongSpline, mergeGeometriesSafe } from '../GeometryUtils';
import type { FoliageTextureKind, FoliageTextureLibrary, FoliageTextureSet } from './FoliageTextures';

export const TREE_SPECIES = ['italian-cypress', 'alpine-pine', 'umbrella-pine', 'olive-oak', 'coastal-palm'] as const;
export type TreeSpecies = typeof TREE_SPECIES[number];
export interface TreeSpeciesInfo {
  readonly species: TreeSpecies;
  readonly height: number;
  readonly crownRadius: number;
  readonly trunkRadius: number;
  readonly canopy: FoliageTextureKind;
  readonly bark: FoliageTextureKind;
  readonly baseBranches: number;
  readonly canopyShape: 'flame' | 'tiered' | 'parasol' | 'airy' | 'fronds';
}

export const TREE_INFO: Readonly<Record<TreeSpecies, TreeSpeciesInfo>> = {
  'italian-cypress': { species: 'italian-cypress', height: 17, crownRadius: 2.15, trunkRadius: 0.42,
    canopy: 'cypress-spray', bark: 'bark-olive', baseBranches: 46, canopyShape: 'flame' },
  'alpine-pine': { species: 'alpine-pine', height: 19, crownRadius: 6.3, trunkRadius: 0.58,
    canopy: 'pine-bough', bark: 'bark-pine', baseBranches: 64, canopyShape: 'tiered' },
  'umbrella-pine': { species: 'umbrella-pine', height: 13.5, crownRadius: 8.4, trunkRadius: 0.68,
    canopy: 'pine-bough', bark: 'bark-pine', baseBranches: 48, canopyShape: 'parasol' },
  'olive-oak': { species: 'olive-oak', height: 8, crownRadius: 6.4, trunkRadius: 0.74,
    canopy: 'olive-cluster', bark: 'bark-olive', baseBranches: 40, canopyShape: 'airy' },
  'coastal-palm': { species: 'coastal-palm', height: 12.5, crownRadius: 5.2, trunkRadius: 0.48,
    canopy: 'palm-frond', bark: 'bark-palm', baseBranches: 16, canopyShape: 'fronds' },
};

const FOLIAGE_TINT: Readonly<Record<FoliageTextureKind, number>> = {
  'bark-pine': 0xffffff, 'bark-olive': 0xffffff, 'bark-palm': 0xffffff,
  'pine-bough': 0x4e7049, 'cypress-spray': 0x426743, 'olive-cluster': 0x78804c,
  'palm-frond': 0x478252, 'grass-cluster': 0x78904b, poppy: 0xffffff,
  lavender: 0xffffff, daisy: 0xffffff,
};

export interface TreeLevelGeometry { readonly bark: T.BufferGeometry; readonly foliage: T.BufferGeometry }
export interface FoliageMaterialUniforms {
  readonly uWindTime: { value: number };
  readonly uWindStrength: { value: number };
  readonly uWetness: { value: number };
  readonly uCloudShadow: { value: number };
  readonly uLeafBacklight: { value: number };
  readonly uLeafSunDirection: { value: T.Vector3 };
  readonly uSnowAmount: { value: number };
  readonly uFadeInStart: { value: number };
  readonly uFadeInEnd: { value: number };
  readonly uFadeOutStart: { value: number };
  readonly uFadeOutEnd: { value: number };
}
export interface TreeAsset {
  readonly species: TreeSpecies;
  readonly lod: T.LOD;
  readonly levels: readonly TreeLevelGeometry[];
  readonly barkMaterial: T.MeshStandardMaterial;
  readonly foliageMaterials: readonly T.MeshStandardMaterial[];
  dispose(): void;
}

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));
const smooth = (value: number, a: number, b: number): number => {
  const t = clamp01((value - a) / (b - a)); return t * t * (3 - 2 * t);
};

function trunkCurve(info: TreeSpeciesInfo): T.CatmullRomCurve3 {
  const h = info.height;
  if (info.species === 'coastal-palm') return new T.CatmullRomCurve3([
    new T.Vector3(0, 0, 0), new T.Vector3(0.15, h * 0.3, 0.04),
    new T.Vector3(0.75, h * 0.65, -0.05), new T.Vector3(1.45, h * 0.94, 0.02),
  ], false, 'centripetal');
  if (info.species === 'olive-oak') return new T.CatmullRomCurve3([
    new T.Vector3(-0.08, 0, 0), new T.Vector3(-0.2, h * 0.31, 0.08),
    new T.Vector3(0.2, h * 0.63, -0.07), new T.Vector3(0, h, 0),
  ], false, 'centripetal');
  return new T.CatmullRomCurve3([
    new T.Vector3(0, 0, 0), new T.Vector3(0.035, h * 0.29, 0),
    new T.Vector3(-0.025, h * 0.66, 0.035), new T.Vector3(0, h, 0),
  ], false, 'centripetal');
}

function createBarkGeometry(info: TreeSpeciesInfo, lod: number, seed: number): T.BufferGeometry {
  const curve = trunkCurve(info);
  const radial = lod === 0 ? 10 : lod === 1 ? 7 : 5;
  const trunk = loftAlongSpline(curve, (u, theta) => {
    const taper = Math.pow(1 - u * 0.87, 0.76);
    const rootFlare = info.species === 'olive-oak' ? 1 + 1.7 * Math.exp(-u * 11) : 1 + 0.55 * Math.exp(-u * 12);
    const palmRing = info.species === 'coastal-palm' ? 1 + 0.045 * Math.sin(u * 72) : 1;
    const irregular = 1 + 0.035 * Math.sin(theta * 3 + seed * 0.17) + 0.018 * Math.sin(theta * 5 + u * 31);
    const r = Math.max(info.trunkRadius * 0.16, info.trunkRadius * taper * rootFlare * palmRing * irregular);
    return new T.Vector2(Math.cos(theta) * r, Math.sin(theta) * r);
  }, lod === 0 ? 30 : lod === 1 ? 16 : 9, radial);

  const branches: T.BufferGeometry[] = [trunk];
  const fraction = lod === 0 ? 1 : lod === 1 ? 0.55 : 0.34;
  const branchCount = Math.max(info.canopyShape === 'fronds' ? 5 : 7, Math.round(info.baseBranches * fraction));
  const tierCount = info.canopyShape === 'tiered' ? (lod === 0 ? 9 : lod === 1 ? 6 : 4) : 1;
  const radialSegments = lod === 0 ? 6 : 5;

  for (let i = 0; i < branchCount; i++) {
    const angle = i * 2.399963229728653 + seed * 0.013;
    let y: number, reach: number, droop: number, lift: number;
    if (info.canopyShape === 'tiered') {
      const tier = i % tierCount, within = Math.floor(i / tierCount) / Math.ceil(branchCount / tierCount);
      y = info.height * (0.17 + tier / Math.max(1, tierCount - 1) * 0.61);
      y+=Math.sin(i*43.29)*.53;
      reach = info.crownRadius * (.83-.71*tier/(tierCount-1)) * (.85+within*.16+.14*Math.cos(i*2.31));
      droop = reach * (0.3 + tier / tierCount * 0.16); lift = reach * 0.14;
    } else if (info.canopyShape === 'flame') {
      const h = (i + 0.5) / branchCount;
      y = info.height * (0.18 + h * 0.74); reach = info.crownRadius * (0.24 + h * 0.78) * (0.72 + 0.24 * Math.sin(angle * 2));
      droop = reach * 0.04; lift = reach * 0.28;
    } else if (info.canopyShape === 'parasol') {
      y = info.height * (0.62 + ((i % 5) / 5) * 0.28);
      reach = info.crownRadius * (0.56 + 0.44 * ((i % 7) / 7)); droop = reach * 0.3; lift = reach * 0.14;
    } else if (info.canopyShape === 'airy') {
      y = info.height * (0.39 + ((i * 7) % branchCount) / branchCount * 0.5);
      reach = info.crownRadius * (0.46 + 0.46 * (0.5 + 0.5 * Math.sin(angle * 1.71)));
      droop = reach * (0.05 + 0.11 * ((i % 4) / 4)); lift = reach * 0.12;
    } else {
      y = info.height * (0.82 + (i % 3) * 0.025);
      reach = info.crownRadius * (0.76 + ((i * 3) % 7) * 0.045); droop = reach * 0.46; lift = reach * 0.38;
    }

    const root = new T.Vector3(0, y, 0);
    const middle = new T.Vector3(Math.cos(angle) * reach * 0.48, y + lift * 0.62 - droop * 0.19, Math.sin(angle) * reach * 0.48);
    const tip = new T.Vector3(Math.cos(angle) * reach, y + lift - droop, Math.sin(angle) * reach);
    const branchCurve = new T.CatmullRomCurve3([root, middle, tip], false, 'centripetal');
    const rootRadius = info.species === 'coastal-palm' ? 0.13 : info.species === 'olive-oak' ? 0.14 : 0.105;
    branches.push(loftAlongSpline(branchCurve, (u, theta) => {
      const r = rootRadius * Math.pow(Math.max(0.005, 1 - u), 1.1) + 0.008;
      return new T.Vector2(Math.cos(theta) * r, Math.sin(theta) * r);
    }, lod === 0 ? 8 : lod === 1 ? 5 : 3, radialSegments));
  }

  const merged = mergeGeometriesSafe(branches);
  for (const branch of branches) branch.dispose();
  bakeVertexAO(merged, 'base-contact');
  return merged;
}

function createFoliageGeometry(info: TreeSpeciesInfo, lod: number, seed: number): T.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], colors: number[] = [], wind: number[] = [], snow: number[] = [], indices: number[] = [];
  const curve = trunkCurve(info);
  const branchCount = Math.max(7, Math.round(info.baseBranches * (lod === 0 ? 1 : lod === 1 ? 0.55 : 0.34)));
  const tierCount = info.canopyShape === 'tiered' ? (lod === 0 ? 9 : lod === 1 ? 6 : 4) : 1;
  const cardsPerBranch = lod === 0 ? (info.canopyShape === 'fronds' ? 17 : info.canopyShape === 'tiered' ? 8 : 6) : lod === 1 ? 4 : 3;
  const centerX = info.species === 'coastal-palm' ? 0.45 : 0;
  const up = new T.Vector3(0, 1, 0), radial = new T.Vector3(), axis = new T.Vector3(), facing = new T.Vector3();

  const appendCard = (center: T.Vector3, along: T.Vector3, normal: T.Vector3, length: number, width: number, sway: number): void => {
    axis.copy(along).normalize(); facing.copy(normal).normalize();
    const side = new T.Vector3().crossVectors(facing, axis).normalize();
    if (side.lengthSq() < 1e-5) side.set(1, 0, 0);
    const base = positions.length / 3;
    const halfL = length * 0.5, halfW = width * 0.5;
    const verts = [
      center.clone().addScaledVector(axis, -halfL).addScaledVector(side, -halfW),
      center.clone().addScaledVector(axis, -halfL).addScaledVector(side, halfW),
      center.clone().addScaledVector(axis, halfL).addScaledVector(side, halfW),
      center.clone().addScaledVector(axis, halfL).addScaledVector(side, -halfW),
    ];
    const radialX = (center.x - centerX) / Math.max(info.crownRadius, 0.1);
    const radialZ = center.z / Math.max(info.crownRadius, 0.1);
    const core = Math.exp(-(radialX * radialX + radialZ * radialZ) * 4) * smooth(center.y / info.height, 0.2, 0.65);
    const shade = 0.82 + 0.18 * Math.min(1, Math.abs(radialX) + Math.abs(radialZ)) - core * 0.18;
    for (let v = 0; v < 4; v++) {
      const p = verts[v]; positions.push(p.x, p.y, p.z);
      uvs.push(v === 0 || v === 3 ? 0 : 1, v < 2 ? 0 : 1);
      colors.push(shade, shade * (0.98 + 0.02 * (v % 2)), shade * 0.96);
      wind.push(sway); snow.push(info.species === 'alpine-pine' ? smooth(center.y / info.height, 0.76, 0.98) : 0);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (let i = 0; i < branchCount; i++) {
    const angle = i * 2.399963229728653 + seed * 0.013;
    let y: number, reach: number, droop: number, lift: number;
    if (info.canopyShape === 'tiered') {
      const tier = i % tierCount, within = Math.floor(i / tierCount) / Math.ceil(branchCount / tierCount);
      y = info.height * (0.17 + tier / Math.max(1, tierCount - 1) * 0.61);
      reach = info.crownRadius * (.84-.65*tier/(tierCount-1)) * (.88+within*.16);
      droop = reach * (0.3 + tier / tierCount * 0.16); lift = reach * 0.14;
    } else if (info.canopyShape === 'flame') {
      const h = (i + 0.5) / branchCount;
      y = info.height * (0.18 + h * 0.74); reach = info.crownRadius * (0.24 + h * 0.78) * (0.72 + 0.24 * Math.sin(angle * 2));
      droop = reach * 0.04; lift = reach * 0.28;
    } else if (info.canopyShape === 'parasol') {
      y = info.height * (0.62 + ((i % 5) / 5) * 0.28);
      reach = info.crownRadius * (0.56 + 0.44 * ((i % 7) / 7)); droop = reach * 0.3; lift = reach * 0.14;
    } else if (info.canopyShape === 'airy') {
      y = info.height * (0.39 + ((i * 7) % branchCount) / branchCount * 0.5);
      reach = info.crownRadius * (0.46 + 0.46 * (0.5 + 0.5 * Math.sin(angle * 1.71)));
      droop = reach * (0.05 + 0.11 * ((i % 4) / 4)); lift = reach * 0.12;
    } else {
      y = info.height * (0.82 + (i % 3) * 0.025);
      reach = info.crownRadius * (0.76 + ((i * 3) % 7) * 0.045); droop = reach * 0.46; lift = reach * 0.38;
    }
    const start = new T.Vector3(0, y, 0);
    const mid = new T.Vector3(Math.cos(angle) * reach * 0.48, y + lift * 0.62 - droop * 0.19, Math.sin(angle) * reach * 0.48);
    const tip = new T.Vector3(Math.cos(angle) * reach, y + lift - droop, Math.sin(angle) * reach);
    const branch = new T.CatmullRomCurve3([start, mid, tip], false, 'centripetal');
    const frames = branch.computeFrenetFrames(cardsPerBranch, false);
    for (let card = 0; card < cardsPerBranch; card++) {
      const u = (card + 0.35) / cardsPerBranch;
      const point = branch.getPointAt(u);
      const tangent = branch.getTangentAt(u).normalize();
      const frameNormal = frames.normals[Math.min(cardsPerBranch, card)];
      const radialAngle = angle + (card % 3 - 1) * 0.78;
      radial.set(Math.cos(radialAngle), 0.12 + (card % 2) * 0.18, Math.sin(radialAngle)).normalize();
      facing.copy(radial);
      if (info.canopyShape === 'tiered' || info.canopyShape === 'parasol') {
        const needleCount = info.species === 'alpine-pine' ? 3 : 2;
        for (let needle = 0; needle < needleCount; needle++) {
          const spread = (needle - (needleCount - 1) * 0.5) * 0.45;
          const oriented = new T.Vector3(Math.cos(radialAngle + spread), 0.18, Math.sin(radialAngle + spread));
          const center = point.clone().addScaledVector(oriented, (needle - 1) * 0.15);
          const size=(1+.32*lod)*(.57+.43*reach/info.crownRadius)*(.95+.14*Math.cos(i*3.74+card));
          const tilt=angle+spread+.31*Math.sin(i+card*3.7);
          const facingNormal=new T.Vector3(-Math.sin(tilt),needle===1?1.7:.25+.23*Math.sin(i),Math.cos(tilt));
          appendCard(center,tangent.clone().addScaledVector(oriented,.42),facingNormal,2.7*size,3.9*size,.18+u*.72);
        }
      } else if (info.canopyShape === 'fronds') {
        const stem = curve.getPointAt(0.88);
        const along = point.clone().sub(stem).add(new T.Vector3(0, -0.24, 0));
        appendCard(point, along, frameNormal, Math.max(0.3, info.crownRadius * 0.15), 0.22, 0.65 + u * 0.35);
        if (card % 3 === 0) {
          const coconut = point.clone().addScaledVector(radial, -0.18);
          appendCard(coconut, radial, up, 0.34, 0.28, 0.35);
        }
      } else {
        const leafCount = info.species === 'olive-oak' ? 3 : 2;
        for (let leaf = 0; leaf < leafCount; leaf++) {
          const spread = (leaf - (leafCount - 1) * 0.5) * 0.6;
          const along = tangent.clone().addScaledVector(radial, 0.35 + spread * 0.3);
          appendCard(point.clone().addScaledVector(radial, spread * 0.22), along, radial,
            info.species === 'olive-oak' ? 0.55 : 0.45, info.species === 'olive-oak' ? 0.15 : 0.24, 0.38 + u * 0.62);
        }
      }
    }
  }

  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('aWind', new T.Float32BufferAttribute(wind, 1));
  geometry.setAttribute('aSnow', new T.Float32BufferAttribute(snow, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  bakeVertexAO(geometry, 'canopy-core');
  geometry.computeBoundingSphere();
  return geometry;
}

export function createTreeLevelGeometry(species: TreeSpecies, lod: 0 | 1 | 2, seed = 1): TreeLevelGeometry {
  const info = TREE_INFO[species];
  return { bark: createBarkGeometry(info, lod, seed), foliage: createFoliageGeometry(info, lod, seed) };
}

function configureFade(uniforms: FoliageMaterialUniforms, lod: 0 | 1 | 2): void {
  const inStart = lod === 0 ? -1 : lod === 1 ? 42 : 160;
  const inEnd = lod === 0 ? -1 : lod === 1 ? 62 : 190;
  const outStart = lod === 0 ? 48 : lod === 1 ? 165 : 880;
  const outEnd = lod === 0 ? 66 : lod === 1 ? 192 : 950;
  uniforms.uFadeInStart.value = inStart; uniforms.uFadeInEnd.value = inEnd;
  uniforms.uFadeOutStart.value = outStart; uniforms.uFadeOutEnd.value = outEnd;
}

export function createFoliageMaterial(
  texture: FoliageTextureSet,
  lod: 0 | 1 | 2,
  distanceFade = true,
  useTextureCards = true,
): T.MeshStandardMaterial {
  const uniforms: FoliageMaterialUniforms = {
    uWindTime: { value: 0 }, uWindStrength: { value: 1.1 }, uWetness: { value: 0 },
    uCloudShadow: { value: 1 }, uLeafBacklight: { value: 0.24 }, uLeafSunDirection: { value: new T.Vector3(0, 1, 0) },
    uSnowAmount: { value: 0 }, uFadeInStart: { value: -1 }, uFadeInEnd: { value: -1 },
    uFadeOutStart: { value: -1 }, uFadeOutEnd: { value: -1 },
  };
  if (distanceFade) configureFade(uniforms, lod);
  const material = new T.MeshStandardMaterial({ map: useTextureCards ? texture.cardAlbedo : null,
    normalMap: null, roughnessMap: null,
    color: useTextureCards ? 0xffffff : FOLIAGE_TINT[texture.kind], roughness: 0.86,
    alphaTest: useTextureCards ? 0.36 : 0, alphaToCoverage: useTextureCards,
    side: T.DoubleSide, vertexColors: true, metalness: 0, dithering: true });
  material.normalScale.set(0.62, 0.62);
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `attribute float aWind;\nattribute float aSnow;\nuniform float uWindTime;\nuniform float uWindStrength;\nvarying float vLeafWind;\nvarying float vLeafSnow;\nvarying float vFoliageDistance;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      float windPhase=uWindTime+position.x*.21+position.y*.047+position.z*.17;
      #ifdef USE_INSTANCING
        windPhase+=dot(instanceMatrix[3].xz,vec2(.17,.25));
      #endif
      transformed.x+=sin(windPhase)*uWindStrength*aWind*.34;
      transformed.z+=cos(windPhase*.73)*uWindStrength*aWind*.14;
      vLeafWind=aWind;vLeafSnow=aSnow;
    `);
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
      #include <project_vertex>
      vFoliageDistance=length(mvPosition.xyz);
    `);
    shader.fragmentShader = `uniform float uWindTime;\nuniform float uWetness;\nuniform float uCloudShadow;\nuniform float uLeafBacklight;\nuniform float uSnowAmount;\nuniform vec3 uLeafSunDirection;\nuniform float uFadeInStart,uFadeInEnd,uFadeOutStart,uFadeOutEnd;\nvarying float vLeafWind,vLeafSnow,vFoliageDistance;\nfloat foliageHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}\n` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor,.27,clamp(uWetness*.72,0.,.72));
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float fadeIn=uFadeInStart<0.?1.:smoothstep(uFadeInStart,uFadeInEnd,vFoliageDistance);
      float fadeOut=uFadeOutStart<0.?1.:1.-smoothstep(uFadeOutStart,uFadeOutEnd,vFoliageDistance);
      // Thin nearby branches in the line of sight to the chase target.
      float centre=1.-smoothstep(.18,.55,length(vViewPosition.xy)/max(.01,vFoliageDistance));
      float keep=fadeIn*fadeOut*mix(1.,smoothstep(5.,11.,vFoliageDistance),centre);
      if(keep<foliageHash(gl_FragCoord.xy))discard;
      vec3 sunView=normalize(mat3(viewMatrix)*uLeafSunDirection);
      float backlight=max(dot(-sunView,normal),0.)*max(dot(normal,normalize(-vViewPosition)),0.);
      outgoingLight+=diffuseColor.rgb*uLeafBacklight*backlight*(.45+.55*vLeafWind);
      outgoingLight*=mix(1.,uCloudShadow,.62);
      outgoingLight=mix(outgoingLight,vec3(.78,.84,.88),clamp(uSnowAmount*vLeafSnow,0.,.9));
      #include <opaque_fragment>
    `);
  };
  material.customProgramCacheKey = () => `foliage-${texture.kind}-${lod}-wind-cutout-v1`;
  material.userData.foliageUniforms = uniforms;
  return material;
}

export function createBarkMaterial(texture: FoliageTextureSet): T.MeshStandardMaterial {
  const material = new T.MeshStandardMaterial({ map: texture.albedo, normalMap: texture.normal,
    roughnessMap: texture.roughness, vertexColors: true, color: 0xffffff, roughness: 0.88, metalness: 0 });
  material.normalScale.set(0.42, 0.42);
  return material;
}

export function getFoliageUniforms(material: T.MeshStandardMaterial): FoliageMaterialUniforms | undefined {
  return material.userData.foliageUniforms as FoliageMaterialUniforms | undefined;
}

export function createTreeAsset(species: TreeSpecies, library: FoliageTextureLibrary, seed = 1): TreeAsset {
  const levels: TreeLevelGeometry[] = [0, 1, 2].map(lod => createTreeLevelGeometry(species, lod as 0 | 1 | 2, seed));
  const barkTexture = library.get(TREE_INFO[species].bark);
  const leafTexture = library.get(TREE_INFO[species].canopy);
  const barkMaterial = createBarkMaterial(barkTexture);
  const foliageMaterials = ([0, 1, 2] as const).map(lod => createFoliageMaterial(leafTexture, lod, false));
  const lod = new T.LOD();
  lod.name = `tree-${species}-lod`;
  const distances = [0, 54, 178];
  for (let i = 0; i < 3; i++) {
    const group = new T.Group();
    const bark = new T.Mesh(levels[i].bark, barkMaterial); bark.castShadow = bark.receiveShadow = true;
    const foliage = new T.Mesh(levels[i].foliage, foliageMaterials[i]); foliage.castShadow = foliage.receiveShadow = true;
    group.add(bark, foliage); lod.addLevel(group, distances[i]);
  }
  return {
    species, lod, levels, barkMaterial, foliageMaterials,
    dispose() {
      lod.clear();
      for (const level of levels) { level.bark.dispose(); level.foliage.dispose(); }
      barkMaterial.dispose(); for (const material of foliageMaterials) material.dispose();
    },
  };
}
