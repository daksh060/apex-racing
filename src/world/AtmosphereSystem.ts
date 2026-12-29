import * as T from 'three';
import type { GameEngine, GameSystem } from '../engine/GameEngine';
import type { QualityPreset } from '../engine/QualityPresets';
import { DOME_VERTEX, SKY_FRAGMENT } from '../shaders/nishitaSky.glsl';
import { CLOUD_FRAGMENT, createCloudNoise } from '../shaders/volumetricClouds.glsl';
import { RAIN_VERTEX, RAIN_FRAGMENT } from '../shaders/rain.glsl';
import { Sky } from 'three/addons/objects/Sky.js';
import { TimeOfDay } from './TimeOfDay';
import { WeatherSystem } from './WeatherSystem';

function makeParticles(): T.InstancedBufferGeometry {
  const g = new T.InstancedBufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0], 3));
  g.setAttribute('uv', new T.Float32BufferAttribute([0,0, 1,0, 1,1, 0,1], 2));
  g.setIndex([0,1,2, 0,2,3]);
  g.instanceCount = 256;
  return g;
}

export class AtmosphereSystem implements GameSystem {
  readonly time = new TimeOfDay();
  readonly weather = new WeatherSystem();
  readonly windDir = new T.Vector2(.94,.34).normalize();
  private readonly fog = new T.FogExp2(0, .006);
  private readonly falloff = { value: .025 };
  private readonly key = new T.DirectionalLight();
  private readonly bounce = new T.HemisphereLight();
  private readonly flashTint = new T.Color(.63,.75,1);
  private readonly noise = createCloudNoise();
  readonly cloudUniforms = {
    uNoise: { value: this.noise }, uTime: { value: 0 }, uSun: { value: this.time.sunDir },
    uCoverage: { value: 0 }, uDensity: { value: 0 }, uWindDir: { value: this.windDir },
    uWindOffset: { value: new T.Vector2() }, uWindSpeed: { value: 0 },
  };
  private readonly u = {
    ...this.cloudUniforms, uEye: { value: new T.Vector3() }, uVelocity: { value: new T.Vector3() },
    uSkyColor: { value: this.time.skyColor }, uGround: { value: this.time.groundColor },
    uSunColor: { value: this.time.sunColor }, uMoon: { value: this.time.moonDir },
     uHorizon: { value: this.fog.color }, uDay: { value: 0 }, uDusk: { value: 0 },
    uMoonLight: { value: 0 }, uStorm: { value: 0 }, uRain: { value: 0 }, uMist: { value: 0 },
    uFlash: { value: 0 }, uTurbidity: { value: 0 }, uHumidity: { value: 0 },
    uInsideTunnel: { value: 0 }, uSteps: { value: 16 }, uSidereal: { value: 0 }, uLatitude: { value: 0 },
    uSamplePhase: { value: 0 }, uCloudShadowEnabled: { value: 1 },
  };
  private readonly sphere = new T.SphereGeometry(30000, 36, 24);
  private readonly sky = new T.Mesh(this.sphere, new T.ShaderMaterial({
    uniforms: this.u, vertexShader: DOME_VERTEX, fragmentShader: SKY_FRAGMENT,
    side: T.BackSide, depthWrite: false, toneMapped: false,
  }));
  private readonly clouds = new T.Mesh(this.sphere, new T.ShaderMaterial({
    uniforms: this.u, vertexShader: DOME_VERTEX, fragmentShader: CLOUD_FRAGMENT,
    side: T.BackSide, transparent: true, premultipliedAlpha: true, depthWrite: false, toneMapped: false,
  }));
  private readonly particles = new T.Mesh(makeParticles(), new T.ShaderMaterial({
    uniforms: this.u, vertexShader: RAIN_VERTEX, fragmentShader: RAIN_FRAGMENT,
    transparent: true, depthWrite: false, toneMapped: false,
  }));
  private readonly probeScene = new T.Scene();
  private readonly preetham=new Sky();
  private readonly probeSky = this.sky.clone();
  private readonly probeClouds = this.clouds.clone();
  private readonly probePreetham = new T.Mesh(this.preetham.geometry, this.preetham.material);
   private readonly probe = new T.WebGLCubeRenderTarget(128, { type: T.HalfFloatType, depthBuffer: false });
   private readonly cubeCamera = new T.CubeCamera(.1, 50000, this.probe);
  private readonly projected = new T.Vector3();
  private generator?: T.PMREMGenerator;
  private environment?: T.WebGLCubeRenderTarget;
  private engine!: GameEngine;
  private probeDue = 0;
  private probeFace = 0;
  private probeInProgress = false;
  private probeCaptured = false;
  private probeQuality: QualityPreset['label'] = 'BALANCED';
  private probeCoverage = -1;
  private probeDarkness = -1;
  private lastTime = -1;
  private maxDrops = 9000;
  private temporal = true;
  private disposed = false;
  private insideTunnel=false;
  get skyEnvironment():T.Texture|null{return this.environment?.texture??null}
  get sunLight():T.DirectionalLight{return this.key}
  get reflectionCube():T.CubeTexture{return this.probe.texture}
  get currentFogDensity():number{return this.weather.state.fogDensity}
  get currentHeightFalloff():number{return this.weather.state.heightFalloff}

