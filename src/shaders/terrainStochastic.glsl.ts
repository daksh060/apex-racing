import { CLOUD_SHADOW_GLSL } from './volumetricClouds.glsl';

export const TERRAIN_VERTEX = /* glsl */ `
attribute vec4 aSplat0;
attribute vec4 aSplat1;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vSplat0,vSplat1;
varying float vFogHeight;
void main(){
  vec4 world=modelMatrix*vec4(position,1.);
  vWorld=world.xyz;vNormal=normalize(mat3(modelMatrix)*normal);vSplat0=aSplat0;vSplat1=aSplat1;
  vFogHeight=world.y;
  gl_Position=projectionMatrix*viewMatrix*world;
}`;

export const TERRAIN_FRAGMENT = /* glsl */ `
${CLOUD_SHADOW_GLSL}
uniform highp sampler2DArray uAlbedoArray,uDetailArray;
uniform sampler2D uCurvatureTex;
uniform samplerCube uSkyCube;
uniform highp sampler2DShadow uShadowMap;
uniform mat4 uShadowMatrix;
uniform vec2 uShadowTexel;
uniform vec3 uSunColor,uSunDir,uGroundColor,uFogColor,uEye;
uniform float uDay,uWetness,uPuddle,uFogDensity,uHeightFalloff,uTerrainTime,uHasShadow,uFlash;
varying vec3 vWorld,vNormal;
varying vec4 vSplat0,vSplat1;
varying float vFogHeight;
float hash21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}
float tileNoise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  float a=hash21(i),b=hash21(i+vec2(1,0)),c=hash21(i+vec2(0,1)),d=hash21(i+vec2(1));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}
vec2 stochasticUv(vec2 p,int layer){
  float seed=float(layer)*.73;
  vec2 warp=vec2(sin(p.y*.213+seed),cos(p.x*.187-seed));
  warp+=.42*vec2(sin((p.x+p.y)*.071+seed*1.7),cos((p.x-p.y)*.063-seed));
  vec2 macro=p*.052+vec2(seed*4.7,-seed*7.1);
  vec2 broken=vec2(tileNoise(macro),tileNoise(macro+vec2(19.3,7.1)))-.5;
  return p+warp*.23+broken*1.24;
}
vec2 stochasticGradient(vec2 p,vec2 g,int layer){
  float seed=float(layer)*.73;
  float a=(p.x+p.y)*.071+seed*1.7,b=(p.x-p.y)*.063-seed;
  float dux=1.+.23*.42*.071*cos(a);
  float duy=.23*(.213*cos(p.y*.213+seed)+.42*.071*cos(a));
  float dvx=.23*(-.187*sin(p.x*.187-seed)-.42*.063*sin(b));
  float dvy=1.+.23*.42*.063*sin(b);
  return vec2(dux*g.x+duy*g.y,dvx*g.x+dvy*g.y);
}
vec4 albedo(int i,vec2 p,vec2 dx,vec2 dy){
  return textureGrad(uAlbedoArray,vec3(stochasticUv(p,i),float(i)),stochasticGradient(p,dx,i),stochasticGradient(p,dy,i));
}
vec4 detail(int i,vec2 p,vec2 dx,vec2 dy){
  return textureGrad(uDetailArray,vec3(stochasticUv(p,i),float(i)),stochasticGradient(p,dx,i),stochasticGradient(p,dy,i));
}
float pcf(vec4 clip){
  if(uHasShadow<.5)return 1.;
  vec3 q=clip.xyz/clip.w;
  if(q.z>1.||any(lessThan(q.xy,vec2(0.)))||any(greaterThan(q.xy,vec2(1.))))return 1.;
  vec2 r=uShadowTexel*.5;float z=q.z-.0014;
  float a=textureGrad(uShadowMap,vec3(q.xy+vec2(-r.x,-r.y),z),vec2(0.),vec2(0.));
  float b=textureGrad(uShadowMap,vec3(q.xy+vec2( r.x,-r.y),z),vec2(0.),vec2(0.));
  float c=textureGrad(uShadowMap,vec3(q.xy+vec2(-r.x, r.y),z),vec2(0.),vec2(0.));
  float d=textureGrad(uShadowMap,vec3(q.xy+vec2( r.x, r.y),z),vec2(0.),vec2(0.));
  return (a+b+c+d)*.25;
}
vec3 safeNormal(vec3 v){return v*inversesqrt(max(dot(v,v),1e-7));}
vec3 rockTriplanarNormal(vec3 n,vec4 dx,vec4 dy,vec4 dz){
  vec2 x=dx.xy*2.-1.,y=dy.xy*2.-1.,z=dz.xy*2.-1.;
  float nx=sqrt(max(1.-dot(x,x),.001)),ny=sqrt(max(1.-dot(y,y),.001)),nz=sqrt(max(1.-dot(z,z),.001));
  vec3 tx=vec3(sign(n.x)*nx,x.x,x.y),ty=vec3(y.x,sign(n.y)*ny,y.y),tz=vec3(z.x,z.y,sign(n.z)*nz);
  vec3 w=pow(max(abs(n),vec3(.001)),vec3(4.));w/=max(w.x+w.y+w.z,.001);
  return safeNormal(tx*w.x+ty*w.y+tz*w.z);
}
void main(){
  vec3 n=safeNormal(vNormal),an=abs(n);vec2 uv=vWorld.xz*.038;
  vec2 flatDx=dFdx(uv),flatDy=dFdy(uv);
  vec2 rockX=vWorld.yz*.034,rockY=vWorld.xz*.034,rockZ=vWorld.xy*.034;
  vec2 rockXDx=dFdx(rockX),rockXDy=dFdy(rockX),rockYDx=dFdx(rockY),rockYDy=dFdy(rockY),rockZDx=dFdx(rockZ),rockZDy=dFdy(rockZ);
  vec3 col=vec3(0.),detailNormal=vec3(0.),rockNormal=vec3(0.);float roughness=0.,ao=0.;
  // ANGLE lowers dynamically indexed array reads to a varying loop. Emit
  // fixed layer accesses so the texture gradients stay defined at transitions.
  ${[0,1,2,4,5,6].map(i=>`{
    float w=${i<4?'vSplat0':'vSplat1'}[${i%4}];
    if(w>=.0005){
      vec4 c=albedo(${i},uv,flatDx,flatDy),d=detail(${i},uv,flatDx,flatDy);
      col+=c.rgb*w;roughness+=d.z*w;ao+=d.w*w;detailNormal+=vec3(d.xy*2.-1.,0.)*w;
    }
  }`).join('\n')}
  if(vSplat0.w>=.0005){
       float w=vSplat0.w;
      float sum=an.x+an.y+an.z+.0001;
       vec3 tri=albedo(3,rockX,rockXDx,rockXDy).rgb*(an.x/sum)+albedo(3,rockY,rockYDx,rockYDy).rgb*(an.y/sum)+albedo(3,rockZ,rockZDx,rockZDy).rgb*(an.z/sum);
       vec4 dx=detail(3,rockX,rockXDx,rockXDy),dy=detail(3,rockY,rockYDx,rockYDy),dz=detail(3,rockZ,rockZDx,rockZDy);
      col+=tri*w;roughness+=dy.z*w;ao+=dy.w*w;
      rockNormal+=rockTriplanarNormal(n,dx,dy,dz)*w;
  }
  float patchiness=tileNoise(vWorld.xz*.083)*.68+tileNoise(vWorld.xz*.46)*.32;
  float soil=smoothstep(.27,.76,patchiness+.55*(1.-n.y));
  float verge=clamp(vSplat0.x+vSplat1.y+vSplat1.z,0.,1.);
  col=mix(col,col*vec3(.9,.73,.91),vSplat0.z);
  col=mix(col,vec3(.097,.077,.052)*(.63+.69*patchiness),vSplat0.z*soil*.61+verge*(1.-verge)*1.6);
  col=mix(col,col*vec3(.46,.55,.63),vSplat0.y*(1.-smoothstep(.2,3.2,vWorld.y+.95*patchiness)));
  n=safeNormal(n+vec3(detailNormal.x,0.,detailNormal.y)*.22+rockNormal*.67);
  float wet=clamp(uWetness+uPuddle*.15,0.,1.);roughness=clamp(roughness*(1.-wet*.68),.065,1.);
  float shadow=pcf(uShadowMatrix*vec4(vWorld,1.));
  float cloud=sampleCloudShadow(vWorld.xz,uTerrainTime);
  vec3 l=normalize(uSunDir);float ndl=max(dot(n,l),0.);
  vec3 view=safeNormal(uEye-vWorld),halfway=safeNormal(l+view);
  float spec=pow(max(dot(n,halfway),0.),mix(128.,8.,roughness));
  vec3 sky=texture(uSkyCube,reflect(-view,n)).rgb;
  float puddle=clamp(vSplat1.w*uPuddle*1.8,0.,1.);
  vec2 curvatureUV=clamp(vWorld.xz/4000.+.5,vec2(.001),vec2(.999));
  float curvature=clamp(texture(uCurvatureTex,curvatureUV).r,0.,1.);
  float gullyAO=1.-smoothstep(.08,.62,curvature)*.34;
   // Blue-violet sky fill keeps shadowed slopes legible and avoids the old
   // brown/black valley floor. AO remains on indirect light only.
   vec3 skyFill=mix(vec3(.105,.135,.205),vec3(.34,.40,.53),smoothstep(-.04,.88,n.y));
   vec3 diffuseLight=skyFill*(.095+.905*uDay)+uSunColor*ndl*shadow*cloud*(.30+.72*uDay)+vec3(.54,.65,.91)*uFlash;
  vec3 base=col*diffuseLight;
  base*=mix(.78,1.,ao)*gullyAO;
  base+=min(sky,vec3(3.2))*(.021+wet*.078+puddle*.14)*(.18+.82*uDay)+uSunColor*spec*(.055+wet*.32)*shadow*cloud;
  float distanceToEye=length(uEye-vWorld),dy=dot(vWorld-uEye,vec3(0.,1.,0.));
  float xFog=clamp(dy*uHeightFalloff,-12.,12.);
  float mass=abs(xFog)<.001?1.-.5*xFog:(1.-exp(-xFog))/xFog;
  float optical=distanceToEye*uFogDensity*(.068+.15*mass*exp(-max(0.,uEye.y)*uHeightFalloff));
  base=mix(base,uFogColor,1.-exp(-optical*optical));
  gl_FragColor=vec4(clamp(base,vec3(0.),vec3(32.)),1.);
}`;
