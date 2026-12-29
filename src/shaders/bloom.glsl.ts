export const BLOOM_PREFILTER_FRAGMENT = /* glsl */ `
uniform sampler2D uInput;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uSoftKnee;
varying vec2 vUv;
void main() {
  vec3 sum = vec3(0.0); float total = 0.0;
  for (int y = -1; y <= 1; ++y) for (int x = -1; x <= 1; ++x) {
    vec3 c = texture2D(uInput, vUv + vec2(float(x),float(y))*uTexel).rgb;
    float weight = 1.0 / (1.0 + max(max(c.r,c.g),c.b));
    sum += c * weight; total += weight;
  }
  vec3 c = sum / max(total, .0001);
  float brightness = max(max(c.r,c.g),c.b);
  float knee = max(uThreshold * uSoftKnee, .0001);
  float soft = clamp((brightness-uThreshold+knee)/(2.0*knee),0.0,1.0);
  soft = soft*soft*knee;
  float contribution = max(brightness-uThreshold, soft) / max(brightness,.0001);
  gl_FragColor = vec4(c * contribution, 1.0);
}`;

export const BLOOM_DOWN_FRAGMENT = /* glsl */ `
uniform sampler2D uInput;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec2 h = uTexel * .5;
  vec3 c = texture2D(uInput,vUv+vec2(-h.x,-h.y)).rgb;
  c += texture2D(uInput,vUv+vec2( h.x,-h.y)).rgb;
  c += texture2D(uInput,vUv+vec2(-h.x, h.y)).rgb;
  c += texture2D(uInput,vUv+vec2( h.x, h.y)).rgb;
  c += 2.0*texture2D(uInput,vUv).rgb;
  gl_FragColor = vec4(c/6.0,1.0);
}`;

export const BLOOM_UP_FRAGMENT = /* glsl */ `
uniform sampler2D uInput;
uniform sampler2D uLow;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 tent = texture2D(uInput,vUv).rgb*4.0;
  tent += texture2D(uInput,vUv+vec2(uTexel.x,0.0)).rgb*2.0;
  tent += texture2D(uInput,vUv-vec2(uTexel.x,0.0)).rgb*2.0;
  tent += texture2D(uInput,vUv+vec2(0.0,uTexel.y)).rgb*2.0;
  tent += texture2D(uInput,vUv-vec2(0.0,uTexel.y)).rgb*2.0;
  tent += texture2D(uInput,vUv+uTexel).rgb;
  tent += texture2D(uInput,vUv-uTexel).rgb;
  tent += texture2D(uInput,vUv+vec2(uTexel.x,-uTexel.y)).rgb;
  tent += texture2D(uInput,vUv+vec2(-uTexel.x,uTexel.y)).rgb;
  gl_FragColor = vec4(mix(tent/16.0, texture2D(uLow,vUv).rgb, .68), 1.0);
}`;
