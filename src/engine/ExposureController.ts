import * as T from 'three';
import { FULLSCREEN_VERTEX } from '../shaders/taa.glsl';
import { LUMINANCE_FRAGMENT } from '../shaders/finalGrade.glsl';

export class ExposureController {
  readonly target = new T.WebGLRenderTarget(1, 1, {
    type: T.UnsignedByteType, format: T.RGBAFormat, depthBuffer: false,
    minFilter: T.NearestFilter, magFilter: T.NearestFilter,
  });
  readonly material = new T.ShaderMaterial({
    uniforms: { uInput: { value: null } }, vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: LUMINANCE_FRAGMENT, depthTest: false, depthWrite: false, toneMapped: false,
  });
  private readonly scene = new T.Scene();
  private readonly geometry = new T.PlaneGeometry(2, 2);
  private readonly quad = new T.Mesh(this.geometry, this.material);
  ev100 = 0;
  private manualEV: number | null = null;
  private elapsed = 0;
  private pending = false;
  private disposed = false;
  private readonly pixels = new Uint8Array(4);

  constructor() { this.quad.frustumCulled = false; this.scene.add(this.quad); }

  setManualEV(value: number | null): void {
    this.manualEV = value === null ? null : T.MathUtils.clamp(value, -8, 16);
  }

  update(renderer: T.WebGLRenderer, color: T.Texture, dt: number, bias: number): number {
    this.elapsed += dt;
    if (this.manualEV !== null) {
      this.ev100 += (this.manualEV - this.ev100) * (1 - Math.exp(-dt * 4));
      return Math.pow(2, 0.526 + bias - this.ev100);
    }
    if (this.elapsed >= 0.25 && !this.pending && !this.disposed) {
      this.elapsed = 0;
      this.material.uniforms.uInput.value = color;
      renderer.setRenderTarget(this.target);
      renderer.render(this.scene, ExposureController.camera);
      renderer.setRenderTarget(null);
      this.pending = true;
      void renderer.readRenderTargetPixelsAsync(this.target, 0, 0, 1, 1, this.pixels)
        .then((pixels) => {
          if (this.disposed) return;
          const encoded = pixels[0] / 255;
          const logLuminance = encoded * 20 - 12;
          // EV100 = log2(8 * luminance). The multiplier above targets 18% gray.
          this.targetEV = T.MathUtils.clamp(logLuminance + 3, -8, 16);
        })
        .catch(() => { this.targetEV = 0; })
        .finally(() => { this.pending = false; });
    }
    const rate = this.targetEV > this.ev100 ? 3.2 : 0.75;
    this.ev100 += (this.targetEV - this.ev100) * (1 - Math.exp(-dt * rate));
    return Math.pow(2, 0.526 + bias - this.ev100);
  }

  private targetEV = 0;
  private static readonly camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  releaseGpu(): void {
    this.material.uniforms.uInput.value = null;
    this.target.dispose();
    this.material.dispose();
    this.geometry.dispose();
    this.quad.dispose();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.releaseGpu();
  }
}
