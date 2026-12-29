import * as T from 'three';

// Periodic gradient noise and nearest-cell distance in a single filtered lookup.
// Generate once, retaining the small CPU image for WebGL context restoration.
export function createCloudNoise(): T.Data3DTexture {
  const n = 64, cells = 8, data = new Uint8Array(n ** 3 * 2);
  const table = new Float32Array(cells ** 3 * 6);
  let seed = 73513;
  function random(): number {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < table.length; i += 6) {
    const a = random() * Math.PI * 2, h = 2 * random() - 1, r = Math.sqrt(1 - h * h);
    table[i] = r * Math.cos(a); table[i + 1] = r * Math.sin(a); table[i + 2] = h;
    table[i + 3] = random(); table[i + 4] = random(); table[i + 5] = random();
  }
  const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
  let offset = 0;
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i * cells / n, y = j * cells / n, z = k * cells / n;
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const u = fade(x - ix), v = fade(y - iy), w = fade(z - iz);
    let gradient = 0, nearest = 3;
    for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const X = (ix + a + cells) % cells, Y = (iy + b + cells) % cells, Z = (iz + c + cells) % cells;
      const t = 6 * (X + cells * (Y + cells * Z));
      const dx = x - ix - a, dy = y - iy - b, dz = z - iz - c;
      if (a >= 0 && b >= 0 && c >= 0) {
        const dot = dx * table[t] + dy * table[t + 1] + dz * table[t + 2];
        gradient += dot * (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w);
      }
      nearest = Math.min(nearest, (dx - table[t + 3]) ** 2 + (dy - table[t + 4]) ** 2 + (dz - table[t + 5]) ** 2);
    }
    data[offset++] = 255 * T.MathUtils.clamp(.5 + gradient, 0, 1);
    data[offset++] = 255 * Math.max(0, 1 - Math.sqrt(nearest));
  }
  const tex = new T.Data3DTexture(data, n, n, n);
  tex.format = T.RGFormat;
  tex.wrapS = tex.wrapT = tex.wrapR = T.RepeatWrapping;
  tex.minFilter = tex.magFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// Include this string and bind AtmosphereSystem.cloudUniforms in a receiving shader.
export const CLOUD_SHADOW_GLSL = /* glsl */ `
uniform highp sampler3D uNoise;
uniform vec2 uWindDir, uWindOffset;
uniform vec3 uSun;
uniform float uTime, uCoverage, uDensity, uWindSpeed, uCloudShadowEnabled;
vec3 cloudCoords(vec3 p, float time) {
  p.xz -= uWindOffset + uWindDir * ((time-uTime)*uWindSpeed + (p.y-1610.)*.16);
  return p*vec3(.000096,.000129,.000096) + vec3(.34,time*.00038,.17);
}
float cloudBase(vec3 q) {
  vec2 n = textureLod(uNoise,q,0.).rg;
  return n.r*.68+n.g*.32;
}
float sampleCloudShadow(vec2 worldXZ, float time) {
  if (uCloudShadowEnabled < .5) return 1.;
  vec2 offset = uSun.xz * (1610./max(uSun.y,.1));
  vec3 q = cloudCoords(vec3(worldXZ.x+offset.x,1610.,worldXZ.y+offset.y),time);
  float cover = smoothstep(.68,.97,cloudBase(q)+.62*uCoverage);
  return exp(-cover*uDensity*1.65*smoothstep(0.,.12,uSun.y));
}`;

