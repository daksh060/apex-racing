import {CLOUD_SHADOW_GLSL} from './volumetricClouds.glsl';
export const ROAD_VERTEX = /* glsl */ `
attribute vec3 aFeatures;
varying vec3 vFeatures;
attribute float aLateral,aAlong,aType,aCamber,aPath;
varying vec3 vWorld,vNormal;
varying float vLateral,vAlong,vType,vCamber,vPath;
void main(){vFeatures=aFeatures;vec4 world=modelMatrix*vec4(position,1.);vWorld=world.xyz;vNormal=normalize(mat3(modelMatrix)*normal);vLateral=aLateral;vAlong=aAlong;vType=aType;vCamber=aCamber;vPath=aPath;gl_Position=projectionMatrix*viewMatrix*world;}`;

export const ROAD_FRAGMENT = /* glsl */ `
${CLOUD_SHADOW_GLSL}
varying vec3 vFeatures;
uniform vec2 uPortals;
uniform highp sampler2DShadow uDepth;
uniform mat4 uShadow;
uniform float uAtlas,uDay,uFlash;
uniform highp sampler2DArray uSurfaceAlbedo,uSurfaceDetail;
uniform samplerCube uSkyCube;
uniform vec3 uEye,uSunDir,uSunColor,uFogColor;
uniform vec4 uVehicle;
uniform float uBeam;
uniform float uWetness,uPuddle,uFogDensity,uHeightFalloff,uHiddenPath;
varying vec3 vWorld,vNormal;
varying float vLateral,vAlong,vType,vCamber,vPath;
float hash(vec2 p){return fract(sin(dot(p,vec2(41.37,289.11)))*951.1357);}
float roadNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float a=hash(i),b=hash(i+vec2(1,0)),c=hash(i+vec2(0,1)),d=hash(i+vec2(1));return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
float roadFbm(vec2 p){
  return roadNoise(p)*.5714286+roadNoise(p*2.03+vec2(13.1,7.7))*.2857143+
    roadNoise(p*4.11+vec2(-5.3,21.9))*.1428571;
}
void main(){
  if(uHiddenPath>-.5&&abs(vPath-uHiddenPath)<.5)discard;
  int layer=vType<.5?0:(vType<1.5?5:6);vec2 uv=vWorld.xz*.056;
  vec2 macro=vWorld.xz*.0014;
  vec2 local=uv+.16*vec2(roadNoise(macro+vec2(7.1,0.))-0.5,roadNoise(macro+vec2(0.,13.7))-0.5)
    +.035*vec2(sin(uv.y*.42),cos(uv.x*.33));
  vec4 stone=texture(uSurfaceAlbedo,vec3(local,float(layer))),detail=texture(uSurfaceDetail,vec3(local,float(layer)));
  float alpine=1.-step(.5,abs(vPath-1.)),race=1.-step(.5,abs(vPath-6.));
  float portal=min(vAlong-uPortals.x,uPortals.y-vAlong);
  float cover=alpine*smoothstep(-4.,9.,portal),dry=alpine*smoothstep(1.,17.,portal);
  float side=abs(vLateral),distanceToEye=length(uEye-vWorld);
  float fine=1.-smoothstep(12.,55.,distanceToEye);
  vec4 chip=texture(uSurfaceDetail,vec3(vWorld.xz*.21,0.));
  float age=roadNoise(vWorld.xz*.023);
  vec3 base=stone.rgb*(.94+.14*age+fine*(chip.z-.86)*.84);
  base*=mix(vec3(1.),vec3(1.09,1.075,1.04),alpine);
  base*=mix(vec3(1.),vec3(.84,.87,.91),race);
  float cell=floor(vAlong/37.);
  float seed=hash(vec2(cell,vPath));
  float cut=max(abs(mod(vAlong,37.)-13.)-(1.1+seed*1.75),abs(vLateral-(seed-.86)*3.7)*8.-1.22);
  float repair=step(.74,seed)*(1.-smoothstep(-.04,.04,cut))*(1.-smoothstep(.64,.74,side))*fine;
  base*=1.-repair*.23;
  float edge=smoothstep(.81,.995,side+.05*(chip.w-.85));
  vec3 grit=texture(uSurfaceAlbedo,vec3(vWorld.xz*.19,5.)).rgb;
  base=mix(base,grit,edge*.72*(1.-cover));
  float aa=max(.003,fwidth(vLateral));
  float paintLine=(1.-smoothstep(.008,.012+aa,abs(abs(vLateral)-.78)));
  float blind=max(alpine*smoothstep(-46.,-17.,portal),smoothstep(.28,.65,vFeatures.x));
  float dash=smoothstep(.14,.18,abs(fract(vAlong/13.)-.5));
  float divider=(1.-smoothstep(.006,.009+aa,side))*mix(1.-dash,1.,blind);
  if(vPath<5.5&&vType<.5)paintLine+=divider;
  float shoulder=(1.-smoothstep(.88,.97,abs(vLateral)));
  float curbStripe=step(.5,fract(vAlong*.093));
  float curb=shoulder*smoothstep(.79,.83,abs(vLateral))*(1.-smoothstep(.94,.985,abs(vLateral)));
  vec3 paint=mix(vec3(.82,.79,.68),vec3(.88,.12,.045),curb*curbStripe);
  float wear=roadNoise(vec2(vAlong*.09,vLateral*67.));
  curb*=race*smoothstep(.18,.55,vFeatures.y);
  paint=mix(vec3(.78,.765,.708),paint,curb);
  if(vType>.5)paintLine=0.;
  base=mix(base,paint,clamp((paintLine*.78+curb*.82)*(.73+.27*wear),0.,1.));
  float wheel=abs(side-.38)-.108;
  float tracks=exp(-wheel*wheel*215.)*(.09+.5*vFeatures.x+.4*vFeatures.y)*(1.-step(.5,vType));
  base*=1.-tracks*(.15+race*.21)*(.6+.4*wear);
  float wet=clamp(uWetness*(1.-dry*.98),0.,1.);
  // Puddle coverage follows broad drainage variation and fine aggregate, so
  // reflections form connected low spots instead of a grid of square dots.
  float drainage=roadFbm(vWorld.xz*.115+vec2(vCamber*1.7,0.));
  float microPits=roadNoise(vWorld.xz*.63+vec2(4.7,-9.2));
  float puddle=uPuddle*(1.-dry)*smoothstep(.56,.69,drainage+.11*(microPits-.5)+.08*side)*(.94-.74*edge);
  float film=clamp(wet*(.46+.32*drainage)+puddle*.78,0.,1.);
  base*=1.-wet*(.105+tracks*.075)-puddle*.19;
  vec2 grains=(detail.xy-.5)*.21+(chip.xy-.5)*fine*.27;
  vec3 n=normalize(vNormal+vec3(grains.x,0.,grains.y)*(1.-.88*puddle));
  vec3 view=normalize(uEye-vWorld),light=normalize(uSunDir),halfway=view+light;
  halfway*=inversesqrt(max(dot(halfway,halfway),1e-8));
  float polished=tracks*(1.-wet)*.24;
  float roughness=clamp((detail.z+.09*(age-.5)+repair*.05)*(1.-film*.68)-puddle*.32-polished,.12,.96);
  float gloss=pow(max(dot(n,halfway),0.),mix(148.,11.,roughness));
  vec3 reflectDir=reflect(-view,n);vec3 env=texture(uSkyCube,reflectDir).rgb;
  float ripple=sin(vWorld.x*.71+sin(vWorld.z*.18+uTime*.7)*1.6-uTime*1.9)*
    sin(vWorld.z*.57-uTime*1.3)*.5+.5;
  float puddleRipple=puddle*(1.-smoothstep(.035,.17,abs(ripple-.5)))*.055;
  float nv=clamp(dot(n,view),0.,1.),fresnel=.035+.965*pow(1.-nv,5.);
  float reflectionWeight=mix(.015,.32,fresnel)*film*(1.-roughness*.72)*(1.-.97*cover);
  vec4 shadow=uShadow*vec4(vWorld,1.);vec3 sc=shadow.xyz/max(.0001,shadow.w);
  float visibility=sampleCloudShadow(vWorld.xz,uTime)*(1.-cover);
  if(uAtlas>.5&&all(greaterThan(sc,vec3(0.)))&&all(lessThan(sc,vec3(1.))))visibility*=textureGrad(uDepth,vec3(sc.xy,sc.z-.00042),vec2(0.),vec2(0.));
  vec3 sun=uSunColor*visibility;
  float ambient=mix(.053+.44*uDay,.143,cover);
  vec3 color=base*(ambient+max(dot(n,light),0.)*sun*1.28+uFlash*vec3(.6,.7,1.)*(1.-cover))*mix(.86,1.,detail.w)
    +env*reflectionWeight+sun*gloss*(.023+film*(.11+.19*fresnel)+polished*.13)
    +vec3(.1,.25,.28)*puddleRipple;
  float phase=(vAlong-uPortals.x)/max(1.,uPortals.y-uPortals.x)*19.;
  float fixture=pow(.5+.5*cos(phase*2.094395),2.);
  float softPool=cover*(.20+.67*fixture)*(.47+.53*smoothstep(.02,.72,side));
  color+=base*vec3(1.32,1.14,.85)*(softPool+vFeatures.z*(1.-uDay)*1.6);
  float studs=(1.-smoothstep(.006,.013+aa,abs(side-.738)))*(1.-smoothstep(.035,.088,abs(mod(vAlong,12.)-6.)));
  color+=vec3(.83,.63,.32)*studs*(1.-smoothstep(32.,85.,distanceToEye))*alpine;
  vec2 delta=vWorld.xz-uVehicle.xy;
  float ahead=dot(delta,uVehicle.zw);
  float across=abs(dot(delta,vec2(uVehicle.w,-uVehicle.z)));
  float pool=smoothstep(1.7,3.7,ahead)*(1.-smoothstep(17.,58.,ahead));
  pool*=1.-smoothstep(.22,.94,abs(across-.8)/max(1.,ahead*.25));
  color+=uBeam*pool*(base+vec3(.045,.055,.07))*(1.55+film*.64);
  float dy=vWorld.y-uEye.y,xFog=clamp(dy*uHeightFalloff,-12.,12.);
  float mass=abs(xFog)<.001?1.-.5*xFog:(1.-exp(-xFog))/xFog;
  float d=length(vWorld-uEye)*uFogDensity*(.068+.15*mass*exp(-max(0.,uEye.y)*uHeightFalloff));color=mix(color,uFogColor,1.-exp(-d*d));
  gl_FragColor=vec4(color,1.);
}`;
