export const RAIN_VERTEX = /* glsl */ `
uniform float uTime, uRain, uInsideTunnel, uMist, uWindSpeed;
uniform vec2 uWindDir, uWindOffset;
uniform vec3 uVelocity;
varying vec2 vLocal;
varying float vOpacity, vDrop;

vec3 seed(float id) {
  vec3 p = fract((id+1.)*vec3(.1031,.1030,.0973));
  p += dot(p,p.yzx+33.33);
  return fract((p.xxy+p.yzz)*p.zyx);
}
void main() {
  float id = float(gl_InstanceID);
  vec3 s = seed(id);
  float drop = step(256.,id);
  float fall = mix(.16,10.+7.*s.z,drop);
  float drift = mix(.045,.55,drop);
  vec3 box = vec3(21.,14.,21.);
  vec3 p = s*box;
  p.xz += uWindOffset*drift;
  p.y -= uTime*fall;
  p.xz += (1.-drop)*vec2(sin(id+uTime*.57),cos(id+uTime*.43))*.42;
  vec3 rel = mod(p-cameraPosition+box*.5,box)-box*.5;
  vec3 viewPos = mat3(viewMatrix)*rel;
  float d = length(rel);
  float fade = smoothstep(.65,1.9,d)*(1.-smoothstep(7.,10.4,d));
  fade *= 1.-smoothstep(5.8,7.,abs(rel.y));
  vec2 wind = uWindDir*uWindSpeed*drift;
  vec3 motion = mat3(viewMatrix)*(vec3(wind.x,-fall,wind.y)-uVelocity);
  vec2 axis = motion.xy-motion.z*viewPos.xy/min(-.1,viewPos.z);
  float speed = length(axis);
  axis = speed>.001 ? axis/speed : vec2(0.,1.);
  // Preserve the winding of the camera-facing indexed quad for every slant.
  vec2 side = vec2(axis.y,-axis.x);
  float width = mix(.012+.018*s.y+uMist*.054,.003+d*.0014,drop);
  float extent = mix(width,min(.26,.018+speed*.0054),drop);
  viewPos.xy += side*position.x*width + axis*position.y*extent;
  vLocal = uv*2.-1.; vDrop = drop;
  vOpacity = fade*(1.-uInsideTunnel)*mix((.18+.12*uMist)*(1.-uRain),uRain*(.10+.19*s.x)*smoothstep(.7,2.9,d),drop);
  gl_Position = projectionMatrix*vec4(viewPos,1.);
}`;

export const RAIN_FRAGMENT = /* glsl */ `
uniform vec3 uSkyColor, uSunColor;
uniform float uDay, uMoonLight, uFlash;
varying vec2 vLocal;
varying float vOpacity, vDrop;
void main() {
  float soft = max(0.,1.-dot(vLocal,vLocal));
  vec3 lit = uSkyColor*.75 + uSunColor*uDay*.68 + vec3(.49,.68,1.)*(.09+uMoonLight+uFlash);
  vec3 tint = mix(vec3(1.,.84,.61),vec3(.78,.9,1.),vDrop);
  gl_FragColor = vec4(lit*tint, vOpacity*soft*mix(soft,1.,vDrop));
}`;
