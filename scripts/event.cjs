const {chromium}=require('playwright-core');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const out=process.env.RESULTS||'test-results/event',url=process.env.URL||'http://127.0.0.1:4173/';
fs.mkdirSync(out,{recursive:true});
(async()=>{
  const browser=await chromium.launch({channel:'chrome'}),errors=[],report={errors};
  try{
    const p=await browser.newPage({viewport:{width:1024,height:600}});
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    const shot=name=>p.screenshot({path:`${out}/${name}.png`});
    await p.goto(url);await p.waitForSelector('#game:not([hidden]) #start:enabled',{timeout:90000});await shot('garage');
    await p.click('[data-event=circuit]');await p.click('#start');
    await p.waitForFunction(()=>document.querySelector('#radio').innerText.includes('rival'));await p.keyboard.down('w');
    await p.waitForFunction(()=>+document.getElementById('speed').innerText>42);await shot('rival');
    await p.keyboard.up('w');await p.keyboard.press('F1');assert(await p.isVisible('#resume'));await p.keyboard.press('Escape');
    const frozen=await p.innerText('#timer');await p.click('#replay');await p.waitForSelector('#stop-replay');await shot('replay');
    await p.keyboard.press('Escape');assert.equal(await p.innerText('#timer'),frozen);await p.click('#back');
    await p.click('[data-event=drift]');await p.click('#start');await p.keyboard.down('w');
    const slide=async()=>{
      await p.waitForFunction(()=>+document.querySelector('#speed').innerText>69);await p.keyboard.down('d');await p.keyboard.down('Space');
      await p.waitForFunction(()=>document.querySelector('#turn').innerText.includes('DRIFT'),null,{timeout:5000});await shot('slide');
      await p.keyboard.up('Space');await p.keyboard.up('d');
    };
    await slide();await p.keyboard.up('w');report.slide=await p.innerText('#progress');
    await p.waitForFunction(()=>document.querySelector('#radio').innerText.length>0);report.crew=await p.innerText('#radio');await shot('crew');
    assert(await p.isHidden('#timer'));
    await p.waitForFunction(()=>parseFloat(document.querySelector('#progress').textContent)<3,null,{timeout:100000});
    await p.keyboard.press('r');
    await p.waitForSelector('#modal');report.result=await p.innerText('#modal');await shot('finish');
    assert.match(report.result,/NEW RECORD/);assert.match(report.result,/[1-9][\d,]* POINTS/);
    assert.match(await p.textContent('#progress'),/^0\.0 S/);
    assert.equal(await p.isHidden('#replay'),false);
    await p.click('#replay');await p.waitForSelector('#stop-replay');await shot('highlight');await p.waitForSelector('#modal');
    await p.click('#retry');await p.waitForFunction(()=>document.querySelector('#progress').innerText.includes('· 0 PTS'));
    await p.keyboard.press('Escape');await p.click('#back');report.saved=await p.innerText('#record');assert.match(report.saved,/PERSONAL BEST/);
    assert.deepEqual(errors,[]);
  }finally{fs.writeFileSync(`${out}/event.json`,JSON.stringify(report,null,2));console.log(report);await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
