import * as T from 'three';

export interface CarPaintUniforms {
  readonly uDirtAmount: { value: number };
  readonly uWetness: { value: number };
  readonly uPaintTime: { value: number };
  readonly uPaintSpeed: { value: number };
  readonly uSunDirection: { value: T.Vector3 };
  readonly uPearlTint: { value: T.Color };
  readonly uExhaustHeat: { value: number };
}

export function createCarPaintMaterial(pigment: number, pearl: number): T.MeshPhysicalMaterial {
  const material = new T.MeshPhysicalMaterial({ color: pigment, metalness: .72, roughness: .235,
    clearcoat: 1, clearcoatRoughness: .105, ior: 1.5, iridescence: .2,
    iridescenceIOR: 1.32, iridescenceThicknessMinimum: 160, iridescenceThicknessMaximum: 460, envMapIntensity: 1.35,
    specularIntensity: .84, sheen: .08, sheenRoughness: .32 });
  const uniforms: CarPaintUniforms = {
    uDirtAmount: { value: 0 }, uWetness: { value: 0 }, uPaintTime: { value: 0 }, uPaintSpeed: { value: 0 },
    uSunDirection: { value: new T.Vector3(.2, .8, -.4).normalize() }, uPearlTint: { value: new T.Color(pearl) },
    uExhaustHeat: { value: 0 },
  };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `varying vec3 vCarWorldPosition;varying vec3 vCarObjectPosition;varying vec3 vCarWorldNormal;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <worldpos_vertex>', `
      #include <worldpos_vertex>
      vCarWorldPosition = (modelMatrix*vec4(transformed,1.)).xyz;
      vCarObjectPosition = position;
      vCarWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
    `);
    shader.fragmentShader = `
      uniform float uDirtAmount,uWetness,uPaintTime,uPaintSpeed,uExhaustHeat;
      uniform vec3 uSunDirection,uPearlTint;
      varying vec3 vCarWorldPosition,vCarObjectPosition,vCarWorldNormal;
      float carHash(vec3 p){p=fract(p*.1031);p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
      float carNoise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(mix(carHash(i),carHash(i+vec3(1,0,0)),f.x),mix(carHash(i+vec3(0,1,0)),carHash(i+vec3(1,1,0)),f.x),f.y),
          mix(mix(carHash(i+vec3(0,0,1)),carHash(i+vec3(1,0,1)),f.x),mix(carHash(i+vec3(0,1,1)),carHash(i+vec3(1,1,1)),f.x),f.y),f.z);}
    ` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec3 carN = normalize(vCarWorldNormal);
      vec3 carV = normalize(cameraPosition-vCarWorldPosition);
      float carNV=clamp(dot(carN,carV),0.,1.);
      float carF=pow(1.-carNV,5.);
      float carFlip = .5+.5*sin(carF*8.4+dot(carN,normalize(uSunDirection))*2.2);
      vec3 carPearl = mix(uPearlTint,vec3(.32,.77,.88),carFlip*.28);
      vec3 carCell = floor(vCarObjectPosition*246.);
      float carFlakeCell = carHash(carCell);
      float carFlake = smoothstep(.986,.999,carFlakeCell);
      vec3 carH = normalize(carV+normalize(uSunDirection));
      vec3 carSun=normalize(uSunDirection);
      float carGlint = pow(max(dot(carN,carH),0.),168.)*carFlake*(.12+max(dot(carN,carSun),0.)*.78);
      float carDirtNoise = carNoise(vCarObjectPosition*6.5);
      float carLower = 1.-smoothstep(.2,.62,vCarObjectPosition.y);
      float carDirt = clamp(uDirtAmount*carLower*(.58+.42*carDirtNoise),0.,.92);
      float carBead = smoothstep(.72,.96,carNoise(vCarObjectPosition*138.+vec3(0.,0.,uPaintTime*.12)))*uWetness;
      diffuseColor.rgb = mix(diffuseColor.rgb,carPearl,carF*.21);
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.17,.145,.11)*(1.-carNoise(vCarObjectPosition*19.)*.32),carDirt);
      diffuseColor.rgb += vec3(.78,.84,.94)*carGlint*(1.-carDirt*.72);
      diffuseColor.rgb += vec3(.12,.18,.22)*carBead*.3;
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor,.115,uWetness*.64);
      roughnessFactor=mix(roughnessFactor,.68,carDirt*.58);
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      float orangePeel=(carNoise(vCarObjectPosition*212.)-.5)*.007;
      normal=normalize(normal+vec3(orangePeel,orangePeel*.7,orangePeel*.5));
    `);
    material.userData.carPaintShader = shader;
  };
  material.customProgramCacheKey = () => 'apex-car-paint-flake-v2';
  material.userData.carPaintUniforms = uniforms;
  return material;
}

