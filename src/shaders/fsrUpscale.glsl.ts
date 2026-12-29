export const EASU_FRAGMENT = /* glsl */ `
uniform sampler2D uInput;
uniform vec2 uInputSize;
uniform vec2 uOutputSize;
varying vec2 vUv;
float luma(vec3 c) { return dot(c, vec3(.2126,.7152,.0722)); }
void main() {
  vec2 p = vUv * uInputSize - .5;
  vec2 base = floor(p), f = fract(p);
  vec3 taps[16]; float lum[16]; int k = 0;
  for (int y = -1; y <= 2; ++y) for (int x = -1; x <= 2; ++x) {
    vec2 uv = (base + vec2(float(x), float(y)) + .5) / uInputSize;
    taps[k] = texture2D(uInput, uv).rgb; lum[k] = luma(taps[k]); k++;
  }
  float gx = lum[6] + lum[10] - lum[5] - lum[9];
  float gy = lum[9] + lum[10] - lum[5] - lum[6];
  float diagonal = abs(lum[5] + lum[10] - lum[6] - lum[9]);
  vec2 gradient = vec2(gx,gy);
  float magnitude = length(gradient);
  vec2 normalDir = gradient / max(magnitude, .0001);
  float coherence = magnitude / (magnitude + diagonal + .02);
  vec2 footprint = min(uOutputSize / uInputSize, vec2(1.0));
  float sum = 0.0; vec3 color = vec3(0.0);
  for (int y = -1; y <= 2; ++y) for (int x = -1; x <= 2; ++x) {
    vec2 q = (vec2(float(x), float(y)) - f) * footprint;
    // Narrow the reconstruction kernel across an edge, keeping its tangent smooth.
    q += normalDir * dot(q, normalDir) * (.35 * coherence);
    float d2 = min(dot(q, q), 4.0);
    float window = 1.0 - .25 * d2;
    float w = (1.0 - d2) * window * window * window;
    int index = (y + 1) * 4 + x + 1;
    color += taps[index] * w; sum += w;
  }
  vec3 lo = min(min(taps[5], taps[6]), min(taps[9], taps[10]));
  vec3 hi = max(max(taps[5], taps[6]), max(taps[9], taps[10]));
  gl_FragColor = vec4(clamp(color / max(sum, .0001), lo, hi), 1.0);
}`;

