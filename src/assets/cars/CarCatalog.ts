export type CarClass = 'apex-v12' | 'kaze-gtr' | 'dune-rally-x' | 'supra-a90';
export type DriveLayout = 'RWD' | 'AWD' | 'FWD';
export interface TorquePoint { readonly rpm: number; readonly nm: number }
export interface CarCatalogEntry {
  readonly id: CarClass;
  readonly name: string;
  readonly className: 'FLAGSHIP HYPERCAR' | 'TURBO STREET COUPE' | 'OFF-ROAD TROPHY TRUCK' | 'WIDEBODY DRIFT COUPE';
  readonly dimensions: { readonly length: number; readonly width: number; readonly height: number; readonly wheelbase: number; readonly track: number; readonly wheelRadius: number; readonly rideHeight: number };
  readonly massKg: number;
  readonly engine: string;
  readonly displacementL: number;
  readonly cylinders: number;
  readonly redlineRpm: number;
  readonly idleRpm: number;
  readonly torqueCurve: readonly TorquePoint[];
  readonly gearRatios: readonly number[];
  readonly finalDrive: number;
  readonly drivetrain: DriveLayout;
  readonly frontDriveBias: number;
  readonly suspension: { readonly frontNPerM: number; readonly rearNPerM: number; readonly dampingNsPerM: number; readonly travelM: number; readonly antiRollNPerM: number };
  readonly aero: { readonly dragArea: number; readonly downforceArea: number; readonly frontShare: number; readonly airBrakeDegrees: number };
  readonly tire: { readonly frontWidthMm: number; readonly rearWidthMm: number; readonly profile: number; readonly compound: 'track' | 'sport' | 'dirt' };
  readonly boostBar: number;
  readonly livery: { readonly paint: number; readonly pearl: number; readonly accent: number; readonly carbon: number; readonly seat: number };
  readonly wheel: 'forged-y' | 'deep-dish' | 'rally-beadlock';
}

