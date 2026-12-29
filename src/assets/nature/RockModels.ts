import * as T from 'three';
import { bakeVertexAO, loftAlongSpline } from '../GeometryUtils';

export type RockKind = 'limestone-cliff' | 'granite-cliff' | 'boulder' | 'scree' | 'sea-stack' | 'fallen-log';
export type RockLOD = 0 | 1 | 2;

function hash3(x: number, y: number, z: number, seed: number): number {
  let n = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 2246822519) + Math.imul(seed | 0, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function paletteColor(kind: RockKind, elevation: number, noise: number, normalY: number): T.Color {
  let low: T.Color, high: T.Color;
  if (kind === 'granite-cliff' || kind === 'scree') {
    low = new T.Color('#504d48'); high = new T.Color('#aaa69a');
  } else if (kind === 'fallen-log') {
    low = new T.Color('#3b3024'); high = new T.Color('#846344');
  } else {
    low = new T.Color('#534b3f'); high = new T.Color('#c1ae89');
  }
  const strata = Math.sin(elevation * (kind.includes('cliff') ? 18 : 7) + noise * 4) * 0.5 + 0.5;
  const color = low.lerp(high, Math.max(0.12, Math.min(0.92, strata * 0.52 + noise * 0.42)));
  if (kind === 'sea-stack') color.multiplyScalar(elevation < 0.16 ? 0.54 : 1);
  if (kind === 'fallen-log' && normalY > 0.16) color.lerp(new T.Color('#596a39'), 0.42 * normalY);
  return color;
}

function finishColors(geometry: T.BufferGeometry, kind: RockKind, seed: number): T.BufferGeometry {
  const position = geometry.getAttribute('position');
  if (!position) throw new Error('Rock geometry has no positions');
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bounds = geometry.boundingBox!, height = Math.max(bounds.max.y - bounds.min.y, 1e-4);
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const elevation = (y - bounds.min.y) / height;
    const noise = hash3(Math.round(x * 7), Math.round(y * 9), Math.round(z * 7), seed);
    const ny = geometry.getAttribute('normal')?.getY(i) ?? 1;
    const color = paletteColor(kind, elevation, noise, ny);
    colors[i * 3] = color.r; colors[i * 3 + 1] = color.g; colors[i * 3 + 2] = color.b;
  }
  geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
  bakeVertexAO(geometry, kind === 'fallen-log' ? 'overhang' : 'base-contact');
  geometry.computeBoundingSphere();
  return geometry;
}

function createCliff(kind: 'limestone-cliff' | 'granite-cliff', seed: number, lod: RockLOD): T.BufferGeometry {
  const columns = lod === 0 ? 24 : lod === 1 ? 14 : 8;
  const rows = lod === 0 ? 18 : lod === 1 ? 10 : 6;
  const width = 13, height = 9.5, thickness = 3.4;
  const positions = new Float32Array((columns + 1) * (rows + 1) * 2 * 3);
  const uvs = new Float32Array((columns + 1) * (rows + 1) * 2 * 2);
  const indices = new Uint32Array(columns * rows * 12 + columns * 12 + rows * 24);
  let index = 0;
  for (let face = 0; face < 2; face++) for (let z = 0; z <= rows; z++) for (let x = 0; x <= columns; x++) {
    const u = x / columns, v = z / rows, vertex = face * (columns + 1) * (rows + 1) + z * (columns + 1) + x;
    const stratum = Math.sin(v * 21 + hash3(x, z, face, seed) * 2.2) * 0.11;
    const jagged = (hash3(x, z, face + 5, seed) - 0.5) * (z === rows ? 0.75 : 0.22);
    const y = v * height + stratum + jagged;
    const inset = Math.sin(v * 17 + u * 4 + seed) * 0.18;
    positions[vertex * 3] = (u - 0.5) * width + inset;
    positions[vertex * 3 + 1] = y;
    positions[vertex * 3 + 2] = face === 0 ? thickness * 0.5 + hash3(x, z, face, seed) * 0.18 : -thickness * 0.5;
    uvs[vertex * 2] = u * 2.4; uvs[vertex * 2 + 1] = v * 1.8;
  }
  const stride = (columns + 1) * (rows + 1);
  for (let face = 0; face < 2; face++) for (let z = 0; z < rows; z++) for (let x = 0; x < columns; x++) {
    const a = face * stride + z * (columns + 1) + x, b = a + 1, c = a + columns + 1, d = c + 1;
    if (face === 0) { indices[index++] = a; indices[index++] = c; indices[index++] = b; indices[index++] = b; indices[index++] = c; indices[index++] = d; }
    else { indices[index++] = a; indices[index++] = b; indices[index++] = c; indices[index++] = b; indices[index++] = d; indices[index++] = c; }
  }
  for (let x = 0; x < columns; x++) {
    const a = x, b = x + 1, c = stride + x, d = c + 1;
    indices[index++] = a; indices[index++] = b; indices[index++] = c; indices[index++] = b; indices[index++] = d; indices[index++] = c;
    const topA = rows * (columns + 1) + x, topB = topA + 1, topC = stride + topA, topD = topC + 1;
    indices[index++] = topA; indices[index++] = topC; indices[index++] = topB; indices[index++] = topB; indices[index++] = topC; indices[index++] = topD;
  }
  for (let z = 0; z < rows; z++) for (const x of [0, columns]) {
    const a = z * (columns + 1) + x, b = a + columns + 1, c = stride + a, d = stride + b;
    indices[index++] = a; indices[index++] = b; indices[index++] = c; indices[index++] = b; indices[index++] = d; indices[index++] = c;
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(positions, 3)); geometry.setAttribute('uv', new T.BufferAttribute(uvs, 2));
  geometry.setIndex(new T.BufferAttribute(indices.subarray(0, index), 1)); geometry.computeVertexNormals();
  return finishColors(geometry, kind, seed);
}

