export interface WaterVector {x:number;y:number;z:number}

// Shader-matched amplitudes, wavelengths, directions, steepness and phase speed.
// Wave phase is k dot(worldXZ,direction) - sqrt(g*k)*speed*time.
export const WATER_WAVE_COUNT=8;
export const WATER_WAVES=new Float32Array([
  -.94,.34,.78,52,.24,1.00,
  -.71,-.71,.49,34,.22,1.13,
  .18,-.98,.37,24,.19,.92,
  .98,-.20,.25,17,.16,1.19,
  -.42,.91,.17,11,.14,1.34,
  .66,.75,.12,7.5,.11,1.55,
  -.12,-.99,.085,4.7,.09,1.83,
  .86,-.51,.052,2.8,.075,2.08,
]);

export function sampleWaterHeight(x:number,z:number,time:number,seaLevel=0):number {
  let y=seaLevel;
  for(let i=0;i<WATER_WAVE_COUNT;i++) {
    const j=i*6,len=Math.hypot(WATER_WAVES[j],WATER_WAVES[j+1]),dx=WATER_WAVES[j]/len,dz=WATER_WAVES[j+1]/len,a=WATER_WAVES[j+2],wave=WATER_WAVES[j+3],speed=WATER_WAVES[j+5];
    const k=6.28318530718/wave,omega=Math.sqrt(9.81*k)*speed,phase=k*(dx*x+dz*z)-omega*time;
    y+=a*Math.sin(phase);
  }
  return y;
}

export function sampleWaterNormal(x:number,z:number,time:number,out:WaterVector={x:0,y:1,z:0}):WaterVector {
  let xx=0,xz=0,zz=0,yx=0,yz=0;
  for(let i=0;i<WATER_WAVE_COUNT;i++) {
    const j=i*6,len=Math.hypot(WATER_WAVES[j],WATER_WAVES[j+1]),dx=WATER_WAVES[j]/len,dz=WATER_WAVES[j+1]/len,a=WATER_WAVES[j+2],wave=WATER_WAVES[j+3],q=WATER_WAVES[j+4],speed=WATER_WAVES[j+5];
    const k=6.28318530718/wave,omega=Math.sqrt(9.81*k)*speed,phase=k*(dx*x+dz*z)-omega*time,s=Math.sin(phase),c=Math.cos(phase),ka=k*a;
    const steep=q/(k*a*8.);
    xx-=steep*dx*dx*s;xz-=steep*dx*dz*s;zz-=steep*dz*dz*s;yx+=ka*dx*c;yz+=ka*dz*c;
  }
  const nx=yz*xz-(1+zz)*yx,ny=(1+zz)*(1+xx)-xz*xz,nz=xz*yx-(1+xx)*yz,inv=1/Math.hypot(nx,ny,nz);
  out.x=nx*inv;out.y=ny*inv;out.z=nz*inv;return out;
}
