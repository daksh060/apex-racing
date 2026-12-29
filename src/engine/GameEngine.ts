import * as T from 'three';
import { AtmosphereSystem } from '../world/AtmosphereSystem';
import { CapabilityProbe, type Capabilities } from './CapabilityProbe';
import { PostProcess } from './PostProcess';
import { QUALITY_PRESETS, type QualityPreset, type QualityPresetName } from './QualityPresets';
import { ScratchPool } from './ScratchPool';

const STEP = 1 / 120;

export interface GameSystem {
  init?(engine: GameEngine): void;
  fixedUpdate?(dt: number): void;
  update?(dt: number, alpha: number): void;
  beforeRender?(dt: number): void;
  resize?(width: number, height: number, dpr: number): void;
  contextLost?(): void;
  contextRestored?(): void;
  qualityChanged?(preset: QualityPreset): void;
  dispose?(): void;
}

// Right-handed, Y up. Distances in meters, time in seconds.
export class GameEngine {
  readonly scene = new T.Scene();
  readonly camera = new T.PerspectiveCamera(54, 1, 0.2, 12000);
  readonly scratch = new ScratchPool();
  readonly postProcess: PostProcess;
  readonly atmosphere = new AtmosphereSystem();
  readonly renderTelemetry = { calls: 0, triangles: 0 };
  renderer: T.WebGLRenderer;
  readonly timing = { intervals: 0, elapsedMs: 0 };
  private readonly systems: GameSystem[] = [];
  private readonly events = new AbortController();
  get signal(): AbortSignal { return this.events.signal; }
  private resolution?: MediaQueryList;
  private width = 1;
  private height = 1;
  private lastTime = -1;
  private accumulator = 0;
  private lost = false;
  private disposed = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    readonly caps: Capabilities,
    private readonly status: (message: string) => void,
  ) {
    this.renderer = this.createRenderer();
    this.postProcess = new PostProcess(this.renderer, caps);
    this.renderer.shadowMap.enabled = caps.shadows && ['ultra4k','high'].includes(this.postProcess.activePreset);
    this.registerSystem(this.atmosphere);
    const options = { signal: this.events.signal };
    window.addEventListener('resize', this.resize, options);
    document.addEventListener('fullscreenchange', this.resize, options);
    document.addEventListener('visibilitychange', this.syncLoop, options);
    canvas.addEventListener('webglcontextlost', this.onLost, options);
    canvas.addEventListener('webglcontextrestored', this.onRestored, options);
    this.resize();
    this.syncLoop();
  }

  private createRenderer(): T.WebGLRenderer {
    const { canvas, caps } = this;
    if (!caps.gl || caps.gl.canvas !== canvas) throw new Error('WebGL2 canvas required');
    const renderer = new T.WebGLRenderer({
      canvas, context: caps.gl, powerPreference: 'high-performance', antialias: caps.msaa,
      // PostProcess owns all HDR buffers and performs the single sRGB conversion.
      outputBufferType: T.UnsignedByteType,
    });
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.NoToneMapping;
    renderer.shadowMap.enabled = caps.shadows && ['ultra4k','high'].includes(this.postProcess?.activePreset??'balanced');
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.info.autoReset = false;
    return renderer;
  }

  registerSystem(system: GameSystem): void {
    if (this.disposed || this.systems.includes(system)) throw new Error('Invalid registration');
    this.systems.push(system);
    system.init?.(this);
    system.qualityChanged?.(QUALITY_PRESETS[this.postProcess.activePreset]);
    system.resize?.(this.width, this.height, this.renderer.getPixelRatio());
  }

  unregisterSystem(system:GameSystem):void {
    const index=this.systems.indexOf(system);if(index<0)return;
    this.systems.splice(index,1);system.dispose?.();
  }

  setPreset(name: QualityPresetName): void {
    if (this.disposed || this.lost || name === this.postProcess.activePreset) return;
    this.postProcess.setPreset(name);
    this.renderer.shadowMap.enabled = this.caps.shadows && ['ultra4k','high'].includes(name);
    const preset = QUALITY_PRESETS[name];
    for (const system of this.systems) {
      system.qualityChanged?.(preset);
      system.resize?.(this.width, this.height, this.postProcess.outputDpr);
    }
  }

  private readonly frame = (now: number): void => {
    if (this.lost || this.disposed || !Number.isFinite(now)) return;
    const ms = this.lastTime < 0 ? 0 : Math.max(0, now - this.lastTime);
    this.lastTime = now;
    if (ms > 0) {
      this.timing.intervals++;
      this.timing.elapsedMs += ms;
    }
    const dt = Math.min(ms * 0.001, 0.05);
    this.accumulator += dt;
    const systems = this.systems;
    const count = systems.length;
    while (this.accumulator >= STEP) {
      for (let i = 0; i < count; i++) systems[i].fixedUpdate?.(STEP);
      this.accumulator -= STEP;
    }
    const alpha = this.accumulator / STEP;
    this.renderer.info.reset();
    for (let i = 0; i < count; i++) systems[i].update?.(dt, alpha);
    for (let i = 0; i < count; i++) systems[i].beforeRender?.(dt);
    this.postProcess.render(this.scene, this.camera, dt);
    this.renderTelemetry.calls = this.renderer.info.render.calls;
    this.renderTelemetry.triangles = this.renderer.info.render.triangles;
  };

  private readonly syncLoop = (): void => {
    if (this.lost || this.disposed) return;
    this.lastTime = -1;
    this.accumulator = 0;
    this.postProcess.resetHistory();
    this.renderer.setAnimationLoop(document.hidden ? null : this.frame);
  };

  private readonly resize = (): void => {
    if (this.lost || this.disposed) return;
    const w = this.width = Math.max(1, this.canvas.clientWidth);
    const h = this.height = Math.max(1, this.canvas.clientHeight);
    const c = this.caps;
    c.devicePixelRatio = window.devicePixelRatio || 1;
    const dpr = Math.min(c.devicePixelRatio, c.dprCap, c.maxWidth / w, c.maxHeight / h,
      Math.sqrt((3840 * 2160) / (w * h)));
    this.postProcess.resize(w, h, dpr);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    for (const system of this.systems) system.resize?.(w, h, this.postProcess.outputDpr);
    this.resolution?.removeEventListener('change', this.resize);
    this.resolution = matchMedia(`(resolution: ${c.devicePixelRatio}dppx)`);
    this.resolution.addEventListener('change', this.resize);
  };

  private readonly onLost = (event: Event): void => {
    event.preventDefault();
    this.lost = true;
    this.renderer.setAnimationLoop(null);
    this.status('Graphics paused. Waiting for WebGL2 to recover…');
    this.postProcess.contextLost();
    for (const system of this.systems) system.contextLost?.();
    this.renderer.dispose();
  };

  private readonly onRestored = (): void => {
    try {
      Object.assign(this.caps, CapabilityProbe.run(this.canvas));
      this.renderer = this.createRenderer();
      this.postProcess.setRenderer(this.renderer, this.caps);
      this.renderer.shadowMap.enabled = this.caps.shadows && ['ultra4k','high'].includes(this.postProcess.activePreset);
      this.lost = false;
      for (const system of this.systems) {
        system.contextRestored?.();
        system.qualityChanged?.(QUALITY_PRESETS[this.postProcess.activePreset]);
      }
      this.resize();
      this.status('');
      this.syncLoop();
    } catch (error) {
      this.dispose();
      this.status('Graphics recovery failed. Please reload the page.');
      console.error(error);
    }
  };

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (!this.lost) this.renderer.setAnimationLoop(null);
    this.events.abort();
    this.resolution?.removeEventListener('change', this.resize);
    for (let i = this.systems.length - 1; i >= 0; i--) this.systems[i].dispose?.();
    this.systems.length = 0;
    this.postProcess.dispose();
    this.scene.clear();
    if (!this.lost) this.renderer.dispose();
  }
}