function createMass(kind: 'boulder' | 'scree' | 'sea-stack', seed: number, lod: RockLOD): T.BufferGeometry {
  const detail = kind === 'scree' ? (lod === 0 ? 1 : 0) : lod === 0 ? 3 : lod === 1 ? 2 : 1;
  const geometry = new T.IcosahedronGeometry(1, detail);
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const noise = hash3(Math.round(x * 41), Math.round(y * 37), Math.round(z * 43), seed) - 0.5;
    const strata = Math.sin(y * 31 + noise * 5) * (kind === 'sea-stack' ? 0.045 : 0.035);
    let radial = 1 + noise * (kind === 'scree' ? 0.32 : 0.2) + strata;
    let scaleY = kind === 'sea-stack' ? 1.9 : kind === 'scree' ? 0.58 : 0.83;
    if (kind === 'sea-stack') radial *= 1 - Math.max(0, y) * 0.22;
    position.setXYZ(i, x * radial * (kind === 'scree' ? 0.9 : 1), y * radial * scaleY, z * radial * (kind === 'scree' ? 0.76 : 0.94));
  }
  position.needsUpdate = true; geometry.computeVertexNormals(); geometry.computeBoundingBox();
  return finishColors(geometry, kind, seed);
}

function createLog(seed: number, lod: RockLOD): T.BufferGeometry {
  const curve = new T.CatmullRomCurve3([
    new T.Vector3(-2.4, 0.08, 0), new T.Vector3(-0.8, 0.22, 0.08),
    new T.Vector3(0.9, 0.18, -0.08), new T.Vector3(2.5, 0.04, 0),
  ], false, 'centripetal');
  const geometry = loftAlongSpline(curve, (u, angle) => {
    const taper = 0.4 * (1 - 0.35 * u) * (1 + 0.06 * Math.sin(angle * 7 + seed));
    return new T.Vector2(Math.cos(angle) * taper, Math.sin(angle) * taper);
  }, lod === 0 ? 28 : lod === 1 ? 14 : 7, lod === 0 ? 12 : lod === 1 ? 8 : 6);
  return finishColors(geometry, 'fallen-log', seed);
}

export function createRockGeometry(kind: RockKind, seed: number, lod: RockLOD = 0): T.BufferGeometry {
  if (kind === 'limestone-cliff' || kind === 'granite-cliff') return createCliff(kind, seed, lod);
  if (kind === 'fallen-log') return createLog(seed, lod);
  return createMass(kind, seed, lod);
}

export function createRockMesh(kind: RockKind, seed: number, lod: RockLOD, material?: T.MeshStandardMaterial): T.Mesh<T.BufferGeometry, T.MeshStandardMaterial> {
  const ownsMaterial = material === undefined;
  const surface = material ?? new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, vertexColors: true });
  const mesh = new T.Mesh(createRockGeometry(kind, seed, lod), surface);
  mesh.name = `${kind}-lod${lod}`; mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.userData.ownsMaterial = ownsMaterial;
  return mesh;
}

export function disposeRockMesh(mesh: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>): void {
  mesh.geometry.dispose();
  if (mesh.userData.ownsMaterial) mesh.material.dispose();
  mesh.dispose();
}
