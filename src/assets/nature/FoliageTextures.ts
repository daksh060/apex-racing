import * as T from 'three';

export const FOLIAGE_TEXTURE_KINDS = [
  'bark-pine', 'bark-olive', 'bark-palm', 'pine-bough', 'cypress-spray',
  'olive-cluster', 'palm-frond', 'grass-cluster', 'poppy', 'lavender', 'daisy',
] as const;
export type FoliageTextureKind = typeof FOLIAGE_TEXTURE_KINDS[number];

export interface FoliageTextureSet {
  readonly kind: FoliageTextureKind;
  readonly albedo: T.CanvasTexture;
  readonly cardAlbedo: T.CanvasTexture;
  readonly normal: T.CanvasTexture;
  readonly roughness: T.CanvasTexture;
  dispose(): void;
}

const greenPalettes: Partial<Record<FoliageTextureKind, readonly [string, string, string]>> = {
  'pine-bough': ['#203b2b', '#355b38', '#597b46'],
  'cypress-spray': ['#294631', '#40633d', '#6b8150'],
  'olive-cluster': ['#435438', '#78804c', '#a5a16b'],
  'palm-frond': ['#286344', '#478151', '#83a663'],
  'grass-cluster': ['#516839', '#80934d', '#b0aa62'],
  poppy: ['#42623c', '#dd472f', '#f1a84f'],
  lavender: ['#45633d', '#8072b2', '#b5a3d3'],
  daisy: ['#48653d', '#f0e8ce', '#e4a943'],
};

