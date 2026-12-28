export const VERSION='0.1.2';
export const TICK=1/20, LIMIT=41, RADIUS=.39, ROUND=240;
export const WEAPONS={
  VELA:{name:'VELA / R4',damage:24,delay:.125,mag:30,reload:2.15,range:78,spread:.022},
  ARK:{name:'ARK / C9',damage:19,delay:.09,mag:36,reload:1.7,range:55,spread:.033},
  TERN:{name:'TERN / M7',damage:42,delay:.32,mag:12,reload:2.5,range:95,spread:.012}
};
export const MAPS={
  harbor:{name:'Harbor Nine',description:'Rain-washed freight terminal',theme:'rain',blocks:[
    [-17,-17,12,9,4.6,'warehouse'],[17,18,12,9,5,'warehouse'],[-21,15,9,17,5,'warehouse'],[21,-15,9,18,5,'warehouse'],
    [-8,-6,3.5,15,3.1,'container'],[9,7,3.5,15,3.1,'container'],[2,-16,13,3.5,3.2,'container'],[-2,16,13,3.5,3.2,'container'],
    [-27,-2,7,3.3,2.8,'container'],[27,3,7,3.3,2.8,'container'],[-13,3,3,3,1.2,'crate'],[13,-3,3,3,1.2,'crate'],
    [-4,3,3,3,1.1,'barrier'],[4,-3,3,3,1.1,'barrier'],[-5,-28,11,1.1,2.3,'wall'],[5,28,11,1.1,2.3,'wall'],
    [-30,-28,5,9,3.5,'container'],[30,28,5,9,3.5,'container']]},
  meridian:{name:'White Meridian',description:'Mountain communications depot',theme:'snow',blocks:[
    [-17,-17,12,9,4.8,'warehouse'],[17,18,12,9,4.8,'warehouse'],[-20,17,8,16,4.5,'warehouse'],[20,-17,8,16,4.5,'warehouse'],
    [-9,-6,3.5,15,2.8,'wall'],[9,7,3.5,15,2.8,'wall'],[0,-16,12,4,3.2,'container'],[0,16,12,4,3.2,'container'],
    [-29,0,7,4,2.8,'container'],[29,0,7,4,2.8,'container'],[-13,3,3,3,1.3,'crate'],[13,-3,3,3,1.3,'crate'],
    [-4,3,3,3,1.1,'barrier'],[4,-3,3,3,1.1,'barrier'],[-6,-28,12,1,2,'wall'],[6,28,12,1,2,'wall']]}
};
export const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export const angle=(a)=>Math.atan2(Math.sin(a),Math.cos(a));
const finite=(x,d=0)=>typeof x==='number'&&Number.isFinite(x)?x:d;
export function sanitizeInput(v={}){
  let x=clamp(finite(v.x),-1,1),z=clamp(finite(v.z),-1,1);
  const l=Math.max(1,Math.hypot(x,z));return {x:x/l,z:z/l,yaw:angle(finite(v.yaw)),pitch:clamp(finite(v.pitch),-1.15,1.15),fire:v.fire===true,aim:v.aim===true,sprint:v.sprint===true,crouch:v.crouch===true,jump:v.jump===true,reload:v.reload===true,seq:Math.floor(clamp(finite(v.seq),0,1e9))};
}
export function blocked(x,z,map,r=RADIUS){
  if(Math.abs(x)>LIMIT-r||Math.abs(z)>LIMIT-r)return true;
  return map.blocks.some(([bx,bz,w,d])=>Math.abs(x-bx)<w/2+r&&Math.abs(z-bz)<d/2+r);
}
export function move(p,input,map,dt){
 const speed=input.crouch?2.2:input.aim?2.65:input.sprint?6.3:4.25;
 let dx=(input.x*Math.cos(input.yaw)-input.z*Math.sin(input.yaw))*speed*dt,
 dz=(-input.x*Math.sin(input.yaw)-input.z*Math.cos(input.yaw))*speed*dt;
 if(!blocked(p.x+dx,p.z,map))p.x+=dx;
 if(!blocked(p.x,p.z+dz,map))p.z+=dz;
 p.yaw=input.yaw;p.pitch=input.pitch;
 p.y=p.y||0;p.vy=p.vy||0;
 if(input.jump&&!p.jumpHeld&&p.y<=.001&&!input.crouch)p.vy=4.05;
 p.jumpHeld=input.jump;
 if(p.y>0||p.vy>0){p.vy-=9.8*dt;p.y+=p.vy*dt;if(p.y<=0){p.y=0;p.vy=0}}p.crouch=input.crouch;p.aim=input.aim;p.sprint=input.sprint;
}
function rayBox(x,z,dx,dz,b){
 let [bx,bz,w,d]=b;let t0=0,t1=1e9;
 for(const [o,v,min,max] of [[x,dx,bx-w/2,bx+w/2],[z,dz,bz-d/2,bz+d/2]]){
  if(Math.abs(v)<1e-8){if(o<min||o>max)return Infinity;continue}
  let a=(min-o)/v,c=(max-o)/v;if(a>c)[a,c]=[c,a];t0=Math.max(t0,a);t1=Math.min(t1,c);if(t1<t0)return Infinity;
 }
 return t0;
}
export function wallDistance(x,z,dx,dz,map){return Math.min(...map.blocks.map(b=>rayBox(x,z,dx,dz,b)),95)}
export function lineOfSight(a,b,map){let dx=b.x-a.x,dz=b.z-a.z,l=Math.hypot(dx,dz);return l>0&&wallDistance(a.x,a.z,dx/l,dz/l,map)>l-.25}
const spawns=[[[ -25,32],[-12,32],[0,34],[12,32],[28,32]],[[25,-32],[12,-32],[0,-34],[-12,-32],[-28,-32]]];
export function createMatch(mapName='harbor',mode='team',bots=4,rule='engagement'){
 return {mapName:MAPS[mapName]?mapName:'harbor',mode,rule:rule==='control'?'control':'engagement',zone:{owner:-1,contested:false},botCount:bots,players:new Map(),time:ROUND,score:[0,0],events:[],round:1,tick:0,finished:0};
}
export function addPlayer(m,id,name,weapon='VELA',bot=false){
 const team=m.mode==='solo'? (bot?1:0):[...m.players.values()].filter(p=>p.team===0).length<=[...m.players.values()].filter(p=>p.team===1).length?0:1;
 const p={id,name:String(name).slice(0,18),team,weapon:WEAPONS[weapon]?weapon:'VELA',bot,kills:0,deaths:0,voice:false,input:sanitizeInput(),seq:0,lastInput:0,ai:Math.random(),wander:Math.random()*Math.PI*2,think:0};
 m.players.set(id,p);respawn(m,p);return p;
}
function respawn(m,p){
 const map=MAPS[m.mapName];let best=spawns[p.team][0],score=-1;
 for(const s of spawns[p.team]){const distances=[...m.players.values()].filter(q=>q.id!==p.id&&q.hp>0).map(q=>Math.hypot(q.x-s[0],q.z-s[1]));let n=Math.min(100,...distances)+Math.random()*2;if(n>score&&!blocked(...s,map)){score=n;best=s}}
 Object.assign(p,{x:best[0],z:best[1],yaw:p.team?Math.PI:0,pitch:0,y:0,vy:0,jumpHeld:false,hp:100,ammo:WEAPONS[p.weapon].mag,cooldown:.4,reloading:0,dead:0,protect:1.5,crouch:false,aim:false,sprint:false,input:sanitizeInput({yaw:p.team?Math.PI:0}),lastInput:m.tick});
}
export function syncBots(m){
 const humans=[...m.players.values()].filter(p=>!p.bot).length;
 const desired=m.mode==='solo'?m.botCount:Math.max(0,m.botCount-humans+1);
 let bots=[...m.players.values()].filter(p=>p.bot);
 while(bots.length>desired){m.players.delete(bots.pop().id)}
 const names=['Kestrel','Morrow','Vale','Rook','Mica','Aster','Lynx','Voss'];
 while(bots.length<desired){let id='b'+Array.from({length:8},()=>Math.random().toString(36)[2]).join('');bots.push(addPlayer(m,id,names[bots.length%names.length],['VELA','ARK','TERN'][bots.length%3],true))}
}
function botInput(m,p,map,dt){
 const foes=[...m.players.values()].filter(q=>q.team!==p.team&&q.hp>0);
 let target=foes.sort((a,b)=>Math.hypot(a.x-p.x,a.z-p.z)-Math.hypot(b.x-p.x,b.z-p.z))[0];
 if(!target)return sanitizeInput({yaw:p.yaw});
 let dx=target.x-p.x,dz=target.z-p.z,d=Math.hypot(dx,dz),wanted=Math.atan2(-dx,-dz);
 const visible=d<36&&lineOfSight(p,target,map);
 const error=visible?Math.sin(m.tick*.065+p.ai*11)*(.085+p.ai*.06):0;
 p.think-=dt;if(p.think<=0){p.think=.4+p.ai*.7;if(!visible){p.wander=wanted+(Math.random()-.5)*1.8}else{p.wander=wanted}}
 if(m.rule==='control'&&!visible&&Math.hypot(p.x,p.z)>5){p.wander=Math.atan2(p.x,p.z);}
 let desired=visible?wanted+error:p.wander;
 if(!visible&&blocked(p.x-Math.sin(desired)*1.1,p.z-Math.cos(desired)*1.1,map))desired=p.yaw+(p.ai>.5?1:-1)*1.4;
 const yaw=angle(p.yaw+clamp(angle(desired-p.yaw),-dt*1.75,dt*1.75));
 const fire=visible&&d<30&&Math.abs(angle(wanted-yaw))<.13&&Math.sin(m.tick*.12+p.ai*9)>.1;
 return sanitizeInput({yaw,z:visible&&d<12?-.1:1,x:visible?Math.sin(m.tick*.037+p.ai*5)*.45:0,aim:visible,fire,reload:p.ammo===0});
}
function shoot(m,p,map){
 const w=WEAPONS[p.weapon];p.ammo--;p.cooldown=w.delay;
 let yaw=p.yaw+(Math.random()-.5)*w.spread*(p.aim?.6:2),dx=-Math.sin(yaw),dz=-Math.cos(yaw),max=Math.min(w.range,wallDistance(p.x,p.z,dx,dz,map));
 let victim=null,nearest=max;
 for(const q of m.players.values()){
  if(q.id===p.id||q.team===p.team||q.hp<=0||q.protect>0)continue;
  let x=q.x-p.x,z=q.z-p.z,t=x*dx+z*dz,perp=Math.abs(x*dz-z*dx);if(t<0||t>nearest||perp>.60)continue;
  const height=1.58+(p.y||0)-(p.crouch?.35:0)+Math.tan(p.pitch)*t-(q.y||0);
  if(height<.15||height>(q.crouch?1.35:2.0))continue;
  nearest=t;victim=q;
 }
 const e={type:'shot',id:p.id,x:p.x,z:p.z,yaw,pitch:p.pitch,distance:nearest,hit:victim?.id||null};m.events.push(e);
 if(victim){let damage=w.damage*(p.bot?.70:1)*(nearest>35?.8:1);victim.hp=Math.max(0,victim.hp-damage);
  if(victim.hp===0){victim.dead=3.5;victim.deaths++;p.kills++;if(m.rule==='engagement')m.score[p.team]++;m.events.push({type:'kill',id:p.id,target:victim.id,by:p.name,name:victim.name,team:p.team})}}
}
export function advance(m,dt=TICK){
 const map=MAPS[m.mapName];m.tick++;m.events=[];
 if(m.finished>0){m.finished-=dt;if(m.finished<=0){m.round++;m.time=ROUND;m.score=[0,0];for(const p of m.players.values()){p.kills=0;p.deaths=0;respawn(m,p)}}return}
 m.time=Math.max(0,m.time-dt);
 if(m.time===0||Math.max(...m.score)>=(m.rule==='control'?60:30)){m.finished=8;m.events.push({type:'finish',winner:m.score[0]===m.score[1]?-1:m.score[0]>m.score[1]?0:1});return}
 if(m.rule==='control'&&m.tick%20===0){let held=[0,0];for(let p of m.players.values())if(p.hp>0&&Math.hypot(p.x,p.z)<5.5)held[p.team]++;m.zone.contested=held[0]>0&&held[1]>0;m.zone.owner=m.zone.contested||!held.some(Boolean)?-1:held[0]>0?0:1;if(m.zone.owner>=0)m.score[m.zone.owner]++}
 for(const p of m.players.values()){
  if(p.hp<=0){p.dead-=dt;if(p.dead<=0)respawn(m,p);continue}
  p.protect=Math.max(0,p.protect-dt);p.cooldown=Math.max(0,p.cooldown-dt);
  if(p.reloading>0){p.reloading-=dt;if(p.reloading<=0){p.reloading=0;p.ammo=WEAPONS[p.weapon].mag}}
  let i=p.bot?botInput(m,p,map,dt):m.tick-p.lastInput>10?sanitizeInput({yaw:p.yaw,pitch:p.pitch}):p.input;
  move(p,i,map,dt);
  if((i.reload||p.ammo===0)&&p.ammo<WEAPONS[p.weapon].mag&&!p.reloading)p.reloading=WEAPONS[p.weapon].reload;
  if(i.fire&&p.ammo>0&&p.cooldown===0&&p.reloading===0){shoot(m,p,map)}
 }
}
export function applyInput(m,p,v){let i=sanitizeInput(v);if(i.seq<=p.seq)return false;p.seq=i.seq;p.input=i;p.lastInput=m.tick;return true}
export function snapshot(m){return {type:'state',tick:m.tick,time:m.time,score:m.score,zone:m.zone,rule:m.rule,round:m.round,finished:m.finished,events:m.events,players:[...m.players.values()].map(({id,name,x,z,y,vy,yaw,pitch,hp,ammo,kills,deaths,team,bot,dead,protect,reloading,crouch,aim,sprint,voice,weapon,seq})=>({id,name,x,z,y,vy,yaw,pitch,hp,ammo,kills,deaths,team,bot,dead,protect,reloading,crouch,aim,sprint,voice,weapon,seq}))}}
