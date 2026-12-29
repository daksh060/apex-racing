export const LUMINANCE_FRAGMENT = /* glsl */ `
uniform sampler2D uInput;
varying vec2 vUv;
void main() {
  float sum = 0.0;
  for (int y=0; y<8; ++y) for (int x=0; x<8; ++x) {
    vec2 uv = (vec2(float(x),float(y)) + .5) / 8.0;
    vec3 c = texture2D(uInput,uv).rgb;
    sum += log2(max(dot(c,vec3(.2126,.7152,.0722)), .000001));
  }
  float logLuminance = sum / 64.0;
  float encoded = clamp((logLuminance + 12.0) / 20.0, 0.0, 1.0);
  gl_FragColor = vec4(encoded,0.0,0.0,1.0);
}`;

export const FINAL_GRADE_FRAGMENT = /* glsl */ `
uniform sampler2D uColor;
uniform sampler2D uBloom;
uniform sampler2D uSceneDepth;
uniform vec2 uSunScreenPos;
uniform float uGodRayStrength;
uniform vec2 uTexel;
uniform vec2 uResolution;
uniform vec2 uCameraNearFar;
uniform float uSharpness;
uniform float uBloomStrength;
uniform float uExposure;
uniform float uChromatic;
uniform float uVignette;
uniform float uGrain;
uniform float uSpeedFactor;
uniform float uMotionBlur;
uniform float uTime;
uniform float uAoStrength;
uniform float uGradeStrength;
varying vec2 vUv;
vec3 acesFit(vec3 x) {
  const mat3 inputMatrix = mat3(.59719,.07600,.02840, .35458,.90834,.13383, .04823,.01566,.83777);
  const mat3 outputMatrix = mat3(1.60475,-.10208,-.00327, -.53108,1.10813,-.07276, -.07367,-.00605,1.07602);
  x = inputMatrix * x;
  vec3 a = x * (x + .0245786) - .000090537;
  vec3 b = x * (.983729 * x + .4329510) + .238081;
  return clamp(outputMatrix * (a / max(b, vec3(.00001))), 0.0, 1.0);
}
vec3 srgb(vec3 c) { return mix(12.92*c, 1.055*pow(max(c, vec3(0.0)), vec3(1.0/2.4))-.055, step(vec3(.0031308), c)); }
float noise(vec2 p) { return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
float linearDepth(float z){
  float nearPlane=max(uCameraNearFar.x,.0001),farPlane=max(uCameraNearFar.y,nearPlane+.001);
  return nearPlane*farPlane/max(farPlane-z*(farPlane-nearPlane),.0001);
}
float contactOcclusion(float centerDepth){
  if(uAoStrength<=0.||centerDepth>=.99999)return 0.;
  float centerZ=linearDepth(centerDepth),occlusion=0.;
  const float TAU=6.28318530718;
  for(int i=0;i<12;i++){
    float angle=float(i)*TAU/12.;
    float radius=(i<6?2.0:4.2);
    vec2 offset=vec2(cos(angle)*uTexel.x,sin(angle)*uTexel.y)*radius;
    float sampleDepth=textureLod(uSceneDepth,clamp(vUv+offset,vec2(.001),vec2(.999)),0.).r;
    if(sampleDepth<.99999){
      float delta=centerZ-linearDepth(sampleDepth);
      float rangeWeight=1.-smoothstep(.35,1.35,abs(delta));
      occlusion+=smoothstep(.018,.19,delta)*rangeWeight;
    }
  }
  return clamp(occlusion/12.,0.,.72);
}
vec3 rcas(vec2 uv, vec3 c) {
  vec3 n = texture2D(uColor, uv + vec2(0.0,uTexel.y)).rgb;
  vec3 s = texture2D(uColor, uv - vec2(0.0,uTexel.y)).rgb;
  vec3 e = texture2D(uColor, uv + vec2(uTexel.x,0.0)).rgb;
  vec3 w = texture2D(uColor, uv - vec2(uTexel.x,0.0)).rgb;
  vec3 mn = min(c, min(min(n,s),min(e,w)));
  vec3 mx = max(c, max(max(n,s),max(e,w)));
  float reactive = clamp(1.0 - max(max(mx.r-mn.r,mx.g-mn.g),mx.b-mn.b), .15, 1.0);
  float contrast=max(max(mx.r-mn.r,mx.g-mn.g),mx.b-mn.b);
  float lobe = .19 * uSharpness * reactive*smoothstep(.018,.11,contrast);
  vec3 sharpened = c * (1.0 + 4.0*lobe) - (n+s+e+w)*lobe;
  return clamp(sharpened, mn - .015, mx + .015);
}
void main() {
  vec2 centered = vUv - .5;
  float radius = dot(centered, centered);
  vec2 aberration = centered * (uChromatic * radius * .0018);
  vec3 center = texture2D(uColor, vUv).rgb;
  vec3 color = rcas(vUv, center);
  color.r += texture2D(uColor, vUv + aberration).r - center.r;
  color.b += texture2D(uColor, vUv - aberration).b - center.b;
  if (uMotionBlur > .5 && uSpeedFactor > .001) {
    vec2 radial = centered * uSpeedFactor * .08;
    vec3 blur = color * .4;
    for (int i = 1; i <= 3; ++i) {
      float t = float(i) / 3.0;
      blur += textureLod(uColor, vUv - radial*t,0.).rgb * .1;
      blur += textureLod(uColor, vUv + radial*t,0.).rgb * .1;
    }
    color = mix(color, blur, clamp(uSpeedFactor * 6.0, 0.0, .65));
  }
  color += texture2D(uBloom, vUv).rgb * uBloomStrength;
  float depth=texture2D(uSceneDepth,vUv).r;
  color*=1.-contactOcclusion(depth)*uAoStrength;
  if (uGodRayStrength > .001) {
    vec2 delta = uSunScreenPos-vUv;
    vec2 angular = delta*vec2(uResolution.x/uResolution.y,1.);
    float mask = step(.999999, texture2D(uSceneDepth,vUv).r);
    float jitter = noise(gl_FragCoord.xy);
    vec3 rays = vec3(0.);
    for (int i=0;i<12;i++) {
      float t = (float(i)+jitter)/12.;
      vec2 pos = vUv+delta*(.96*t);
      vec3 sampleLight = textureLod(uBloom,pos,0.).rgb;
      float openSky = step(.999999,textureLod(uSceneDepth,pos,0.).r);
      rays += min(sampleLight,vec3(4.))*openSky*(1.-.42*t);
    }
    color += rays*(uGodRayStrength/12.)*mask*exp(-2.8*length(angular));
  }
  float luminance=dot(color,vec3(.2126,.7152,.0722));
  float shadows=1.-smoothstep(.08,.8,luminance),highlights=smoothstep(.25,1.15,luminance);
  color*=1.+uGradeStrength*(vec3(-.05,.016,.09)*shadows+vec3(.09,.028,-.05)*highlights);
  color=mix(vec3(luminance),color,1.+.07*uGradeStrength);
  color = acesFit(max(color, vec3(0.0)) * uExposure);
  color *= 1.0 - uVignette * smoothstep(.18, .72, radius);
  color = srgb(color) + (noise(vUv * uResolution + uTime) - .5) * uGrain;
  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}`;
