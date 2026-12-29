import {CAR_CATALOG,type CarClass} from './assets/cars/CarCatalog';
import {WEATHER,type WeatherPreset} from './world/WeatherSystem';

export type ChallengeEvent='drive'|'circuit'|'drift'|'track';
export interface Challenge {readonly car:CarClass;readonly event:ChallengeEvent;readonly hour:number;readonly weather:WeatherPreset;readonly record?:number}
const events:readonly ChallengeEvent[]=['drive','circuit','drift','track'];
const isRecord=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=Number.MAX_SAFE_INTEGER;
const checksum=(text:string):string=>{
  let crc=0xffffffff;
  for(let i=0;i<text.length;i++){
    crc^=text.charCodeAt(i);
    for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  return ((crc^0xffffffff)>>>0).toString(36);
};
function toBase64Url(text:string):string{
  const bytes=new TextEncoder().encode(text);let binary='';
  for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,Math.min(bytes.length,i+0x8000)));
  return btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
function fromBase64Url(text:string):string{
  const padded=text.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-text.length%4)%4),binary=atob(padded);
  return new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(binary,c=>c.charCodeAt(0)));
}
export function encodeChallenge(challenge:Challenge):string{
  if(!Object.hasOwn(CAR_CATALOG,challenge.car)||!events.includes(challenge.event)||!WEATHER.includes(challenge.weather)||
    !Number.isFinite(challenge.hour)||challenge.hour<0||challenge.hour>=24||
    (challenge.record!==undefined&&!isRecord(challenge.record)))throw new RangeError('Invalid Apex challenge');
  const text=JSON.stringify([1,challenge.car,challenge.event,Math.round(challenge.hour*100)%2400,challenge.weather,challenge.record??null]);
  return `${toBase64Url(text)}.${checksum(text)}`;
}
export function decodeChallenge(code:string|null):Challenge|null{
  if(!code||code.length>512)return null;
  try{
    const dot=code.lastIndexOf('.');if(dot<1)return null;
    const text=fromBase64Url(code.slice(0,dot));if(checksum(text)!==code.slice(dot+1))return null;
    const data:unknown=JSON.parse(text);
    if(!Array.isArray(data)||data.length!==6||data[0]!==1||typeof data[1]!=='string'||!Object.hasOwn(CAR_CATALOG,data[1])||
      typeof data[2]!=='string'||!events.includes(data[2] as ChallengeEvent)||!Number.isInteger(data[3])||data[3]<0||data[3]>=2400||
      typeof data[4]!=='string'||!WEATHER.includes(data[4] as WeatherPreset)||!(data[5]===null||isRecord(data[5])))return null;
    return {car:data[1] as CarClass,event:data[2] as ChallengeEvent,hour:data[3]/100,weather:data[4] as WeatherPreset,
      ...(data[5]===null?{}:{record:data[5] as number})};
  }catch(error){if(error instanceof SyntaxError||error instanceof DOMException||error instanceof TypeError)return null;throw error}
}
export function makeChallengeUrl(base:string,challenge:Challenge):string{
  const url=new URL(base);url.searchParams.set('challenge',encodeChallenge(challenge));url.hash='';return url.toString();
}
