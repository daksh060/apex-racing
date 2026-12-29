import * as T from 'three';
import type { GameEngine, GameSystem } from '../../engine/GameEngine';
import type { QualityPreset } from '../../engine/QualityPresets';
import type { SurfaceAuthority } from '../../world/SurfaceAuthority';
import { ColliderRegistry, type ColliderShape } from '../GeometryUtils';
import { createFoliageMaterial, createBarkMaterial, createTreeLevelGeometry, getFoliageUniforms,
  TREE_INFO, TREE_SPECIES, type TreeLevelGeometry, type TreeSpecies } from './TreeModels';
import { FoliageTextureLibrary, type FoliageTextureKind } from './FoliageTextures';
import { createRockGeometry, type RockKind } from './RockModels';

export interface FootprintPoint { readonly x: number; readonly z: number }
export interface GrassAndBiomeOptions {
  readonly seed?: number;
  readonly maxTrees?: number;
  readonly maxBoulders?: number;
  readonly maxGrass?: number;
  readonly maxFlowersPerSpecies?: number;
  readonly textureSize?: number;
}

interface TreePlacement extends GroundPlacement { readonly species: number }
const EXTRA_PINES=1600;
interface GroundPlacement { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly scale: number; readonly normalX?: number; readonly normalY?: number; readonly normalZ?: number }
interface TreeBatch {
  readonly species: TreeSpecies;
  readonly geometry: readonly TreeLevelGeometry[];
  readonly barkMaterials: readonly T.MeshStandardMaterial[];
  readonly foliageMaterials: readonly T.MeshStandardMaterial[];
  readonly bark: readonly T.InstancedMesh[];
  readonly foliage: readonly T.InstancedMesh[];
  readonly counts: Uint32Array;
}
interface PlantBatch {
  readonly kind: FoliageTextureKind;
  readonly geometry: readonly T.BufferGeometry[];
  readonly materials: readonly T.MeshStandardMaterial[];
  readonly mesh: readonly T.InstancedMesh[];
  readonly capacity: number;
  readonly counts: Uint32Array;
  readonly instances: GroundPlacement[];
}
interface RockBatch {
  readonly kind: RockKind;
  readonly geometry: readonly T.BufferGeometry[];
  readonly materials: readonly T.MeshStandardMaterial[];
  readonly mesh: readonly T.InstancedMesh[];
  readonly capacity: number;
  readonly counts: Uint32Array;
  readonly instances: GroundPlacement[];
}

const TREE_LOD_THRESHOLDS = [36, 80, 150, 208] as const;
const PLANT_LOD_THRESHOLDS = [72, 96, 182, 218] as const;