function makeCanvas(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  return canvas;
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function leafPath(ctx: CanvasRenderingContext2D, x: number, y: number, length: number, width: number, angle: number): void {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
  ctx.beginPath(); ctx.moveTo(0, 0);
  ctx.bezierCurveTo(length * 0.26, -width, length * 0.78, -width * 0.82, length, 0);
  ctx.bezierCurveTo(length * 0.74, width * 0.82, length * 0.25, width, 0, 0);
  ctx.closePath(); ctx.fill();
  ctx.lineWidth = Math.max(0.65, width * 0.11); ctx.strokeStyle = 'rgba(29,48,31,.56)'; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(length * 0.88, 0);
  ctx.lineWidth = Math.max(0.65, width * 0.09); ctx.strokeStyle = 'rgba(212,204,149,.5)'; ctx.stroke();
  ctx.restore();
}

function drawBark(ctx: CanvasRenderingContext2D, size: number, kind: FoliageTextureKind, random: () => number): void {
  const palette = kind === 'bark-palm' ? ['#65513a', '#a47b4d', '#d0ac6d'] :
    kind === 'bark-olive' ? ['#443a2e', '#796345', '#ae8e5f'] : ['#352f27', '#69533c', '#92734d'];
  ctx.fillStyle = palette[0]; ctx.fillRect(0, 0, size, size);
  const palm = kind === 'bark-palm';
  for (let i = 0; i < 58; i++) {
    const x = random() * size, y = random() * size, h = size * (0.04 + random() * 0.24);
    ctx.strokeStyle = palette[1 + (i % 2)]; ctx.globalAlpha = 0.22 + random() * 0.42;
    ctx.lineWidth = palm ? 1.2 + random() * 2 : 1 + random() * 3;
    if (palm) {
      ctx.beginPath(); ctx.ellipse(x, y, size * (0.12 + random() * 0.25), 2 + random() * 3,
        (random() - 0.5) * 0.6, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.bezierCurveTo(x + 8, y + h * 0.3, x - 6, y + h * 0.7, x + (random() - 0.5) * 12, y + h); ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  if (palm) for (let y = 12; y < size; y += 31) {
    ctx.strokeStyle = 'rgba(33,34,27,.65)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(size * 0.5, y, size * 0.48, 4, 0, 0, Math.PI * 2); ctx.stroke();
  }
}

function drawPineBough(ctx: CanvasRenderingContext2D, size: number, random: () => number, colors: readonly string[]): void {
  const mid = size * 0.51;
  ctx.strokeStyle = '#5e4a33'; ctx.lineWidth = size * 0.035; ctx.beginPath();
  ctx.moveTo(size * 0.08, size * 0.78); ctx.quadraticCurveTo(size * 0.48, size * 0.56, size * 0.91, size * 0.25); ctx.stroke();
  for (let i = 0; i < 114; i++) {
    const t = i / 114, x = size * (0.1 + t * 0.78), centerY = size * (0.77 - t * 0.5);
    for (const side of [-1, 1]) {
      const length = size * (0.07 + random() * 0.14);
      ctx.strokeStyle = colors[Math.floor(random() * colors.length)]; ctx.lineWidth = 1 + random() * 1.6;
      ctx.beginPath(); ctx.moveTo(x, centerY); ctx.lineTo(x + length * 0.62, centerY + side * length); ctx.stroke();
    }
  }
  ctx.fillStyle = colors[1]; ctx.beginPath(); ctx.arc(mid, size * 0.52, size * 0.012, 0, Math.PI * 2); ctx.fill();
}

function drawCypress(ctx: CanvasRenderingContext2D, size: number, random: () => number, colors: readonly string[]): void {
  const cx = size * 0.5;
  ctx.strokeStyle = '#675039'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(cx, size * 0.93); ctx.lineTo(cx, size * 0.08); ctx.stroke();
  for (let row = 0; row < 34; row++) {
    const y = size * (0.12 + row * 0.021), width = size * (0.025 + row * 0.0047);
    for (let side = -1; side <= 1; side += 2) {
      const x = cx + side * width * (0.3 + random() * 0.6);
      ctx.fillStyle = colors[Math.floor(random() * colors.length)];
      leafPath(ctx, x, y, width * (0.28 + random() * 0.2), size * 0.013, side * (0.04 + random() * 0.18));
    }
  }
}

function drawOlive(ctx: CanvasRenderingContext2D, size: number, random: () => number, colors: readonly string[]): void {
  ctx.strokeStyle = '#65523a'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(size * 0.5, size * 0.93); ctx.quadraticCurveTo(size * 0.38, size * 0.55, size * 0.54, size * 0.19); ctx.stroke();
  for (let i = 0; i < 74; i++) {
    const x = size * (0.16 + random() * 0.68), y = size * (0.15 + random() * 0.67);
    const length = size * (0.08 + random() * 0.075);
    ctx.fillStyle = colors[Math.floor(random() * colors.length)];
    leafPath(ctx, x, y, length, length * 0.15, (random() - 0.5) * Math.PI);
    if (i % 7 === 0) { ctx.fillStyle = '#51563b'; ctx.beginPath(); ctx.ellipse(x + length, y, 2.2, 3.4, 0.3, 0, Math.PI * 2); ctx.fill(); }
  }
}

function drawPalm(ctx: CanvasRenderingContext2D, size: number, random: () => number, colors: readonly string[]): void {
  const rootX = size * 0.48, rootY = size * 0.95;
  ctx.strokeStyle = '#8b6844'; ctx.lineWidth = 4; ctx.beginPath();
  ctx.moveTo(rootX, rootY); ctx.bezierCurveTo(size * 0.33, size * 0.68, size * 0.61, size * 0.38, size * 0.55, size * 0.18); ctx.stroke();
  for (let frond = 0; frond < 8; frond++) {
    const angle = frond / 8 * Math.PI * 2, length = size * (0.31 + random() * 0.08);
    const ex = size * 0.55 + Math.cos(angle) * length, ey = size * 0.18 + Math.sin(angle) * length * 0.65;
    ctx.strokeStyle = '#c9a978'; ctx.lineWidth = 2.4; ctx.beginPath();
    ctx.moveTo(size * 0.55, size * 0.18); ctx.quadraticCurveTo(size * 0.55 + Math.cos(angle) * length * 0.35, size * 0.18 - length * 0.48, ex, ey); ctx.stroke();
    for (let q = 1; q <= 15; q++) {
      const t = q / 16, x = size * 0.55 + (ex - size * 0.55) * t, y = size * 0.18 + (ey - size * 0.18) * t - Math.sin(t * Math.PI) * length * 0.3;
      const leaflet = length * (0.2 * (1 - t) + 0.035);
      ctx.fillStyle = colors[Math.floor(random() * colors.length)];
      leafPath(ctx, x, y, leaflet, leaflet * 0.11, angle + (q % 2 ? 1 : -1) * 0.72);
    }
  }
}

function drawGrass(ctx: CanvasRenderingContext2D, size: number, random: () => number, colors: readonly string[]): void {
  const ground = size * 0.91;
  for (let i = 0; i < 17; i++) {
    const x = size * (0.12 + random() * 0.76), h = size * (0.22 + random() * 0.55), lean = (random() - 0.5) * size * 0.2;
    ctx.strokeStyle = colors[Math.floor(random() * colors.length)]; ctx.lineWidth = 2 + random() * 2;
    ctx.beginPath(); ctx.moveTo(x, ground); ctx.quadraticCurveTo(x + lean * 0.18, ground - h * 0.6, x + lean, ground - h); ctx.stroke();
  }
}

function drawWildflower(kind: FoliageTextureKind, ctx: CanvasRenderingContext2D, size: number, random: () => number, colors: readonly string[]): void {
  const cx = size * 0.5, stemTop = size * 0.25, stemBase = size * 0.95;
  ctx.strokeStyle = '#477047'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(cx, stemBase); ctx.quadraticCurveTo(cx - size * 0.1, size * 0.63, cx, stemTop); ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const y = size * (0.55 + i * 0.08), side = i % 2 ? 1 : -1;
    ctx.fillStyle = '#567d48'; leafPath(ctx, cx, y, size * 0.17, size * 0.045, side * 0.4);
  }
  if (kind === 'lavender') {
    for (let i = 0; i < 23; i++) {
      const t = i / 23, y = stemTop + t * size * 0.3;
      ctx.fillStyle = colors[Math.floor(random() * colors.length)];
      ctx.beginPath(); ctx.ellipse(cx + (random() - 0.5) * size * 0.09, y, size * 0.028, size * 0.047, random() * 0.5, 0, Math.PI * 2); ctx.fill();
    }
  } else {
    const petals = kind === 'poppy' ? 7 : 12, radius = size * 0.115;
    for (let i = 0; i < petals; i++) {
      const angle = i / petals * Math.PI * 2;
      ctx.fillStyle = colors[Math.floor(random() * colors.length)]; ctx.beginPath();
      ctx.ellipse(cx + Math.cos(angle) * radius * 0.7, stemTop + Math.sin(angle) * radius * 0.7,
        radius * (kind === 'poppy' ? 0.72 : 0.42), radius * (kind === 'poppy' ? 0.46 : 0.8), angle, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = kind === 'daisy' ? '#c99a39' : '#523b2a'; ctx.beginPath(); ctx.arc(cx, stemTop, radius * 0.34, 0, Math.PI * 2); ctx.fill();
  }
}

function drawTexture(kind: FoliageTextureKind, size: number, seed: number): HTMLCanvasElement {
  const canvas = makeCanvas(size), context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas 2D is required for foliage textures');
  const random = seededRandom(seed), palette = greenPalettes[kind];
  if (!palette) drawBark(context, size, kind, random);
  else if (kind === 'pine-bough') drawPineBough(context, size, random, palette);
  else if (kind === 'cypress-spray') drawCypress(context, size, random, palette);
  else if (kind === 'olive-cluster') drawOlive(context, size, random, palette);
  else if (kind === 'palm-frond') drawPalm(context, size, random, palette);
  else if (kind === 'grass-cluster') drawGrass(context, size, random, palette);
  else drawWildflower(kind, context, size, random, palette);
  return canvas;
}

/** Compact cutout atlas matched to the individual leaf cards used by the tree meshes. */
function drawFoliageCard(kind: FoliageTextureKind, size: number, seed: number): HTMLCanvasElement {
  if (kind.startsWith('bark-')) return drawTexture(kind, size, seed);
  const canvas = makeCanvas(size), ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D is required for foliage card textures');
  const palette = greenPalettes[kind]!, random = seededRandom(seed);
  const color = (index: number): string => palette[(Math.abs(index) + Math.floor(random() * palette.length)) % palette.length];
  if (kind === 'grass-cluster') {
    ctx.fillStyle = palette[1]; ctx.beginPath(); ctx.moveTo(size * 0.46, size * 0.94);
    ctx.bezierCurveTo(size * 0.28, size * 0.67, size * 0.39, size * 0.29, size * 0.82, size * 0.08);
    ctx.bezierCurveTo(size * 0.67, size * 0.48, size * 0.67, size * 0.75, size * 0.54, size * 0.94);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = palette[2]; ctx.lineWidth = Math.max(1, size * 0.018); ctx.beginPath();
    ctx.moveTo(size * 0.5, size * 0.9); ctx.quadraticCurveTo(size * 0.53, size * 0.48, size * 0.75, size * 0.15); ctx.stroke();
  } else if (kind === 'olive-cluster' || kind === 'cypress-spray') {
    ctx.strokeStyle = '#66533a'; ctx.lineWidth = Math.max(1, size * 0.025); ctx.beginPath();
    ctx.moveTo(size * 0.12, size * 0.86); ctx.quadraticCurveTo(size * 0.5, size * 0.52, size * 0.88, size * 0.14); ctx.stroke();
    const count = kind === 'cypress-spray' ? 17 : 13;
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count, x = size * (0.12 + 0.76 * t), y = size * (0.86 - 0.72 * t);
      for (const side of [-1, 1]) {
        ctx.fillStyle = color(i + side); leafPath(ctx, x, y, size * (kind === 'cypress-spray' ? 0.2 : 0.24),
          size * (kind === 'cypress-spray' ? 0.065 : 0.075), side * (0.42 + random() * 0.28));
      }
    }
  } else if (kind === 'pine-bough' || kind === 'palm-frond') {
    ctx.strokeStyle = kind === 'pine-bough' ? '#69513a' : '#b29a69';
    ctx.lineWidth = Math.max(1, size * 0.025); ctx.beginPath();
    ctx.moveTo(size * 0.12, size * 0.86); ctx.quadraticCurveTo(size * 0.52, size * 0.54, size * 0.88, size * 0.13); ctx.stroke();
    const count = kind === 'pine-bough' ? 18 : 12;
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count, x = size * (0.12 + 0.76 * t), y = size * (0.86 - 0.73 * t);
      const length = size * (kind === 'pine-bough' ? 0.16 : 0.24) * (0.65 + 0.35 * Math.sin(Math.PI * t));
      for (const side of [-1, 1]) {
        ctx.fillStyle = color(i + side); leafPath(ctx, x, y, length, length * (kind === 'pine-bough' ? 0.19 : 0.12),
          side * (kind === 'pine-bough' ? 1.05 : 0.72));
      }
    }
  } else if (kind === 'poppy' || kind === 'lavender' || kind === 'daisy') {
    ctx.fillStyle = color(seed); ctx.beginPath();
    ctx.moveTo(size * 0.12, size * 0.5);
    ctx.bezierCurveTo(size * 0.3, size * 0.13, size * 0.72, size * 0.13, size * 0.88, size * 0.5);
    ctx.bezierCurveTo(size * 0.72, size * 0.87, size * 0.3, size * 0.87, size * 0.12, size * 0.5);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.42)'; ctx.lineWidth = Math.max(1, size * 0.012);
    ctx.beginPath(); ctx.moveTo(size * 0.16, size * 0.5); ctx.lineTo(size * 0.83, size * 0.5); ctx.stroke();
  } else {
    ctx.fillStyle = palette[1]; ctx.beginPath();
    ctx.ellipse(size * 0.5, size * 0.5, size * 0.3, size * 0.15, -Math.PI / 4, 0, Math.PI * 2); ctx.fill();
  }
  return canvas;
}

function dilateTransparentRgb(canvas: HTMLCanvasElement): void {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return;
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const source = image.data, copy = new Uint8ClampedArray(source);
  const width = canvas.width, height = canvas.height;
  let valid = new Uint8Array(width * height);
  for (let i = 0; i < valid.length; i++) valid[i] = source[i * 4 + 3] > 0 ? 1 : 0;
  for (let pass = 0; pass < 3; pass++) {
    const previous = new Uint8ClampedArray(copy), previousValid = valid;
    valid = new Uint8Array(previousValid);
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
      const pixel = y * width + x, at = pixel * 4;
      if (previousValid[pixel]) continue;
      for (let direction = 0; direction < 4; direction++) {
        const neighborPixel = direction === 0 ? pixel - 1 : direction === 1 ? pixel + 1 :
          direction === 2 ? pixel - width : pixel + width;
        const neighbor = neighborPixel * 4;
        if (previousValid[neighborPixel]) {
          copy[at] = previous[neighbor]; copy[at + 1] = previous[neighbor + 1]; copy[at + 2] = previous[neighbor + 2];
          valid[pixel] = 1;
          break;
        }
      }
    }
  }
  source.set(copy); context.putImageData(image, 0, 0);
}

function coverage(data: Uint8ClampedArray, threshold: number): number {
  let covered = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] / 255 >= threshold) covered++;
  return covered / (data.length / 4);
}

