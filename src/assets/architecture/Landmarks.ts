import * as T from 'three';
import { StaticBatch, copper, glass, iron, lamp, limestone, TAU, vec } from './StaticBatch';

export function lighthouse(foundation: number): StaticBatch {
  const b = new StaticBatch(), red = 0xc13e28;
  b.tower(0x70685a, 0, 0, -foundation, 0, 8, 8);
  b.tower(limestone, 0, 0, 0, 1.2, 8.3, 7.7);
  for (let i = 0; i < 5; i++) {
    const r = 6 - .55 * i, y = 1.2 + i * 6;
    b.tower(i % 2 ? red : limestone, 0, 0, y, y + 6, r, r - .55, 40);
    const a = i * 1.65;
    b.box(i ? glass : iron, Math.sin(a) * (r - .2), y + 1.55, Math.cos(a) * (r - .2), i ? .9 : 2, i ? 1.7 : 3.1, .34, a);
  }
  b.tower(iron, 0, 0, 31.2, 32.2, 3.25, 5.3, 40);
  b.tower(limestone, 0, 0, 32.2, 32.6, 5.3, 5.3, 40);
  for (let j = 0; j < 20; j++) {
    const a = j * TAU / 20, x = Math.sin(a), z = Math.cos(a);
    b.tower(iron, x * 5, z * 5, 32.6, 34, .075, .075, 6);
    if (j % 2 === 0) b.tower(iron, x * 3, z * 3, 32.6, 37, .13, .13, 8);
  }
  for (const y of [33.3, 34]) b.add(new T.TorusGeometry(5, .07, 6, 40).rotateX(Math.PI / 2), iron, 0, y);
  for (let i = 0; i < 6; i++) b.tower(lamp, 0, 0, 32.65 + i * .72, 33.35 + i * .72, 2.45, 2.1);
  b.tower(iron, 0, 0, 36.95, 37.4, 3.8);
  b.add(new T.LatheGeometry([[3.9,37.4],[3.6,38],[2.5,39.3],[1.3,40],[.3,40.5],[.02,41.6]].map(p=>new T.Vector2(p[0],p[1])), 40), red);
  return b;
}

export function observatory(foundation: number): StaticBatch {
  const b = new StaticBatch(), radius = 12.5;
  b.tower(0x7d766c, 0, 0, -foundation, 0, 16, 16, 32);
  b.tower(limestone, 0, 0, 0, 7, 14, 13, 32);
  b.tower(glass, 0, 0, 7, 9.4, 12.8, 12.8, 32);
  b.tower(copper, 0, 0, 9.4, 10, 13.7, 13.7, 32);
  for (let i = 0; i < 24; i++) {
    const a = i * TAU / 24;
    b.tower(iron, 12.85 * Math.sin(a), 12.85 * Math.cos(a), 7, 9.5, .14, .14, 6);
    b.tower(0xb9a98c, 13.3 * Math.sin(a), 13.3 * Math.cos(a), 0, 7, 1, .4, 6);
  }
  // Two hemispheric shutters slide apart around the telescope slot.
  for (const s of [-1, 1]) {
    const section = new T.SphereGeometry(radius, 36, 20, s === 1 ? Math.PI / 2 : -Math.PI / 2, Math.PI, 0, Math.PI / 2);
    b.add(section, 0x73949b, s * 1.2, 10);
    for (let k = 0; k < 5; k++) {
      const arc = new T.TorusGeometry(radius, .16, 6, 36, Math.PI).rotateY(Math.PI / 2 + s * k * .36);
      b.add(arc, copper, s * 1.2, 10);
    }
  }
  b.tower(iron, 0, 0, 10, 14, 2.2, 1.1);
  b.beam(iron, vec(0, 14, 0), vec(0, 22, 12), 1.02, 20);
  b.beam(copper, vec(0, 21, 10.5), vec(0, 22, 12), 1.32, 20);
  b.beam(glass, vec(0, 22, 12), vec(0, 22.1, 12.15), 1.13, 20);
  return b;
}

/** Closed, irregular coastlines and asymmetric multi-peak spurs, with directional snow lines. */
export function vista(seed: number, peak: number): T.BufferGeometry {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const count = 128, rings = 24, tint = new T.Color(), base = new T.Color(0x71869b), rock = new T.Color(0x9b9a91), snow = new T.Color(0xe1e7ec);
  for (let j = 0; j <= rings; j++) for (let i = 0; i < count; i++) {
    const a = i * TAU / count, t = j / rings;
    const r=1-t*.985,u=r*Math.cos(a),v=r*Math.sin(a);
    const swell=.74+.15*Math.sin(10*u+seed*.8)+.095*Math.cos(19*u-6*v+seed)+.034*Math.sin(44*u+9*v);
    const h=-29+peak*(1-r*r)*swell;
    positions.push(1130*u+125*t,h,505*v+95*Math.sin(u*5+seed));
    const upper=T.MathUtils.smoothstep(h/peak,.56,.9);
    tint.copy(base).lerp(rock,T.MathUtils.smoothstep(h/peak,.08,.48)).lerp(snow,upper);
    const sunAzimuth=seed*.07+.65,face=.5+.5*Math.cos(a-sunAzimuth);
    tint.multiplyScalar(.78+.18*face+.04*Math.max(0,Math.sin(a*2.7+seed)));
    colors.push(tint.r, tint.g, tint.b);
    if (j < rings) {
      const v = j * count + i, w = j * count + (i + 1) % count;
      // The old winding pointed down and into the ridge. MeshStandardMaterial
      // therefore lit these closed silhouettes from the dark side, producing
      // near-black triangular cut-outs against the horizon.
      indices.push(v, v + count, w, w, v + count, w + count);
    }
  }
  const crown = positions.length / 3;
  positions.push(125,positions[positions.length-2],95*Math.sin(seed));
  tint.copy(base).lerp(rock, .72).lerp(snow, .18);
  colors.push(tint.r, tint.g, tint.b);
  const top = rings * count;
  for (let i = 0; i < count; i++) indices.push(crown, top + (i + 1) % count, top + i);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  g.setIndex(indices); g.computeVertexNormals(); g.computeBoundingSphere(); return g;
}
