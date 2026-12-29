export const WEATHER = ['clear', 'goldenHaze', 'overcast', 'morningMist', 'storm', 'dynamic'] as const;
export type WeatherPreset = typeof WEATHER[number];
type Front = Exclude<WeatherPreset, 'dynamic'>;
const labels = ['Clear', 'Golden Haze', 'Overcast', 'Morning Mist', 'Storm', 'Dynamic'];

// Wind in m/s, extinction and vertical falloff in inverse metres.
const fronts = {
  clear:       { coverage: .34, density: .75, darkness: .03, windSpeed: 6, wetness: 0, puddleLevel: 0, rain: 0, fogDensity: .006, heightFalloff: .025, turbidity: 2.1, humidity: .24 },
  goldenHaze:  { coverage: .43, density: .64, darkness: .08, windSpeed: 4, wetness: 0, puddleLevel: 0, rain: 0, fogDensity: .016, heightFalloff: .045, turbidity: 5.6, humidity: .51 },
  overcast:    { coverage: .84, density: 1.3, darkness: .52, windSpeed: 11, wetness: .29, puddleLevel: .1, rain: .06, fogDensity: .019, heightFalloff: .04, turbidity: 4, humidity: .78 },
  morningMist: { coverage: .51, density: .77, darkness: .16, windSpeed: 1.7, wetness: .55, puddleLevel: .17, rain: 0, fogDensity: .091, heightFalloff: .29, turbidity: 4.8, humidity: .99 },
  storm:       { coverage: .98, density: 2.1, darkness: .96, windSpeed: 21, wetness: 1, puddleLevel: 1, rain: 1, fogDensity: .043, heightFalloff: .055, turbidity: 7, humidity: 1 },
};
const keys = Object.keys(fronts.clear) as (keyof typeof fronts.clear)[];

export class WeatherSystem {
  readonly state = { ...fronts.clear };
  private readonly start = { ...fronts.clear };
  private target: Front = 'clear';
  private mode: WeatherPreset = 'clear';
  private duration = 1;
  private elapsed = 1;
  private nextFront = 0;
  private nextStrike = 1.2;
  private pulseAge = 100;
  private peak = 0;
  lightning = 0;
  // One callback per strike, with the physical speed-of-sound delay in seconds.
  onLightning?: (distanceMeters: number, thunderDelay: number, intensity: number) => void;

  get preset(): WeatherPreset { return this.mode; }
  get label(): string { return labels[WEATHER.indexOf(this.mode)]; }
  get wetness(): number { return this.state.wetness; }
  get puddleLevel(): number { return this.state.puddleLevel; }
  cycle(): void { this.setPreset(WEATHER[(WEATHER.indexOf(this.mode) + 1) % WEATHER.length]); }

  setPreset(mode: WeatherPreset, seconds = 3): void {
    this.mode = mode;
    if (mode === 'dynamic') this.chooseFront();
    else this.transition(mode, seconds);
  }

  private chooseFront(): void {
    const next = (WEATHER.indexOf(this.target) + 1 + Math.floor(Math.random() * 4)) % 5;
    this.transition(WEATHER[next] as Front, 12 + Math.random() * 12);
    this.nextFront = this.duration + 16 + Math.random() * 26;
  }

  private transition(front: Front, seconds: number): void {
    for (let i = 0; i < keys.length; i++) this.start[keys[i]] = this.state[keys[i]];
    this.target = front;
    this.elapsed = 0;
    this.duration = Math.max(0, seconds);
    if (front === 'storm') this.nextStrike = 1.2;
  }

  update(dt: number): void {
    if (this.mode === 'dynamic' && (this.nextFront -= dt) <= 0) this.chooseFront();
    this.elapsed += dt;
    const t = this.duration === 0 ? 1 : Math.min(this.elapsed / this.duration, 1);
    const blend = t * t * (3 - 2 * t);
    const end = fronts[this.target];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      this.state[k] = t === 1 ? end[k] : this.start[k] + (end[k] - this.start[k]) * blend;
    }
    this.pulseAge += dt;
    if (this.target === 'storm' && this.state.rain > .58 && (this.nextStrike -= dt) <= 0) {
      const distance = 450 + Math.random() * 2400;
      this.peak = 1.5 + 8 * Math.exp(-distance / 1150);
      this.nextStrike = 7 + Math.random() * 15;
      this.pulseAge = 0;
      this.onLightning?.(distance, distance / 343, this.peak);
    }
    const a = this.pulseAge;
    this.lightning = a > 1 ? 0 : this.peak * this.state.rain * (
      .6 * Math.exp(-a * 24) + (a < .125 ? 0 : Math.exp(-17 * (a - .125))) +
      (a < .29 ? 0 : .32 * Math.exp(-10 * (a - .29))));
  }

  dispose(): void { this.onLightning = undefined; }
}