/** Build explicit alpha-coverage-preserving mip levels and dilate hidden RGB at cutout edges. */
function alphaCoverageMipmaps(base: HTMLCanvasElement, alphaTest = 0.36): HTMLCanvasElement[] {
  const baseContext = base.getContext('2d', { willReadFrequently: true });
  if (!baseContext) return [base];
  const targetCoverage = coverage(baseContext.getImageData(0, 0, base.width, base.height).data, alphaTest);
  const levels = [base];
  let previous = base;
  while (previous.width > 1 || previous.height > 1) {
    const next = makeCanvas(Math.max(1, previous.width >> 1));
    next.height = Math.max(1, previous.height >> 1);
    const context = next.getContext('2d', { willReadFrequently: true });
    if (!context) break;
    context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high';
    context.drawImage(previous, 0, 0, next.width, next.height);
    const image = context.getImageData(0, 0, next.width, next.height), data = image.data;
    let low = 0, high = 8;
    for (let iteration = 0; iteration < 10; iteration++) {
      const scale = (low + high) * 0.5; let covered = 0;
      for (let i = 3; i < data.length; i += 4) if (Math.min(255, data[i] * scale) / 255 >= alphaTest) covered++;
      if (covered / (data.length / 4) < targetCoverage) low = scale; else high = scale;
    }
    const scale = (low + high) * 0.5;
    for (let i = 3; i < data.length; i += 4) data[i] = Math.min(255, data[i] * scale);
    context.putImageData(image, 0, 0); levels.push(next); previous = next;
  }
  return levels;
}