  init(engine: GameEngine): void {
    this.engine = engine;
    this.sky.frustumCulled = this.clouds.frustumCulled = this.particles.frustumCulled = false;
    this.sky.name='Atmospheric procedural sky';this.clouds.name='Atmospheric volumetric cloud deck';
    this.sky.renderOrder = 1000; // opaque depth rejects hidden sky fragments
    this.clouds.renderOrder = -1000;
    this.particles.renderOrder = 1000;
    // r188 Sky bakes half-float cloud noise on first draw. Both sky models
    // use the game's weather-driven cloud deck, including on byte-only GPUs.
    this.preetham.material.uniforms.cloudCoverage.value=0;
    this.preetham.material.uniforms.noiseMap.value=null;
    this.preetham.material.onBeforeRender=()=>{};
    // The probe has no terrain. Replace the bright lower sky with reflected
    // ground light and roll off near-sun radiance before convolution.
    this.preetham.material.uniforms.groundTint={value:this.time.groundColor};
    this.preetham.material.fragmentShader='uniform vec3 groundTint;\n'+this.preetham.material.fragmentShader.replace(
      'gl_FragColor = vec4( texColor, 1.0 );', `
      vec3 skyLight=texColor/(1.+max(max(texColor.r,texColor.g),texColor.b)*.4);
      if(showSunDisc<.5) texColor=mix(groundTint,skyLight*.65,smoothstep(-.06,.14,direction.y));
      gl_FragColor=vec4(texColor,1.);`);
    this.preetham.material.toneMapped=false;
    this.preetham.name='Preetham atmospheric sky';
    for(const dome of [this.preetham,this.probePreetham]){
      dome.scale.setScalar(30000);dome.frustumCulled=false;dome.renderOrder=1000;dome.visible=false;
    }
    this.probeScene.add(this.probeSky,this.probePreetham,this.probeClouds);
    const shadow = this.key.shadow;
    shadow.camera.left = shadow.camera.bottom = -150;
    shadow.camera.right = shadow.camera.top = 150;
    shadow.camera.near = .5; shadow.camera.far = 720;
    shadow.camera.updateProjectionMatrix();
    shadow.normalBias = .018; shadow.bias = -.00014; shadow.radius = 2.5;
    this.key.castShadow = true;
    engine.scene.fog = this.fog;
    engine.scene.add(this.sky, this.clouds, this.preetham, this.particles, this.key, this.key.target, this.bounce);
    this.contextRestored();
  }

