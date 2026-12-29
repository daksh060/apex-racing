import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { SurfaceAuthority } from '../world/SurfaceAuthority';

export type LoftProfile = (u: number, theta: number) => T.Vector2;
export type AOMode = 'base-contact' | 'canopy-core' | 'overhang';

/** Sweep a two-dimensional cross-section along a 3D curve using stable Frenet frames. */
export function loftAlongSpline(
  curve: T.Curve<T.Vector3>,
  profileFn: LoftProfile,
  segments: number,
  profileSegments = 12,
): T.BufferGeometry {
  const longitudinal = Math.max(2, Math.floor(segments));
  const radial = Math.max(3, Math.floor(profileSegments));
  const frames = curve.computeFrenetFrames(longitudinal, false);
  const positions = new Float32Array((longitudinal + 1) * radial * 3);
  const uvs = new Float32Array((longitudinal + 1) * radial * 2);
  const indices = new Uint32Array(longitudinal * radial * 6);
  const point = new T.Vector3();
  let index = 0;

  for (let row = 0; row <= longitudinal; row++) {
    const u = row / longitudinal;
    curve.getPointAt(u, point);
    const normal = frames.normals[row];
    const binormal = frames.binormals[row];
    for (let column = 0; column < radial; column++) {
      const theta = column / radial * Math.PI * 2;
      const local = profileFn(u, theta);
      const vertex = row * radial + column;
      const offset = vertex * 3;
      positions[offset] = point.x + normal.x * local.x + binormal.x * local.y;
      positions[offset + 1] = point.y + normal.y * local.x + binormal.y * local.y;
      positions[offset + 2] = point.z + normal.z * local.x + binormal.z * local.y;
      uvs[vertex * 2] = column / radial;
      uvs[vertex * 2 + 1] = u;
      if (row < longitudinal) {
        const nextColumn = (column + 1) % radial;
        const a = vertex, b = row * radial + nextColumn;
        const c = (row + 1) * radial + column, d = (row + 1) * radial + nextColumn;
        indices[index++] = a; indices[index++] = b; indices[index++] = c;
        indices[index++] = b; indices[index++] = d; indices[index++] = c;
      }
    }
  }

  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.BufferAttribute(uvs, 2));
  geometry.setIndex(new T.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Add vertex colors that darken contact bases, dense canopy cores, or overhang undersides. */
export function bakeVertexAO(geometry: T.BufferGeometry, mode: AOMode): T.BufferAttribute {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  if (!position) throw new Error('AO baking requires a position attribute');
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bounds = geometry.boundingBox!;
  const height = Math.max(bounds.max.y - bounds.min.y, 1e-4);
  const width = Math.max(bounds.max.x - bounds.min.x, 1e-4);
  const depth = Math.max(bounds.max.z - bounds.min.z, 1e-4);
  const colors = new Float32Array(position.count * 3);

  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const vertical = T.MathUtils.clamp((y - bounds.min.y) / height, 0, 1);
    let ao = 1;
    if (mode === 'base-contact') {
      const base = 1 - T.MathUtils.smoothstep(vertical, 0.015, 0.22);
      const radial = Math.hypot((x - (bounds.min.x + bounds.max.x) * 0.5) / width,
        (z - (bounds.min.z + bounds.max.z) * 0.5) / depth);
      ao = 1 - base * (0.32 + 0.1 * (1 - T.MathUtils.clamp(radial, 0, 1)));
    } else if (mode === 'canopy-core') {
      const nx = (x - (bounds.min.x + bounds.max.x) * 0.5) / width;
      const nz = (z - (bounds.min.z + bounds.max.z) * 0.5) / depth;
      const radialCore = Math.exp(-(nx * nx + nz * nz) * 14);
      const upper = T.MathUtils.smoothstep(vertical, 0.12, 0.38);
      ao = 1 - radialCore * upper * 0.3;
    } else {
      const underside = normal ? T.MathUtils.clamp(-normal.getY(i), 0, 1) : 0;
      const upper = T.MathUtils.smoothstep(vertical, 0.48, 0.82);
      ao = 1 - underside * upper * 0.38;
    }
    const existing = geometry.getAttribute('color');
    const r = existing ? existing.getX(i) : 1;
    const g = existing && existing.itemSize > 1 ? existing.getY(i) : r;
    const b = existing && existing.itemSize > 2 ? existing.getZ(i) : r;
    colors[i * 3] = r * ao; colors[i * 3 + 1] = g * ao; colors[i * 3 + 2] = b * ao;
  }

  const attribute = new T.BufferAttribute(colors, 3);
  geometry.setAttribute('color', attribute);
  return attribute;
}

