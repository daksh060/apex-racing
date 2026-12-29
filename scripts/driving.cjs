// Dev-only Playwright instrumentation. No debug globals in the shipped game.
const {chromium}=require('playwright-core');
const fs=require('node:fs'),assert=require('node:assert/strict');
const out=process.env.RESULTS||'qa/driving',url=process.env.URL||'http://127.0.0.1:4387/';
fs.mkdirSync(out,{recursive:true});
(async()=>{
  const b=await chromium.launch({channel:'chrome'}),report={errors:[]};
  try{
    const p=await b.newPage({viewport:{width:1280,height:720},serviceWorkers:'block'});
    p.on('pageerror',e=>report.errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())});
    await p.route('**/src/main.ts*',async route=>{
      const response=await route.fetch();
      const body=(await response.text()).replace(/await session\.open\(\)/,'Object.assign(window,{session,world,engine,driftTrack});await session.open()');
      await route.fulfill({response,body});
    });
    await p.goto(url+'?potato=1');await p.waitForSelector('#game:not([hidden]) #start:enabled',{timeout:60000});
    const shot=name=>p.screenshot({path:`${out}/${name}.png`});
    report.roads=await p.evaluate(()=>Array.from({length:8},(_,path)=>{
      const line=world.roads.sectionsFor(path);let grade=0,min=Infinity,wet=0,steep=0;
      for(const [i,a] of line.entries()){
        const q=line[i+1]??([0,6].includes(path)?line[0]:null);
        if(q){const g=Math.abs(a.height-q.height)/Math.hypot(a.x-q.x,a.z-q.z);grade=Math.max(grade,g);if(g>.12)steep++}
        for(const side of [-1,0,1]){
          const d=side*(a.width/2+2.8),x=a.x+a.tz*d,z=a.z-a.tx*d,h=a.height-(side?.18:0);
          min=Math.min(h,min);const s=world.surface.getSurfaceAt(x,z);if(s.waterDepth>.01&&h<=s.height+s.waterDepth)wet++;
        }
      }
      return {path,min,grade,wet,steep,sections:line.length};
    }));
    assert(report.roads.every(r=>r.min>0&&r.grade<.20&&!r.wet));
    assert.equal(await p.evaluate(()=>world.roads.bridges.length),2);
    await p.click('#start');report.gps=[];
    for(let i=0;i<6;i++){
      await p.keyboard.press('g');report.gps.push(await p.textContent('#guidance'));if(!i)await shot('gps');
    }
    assert(report.gps.every(s=>/ m$|ARRIVED/.test(s)));
    await p.keyboard.press('Escape');await p.click('#back');
    await p.click('[data-event=circuit]');await p.click('#start');
    report.checkpoints=await p.evaluate(()=>{
      const heights=[];
      for(let i=0;i<30;i++){
        session.nextGate=i;session.reset();const d=session.drive;
        heights.push(d.y);if(d.step(1/120,0,0,false,0)||!d.paved)throw Error('Bad reset '+i);
      }
      session.nextGate=0;session.reset();return heights.length;
    });
    // Exercise gate order and the PB storage path in an isolated profile.
    // This moves between gates programmatically; it is not a driven lap.
    report.ghost=await p.evaluate(()=>{
      const d=session.drive;
      for(let i=0;i<60;i++){
        const gate=session.gates[i%30];d.reset({x:gate.x,z:gate.z,tx:0,tz:1});
        session.clockStart=performance.now()-(i+1)*5000;session.fixedUpdate(1/120);
      }
      if(session.phase!=='finished')throw Error('Circuit did not finish');
      session.start();return session.ghost.best.length;
    });
    assert(report.ghost>=60);
    await p.keyboard.press('Escape');await p.click('#back');await p.click('[data-event=track]');await p.click('#start',{timeout:60000});
    report.steering={};
    for(const key of ['a','d','ArrowLeft','ArrowRight']){
      await p.click('#reset');assert.equal(await p.evaluate(()=>document.activeElement.id),'');
      await p.keyboard.down('w');await p.waitForFunction(()=>session.drive.speed>6);await p.keyboard.down(key);
      await p.waitForFunction(()=>Math.abs(session.drive.yaw-Math.PI)>.07);
      const result=await p.evaluate(()=>[session.drive.yaw-Math.PI,session.drive.steer,world.car.axles[0].rotation.y]);
      report.steering[key]=result;assert(result.every(n=>Math.sign(n)===(['a','ArrowLeft'].includes(key)?1:-1)));
      await p.keyboard.up(key);await p.keyboard.up('w');
    }
    await p.click('#reset');await p.keyboard.down('s');await p.waitForFunction(()=>document.querySelector('#gear').innerText==='R');
    await p.waitForFunction(()=>session.drive.speed< -5);await shot('reverse');
    report.reverse=await p.evaluate(()=>({distance:engine.camera.position.distanceTo(world.car.root.position),lamps:world.car.reverseLamps.visible}));
    assert(report.reverse.lamps&&report.reverse.distance>=5.7&&report.reverse.distance<9);await p.keyboard.up('s');
    await p.click('#reset');await p.keyboard.down('w');await p.waitForFunction(()=>session.drive.speed>12.5);await p.keyboard.down('d');
    await p.waitForFunction(()=>session.damage.percent>0,null,{timeout:8000});await shot('impact');
    await p.keyboard.up('w');await p.keyboard.up('d');report.impact=await p.innerText('#damage');
    report.sweep=await p.evaluate(()=>{
      const d=session.drive,old=d.trackObstacles;
      d.trackObstacles=new Map();d.index(d.trackObstacles,[{kind:'segment',ax:295,az:-728,bx:325,bz:-728,radius:.14}]);
      const result=[];
      for(const kph of [30,100,180])for(const sideways of [false,true]){
        d.reset({x:310,z:-725,tx:sideways?1:0,tz:sideways?0:-1});
        if(sideways)d.side=kph/3.6;else d.speed=kph/3.6;
        let hit=0,margin=Infinity;
        for(let i=0;i<90;i++){
          d.step(1/120,0,0,true,0);hit=Math.max(hit,d.impact);margin=Math.min(margin,d.z+728);
        }
        result.push({kph,sideways,hit,margin});
      }
      d.trackObstacles=old;return result;
    });
    assert(report.sweep.every(s=>s.hit>0&&s.margin>.9));
    await p.click('#reset');await p.keyboard.down('w');await p.waitForFunction(()=>session.drive.speed>20);
    await p.keyboard.down('d');await p.keyboard.down('Space');await p.waitForFunction(()=>session.drive.slipping);
    await p.keyboard.up('Space');await p.keyboard.up('d');await p.keyboard.up('w');
    assert(await p.evaluate(()=>session.drive.speed>8));
    await p.focus('#reset');await p.keyboard.press('Space');assert(await p.evaluate(()=>session.drive.speed===0));
    await p.setViewportSize({width:667,height:375});
    const cdp=await p.context().newCDPSession(p);
    report.touch=[];
    for(const key of ['KeyA','KeyD']){
      await p.click('#reset');
      const touches=await Promise.all(['KeyW',key].map(async(k,id)=>{
        const r=await p.locator(`[data-key=${k}]`).boundingBox();return {x:r.x+r.width/2,y:r.y+r.height/2,id};
      }));
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:touches});
      await p.waitForFunction(()=>Math.abs(session.drive.yaw-Math.PI)>.08,null,{timeout:5000});
      report.touch.push(await p.evaluate(()=>session.drive.yaw-Math.PI));
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }
    assert(report.touch[0]>0&&report.touch[1]<0);
    assert.deepEqual(report.errors,[]);
  }finally{console.log(report);fs.writeFileSync(out+'/results.json',JSON.stringify(report,null,2));await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
