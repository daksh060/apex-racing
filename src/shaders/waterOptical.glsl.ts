export const WATER_VERTEX = /* glsl */ `
uniform vec2 uWaveDir[8];uniform vec4 uWave[8];uniform float uTime;
uniform vec3 uEye;
varying vec3 vWorld,vNormal,vView;
varying float vHeight,vCrest;
void main(){
  vec4 world=modelMatrix*vec4(position,1.);vec3 p=world.xyz;
  float jxx=1.,jxz=0.,jzz=1.,dyx=0.,dyz=0.,crest=0.;
  for(int i=0;i<8;i++){
     vec2 d=normalize(uWaveDir[i]);vec4 w=uWave[i];float k=6.28318530718/w.y;
     float distanceToEye=length(uEye-p);
     // Fade waves below the projected pixel footprint. The old full-strength
     // centimetre waves were sampled by huge far-ocean triangles and made
     // repeating, saw-tooth reflection bands.
     float footprint=1.-smoothstep(w.y*9.,w.y*24.,distanceToEye);
     float omega=sqrt(9.81*k)*w.w,phase=k*dot(d,p.xz)-omega*uTime;
     float sn=sin(phase),cs=cos(phase),a=w.x*footprint*.72,q=w.z*footprint/(k*max(a,.0001)*8.);
     p.xz+=q*a*footprint*d*cs;p.y+=a*sn;
     jxx-=q*a*footprint*k*d.x*d.x*sn;jxz-=q*a*footprint*k*d.x*d.y*sn;jzz-=q*a*footprint*k*d.y*d.y*sn;
    dyx+=a*k*d.x*cs;dyz+=a*k*d.y*cs;crest=max(crest,abs(sn)*w.z);
  }
   vec3 rawNormal=cross(vec3(jxz,dyz,jzz),vec3(jxx,dyx,jxz));
   vec3 normal=rawNormal*inversesqrt(max(dot(rawNormal,rawNormal),1e-8));
  vec4 view=viewMatrix*vec4(p,1.);vWorld=p;vNormal=normal;vView=normalize(uEye-p);
  vHeight=p.y;vCrest=crest;gl_Position=projectionMatrix*view;
}`;