  /** Integrate exponential density between the camera and the surface. Compute
   * distance per pixel to keep large, sparsely tessellated surfaces accurate. */
  applyHeightFog(material: T.Material): void {
    const customize = material.onBeforeCompile.bind(material);
    const cacheKey = material.customProgramCacheKey();
    material.customProgramCacheKey = () => `${cacheKey}:height-fog`;
    material.onBeforeCompile = (shader, renderer) => {
      customize(shader, renderer);
      shader.uniforms.uHeightFalloff = this.falloff;
      const varying = 'varying vec3 vFogView;\n';
      shader.vertexShader = varying + shader.vertexShader.replace('#include <fog_vertex>', `
        #include <fog_vertex>
        vFogView = mvPosition.xyz;`);
      shader.fragmentShader = varying + 'uniform float uHeightFalloff;\n' + shader.fragmentShader.replace('#include <fog_fragment>', `
        #if defined(USE_FOG) && defined(FOG_EXP2)
          float dy = dot(vFogView,viewMatrix[1].xyz);
          float xFog = clamp(dy*uHeightFalloff,-12.,12.);
          float mass = abs(xFog)<.001 ? 1.-.5*xFog : (1.-exp(-xFog))/xFog;
          float optical = length(vFogView)*mass*fogDensity;
          gl_FragColor.rgb = mix(fogColor,gl_FragColor.rgb,exp(-optical*optical));
        #else
          #include <fog_fragment>
        #endif`);
    };
    material.needsUpdate = true;
  }

  setInsideTunnel(inside: boolean): void {
    this.insideTunnel=inside;
    this.u.uInsideTunnel.value = inside ? 1 : 0;
    this.particles.visible = !inside&&this.weather.state.rain>.001&&this.probeQuality!=='POTATO';
  }

  setSky(mode:'nishita'|'preetham'|'hdr',hdr:T.Texture|null):void{
    this.sky.visible=this.probeSky.visible=mode==='nishita';
    this.preetham.visible=this.probePreetham.visible=mode==='preetham';
    this.clouds.visible=this.probeClouds.visible=mode!=='hdr';
    this.probeScene.background=mode==='hdr'?hdr:null;
    this.invalidateProbe();
    this.engine.postProcess.resetHistory();
  }

  private invalidateProbe():void{
    this.probeInProgress=false;this.probeCaptured=false;this.probeDue=0;
  }

  qualityChanged(p: QualityPreset): void {
    this.probeQuality=p.label;
    this.key.shadow.mapSize.setScalar(Math.min(this.engine.caps.maxTextureSize, p.shadowMapSize));
     this.u.uSteps.value = p.label === 'ULTRA 4K' ? 18 : p.label === 'HIGH' ? 15 : p.label === 'BALANCED' ? 8 : 0;
    this.u.uCloudShadowEnabled.value = p.label === 'PERFORMANCE'||p.label==='POTATO' ? 0 : 1;
    this.maxDrops = p.taa ? 12500 : 6000;
    this.particles.visible=this.weather.state.rain>.001&&!this.insideTunnel&&p.label!=='POTATO';
    this.temporal = p.taa;
  }

