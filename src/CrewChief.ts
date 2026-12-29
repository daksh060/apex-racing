import type {EventId} from './ProfileStore';
import type {Drive} from './vehicle/Drive';

type Mode='Text'|'Voice'|'Off';
type Listener={start():void;abort():void;lang:string;onend:()=>void;onerror:()=>void;onresult:(e:{results:SpeechRecognitionResultList})=>void};
const api=window as Window & {SpeechRecognition?:new()=>Listener;webkitSpeechRecognition?:new()=>Listener};
const Recognition=api.SpeechRecognition??api.webkitSpeechRecognition;

export class CrewChief {
  private mode:Mode='Text';
  private last=-10;
  private loose=0;
  private flags=new Set<string>();
  private talking=false;
  private listener?:Listener;
  private readonly caption=document.getElementById('radio')!;
  private readonly mic=document.getElementById('mic') as HTMLInputElement;
  private readonly talk=document.getElementById('talk')!;
  constructor(private muted:()=>boolean){
    this.mic.disabled=!Recognition;this.mic.checked=false;
    if(!Recognition)document.getElementById('mic-label')!.textContent='Microphone commands unavailable in this browser.';
  }
  cycle(){
    this.stop();this.mode=this.mode==='Text'&&window.speechSynthesis?'Voice':this.mode==='Off'?'Text':'Off';
    document.getElementById('crew')!.textContent=`Crew: ${this.mode}`;
  }
  stop(){
    if(this.talking)window.speechSynthesis?.cancel();this.talking=false;
    const listener=this.listener;this.listener=undefined;listener?.abort();this.caption.textContent='';
  }
  start(){
    this.stop();this.flags.clear();this.last=-10;this.loose=0;this.talk.hidden=!this.mic.checked;
  }
  call(time:number,text:string){
    if(this.mode==='Off'||this.listener)return;
    this.last=time;this.caption.textContent=text;
    if(this.mode!=='Voice'||this.muted())return;
    try{
      if(this.talking)window.speechSynthesis.cancel();
      const line=new SpeechSynthesisUtterance(text);line.lang='en-US';line.rate=1.08;line.volume=.86;
      this.talking=true;window.speechSynthesis.speak(line);
    }catch{this.talking=false}
  }
  listen(time:()=>number,command:(text:string)=>void){
    if(!Recognition||!this.mic.checked||this.listener)return;
    this.stop();this.caption.textContent='Listening…';
    const done=(message:string)=>{this.listener=undefined;this.caption.textContent=message;this.last=time()};
    try{
      const listener=this.listener=new Recognition();listener.lang='en-US';
      listener.onerror=()=>{if(listener===this.listener)done('Microphone unavailable. Use the controls.')};
      listener.onend=()=>{if(listener===this.listener)done('No command heard.')};
      listener.onresult=e=>{
        if(listener!==this.listener)return;
        done('');command(e.results[0][0].transcript.trim().toLowerCase().replace(/[.!?]+$/,''));
      };
      listener.start();
    }catch{done('Voice commands unavailable.')}
  }
  update(dt:number,time:number,event:EventId,d:Drive,combo:number,wet:number,lap:number){
    if(this.listener||this.mode==='Off')return;
    this.loose=d.paved?0:this.loose+dt;
    if(time-this.last<3.6)return;
    if(this.caption.textContent)this.caption.textContent='';
    if(time-this.last<6)return;
    const drift=event==='drift'||event==='track';
    let key='',line='';
    if(drift&&time>=65&&!this.flags.has('ten')){key='ten';line='Ten seconds left. Keep it sideways.'}
    else if(lap===1&&!this.flags.has('lap')){key='lap';line='Final lap. Watch the yellow gate.'}
    else if(this.loose>2&&d.speed>6&&!this.flags.has('loose')){key='loose';line='Loose surface. Ease off to regain grip.'}
    else if(wet>.5&&!this.flags.has('wet')){key='wet';line='Wet road. Start braking earlier.'}
    else if(drift&&combo>1&&!this.flags.has('combo')){key='combo';line='Good angle. Feather the throttle.'}
    else if(drift&&time>4&&time<30&&!this.flags.has('tip')&&!this.flags.has('combo')){
      key='tip';line=d.speed<9?'Build speed before you turn.':'Turn in and tap the handbrake.';
    }else if(event==='circuit'&&time>.5&&!this.flags.has('pace')){key='pace';line='Follow the yellow gate. Blue marks your rival.'}
    if(key){this.flags.add(key);this.call(time,line)}
  }
}