function configureDitherFade(material: T.MeshStandardMaterial, fadeIn: readonly [number, number],
  fadeOut: readonly [number, number]): void {
  const uniforms = {
    uFadeInStart: { value: fadeIn[0] }, uFadeInEnd: { value: fadeIn[1] },
    uFadeOutStart: { value: fadeOut[0] }, uFadeOutEnd: { value: fadeOut[1] },
  };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `varying float vLODViewDistance;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
      #include <project_vertex>
      vLODViewDistance=length(mvPosition.xyz);
    `);
    shader.fragmentShader = `uniform float uFadeInStart,uFadeInEnd,uFadeOutStart,uFadeOutEnd;\n` +
      `varying float vLODViewDistance;\nfloat lodDither(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}\n` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float fadeIn=uFadeInStart<0.?1.:smoothstep(uFadeInStart,uFadeInEnd,vLODViewDistance);
      float fadeOut=uFadeOutStart<0.?1.:1.-smoothstep(uFadeOutStart,uFadeOutEnd,vLODViewDistance);
      if(fadeIn*fadeOut<lodDither(gl_FragCoord.xy))discard;
      #include <opaque_fragment>
    `);
  };
  material.customProgramCacheKey = () => 'surface-lod-dither-fade-v1';
  material.userData.lodFadeUniforms = uniforms;
}

function updateDitherFade(material: T.MeshStandardMaterial, fadeOut: readonly [number, number]): void {
  const uniforms = material.userData.lodFadeUniforms as {
    uFadeOutStart?: { value: number }; uFadeOutEnd?: { value: number };
  } | undefined;
  if (uniforms?.uFadeOutStart && uniforms.uFadeOutEnd) {
    uniforms.uFadeOutStart.value = fadeOut[0]; uniforms.uFadeOutEnd.value = fadeOut[1];
  }
}

function randomSource(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}

function pointInPolygon(x: number, z: number, polygon: readonly FootprintPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z || 1e-8) + a.x) inside = !inside;
  }
  return inside;
}

function createGrassGeometry(lod: 0 | 1 | 2): T.BufferGeometry {
  const blades = lod === 0 ? 11 : lod === 1 ? 6 : 3;
  const positions: number[] = [], uvs: number[] = [], colors: number[] = [], wind: number[] = [], snow: number[] = [], indices: number[] = [];
  for (let blade = 0; blade < blades; blade++) {
    const angle = blade * 2.399963229728653, radius = 0.12 + 0.18 * ((blade * 7) % blades) / blades;
    const height = 0.28 + 0.37 * ((blade * 11 + 3) % blades) / blades;
    const lean = 0.11 + 0.13 * ((blade * 5) % blades) / blades;
    const centerX = Math.cos(angle) * radius, centerZ = Math.sin(angle) * radius;
    const sideX = -Math.sin(angle) * 0.064, sideZ = Math.cos(angle) * 0.064;
    const levels = 3, base = positions.length / 3;
    for (let row = 0; row <= levels; row++) {
      const u = row / levels, width = (1 - u) * 0.064;
      const x = centerX + Math.cos(angle) * lean * u * u;
      const z = centerZ + Math.sin(angle) * lean * u * u;
      const y = height * u;
      for (let side = 0; side < 2; side++) {
        const sign = side === 0 ? -1 : 1;
        positions.push(x + sideX * sign * width / 0.064, y, z + sideZ * sign * width / 0.064);
        uvs.push(side, u); const shade = 0.69 + 0.27 * u + 0.04 * ((blade % 3) / 2);
        colors.push(shade * 0.94, shade, shade * 0.81); wind.push(0.14 + 0.86 * u); snow.push(0);
      }
      if (row < levels) {
        const a = base + row * 2, b = a + 1, c = a + 2, d = a + 3;
        indices.push(a, c, b, b, c, d);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('aWind', new T.Float32BufferAttribute(wind, 1));
  geometry.setAttribute('aSnow', new T.Float32BufferAttribute(snow, 1));
  geometry.setIndex(indices); geometry.computeVertexNormals(); geometry.computeBoundingSphere();
  return geometry;
}

function createFernGeometry(lod: 0 | 1 | 2): T.BufferGeometry {
  const fronds = lod === 0 ? 14 : lod === 1 ? 8 : 4;
  const positions: number[] = [], uvs: number[] = [], colors: number[] = [], wind: number[] = [], snow: number[] = [], indices: number[] = [];
  for (let i = 0; i < fronds; i++) {
    const angle = i * 2.399963229728653, length = 0.42 + 0.25 * ((i * 5) % fronds) / fronds;
    const bx = Math.cos(angle) * 0.12, bz = Math.sin(angle) * 0.12, sideX = -Math.sin(angle) * 0.055, sideZ = Math.cos(angle) * 0.055;
    const base = positions.length / 3;
    for (let row = 0; row <= 4; row++) {
      const u = row / 4, x = bx + Math.cos(angle) * length * u, z = bz + Math.sin(angle) * length * u;
      const y = 0.08 + Math.sin(u * Math.PI) * (0.18 + 0.08 * (i % 2));
      for (let side = 0; side < 2; side++) {
        const sign = side ? 1 : -1; positions.push(x + sideX * (1 - u) * sign, y, z + sideZ * (1 - u) * sign);
        uvs.push(side, u); const shade = 0.76 + u * 0.22; colors.push(shade * 0.85, shade, shade * 0.76);
        wind.push(0.2 + 0.8 * u); snow.push(0);
      }
      if (row < 4) { const a = base + row * 2; indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
  }
  const geometry = new T.BufferGeometry(); geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2)); geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('aWind', new T.Float32BufferAttribute(wind, 1)); geometry.setAttribute('aSnow', new T.Float32BufferAttribute(snow, 1));
  geometry.setIndex(indices); geometry.computeVertexNormals(); geometry.computeBoundingSphere(); return geometry;
}

function createFlowerGeometry(kind: FoliageTextureKind, lod: 0 | 1 | 2): T.BufferGeometry {
  const petals = kind === 'lavender' ? (lod === 0 ? 10 : lod === 1 ? 6 : 3) : lod === 0 ? 8 : lod === 1 ? 6 : 4;
  const positions: number[] = [], uvs: number[] = [], colors: number[] = [], wind: number[] = [], snow: number[] = [], indices: number[] = [];
  const addCard = (cx: number, cy: number, cz: number, angle: number, length: number, width: number, sway: number,
    color: readonly [number, number, number]): void => {
    const base = positions.length / 3, dx = Math.cos(angle), dz = Math.sin(angle), sx = -dz * width * 0.5, sz = dx * width * 0.5;
    positions.push(cx - dx * length * 0.5 - sx, cy - length * 0.5, cz - dz * length * 0.5 - sz,
      cx - dx * length * 0.5 + sx, cy - length * 0.5, cz - dz * length * 0.5 + sz,
      cx + dx * length * 0.5 + sx, cy + length * 0.5, cz + dz * length * 0.5 + sz,
      cx + dx * length * 0.5 - sx, cy + length * 0.5, cz + dz * length * 0.5 - sz);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    for (let i = 0; i < 4; i++) { colors.push(color[0], color[1], color[2]); wind.push(sway); snow.push(0); }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const stemSegments = lod === 0 ? 4 : 2;
  for (let row = 0; row < stemSegments; row++) {
    const y0 = row / stemSegments * 0.8, y1 = (row + 1) / stemSegments * 0.8;
    addCard(0, (y0 + y1) * 0.5, 0, Math.PI * 0.5, y1 - y0, 0.018, y1, [0.57, 0.76, 0.43]);
  }
  const headY = kind === 'lavender' ? 0.85 : 0.8;
  const petalColor: readonly [number, number, number] = kind === 'poppy' ? [0.94, 0.2, 0.12] :
    kind === 'lavender' ? [0.72, 0.65, 0.96] : [0.96, 0.93, 0.78];
  for (let petal = 0; petal < petals; petal++) {
    const angle = petal / petals * Math.PI * 2, spread = kind === 'lavender' ? 0.13 : 0.075;
    addCard(Math.cos(angle) * spread, headY, Math.sin(angle) * spread, angle,
      kind === 'lavender' ? 0.18 : 0.22, kind === 'lavender' ? 0.075 : 0.095, 0.5, petalColor);
  }
  if (kind !== 'lavender') {
    addCard(0, headY, 0, 0, 0.105, 0.11, 0.42, [0.96, 0.68, 0.13]);
    addCard(0, headY, 0, Math.PI * 0.5, 0.105, 0.11, 0.42, [0.96, 0.68, 0.13]);
  }
  const geometry = new T.BufferGeometry(); geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2)); geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('aWind', new T.Float32BufferAttribute(wind, 1)); geometry.setAttribute('aSnow', new T.Float32BufferAttribute(snow, 1));
  geometry.setIndex(indices); geometry.computeVertexNormals(); geometry.computeBoundingSphere(); return geometry;
}

function setMaterialFade(material: T.MeshStandardMaterial, fadeIn: readonly [number, number], fadeOut: readonly [number, number]): void {
  const uniforms = getFoliageUniforms(material); if (!uniforms) return;
  uniforms.uFadeInStart.value = fadeIn[0]; uniforms.uFadeInEnd.value = fadeIn[1];
  uniforms.uFadeOutStart.value = fadeOut[0]; uniforms.uFadeOutEnd.value = fadeOut[1];
}

/** Seeded island-wide trees, shrubs, grasses, wildflowers and geological scatter. */
export class GrassAndBiomeSystem implements GameSystem {
  readonly colliders = new ColliderRegistry();
  private readonly footprints: FootprintPoint[][] = [];
  private readonly trees: TreePlacement[] = [];
  private readonly treeBatches: TreeBatch[] = [];
  private readonly plantBatches: PlantBatch[] = [];
  private readonly rockBatches: RockBatch[] = [];
  private textureLibrary?: FoliageTextureLibrary;
  private engine!: GameEngine;
  private readonly frustum = new T.Frustum();
  private readonly viewProjection = new T.Matrix4();
  private readonly sphere = new T.Sphere();
  private readonly matrix = new T.Matrix4();
  private readonly position = new T.Vector3();
  private readonly scale = new T.Vector3();
  private readonly rotation = new T.Quaternion();
  private readonly yawRotation = new T.Quaternion();
  private readonly terrainNormal = new T.Vector3();
  private readonly up = new T.Vector3(0, 1, 0);
  private windTime = 0;
  private cullClock = 0;
  private drawDistance = 950;
  private disposed = false;
  private textureCapacity = 256;

  constructor(private readonly surface: SurfaceAuthority, private readonly options: GrassAndBiomeOptions = {}) {}

  addFootprint(polygon: readonly FootprintPoint[]): void {
    if (polygon.length < 3) throw new Error('A building footprint needs at least three points');
    this.footprints.push(polygon.map(point => ({ x: point.x, z: point.z })));
    if (this.engine) { this.scatter(); this.cullInstances(); }
  }

  clearFootprints(): void { this.footprints.length = 0; if (this.engine) { this.scatter(); this.cullInstances(); } }

  init(engine: GameEngine): void {
    this.engine = engine;
    this.textureCapacity = Math.min(engine.caps.maxTextureSize, this.options.textureSize ?? 256);
    this.textureLibrary = new FoliageTextureLibrary(this.textureCapacity, this.options.seed ?? 78123);
    this.createTreeBatches();
    this.createPlantBatches();
    this.createRockBatches();
    this.scatter();
    this.cullInstances();
  }

  private inFootprint(x: number, z: number): boolean {
    for (const footprint of this.footprints) if (pointInPolygon(x, z, footprint)) return true;
    return false;
  }

  private mapIndex(x: number, z: number): number {
    const data = this.surface.data, step = data.worldSize / (data.size - 1);
    const ix = Math.max(0, Math.min(data.size - 1, Math.round((x + data.worldSize * 0.5) / step)));
    const iz = Math.max(0, Math.min(data.size - 1, Math.round((z + data.worldSize * 0.5) / step)));
    return iz * data.size + ix;
  }

  private rockColliderRadius(kind: RockKind, scale: number): number {
    const radius = kind === 'limestone-cliff' || kind === 'granite-cliff' ? 7.1 :
      kind === 'fallen-log' ? 2.7 : kind === 'boulder' ? 1.25 : kind === 'scree' ? 1.2 : 1.15;
    return radius * scale;
  }

  private setRockCullSphere(rock: GroundPlacement, kind: RockKind): void {
    if (kind === 'limestone-cliff' || kind === 'granite-cliff') {
      this.sphere.center.set(rock.x, rock.y + 4.75 * rock.scale, rock.z);
      this.sphere.radius = 8.2 * rock.scale;
    } else if (kind === 'fallen-log') {
      this.sphere.center.set(rock.x, rock.y, rock.z); this.sphere.radius = 2.7 * rock.scale;
    } else if (kind === 'sea-stack') {
      this.sphere.center.set(rock.x, rock.y, rock.z); this.sphere.radius = 2.15 * rock.scale;
    } else {
      this.sphere.center.set(rock.x, rock.y, rock.z);
      this.sphere.radius = (kind === 'scree' ? 1.15 : 1.3) * rock.scale;
    }
  }

  private eligible(index: number, x: number, z: number): boolean {
    const data = this.surface.data;
    if (data.slope[index] >= 1.05 || data.height[index] <= 1.1) return false;
    const sample = this.surface.getSurfaceAt(x, z);
    return sample.height > 1.1 && sample.waterDepth < .001 && sample.roadFactor < .001 && !this.inFootprint(x, z);
  }

  private scatter(): void {
    const data = this.surface.data, half = data.worldSize * 0.5, random = randomSource(this.options.seed ?? 78123);
    const maxTrees = Math.max(0, Math.floor(this.options.maxTrees ?? 2300));
    // Use spare mountain cells without reshuffling existing trees and rocks.
    const pine= TREE_SPECIES.indexOf('alpine-pine');
    const pineRandom=randomSource((this.options.seed??78123)^0x7132);
    const extra:TreePlacement[]=[];
    let pineCandidates=0;
    const maxBoulders = Math.max(0, Math.floor(this.options.maxBoulders ?? 165));
    const stride = 14;
    this.trees.length = 0; this.colliders.clear();
    for (const batch of this.rockBatches) batch.instances.length = 0;
    let treeCandidates = 0;
    for (let z = -half + 18; z < half - 12; z += stride) {
      for (let x = -half + 18; x < half - 12; x += stride) {
        const px = x + (random() - 0.5) * stride, pz = z + (random() - 0.5) * stride;
        const index = this.mapIndex(px, pz);
        if (!this.eligible(index, px, pz)) continue;
        const h = data.height[index], north = Math.max(0, Math.min(1, (pz + 420) / 1720));
        const islandRadius = Math.hypot(px / 1790, pz / 1660), biomeRoll = random(), densityRoll = random();
        let species = -1, probability = 0;
        if (h < 48 && islandRadius > 0.76) { species = TREE_SPECIES.indexOf('coastal-palm'); probability = 0.14; }
        else if (h > 245 && north > 0.42) { species = TREE_SPECIES.indexOf('alpine-pine'); probability = 0.19; }
        else if (h > 105 && north > 0.34) {
          species = TREE_SPECIES.indexOf('alpine-pine'); probability = 0.115;
        } else if (h < 150 && islandRadius < 0.97) {
          const villageBias = Math.hypot(px + 1120, pz + 280) < 420 || Math.hypot(px - 140, pz + 220) < 410;
          const umbrellaShare = villageBias ? 0.18 : 0.11;
          const cypressShare = villageBias ? 0.62 : 0.41;
          species = biomeRoll < umbrellaShare ? TREE_SPECIES.indexOf('umbrella-pine') :
            biomeRoll < cypressShare ? TREE_SPECIES.indexOf('italian-cypress') : TREE_SPECIES.indexOf('olive-oak');
          probability = villageBias ? 0.16 : 0.105;
        }
        const supplemental=densityRoll>probability;
        if(species<0 || (supplemental && (species!==pine || this.options.maxTrees!==undefined)))continue;
        const rng=supplemental?pineRandom:random;
        const scale = 0.73 + rng() * 0.57, yaw = rng() * Math.PI * 2;
        const sample = this.surface.getSurfaceAt(px, pz), placement = { species, x: px, y: sample.height - 0.08, z: pz, yaw, scale,
          normalX:sample.normal.x*.24,normalY:1,normalZ:sample.normal.z*.24 };
        if(supplemental){
          const seen=pineCandidates++;
          const slot=seen<EXTRA_PINES?seen:Math.floor(pineRandom()*(seen+1));
          if(slot<EXTRA_PINES)extra[slot]=placement;
          continue;
        }
        const seen = treeCandidates++;
        if (seen < maxTrees) this.trees.push(placement);
        else if (maxTrees > 0) {
          const replacement = Math.floor(random() * (seen + 1));
          if (replacement < maxTrees) this.trees[replacement] = placement;
        }
      }
    }
    this.trees.push(...extra);
    for (const tree of this.trees) {
      const speciesName = TREE_SPECIES[tree.species], radius = TREE_INFO[speciesName].trunkRadius * tree.scale * 0.82;
      this.colliders.addCircle(tree.x, tree.z, Math.max(0.24, radius), `tree:${speciesName}`);
    }

    const rockStride = 47;
    let rockCandidates = 0;
    const selectedRocks: { kind: RockKind; placement: GroundPlacement }[] = [];
    for (let z = -half + 25; z < half - 20; z += rockStride) {
      for (let x = -half + 25; x < half - 20; x += rockStride) {
        const px = x + (random() - 0.5) * rockStride, pz = z + (random() - 0.5) * rockStride;
        const index = this.mapIndex(px, pz), h = data.height[index], slope = data.slope[index];
        const radius = Math.hypot(px / 1790, pz / 1660);
        if (h <= 1.1 || (slope < 0.5 && radius < 0.9) || random() > 0.3) continue;
        const sample = this.surface.getSurfaceAt(px, pz);
        if (sample.height <= 1.1 || sample.waterDepth >= .001 || sample.roadFactor >= .001 || this.inFootprint(px, pz)) continue;
        const kind: RockKind = radius > 0.94 && h < 42 ? 'sea-stack' : slope > 0.82 ?
          (random() < 0.73 ? 'limestone-cliff' : 'granite-cliff') :
          radius < 0.9 && h < 160 && random() < 0.18 ? 'fallen-log' : slope > 0.58 ? 'scree' : 'boulder';
        const scale = 0.65 + random() * 1.5, yaw = random() * Math.PI * 2;
        const baseSink=kind==='limestone-cliff'||kind==='granite-cliff'?2.4:kind==='sea-stack'?.7:kind==='fallen-log'?.2:.38;
        const placement = { x: px, y: sample.height - baseSink*scale, z: pz, yaw, scale,
          normalX:sample.normal.x,normalY:sample.normal.y,normalZ:sample.normal.z };
        const seen = rockCandidates++;
        if (seen < maxBoulders) selectedRocks.push({ kind, placement });
        else if (maxBoulders > 0) {
          const replacement = Math.floor(random() * (seen + 1));
          if (replacement < maxBoulders) selectedRocks[replacement] = { kind, placement };
        }
      }
    }
    for (const rock of selectedRocks) {
      this.rockBatches.find(batch => batch.kind === rock.kind)?.instances.push(rock.placement);
      this.colliders.addCircle(rock.placement.x, rock.placement.z,
        this.rockColliderRadius(rock.kind, rock.placement.scale), `rock:${rock.kind}`);
    }

    this.scatterPlants(random);
  }

  private scatterPlants(random: () => number): void {
    const data = this.surface.data, half = data.worldSize * 0.5;
    for (const batch of this.plantBatches) batch.instances.length = 0;
    const grassBatch = this.plantBatches.find(batch => batch.kind === 'grass-cluster');
    const fernBatch = this.plantBatches.find(batch => batch.kind === 'olive-cluster');
    const flowerKinds: readonly FoliageTextureKind[] = ['poppy', 'lavender', 'daisy'];
    const flowerBatches = flowerKinds.map(kind => this.plantBatches.find(batch => batch.kind === kind)!);
    const maxGrass = Math.max(0, Math.floor(this.options.maxGrass ?? 12500));
    const maxFlowers = Math.max(0, Math.floor(this.options.maxFlowersPerSpecies ?? 850));
    let grassCandidates = 0, fernCandidates = 0;
    const flowerCandidates = [0, 0, 0];
    for (let z = -half + 4; z < half - 4; z += 5.8) for (let x = -half + 4; x < half - 4; x += 5.8) {
      const px = x + (random() - 0.5) * 5.8, pz = z + (random() - 0.5) * 5.8, index = this.mapIndex(px, pz);
      if (!this.eligible(index, px, pz)) continue;
      const h = data.height[index], slope = data.slope[index], islandRadius = Math.hypot(px / 1790, pz / 1660);
      const scale = 0.72 + random() * 0.72, yaw = random() * Math.PI * 2;
      const groundHeight = this.surface.getSurfaceAt(px, pz).height, y = groundHeight - 0.035;
      if (grassBatch && h < 285 && slope < 0.72 && random() < 0.115) {
        const placement = { x: px, y, z: pz, yaw, scale }, seen = grassCandidates++;
        if (seen < maxGrass) grassBatch.instances.push(placement);
        else if (maxGrass > 0) {
          const replacement = Math.floor(random() * (seen + 1));
          if (replacement < maxGrass) grassBatch.instances[replacement] = placement;
        }
      }
      if (fernBatch && h > 14 && h < 205 && slope < 0.48 && random() < 0.027) {
        const placement = { x: px, y, z: pz, yaw, scale: scale * 1.2 }, seen = fernCandidates++;
        const fernCapacity = Math.floor(maxGrass * 0.14);
        if (seen < fernCapacity) fernBatch.instances.push(placement);
        else if (fernCapacity > 0) {
          const replacement = Math.floor(random() * (seen + 1));
          if (replacement < fernCapacity) fernBatch.instances[replacement] = placement;
        }
      }
      if (h > 290 || slope > 0.55 || (islandRadius > 0.98 && h > 18)) continue;
      for (let i = 0; i < flowerBatches.length; i++) {
        const chance = i === 0 ? (h < 36 ? 0.035 : 0.012) : i === 1 ? (h > 35 && h < 230 ? 0.032 : 0.014) : 0.02;
        if (random() >= chance) continue;
        const batch = flowerBatches[i], seen = flowerCandidates[i]++;
        const placement = { x: px, y: groundHeight - 0.02, z: pz, yaw, scale: 0.74 + random() * 0.52 };
        if (seen < maxFlowers) batch.instances.push(placement);
        else if (maxFlowers > 0) {
          const replacement = Math.floor(random() * (seen + 1));
          if (replacement < maxFlowers) batch.instances[replacement] = placement;
        }
      }
    }
  }

  private createTreeBatches(): void {
    const library = this.textureLibrary!;
    for (let speciesIndex = 0; speciesIndex < TREE_SPECIES.length; speciesIndex++) {
      const species = TREE_SPECIES[speciesIndex], info = TREE_INFO[species];
      const capacity=Math.max(1,Math.floor(this.options.maxTrees??(2300+(species==='alpine-pine'?EXTRA_PINES:0))));
      const geometry = ([0, 1, 2] as const).map(lod => createTreeLevelGeometry(species, lod, (this.options.seed ?? 78123) + speciesIndex * 173));
      const barkMaterials = ([0, 1, 2] as const).map(lod => {
        const material = createBarkMaterial(library.get(info.bark));
        const inRange = lod === 0 ? [-1, -1] as const : lod === 1 ? [48, 66] as const : [165, 192] as const;
        const outRange = lod === 0 ? [48, 66] as const : lod === 1 ? [165, 192] as const : [880, 950] as const;
        configureDitherFade(material, inRange, outRange);
        return material;
      });
      const foliageMaterials = ([0, 1, 2] as const).map(lod => {
        const material = createFoliageMaterial(library.get(info.canopy), lod);
        if(info.canopy==='pine-bough')material.alphaTest=.13;
        const uniforms = getFoliageUniforms(material)!;
        if (lod === 0) { uniforms.uFadeOutStart.value = 48; uniforms.uFadeOutEnd.value = 66; }
        if (lod === 1) {
          uniforms.uFadeInStart.value = 48; uniforms.uFadeInEnd.value = 66;
          uniforms.uFadeOutStart.value = 165; uniforms.uFadeOutEnd.value = 192;
        }
        if (lod === 2) {
          uniforms.uFadeInStart.value = 165; uniforms.uFadeInEnd.value = 192;
          uniforms.uFadeOutStart.value = 880; uniforms.uFadeOutEnd.value = 950;
        }
        return material;
      });
      const bark: T.InstancedMesh[] = [], foliage: T.InstancedMesh[] = [];
      for (let lod = 0; lod < 3; lod++) {
        const barkMesh = new T.InstancedMesh(geometry[lod].bark, barkMaterials[lod], capacity);
        barkMesh.name = `instanced-${species}-bark-lod${lod}`; barkMesh.castShadow = barkMesh.receiveShadow = true;
        barkMesh.frustumCulled = false; barkMesh.instanceMatrix.setUsage(T.DynamicDrawUsage); barkMesh.count = 0;
        const leafMesh = new T.InstancedMesh(geometry[lod].foliage, foliageMaterials[lod], capacity);
        leafMesh.name = `instanced-${species}-foliage-lod${lod}`; leafMesh.castShadow = leafMesh.receiveShadow = true;
        leafMesh.frustumCulled = false; leafMesh.instanceMatrix.setUsage(T.DynamicDrawUsage); leafMesh.count = 0;
        this.engine.scene.add(barkMesh, leafMesh); bark.push(barkMesh); foliage.push(leafMesh);
      }
      this.treeBatches.push({ species, geometry, barkMaterials, foliageMaterials, bark, foliage, counts: new Uint32Array(3) });
    }
  }

  private createPlantBatches(): void {
    this.addPlantBatch('grass-cluster', [0, 1, 2].map(lod => createGrassGeometry(lod as 0 | 1 | 2)),
      Math.max(1, Math.floor(this.options.maxGrass ?? 12500)), [[72, 96], [182, 218], [350, 420]]);
    this.addPlantBatch('olive-cluster', [0, 1, 2].map(lod => createFernGeometry(lod as 0 | 1 | 2)),
      Math.max(1, Math.floor((this.options.maxGrass ?? 12500) * 0.14)), [[72, 96], [182, 218], [310, 380]]);
    for (const kind of ['poppy', 'lavender', 'daisy'] as const) {
      this.addPlantBatch(kind, ([0, 1, 2] as const).map(lod => createFlowerGeometry(kind, lod)),
        Math.max(1, Math.floor(this.options.maxFlowersPerSpecies ?? 850)), [[72, 96], [182, 218], [260, 320]]);
    }
  }

  private addPlantBatch(
    kind: FoliageTextureKind,
    geometry: T.BufferGeometry[],
    capacity: number,
    fades: readonly (readonly [number, number])[],
  ): void {
    const library = this.textureLibrary!, materials: T.MeshStandardMaterial[] = [], meshes: T.InstancedMesh[] = [];
    for (let lod = 0; lod < 3; lod++) {
      const textureCards = kind === 'grass-cluster' || kind === 'olive-cluster';
      const material = createFoliageMaterial(library.get(kind), lod as 0 | 1 | 2, false, textureCards);
      const inRange = lod === 0 ? [-1, -1] as const : lod === 1 ? [72, 96] as const : [182, 218] as const;
      const outRange = fades[lod]; setMaterialFade(material, inRange, outRange);
      const mesh = new T.InstancedMesh(geometry[lod], material, Math.max(1, capacity));
      mesh.name = `instanced-${kind}-lod${lod}`; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); mesh.count = 0; this.engine.scene.add(mesh);
      materials.push(material); meshes.push(mesh);
    }
    this.plantBatches.push({ kind, geometry, materials, mesh: meshes, capacity,
      counts: new Uint32Array(3), instances: [] });
  }

  private createRockBatches(): void {
    const kinds: readonly RockKind[] = ['boulder', 'scree', 'sea-stack', 'limestone-cliff', 'granite-cliff', 'fallen-log'];
    for (const kind of kinds) {
      const geometry = ([0, 1, 2] as const).map(lod => createRockGeometry(kind, (this.options.seed ?? 78123) + kind.length * 133, lod));
      const materials = ([0, 1, 2] as const).map(lod => {
        const material = new T.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.91, metalness: 0 });
        const inRange = lod === 0 ? [-1, -1] as const : lod === 1 ? [48, 66] as const : [165, 192] as const;
        const outRange = lod === 0 ? [48, 66] as const : lod === 1 ? [165, 192] as const : [880, 950] as const;
        configureDitherFade(material, inRange, outRange);
        return material;
      });
      const capacity = Math.max(1, Math.floor(this.options.maxBoulders ?? 165)), mesh: T.InstancedMesh[] = [];
      for (let lod = 0; lod < 3; lod++) {
        const instanced = new T.InstancedMesh(geometry[lod], materials[lod], capacity);
        instanced.name = `instanced-${kind}-lod${lod}`; instanced.frustumCulled = false;
        instanced.castShadow = instanced.receiveShadow = true; instanced.count = 0;
        instanced.instanceMatrix.setUsage(T.DynamicDrawUsage); this.engine.scene.add(instanced); mesh.push(instanced);
      }
      this.rockBatches.push({ kind, geometry, materials, mesh, capacity, counts: new Uint32Array(3), instances: [] });
    }
  }

  private placeMatrix(mesh: T.InstancedMesh, index: number, x: number, y: number, z: number, yaw: number, size: number,
    normalX=0,normalY=1,normalZ=0): void {
    this.position.set(x, y, z); this.yawRotation.setFromAxisAngle(this.up,yaw);
    if(Math.abs(normalX)+Math.abs(normalZ)>.005)
      this.rotation.setFromUnitVectors(this.up,this.terrainNormal.set(normalX,normalY,normalZ).normalize()).multiply(this.yawRotation);
    else this.rotation.copy(this.yawRotation);
    this.scale.setScalar(size);
    this.matrix.compose(this.position, this.rotation, this.scale); mesh.setMatrixAt(index, this.matrix);
  }

  private lodMask(distance: number, thresholds: readonly [number, number, number, number]): number {
    const [firstOut, firstEnd, secondOut, secondEnd] = thresholds;
    let mask = 0;
    if (distance < firstEnd) mask |= 1;
    if (distance >= firstOut && distance < secondEnd) mask |= 2;
    if (distance >= secondOut && distance < this.drawDistance) mask |= 4;
    return mask;
  }

  private cullInstances(): void {
    if (!this.engine || this.disposed) return;
    const camera = this.engine.camera;
    camera.updateMatrixWorld(); this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProjection);
    for (const batch of this.treeBatches) batch.counts.fill(0);
    for (const batch of this.plantBatches) batch.counts.fill(0);
    for (const batch of this.rockBatches) batch.counts.fill(0);

    for (const tree of this.trees) {
      const species = TREE_SPECIES[tree.species], info = TREE_INFO[species];
      const cy = tree.y + info.height * tree.scale * 0.48;
      const radius = Math.hypot(info.height * 0.5, info.crownRadius) * tree.scale;
      this.sphere.center.set(tree.x, cy, tree.z); this.sphere.radius = radius;
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      const dx = tree.x - camera.position.x, dy = cy - camera.position.y, dz = tree.z - camera.position.z;
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const mask = this.lodMask(distance, TREE_LOD_THRESHOLDS);
      const batch = this.treeBatches[tree.species];
      for (let lod = 0; lod < 3; lod++) if (mask & (1 << lod)) {
        const slot = batch.counts[lod]++;
        this.placeMatrix(batch.bark[lod], slot, tree.x, tree.y, tree.z, tree.yaw, tree.scale,tree.normalX,tree.normalY,tree.normalZ);
        batch.foliage[lod].setMatrixAt(slot,this.matrix);
      }
    }

    for (const batch of this.plantBatches) {
      const maximum = batch.kind === 'grass-cluster' ? 420 : batch.kind === 'olive-cluster' ? 380 : 320;
      for (const plant of batch.instances) {
        this.sphere.center.set(plant.x, plant.y + 0.36 * plant.scale, plant.z); this.sphere.radius = 0.9 * plant.scale;
        if (!this.frustum.intersectsSphere(this.sphere)) continue;
        const dx = plant.x - camera.position.x, dy = plant.y - camera.position.y, dz = plant.z - camera.position.z;
        const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const mask = this.lodMask(distance, PLANT_LOD_THRESHOLDS);
        if (distance >= maximum) continue;
        for (let lod = 0; lod < 3; lod++) if (mask & (1 << lod)) {
          const slot = batch.counts[lod]++; if (slot >= batch.capacity) continue;
          this.placeMatrix(batch.mesh[lod], slot, plant.x, plant.y, plant.z, plant.yaw, plant.scale);
        }
      }
    }

    for (const batch of this.rockBatches) {
      for (const rock of batch.instances) {
        this.setRockCullSphere(rock, batch.kind);
        if (!this.frustum.intersectsSphere(this.sphere)) continue;
        const dx = rock.x - camera.position.x, dy = rock.y - camera.position.y, dz = rock.z - camera.position.z;
        const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const mask = this.lodMask(distance, TREE_LOD_THRESHOLDS);
        for (let lod = 0; lod < 3; lod++) if (mask & (1 << lod)) {
          const slot = batch.counts[lod]++; if (slot >= batch.capacity) continue;
           this.placeMatrix(batch.mesh[lod], slot, rock.x, rock.y, rock.z, rock.yaw, rock.scale,
             rock.normalX,rock.normalY,rock.normalZ);
        }
      }
    }

    for (const batch of this.treeBatches) for (let lod = 0; lod < 3; lod++) {
      const count = Math.min(batch.counts[lod], batch.bark[lod].instanceMatrix.count);
      batch.bark[lod].count = batch.foliage[lod].count = count;
      batch.bark[lod].visible=batch.foliage[lod].visible=count>0;
      batch.bark[lod].instanceMatrix.needsUpdate = batch.foliage[lod].instanceMatrix.needsUpdate = count > 0;
    }
    for (const batch of this.plantBatches) for (let lod = 0; lod < 3; lod++) {
      const count = Math.min(batch.counts[lod], batch.capacity);
      batch.mesh[lod].count = count;batch.mesh[lod].visible=count>0;batch.mesh[lod].instanceMatrix.needsUpdate = count > 0;
    }
    for (const batch of this.rockBatches) for (let lod = 0; lod < 3; lod++) {
      const count = Math.min(batch.counts[lod], batch.capacity);
      batch.mesh[lod].count = count;batch.mesh[lod].visible=count>0;batch.mesh[lod].instanceMatrix.needsUpdate = count > 0;
    }
  }

  update(dt: number): void {
    const atmosphere = this.engine.atmosphere, weather = atmosphere.weather.state;
    this.windTime += dt; this.cullClock += dt;
    for (const batch of this.treeBatches) {
      for (const material of batch.foliageMaterials) this.updateFoliageMaterial(material, weather.windSpeed, weather.wetness, weather.coverage, atmosphere.time.sunDir);
    }
    for (const batch of this.plantBatches) for (const material of batch.materials) {
      this.updateFoliageMaterial(material, weather.windSpeed, weather.wetness, weather.coverage, atmosphere.time.sunDir);
    }
    if (this.cullClock >= 0.18) { this.cullClock = 0; this.cullInstances(); }
  }

  private updateFoliageMaterial(material: T.MeshStandardMaterial, windSpeed: number, wetness: number,
    cloudCoverage: number, sunDirection: T.Vector3): void {
    const uniforms = getFoliageUniforms(material); if (!uniforms) return;
    uniforms.uWindTime.value = this.windTime;
    uniforms.uWindStrength.value = 0.35 + Math.min(3.6, windSpeed * 0.13);
    uniforms.uWetness.value = wetness;
    uniforms.uCloudShadow.value = Math.max(0.5, 1 - cloudCoverage * 0.28);
    uniforms.uLeafSunDirection.value.copy(sunDirection);
    uniforms.uSnowAmount.value = 0;
  }

  qualityChanged(preset: QualityPreset): void {
    this.drawDistance = preset.label==='POTATO'?550:preset.label==='PERFORMANCE'?720:preset.label==='BALANCED'?980:preset.label==='HIGH'?1350:1750;
    for (const batch of this.treeBatches) {
      const uniforms = getFoliageUniforms(batch.foliageMaterials[2]);
      if (uniforms) { uniforms.uFadeOutStart.value = this.drawDistance - 140; uniforms.uFadeOutEnd.value = this.drawDistance; }
      updateDitherFade(batch.barkMaterials[2], [this.drawDistance - 140, this.drawDistance]);
    }
    for (const batch of this.rockBatches) updateDitherFade(batch.materials[2], [this.drawDistance - 140, this.drawDistance]);
    if (this.engine) this.cullInstances();
  }

  getColliderShapes(): IterableIterator<ColliderShape> { return this.colliders.values(); }

  contextLost(): void { /* Instance buffers and textures are retained for WebGL context restoration. */ }
  contextRestored(): void { if (this.engine) this.cullInstances(); }

  dispose(): void {
    if (this.disposed) return; this.disposed = true;
    for (const batch of this.treeBatches) {
      for (const mesh of [...batch.bark, ...batch.foliage]) { this.engine.scene.remove(mesh); mesh.dispose(); }
      for (const geometry of batch.geometry) { geometry.bark.dispose(); geometry.foliage.dispose(); }
      for (const material of batch.barkMaterials) material.dispose();
      for (const material of batch.foliageMaterials) material.dispose();
    }
    for (const batch of this.plantBatches) {
      for (const mesh of batch.mesh) { this.engine.scene.remove(mesh); mesh.dispose(); }
      for (const geometry of batch.geometry) geometry.dispose(); for (const material of batch.materials) material.dispose();
      batch.instances.length = 0;
    }
    for (const batch of this.rockBatches) {
      for (const mesh of batch.mesh) { this.engine.scene.remove(mesh); mesh.dispose(); }
      for (const geometry of batch.geometry) geometry.dispose();
      for (const material of batch.materials) material.dispose(); batch.instances.length = 0;
    }
    this.treeBatches.length = 0; this.plantBatches.length = 0; this.rockBatches.length = 0;
    this.trees.length = 0; this.footprints.length = 0; this.colliders.clear(); this.textureLibrary?.dispose(); this.textureLibrary = undefined;
  }
}