  update(dt: number): void {
    const t = this.time, w = this.weather, s = w.state, u = this.u;
    t.update(dt);
    w.update(dt);
    if (Math.abs(t.time - this.lastTime) > .25 && !(t.automatic && this.lastTime > 23.75 && t.time < .25)) {
      this.invalidateProbe();
      this.engine.postProcess.resetHistory();
    }
    this.lastTime = t.time;
    this.probeDue -= dt;
    u.uTime.value += dt;
    // Vary the substep for temporal accumulation; keep it fixed without TAA.
    u.uSamplePhase.value = this.temporal ? (u.uSamplePhase.value + .61803398875) % 1 : 0;
    u.uWindOffset.value.addScaledVector(this.windDir, s.windSpeed * dt);
    u.uWindSpeed.value = s.windSpeed;
    u.uDay.value = t.daylight; u.uDusk.value = t.twilight;
    u.uSidereal.value = t.sidereal; u.uLatitude.value = t.latitude * Math.PI / 180;
    u.uMoonLight.value = t.moonIntensity;
    u.uCoverage.value = s.coverage; u.uDensity.value = s.density;
    u.uStorm.value = s.darkness; u.uFlash.value = w.lightning;
    u.uTurbidity.value = s.turbidity; u.uHumidity.value = s.humidity;
    u.uRain.value = s.rain; u.uMist.value = Math.min(1, s.fogDensity * 10);
    // A clear sky has no precipitation quads. The old 256-instance baseline
    // rendered pale streaks even when uRain was zero.
    this.particles.geometry.instanceCount = s.rain > .001 ? 256 + Math.ceil(this.maxDrops * Math.sqrt(s.rain)) : 0;
    this.particles.visible=s.rain>.001&&!this.insideTunnel&&this.probeQuality!=='POTATO';
    this.falloff.value = s.heightFalloff;
    this.fog.color.copy(t.fogColor).multiplyScalar(1 - .81 * s.darkness);
    this.fog.color.r += this.flashTint.r * w.lightning * .54;
    this.fog.color.g += this.flashTint.g * w.lightning * .54;
    this.fog.color.b += this.flashTint.b * w.lightning * .54;

    // One shadow atlas shared by the dominant body. Swap below the solar horizon.
    const solar = t.sunDir.y > -.014;
    this.key.color.copy(solar ? t.sunColor : t.moonColor);
    this.key.intensity = (solar ? t.sunIntensity : t.moonIntensity) * (1 - s.darkness) ** 2;
    this.bounce.color.copy(t.skyColor).multiplyScalar(1 - .68 * s.darkness);
    this.bounce.color.r += this.flashTint.r * w.lightning * 2.6;
    this.bounce.color.g += this.flashTint.g * w.lightning * 2.6;
    this.bounce.color.b += this.flashTint.b * w.lightning * 2.6;
    this.bounce.groundColor.copy(t.groundColor).multiplyScalar(1 - .55 * s.darkness);
    this.bounce.intensity = 1.35;
    this.engine.scene.environmentIntensity = .94 + w.lightning * .44;
    const uniforms=this.preetham.material.uniforms;
    const turbidity=2.2+s.turbidity*7.5;
    uniforms.rayleigh.value=2.4+s.humidity*.8;
    uniforms.mieCoefficient.value=(.004+s.humidity*.006)*turbidity*.5;
    uniforms.mieDirectionalG.value=.82;
    uniforms.sunPosition.value.copy(t.sunDir).multiplyScalar(100000);
  }

  // The studio and future driving cameras finish their updates before this phase.
  beforeRender(dt: number): void {
    const t = this.time, s = this.weather.state, u = this.u;
    const camera = this.engine.camera, eye = camera.position;
    u.uVelocity.value.subVectors(eye, u.uEye.value).multiplyScalar(dt > 0 ? 1 / dt : 0).clampLength(0,120);
    u.uEye.value.copy(eye);
    this.sky.position.copy(eye); this.clouds.position.copy(eye);
    this.preetham.position.copy(eye);
    this.fog.density = s.fogDensity * Math.exp(-Math.max(0, eye.y) * s.heightFalloff);
    this.key.target.position.copy(eye);
    this.key.position.copy(eye).addScaledVector(t.sunDir.y > -.014 ? t.sunDir : t.moonDir, 360);
    camera.updateMatrixWorld();
    const projected = this.projected.copy(t.sunDir).transformDirection(camera.matrixWorldInverse);
    const facing = projected.z < -.15;
    if (facing) projected.applyMatrix4(camera.projectionMatrix);
    const offAxis = Math.max(Math.abs(projected.x), Math.abs(projected.y));
    const elevation = T.MathUtils.smoothstep(t.sunDir.y, -.01, .04) * (1 - T.MathUtils.smoothstep(t.sunDir.y,.18,.54));
    const strength = facing ? (1 - T.MathUtils.smoothstep(offAxis,.78,1.04)) * elevation * (1 - s.darkness) : 0;
    this.engine.postProcess.setSunRays(projected.x * .5 + .5, projected.y * .5 + .5, strength * .74);
    if (Math.abs(s.coverage - this.probeCoverage) + Math.abs(s.darkness - this.probeDarkness) > .17) {
      this.probeDue = Math.min(this.probeDue, .12);
    }
    this.refreshProbe();
  }

