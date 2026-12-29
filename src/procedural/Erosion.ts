export interface ErosionOptions { droplets?: number; maxLifetime?: number; inertia?: number; capacity?: number; erodeRate?: number; depositRate?: number; evaporation?: number }

export function hydraulicErosion(height: Float32Array, size: number, seed: number, options: ErosionOptions = {}): void {
  const droplets = options.droplets ?? Math.min(130000, size * size * .55);
  const maxLife = options.maxLifetime ?? 28, inertia = options.inertia ?? .08;
  const capacityFactor = options.capacity ?? 3.2, erodeRate = options.erodeRate ?? .24;
  const depositRate = options.depositRate ?? .32, evaporation = options.evaporation ?? .025;
  let randomState = seed >>> 0 || 1;
  const random = (): number => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return randomState / 4294967296;
  };
  const cells = size - 1;
  for (let drop = 0; drop < droplets; drop++) {
    let x = 1 + random() * (cells - 2), z = 1 + random() * (cells - 2);
    let dx = 0, dz = 0, water = 1, sediment = 0;
    for (let life = 0; life < maxLife; life++) {
      const ix = x | 0, iz = z | 0;
      if (ix < 1 || iz < 1 || ix >= cells - 1 || iz >= cells - 1) break;
      const fx = x - ix, fz = z - iz, index = iz * size + ix;
      const h00 = height[index], h10 = height[index+1], h01 = height[index+size], h11 = height[index+size+1];
      const gx = (h10-h00)*(1-fz)+(h11-h01)*fz, gz = (h01-h00)*(1-fx)+(h11-h10)*fx;
      dx = dx*inertia-gx*(1-inertia); dz = dz*inertia-gz*(1-inertia);
      const len = Math.hypot(dx,dz);
      if (len < 1e-6) { const angle=random()*Math.PI*2; dx=Math.cos(angle); dz=Math.sin(angle); }
      else { dx/=len; dz/=len; }
      const nx=x+dx, nz=z+dz, nix=nx|0, niz=nz|0;
      if (nix<1||niz<1||nix>=cells-1||niz>=cells-1) break;
      const nfx=nx-nix,nfz=nz-niz,ni=niz*size+nix;
      const nh=height[ni]*(1-nfx)*(1-nfz)+height[ni+1]*nfx*(1-nfz)+height[ni+size]*(1-nfx)*nfz+height[ni+size+1]*nfx*nfz;
      const current=h00*(1-fx)*(1-fz)+h10*fx*(1-fz)+h01*(1-fx)*fz+h11*fx*fz;
      const delta=nh-current, capacityNow=Math.max(-delta*.9,.012)*len*water*capacityFactor;
      if(sediment>capacityNow||delta>0) {
        const amount=delta>0?Math.min(sediment,delta):Math.min(sediment-capacityNow,depositRate);
        sediment-=amount;
        height[index]+=amount*(1-fx)*(1-fz);height[index+1]+=amount*fx*(1-fz);
        height[index+size]+=amount*(1-fx)*fz;height[index+size+1]+=amount*fx*fz;
      } else {
        const amount=Math.min((capacityNow-sediment)*erodeRate,-delta*.85);
        height[index]-=amount*(1-fx)*(1-fz);height[index+1]-=amount*fx*(1-fz);
        height[index+size]-=amount*(1-fx)*fz;height[index+size+1]-=amount*fx*fz;
        sediment+=amount;
      }
      x=nx;z=nz;water*=1-evaporation;
      if(water<.12) break;
    }
  }
}

export function thermalErosion(height: Float32Array, size: number, iterations = 5, talus = 1.35, rate = .23): void {
  const delta=new Float32Array(height.length);
  for(let pass=0;pass<iterations;pass++) {
    delta.fill(0);
    for(let z=1;z<size-1;z++) for(let x=1;x<size-1;x++) {
      const i=z*size+x,h=height[i];
      for(let dz=-1;dz<=1;dz++) for(let dx=-1;dx<=1;dx++) {
        if(dx===0&&dz===0)continue;
        const n=i+dz*size+dx,dist=dx!==0&&dz!==0?1.41421356:1;
        const excess=h-height[n]-talus*dist;
        if(excess>0){const move=excess*rate*.125;delta[i]-=move;delta[n]+=move;}
      }
    }
    for(let i=0;i<height.length;i++)height[i]+=delta[i];
  }
}
