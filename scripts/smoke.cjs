const {chromium}=require('playwright-core');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const out=process.env.RESULTS||'test-results';
const url=process.env.URL||'http://127.0.0.1:4173/';
fs.mkdirSync(out,{recursive:true});
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const errors=[],warnings=[],report={errors,warnings};
  try{
    for(const ldr of [false,true]){
      const p=await browser.newPage({viewport:{width:1280,height:720},permissions:['clipboard-read','clipboard-write']});
      let trackRequests=0;
      p.on('pageerror',e=>errors.push(e.message));
      p.on('console',m=>{if(m.type()==='error')errors.push(m.text());if(m.type()==='warning')warnings.push(m.text())});
      p.on('response',r=>{if(r.status()>=400)errors.push(`${r.status()} ${r.url()}`)});
      p.on('requestfailed',r=>errors.push(r.url()));
      p.on('request',r=>{if(r.url().endsWith('drift-track-free.glb'))trackRequests++});
      if(ldr)await p.addInitScript(()=>{
        const gl=WebGL2RenderingContext.prototype,ext=gl.getExtension;
        gl.getExtension=function(name){return /^EXT_color_buffer_(half_)?float$/i.test(name)?null:ext.call(this,name)};
        const key='apex.racing.profile.v1';localStorage.setItem(key,'{');
        localStorage.setItem(key+'.backup',JSON.stringify({version:1,wins:4,car:'kaze-gtr',best:{track:1234}}));
      });
      const ready=async()=>{await p.waitForSelector('#game:not([hidden]) #start:enabled',{timeout:90000});await p.waitForFunction(()=>document.querySelector('p[role="status"]')?.hidden,{timeout:90000})};
      const shot=name=>p.screenshot({path:`${out}/${name}.png`});
      const key=k=>p.keyboard.press(k);
      const text=id=>p.textContent('#'+id);
      const glCheck=async()=>assert.equal(await p.evaluate(()=>document.querySelector('canvas').getContext('webgl2').getError()),0);
      await p.goto(url+(ldr?'?potato=1':''));await ready();
      assert.equal(trackRequests,0);
      await glCheck();
      for(const sky of ['Preetham','Nishita']){
        await p.click('#hdr-sky');assert.equal(await text('hdr-sky'),'Sky: '+sky);
        await p.evaluate(async()=>{for(let i=0;i<10;i++)await new Promise(requestAnimationFrame)});
        await glCheck();
      }
      for(const grade of ['Neutral','Rich','Cinema']){
        await p.click('#grade');assert.equal(await text('grade'),'Grade: '+grade);
      }
      if(ldr){
        assert.match(await text('tier'),/LDR/);assert.match(await text('profile-notice'),/Recovered/);assert.match(await text('preset'),/POTATO/);
        await key('0');assert.match(await text('preset'),/PERFORMANCE/);await key('0');assert.match(await text('preset'),/POTATO/);
        assert.equal(await p.getAttribute('[data-car=kaze-gtr]','aria-pressed'),'true');
        await key('2');await p.click('#start');await p.waitForTimeout(1400);await glCheck();await shot('ldr');
        report.ldr=await text('tier');await p.close();continue;
      }
      await shot('garage');
      await key('3');
      await p.waitForFunction(()=>document.querySelector('#internal').textContent==='IN 1920×1080');
      await key('2');await p.setViewportSize({width:1920,height:1080});
      await p.waitForFunction(()=>document.querySelector('#internal').textContent==='IN 1920×1080'&&document.querySelector('#size').textContent==='OUT 1920×1080');
      assert.deepEqual(await p.evaluate(()=>{const gl=document.querySelector('canvas').getContext('webgl2');return [gl.drawingBufferWidth,gl.drawingBufferHeight]}),[1920,1080]);
      await p.setViewportSize({width:1440,height:900});await p.waitForFunction(()=>document.querySelector('#internal').textContent==='IN 1728×1080');
      await p.setViewportSize({width:1280,height:720});await key('3');
      await glCheck();
      await key('F1');assert.equal(await p.isVisible('#quick-controls'),true);await key('Escape');assert.equal(await p.isHidden('#quick-controls'),true);
      await p.click('#share-challenge');await p.waitForFunction(()=>document.querySelector('#share-challenge')?.textContent==='Challenge link copied');
      const copied=await p.evaluate(()=>navigator.clipboard.readText());assert.match(copied,/challenge=/);await p.goto(copied);await ready();
      assert.equal(await p.getAttribute('[data-event=drive]','aria-pressed'),'true');
      for(const car of ['kaze-gtr','supra-a90','dune-rally-x','apex-v12']){
        await p.click(`[data-car=${car}]`);await ready();assert.equal(await p.getAttribute(`[data-car=${car}]`,'aria-pressed'),'true');
      }
      await p.click('#start');await key('F3');assert(await p.isVisible('#stats'));
      await p.keyboard.down('w');await p.waitForTimeout(1400);
      report.drive=await p.evaluate(async()=>{
        const samples=[];
        await new Promise(resolve=>{function tick(t){samples.push(t);if(t-samples[0]>=8000)resolve();else requestAnimationFrame(tick)}requestAnimationFrame(tick)});
        const ms=(samples.at(-1)-samples[0])/(samples.length-1);
        const gl=document.querySelector('canvas').getContext('webgl2');
        return {avgFps:1000/ms,ms,frames:samples.length-1,renderer:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),hud:document.querySelector('#stats').innerText};
      });
      await p.keyboard.up('w');await shot('drive');await glCheck();await key('F3');
      await key('Escape');await p.click('#resume');await key('Escape');await p.click('#back');
      for(const preset of ['1','2','4','3']){await key(preset);await p.waitForTimeout(1200);await glCheck()}
      for(const event of ['circuit','drift','track']){
        await p.click(`[data-event=${event}]`);await ready();await p.click('#start');
        await p.waitForTimeout(1100);await p.keyboard.down('w');await p.waitForTimeout(1250);await p.keyboard.up('w');
        report[event]={speed:await text('speed'),event:await text('event'),surface:await text('surface'),timer:await text('timer')};
        assert(+report[event].speed>0);await glCheck();await shot(event);
        await key('r');await p.waitForTimeout(300);assert((await text('timer'))>=report[event].timer);
        await key('Escape');await p.click('#retry');await p.waitForTimeout(350);assert((await text('timer'))<report[event].timer);
        await key('Escape');await p.click('#back');
      }
      assert.equal(trackRequests,1);assert.equal(report.track.surface,'ROAD GRIP');
      await p.close();
    }
    assert.equal(errors.length,0);
    assert.deepEqual(warnings.filter(w=>/GL_INVALID|Framebuffer is incomplete/.test(w)),[]);
  }finally{
    fs.writeFileSync(`${out}/smoke.json`,JSON.stringify(report,null,2));console.log(JSON.stringify(report).slice(0,1800));await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});
