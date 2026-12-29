import * as T from 'three';
import { mergeGeometriesSafe } from '../GeometryUtils';

export const TAU = Math.PI * 2;
export const vec = (x: number, y: number, z: number): T.Vector3 => new T.Vector3(x, y, z);
export const iron = 0x26373e, limestone = 0xe7d9bb, copper = 0xb87642, glass = 0x234859;
export const lamp = 0xffdb94;
const up = vec(0, 1, 0);

/** Local construction space. Collapse all shapes into at most two draws per site. */
export class StaticBatch {
  private readonly solid: T.BufferGeometry[] = [];
  private readonly lights: T.BufferGeometry[] = [];
  private readonly extras: T.Object3D[] = [];

  add(source: T.BufferGeometry, tint: number, x = 0, y = 0, z = 0, yaw = 0): void {
    const g = source.index ? source : source.setIndex(Array.from({ length: source.attributes.position.count }, (_, i) => i));
    if (!g.attributes.normal) g.computeVertexNormals();
    g.deleteAttribute('uv');
    if (yaw) g.rotateY(yaw);
    if (x || y || z) g.translate(x, y, z);
    if (!g.attributes.color) {
      const color = new T.Color(tint), count = g.attributes.position.count;
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
      g.setAttribute('color', new T.BufferAttribute(colors, 3));
    }
    (tint === lamp ? this.lights : this.solid).push(g);
  }

  box(tint: number, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0): void {
    this.add(new T.BoxGeometry(w, h, d), tint, x, y, z, yaw);
  }

  tower(tint: number, x: number, z: number, bottom: number, top: number, r0: number, r1 = r0, sides = 24): void {
    this.add(new T.CylinderGeometry(r1, r0, top - bottom, sides), tint, x, (top + bottom) / 2, z);
  }

  beam(tint: number, a: T.Vector3, b: T.Vector3, radius: number, sides = 6): void {
    const delta = b.clone().sub(a), length = delta.length();
    if (length < 1e-5) return;
    const g = new T.CylinderGeometry(radius, radius, length, sides);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(up, delta.normalize()));
    this.add(g, tint, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  }

  polygon(tint: number, points: T.Vector3[]): void {
    const g = new T.BufferGeometry().setFromPoints(points), indices: number[] = [];
    for (let i = 2; i < points.length; i++) indices.push(0, i - 1, i);
    this.add(g.setIndex(indices), tint);
  }

  /** Sweep an open cross section over the sampled road or canopy. */
  strip(tint: number, rows: T.Vector3[][]): void {
    const width = rows[0].length, indices: number[] = [];
    for (let j = 1; j < rows.length; j++) for (let i = 1; i < width; i++) {
      const d = j * width + i, a = d - width - 1;
      indices.push(a, a + 1, d, a, d, d - 1);
    }
    this.add(new T.BufferGeometry().setFromPoints(rows.flat()).setIndex(indices), tint);
  }

  /** Keep a non-batched object such as a live screen or a local light with the site. */
  addObject(object: T.Object3D): void { this.extras.push(object); }

  finish(parent: T.Group, name: string, solid: T.Material, light: T.Material, x = 0, y = 0, z = 0, yaw = 0): void {
    for (const pieces of [this.solid, this.lights]) {
      if (!pieces.length) continue;
      const geometry = mergeGeometriesSafe(pieces);
      for (const g of pieces) g.dispose();
      pieces.length = 0;
      const mesh = new T.Mesh(geometry, pieces === this.solid ? solid : light);
      mesh.name = name; mesh.position.set(x, y, z); mesh.rotation.y = yaw;
      mesh.castShadow = mesh.receiveShadow = pieces === this.solid;
      mesh.updateMatrix(); mesh.matrixAutoUpdate = false;
      parent.add(mesh);
    }
    // Lights, targets and screens are authored in the same site space as the batch.
    for(const object of this.extras) {
      object.position.applyAxisAngle(up,yaw);
      object.position.x+=x;object.position.y+=y;object.position.z+=z;
      object.rotateOnWorldAxis(up,yaw);
      parent.add(object);
    }
    this.extras.length=0;
  }
}
