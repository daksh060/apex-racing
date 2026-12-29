export class MotorAudio {
  private ctx?:AudioContext;
  private motor!:GainNode;
  private road!:GainNode;
  private tone!:BiquadFilterNode;
  private tireFilter!:BiquadFilterNode;
  private voices:OscillatorNode[]=[];
  private noise?:AudioBufferSourceNode;
  muted=false;
  start(){
    const Context=window.AudioContext??(window as Window & {webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
    if(this.muted||!Context)return;
    try{
      if(!this.ctx)this.connect(new Context());
      const audio=this.ctx;
      if(audio&&audio.state!=='running')void audio.resume().catch(error=>{
        if(this.ctx===audio)console.warn('Audio unlock failed. Retry with a gesture.',error);
      });
    }catch(error){this.dispose();console.warn('Motor audio unavailable',error)}
  }
  private connect(a:AudioContext){
    this.ctx=a;
    this.motor=a.createGain();this.motor.gain.value=0;this.motor.connect(a.destination);
    this.tone=a.createBiquadFilter();this.tone.connect(this.motor);
    for(const type of ['triangle','sawtooth','triangle'] as const){
      const v=a.createOscillator();v.type=type;v.connect(this.tone);v.start();this.voices.push(v);
    }
    this.road=a.createGain();this.road.gain.value=0;this.road.connect(a.destination);
    const noise=a.createBufferSource(),buf=a.createBuffer(1,a.sampleRate,a.sampleRate),samples=buf.getChannelData(0);
    for(let i=0;i<samples.length;i++)samples[i]=2*Math.random()-1;
    const filter=this.tireFilter=a.createBiquadFilter();filter.type='bandpass';filter.frequency.value=1270;
    noise.buffer=buf;noise.loop=true;noise.connect(filter).connect(this.road);noise.start();this.noise=noise;
  }
  cue(hz:number){
    const a=this.ctx;if(!a||this.muted)return;
    const v=a.createOscillator(),g=a.createGain();v.frequency.value=hz;v.connect(g).connect(a.destination);
    g.gain.setValueAtTime(.095,a.currentTime);g.gain.exponentialRampToValueAtTime(.0001,a.currentTime+.21);
    v.start();v.stop(a.currentTime+.23);
  }
  update(active:boolean,rpm=0,cylinders=0,speed=0,sliding=false,gas=false,loose=false,wet=0,boost=0){
    if(!this.ctx)return;
    const t=this.ctx.currentTime,live=active&&!this.muted;
    this.motor.gain.setTargetAtTime(live?(gas?.049:.026):0,t,.045);
    this.road.gain.setTargetAtTime(live?(sliding?.22:Math.min(.13,Math.abs(speed)*(.001+wet*.0015+(loose?.003:0)))):0,t,.045);
    if(!live)return;
    this.tireFilter.frequency.setTargetAtTime(loose?430:sliding?1560:850+wet*1450,t,.06);
    this.tireFilter.Q.setTargetAtTime(sliding&&!loose?3.2:.74,t,.06);
    this.tone.frequency.setTargetAtTime((gas?320:145)+rpm*.105,t,.04);
    const f=rpm*cylinders/120;
    this.voices[0].frequency.setTargetAtTime(f*.5,t,.027);
    this.voices[1].frequency.setTargetAtTime(f,t,.027);
    this.voices[2].frequency.setTargetAtTime(f*(boost&&gas?1.01+boost*.019:.506),t,.027);
  }
  dispose(){
    const a=this.ctx;if(!a)return;this.ctx=undefined;
    for(const v of this.voices){v.stop();v.disconnect()}
    this.voices.length=0;this.noise?.stop();this.noise?.disconnect();this.noise=undefined;
    this.motor?.disconnect();this.tone?.disconnect();this.road?.disconnect();
    if(a.state!=='closed')void a.close().catch(error=>console.warn('Audio shutdown failed',error));
  }
}
