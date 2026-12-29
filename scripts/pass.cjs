const {chromium}=require('playwright-core');
const fs=require('node:fs'),assert=require('node:assert/strict');
const dir=process.env.RESULTS||'qa/pass',url=process.env.URL||'http://127.0.0.1:4387/';
fs.mkdirSync(dir,{recursive:true});
(async()=>{
  const browser=await chromium.launch({channel:'chrome'}),report={errors:[]};
  try{
    const p=await browser.newPage({viewport:{width:1280,height:720},serviceWorkers:'block'});
    p.on('pageerror',e=>report.errors.push(e.message));p.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,2200))});
    await p.route('**/src/main.ts*',async r=>{const response=await r.fetch();await r.fulfill({response,body:(await response.text()).replace('await session.open()','Object.assign(window,{engine,world,session,fly});await session.open()')})});
    await p.goto(url);await p.waitForSelector('#game:not([hidden]) #start:enabled',{timeout:60000});
    const wait=n=>p.evaluate(async n=>{for(let i=0;i<n;i++)await new Promise(requestAnimationFrame)},n);
    const shot=async name=>{await wait(10);await p.screenshot({path:`${dir}/${name}.jpg`,quality:92});assert.equal(await p.evaluate(()=>document.querySelector('canvas').getContext('webgl2').getError()),0)};
    await p.keyboard.press('3');await p.evaluate(()=>{fly.heroElapsed=0;fly.orbitGarage=()=>{};const u=fly.update.bind(fly);fly.update=()=>u(0)});await shot('garage');
    report.route=await p.evaluate(()=>{
      const line=world.roads.sectionsFor(1),first=line.findIndex(p=>p.tunnel),end=line.findLastIndex(p=>p.tunnel);
      let length=0;for(let i=first-42;i<end+38;i++)length+=Math.hypot(line[i].x-line[i+1].x,line[i].z-line[i+1].z);
      Object.assign(window,{line,first,end});return {first,end,length,sites:[-42,-30,-16,0,10,end-first,end-first+30].map(k=>{const p=line[first+k];return [k,p.x,p.z,p.height,p.tx,p.tz,...[-40,-20,20,40].map(d=>world.surface.getSurfaceAt(p.x+p.tz*d,p.z-p.tx*d).height)].map(x=>+x.toFixed(2))})};
    });
    await p.click('#start');await p.evaluate(()=>{session.fixedUpdate=()=>{};document.querySelector('#hud').hidden=true});
    const view=async(k,reverse=false,angle=0)=>p.evaluate(([k,reverse,angle])=>{
      const a=line[k<100?first+k:end+k-100],sign=reverse?-1:1;
      session.drive.reset({...a,tx:a.tx*sign,tz:a.tz*sign});session.freeAngle=angle;session.snapCamera=true;engine.postProcess.resetHistory();
    },[k,reverse,angle]);
    const sky=(h,w)=>p.evaluate(([h,w])=>{engine.atmosphere.time.setTime(h);engine.atmosphere.weather.setPreset(w,.01)},[h,w]);
    await sky(12,'clear');
    for(const [name,k,rev,angle] of [['approach',-22],['portal',-8],['inside',8],['reverse',110,true],['overlook',-29,false,1.2]]){await view(k,rev,angle);await shot(name)}
    await sky(17,'storm');await view(-10);await shot('rain');await view(9,true);await shot('wet-bore');
    await sky(0,'clear');await view(-9);await shot('night');await view(9);await shot('night-bore');
    await sky(17,'clear');await view(-12);await shot('sunset');
    if(!process.env.QUICK){
      for(const preset of ['balanced','high','potato']){
        await p.evaluate(q=>engine.setPreset(q),preset);await view(-36);await wait(15);
        report[preset]=await p.evaluate(async()=>{
          const d=session.drive,cam=engine.camera,atmos=engine.atmosphere;
          let frames=0,t=performance.now(),last=t,dt=0,changes=0,inside=atmos.insideTunnel;
          const start=first-36,stop=end+30;let i=start,s=0;
          while(i<stop){
            await new Promise(requestAnimationFrame);const now=performance.now();dt=Math.max(dt,now-last);s+=Math.min(.1,(now-last)*.001)*120/3.6;last=now;frames++;
            let a=line[i],b=line[i+1],len=Math.hypot(a.x-b.x,a.z-b.z);
            if(s>=len){s-=len;i++;a=b;b=line[i+1];len=Math.hypot(a.x-b.x,a.z-b.z)}
            d.reset({...a,x:a.x+(b.x-a.x)*s/len,z:a.z+(b.z-a.z)*s/len});d.speed=120/3.6;
            if(atmos.insideTunnel!==inside){changes++;inside=atmos.insideTunnel}
            if(!Number.isFinite(cam.position.y))throw Error('Camera position');
          }
          return {frames,ms:(last-t)/frames,peak:dt,changes,resolution:engine.postProcess.internalResolution};
        });
        assert.equal(report[preset].changes,2);await view(-8);await shot(preset);
      }
    }
    assert.deepEqual(report.errors,[]);
  }finally{console.log(JSON.stringify(report));fs.writeFileSync(dir+'/pass.json',JSON.stringify(report,null,2));await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