  // Outside simulation update: reuse both cube targets, skip lightning transients.
  private refreshProbe(): void {
    if (this.weather.lightning > .01) return;
    // Capture a stable environment once for the common presets. Full six-face
    // refreshes remain available in High/Ultra where their cost is budgeted.
    if(this.probeScene.background&&this.probeCaptured)return;
    if(this.probeCaptured&&this.probeQuality!=='HIGH'&&this.probeQuality!=='ULTRA 4K')return;
    if (!this.probeInProgress) {
      if (this.probeDue > 0) return;
      this.probeInProgress = true;
      this.probeFace = 0;
    }
    const steps = this.u.uSteps.value;
    // The directional light already supplies the solar disc. At cube-face
    // resolution a single solar texel can otherwise flood the entire PMREM.
    const disc=this.preetham.material.uniforms.showSunDisc;
    const showDisc=disc.value;disc.value=0;
    const phase = this.u.uSamplePhase.value;
    this.u.uSamplePhase.value = 0;
    this.u.uSteps.value = 0;
    const renderer=this.engine.renderer,previous=renderer.getRenderTarget();
    try {
      const faceCamera = this.cubeCamera.children[this.probeFace] as T.PerspectiveCamera;
      renderer.setRenderTarget(this.probe, this.probeFace);
      renderer.clear(true, true, true);
      renderer.render(this.probeScene, faceCamera);
      renderer.setRenderTarget(null);
      this.probeFace++;
      if (this.probeFace >= 6) {
        if(this.generator&&!this.probeScene.background){
          const own=!this.engine.scene.environment||this.engine.scene.environment===this.environment?.texture;
          this.environment = this.generator.fromCubemap(this.probe.texture, this.environment);
          if(own)this.engine.scene.environment = this.environment.texture;
        }
        this.probeCoverage = this.weather.state.coverage;
        this.probeDarkness = this.weather.state.darkness;
        this.probeCaptured=true;
        this.probeDue = this.time.automatic ? 8 : 15;
        this.probeInProgress = false;
      }
    } finally {
      renderer.setRenderTarget(previous);
      this.u.uSteps.value = steps;
      disc.value=showDisc;
      this.u.uSamplePhase.value = phase;
    }
  }

  contextRestored(): void {
    if(this.disposed)return;
    if(this.generator){this.generator.dispose();this.generator=undefined}
    if(this.environment){this.environment.dispose();this.environment=undefined}
    this.probe.texture.type=this.engine.caps.hdrTargets?T.HalfFloatType:T.UnsignedByteType;
    if (this.engine.caps.hdrTargets) this.generator = new T.PMREMGenerator(this.engine.renderer);
    this.noise.needsUpdate = true;
    this.probeDue = 0;
    this.probeFace = 0;
    this.probeInProgress = false;
    this.probeCaptured = false;
  }

  contextLost(): void {
    if(this.engine.scene.environment===this.environment?.texture)
      this.engine.scene.environment = null;
    this.environment?.dispose();this.generator?.dispose();this.probe.dispose();
    this.environment = undefined;
    this.generator = undefined;
    this.probeDue = 0;
    this.probeFace = 0;
    this.probeInProgress = false;
  }

  private releaseGpu():void {
    this.contextLost();
    this.noise.dispose();this.cubeCamera.dispose();
    this.preetham.dispose();this.probeScene.background=null;
    this.key.dispose(); this.key.shadow.map = null;
    this.bounce.dispose();
    this.sphere.dispose(); this.particles.geometry.dispose();
    this.sky.material.dispose(); this.clouds.material.dispose(); this.particles.material.dispose();
    this.sky.dispose(); this.clouds.dispose(); this.particles.dispose();
    for (const mesh of this.probeScene.children) mesh.dispose();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.releaseGpu();
    this.weather.dispose();
    this.probeScene.clear();
    this.engine.scene.remove(this.sky, this.clouds, this.preetham, this.particles, this.key, this.key.target, this.bounce);
    this.engine.scene.fog = null;
    this.engine.scene.environmentIntensity = 1;
    this.engine.postProcess.setSunRays(0,0,0);
  }
}