export const WATER_FRAGMENT = /* glsl */ `
uniform sampler2D uHeightTex,uPlanar;
uniform samplerCube uEnvironment;
uniform mat4 uPlanarMatrix;
uniform vec2 uHeightTexel,uViewport;
uniform vec4 uWakePoints[8];
uniform float uTime,uSeaLevel,uWorldSize,uWetness,uPlanarActive,uDay,uMoonLight,uWindSpeed;
uniform vec3 uSun,uSunColor,uMoon,uFogColor,uEye;
varying vec3 vWorld,vNormal,vView;
varying float vHeight,vCrest;
float heightAt(vec2 world){
  vec2 uv=clamp(world/uWorldSize+.5,0.,1.);
  vec2 p=uv*(1./uHeightTexel-1.),base=floor(p),f=fract(p);
  float a=texture(uHeightTex,(base+vec2(.5,.5))*uHeightTexel).r;
  float b=texture(uHeightTex,(base+vec2(1.5,.5))*uHeightTexel).r;
  float c=texture(uHeightTex,(base+vec2(.5,1.5))*uHeightTexel).r;
  float d=texture(uHeightTex,(base+vec2(1.5))*uHeightTexel).r;
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}
float hash21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float voronoi(vec2 p){vec2 cell=floor(p),f=fract(p);float d=2.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y),o=vec2(hash21(cell+g),hash21(cell+g+31.7));vec2 r=g+o-f;d=min(d,dot(r,r));}return sqrt(d);}
float wakeField(vec2 world,out vec2 wakeNormal){
  float total=0.;wakeNormal=vec2(0.);
  for(int i=0;i<8;i++)if(uWakePoints[i].w>0.){
    vec2 delta=world-uWakePoints[i].xy;float distanceToWake=length(delta),radius=uWakePoints[i].z;
    float envelope=exp(-distanceToWake/max(radius,1.))*(1.-smoothstep(radius*1.5,radius*2.8,distanceToWake));
    float wave=sin(distanceToWake*1.2-uTime*3.7)*envelope*uWakePoints[i].w;
    total+=wave;wakeNormal+=delta/max(distanceToWake,.0001)*wave*.09;
  }
  return total;
}
void main(){
  float ground=heightAt(vWorld.xz);
  float depth=max(0.,vHeight-ground);
  vec2 wakeNormal;float wake=wakeField(vWorld.xz,wakeNormal);
   float t=uTime;vec2 micro=vec2(sin(vWorld.x*1.7+t*1.8),cos(vWorld.z*1.9-t*1.6))*.004;
  vec2 dropCell=floor(vWorld.xz*.29);vec2 dropCenter=vec2(hash21(dropCell),hash21(dropCell+18.1));
  float dropDistance=length(fract(vWorld.xz*.29)-dropCenter);
   float rainRipple=sin(dropDistance*78.-t*13.)*exp(-dropDistance*15.)*uWetness*.012;
  vec3 rawNormal=vNormal+vec3(micro.x+wakeNormal.x+rainRipple,0.,micro.y+wakeNormal.y-rainRipple);
  vec3 n=rawNormal*inversesqrt(max(dot(rawNormal,rawNormal),1e-8));
  vec3 view=normalize(uEye-vWorld),reflection=reflect(-view,n);
  vec3 skyRay=vec3(reflection.x,max(.045,abs(reflection.y)),reflection.z);
  vec3 sky=min(texture(uEnvironment,skyRay).rgb,vec3(1.8));
  if(uPlanarActive>.5){
    vec4 reflected=uPlanarMatrix*vec4(vWorld,1.);
    vec2 planarUv=reflected.xy/max(reflected.w,1e-5)*.5+.5;
    if(reflected.w>0.&&all(greaterThanEqual(planarUv,vec2(0.)))&&all(lessThanEqual(planarUv,vec2(1.))))
    {
      vec2 edge=min(planarUv,1.-planarUv);
      float coverage=smoothstep(.0,.08,min(edge.x,edge.y));
      vec3 reflectedColor=texture(uPlanar,clamp(planarUv+n.xz*.018,.001,.999)).rgb;
      sky=mix(sky,min(reflectedColor,vec3(1.8)),.54*coverage);
    }
  }
   const float waterIor=1.333;
   float f0=(1.-waterIor)/(1.+waterIor);f0*=f0;
   float fresnel=f0+(1.-f0)*pow(1.-clamp(dot(n,view),0.,1.),5.);
  vec3 shallow=vec3(.006,.22,.26),middle=vec3(.004,.075,.19),deep=vec3(.002,.018,.085);
  vec3 water=mix(shallow,middle,1.-exp(-max(depth,0.)*.095));water=mix(water,deep,1.-exp(-max(depth,0.)*.027));
  vec3 absorb=exp(-max(depth,0.)*vec3(.18,.075,.038));
  vec3 transmission=water*absorb+deep*(1.-absorb);
  vec3 light=normalize(uSun),halfway=view+light;
  halfway*=inversesqrt(max(dot(halfway,halfway),1e-8));
  float spec=pow(max(dot(n,halfway),0.),mix(148.,25.,clamp(vCrest*.16,0.,.7)));
  float glint=pow(max(dot(reflection,light),0.),250.);
  float shore=1.-smoothstep(0.,3.2,depth);
  float foam=shore*(.18+.48*smoothstep(.32,.9,vCrest));
  foam+=exp(-max(depth,0.)*1.1)*.24*smoothstep(.34,.88,vCrest);
  float caustic1=1.-voronoi(vWorld.xz*.105+vec2(t*.11,-t*.07));
  float caustic2=1.-voronoi(vWorld.xz*.071+vec2(-t*.08,t*.13));
  float caustic=pow(clamp(caustic1*caustic2,0.,1.),2.)*exp(-max(depth,0.)*.56);
  vec3 sss=vec3(.02,.46,.42)*caustic*(.15+.5*max(dot(-n,light),0.))*(1.-smoothstep(4.,20.,max(depth,0.)));
  float lace=smoothstep(.19,.72,.67*caustic1+.33*caustic2);
  float foamAlpha=clamp(foam*(.38+1.2*lace)+max(wake,0.)*.2,0.,.88);
   vec3 color=mix(transmission,sky,min(.68,fresnel));
   color+=uSunColor*(min(spec*.24,.24)+min(glint*.16,.22))*(uDay*.68+.16)+vec3(.18,.38,.56)*uMoonLight*min(spec*.28,.34)+sss;
  color=mix(color,vec3(.49,.72,.72),foamAlpha)*(.13+.87*uDay);
  float distanceToEye=length(uEye-vWorld);float fogD=distanceToEye*.00034;
  float fogAmount=1.-exp(-fogD*fogD);
  vec3 seaFog=mix(vec3(.035,.105,.19),uFogColor,.18);
  color=mix(color,seaFog,fogAmount);
  gl_FragColor=vec4(clamp(color,vec3(0.),vec3(4.5)),1.);
}`;
