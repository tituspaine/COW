import {DurableObject} from 'cloudflare:workers';
import {VERSION,MAPS,TICK,createMatch,addPlayer,applyInput,advance,snapshot,syncBots} from './sim.mjs';
const json=(o,status=200)=>Response.json(o,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const sameOrigin=r=>!r.headers.get('Origin')||r.headers.get('Origin')===new URL(r.url).origin;
export default {async fetch(r,env){
 let u=new URL(r.url);
 if(u.pathname==='/api/health')return json({ok:true,version:VERSION,name:'COW Mobile',transport:'authoritative websocket',voice:!!env.TURN_TOKEN?'relay available':'direct WebRTC'});
 if(u.pathname==='/api/match'){
  if(r.method!=='GET'||r.headers.get('Upgrade')?.toLowerCase()!=='websocket')return json({error:'WebSocket required'},426);
  if(!sameOrigin(r))return json({error:'Origin refused'},403);
  let room=u.searchParams.get('room')||'PUBLIC',map=u.searchParams.get('map')||'harbor',rule=u.searchParams.get('rule')||'engagement';
  if(env.JOIN_LIMIT){const check=await env.JOIN_LIMIT.limit({key:r.headers.get('CF-Connecting-IP')||'unknown'});if(!check.success)return json({error:'Connection limit. Try again in a minute.'},429)}
  if(!/^[A-Z0-9]{4,10}$/.test(room)||!MAPS[map]||!['engagement','control'].includes(rule))return json({error:'Invalid room'},400);
  return env.MATCH.getByName(room+':'+map+':'+rule).fetch(r);
 }
 let res=await env.ASSETS.fetch(r);
 let headers=new Headers(res.headers);headers.set('x-content-type-options','nosniff');headers.set('referrer-policy','no-referrer');headers.set('permissions-policy','microphone=(self), camera=(), geolocation=()');headers.set('content-security-policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' wss:; media-src 'self' blob:; worker-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
 return new Response(res.body,{status:res.status,headers});
}};
export class MatchRoom extends DurableObject{
 constructor(ctx,env){super(ctx,env);this.connections=new Map();this.match=null;this.timer=null}
 async fetch(r){
  let url=new URL(r.url);if(this.connections.size>=10)return json({error:'Match full'},503);
  if(!this.match){this.match=createMatch(url.searchParams.get('map'),'team',5,url.searchParams.get('rule')||'engagement');this.match.voiceScope=url.searchParams.get('room')==='PUBLIC'?'team':'room'}
  const id=crypto.randomUUID(),pair=new WebSocketPair(),[client,server]=Object.values(pair);
  server.accept();const peer={id,server,joined:false,tokens:90,stamp:Date.now(),last:Date.now(),iceAt:0,signals:0};
  this.connections.set(id,peer);
  server.addEventListener('message',e=>this.message(peer,e.data));
  server.addEventListener('close',()=>this.remove(peer));server.addEventListener('error',()=>this.remove(peer));
  this.send(peer,{type:'hello',id,version:VERSION,map:this.match.mapName,voiceScope:this.match.voiceScope});
  if(!this.timer)this.timer=setInterval(()=>this.step(),TICK*1000);
  return new Response(null,{status:101,webSocket:client});
 }
 send(peer,data){try{peer.server.send(typeof data==='string'?data:JSON.stringify(data))}catch{this.remove(peer)}}
 remove(peer){if(!this.connections.delete(peer.id))return;try{peer.server.close()}catch{};this.match?.players.delete(peer.id);if(this.connections.size===0){clearInterval(this.timer);this.timer=null;this.match=null}}
 async message(peer,data){
  if(typeof data!=='string'||data.length>12000){peer.server.close(1009,'Message too large');return}
  let now=Date.now();peer.tokens=Math.min(90,peer.tokens+(now-peer.stamp)*.04);peer.stamp=now;if(--peer.tokens<0){peer.server.close(1008,'Rate limit');return}
  let x;try{x=JSON.parse(data)}catch{return}if(!x||typeof x!=='object')return;peer.last=now;
  if(x.type==='join'&&!peer.joined){
   peer.joined=true;const name=String(x.name||'Operator').replace(/[^\p{L}\p{N} _.-]/gu,'').trim().slice(0,18)||'Operator';
   addPlayer(this.match,peer.id,name,x.weapon);syncBots(this.match);this.send(peer,{type:'welcome',id:peer.id,room: this.match.mapName});return
  }
  if(!peer.joined)return;let p=this.match.players.get(peer.id);if(!p)return;
  if(x.type==='input'){applyInput(this.match,p,x);return}
  if(x.type==='ping'){this.send(peer,{type:'pong',at:x.at});return}
  if(x.type==='voice'){p.voice=x.enabled===true;return}
  if(x.type==='signal'&&p.voice){
   const t=this.connections.get(x.to),other=this.match.players.get(x.to);
   if(t?.joined&&other?.voice&&(this.match.voiceScope==='room'||other.team===p.team)&&typeof x.payload==='object'&&x.payload!==null&&JSON.stringify(x.payload).length<10500)this.send(t,{type:'signal',from:peer.id,payload:x.payload});return
  }
  if(x.type==='ice'&&p.voice){
   if(peer.iceAt&&now-peer.iceAt<120000){if(peer.iceServers)this.send(peer,{type:'ice',servers:peer.iceServers});return}
   peer.iceAt=now;
   let servers=[{urls:'stun:stun.cloudflare.com:3478'}];
   if(this.env.TURN_KEY&&this.env.TURN_TOKEN)try{
    let res=await fetch('https://rtc.live.cloudflare.com/v1/turn/keys/'+this.env.TURN_KEY+'/credentials/generate',{method:'POST',headers:{Authorization:'Bearer '+this.env.TURN_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({ttl:900})});
    if(res.ok){let v=await res.json();servers=Array.isArray(v.iceServers)?v.iceServers:[v.iceServers];servers=servers.filter(Boolean)}
   }catch{}
   peer.iceServers=servers;this.send(peer,{type:'ice',servers});return
  }
 }
 step(){
  if(!this.match)return;for(const p of [...this.connections.values()])if(Date.now()-p.last>45000||(!p.joined&&Date.now()-p.last>8000)){try{p.server.close(1001,'Idle')}catch{}this.remove(p)}
  if(!this.match)return;
  if(this.match.tick%40===0)syncBots(this.match);
  advance(this.match);let data=JSON.stringify(snapshot(this.match));
  for(const p of this.connections.values())if(p.joined)this.send(p,data)
 }
}
