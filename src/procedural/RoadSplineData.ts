export interface RoadKnot {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly bank: number;
  readonly surface: 'asphalt' | 'gravel' | 'cobble';
  readonly bridge?: boolean;
  readonly tunnel?: boolean;
}

export interface RoadPath { readonly name: string; readonly closed: boolean; readonly knots: readonly RoadKnot[] }
const k = (x: number, z: number, width = 12.5, bank = 0, surface: RoadKnot['surface'] = 'asphalt', bridge = false, tunnel = false): RoadKnot =>
  ({ x, z, width, bank, surface, bridge, tunnel });

export const ROAD_PATHS: readonly RoadPath[] = [
  { name: 'Pacific Crown Loop', closed: true, knots: [
    k(-1560,-210,14,-.025), k(-1470,-800,15,-.05), k(-1030,-1210,15,.035), k(-400,-1430,16,.055),
    k(340,-1420,16,.02), k(980,-1240,14,-.03), k(1430,-920,13,.045), k(1600,-460,14,.065),
    k(1530,-60,15,.025), k(1400,340,14,-.04), k(1180,690,13,-.075), k(1040,990,12,-.04),
    k(730,1280,13,.065), k(270,1510,14,.11), k(-250,1580,13,.045), k(-690,1440,12,-.06),
    k(-1020,1180,12,-.1), k(-1310,790,13,-.035), k(-1510,330,15,.05),
  ] },
  { name: 'Alpine Pass', closed: false, knots: [
    k(-1220,760,10,.04), k(-930,890,10,.15), k(-960,1080,10,-.18), k(-700,1160,11,.2),
    k(-570,1370,10,-.16), k(-300,1450,10,.12), k(-70,1650,9,-.2,'asphalt',false,true),
    k(180,1750,10,.15), k(360,1610,10,-.12), k(610,1570,10,.08), k(890,1370,11,-.08),
  ] },
  { name: 'Festival Valley Straight', closed: false, knots: [
    k(-400,-1470,18,0), k(-330,-1150,18,0), k(-270,-800,17,0), k(-170,-450,18,.025),
    k(35,-110,18,0), k(270,220,18,-.025), k(500,480,16,0),
  ] },
  { name: 'Canyon Gorge', closed: false, knots: [
    k(500,480,11,-.02), k(680,320,10,-.08), k(790,110,10,.14), k(930,-160,11,.18),
    k(1070,-390,10,-.11,'asphalt',true), k(1240,-590,11,.03),
  ] },
  { name: 'Harbor Village Spur', closed: false, knots: [
    k(-1470,-800,10,0,'cobble'), k(-1280,-600,9,.08,'cobble'), k(-1120,-320,9,-.04,'cobble'),
    k(-930,-80,10,0,'cobble'), k(-670,-20,10,-.025),
  ] },
  { name: 'Coastal Service Track', closed: false, knots: [
    k(-1560,-210,8,0,'gravel'), k(-1370,20,8,.06,'gravel'), k(-1250,370,8,.12,'gravel'),
    k(-1310,790,8,-.05,'gravel'),
  ] },
  { name: 'Silo Drift Circuit', closed:true, knots:[
    k(80,-950,18),k(80,-850,18),k(93,-805,18),k(145,-776,18),k(212,-788,18),
    k(250,-840,17),k(230,-898,17),k(169,-943,18),k(169,-992,18),k(216,-1009,18),
    k(289,-966,18),k(333,-980,18),k(346,-1049,18),k(306,-1100,18),k(125,-1100,18),k(80,-1050,18),
  ] },
  {name:'Paddock Link',closed:false,knots:[k(-330,-1150,14),k(-160,-1100,14),k(-38,-1000,14),k(80,-950,14)]},
];

export interface RoadSample extends RoadKnot { readonly tx: number; readonly tz: number; readonly distance: number; readonly path: number; readonly typeId: number }
const catmull = (a: number, b: number, c: number, d: number, t: number): number =>
  .5 * ((2*b) + (-a+c)*t + (2*a-5*b+4*c-d)*t*t + (-a+3*b-3*c+d)*t*t*t);

export function sampleRoadPaths(spacing = 12): RoadSample[] {
  if (!Number.isFinite(spacing) || spacing < .1) throw new RangeError('Road spacing must be finite and at least 0.1 m');
  const output: RoadSample[] = [];
  for (let p = 0; p < ROAD_PATHS.length; p++) {
    const path = ROAD_PATHS[p], knots = path.knots, count = knots.length;
    const segments = path.closed ? count : count - 1;
    for (let i = 0; i < segments; i++) {
      const a = knots[path.closed ? (i - 1 + count) % count : Math.max(0, i - 1)];
      const b = knots[i], c = knots[(i + 1) % count];
      const d = knots[path.closed ? (i + 2) % count : Math.min(count - 1, i + 2)];
      const length = Math.hypot(c.x - b.x, c.z - b.z);
      const steps = Math.max(2, Math.ceil(length / spacing));
      const includeEnd = !path.closed && i === segments - 1;
      for (let j = 0; j < steps + Number(includeEnd); j++) {
        const t = j / steps;
        const x = catmull(a.x,b.x,c.x,d.x,t), z = catmull(a.z,b.z,c.z,d.z,t);
        const dx = catmull(a.x,b.x,c.x,d.x,t+.001)-catmull(a.x,b.x,c.x,d.x,t-.001);
        const dz = catmull(a.z,b.z,c.z,d.z,t+.001)-catmull(a.z,b.z,c.z,d.z,t-.001);
        const magnitude=Math.hypot(dx,dz);
        if (!(magnitude>1e-9)) throw new Error(`Degenerate tangent on ${path.name}, segment ${i}`);
        const surface=t<.18?b.surface:c.surface;
        output.push({ x,z,width:b.width+(c.width-b.width)*t,bank:b.bank+(c.bank-b.bank)*t,
          surface,bridge:b.bridge===true&&t>.72,tunnel:b.tunnel===true&&t>.66,
          tx:dx/magnitude,tz:dz/magnitude,distance:length*t,path:p,
          typeId:surface==='asphalt'?0:surface==='gravel'?1:2 });
      }
    }
  }
  return output;
}