export interface PaintState { readonly dirt: number; readonly wetness: number; readonly time: number; readonly speed: number; readonly sunDirection?: T.Vector3 }
export function updateCarPaint(material: T.MeshPhysicalMaterial, state: PaintState): void {
  const u = material.userData.carPaintUniforms as CarPaintUniforms;
  u.uDirtAmount.value = T.MathUtils.clamp(state.dirt, 0, 1);
  u.uWetness.value = T.MathUtils.clamp(state.wetness, 0, 1);
  u.uPaintTime.value = Number.isFinite(state.time) ? state.time : 0;
  u.uPaintSpeed.value = Number.isFinite(state.speed) ? Math.max(0, state.speed) : 0;
  if (state.sunDirection && state.sunDirection.lengthSq()>1e-8 && Number.isFinite(state.sunDirection.lengthSq()))
    u.uSunDirection.value.copy(state.sunDirection).normalize();
  const wet=T.MathUtils.clamp(state.wetness,0,1),dirt=T.MathUtils.clamp(state.dirt,0,1);
  material.roughness=T.MathUtils.lerp(.235,.17,wet)+dirt*.17;
  material.clearcoatRoughness=T.MathUtils.lerp(.105,.045,wet)+dirt*.08;
  material.envMapIntensity=1.2+wet*.2-dirt*.25;
}

export function createCarbonMaterial(): T.MeshPhysicalMaterial {
  const material = new T.MeshPhysicalMaterial({ color: 0x343a3c, metalness: .73, roughness: .33,
    anisotropy: .72, anisotropyRotation: .25 });
  material.onBeforeCompile = shader => {
    shader.fragmentShader = `varying vec3 vCarbonPosition;\n` + shader.fragmentShader;
    shader.vertexShader = `varying vec3 vCarbonPosition;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vCarbonPosition=position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec2 twill=vCarbonPosition.xz*34.;
      float row=mod(floor(twill.y),2.);
      vec2 cell=vec2(twill.x+row*.5,twill.y);
      float weave=step(.46,fract(cell.x))*(.54+.46*step(.46,fract(cell.y)));
      float cross=step(.46,fract(cell.y+floor(cell.x)*.5));
      diffuseColor.rgb*=.69+.26*max(weave,cross);
    `);
  };
  material.customProgramCacheKey = () => 'apex-carbon-2x2-twill-v1';
  return material;
}

export function createTitaniumMaterial(): T.MeshStandardMaterial {
  const material = new T.MeshStandardMaterial({ color: 0x718493, metalness: .95, roughness: .2,
    emissive: 0x071018, emissiveIntensity: .2 });
  const heat = { value: 0 };
  material.onBeforeCompile = shader => {
    shader.uniforms.uTitaniumHeat = heat;
    shader.fragmentShader = `uniform float uTitaniumHeat;varying vec3 vTitaniumPosition;\n` + shader.fragmentShader;
    shader.vertexShader = `varying vec3 vTitaniumPosition;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vTitaniumPosition=position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float hot=clamp(uTitaniumHeat*(.72+.28*sin(vTitaniumPosition.y*12.)),0.,1.);
      vec3 blue=vec3(.025,.16,.32),gold=vec3(.62,.18,.025),whiteHot=vec3(.92,.52,.19);
      diffuseColor.rgb=mix(diffuseColor.rgb,blue,smoothstep(.06,.42,hot)*.83);
      diffuseColor.rgb=mix(diffuseColor.rgb,gold,smoothstep(.4,.73,hot)*.9);
      diffuseColor.rgb=mix(diffuseColor.rgb,whiteHot,smoothstep(.76,1.,hot));
    `);
    material.userData.titaniumUniform = heat;
  };
  material.customProgramCacheKey = () => 'apex-heat-blued-titanium-v1';
  material.userData.titaniumUniform = heat;
  return material;
}
