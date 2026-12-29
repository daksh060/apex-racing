import * as T from 'three';
import { StaticBatch, copper, glass, iron, lamp, limestone, TAU, vec } from './StaticBatch';

const coral = 0xff5327, canvas = 0xffedcf;

export function festival(foundation: number): StaticBatch {
  const b = new StaticBatch(), pad = 46, asphalt = 0x343b3c;
  const white = 0xe2e2da, dark = 0x171e21, amber = 0xd69438, teal = 0x26787b;
  b.tower(0x655f54, 0, 0, -foundation, -.05, pad + 1.2, pad + .8, 64);
  b.tower(asphalt, 0, 0, -.05, .14, pad + .2, pad, 64);
  b.tower(0x4b5150, 0, 0, .14, .28, pad, pad - .55, 64);
  for (const r of [10, 19, 30, 40, 44])
    b.add(new T.RingGeometry(r - (r > 30 ? .17 : .1), r, 96).rotateX(-Math.PI / 2),
      r > 30 ? (r % 2 ? amber : white) : 0x626969, 0, .292, 0);
  // Clean, painted pit markings and service lanes on a low-profile paved pad.
  for (let i = -4; i <= 4; i++) {
    const x = i * 7.2;
    if(i)b.box(0x92938a, x, .31, 8, .12, .025, 67);
    b.box(white, x, .31, 32, .48, .035, 2.8);
  }
  for (let i = 0; i < 24; i++) {
    const a = i * TAU / 24, x = Math.sin(a) * 44, z = Math.cos(a) * 44;
    b.box(i % 2 ? white : coral, x, 1.02, z, 2.3, 1.45, 1.45, -a);
    b.box(amber, Math.sin(a) * 44.65, .42, Math.cos(a) * 44.65, .36, .24, .36);
  }

  // Hospitality bays: open white roof planes, charcoal frames and glazed service walls.
  const bays = [[-32, -20], [-32, 0], [-32, 20], [31, -18], [31, 5], [31, 27]] as const;
  for (let i = 0; i < bays.length; i++) {
    const [x, z] = bays[i], width = 11.2, depth = 12.8;
    b.box(dark, x, .64, z, width + .4, .48, depth + .4);
    b.box(white, x, 5.4, z, width + .8, .3, depth + 1.1);
    b.box(i % 3 === 0 ? amber : teal, x, 5.57, z, width + .5, .045, .14);
    for (const sx of [-1, 1]) for (const sz of [-1, 1])
      b.tower(dark, x + sx * width * .47, z + sz * depth * .47, .85, 5.4, .16, .11, 8);
    b.box(i % 2 ? 0x263238 : glass, x, 2.78, z - depth * .47, width * .8, 3.5, .15);
    b.box(0x22292c, x, 1.48, z + depth * .28, width * .48, 1.15, .9);
    for (let j = 0; j < 5; j++) {
      const tire = new T.TorusGeometry(.47, .18, 8, 20).rotateY(Math.PI / 2);
      b.add(tire, 0x171b1e, x - 3.4 + j * 1.55, .68, z + 2.3);
    }
  }

  // Main stage: braced charcoal trusses, a shallow swept roof and a broad LED wall.
  const stageZ = -29, trussX = 19.5, postBottom = .35, postTop = 17.8;
  for (const x of [-trussX, trussX]) {
    b.tower(dark, x, stageZ, postBottom, postTop, .52, .4, 8);
    b.tower(amber, x, stageZ, postTop, postTop + .5, .58, .58, 8);
    b.tower(dark, x + Math.sign(x) * 4, stageZ + 7, postBottom, postTop - 1.8, .34, .25, 8);
    for (let j = 0; j < 6; j++) {
      const y = 2 + j * 2.7;
      b.beam(0x555f62, vec(x, y, stageZ), vec(x + Math.sign(x) * 4, y + 2.65, stageZ + 7), .095, 5);
      b.beam(0x555f62, vec(x + Math.sign(x) * 4, y, stageZ + 7), vec(x, y + 2.65, stageZ), .095, 5);
    }
  }
  for (let j = 0; j <= 8; j++) {
    const x = -trussX + j * trussX * 2 / 8;
    b.beam(0x596367, vec(x, postTop - Math.abs(x) * .045, stageZ), vec(x, postTop - 2.7 + Math.abs(x) * .03, stageZ + 18), .12, 6);
    if (j < 8) b.beam(dark, vec(x, postTop - Math.abs(x) * .045, stageZ),
      vec(x + trussX / 4, postTop - Math.abs(x + trussX / 4) * .045, stageZ), .11, 6);
  }
  b.box(dark, 0, 13.1, stageZ + 12.5, 25.5, 11.2, .86);
  // A real LED wall keeps the stage readable at distance. The canvas is
  // animated by ArchitectureSystem so this remains one lightweight draw.
  const ledCanvas=document.createElement('canvas');ledCanvas.width=1024;ledCanvas.height=384;
  const ledContext=ledCanvas.getContext('2d');
  if(!ledContext)throw new Error('Canvas 2D is required for the festival LED wall');
  const ledTexture=new T.CanvasTexture(ledCanvas);ledTexture.colorSpace=T.SRGBColorSpace;ledTexture.minFilter=T.LinearMipmapLinearFilter;ledTexture.magFilter=T.LinearFilter;
  const ledMaterial=new T.MeshBasicMaterial({map:ledTexture,toneMapped:false,fog:false,side:T.DoubleSide});
  const ledScreen=new T.Mesh(new T.PlaneGeometry(24.7,10.25),ledMaterial);ledScreen.name='animated festival LED wall';
  const drawLed=(time:number):void=>{
    const phase=time*100%96;
    const gradient=ledContext.createLinearGradient(0,0,ledCanvas.width,0);gradient.addColorStop(0,'#06131b');gradient.addColorStop(.5,'#102d3b');gradient.addColorStop(1,'#06131b');
    ledContext.fillStyle=gradient;ledContext.fillRect(0,0,ledCanvas.width,ledCanvas.height);ledContext.strokeStyle='#ff7d32';ledContext.lineWidth=5;
    for(let x=-ledCanvas.width;x<ledCanvas.width*2;x+=96){ledContext.beginPath();ledContext.moveTo(x+phase,0);ledContext.lineTo(x+phase-180,ledCanvas.height);ledContext.stroke()}
    ledContext.fillStyle='#071823';ledContext.fillRect(34,46,956,216);
    ledContext.fillStyle='#fff4dd';ledContext.font='italic 900 101px Arial,sans-serif';ledContext.fillText('APEX // FESTIVAL',58,162,910);
    ledContext.fillStyle='#ff9b4d';ledContext.font='700 35px monospace';ledContext.fillText('NIGHT RUN   /   LIVE TELEMETRY   /   04',67,229);
    for(let i=0;i<90;i++){
      const h=12+58*(.5+.5*Math.sin(i*.32+time*5))*(.6+.4*Math.sin(i*.73-time*3));
      ledContext.fillStyle=i<64?'#7de2e1':'#ffb758';ledContext.fillRect(63+i*10,342-h,7,h);
    }
    ledTexture.needsUpdate=true;
  };
  drawLed(0);ledMaterial.color.multiplyScalar(2.1);
  ledScreen.position.set(0,13.1,stageZ+13.12);ledScreen.userData.drawLed=drawLed;
  b.addObject(ledScreen);
  for(const x of [-13.05,13.05])b.box(copper,x,13.1,stageZ+13.02,.22,11.2,.16);
  for(const y of [7.55,18.65])b.box(copper,0,y,stageZ+13.02,26.3,.22,.16);
  for(const x of [-13,-4.4,4.4,13]){
    b.tower(dark,x,stageZ+17.6,14.4,15.4,.48,.35,12);
    b.tower(lamp,x,stageZ+17.6,14.27,14.41,.4,.4,12);
    const spot=new T.SpotLight(0xffa24a,1100,38,Math.PI/8,.72,2);spot.position.set(x,14.2,stageZ+17.6);spot.target.position.set(x*.79,1.1,stageZ+19);spot.name='warm festival stage spotlight';
    b.addObject(spot);b.addObject(spot.target);
  }
  b.box(dark, 0, 3.2, stageZ + 9, 28, 2.6, 13);
  for (const x of [-18, 18]) for (let row = 0; row < 5; row++) {
    b.box(0x0f1416, x, 2.4 + row * 2.4, stageZ + 7, 2.8, 2.25, 2.8);
    b.add(new T.CylinderGeometry(.9, .9, .1, 20).rotateX(Math.PI / 2), 0x30383c, x, 2.4 + row * 2.4, stageZ + 5.48);
  }
  for (let i = 0; i < 7; i++) b.box(0x5c6262, 0, .38 + i * .3, 7 + i * .8, 12 + i * 3.1, .28, .65);
  // Service bay behind the display pad, outside the eight-metre camera orbit.
  b.box(dark,0,3.38,35.8,21,6.2,.38);
  b.box(iron,0,6.56,30,21.5,.27,12);
  for(const x of [-9,-4,4,9])b.box(0x4c585d,x,3.36,35.51,.23,6.2,.44);
  for(let j=0;j<17;j++)b.box(j%2?0x394549:0x354044,0,.53+j*.28,35.48,7.55,.263,.18);
  for(const x of [-7,-2,2,7])b.box(lamp,x,6.39,30,.21,.065,9.8);
  for(const x of [-6,6]){
    b.box(0x28353b,x,1,34.7,2.8,1.42,1.1);
    for(let j=0;j<5;j++)b.box(0x939fa3,x,.56+j*.23,34.12,2.42,.04,.06);
    b.box(0x8c6441,x,1.75,34.7,3,.14,1.24);b.box(lamp,x,3,35.35,2.3,.065,.14);
  }
  for(let j=0;j<3;j++)b.add(new T.TorusGeometry(.37,.16,8,22).rotateX(Math.PI/2),dark,-7.6,.5+j*.34,33.4);

  // Tiered spectator banks and tire-safe perimeter access.
  for (const side of [-1, 1]) for (let row = 0; row < 8; row++) {
    const x = side * (35 + row * .92), y = .45 + row * .48;
    b.box(row % 2 ? 0x566063 : 0x777b78, x, y, 0, 1.8, .4, 29 - row * .5);
    b.box(row % 3 ? teal : amber, x, y + .25, 13.5 - row * .5, 1.72, .1, .5);
  }
  for (let i = 0; i < 19; i++) {
    const x = -22 + i * 2.45;
    for (let j = 0; j < 3; j++) b.add(new T.TorusGeometry(.52, .16, 8, 20), dark, x, .55 + j * .77, 42);
  }
  // Swept entrance gantry aligns the festival approach with the paved grid.
  for (const x of [-20, 20]) {
    b.tower(dark, x, 39, .4, 11.4, .55, .42, 8);
    b.tower(amber, x, 39, 11.4, 11.7, .62, .62, 8);
  }
  b.box(dark, 0, 10.6, 39, 41.4, 1.3, 1.8);
  b.box(amber, 0, 9.82, 38.92, 37.2, .18, 1.85);
  for (let i = 0; i < 9; i++) {
    const x = -17.6 + i * 4.4;
    b.box(0xe7e4d6, x, 10.65, 37.98, 2.85, .38, .11);
  }

  // Warm practical bulbs around hospitality; no high dark cables across the skyline.
  for (let i = 0; i < 12; i++) {
    const point = (j: number) => vec(43 * Math.sin(j * TAU / 12), 8.4, 43 * Math.cos(j * TAU / 12));
    const p = point(i);
    b.tower(iron, p.x, p.z, .25, p.y, .13, .075, 8);
    b.tower(lamp, p.x, p.z, p.y - .16, p.y + .16, .2, .2, 8);
  }
  return b;
}