function makeCanvasTexture(canvas: HTMLCanvasElement, color: boolean, alphaTest: number): T.CanvasTexture {
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace;
  texture.wrapS = texture.wrapT = T.ClampToEdgeWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.mipmaps = alphaCoverageMipmaps(canvas, alphaTest);
  texture.generateMipmaps = false;
  texture.premultiplyAlpha = false;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

export function createFoliageTextureSet(
  kind: FoliageTextureKind,
  size = 256,
  seed = 71237,
): FoliageTextureSet {
  const safeSize = Math.max(32, Math.min(1024, Math.floor(size)));
  const albedoCanvas = drawTexture(kind, safeSize, seed);
  dilateTransparentRgb(albedoCanvas);
  const cardCanvas = drawFoliageCard(kind, safeSize, seed + 997);
  dilateTransparentRgb(cardCanvas);
  const normalCanvas = makeCanvas(safeSize), normalContext = normalCanvas.getContext('2d', { willReadFrequently: true });
  const roughnessCanvas = makeCanvas(safeSize), roughnessContext = roughnessCanvas.getContext('2d', { willReadFrequently: true });
  if (!normalContext || !roughnessContext) throw new Error('Canvas 2D is required for foliage maps');
  normalContext.fillStyle = 'rgb(128,128,255)'; normalContext.fillRect(0, 0, safeSize, safeSize);
  roughnessContext.fillStyle = kind.startsWith('bark-') ? 'rgb(232,232,232)' : 'rgb(196,196,196)';
  roughnessContext.fillRect(0, 0, safeSize, safeSize);
  const image = albedoCanvas.getContext('2d')!.getImageData(0, 0, safeSize, safeSize);
  for (const canvas of [normalCanvas, roughnessCanvas]) {
    const context = canvas.getContext('2d')!;
    const map = context.getImageData(0, 0, safeSize, safeSize);
    for (let i = 0; i < map.data.length; i += 4) map.data[i + 3] = image.data[i + 3];
    context.putImageData(map, 0, 0);
    dilateTransparentRgb(canvas);
  }
  return {
    kind,
    albedo: makeCanvasTexture(albedoCanvas, true, 0.36),
    cardAlbedo: makeCanvasTexture(cardCanvas, true, 0.36),
    normal: makeCanvasTexture(normalCanvas, false, 0.36),
    roughness: makeCanvasTexture(roughnessCanvas, false, 0.36),
    dispose() { this.albedo.dispose(); this.cardAlbedo.dispose(); this.normal.dispose(); this.roughness.dispose(); },
  };
}

export class FoliageTextureLibrary {
  private readonly sets = new Map<FoliageTextureKind, FoliageTextureSet>();
  constructor(size = 256, seed = 71237) {
    for (let i = 0; i < FOLIAGE_TEXTURE_KINDS.length; i++) {
      const kind = FOLIAGE_TEXTURE_KINDS[i];
      this.sets.set(kind, createFoliageTextureSet(kind, size, seed + i * 1013));
    }
  }
  get(kind: FoliageTextureKind): FoliageTextureSet {
    const texture = this.sets.get(kind);
    if (!texture) throw new Error(`Missing foliage texture: ${kind}`);
    return texture;
  }
  dispose(): void { for (const texture of this.sets.values()) texture.dispose(); this.sets.clear(); }
}