export const CAR_CATALOG: Readonly<Record<CarClass, CarCatalogEntry>> = {
  'apex-v12': {
    id: 'apex-v12', name: 'APEX V12', className: 'FLAGSHIP HYPERCAR',
    dimensions: { length: 4.82, width: 2.08, height: 1.16, wheelbase: 2.79, track: 1.77, wheelRadius: .365, rideHeight: .112 },
    massKg: 1468, engine: '6.5 L naturally aspirated V12 · mid engine', displacementL: 6.5, cylinders: 12,
    idleRpm: 920, redlineRpm: 9200,
    torqueCurve: [{rpm:900,nm:510},{rpm:2400,nm:625},{rpm:4200,nm:690},{rpm:6100,nm:705},{rpm:7600,nm:682},{rpm:9000,nm:604}],
    gearRatios: [3.05,2.22,1.72,1.39,1.17,.99,.86,.75], finalDrive: 3.36,
    drivetrain: 'AWD', frontDriveBias: .17,
    suspension: { frontNPerM: 115000, rearNPerM: 128000, dampingNsPerM: 10800, travelM: .12, antiRollNPerM: 52000 },
    aero: { dragArea: .61, downforceArea: 1.42, frontShare: .43, airBrakeDegrees: 34 },
    tire: { frontWidthMm: 285, rearWidthMm: 345, profile: 30, compound: 'track' },
    boostBar: 0, livery: { paint: 0xd50e32, pearl: 0xffc9d1, accent: 0xf6e6cb, carbon: 0x11171c, seat: 0x261f20 }, wheel: 'forged-y',
  },
  'supra-a90': {
    id:'supra-a90', name:'A90 GR SUPRA', className:'WIDEBODY DRIFT COUPE',
    dimensions:{length:4.47,width:2.02,height:1.29,wheelbase:2.47,track:1.71,wheelRadius:.344,rideHeight:.11},
    massKg:1495,engine:'3.0 L turbo inline-six · front engine',displacementL:3,cylinders:6,
    idleRpm:790,redlineRpm:7200,
    torqueCurve:[{rpm:800,nm:260},{rpm:1900,nm:492},{rpm:3200,nm:580},{rpm:5200,nm:560},{rpm:7100,nm:432}],
    gearRatios:[4.1,2.55,1.78,1.35,1,.83,.68],finalDrive:3.25,drivetrain:'RWD',frontDriveBias:0,
    suspension:{frontNPerM:72000,rearNPerM:77000,dampingNsPerM:7500,travelM:.14,antiRollNPerM:31500},
    aero:{dragArea:.69,downforceArea:.46,frontShare:.42,airBrakeDegrees:0},
    tire:{frontWidthMm:265,rearWidthMm:305,profile:35,compound:'sport'},boostBar:1.35,
    livery:{paint:0xe2c59a,pearl:0xffefdb,accent:0xfbc965,carbon:0x101417,seat:0x251c19},wheel:'deep-dish',
  },
  'kaze-gtr': {
    id: 'kaze-gtr', name: 'KAZE GT-R', className: 'TURBO STREET COUPE',
    dimensions: { length: 4.58, width: 1.92, height: 1.34, wheelbase: 2.72, track: 1.64, wheelRadius: .35, rideHeight: .14 },
    massKg: 1510, engine: '3.8 L twin-turbo V6 · front-mid', displacementL: 3.8, cylinders: 6,
    idleRpm: 820, redlineRpm: 7600,
    torqueCurve: [{rpm:850,nm:340},{rpm:1800,nm:560},{rpm:2800,nm:665},{rpm:3900,nm:690},{rpm:5700,nm:660},{rpm:7400,nm:560}],
    gearRatios: [3.48,2.46,1.83,1.42,1.15,.94,.78], finalDrive: 3.69,
    drivetrain: 'AWD', frontDriveBias: .39,
    suspension: { frontNPerM: 73500, rearNPerM: 81000, dampingNsPerM: 8200, travelM: .17, antiRollNPerM: 34500 },
    aero: { dragArea: .72, downforceArea: .68, frontShare: .38, airBrakeDegrees: 28 },
    tire: { frontWidthMm: 265, rearWidthMm: 295, profile: 35, compound: 'sport' },
    boostBar: 1.55, livery: { paint: 0x1472b8, pearl: 0x88d8ff, accent: 0xe6f3f8, carbon: 0x11191e, seat: 0x1f3042 }, wheel: 'deep-dish',
  },
  'dune-rally-x': {
    id: 'dune-rally-x', name: 'DUNE RALLY X', className: 'OFF-ROAD TROPHY TRUCK',
    dimensions: { length: 5.42, width: 2.19, height: 1.98, wheelbase: 3.28, track: 1.88, wheelRadius: .56, rideHeight: .44 },
    massKg: 2140, engine: '5.0 L supercharged V8 · front-mid', displacementL: 5, cylinders: 8,
    idleRpm: 880, redlineRpm: 7000,
    torqueCurve: [{rpm:850,nm:465},{rpm:1700,nm:690},{rpm:3000,nm:795},{rpm:4300,nm:810},{rpm:5700,nm:760},{rpm:6850,nm:645}],
    gearRatios: [3.12,2.08,1.52,1.18,.93,.74], finalDrive: 4.31,
    drivetrain: 'AWD', frontDriveBias: .48,
    suspension: { frontNPerM: 59000, rearNPerM: 64500, dampingNsPerM: 10400, travelM: .39, antiRollNPerM: 16800 },
    aero: { dragArea: 1.12, downforceArea: .24, frontShare: .46, airBrakeDegrees: 18 },
    tire: { frontWidthMm: 315, rearWidthMm: 315, profile: 72, compound: 'dirt' },
    boostBar: .7, livery: { paint: 0xe87817, pearl: 0xffdc9f, accent: 0xe9ebe0, carbon: 0x151b1e, seat: 0x45271b }, wheel: 'rally-beadlock',
  },
};

export function getCarClass(id: CarClass | string): CarCatalogEntry {
  const entry = CAR_CATALOG[id as CarClass];
  if (!entry) throw new Error(`Unknown car class: ${id}`);
  return entry;
}
