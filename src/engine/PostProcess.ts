import * as T from 'three';
import type { Capabilities } from './CapabilityProbe';
import { ExposureController } from './ExposureController';
import { QUALITY_PRESETS, type QualityPresetName } from './QualityPresets';
import { BLOOM_DOWN_FRAGMENT, BLOOM_PREFILTER_FRAGMENT, BLOOM_UP_FRAGMENT } from '../shaders/bloom.glsl';
import { EASU_FRAGMENT } from '../shaders/fsrUpscale.glsl';
import { FINAL_GRADE_FRAGMENT } from '../shaders/finalGrade.glsl';
import { FULLSCREEN_VERTEX, HALTON_23, TAA_FRAGMENT } from '../shaders/taa.glsl';

const targetType = (caps: Capabilities): T.TextureDataType => caps.hdrTargets ? T.HalfFloatType : T.UnsignedByteType;
const targetOptions = (type: T.TextureDataType, depthBuffer = false): T.RenderTargetOptions => ({
  type, format: T.RGBAFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter,
  depthBuffer, stencilBuffer: false, generateMipmaps: false,
});

export class PostProcess {
  readonly exposure = new ExposureController();
  private renderer: T.WebGLRenderer;
  private presetName: QualityPresetName;
  private preset: (typeof QUALITY_PRESETS)[QualityPresetName];
  private width = 1;
  private height = 1;
  private dpr = 1;
  private actualOutputDpr = 1;
  private outputWidth = 1;
  private outputHeight = 1;
  private renderWidth = 1;
  private renderHeight = 1;
  private sharpness: number;
  private exposureBias = 0;
  private speedBlur = 0;
  private gradeStrength=.32;
  private readonly reducedMotionQuery=matchMedia('(prefers-reduced-motion: reduce)');
  private frame = 0;
  private validHistory = false;
  private taaRead = 0;
  private disposed = false;
  private targetsReady = false;
  private readonly quadGeometry = new T.PlaneGeometry(2, 2);
  private readonly quad: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>;
  private readonly quadScene = new T.Scene();
  private readonly quadCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private sceneTarget!: T.WebGLRenderTarget;
  private readonly history: T.WebGLRenderTarget[] = [];
  private taaMaterial!: T.ShaderMaterial;
  private easuTarget!: T.WebGLRenderTarget;
  private easuMaterial!: T.ShaderMaterial;
  private finalMaterial!: T.ShaderMaterial;
  private prefilterMaterial!: T.ShaderMaterial;
  private downMaterial!: T.ShaderMaterial;
  private upMaterial!: T.ShaderMaterial;
  private readonly bloomDown: T.WebGLRenderTarget[] = [];
  private readonly bloomUp: T.WebGLRenderTarget[] = [];
  private readonly currentViewProj = new T.Matrix4();
  private readonly inverseViewProj = new T.Matrix4();
  private readonly previousViewProj = new T.Matrix4();
  private readonly baseProjection = new T.Matrix4();
  private readonly sourceTexel = new T.Vector2(1, 1);
  private readonly outputTexel = new T.Vector2(1, 1);