export const CLOUD_FRAGMENT = /* glsl */ `
${CLOUD_SHADOW_GLSL}
varying vec3 vRay;
uniform vec3 uEye, uSunColor, uMoon, uSkyColor, uHorizon;
uniform float uDusk, uStorm, uFlash, uMist, uMoonLight;
uniform float uSamplePhase;
uniform int uSteps;
float hg(float mu, float g) {
  return .07957747*(1.-g*g)/pow(max(.001,1.+g*g-2.*g*mu),1.5);
}
float profile(float h) { return smoothstep(0.,.16,h)*(1.-smoothstep(.44,1.,h)); }
float body(vec3 p, float h, bool fine) {
  if (h<=0. || h>=1.) return 0.;
  vec3 q = cloudCoords(p,uTime);
  float shape = cloudBase(q);
  if (fine) {
    vec2 n = textureLod(uNoise, q.zxy*3.17,0.).rg;
    vec2 erosion = textureLod(uNoise, q.yzx*9.75,0.).rg;
    float detail = textureLod(uNoise, q*25.21,0.).g;
    shape = .68*shape+.18*n.r+.065*n.g+.045*erosion.r+.03*erosion.g;
    shape -= .055*(.5-detail);
  }
  float envelope = profile(h);
  return smoothstep(.686,.898,shape + uCoverage*(.62-.1*uStorm) - .31*(1.-envelope))*envelope;
}
float interleavedNoise(vec2 pixel, float phase) {
  vec3 p3=fract(vec3(pixel.xyx)*.1031);
  p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z+phase*.61803398875);
}
void main() {
  vec3 ray = normalize(vRay);
  if (ray.y<=.001) discard;
  if (uSteps==0) {
    float slope=max(ray.y,.04);
    vec2 skyPos=uEye.xz+ray.xz*min(6200.,max(0.,2400.-uEye.y)/slope)-uWindOffset*1.8;
    vec3 q=vec3(skyPos*vec2(.000041,.000057),.37+uTime*.00031);
    float broad=textureLod(uNoise,q,0.).r;
    float soft=textureLod(uNoise,q*2.13+vec3(.13,0.,.2),0.).r;
    float cloud=smoothstep(.59,.78,broad*.72+soft*.28+.12*uCoverage);
    float edge=pow(max(dot(normalize(uSun),vec3(-ray.x,.45,-ray.z)),0.),2.4);
    vec3 belly=mix(vec3(.17,.20,.27),vec3(.48,.40,.39),uDusk*.56);
    vec3 rim=mix(vec3(.40,.48,.61),vec3(1.,.39,.14),uDusk);
    vec3 shade=mix(belly,rim,edge*.48+uDusk*.13);
    float alpha=cloud*(.14+.26*uCoverage)*smoothstep(.018,.19,ray.y);
    gl_FragColor=vec4(shade*alpha,alpha);
    return;
  }
  float slope = sqrt(ray.y*ray.y+.00046);
  float entry = max(0.,(1220.-uEye.y)/slope);
  float exitT = max(0.,(2170.-uEye.y)/slope);
  float stepLen = (exitT-entry)/float(uSteps);
  float jitter = mix(.5,interleavedNoise(floor(gl_FragCoord.xy),uSamplePhase),.16+.56*smoothstep(.06,.55,ray.y));
  float mu = clamp(dot(ray,uSun),-1.,1.);
  float phase = .78*hg(mu,.72)+.22*hg(mu,-.36);
  float sun = smoothstep(-.08,.15,uSun.y)*(1.-.92*uStorm);
  vec3 beam = mix(vec3(1.,.34,.078),uSunColor,smoothstep(.035,.36,uSun.y));
  vec3 direct = beam*sun*(1.55+3.4*phase) + vec3(.6,.74,1.)*uMoonLight*(.45+hg(dot(ray,uMoon),.68));
  vec3 ambient = uSkyColor*(.92-.63*uStorm) + vec3(.026,.018,.04)*uDusk;
  float trans = 1.; vec3 light = vec3(0.);
  for(int i=0;i<18;i++) {
    if(i>=uSteps || trans<.012 || stepLen<=0.) break;
    float t = entry+(float(i)+mix(.3,.7,jitter))*stepLen;
    vec3 p = uEye+ray*t;
    p.y = uEye.y+slope*t;
    float h = (p.y-1220.)/950.;
    float density = body(p,h,true)*uDensity;
    if(density<.001) continue;
    float shadow = body(p+uSun*230.,h+uSun.y*.242,false)*1.45;
    float beer = exp(-shadow*uDensity);
    float powder = 1.-exp(-density*4.);
    float lighting = (.16+.84*beer)*mix(.36+.64*powder,1.,smoothstep(.64,1.,mu));
    float skylight = .48+.74*h;
    if (uStorm>.08) {
      // Integrate overhead occlusion separately from the low-angle sun path.
      float canopy = cloudBase(cloudCoords(p+vec3(0.,340.,0.),uTime));
      skylight *= mix(1.,.25+1.35*smoothstep(.22,.72,1.-canopy),uStorm);
    }
    vec3 source = ambient*skylight + direct*lighting;
    source += uDusk*vec3(.54,.16,.038)*(.20+beer)*(1.-uStorm);
    source += vec3(.63,.74,1.)*uFlash*(.28+skylight+1.8*beer);
    float alpha = 1.-exp(-density*stepLen*.0034);
    light += trans*alpha*source;
    trans *= 1.-alpha;
  }
  // A thinner high-altitude ice layer behind the cumulus volume.
  vec2 high = uEye.xz + ray.xz*max(0.,7400.-uEye.y)/slope - 2.2*uWindOffset;
  vec3 q = vec3(high*vec2(.000013,.000044),.35+uTime*.00042);
  q.y += .09*cloudBase(q*.68);
  float ice = .55*cloudBase(q)+.28*cloudBase(q*2.7)+.17*cloudBase(q*vec3(3.,11.,1.));
  float cirrus = .27*smoothstep(.54,.76,ice+.085*uCoverage);
  light += trans*cirrus*(ambient+direct*.42+uDusk*vec3(.42,.15,.09));
  trans *= 1.-cirrus;
  float fade = smoothstep(.008,.14,ray.y)*(1.-uMist*exp(-ray.y*4.));
  float opacity = 1.-trans;
  light = mix(light,uHorizon*opacity,.55*exp(-ray.y*9.));
  gl_FragColor = vec4(light*fade,opacity*fade);
}`;
