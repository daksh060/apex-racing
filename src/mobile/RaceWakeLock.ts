/** Only touch devices during active play. A request may resolve after a pause or restart. */
export class RaceWakeLock {
  private generation=0;
  private lock?:WakeLockSentinel;
  async setActive(active:boolean):Promise<void>{
    const generation=++this.generation;
    const old=this.lock;this.lock=undefined;
    try{
      if(old&&!old.released)await old.release();
      if(!active||document.hidden||!navigator.wakeLock||!navigator.maxTouchPoints||generation!==this.generation)return;
      const next=await navigator.wakeLock.request('screen');
      if(generation!==this.generation||document.hidden)await next.release();
      else this.lock=next;
    }catch{ /* Battery saver and browser policy can decline a lock. */ }
  }
}
