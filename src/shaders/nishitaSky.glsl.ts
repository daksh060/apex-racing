export const DOME_VERTEX = /* glsl */ `
varying vec3 vRay;
void main() {
  vRay = mat3(modelMatrix) * position;
  vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * vRay, 1.0);
  gl_Position = clip.xyww;
}`;

export const SKY_FRAGMENT = /* glsl */ `
varying vec3 vRay;
uniform vec3 uSun, uMoon, uSunColor, uHorizon, uGround, uEye;
uniform float uDusk, uHumidity, uTurbidity, uStorm, uFlash, uSidereal, uLatitude, uMist;

float hash31(vec3 p) {
  p = fract(p * vec3(.1031,.1030,.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float grainField(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  vec3 x = vec3(1,0,0), y = x.zxy, z = x.yzx;
  return mix(mix(mix(hash31(i),hash31(i+x),f.x),mix(hash31(i+y),hash31(i+y+x),f.x),f.y),
             mix(mix(hash31(i+z),hash31(i+z+x),f.x),mix(hash31(i+y+z),hash31(i+1.),f.x),f.y),f.z);
}
vec3 stars(vec3 ray, float pixel) {
  vec3 axis = vec3(cos(uLatitude),sin(uLatitude),0.);
  vec3 q = ray*cos(uSidereal) + cross(axis,ray)*sin(uSidereal) + axis*dot(axis,ray)*(1.-cos(uSidereal));
  float lane = dot(q, normalize(vec3(.74,.21,-.64)));
  float dust = grainField(q*10.)*.6 + grainField(q*34.)*.27 + grainField(q*108.)*.13;
  float band = exp(-29.*lane*lane)*smoothstep(.18,.84,dust);
  vec3 p = q * 108.;
  vec3 cell = floor(p);
  float magnitude = hash31(cell);
  vec3 center = .2 + .6*vec3(hash31(cell+9.),hash31(cell+27.),hash31(cell+62.));
  vec3 delta = fract(p)-center;
  float radius = max(.063, pixel*60.);
  float point = exp(-dot(delta,delta)/(radius*radius))*step(.91-.11*band,magnitude);
  vec3 tint = mix(vec3(.62,.81,1.),vec3(1.,.83,.62),hash31(cell+5.));
  return vec3(.011,.014,.025)*band + tint*point*(.025+.6*pow(magnitude,75.));
}
float craters(vec3 n, float scale) {
  vec3 p = n*scale;
  vec3 cell = floor(p);
  vec3 center = .3+.4*vec3(hash31(cell),hash31(cell+11.),hash31(cell+85.));
  float d = length(fract(p)-center);
  float rim = smoothstep(.16,.25,d)*(1.-smoothstep(.25,.30,d));
  return .09*rim-.18*(1.-smoothstep(.15,.25,d));
}

// Curved Earth, kilometres. Integrate single scattering in quadratically spaced
// view segments. Approximate the path to the sun with a spherical air mass.
vec3 scatter(vec3 r, float mu) {
  const vec3 betaR = vec3(.005802,.013558,.0331);
  const vec3 ozone = vec3(.00065,.00188,.000085);
  float betaM = .0016*uTurbidity*(1.+uHumidity);
  float g = .78 + .06*uHumidity;
  float phaseR = .0596831*(1.+mu*mu);
  float phaseM = .0795775*(1.-g*g)/pow(max(.001,1.+g*g-2.*g*mu),1.5);
  float alt = clamp(uEye.y*.001,0.,50.);
  float b = (6371.+alt)*max(0.,r.y);
  float endT = sqrt(b*b+(80.-alt)*(12822.+alt))-b;
  vec3 optical = vec3(0.), result = vec3(0.);
  for(int i=0; i<9; i++) {
    float f = float(i)/9., ds = endT*(2.*f+1./9.)/9.;
    float t = endT*f*f+.5*ds;
    float h = alt + t*max(r.y,0.) + t*t*(1.-r.y*r.y)/12742.;
    float dr = exp(-h/8.), dm = exp(-h/1.25);
    float oz = max(0.,1.-abs(h-25.)/15.);
    vec3 ext = betaR*dr + vec3(betaM*dm*1.1) + ozone*oz;
    float s = uSun.y + t*mu/6371.;
    float visible = smoothstep(-.009,.008,s+sqrt(h/3185.5));
    float air = inversesqrt(max(s,0.)*max(s,0.)+.0014);
    vec3 solar = (betaR*dr*8. + vec3(betaM*dm*1.38) + ozone*clamp(40.-h,0.,15.))*air;
    solar *= 1.+max(-s,0.)*16.;
    vec3 trans = exp(-optical-.5*ext*ds-solar);
    result += visible*ds*trans*(betaR*dr*phaseR + vec3(betaM*dm*phaseM));
    optical += ext*ds;
  }
  return result * vec3(17.,17.4,18.);
}
void main() {
  vec3 r = normalize(vRay);
  float pixel = max(max(length(dFdx(r)),length(dFdy(r))),1e-5);
  float mu = clamp(dot(r,uSun),-1.,1.);
  float sunDist = length(r-uSun);
  float moonDist = length(r-uMoon);
  float above = smoothstep(-.012,.008,r.y);
  float vis = smoothstep(-.015,.015,uSun.y);
  float haze = exp(-max(r.y,0.)*mix(14.,3.,uMist))*exp(-max(uEye.y,0.)*.001);
  vec3 sky = vec3(.0014,.0035,.012) + scatter(r,mu);
  sky += vec3(.026,.067,.18)*uDusk + uDusk*vec3(1.,.32,.065)*exp(-max(r.y,0.)*7.)*(.12+.42*max(mu,0.));
   float duskHeight=smoothstep(.018,.68,max(r.y,0.));
   vec3 duskGradient=mix(vec3(1.12,.31,.075),vec3(.026,.073,.245),duskHeight);
   float goldenAmount=smoothstep(-.075,.055,uSun.y)*(1.-smoothstep(.055,.39,uSun.y))*.48;
   sky=mix(sky,duskGradient,max(uDusk*.72,goldenAmount));
  sky *= mix(vec3(1.),vec3(1.,.80,.49),uDusk*vis*max(0.,mu));
   sky = mix(sky,mix(uHorizon,vec3(.31,.16,.125),uDusk*.52),haze*(.16+.15*uHumidity));
  float night = 1.-smoothstep(.012,.12,dot(sky,vec3(.2126,.7152,.0722)));
  if(night>.001 && r.y>0.) sky += stars(r,pixel)*night*smoothstep(0.,.17,r.y);
  sky = mix(sky, uHorizon*(.55+.32*max(r.y,0.)), uStorm*.9);
  float disc = (1.-smoothstep(.0055-.5*pixel,.0055+.5*pixel,sunDist))*min(1.,.000121/max(pixel*pixel,1e-8));
  vec3 glow = mix(uSunColor,vec3(1.,.68,.29),.22);
  sky += vis*pow(1.-uStorm,3.)*glow*(disc*52. + 1.45*exp(-sunDist*36.) + .18*exp(-sunDist*6.));
  float radius = .012;
  if (moonDist<radius+pixel) {
    vec3 tangent = (r-dot(r,uMoon)*uMoon)/radius;
    vec3 n = normalize(tangent-uMoon*sqrt(max(0.,1.-dot(tangent,tangent))));
    float maria = .60+.4*smoothstep(.28,.6,grainField(n*4.))-.12*grainField(n*23.);
    maria += craters(n,3.4)+.6*craters(n,10.);
    float lit = .007 + .59*pow(max(dot(n,uSun),0.),.52);
    sky = mix(sky,vec3(.82,.89,1.)*maria*lit,(1.-uStorm)*(1.-smoothstep(radius-pixel*.5,radius+pixel*.5,moonDist)));
  }
  sky += vec3(.044,.073,.12)*exp(-30.*moonDist)*night*(1.-uStorm)*(.5-.5*dot(uMoon,uSun));
  sky += vec3(.64,.75,1.)*uFlash*(.38+.62*max(r.y,0.));
  sky = mix(sky,uHorizon,clamp(uMist*haze,.0,.96));
  vec3 below = mix(uGround*.28,uHorizon,exp(min(r.y,0.)*28.));
  sky=clamp(sky,vec3(0.),vec3(12.));
  gl_FragColor = vec4(mix(below, sky, above),1.);
}`;
