const F2 = (Math.sqrt(3) - 1) * .5;
const G2 = (3 - Math.sqrt(3)) / 6;

export class Noise {
  private readonly perm = new Uint8Array(512);
  private readonly gradientX = new Float32Array(512);
  private readonly gradientY = new Float32Array(512);
  constructor(seed = 1) {
    let state = seed >>> 0 || 1;
    const random = (): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      const t = p[i]; p[i] = p[j]; p[j] = t;
    }
    for (let i = 0; i < 512; i++) {
      const index = p[i & 255];
      this.perm[i] = index;
      const a = index * Math.PI / 128;
      this.gradientX[i] = Math.cos(a);this.gradientY[i] = Math.sin(a);
    }
  }

  simplex2(x: number, y: number): number {
    const s = (x + y) * F2, i = Math.floor(x + s), j = Math.floor(y + s);
    const t = (i + j) * G2, x0 = x - (i - t), y0 = y - (j - t);
    const i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii=i&255,jj=j&255,iA=(ii+this.perm[jj])&511,iB=(ii+i1+this.perm[jj+j1])&511,iC=(ii+1+this.perm[jj+1])&511;
    let q=.5-x0*x0-y0*y0,a=q>0?q**4*(this.gradientX[iA]*x0+this.gradientY[iA]*y0):0;
    q=.5-x1*x1-y1*y1;a+=q>0?q**4*(this.gradientX[iB]*x1+this.gradientY[iB]*y1):0;
    q=.5-x2*x2-y2*y2;a+=q>0?q**4*(this.gradientX[iC]*x2+this.gradientY[iC]*y2):0;
    return 70*a;
  }

  value2(x: number, y: number): number {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = this.hash2(ix, iy), b = this.hash2(ix + 1, iy);
    const c = this.hash2(ix, iy + 1), d = this.hash2(ix + 1, iy + 1);
    return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
  }

  value3(x: number, y: number, z: number): number {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const fx = x - ix, fy = y - iy, fz = z - iz;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
    let low = 0, high = 0;
    for (let dz = 0; dz <= 1; dz++) {
      let rows = 0;
      for (let dy = 0; dy <= 1; dy++) {
        const a = this.hash3(ix, iy + dy, iz + dz), b = this.hash3(ix + 1, iy + dy, iz + dz);
        rows += (a + (b - a) * u) * (dy ? v : 1 - v);
      }
      if (dz) high = rows; else low = rows;
    }
    return low * (1 - w) + high * w;
  }

  fbm2(x: number, y: number, octaves = 5, lacunarity = 2, gain = .5): number {
    let sum = 0, amplitude = .5, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += this.simplex2(x, y) * amplitude; norm += amplitude;
      x *= lacunarity; y *= lacunarity; amplitude *= gain;
    }
    return sum / norm;
  }

  ridged2(x: number, y: number, octaves = 5): number {
    let sum = 0, amp = .56, norm = 0, weight = 1;
    for (let i = 0; i < octaves; i++) {
      const ridge = 1 - Math.abs(this.simplex2(x, y));
      const signal = ridge * ridge * weight;
      sum += signal * amp; norm += amp;
      weight = Math.max(0, Math.min(1, signal * 1.9));
      x *= 2.07; y *= 2.07; amp *= .5;
    }
    return sum / norm;
  }

  worley2(x: number, y: number): number {
    const ix = Math.floor(x), iy = Math.floor(y);
    let nearest = 8;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const gx = ix + dx, gy = iy + dy;
      const px = gx + this.hash2(gx, gy), py = gy + this.hash2(gx + 19, gy - 7);
      const ox = x - px, oy = y - py;
      nearest = Math.min(nearest, ox * ox + oy * oy);
    }
    return Math.sqrt(nearest) * 1.41421356;
  }

  warp2(x: number, y: number, amplitude: number, frequency = 1): number {
    const wx = this.simplex2(x * frequency + 17.1, y * frequency - 8.2);
    const wy = this.simplex2(x * frequency - 31.7, y * frequency + 42.6);
    return this.fbm2(x + wx * amplitude, y + wy * amplitude);
  }

  private hash2(x: number, y: number): number {
    return this.perm[(x & 255) + this.perm[y & 255]] / 255;
  }
  private hash3(x: number, y: number, z: number): number {
    return this.perm[(x & 255) + this.perm[(y & 255) + this.perm[z & 255]]] / 255;
  }
}
