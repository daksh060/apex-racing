const {chromium}=require('playwright-core');
const fs=require('node:fs'),assert=require('node:assert/strict');
const out=process.env.RESULTS||'qa/island',url=process.env.URL||'http://127.0.0.1:4387/';
fs.mkdirSync(out,{recursive:true});
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const report={errors:[]};
  try{
    const p=await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'});
    p.on('pageerror',e=>report.errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,1800))});
    await p.route('**/src/main.ts*',async r=>{const response=await r.fetch();await r.fulfill({response,body:(await response.text()).replace('await session.open()','Object.assign(window,{engine,world,session,fly});await session.open()')})});
    const ready=async()=>{await p.waitForSelector('#game:not([hidden]) #start:enabled',{timeout:90000});await p.waitForFunction(()=>document.querySelector('p[role="status"]')?.hidden,{timeout:90000})};
    const wait=n=>p.evaluate(async n=>{for(let i=0;i<n;i++)await new Promise(requestAnimationFrame)},n);
    const shot=async name=>{await wait(4);await p.screenshot({path:`${out}/${name}.jpg`,quality:90});assert.equal(await p.evaluate(()=>document.querySelector('canvas').getContext('webgl2').getError()),0)};
    const text=id=>p.textContent('#'+id);
    const save=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('apex.racing.profile.v1')));
    const closeWorkshop=async()=>{await p.click('#workshop .go');await p.waitForFunction(()=>!document.getElementById('workshop').open&&session.save.designs[session.save.car]?.[9]===document.getElementById('plate').value)};
    await p.goto(url);await ready();

    // Saved career, premium finishes and plate design in the standalone workshop.
    report.career=await text('career');assert.equal(report.career,'LV 1 · 0 XP · 0 CR');
    await shot('garage');
    await p.click('#customize');await p.waitForSelector('#workshop[open]');
    await p.selectOption('#paint','#2f8de0');await p.selectOption('#finish','Metallic');await p.selectOption('#rims','#ae814c');
    await p.selectOption('#wing','GT');await p.selectOption('#stripe','White stripes');await p.fill('#plate','ISLE 7');
    report.paint=await p.evaluate(()=>{const out={};for(const [m,base] of world.car.trim.surfaces)if(base.role==='paint')out.paint={color:m.color.getHexString(),rough:+m.roughness.toFixed(2),metal:+m.metalness.toFixed(2)};return out});
    assert.deepEqual(report.paint.paint,{color:'2f8de0',rough:0.23,metal:0.92});
    await shot('workshop');
    await closeWorkshop();
    let profile=await save();
    assert.deepEqual(profile.designs['apex-v12'],['#2f8de0','Metallic','#ae814c','#c8321a','GT','Factory','0','Factory','White stripes','ISLE 7']);

    // Engine stages cost credits, cap at stage 3 and explain an insufficient balance.
    await p.evaluate(()=>{session.save.credits=1000;session.refresh()});
    assert.equal(await text('career'),'LV 1 · 0 XP · 1,000 CR');
    await p.click('#customize');await p.waitForSelector('#workshop[open]');
    assert.match(await text('tune'),/Stage 1 · 250 CR/);assert.match(await text('balance'),/1,000 CR · LV 1/);
    await p.click('#tune');assert.match(await text('tune'),/Stage 2 · 500 CR/);assert.match(await text('balance'),/750 CR/);
    await p.click('#tune');assert.match(await text('tune'),/Stage 3 · 750 CR/);assert.match(await text('balance'),/250 CR/);
    await p.click('#tune');assert.match(await text('balance'),/Need 750 CR · have 250/);
    report.tune=await p.evaluate(()=>({tune:session.drive.tune,saved:session.save.upgrades['apex-v12'],credits:session.save.credits}));
    assert.deepEqual(report.tune,{tune:2,saved:2,credits:250});
    await closeWorkshop();

    // Designs and tuning belong to each car and survive car switches and reloads.
    await p.click('[data-car=kaze-gtr]');await ready();
    assert.equal(await p.inputValue('#paint'),'');assert.equal(await p.inputValue('#plate'),'APEX');
    await p.click('#customize');await p.waitForSelector('#workshop[open]');
    assert.match(await text('tune'),/Stage 1 · 250 CR/);assert.match(await text('balance'),/250 CR/);
    await p.selectOption('#paint','#32755c');await p.fill('#plate','GTR 9');await closeWorkshop();
    await p.click('[data-car=apex-v12]');await ready();
    assert.equal(await p.inputValue('#paint'),'#2f8de0');assert.equal(await p.inputValue('#plate'),'ISLE 7');
    assert.equal(await p.evaluate(()=>session.drive.tune),2);
    await p.click('[data-car=kaze-gtr]');await ready();
    assert.equal(await p.inputValue('#paint'),'#32755c');assert.equal(await p.inputValue('#plate'),'GTR 9');
    assert.equal(await p.evaluate(()=>session.drive.tune),0);
    await p.reload();await ready();
    assert.equal(await p.getAttribute('[data-car=kaze-gtr]','aria-pressed'),'true');
    assert.equal(await p.inputValue('#paint'),'#32755c');assert.equal(await p.inputValue('#plate'),'GTR 9');
    report.reload=await p.evaluate(()=>{let color='';for(const [m,b] of world.car.trim.surfaces)if(b.role==='paint')color=m.color.getHexString();return {tune:session.drive.tune,color,career:document.getElementById('career').textContent}});
    assert.deepEqual(report.reload,{tune:0,color:'32755c',career:'LV 1 · 0 XP · 250 CR'});
    await p.click('[data-car=apex-v12]');await ready();
    assert.equal(await p.inputValue('#plate'),'ISLE 7');

    // Open World: traffic, atlas navigation and the service bay.
    await p.click('[data-event=drive]');await ready();
    assert.equal(await p.isChecked('#traffic'),true);
    const beforeDrive=await text('career');
    await p.click('#start');await p.waitForFunction(()=>!document.querySelector('#hud').hidden&&!document.querySelector('#hud').inert);
    await wait(30);
    report.traffic=await p.evaluate(async()=>{
      const lane=session.traffic.lanes[1],total=lane.distance.at(-1),gap=32;
      const k=3,s=(((lane.phase+k*total/lane.count-gap)%total)+total)%total;
      let i=0;while(i<lane.distance.length-2&&lane.distance[i+1]<s)i++;
      const a=lane.route[i],b=lane.route[(i+1)%lane.route.length],f=(s-lane.distance[i])/(lane.distance[i+1]-lane.distance[i]);
      const lerp=(p,q)=>p+(q-p)*f,offset=gap*.22;
      const x=lerp(a.x,b.x)-a.tz*offset,z=lerp(a.z,b.z)+a.tx*offset;
      session.drive.reset({x,z,tx:a.tx,tz:a.tz});session.snapCamera=true;
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return {visible:session.traffic.root.visible,obstacles:session.traffic.root.children.map(m=>m.count)};
    });
    assert.equal(report.traffic.visible,true);
    assert.ok(report.traffic.obstacles.reduce((a,b)=>a+b,0)>0,JSON.stringify(report.traffic));
    await p.keyboard.down('w');await wait(50);await p.keyboard.up('w');
    report.trafficNear=await p.evaluate(()=>({dynamic:session.drive.dynamic.length,visible:session.traffic.root.visible,speed:+session.drive.speed.toFixed(1),instances:session.traffic.root.children.reduce((n,m)=>n+m.count,0)}));
    assert.ok(report.trafficNear.dynamic>0);assert.ok(report.trafficNear.speed>2,JSON.stringify(report.trafficNear));
    await shot('traffic');

    // Deterministic collision probe against a traffic obstacle footprint.
    report.trafficHit=await p.evaluate(()=>{
      const d=session.drive;d.reset({x:0,z:0,tx:0,tz:1});d.speed=18;
      const fx=d.x+Math.sin(d.yaw)*5.4,fz=d.z+Math.cos(d.yaw)*5.4;d.dynamic=[{x:fx,z:fz,r:1.25}];
      let impact=0;for(let i=0;i<50;i++){d.step(1/60,1,0,false,0);impact=Math.max(impact,d.impact)}
      const gap=Math.hypot(d.x-fx,d.z-fz);d.dynamic=[];return {impact:+impact.toFixed(2),gap:+gap.toFixed(2)};
    });
    assert.ok(report.trafficHit.impact>2,JSON.stringify(report.trafficHit));

    // Pause modal: the traffic toggle hides the traffic layer and collision pool.
    await p.keyboard.press('Escape');await p.waitForSelector('#modal:not([hidden])');
    await p.uncheck('#traffic');await wait(4);
    assert.equal(await p.evaluate(()=>session.traffic.root.visible),false);
    assert.equal(await p.evaluate(()=>session.drive.dynamic.length),0);
    await p.click('#resume');await wait(6);assert.equal(await p.evaluate(()=>session.traffic.root.visible),false);
    await p.keyboard.press('Escape');await p.check('#traffic');await p.click('#resume');await wait(6);
    assert.equal(await p.evaluate(()=>session.traffic.root.visible),true);

    // Atlas: pauses the world, lists all eight landmarks, supports list, canvas and clear-route picks.
    await p.keyboard.press('KeyM');await p.waitForSelector('#atlas[open]');
    assert.equal(await p.evaluate(()=>session.phase),'pause');
    const stops=await p.$$eval('#stops button',bs=>bs.map(b=>b.textContent));
    assert.equal(stops.length,9);assert.match(stops[0],/Alpine Pass/);assert.match(stops[7],/Valley Service/);assert.equal(stops[8],'Clear route');
    report.atlas=stops;
    await shot('atlas');
    const clockBefore=await text('clock');await p.keyboard.press('t');await wait(4);
    assert.equal(await text('clock'),clockBefore);
    await p.click('#stops button:has-text("Harbor Village")');await p.waitForFunction(()=>!document.getElementById('atlas').open);
    assert.equal(await text('gps'),'GPS · Harbor Village');
    assert.equal(await p.evaluate(()=>session.phase),'active');
    await p.waitForFunction(()=>/ m$|ARRIVED/.test(document.querySelector('#guidance').textContent),null,{timeout:8000});
    report.guide=await text('guidance');
    await p.keyboard.press('KeyM');await p.waitForSelector('#atlas[open]');
    const target=await p.evaluate(()=>{const l=session.nav.landmarks.find(l=>l.name==='Canyon Gorge'),r=document.getElementById('island').getBoundingClientRect();return {x:r.left+(l.point.x+2000)/4000*r.width,y:r.top+(2000-l.point.z)/4000*r.height}});
    await p.mouse.click(target.x,target.y);await p.waitForFunction(()=>!document.getElementById('atlas').open);
    assert.equal(await text('gps'),'GPS · Canyon Gorge');
    await p.keyboard.press('KeyM');await p.waitForSelector('#atlas[open]');
    await p.click('#stops button:has-text("Clear route")');await p.waitForFunction(()=>!document.getElementById('atlas').open);
    assert.equal(await text('gps'),'GPS · Off');
    await p.keyboard.press('KeyM');await p.waitForSelector('#atlas[open]');await p.keyboard.press('KeyM');await p.waitForFunction(()=>!document.getElementById('atlas').open);
    assert.equal(await p.evaluate(()=>session.phase),'active');
    await p.keyboard.press('Escape');await p.waitForSelector('#modal:not([hidden])');await p.click('#resume');

    // Service bay: proximity prompt repairs bodywork and opens customization mid-drive.
    await p.evaluate(()=>{
      const road=world.roads.sectionsFor(2),a=road[Math.floor(road.length*.36)];
      session.drive.reset({x:a.x+a.tz*15,z:a.z-a.tx*15,tx:a.tx,tz:a.tz});session.snapCamera=true;session.freeAngle=1.05;
      const zone=session.damage.hit(world.car.root,world.car.catalog.dimensions,30,.3,.7,8);
      document.getElementById('damage').textContent=`Bodywork ${session.damage.percent}% · cosmetic · ${zone}`;
    });
    await p.waitForSelector('#service:not([hidden])',{timeout:6000});
    report.damageBefore=await p.evaluate(()=>session.damage.percent);assert.ok(report.damageBefore>0);
    await wait(12);await shot('station');
    await p.click('#service');await p.waitForSelector('#workshop[open]');
    report.service=await p.evaluate(()=>({phase:session.phase,percent:session.damage.percent,modalHidden:document.getElementById('modal').hidden,serviceHidden:document.getElementById('service').hidden}));
    assert.deepEqual(report.service,{phase:'pause',percent:0,modalHidden:true,serviceHidden:true});
    await shot('service');
    await closeWorkshop();await p.waitForSelector('#modal:not([hidden])');
    assert.match(await text('detail'),/Service complete/);
    await p.click('#resume');await p.evaluate(()=>{session.freeAngle=0;session.snapCamera=true});
    await p.keyboard.press('Escape');await p.waitForSelector('#modal:not([hidden])');await p.click('#back');await p.waitForSelector('#garage:not([hidden])');

    // Circuit: a second green opponent joins the orange AI and pace rival at the chosen difficulty.
    await p.click('[data-event=circuit]');await ready();
    await p.evaluate(()=>{const s=document.getElementById('difficulty');s.value='1.15';s.dispatchEvent(new Event('change',{bubbles:true}))});
    await p.click('#start');await p.waitForFunction(()=>!document.querySelector('#hud').hidden&&!document.querySelector('#hud').inert);
    await wait(4);
    report.grid=await p.evaluate(()=>{
      const d=o=>+Math.hypot(o.position.x-session.drive.x,o.position.z-session.drive.z).toFixed(2);
      return {rival:d(session.rival.car),orange:d(session.driver.car),lime:d(session.second.car),rivalVisible:session.rival.car.visible,limeVisible:session.second.car.visible};
    });
    assert.ok(report.grid.rival>8&&report.grid.orange>4&&report.grid.lime>7,JSON.stringify(report.grid));
    assert.ok(report.grid.rivalVisible&&report.grid.limeVisible,JSON.stringify(report.grid));
    await p.keyboard.down('w');await wait(75);await p.keyboard.up('w');
    report.circuit=await p.evaluate(()=>({pace:[session.driver.pace,session.second.pace,session.rival.pace],traffic:session.traffic.root.visible,orange:session.driver.car.parent===engine.scene,lime:session.second.car.parent===engine.scene,limePaint:session.second.paint.color.getHexString(),limeMetres:+session.second.total.toFixed(1),orangeMetres:+session.driver.total.toFixed(1),dynamic:session.drive.dynamic.length}));
    assert.deepEqual(report.circuit.pace,[1.15,1.15,1.15]);
    assert.equal(report.circuit.traffic,false);assert.equal(report.circuit.orange,true);assert.equal(report.circuit.lime,true);
    assert.equal(report.circuit.limePaint,'95c336');assert.ok(report.circuit.limeMetres>2.5&&report.circuit.orangeMetres>2.5,JSON.stringify(report.circuit));
    // A full pace lap should finish the rival at its unchanged benchmark time and keep the grid offset.
    report.rival=await p.evaluate(()=>{
      const r=session.rival,t=r.finishTime,far={x:1e6,y:0,z:1e6},keep={lap:r.lap,lapTime:r.lapTime,firstLap:r.firstLap,leadTime:r.leadTime,index:r.index,split:r.split,pace:r.pace,vis:r.car.visible};
      const xs=[];let lead=0;
      r.index=0;r.lap=0;r.lapTime=r.firstLap;r.split=0;
      for(const [k,t0] of [0,t*.1,t*.25,t*.5,t*.75,t*.999,t].entries()){
        r.update(t0,k?far:r.route[0],()=>0);
        if(!k)lead=Math.hypot(r.car.position.x-r.route[0].x,r.car.position.z-r.route[0].z);
        xs.push({t:+t0.toFixed(1),visible:r.car.visible,x:+r.car.position.x.toFixed(1),z:+r.car.position.z.toFixed(1)});
      }
      Object.assign(r,keep);r.update(session.runTime,{x:session.drive.x,y:0,z:session.drive.z},session.rivalGround);
      return {finish:+t.toFixed(2),lead:+lead.toFixed(1),points:xs};
    });
    assert.ok(report.rival.lead>6&&report.rival.lead<16,JSON.stringify(report.rival));
    assert.equal(report.rival.points[0].visible,true);assert.equal(report.rival.points.at(-1).visible,false,JSON.stringify(report.rival.points));
    assert.equal(report.circuit.dynamic,0);
    await shot('circuit');

    // Finish the two-lap circuit cleanly through the checkpoint logic to verify placing and rewards.
    const creditsBefore=await p.evaluate(()=>session.save.credits);
    report.reward=await p.evaluate(()=>{
      for(let i=0;i<60;i++){
        const g=session.gates[session.nextGate];session.drive.x=g.x;session.drive.z=g.z;session.fixedUpdate(1/60);
        if(session.phase==='finished')break;
      }
      return {phase:session.phase,credits:session.save.credits,xp:session.save.xp,detail:document.getElementById('detail').textContent,title:document.getElementById('title').textContent,career:document.getElementById('career').textContent};
    });
    assert.equal(report.reward.phase,'finished');
    assert.equal(report.reward.credits,creditsBefore+400);assert.equal(report.reward.xp,300);
    assert.match(report.reward.detail,/P1 · \+400 CR · \+300 XP/);assert.match(report.reward.detail,/Rival/);assert.match(report.reward.detail,/orange AI/);assert.match(report.reward.detail,/lime AI/);
    assert.match(report.reward.career,/LV 2 · 300 XP · 650 CR/);
    await shot('result');
    await p.click('#back');await p.waitForSelector('#garage:not([hidden])');

    // Everything survives a reload; the Open World save keeps credits and XP.
    await p.reload();await ready();
    report.final=await p.evaluate(()=>{const s=JSON.parse(localStorage.getItem('apex.racing.profile.v1'));return {career:document.getElementById('career').textContent,best:s.best.circuit,upgrades:s.upgrades,designs:s.designs,car:s.car}});
    assert.equal(report.final.career,'LV 2 · 300 XP · 650 CR');assert.equal(report.final.upgrades['apex-v12'],2);assert.equal(report.final.car,'apex-v12');
    assert.equal(report.final.designs['kaze-gtr'][9],'GTR 9');assert.ok(report.final.best>0);
    assert.notEqual(await text('career'),beforeDrive);
    assert.deepEqual(report.errors,[]);
  }finally{
    fs.writeFileSync(`${out}/island.json`,JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});