/** Place an asset so its foundation intersects the shared terrain surface. */
export function groundToTerrain(
  object: T.Object3D,
  x: number,
  z: number,
  surfaceAuthority: SurfaceAuthority,
  sinkDepth = 0.12,
  slopeAlign = false,
): T.Object3D {
  const sample = surfaceAuthority.getSurfaceAt(x, z);
  const normal = sample.normal.clone();
  const height = sample.height;
  const yaw = object.rotation.y;
  object.position.set(x, height - sinkDepth, z);
  if (slopeAlign) {
    const up = new T.Vector3(0, 1, 0);
    const align = new T.Quaternion().setFromUnitVectors(up, normal);
    const heading = new T.Quaternion().setFromAxisAngle(up, yaw);
    object.quaternion.copy(align).multiply(heading);
  }
  return object;
}

/** Validate matching buffer layouts before asking Three.js to merge static geometry. */
export function mergeGeometriesSafe(
  geometries: readonly T.BufferGeometry[],
  useGroups = false,
): T.BufferGeometry {
  if (geometries.length === 0) return new T.BufferGeometry();
  const reference = geometries[0];
  const names = Object.keys(reference.attributes).sort();
  const indexed = reference.index !== null;
  for (const geometry of geometries) {
    if ((geometry.index !== null) !== indexed) throw new Error('Cannot merge indexed and non-indexed geometry');
    const keys = Object.keys(geometry.attributes).sort();
    if (keys.length !== names.length || keys.some((key, i) => key !== names[i])) {
      throw new Error('Cannot merge geometries with different attributes');
    }
    for (const name of names) {
      const a = reference.getAttribute(name), b = geometry.getAttribute(name);
      if (a.itemSize !== b.itemSize || a.normalized !== b.normalized) {
        throw new Error(`Cannot merge incompatible ${name} attributes`);
      }
    }
  }
  const merged = mergeGeometries([...geometries], useGroups);
  if (!merged) throw new Error('Three.js could not merge the supplied geometries');
  merged.computeBoundingSphere();
  return merged;
}

export function createCatenaryCurve(
  pointA: T.Vector3,
  pointB: T.Vector3,
  sag: number,
): T.CatmullRomCurve3 {
  const middle = pointA.clone().lerp(pointB, 0.5);
  middle.y -= Math.max(0, sag);
  const points = [pointA.clone(), middle, pointB.clone()];
  return new T.CatmullRomCurve3(points, false, 'centripetal');
}

export type ColliderShape =
  | { readonly id: number; readonly kind: 'circle'; readonly x: number; readonly z: number; readonly radius: number; readonly tag: string }
  | { readonly id: number; readonly kind: 'box'; readonly x: number; readonly z: number; readonly halfWidth: number; readonly halfDepth: number; readonly rotation: number; readonly tag: string }
  | { readonly id: number; readonly kind: 'segment'; readonly ax: number; readonly az: number; readonly bx: number; readonly bz: number; readonly radius: number; readonly tag: string };

/** Lightweight authored collision registry; it owns no physics solver or engine resources. */
export class ColliderRegistry {
  private readonly shapes = new Map<number, ColliderShape>();
  private nextId = 1;

  addCircle(x: number, z: number, radius: number, tag = 'static'): number {
    return this.store({ id: this.nextId++, kind: 'circle', x, z, radius: Math.max(0, radius), tag });
  }
  addBox(x: number, z: number, halfWidth: number, halfDepth: number, rotation = 0, tag = 'static'): number {
    return this.store({ id: this.nextId++, kind: 'box', x, z, halfWidth: Math.max(0, halfWidth),
      halfDepth: Math.max(0, halfDepth), rotation, tag });
  }
  addSegment(ax: number, az: number, bx: number, bz: number, radius = 0.25, tag = 'static'): number {
    return this.store({ id: this.nextId++, kind: 'segment', ax, az, bx, bz, radius: Math.max(0, radius), tag });
  }
  get(id: number): ColliderShape | undefined { return this.shapes.get(id); }
  remove(id: number): boolean { return this.shapes.delete(id); }
  values(): IterableIterator<ColliderShape> { return this.shapes.values(); }
  get size(): number { return this.shapes.size; }
  clear(): void { this.shapes.clear(); }

  private store(shape: ColliderShape): number { this.shapes.set(shape.id, shape); return shape.id; }
}
