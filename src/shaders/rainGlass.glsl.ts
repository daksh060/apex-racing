import * as T from 'three';

export interface RainGlassUniforms {
  readonly uGlassTime: { value: number };
  readonly uGlassLatG: { value: number };
  readonly uGlassSpeed: { value: number };
  readonly uGlassRain: { value: number };
  readonly uWiperPhase: { value: number };
  readonly uWiperOn: { value: number };
  readonly uGlassTint: { value: T.Color };
}

export function createRainGlassMaterial(tint: number): T.MeshPhysicalMaterial {
  const material = new T.MeshPhysicalMaterial({ color: tint, metalness: .05, roughness: .075,
    // A tinted reflective canopy avoids an extra opaque world pass for the
    // refraction of a few pixels when the car is seen from a distance.
    ior: 1.5, transparent: true, opacity: .88,
    envMapIntensity: 1.2, clearcoat: .7, clearcoatRoughness: .06,
    depthWrite: false });
  const uniforms: RainGlassUniforms = {
    uGlassTime: { value: 0 }, uGlassLatG: { value: 0 }, uGlassSpeed: { value: 0 },
    uGlassRain: { value: 0 }, uWiperPhase: { value: 0 }, uWiperOn: { value: 0 }, uGlassTint: { value: new T.Color(tint) },
  };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `varying vec3 vGlassLocal;varying vec2 vGlassUv;varying vec3 vGlassWorld;varying vec3 vGlassWorldNormal;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <worldpos_vertex>', `
      #include <worldpos_vertex>
      vGlassLocal=position;vGlassUv=uv;vGlassWorld=(modelMatrix*vec4(transformed,1.)).xyz;vGlassWorldNormal=normalize(mat3(modelMatrix)*objectNormal);
    `);
    shader.fragmentShader = `
      uniform float uGlassTime,uGlassLatG,uGlassSpeed,uGlassRain,uWiperPhase,uWiperOn;
      uniform vec3 uGlassTint;
      varying vec3 vGlassLocal;varying vec2 vGlassUv;varying vec3 vGlassWorld;varying vec3 vGlassWorldNormal;
      float glassHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    ` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec3 glassView=normalize(cameraPosition-vGlassWorld);
      float glassFresnel=pow(1.-clamp(dot(glassView,normalize(vGlassWorldNormal)),0.,1.),4.);
      float glassX=vGlassUv.x;
      float glassFall=fract(vGlassUv.y*7.-uGlassTime*(.18+uGlassSpeed*.04)-glassX*uGlassLatG*.07);
      float glassDrop=smoothstep(.958,.996,glassHash(vec2(floor(glassX*38.),floor(glassFall*17.))))
        * smoothstep(.09,.58,glassFall)*uGlassRain;
      float glassStreak=glassDrop*smoothstep(.17,.48,glassFall)*(.35+.65*smoothstep(3.,42.,uGlassSpeed));
      vec2 wiperCenter=vec2(.5,.02);
      vec2 wiperDelta=vGlassUv-wiperCenter;
      float wiperAngle=atan(wiperDelta.y,wiperDelta.x);
      float sweep=abs(atan(sin(wiperAngle-uWiperPhase),cos(wiperAngle-uWiperPhase)));
      float sweepRadius=length(wiperDelta);
      float wipe=1.-smoothstep(.012,.045,sweep)*smoothstep(.14,.2,sweepRadius)*uWiperOn;
      diffuseColor.rgb=mix(diffuseColor.rgb,uGlassTint,.56);
      diffuseColor.rgb+=vec3(.11,.2,.25)*glassFresnel*.68;
      diffuseColor.rgb+=vec3(.28,.42,.5)*glassStreak*.24;
      diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*.58,glassDrop*wipe*.62);
      diffuseColor.a*=.84+.16*glassFresnel;
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor,.21,glassDrop*.75);
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      normal=normalize(normal+vec3(glassDrop*.016*uGlassLatG,glassDrop*.024,0.));
    `);
    material.userData.rainGlassShader = shader;
  };
  material.customProgramCacheKey = () => 'apex-rain-glass-fresnel-wiper-v1';
  material.userData.rainGlassUniforms = uniforms;
  return material;
}

export function updateRainGlass(material: T.MeshPhysicalMaterial, time: number, latG: number, speed: number,
  rain: number, wiperPhase: number, wiperOn: boolean): void {
  const u = material.userData.rainGlassUniforms as RainGlassUniforms;
  u.uGlassTime.value = Number.isFinite(time) ? time : 0;
  u.uGlassLatG.value = Number.isFinite(latG) ? T.MathUtils.clamp(latG, -1.7, 1.7) : 0;
  u.uGlassSpeed.value = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  u.uGlassRain.value = Number.isFinite(rain) ? T.MathUtils.clamp(rain, 0, 1) : 0;
  u.uWiperPhase.value = Number.isFinite(wiperPhase) ? wiperPhase : 0;
  u.uWiperOn.value = wiperOn ? 1 : 0;
}
