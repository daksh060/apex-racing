import { CAR_CATALOG, type CarClass } from './assets/cars/CarCatalog';

export type EventId = 'drive' | 'circuit' | 'drift' | 'track';
interface Profile {
  version: 2;
  car: CarClass;
  best: Partial<Record<EventId, number>>;
  finishes: number;
  xp:number;
  credits:number;
  upgrades:Partial<Record<CarClass,number>>;
  designs:Partial<Record<CarClass,string[]>>;
}
// Preserve the original storage key across schema updates.
const primary = 'apex.racing.profile.v1', backup = primary + '.backup';
const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && !!v && !Array.isArray(v);
const validCar = (v: unknown): v is CarClass => typeof v === 'string' && Object.hasOwn(CAR_CATALOG,v);

function decode(raw: string): Profile | 'newer' | null {
  let v: unknown;
  try { v = JSON.parse(raw); }
  catch (error) { if (error instanceof SyntaxError) return null; throw error; }
  if (!record(v)) return null;
  if (typeof v.version === 'number' && v.version > 2) return 'newer';
  if ((v.version !== 1 && v.version !== 2) || !validCar(v.car) || !record(v.best)) return null;
  // v1 incremented 'wins' on every finish, regardless of placing.
  const finishes = v.version === 1 ? v.wins : v.finishes;
  if (typeof finishes !== 'number' || !Number.isSafeInteger(finishes) || finishes < 0) return null;
  const best: Profile['best'] = {};
  for (const id of ['drive','circuit','drift','track'] as const) {
    const n = v.best[id];
    if (n === undefined) continue;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > Number.MAX_SAFE_INTEGER) return null;
    best[id] = n;
  }
  const integer=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0?n:0;
  const upgrades:Profile['upgrades']={},designs:Profile['designs']={};
  for(const id of Object.keys(CAR_CATALOG) as CarClass[]){
    if(record(v.upgrades))upgrades[id]=Math.min(3,integer(v.upgrades[id]));
    const spec=record(v.designs)?v.designs[id]:undefined;
    if(Array.isArray(spec)&&spec.length===10&&spec.every(s=>typeof s==='string'&&s.length<=32))designs[id]=spec;
  }
  return {version:2, car:v.car, best, finishes,xp:integer(v.xp),credits:integer(v.credits),upgrades,designs};
}

export class ProfileStore {
  readonly data: Profile = {version:2, car:'apex-v12', best:{}, finishes:0,xp:0,credits:0,upgrades:{},designs:{}};
  notice = '';
  private locked = false;
  private previous: string | null = null;
  private storage?: Storage;

  constructor(storage?: Storage) {
    try {
      this.storage = storage ?? window.localStorage;
      this.previous = this.storage.getItem(primary);
      const current = this.previous === null ? null : decode(this.previous);
      const copy = this.storage.getItem(backup);
      const saved = copy === null ? null : decode(copy);
      if (current === 'newer' || saved === 'newer') {
        this.locked = true;
        this.notice = 'Newer save detected. Saving disabled to protect it.';
      }
      if (current && current !== 'newer') this.data = current;
      else if (saved && saved !== 'newer') {
        this.data = saved;
        if (!this.locked) this.notice = 'Recovered profile from backup.';
      } else if (!this.locked && (this.previous !== null || copy !== null)) {
        this.notice = 'Profile unreadable. Starting a fresh session.';
      }
    } catch (error) {
      this.locked = true;
      this.notice = 'Storage unavailable. Progress is temporary.';
      console.warn(this.notice,error);
    }
  }

  save(): boolean {
    if (!this.storage || this.locked) return false;
    try {
      if (this.storage.getItem(primary) !== this.previous) {
        this.locked = true;
        this.notice = 'Another tab changed your profile. Reload to continue saving.';
        return false;
      }
      const next = JSON.stringify(this.data);
      if (!decode(next)) throw new Error('Invalid profile');
      if (this.previous !== null && decode(this.previous)) this.storage.setItem(backup,this.previous);
      this.storage.setItem(primary,next);
      this.previous = next;
      this.notice = '';
      if (this.storage.getItem(backup) === null) {
        try { this.storage.setItem(backup,next); }
        catch (error) { this.notice = 'Profile saved. Backup unavailable.'; console.warn(this.notice,error); }
      }
      return true;
    } catch (error) {
      this.notice = 'Could not save. Check browser storage and free space.';
      console.warn(this.notice,error);
      return false;
    }
  }
}
