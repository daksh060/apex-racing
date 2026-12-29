import * as T from 'three';

export const SURFACE_NAMES = ['asphalt','sand','grass','rock','snow','gravel','cobble'] as const;
export type SurfaceName = typeof SURFACE_NAMES[number];
export interface SurfacePixels { name: SurfaceName; albedo: Uint8Array; normal: Uint8Array; roughness: Uint8Array; ao: Uint8Array; size: number }
export interface SurfaceTextures { albedo:T.DataArrayTexture; detail:T.DataArrayTexture; dispose():void }

const palettes: Record<SurfaceName, readonly [number,number,number,number]> = {
  asphalt:[72,75,78,.9], sand:[205,168,112,.91], grass:[72,128,58,.86], rock:[144,136,124,.93],
  snow:[224,231,235,.81], gravel:[117,108,91,.95], cobble:[102,101,92,.77],
};

function hash(x:number,y:number,seed:number):number {
  let n=(Math.imul(x,374761393)+Math.imul(y,668265263)+Math.imul(seed,1442695041))|0;
  n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967295;
}

function periodicNoise(x:number,y:number,cells:number,seed:number):number {
  const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
  const u=fx*fx*(3-2*fx),v=fy*fy*(3-2*fy);
  const a=hash(((ix%cells)+cells)%cells,((iy%cells)+cells)%cells,seed);
  const b=hash((((ix+1)%cells)+cells)%cells,((iy%cells)+cells)%cells,seed);
  const c=hash(((ix%cells)+cells)%cells,(((iy+1)%cells)+cells)%cells,seed);
  const d=hash((((ix+1)%cells)+cells)%cells,(((iy+1)%cells)+cells)%cells,seed);
  return (a+(b-a)*u)*(1-v)+(c+(d-c)*u)*v;
}

export function generateSurfacePixels(size=1024,seed=421,progress?:(fraction:number,name:SurfaceName)=>void):SurfacePixels[] {
  const result:SurfacePixels[]=[];
  const relief=new Float32Array(size*size);
  // Sample both borders at the same periodic phase. Using `size` as the
  // denominator leaves the last texel one sample short of the first texel,
  // which becomes a visible square seam after RepeatWrapping and mipmapping.
  const texelDenominator=Math.max(1,size-1);
  for(let kind=0;kind<SURFACE_NAMES.length;kind++) {
    const name=SURFACE_NAMES[kind],base=palettes[name];
    const albedo=new Uint8Array(size*size*4),normal=new Uint8Array(size*size*4);
    const roughness=new Uint8Array(size*size),ao=new Uint8Array(size*size);
    const frequency=name==='rock'?5:name==='cobble'?18:name==='asphalt'?28:12;
    for(let y=0;y<size;y++)for(let x=0;x<size;x++) {
      const u=x/texelDenominator,v=y/texelDenominator,index=y*size+x,rgba=index*4;
      const a=periodicNoise(u*frequency,v*frequency,frequency,seed+kind*17);
      const b=periodicNoise(u*frequency*3,v*frequency*3,frequency*3,seed+kind*37);
      const g=periodicNoise(u*frequency*9,v*frequency*9,frequency*9,seed+kind*61);
      const fine=periodicNoise(u*frequency*12,v*frequency*12,frequency*12,seed+kind*101);
      const aggregate=name==='asphalt'?(a-.5)*.058+(b-.5)*.06+(g-.5)*.095+(fine-.5)*.16:
        (a-.5)*.30+(b-.5)*.18+(g-.5)*.1+(fine-.5)*.12;
      let pit=0, polish=0;
      if(name==='asphalt') {
        polish=.035*periodicNoise(u*3,v*3,3,seed+7);
        pit=.065*Math.pow(1-fine,4);
      } else if(name==='cobble') {
        const row=Math.floor(v*20),px=(u*12+(row%2)*.5)%1,py=v*20%1;
        const joint=Math.min(px,1-px,py*.67,(1-py)*.67);
        pit=.38*Math.max(0,1-joint*17)+(hash(Math.floor(u*12+(row%2)*.5)%12,row%20,seed)-.5)*.21;
      } else if(name==='sand') pit=.08*Math.max(0,.4-b);
      else if(name==='rock') pit=.19*Math.pow(1-a,3)+.22*Math.max(0,1-Math.abs(b-.48)*24);
      else if(name==='gravel') pit=.28*Math.pow(1-g,2);
      else if(name==='snow') pit=.08*(1-b);
      else pit=.1*Math.pow(1-g,3);
      const shade=Math.max(.62,Math.min(1.24,1+aggregate-pit-polish));
      albedo[rgba]=Math.max(22,Math.min(238,base[0]*shade));
      albedo[rgba+1]=Math.max(22,Math.min(238,base[1]*shade));
      albedo[rgba+2]=Math.max(22,Math.min(238,base[2]*shade));albedo[rgba+3]=255;
      relief[index]=aggregate-pit;
      roughness[index]=Math.max(42,Math.min(250,255*(base[3]+pit*.18-polish*.64+(g-.5)*.1)));
      ao[index]=Math.max(92,Math.min(255,255*(1-pit*.8-Math.max(0,.5-a)*.2)));
    }
    const strength=name==='rock'||name==='cobble'?4:name==='sand'||name==='snow'?1.2:2.2;
    for(let y=0;y<size;y++)for(let x=0;x<size;x++) {
      const at=4*(y*size+x);
      const period=texelDenominator;
      const nx=strength*(relief[y*size+(x+period-1)%period]-relief[y*size+(x+1)%period]);
      const ny=strength*(relief[((y+period-1)%period)*size+x]-relief[((y+1)%period)*size+x]);
      const scale=127.5/Math.sqrt(nx*nx+ny*ny+1);
      normal[at]=127.5+scale*nx;normal[at+1]=127.5+scale*ny;normal[at+2]=127.5+scale;normal[at+3]=255;
    }
    result.push({name,albedo,normal,roughness,ao,size});
    progress?.((kind+1)/SURFACE_NAMES.length,name);
  }
  return result;
}

// Two sampler units cover all seven materials. XY is tangent normal, Z roughness, W AO.
export function createSurfaceTextures(pixels:SurfacePixels[],renderer:T.WebGLRenderer):SurfaceTextures {
  const size=pixels[0].size,count=size*size,depth=pixels.length;
  const rgb=new Uint8Array(count*depth*4),packed=new Uint8Array(rgb.length);
  for(let layer=0;layer<depth;layer++){
    const p=pixels[layer],offset=count*4*layer;
    rgb.set(p.albedo,offset);
    for(let i=0;i<count;i++){
      const k=offset+i*4;
      packed[k]=p.normal[i*4];packed[k+1]=p.normal[i*4+1];packed[k+2]=p.roughness[i];packed[k+3]=p.ao[i];
    }
  }
  const albedo=new T.DataArrayTexture(rgb,size,size,depth),detail=new T.DataArrayTexture(packed,size,size,depth);
  albedo.colorSpace=T.SRGBColorSpace;
  for(const texture of [albedo,detail]){
    texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.minFilter=T.LinearMipmapLinearFilter;
    texture.magFilter=T.LinearFilter;texture.generateMipmaps=true;
    texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());texture.needsUpdate=true;
  }
  return {albedo,detail,dispose(){albedo.dispose();detail.dispose()}};
}

