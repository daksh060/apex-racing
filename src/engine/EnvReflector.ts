import * as T from 'three';
import type { GameEngine, GameSystem } from './GameEngine';
import type { CarBuilder } from '../assets/cars/CarBuilder';

/** Six-face staggered reflection capture. A single face is rendered per frame;
 * PMREM is rebuilt only after a complete low-resolution capture. */
export class EnvReflector implements GameSystem {
  private readonly target = new T.WebGLCubeRenderTarget(64, { type: T.HalfFloatType, depthBuffer: true, generateMipmaps: false });
  private readonly camera = new T.CubeCamera(.1, 2600, this.target);
  private readonly position = new T.Vector3();
  private generator?: T.PMREMGenerator;
  private filtered?: ReturnType<T.PMREMGenerator['fromCubemap']>;
  private engine!: GameEngine;
  private face = 0;
  private elapsed = 0;
  private cycle = 0;
  private disposed = false;

  constructor(private readonly car: CarBuilder) {}

  init(engine: GameEngine): void {
    this.engine = engine;
    if (engine.caps.hdrTargets) this.generator = new T.PMREMGenerator(engine.renderer);
    this.camera.position.copy(this.car.root.position); this.camera.updateMatrixWorld(true);
  }

  update(dt: number): void {
    if (this.disposed || !this.engine) return;
    // Balanced/High use the atmosphere probe as a stable car reflection. The
    // live six-face capture is reserved for the explicit Ultra preset so it
    // cannot add a full-world render pass to the normal driving budget.
    const preset=this.engine.postProcess.activePreset;
    if (!this.generator || (preset !== 'ultra4k' && preset !== 'high') || this.engine.scene.environment?.userData.externalHDR) return;
    this.elapsed += dt;
    if (this.elapsed < .18) return;
    this.elapsed = 0;
    this.car.root.getWorldPosition(this.position); this.camera.position.copy(this.position); this.camera.updateMatrixWorld(true);
    const renderer = this.engine.renderer, faceCamera = this.camera.children[this.face] as T.PerspectiveCamera;
    const visible = this.car.root.visible; this.car.root.visible = false;
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(this.target, this.face); renderer.clear(true, true, true); renderer.render(this.engine.scene, faceCamera);
    } finally { renderer.setRenderTarget(previous); this.car.root.visible = visible; }
    this.face++;
    if (this.face >= 6) {
      this.face = 0; this.cycle++;
      if (this.generator && (this.cycle === 1 || this.cycle % 8 === 0)) {
        this.filtered = this.generator.fromCubemap(this.target.texture,this.filtered);
        this.car.setEnvironment(this.filtered.texture);
      }
    }
  }

  qualityChanged():void {
    if(this.engine.postProcess.activePreset==='ultra4k'||this.engine.postProcess.activePreset==='high')return;
    if(!this.engine.scene.environment?.userData.externalHDR)this.car.setEnvironment(this.engine.caps.hdrTargets?this.engine.atmosphere.reflectionCube:null);
    this.filtered?.dispose();this.filtered=undefined;this.target.dispose();this.face=this.cycle=this.elapsed=0;
  }
  contextLost(): void {
    this.filtered?.dispose();this.filtered=undefined;this.generator?.dispose();this.generator=undefined;this.target.dispose();
  }
  contextRestored(): void {
    this.face=this.cycle=this.elapsed=0;
    if(this.engine.caps.hdrTargets)this.generator=new T.PMREMGenerator(this.engine.renderer);
    this.car.setEnvironment(this.engine.caps.hdrTargets?this.engine.atmosphere.reflectionCube:null);
  }

  dispose(): void {
    if (this.disposed) return; this.disposed = true;
    if (this.engine?.scene.environment === this.filtered?.texture) this.engine.scene.environment = null;
    this.filtered?.dispose(); this.generator?.dispose(); this.target.dispose(); this.camera.dispose();
  }
}