export function cottage(variant: number, w: number, d: number, foundation: number): StaticBatch {
  const b = new StaticBatch(), levels = variant % 3 === 1 ? 1 : 2;
  const h = 3.35 * levels + .4, rise = w * .26, timber = 0x56372a;
  const plaster = [0xf4dcad, 0xd89069, 0xf0af6d, 0xe7d5b9, 0xc3ccc1][variant % 5];
  const tile = [0x9a4331, 0xb9603e, 0x794635][variant % 3], shutters = variant % 2 ? 0x296768 : 0x486076;
  b.box(0x857867, 0, -foundation / 2, 0, w + 2.1, foundation, d + 2.1);
  b.box(limestone, 0, .1, 0, w + 2.2, .2, d + 2.2);
  b.box(plaster, 0, h / 2, 0, w, h, d);
  const front = d / 2, half = w / 2;
  for (const side of [-1, 1]) {
    const z = side * front;
    b.polygon(plaster, [vec(-half, h, z), vec(half, h, z), vec(0, h + rise, z)]);
    b.box(timber, 0, h - .12, z, w + .1, .22, .18);
    b.box(shutters, 0, h + .85, z, 1.1, 1.05, .13);
    const eave = side * (half + .65), end = front + .7;
    b.polygon(tile, [vec(0, h + rise, -end), vec(eave, h - .34, -end), vec(eave, h - .34, end), vec(0, h + rise, end)]);
    for (let i = 0; i <= 20; i++) {
      const along = end * (i / 10 - 1);
      b.beam(i % 3 ? tile : 0xc37351, vec(0, h + rise, along), vec(eave, h - .34, along), .098);
    }
    for (let floor = 0; floor < levels; floor++) {
      const y = 1.94 + floor * 3.35;
      for (const x of [-w * .3, w * .3]) {
        b.box(glass, x, y, z, 1.57, 1.87, .15);
        b.box(limestone, x, y, z, .1, 1.97, .2);
        b.box(limestone, x, y, z, 1.6, .1, .2);
        b.box(limestone, x, y - 1, z, 2.05, .14, .55);
        for (const s of [-1, 1]) b.box(shutters, x + s * 1.1, y, z, .57, 1.84, .24);
      }
      b.box(glass, side * half, y, 0, .16, 2, 2.4);
      b.box(limestone, side * half, y, 0, .22, 2, .15);
      b.box(limestone, side * half, y - 1, 0, .54, .12, 2.6);
    }
  }
  b.beam(tile, vec(0, h + rise, -front - .77), vec(0, h + rise, front + .77), .19);
  b.box(plaster, w * .22, h + rise, -1.5, .95, 3.2, 1.1);
  b.box(tile, w * .22, h + rise + 1.64, -1.5, 1.25, .26, 1.35);
  b.box(timber, 0, 1.56, front, 1.76, 2.85, .24);
  b.box(limestone, 0, 3, front, 2.3, .24, .45);
  if (levels === 2) {
    b.box(glass, 0, 4.93, front, 1.92, 2.76, .2);
    b.box(limestone, 0, 3.52, front + .62, 4, .26, 1.41);
    for (let k = -5; k <= 5; k++) b.box(iron, .37 * k, 4.1, front + 1.24, .06, 1, .06);
    b.box(iron, 0, 4.6, front + 1.24, 3.86, .09, .09);
  } else {
    for (let j = -5; j <= 5; j++) {
      const x = j * .47;
      b.polygon(j % 2 ? canvas : shutters, [vec(x, 3.3, front), vec(x + .47, 3.3, front), vec(x + .47, 2.76, front + 1.8), vec(x, 2.76, front + 1.8)]);
    }
  }
  b.tower(iron, half + .62, front + .6, .19, 3.7, .11, .065, 8);
  b.tower(lamp, half + .62, front + .6, 3.7, 4.24, .21, .29, 6);
  b.tower(copper, half + .62, front + .6, 4.24, 4.58, .38, .06, 6);
  return b;
}
