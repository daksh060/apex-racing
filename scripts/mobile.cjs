const {chromium}=require('playwright-core');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const out=process.env.RESULTS||'test-results/mobile',url=process.env.URL||'http://127.0.0.1:4173/';
fs.mkdirSync(out,{recursive:true});
(async()=>{
  const browser=await chromium.launch({channel:'chrome'}),errors=[],report={errors};
  try{
    const portrait={width:390,height:844},landscape={width:844,height:390};
    const p=await browser.newPage({viewport:portrait,hasTouch:true,isMobile:true,permissions:['clipboard-read','clipboard-write']});
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    const ready=async()=>{await p.waitForSelector('#game:not([hidden]) #start:enabled',{timeout:90000});await p.waitForSelector('p[role=status]',{state:'hidden'})};
    const shot=name=>p.screenshot({path:`${out}/${name}.png`});
    await p.goto(url+'?potato=1');await ready();await shot('garage');
    await p.tap('#open-controls');await shot('controls');await p.tap('#close-controls');
    await p.waitForFunction(()=>navigator.serviceWorker.controller!==null);
    report.cache=await p.evaluate(async()=>{const cache=await caches.open((await caches.keys())[0]);return (await cache.keys()).map(r=>new URL(r.url).pathname)});
    assert(!report.cache.some(x=>x.includes('drift-track')));assert(report.cache.some(x=>x.includes('HeightmapWorker')));
    await p.context().setOffline(true);await p.reload();await ready();
    await p.tap('[data-event=track]');assert.match(await p.innerText('#objective'),/Connect/);
    await p.tap('[data-car=kaze-gtr]');await ready();assert.match(await p.innerText('#model'),/KAZE/);
    await p.tap('#start');await p.waitForSelector('#hud');await shot('portrait');
    await p.setViewportSize(landscape);await p.waitForSelector('[data-key=KeyW]');
    const box=await p.locator('[data-key=KeyW]').boundingBox();
    const cdp=await p.context().newCDPSession(p);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+15,y:box.y+15}]});
    await p.waitForFunction(()=>+document.getElementById('speed').innerText>30);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    report.offlineSpeed=await p.innerText('#speed');await shot('landscape');
    await p.setViewportSize(portrait);await p.waitForSelector('#resume');await p.tap('#back');
    await p.context().setOffline(false);await p.setViewportSize(landscape);await shot('wide-garage');
    await p.tap('[data-event=track]');await ready();await p.tap('#share-challenge');
    await p.waitForFunction(()=>document.querySelector('#share-challenge').textContent.includes('copied'));
    const link=await p.evaluate(()=>navigator.clipboard.readText());await p.goto(link);await ready();
    await p.tap('#start');await p.waitForSelector('#hud');report.challenge=await p.innerText('#event');assert.match(report.challenge,/DRIFT TRACK FREE/);
    await shot('track');assert.deepEqual(errors,[]);
  }finally{fs.writeFileSync(`${out}/mobile.json`,JSON.stringify(report,null,2));console.log(report);await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
