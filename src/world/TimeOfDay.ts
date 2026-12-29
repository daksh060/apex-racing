import { Color, MathUtils, Vector3 } from 'three';

const RAD = Math.PI / 180;
const modes = ['Dawn', 'Noon', 'Golden Hour', 'Blue Hour', 'Midnight', 'Auto-Cycle'] as const;
// The default sun sits at a low, warm ~12° elevation for a defined rim and
// long road reflections without putting the key light under the horizon.
const hours = [6.28, 12, 17.05, 18.47, 0];
const sin = (deg: number): number => Math.sin(deg * RAD);
const cos = (deg: number): number => Math.cos(deg * RAD);
const smooth = MathUtils.smoothstep;

/** Local apparent solar time. North = +X, east = +Z, up = +Y. */
export class TimeOfDay {
  readonly sunDir = new Vector3();
  readonly moonDir = new Vector3();
  readonly sunColor = new Color();
  readonly moonColor = new Color(.46, .61, 1);
  readonly skyColor = new Color();
  readonly groundColor = new Color();
  readonly fogColor = new Color();
  sunIntensity = 0;
  moonIntensity = 0;
  moonPhase = 0;
  daylight = 0;
  twilight = 0;
  sidereal = 0;
  private mode = 2;
  private hour = hours[2];
  private day = 0;
  // Days since J2000 noon at the start of the simulation date (18 March 2025).
  constructor(public latitude = 43, public daySeconds = 240, public epochDays = 9207.5) {
    this.update(0);
  }

  get label(): string { return this.mode < 0 ? 'Manual' : modes[this.mode]; }
  get time(): number { return this.hour; }
  get automatic(): boolean { return this.mode === 5; }
  get clock(): string {
    const m = Math.floor(this.hour * 60 + 1e-7) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }

  setTime(hour: number, auto = false): void {
    this.hour = ((hour % 24) + 24) % 24;
    this.mode = auto ? 5 : -1;
    this.update(0);
  }

  cycle(): void {
    this.mode = (this.mode + 1) % modes.length;
    if (!this.automatic) this.hour = hours[this.mode];
    this.update(0);
  }

  private horizontal(out: Vector3, ra: number, dec: number): void {
    const h = this.sidereal - ra, lat = this.latitude * RAD;
    const meridian = Math.cos(h) * Math.cos(dec);
    out.set(Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * meridian,
      Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * meridian, -Math.sin(h) * Math.cos(dec));
  }

  update(dt: number): void {
    if (this.automatic) {
      this.hour += 24 * dt / Math.max(1, this.daySeconds);
      this.day += Math.floor(this.hour / 24);
      this.hour %= 24;
    }
    const d = this.epochDays + this.day + this.hour / 24;
    const tilt = 23.4393 - 3.563e-7 * d;
    const g = 357.529 + .98560028 * d, mean = 280.459 + .98564736 * d;
    const lambda = mean + 1.915 * sin(g) + .020 * sin(2 * g);
    const ra = Math.atan2(cos(tilt) * sin(lambda), cos(lambda));
    this.sidereal = ra + (this.hour - 12) * Math.PI / 12;
    this.horizontal(this.sunDir, ra, Math.asin(sin(tilt) * sin(lambda)));

    // Truncated lunar longitude/latitude series: anomaly, evection, variation and node.
    const L = 218.316 + 13.176396 * d, M = 134.963 + 13.064993 * d;
    const D = L - mean, F = 93.272 + 13.229350 * d;
    const lon = L + 6.289 * sin(M) + 1.274 * sin(2 * D - M) + .658 * sin(2 * D)
      + .214 * sin(2 * M) - .186 * sin(g) - .114 * sin(2 * F);
    const lat = 5.128 * sin(F) + .28 * sin(M + F) + .277 * sin(M - F) + .173 * sin(2 * D - F);
    const x = cos(lon) * cos(lat), y = sin(lon) * cos(lat), z = sin(lat);
    this.horizontal(this.moonDir, Math.atan2(y * cos(tilt) - z * sin(tilt), x),
      Math.asin(y * sin(tilt) + z * cos(tilt)));
    this.moonPhase = .5 - .5 * this.sunDir.dot(this.moonDir);
    this.moonDir.y -= 6378 / (385001 - 20905 * cos(M)); // topocentric parallax
    this.moonDir.normalize();

    const s = this.sunDir.y;
    const day = this.daylight = smooth(s, -.095, .24);
    const dusk = this.twilight = smooth(s, -.23, -.045) * (1 - smooth(s, .02, .32));
    const airMass = 1 / (Math.max(s, 0) + .036);
    this.sunColor.setRGB(1, Math.exp(-.075 * airMass), Math.exp(-.205 * airMass));
    // Noon direct illuminance ~100 klux scaled to 6 scene units. Lift moonlight
    // for a playable night within the exposure controller's adaptation range.
    this.sunIntensity = 6.7 * Math.exp(-.11 * airMass) * smooth(s, -.014, .023);
    this.moonIntensity = .09 * this.moonPhase ** 2 * smooth(this.moonDir.y, -.01, .18) * (1 - smooth(s, -.11, -.014));
    this.skyColor.setRGB(.006 + .35 * day + .14 * dusk, .012 + .58 * day + .10 * dusk, .04 + .95 * day + .19 * dusk);
    this.groundColor.setRGB(.004 + .25 * day + .13 * dusk, .005 + .18 * day + .045 * dusk, .012 + .15 * day + .021 * dusk);
    this.fogColor.setRGB(.012 + .26 * day + .28 * dusk, .022 + .31 * day + .12 * dusk, .065 + .48 * day + .08 * dusk);
  }
}
