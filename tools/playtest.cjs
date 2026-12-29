const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright-core');
const fs=require('node:fs');
const path=require('node:path');
const output=process.env.RESULTS||'C:/Users/daksh/AppData/Local/Temp/opencode/apex-racing-playtest';
fs.mkdirSync(output,{recursive:true});
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--ignore-gpu-blocklist','--force-high-performance-gpu','--use-angle=d3d11']});
 const errors=[],routes=[];
 for(const mobile of [false,true]){
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},deviceScaleFactor:mobile?2:1,isMobile:mobile,hasTouch:mobile});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.goto('http://127.0.0.1:4291/',{waitUntil:'networkidle',timeout:90000});
  await page.waitForFunction(()=>document.getElementById('game')&&!document.getElementById('game').hidden,{timeout:90000});
  await page.waitForFunction(()=>!document.getElementById('start').disabled,{timeout:60000});
  if(!mobile){
   await page.screenshot({path:path.join(output,'garage.png')});
   for(const car of ['apex-v12','kaze-gtr','dune-rally-x','supra-a90']){
    await page.locator(`[data-car="${car}"]`).click();await page.waitForTimeout(300);
    const selected=await page.locator('[aria-pressed="true"][data-car]').getAttribute('data-car');if(selected!==car)throw Error(`Garage did not select ${car}`);
   }
   await page.locator('[data-event="circuit"]').click();await page.locator('#start').click();
   await page.waitForFunction(()=>!document.getElementById('hud').hidden);
   const fpsPromise=page.evaluate(()=>new Promise(resolve=>{let count=0,start=performance.now();const frame=now=>{count++;if(now-start<2200)requestAnimationFrame(frame);else resolve(count*1000/(now-start))};requestAnimationFrame(frame)}));
   await page.keyboard.down('KeyW');await page.waitForTimeout(900);await page.keyboard.down('KeyD');await page.waitForTimeout(550);await page.keyboard.down('Space');await page.waitForTimeout(420);await page.keyboard.up('Space');await page.keyboard.up('KeyD');await page.keyboard.up('KeyW');
   const fps=Math.round(await fpsPromise);
   const speed=await page.locator('#speed').textContent();if(Number(speed)<=0)throw Error('Desktop drive input did not raise speed');
   await page.screenshot({path:path.join(output,'drive.png')});
   await page.keyboard.press('Escape');if(await page.locator('#title').textContent()!=='TAKE A BREATH')throw Error('Escape did not pause');
   await page.locator('#resume').click();await page.waitForFunction(()=>document.getElementById('modal').hidden);
   await page.keyboard.press('KeyR');await page.keyboard.press('Escape');await page.locator('#back').click();
   await page.locator('[data-event="drift"]').click();await page.locator('#start').click();
   await page.keyboard.down('KeyW');await page.waitForTimeout(1200);await page.keyboard.down('KeyD');await page.keyboard.down('Space');await page.waitForTimeout(450);await page.keyboard.up('KeyD');await page.keyboard.up('Space');await page.keyboard.up('KeyW');
   await page.screenshot({path:path.join(output,'drift.png')});
   routes.push({device:'desktop',selectedCar:await page.locator('#model').textContent(),speed,avgFps:fps,rendererFps:await page.locator('#fps').textContent(),event:await page.locator('#event').textContent(),progress:await page.locator('#progress').textContent()});
  }else{
   await page.screenshot({path:path.join(output,'mobile-garage.png')});
   await page.locator('#start').click();const throttle=page.locator('[data-key="KeyW"]'),bounds=await throttle.boundingBox();
   if(!bounds)throw Error('Mobile throttle is not visible');
   await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);await page.mouse.down();await page.waitForTimeout(800);const speed=await page.locator('#speed').textContent();await page.mouse.up();
   await page.screenshot({path:path.join(output,'mobile.png')});
   routes.push({device:'mobile',speed,viewport:page.viewportSize()});
   if(Number(speed)<=0)throw Error('Mobile throttle did not raise speed');
  }
  await context.close();
 }
 await browser.close();
 fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({routes,errors},null,2));
 console.log(JSON.stringify({routes,errors,output}));if(errors.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exit(1)});