// Removable material, lighting and meter-scale calibration scene.
export function installStudio(engine: GameEngine): void {
  const { scene, camera, scratch, atmosphere } = engine;
  const floor = new T.Mesh(new T.PlaneGeometry(68, 68),
    new T.MeshStandardMaterial({ color: 0x141c29, metalness: 0.55, roughness: 0.3 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  const grid = new T.GridHelper(68, 68, 0x8499b2, 0x586b84);
  grid.position.y = 0.002;
  grid.material.transparent = true;
  grid.material.opacity = 0.45;
  const base = new T.Mesh(new T.CylinderGeometry(2, 2.04, 0.16, 128),
    new T.MeshStandardMaterial({ color: 0x242c39, metalness: 0.75, roughness: 0.42 }));
  base.position.y = 0.08;
  base.castShadow = base.receiveShadow = true;
  const rim = new T.Mesh(new T.CylinderGeometry(2.03, 2.035, 0.018, 128, 1, true),
    new T.MeshBasicMaterial({ color: 0xff6125, toneMapped: false }));
  rim.position.y = 0.065;
  const sample = new T.Mesh(new T.TorusKnotGeometry(0.9, 0.27, 320, 48),
    new T.MeshPhysicalMaterial({ color: 0xff450c, metalness: 0.52, roughness: 0.24,
      clearcoat: 1, clearcoatRoughness: 0.12 }));
  sample.rotation.set(-0.25, 0, 0.48);
  sample.position.y = 1.87;
  sample.castShadow = sample.receiveShadow = true;

  const chrome = new T.Mesh(new T.SphereGeometry(.52,64,40),
    new T.MeshStandardMaterial({ color: 0xf7fbff, metalness: 1, roughness: .095 }));
  chrome.position.set(2.42,.55,-.35);
  chrome.castShadow = chrome.receiveShadow = true;
  const beaconMaterial = new T.MeshStandardMaterial({ color: 0x192333, metalness: 0.82, roughness: 0.16,
    emissive: 0x63aaff, emissiveIntensity: 16 });
  const beacon = new T.Mesh(new T.SphereGeometry(0.34, 48, 32), beaconMaterial);
  beacon.position.set(-2.48, 0.52, 0.1);
  beacon.castShadow = beacon.receiveShadow = true;
  const beaconLight = new T.PointLight(0x67aaff, 12, 8, 2);
  beaconLight.position.copy(beacon.position);

  const meshes = [floor, base, rim, sample, beacon, chrome];
  for (const mesh of meshes) atmosphere.applyHeightFog(mesh.material);
  atmosphere.applyHeightFog(grid.material);

  function releaseGpu(): void {
    for (const mesh of meshes) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
    grid.dispose();
    beaconLight.dispose();
  }

  let previous = -0.3;
  let angle = previous;
  engine.registerSystem({
    init() {
      scene.add(...meshes, grid, beaconLight);
    },
    fixedUpdate(dt) {
      previous = angle;
      angle += 0.12 * dt;
    },
    update(_dt, alpha) {
      const t = atmosphere.time, s = atmosphere.weather.state;
      const phase = previous + (angle - previous) * alpha;
      // Ease between viewpoints in the continuous cycle. Keep both discs away
      // from the central test object when they are near the horizon.
      const midnight = 1 - T.MathUtils.smoothstep(t.time, 1, 5) + T.MathUtils.smoothstep(t.time, 19, 24);
      const east = 1 - T.MathUtils.smoothstep(t.time, 7, 11);
      const moon = T.MathUtils.euclideanModulo(Math.atan2(-t.moonDir.x, -t.moonDir.z), Math.PI * 2) + .24;
      const a = T.MathUtils.lerp(-.16 + 2.98 * east, moon, midnight) + .04 * Math.sin(phase);
      camera.position.set(8.2 * Math.sin(a), 1.63, 8.2 * Math.cos(a));
      camera.lookAt(scratch.v3().set(0, 2.07 + .24 * midnight, 0));
      floor.material.roughness = .34 - s.wetness * .21;
      grid.material.opacity = .045 + .29 * t.daylight + .12 * t.twilight;
      beaconMaterial.emissiveIntensity = 1.2 + 10 * t.daylight + 3 * t.twilight;
      beaconLight.intensity = .7 + 8 * t.daylight + 2 * t.twilight;
      engine.postProcess.setExposureBias(-1.2 + .95 * t.daylight + .68 * t.twilight);
    },
    resize(w, h) {
      camera.zoom = Math.min(1, 0.85 * w / h);
      camera.updateProjectionMatrix();
    },
    contextLost: releaseGpu,
    dispose() {
      engine.postProcess.setExposureBias(0);
      scene.remove(...meshes, grid, beaconLight);
      releaseGpu();
    },
  });
}
