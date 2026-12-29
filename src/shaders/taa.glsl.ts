export const HALTON_23: readonly (readonly [number, number])[] = [
  [0, -1 / 6], [-1 / 4, 1 / 6], [1 / 4, -7 / 18], [-3 / 8, -1 / 18],
  [1 / 8, 5 / 18], [-1 / 8, -5 / 18], [3 / 8, 1 / 18], [-7 / 16, 7 / 18],
  [1 / 16, -25 / 54], [-3 / 16, -7 / 54], [5 / 16, 11 / 54], [-5 / 16, -19 / 54],
  [3 / 16, -1 / 54], [-1 / 16, 17 / 54], [7 / 16, -13 / 54], [-15 / 32, 5 / 54],
];

export const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const TAA_FRAGMENT = /* glsl */ `
uniform sampler2D uCurrent;
uniform sampler2D uHistory;
uniform sampler2D uDepth;
uniform mat4 uCurrentInvViewProj;
uniform mat4 uPreviousViewProj;
uniform vec2 uTexel;
uniform float uHistoryWeight;
uniform float uHistoryValid;
varying vec2 vUv;
vec3 toYCoCg(vec3 c) { return vec3(dot(c, vec3(.25,.5,.25)), c.r-c.b, c.g-(c.r+c.b)*.5); }
vec3 fromYCoCg(vec3 c) { return vec3(c.x+c.y*.5-c.z*.5, c.x+c.z*.5, c.x-c.y*.5-c.z*.5); }
void main() {
  vec3 current = texture2D(uCurrent, vUv).rgb;
  if (uHistoryValid < .5) { gl_FragColor = vec4(current, 1.0); return; }
  float depth = texture2D(uDepth, vUv).x;
  vec4 worldH = uCurrentInvViewProj * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec4 previousH = uPreviousViewProj * (worldH / max(abs(worldH.w), 1e-6));
  vec2 oldUv = previousH.xy / max(abs(previousH.w), 1e-6) * .5 + .5;
  bool inside = all(greaterThanEqual(oldUv, vec2(0.0))) && all(lessThanEqual(oldUv, vec2(1.0))) && previousH.w > 0.0;
  vec3 mean = vec3(0.0), second = vec3(0.0), lo = vec3(1e20), hi = vec3(-1e20);
  for (int y = -1; y <= 1; ++y) for (int x = -1; x <= 1; ++x) {
    vec3 s = toYCoCg(texture2D(uCurrent, vUv + vec2(float(x), float(y)) * uTexel).rgb);
    mean += s; second += s * s; lo = min(lo, s); hi = max(hi, s);
  }
  mean /= 9.0;
  vec3 sigma = sqrt(max(second / 9.0 - mean * mean, vec3(0.0)));
  vec3 radius = max(sigma * 1.35, (hi - lo) * .08 + vec3(.002));
  vec3 history = toYCoCg(texture2D(uHistory, clamp(oldUv, 0.0, 1.0)).rgb);
  history = clamp(history, max(lo, mean - radius), min(hi, mean + radius));
  float weight = inside ? clamp(uHistoryWeight, 0.0, .96) : 0.0;
  gl_FragColor = vec4(max(mix(current, fromYCoCg(history), weight), vec3(0.0)), 1.0);
}`;