  constructor(renderer: T.WebGLRenderer, private caps: Capabilities) {
    this.renderer = renderer;
    this.presetName = caps.tier === 'ultra' ? 'high' : caps.tier;
    this.preset = QUALITY_PRESETS[this.presetName];
    this.sharpness = this.preset.sharpness;
    this.createMaterials();
    this.quad = new T.Mesh(this.quadGeometry, this.finalMaterial);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  private createMaterials(): void {
    const material = (fragmentShader: string, uniforms: T.ShaderMaterialParameters['uniforms']): T.ShaderMaterial =>
      new T.ShaderMaterial({ uniforms: uniforms ?? {}, vertexShader: FULLSCREEN_VERTEX, fragmentShader,
        depthTest: false, depthWrite: false, toneMapped: false });
    this.taaMaterial = material(TAA_FRAGMENT, {
      uCurrent: { value: null }, uHistory: { value: null }, uDepth: { value: null },
      uCurrentInvViewProj: { value: this.inverseViewProj }, uPreviousViewProj: { value: this.previousViewProj },
      uTexel: { value: this.sourceTexel }, uHistoryWeight: { value: 0.92 }, uHistoryValid: { value: 0 },
    });
    this.easuMaterial = material(EASU_FRAGMENT, {
      uInput: { value: null }, uInputSize: { value: new T.Vector2(1, 1) },
      uOutputSize: { value: new T.Vector2(1, 1) },
    });
    this.prefilterMaterial = material(BLOOM_PREFILTER_FRAGMENT, {
      uInput: { value: null }, uTexel: { value: new T.Vector2(1, 1) },
      uThreshold: { value: 1.45 }, uSoftKnee: { value: 0.28 },
    });
    this.downMaterial = material(BLOOM_DOWN_FRAGMENT, {
      uInput: { value: null }, uTexel: { value: new T.Vector2(1, 1) },
    });
    this.upMaterial = material(BLOOM_UP_FRAGMENT, {
      uInput: { value: null }, uLow: { value: null }, uTexel: { value: new T.Vector2(1, 1) },
    });
    this.finalMaterial = material(FINAL_GRADE_FRAGMENT, {
      uColor: { value: null }, uBloom: { value: null }, uTexel: { value: this.outputTexel },
      uResolution: { value: new T.Vector2(1, 1) }, uSharpness: { value: this.sharpness },
      uBloomStrength: { value: this.preset.bloomStrength }, uExposure: { value: 1 },
      uChromatic: { value: 0.1 }, uVignette: { value: 0.14 }, uGrain: { value: 0.004 },uGradeStrength:{value:this.gradeStrength},
      uSpeedFactor: { value: 0 }, uMotionBlur: { value: 0 }, uTime: { value: 0 },
      uSunScreenPos: { value: new T.Vector2() }, uGodRayStrength: { value: 0 }, uSceneDepth: { value: null },
      uCameraNearFar: { value: new T.Vector2(.2,12000) }, uAoStrength: { value: .28 },
    });
  }

  setRenderer(renderer: T.WebGLRenderer, caps: Capabilities): void {
    this.renderer = renderer;
    this.caps = caps;
  }

  get presetLabel(): string { return this.preset.label; }
  get internalResolution(): string { return `${this.renderWidth}×${this.renderHeight}`; }
  get outputResolution(): string { return `${this.outputWidth}×${this.outputHeight}`; }
  get outputDpr(): number { return this.actualOutputDpr; }
  get activePreset(): QualityPresetName { return this.presetName; }

  setPreset(name: QualityPresetName): void {
    const next = QUALITY_PRESETS[name];
    if (!next || this.disposed || next === this.preset) return;
    this.presetName = name;
    this.preset = next;
    this.setSharpness(next.sharpness);
    this.releaseTargets();
    this.resize(this.width, this.height, this.dpr);
  }

  setSharpness(value: number): void {
    this.sharpness = T.MathUtils.clamp(value, 0, 1);
    this.finalMaterial.uniforms.uSharpness.value = this.sharpness;
  }

  setExposureBias(value: number): void { this.exposureBias = T.MathUtils.clamp(value, -4, 4); }
  setManualExposureEV(value: number | null): void { this.exposure.setManualEV(value); }
  setSpeedBlur(value: number): void { this.speedBlur = T.MathUtils.clamp(value, 0, 1); }
  setGradeStrength(value:number):void{this.gradeStrength=T.MathUtils.clamp(value,0,1);this.finalMaterial.uniforms.uGradeStrength.value=this.gradeStrength}
  setSunRays(x: number, y: number, strength: number): void {
    const u = this.finalMaterial.uniforms;
    u.uSunScreenPos.value.set(x, y);
    u.uGodRayStrength.value = this.presetName==='potato'?0:strength;
  }

  resetHistory(): void { this.validHistory = false; }

  resize(width: number, height: number, dpr: number): void {
    if (this.disposed || (this.targetsReady && this.width === width && this.height === height && this.dpr === dpr)) return;
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.dpr = Math.max(0.25, dpr);
    const maxW = Math.max(1, this.caps.maxWidth);
    const maxH = Math.max(1, this.caps.maxHeight);
    const desktop = matchMedia('(any-pointer: fine)').matches;
    const fullHD = desktop && (this.presetName==='high'||this.presetName==='balanced');
    const fit = Math.min(1920/this.width,1080/this.height,maxW/this.width,maxH/this.height);
    const outputScale = Math.min(this.dpr,fullHD?fit:Infinity,
      this.preset.outputWidth / this.width, this.preset.outputHeight / this.height,
      maxW / this.width, maxH / this.height);
    this.outputWidth = Math.max(1, Math.floor(this.width * outputScale));
    this.outputHeight = Math.max(1, Math.floor(this.height * outputScale));
    this.actualOutputDpr = outputScale;
    this.renderer.setDrawingBufferSize(this.width, this.height, outputScale);
    const scale = T.MathUtils.clamp(this.preset.renderScale, this.preset.drsMinScale, this.preset.drsMaxScale);
    // Fit the scene inside FHD without stretching non-16:9 laptop screens.
    const floor = fullHD || (desktop && this.presetName==='ultra4k') ? fit : 0;
    this.renderWidth = Math.max(1, Math.min(maxW, Math.round(Math.max(this.width*floor, this.outputWidth * scale))));
    this.renderHeight = Math.max(1, Math.min(maxH, Math.round(Math.max(this.height*floor, this.outputHeight * scale))));
    this.releaseTargets();
    const type = targetType(this.caps);
    const depth = new T.DepthTexture(this.renderWidth, this.renderHeight, T.UnsignedIntType);
    depth.minFilter = T.NearestFilter;
    depth.magFilter = T.NearestFilter;
    this.sceneTarget = new T.WebGLRenderTarget(this.renderWidth, this.renderHeight,
      { ...targetOptions(type, true), depthTexture: depth });
    if (this.preset.taa) {
      this.history.push(new T.WebGLRenderTarget(this.renderWidth, this.renderHeight, targetOptions(type)),
        new T.WebGLRenderTarget(this.renderWidth, this.renderHeight, targetOptions(type)));
    }
    this.easuTarget = new T.WebGLRenderTarget(this.outputWidth, this.outputHeight, targetOptions(type));
    const count = this.preset.bloomMips;
    let bw = Math.max(1, this.renderWidth >> 1), bh = Math.max(1, this.renderHeight >> 1);
    for (let i = 0; i < count; i++) {
      this.bloomDown.push(new T.WebGLRenderTarget(bw, bh, targetOptions(type)));
      if (i < count - 1) this.bloomUp.push(new T.WebGLRenderTarget(bw, bh, targetOptions(type)));
      bw = Math.max(1, bw >> 1); bh = Math.max(1, bh >> 1);
    }
    this.targetsReady = true;
    this.validHistory = false;
    this.sourceTexel.set(1 / this.renderWidth, 1 / this.renderHeight);
    this.outputTexel.set(1 / this.outputWidth, 1 / this.outputHeight);
    this.easuMaterial.uniforms.uInputSize.value.set(this.renderWidth, this.renderHeight);
    this.easuMaterial.uniforms.uOutputSize.value.set(this.outputWidth, this.outputHeight);
    this.finalMaterial.uniforms.uResolution.value.set(this.outputWidth, this.outputHeight);
    this.finalMaterial.uniforms.uBloomStrength.value = this.preset.bloomStrength;
    this.prefilterMaterial.uniforms.uThreshold.value = this.caps.hdrTargets ? 1.45 : 1.05;
  }

  private releaseTargets(): void {
    if (!this.targetsReady) return;
    this.sceneTarget.dispose();
    for (const target of this.history) target.dispose();
    this.history.length = 0;
    this.easuTarget.dispose();
    for (const target of this.bloomDown) target.dispose();
    for (const target of this.bloomUp) target.dispose();
    this.bloomDown.length = 0; this.bloomUp.length = 0;
    this.targetsReady = false;
  }

  contextLost(): void {
    this.releaseTargets();
    this.validHistory = false;
  }

  render(scene: T.Scene, camera: T.Camera, dt: number): void {
    if (this.disposed || !this.targetsReady) return;
    const renderer = this.renderer;
    if (this.preset.taa) {
      // Resolve onto a stable pixel grid: only the scene sample is jittered.
      camera.updateMatrixWorld();
      this.baseProjection.copy(camera.projectionMatrix);
      this.currentViewProj.multiplyMatrices(this.baseProjection, camera.matrixWorldInverse);
      this.inverseViewProj.copy(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
      const jitter = HALTON_23[this.frame % HALTON_23.length];
      const jx = jitter[0] * 2 / this.renderWidth;
      const jy = jitter[1] * 2 / this.renderHeight;
      camera.projectionMatrix.elements[8] += jx;
      camera.projectionMatrix.elements[9] += jy;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
    renderer.setRenderTarget(this.sceneTarget);
    try {
      renderer.render(scene, camera);
    } finally {
      if (this.preset.taa) {
        camera.projectionMatrix.copy(this.baseProjection);
        camera.projectionMatrixInverse.copy(this.baseProjection).invert();
      }
    }

    let color = this.sceneTarget.texture;
    if (this.preset.taa) {
      const write = 1 - this.taaRead;
      const u = this.taaMaterial.uniforms;
      u.uCurrent.value = this.sceneTarget.texture;
      u.uHistory.value = this.history[this.taaRead].texture;
      u.uDepth.value = this.sceneTarget.depthTexture;
      u.uHistoryValid.value = this.validHistory ? 1 : 0;
      this.quad.material = this.taaMaterial;
      renderer.setRenderTarget(this.history[write]);
      renderer.render(this.quadScene, this.quadCamera);
      color = this.history[write].texture;
      this.taaRead = write;
      this.validHistory = true;
      this.previousViewProj.copy(this.currentViewProj);
    }

    if(this.preset.bloomMips)this.renderBloom(color);
    const exposure = this.exposure.update(renderer, color, Math.min(dt, 0.05), this.exposureBias);
    if (this.renderWidth !== this.outputWidth || this.renderHeight !== this.outputHeight) {
      this.easuMaterial.uniforms.uInput.value = color;
      this.quad.material = this.easuMaterial;
      renderer.setRenderTarget(this.easuTarget);
      renderer.render(this.quadScene, this.quadCamera);
      color = this.easuTarget.texture;
    }
    const final = this.finalMaterial.uniforms;
    final.uColor.value = color;
    final.uSceneDepth.value = this.sceneTarget.depthTexture;
    final.uBloom.value = this.preset.bloomMips?this.bloomTexture:color;
    final.uExposure.value = exposure;
    final.uSpeedFactor.value = this.speedBlur;
    final.uMotionBlur.value = this.preset.motionBlur&&!this.reducedMotion()?1:0;
    final.uTime.value += dt * 60;
    if(camera instanceof T.PerspectiveCamera&&this.presetName!=='potato'){
      (final.uCameraNearFar.value as T.Vector2).set(camera.near,camera.far);
      final.uAoStrength.value=this.presetName==='performance'?.12:this.presetName==='balanced'?.2:.28;
    }else final.uAoStrength.value=0;
    this.quad.material = this.finalMaterial;
    renderer.setRenderTarget(null);
    renderer.render(this.quadScene, this.quadCamera);
    this.frame++;
  }

  private reducedMotion():boolean{return this.reducedMotionQuery.matches}

  private get bloomTexture(): T.Texture {
    const last = this.bloomDown.length - 1;
    return last > 0 ? this.bloomUp[0].texture : this.bloomDown[0].texture;
  }

  private renderBloom(color: T.Texture): void {
    const pre = this.prefilterMaterial.uniforms;
    pre.uInput.value = color;
    pre.uTexel.value.set(1 / this.renderWidth, 1 / this.renderHeight);
    this.quad.material = this.prefilterMaterial;
    this.renderer.setRenderTarget(this.bloomDown[0]);
    this.renderer.render(this.quadScene, this.quadCamera);
    for (let i = 1; i < this.bloomDown.length; i++) {
      const input = this.bloomDown[i - 1];
      this.downMaterial.uniforms.uInput.value = input.texture;
      this.downMaterial.uniforms.uTexel.value.set(1 / input.width, 1 / input.height);
      this.quad.material = this.downMaterial;
      this.renderer.setRenderTarget(this.bloomDown[i]);
      this.renderer.render(this.quadScene, this.quadCamera);
    }
    if (this.bloomDown.length > 1) {
      for (let i = this.bloomDown.length - 2; i >= 0; i--) {
        const input = this.bloomDown[i];
        const low = i === this.bloomDown.length - 2 ? this.bloomDown[i + 1] : this.bloomUp[i + 1];
        this.upMaterial.uniforms.uInput.value = input.texture;
        this.upMaterial.uniforms.uLow.value = low.texture;
        this.upMaterial.uniforms.uTexel.value.set(1 / input.width, 1 / input.height);
        this.quad.material = this.upMaterial;
        this.renderer.setRenderTarget(this.bloomUp[i]);
        this.renderer.render(this.quadScene, this.quadCamera);
      }
    }
  }

  private releasePasses(): void {
    this.taaMaterial.dispose(); this.easuMaterial.dispose(); this.finalMaterial.dispose();
    this.prefilterMaterial.dispose(); this.downMaterial.dispose(); this.upMaterial.dispose();
    this.quadGeometry.dispose(); this.quad.dispose();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.releaseTargets();
    this.exposure.dispose();
    this.releasePasses();
  }
}
