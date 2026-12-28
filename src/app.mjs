import {World} from './world.mjs';
import {MAPS,WEAPONS,VERSION,TICK,createMatch,addPlayer,syncBots,advance,applyInput,snapshot,move,angle,clamp} from './sim.mjs';
const $=id=>document.getElementById(id),setText=(id,value)=>{const el=$(id);const v=String(value);if(el.textContent!==v)el.textContent=v},show=(id,on=true)=>$(id).classList.toggle('hidden',!on);
const get=(k,d)=>{try{return JSON.parse(localStorage.getItem('cow:'+k))??d}catch{return d}},set=(k,v)=>{try{localStorage.setItem('cow:'+k,JSON.stringify(v))}catch{}};
let prefs={quality:get('quality','auto'),sensitivity:get('sensitivity',1),reduced:get('reduced',false),sfx:get('sfx',true),invert:get('invert',false)};
let world;try{world=new World($('world'),prefs.quality)}catch(e){$('menuStatus').textContent='WebGL 2 unavailable. Enable hardware acceleration or use a supported device.';$('play').disabled=true;console.error(e)}
$('name').value=get('name','Operator-'+Math.floor(100+Math.random()*899));$('quality').value=prefs.quality;$('sensitivity').value=prefs.sensitivity;$('reduced').checked=prefs.reduced;$('sfx').checked=prefs.sfx;$('gyro').checked=prefs.invert;
let mode='online',mapName='harbor',rule='engagement',weapon='VELA',running=false,paused=false,session=0,ws=null,match=null,offlineWorker=null,me=null,players=[],id=null,voiceScope='team',seq=0,pending=[],lastTick=-1,netAt=0,ping=0,roundState=null,feed=[],lastHp=100,hitUntil=0,injuryUntil=0,predicted=null;
let inp={x:0,z:0,yaw:0,pitch:0,aim:false,fire:false,sprint:false,crouch:false,jump:false,reload:false},keys=new Set(),touch={x:0,z:0};
let audioCtx=null;function audioInit(){if(!prefs.sfx)return;try{audioCtx??=new (window.AudioContext||window.webkitAudioContext)();if(audioCtx.state==='suspended')audioCtx.resume().catch(()=>{})}catch{}}
function sound(type,vol=.25){if(!audioCtx||!prefs.sfx||audioCtx.state!=='running')return;let n=audioCtx.currentTime;if(type==='shot'){let b=audioCtx.createBuffer(1,Math.floor(audioCtx.sampleRate*.16),audioCtx.sampleRate),a=b.getChannelData(0);for(let i=0;i<a.length;i++)a[i]=(Math.random()*2-1)*Math.exp(-i/a.length*9);let s=audioCtx.createBufferSource(),filter=audioCtx.createBiquadFilter(),g=audioCtx.createGain();s.buffer=b;filter.type='lowpass';filter.frequency.value=1300+Math.random()*500;g.gain.value=vol;s.connect(filter);filter.connect(g);g.connect(audioCtx.destination);s.start(n);let o=audioCtx.createOscillator(),v=audioCtx.createGain();o.frequency.setValueAtTime(105,n);o.frequency.exponentialRampToValueAtTime(45,n+.08);v.gain.setValueAtTime(vol*.65,n);v.gain.exponentialRampToValueAtTime(.001,n+.10);o.connect(v);v.connect(audioCtx.destination);o.start();o.stop(n+.11)}else{let o=audioCtx.createOscillator(),g=audioCtx.createGain();o.type='sine';o.frequency.value=type==='hit'?880:440;g.gain.setValueAtTime(vol*.16,n);g.gain.exponentialRampToValueAtTime(.001,n+.08);o.connect(g);g.connect(audioCtx.destination);o.start();o.stop(n+.09)}}
function selected(attr,value){document.querySelectorAll('[data-'+attr+']').forEach(el=>el.classList.toggle('selected',el.dataset[attr]===value))}
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;selected('mode',mode);show('onlineFields',mode==='online')});
document.querySelectorAll('[data-map]').forEach(b=>b.onclick=()=>{mapName=b.dataset.map;selected('map',mapName);world?.build(mapName)});
document.querySelectorAll('[data-rule]').forEach(b=>b.onclick=()=>{rule=b.dataset.rule;selected('rule',rule)});
document.querySelectorAll('[data-weapon]').forEach(b=>b.onclick=()=>{weapon=b.dataset.weapon;selected('weapon',weapon);world?.buildWeapon(weapon)});
$('shareRoom').onclick=async()=>{const room=$('room').value.toUpperCase().trim();if(!/^[A-Z0-9]{4,10}$/.test(room))return;const url=new URL(location.pathname,location.origin);url.searchParams.set('room',room);url.searchParams.set('map',mapName);url.searchParams.set('rule',rule);try{if(navigator.share)await navigator.share({title:'COW Mobile',text:'Join my COW Mobile match',url:url.href});else{await navigator.clipboard.writeText(url.href);$('menuStatus').textContent='Match link copied.'}}catch{}};
$('newRoom').onclick=()=>{let chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let a=new Uint8Array(6);crypto.getRandomValues(a);$('room').value=[...a].map(n=>chars[n%chars.length]).join('')};
let urlParams=new URLSearchParams(location.search);if(/^[A-Z0-9]{4,10}$/.test(urlParams.get('room')||''))$('room').value=urlParams.get('room');if(['control','engagement'].includes(urlParams.get('rule'))){rule=urlParams.get('rule');selected('rule',rule)}if(MAPS[urlParams.get('map')]){mapName=urlParams.get('map');selected('map',mapName);world?.build(mapName)}
$('age').onchange=()=>$('accept').disabled=!$('age').checked;
$('safe').onclick=()=>{prefs.reduced=true;set('reduced',true);$('reduced').checked=true;$('safe').textContent='Reduced impact effects enabled'};
$('accept').onclick=()=>{if(!$('age').checked)return;set('ageConfirmed',true);show('warning',false);show('menu');audioInit()};
if(get('ageConfirmed',false)){show('warning',false);show('menu')}
function settings(){show('settingsPanel');document.exitPointerLock?.();inp.fire=false}
$('settings').onclick=settings;$('matchSettings').onclick=settings;
$('closeSettings').onclick=()=>{prefs={quality:$('quality').value,sensitivity:+$('sensitivity').value,reduced:$('reduced').checked,sfx:$('sfx').checked,invert:$('gyro').checked};for(let k in prefs)set(k,prefs[k]);world?.setQuality(prefs.quality);show('settingsPanel',false);audioInit()};
$('play').onclick=async()=>{if(!$('warning').classList.contains('hidden')||!world)return;audioInit();await start()};
function send(o){if(ws?.readyState===WebSocket.OPEN&&ws.bufferedAmount<128000)ws.send(JSON.stringify(o))}
function resetInput(){keys.clear();touch.x=touch.z=0;Object.assign(inp,{x:0,z:0,fire:false,aim:false,crouch:false,jump:false,reload:false,sprint:false});$('nub').style.transform='';$('aim').classList.remove('on');$('crouch').classList.remove('on')}
function startView(){running=true;paused=false;show('menu',false);show('hud');show('shade',false);show('pausePanel',false);$('location').textContent=MAPS[mapName].name.toUpperCase();$('net').textContent=mode==='online'?'CONNECTING':'OFFLINE · BOTS';$('voice').disabled=mode!=='online';$('notice').textContent='DEPLOYING';lastHp=100;feed=[];renderFeed()}
async function start(){
 stopVoice();const stamp=++session;seq=0;pending=[];lastTick=-1;netAt=performance.now();roundState=null;players=[];me=null;predicted=null;resetInput();inp.yaw=inp.pitch=0;
 let name=$('name').value.trim().slice(0,18)||'Operator';set('name',name);world.build(mapName);world.setRule(rule);world.buildWeapon(weapon);startView();setText('matchMode',rule==='control'?'SECTOR CONTROL':'TEAM ENGAGEMENT');setText('zoneStatus','');
 if(mode==='offline'){
  id='local';match=null;try{offlineWorker=new Worker('/offline.js',{type:'module'});offlineWorker.onmessage=e=>{if(session===stamp)receive(e.data)};offlineWorker.onerror=()=>{if(session===stamp)leave('Offline simulation could not start. Reload the game and try again.')};offlineWorker.postMessage({type:'start',name,map:mapName,weapon,rule});}catch{leave('Offline simulation unavailable in this browser.')}return;
 }
 match=null;const room=$('room').value.toUpperCase().trim()||'PUBLIC';if(!/^[A-Z0-9]{4,10}$/.test(room)){leave('Use a match code of 4–10 letters or numbers.');return}
 let proto=location.protocol==='https:'?'wss:':'ws:';ws=new WebSocket(proto+'//'+location.host+'/api/match?room='+encodeURIComponent(room)+'&map='+mapName+'&rule='+rule);$('net').textContent='CONNECTING · '+room;
 const timer=setTimeout(()=>{if(session===stamp&&!me)leave('Connection timed out. Try again or play offline.')},10000);
 ws.onmessage=ev=>{if(session!==stamp)return;let m;try{m=JSON.parse(ev.data)}catch{return}
  if(m.type==='hello'){id=m.id;voiceScope=m.voiceScope||'team';send({type:'join',name,weapon})}
  if(m.type==='state'){clearTimeout(timer);receive(m)}
  if(m.type==='pong')ping=Math.max(0,Math.round(performance.now()-m.at));
  if(m.type==='signal')signal(m);
  if(m.type==='ice'){iceServers=Array.isArray(m.servers)?m.servers:iceServers;iceReady=true;syncPeers();voiceMessage((voiceScope==='room'?'ROOM':'TEAM')+' VOICE · '+(iceServers.some(s=>JSON.stringify(s.urls).includes('turn:'))?'RELAY AVAILABLE':'DIRECT'))}
 };
 ws.onclose=()=>{clearTimeout(timer);if(session===stamp&&running)leave('Connection lost. Rejoin the same match code to continue.')};
 ws.onerror=()=>{$('net').textContent='NETWORK ERROR'};
}
function leave(message=''){
 session++;running=false;paused=false;stopVoice();if(offlineWorker){offlineWorker.terminate();offlineWorker=null}if(ws){ws.onmessage=ws.onclose=null;ws.close();ws=null}match=null;players=[];me=null;predicted=null;resetInput();document.exitPointerLock?.();show('hud',false);show('shade');show('menu');show('pausePanel',false);show('scorePanel',false);show('settingsPanel',false);$('menuStatus').textContent=message;$('notice').textContent='';$('play').focus();
}
function receive(s){
 if(!s||s.tick<lastTick)return;let prev=me;lastTick=s.tick;netAt=performance.now();roundState=s;players=s.players;world?.zoneState(s.zone);if(s.rule==='control')setText('zoneStatus',s.zone?.contested?'SECTOR CONTESTED':s.zone?.owner===0?'COBALT HOLDS SECTOR':s.zone?.owner===1?'EMBER HOLDS SECTOR':'SECURE THE CENTRAL SECTOR');me=players.find(p=>p.id===id);if(!me)return;
 if(!prev||prev.hp<=0&&me.hp>0||prev&&Math.hypot(prev.x-me.x,prev.z-me.z)>15){inp.yaw=me.yaw;inp.pitch=me.pitch||0;predicted={...me};pending=[];$('notice').textContent=''}
 if(mode==='online'){
  pending=pending.filter(x=>x.seq>me.seq).slice(-8);let next={...me};for(let x of pending)move(next,x,MAPS[mapName],TICK);
  if(!predicted||Math.hypot(predicted.x-next.x,predicted.z-next.z)>1.9)predicted=next;else{predicted.x+=(next.x-predicted.x)*.45;predicted.z+=(next.z-predicted.z)*.45;predicted.y=next.y;predicted.vy=next.vy}
 }else predicted={...me};
 if(lastHp>me.hp){injuryUntil=performance.now()+450;if(me.hp<=0){inp.fire=false;inp.aim=false}}lastHp=me.hp;
 for(const e of s.events||[]){world.applyEvent(e,id,prefs.reduced);if(e.type==='shot'){if(e.id===id){sound('shot',.38);if(e.hit){hitUntil=performance.now()+130;sound('hit')}}else {let d=Math.hypot(e.x-me.x,e.z-me.z);if(d<24)sound('shot',Math.max(.025,.18*(1-d/24)))}}
  if(e.type==='kill'){feed.push({text:e.by+'  ›  '+e.name,until:performance.now()+4200});if(feed.length>4)feed.shift()}
 }
 setText('s0',s.score[0]);setText('s1',s.score[1]);let time=Math.ceil(s.time);$('timer').textContent=String(Math.floor(time/60)).padStart(2,'0')+':'+String(time%60).padStart(2,'0');
 setText('hp',Math.ceil(me.hp));$('hpbar').style.width=me.hp+'%';setText('ammo',me.ammo);$('mag').textContent=' / '+WEAPONS[me.weapon].mag;$('weaponName').textContent=WEAPONS[me.weapon].name;$('reloadStatus').textContent=me.reloading>0?'RELOADING':'READY';
 $('net').textContent=mode==='online'?('ONLINE · '+$('room').value.toUpperCase()+' · '+ping+'ms · '+players.filter(p=>!p.bot).length+' LIVE'):'OFFLINE · '+players.filter(p=>p.bot).length+' BOTS';
 $('notice').textContent=s.finished>0?(s.score[0]===s.score[1]?'DRAW':s.score[me.team]>s.score[1-me.team]?'VICTORY':'ROUND LOST')+'\nNEXT ROUND '+Math.ceil(s.finished):me.hp<=0?'REDEPLOY IN '+Math.ceil(me.dead):'';
 if(!$('scorePanel').classList.contains('hidden'))renderScore();if(micStream&&iceReady)syncPeers();
}
let mapAt=0;function miniMap(now){if(now-mapAt<180||!me)return;mapAt=now;const canvas=$('minimap'),c=canvas.getContext('2d');let w=canvas.width,h=canvas.height,s=w/84;const xy=(x,z)=>[(x+42)*s,(z+42)*s];c.clearRect(0,0,w,h);c.fillStyle='#102223bc';c.fillRect(0,0,w,h);c.strokeStyle='#91a49b70';c.strokeRect(1,1,w-2,h-2);c.fillStyle='#75857f8f';for(const [x,z,a,b] of MAPS[mapName].blocks){let [u,v]=xy(x-a/2,z-b/2);c.fillRect(u,v,a*s,b*s)}if(rule==='control'){c.beginPath();c.arc(w/2,h/2,5.5*s,0,Math.PI*2);c.strokeStyle='#d5e89b';c.stroke()}for(let p of players){if(p.team!==me.team||p.hp<=0||p.id===id)continue;let [x,z]=xy(p.x,p.z);c.fillStyle='#8abcf1';c.beginPath();c.arc(x,z,2.2,0,Math.PI*2);c.fill()}let [x,z]=xy(predicted?.x??me.x,predicted?.z??me.z);c.save();c.translate(x,z);c.rotate(-inp.yaw);c.fillStyle='#d5f090';c.beginPath();c.moveTo(0,-6);c.lineTo(4,4);c.lineTo(0,2);c.lineTo(-4,4);c.closePath();c.fill();c.restore()}
let lastFeed='';function renderFeed(){let t=performance.now();feed=feed.filter(e=>e.until>t);let key=feed.map(x=>x.text+'@'+x.until).join('|');if(key===lastFeed)return;lastFeed=key;$('feed').replaceChildren(...feed.map(f=>{let d=document.createElement('div');d.textContent=f.text;return d}))}
function renderScore(){const ls=$('scoreList');ls.replaceChildren();let header=document.createElement('div');header.className='scoreRow';for(let x of ['OPERATOR','POINTS','DOWN']){let t=document.createElement('span');t.textContent=x;header.append(t)}ls.append(header);for(let p of [...players].sort((a,b)=>b.kills-a.kills)){let d=document.createElement('div');d.className='scoreRow';for(let x of [p.name+(p.id===id?' (YOU)':p.bot?' · AI':'')+' / '+(p.team?'EMB':'COB'),String(p.kills),String(p.deaths)]){let s=document.createElement('span');s.textContent=x;d.append(s)}ls.append(d)}}
function togglePause(){if(!running)return;paused=!paused;offlineWorker?.postMessage({type:'pause',value:paused});resetInput();show('pausePanel',paused);if(paused)document.exitPointerLock?.();else audioInit()}
$('pause').onclick=togglePause;$('resume').onclick=togglePause;$('leave').onclick=()=>leave();$('scoreButton').onclick=()=>{resetInput();renderScore();show('scorePanel');document.exitPointerLock?.()};$('closeScore').onclick=()=>show('scorePanel',false);
function look(dx,dy){if(!running||paused)return;let scale=.0029*prefs.sensitivity*(inp.aim?.57:1);inp.yaw=angle(inp.yaw-dx*scale);inp.pitch=clamp(inp.pitch-dy*scale*(prefs.invert?-1:1),-1.12,1.12)}
document.addEventListener('keydown',e=>{if(!running)return;if(['KeyW','KeyA','KeyS','KeyD','Space','ShiftLeft','KeyC','KeyR','Escape','Tab'].includes(e.code))e.preventDefault();if(e.code==='Escape'&&!e.repeat){togglePause();return}if(e.code==='Tab'&&!e.repeat){$('scoreButton').click();return}if(paused)return;keys.add(e.code);if(e.code==='KeyR')inp.reload=true;if(e.code==='KeyC'&&!e.repeat)inp.crouch=!inp.crouch});
document.addEventListener('keyup',e=>keys.delete(e.code));window.addEventListener('blur',resetInput);document.addEventListener('visibilitychange',()=>{if(document.hidden){resetInput();if(micStream)stopVoice()}});
$('world').addEventListener('pointerdown',e=>{if(!running||paused||e.pointerType==='touch')return;if(document.pointerLockElement!==$('world')){let p=$('world').requestPointerLock?.();p?.catch?.(()=>{});return}if(e.button===0)inp.fire=true;if(e.button===2)inp.aim=true});
document.addEventListener('pointerup',e=>{if(e.pointerType==='mouse'){if(e.button===0)inp.fire=false;if(e.button===2)inp.aim=false}});
document.addEventListener('mousemove',e=>{if(document.pointerLockElement===$('world'))look(e.movementX,e.movementY)});
document.addEventListener('contextmenu',e=>{if(running)e.preventDefault()});
let joy=null;const joyEl=$('joystick');function joystick(e){const r=joyEl.getBoundingClientRect(),dx=e.clientX-r.left-r.width/2,dy=e.clientY-r.top-r.height/2,l=Math.max(r.width*.37,Math.hypot(dx,dy));touch.x=dx/l;touch.z=-dy/l;$('nub').style.transform='translate('+touch.x*31+'px,'+(-touch.z*31)+'px)'}
joyEl.onpointerdown=e=>{e.preventDefault();joy=e.pointerId;joyEl.setPointerCapture(joy);joystick(e)};joyEl.onpointermove=e=>{if(e.pointerId===joy)joystick(e)};function releaseJoy(e){if(e.pointerId===joy){joy=null;touch.x=touch.z=0;$('nub').style.transform=''}}joyEl.onpointerup=joyEl.onpointercancel=joyEl.onlostpointercapture=releaseJoy;
function dragTarget(el,fire=false){let pointer=null,x=0,y=0;el.onpointerdown=e=>{e.preventDefault();if(pointer!==null)return;pointer=e.pointerId;x=e.clientX;y=e.clientY;el.setPointerCapture(pointer);if(fire)inp.fire=true};el.onpointermove=e=>{if(e.pointerId!==pointer)return;look(e.clientX-x,e.clientY-y);x=e.clientX;y=e.clientY};el.onpointerup=el.onpointercancel=el.onlostpointercapture=e=>{if(e.pointerId===pointer){pointer=null;if(fire)inp.fire=false}}}
dragTarget($('look'));dragTarget($('fire'),true);$('aim').onclick=()=>{inp.aim=!inp.aim;$('aim').classList.toggle('on',inp.aim)};$('crouch').onclick=()=>{inp.crouch=!inp.crouch;$('crouch').classList.toggle('on',inp.crouch)};$('reload').onclick=()=>inp.reload=true;$('jump').onpointerdown=()=>inp.jump=true;$('jump').onpointerup=$('jump').onpointercancel=()=>inp.jump=false;
function currentInput(){let x=touch.x+(keys.has('KeyD')?1:0)-(keys.has('KeyA')?1:0),z=touch.z+(keys.has('KeyW')?1:0)-(keys.has('KeyS')?1:0);let l=Math.max(1,Math.hypot(x,z));inp.x=x/l;inp.z=z/l;inp.sprint=(keys.has('ShiftLeft')||Math.hypot(touch.x,touch.z)>.92)&&inp.z>.35&&!inp.aim;let active=running&&!paused&&$('settingsPanel').classList.contains('hidden')&&$('scorePanel').classList.contains('hidden');return {...inp,x:active?inp.x:0,z:active?inp.z:0,fire:active&&inp.fire,jump:active&&(inp.jump||keys.has('Space')),seq:++seq}}
let accumulator=0,last=performance.now(),frames=0,fpsAt=last,pingAt=last,lastRender=0,renderInjury=0;
function frame(now){requestAnimationFrame(frame);let dt=Math.min(.10,(now-last)/1000);last=now;frames++;
 if(now-fpsAt>=1000){let fps=Math.round(frames*1000/(now-fpsAt));$('perf').textContent=fps+' FPS';if(running)world?.adapt(fps);frames=0;fpsAt=now}
 if(running){accumulator+=dt;while(accumulator>=TICK){accumulator-=TICK;let i=currentInput();if(mode==='offline'&&offlineWorker){offlineWorker.postMessage({type:'input',...i})}else if(ws&&me){pending.push(i);if(pending.length>15)pending.shift();send({type:'input',...i})}inp.reload=false}
  if(mode==='online'&&now-pingAt>2500){pingAt=now;send({type:'ping',at:now});if(me&&now-netAt>12000)leave('The match stopped responding. Please reconnect.')}
  if(me&&predicted&&me.hp>0&&!paused)move(predicted,inp,MAPS[mapName],dt);
  $('hitmark').style.opacity=now<hitUntil?'1':'0';$('injury').style.opacity=prefs.reduced?'0':now<injuryUntil?String((injuryUntil-now)/450*.6):me&&me.hp<35?'.16':'0';
  renderFeed();miniMap(now);
 }else accumulator=0;
 if(world&&(running||now-lastRender>=42)){lastRender=now;let view=predicted&&me?{...me,x:predicted.x,z:predicted.z,y:predicted.y}:me;world.draw(dt,view,players,inp,running,prefs.reduced)}
}
requestAnimationFrame(frame);
// Opt-in, same-team WebRTC. No recording or upload of microphone audio to our application server.
let micStream=null,voicePending=false,iceReady=false,iceServers=[{urls:'stun:stun.cloudflare.com:3478'}],peers=new Map(),iceTimer=null,voiceEpoch=0;
function voiceMessage(text){$('voiceStatus').textContent=text}
$('voice').onclick=async()=>{if(!running||mode!=='online'||!me)return;if(micStream||voicePending){stopVoice();return}if(!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection){voiceMessage('VOICE UNAVAILABLE IN THIS BROWSER');return}
 voicePending=true;let epoch=++voiceEpoch;voiceMessage('REQUESTING MICROPHONE');
 try{let stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});if(epoch!==voiceEpoch||!running){stream.getTracks().forEach(t=>t.stop());return}micStream=stream;voicePending=false;iceReady=false;$('voice').textContent='MIC ON';$('voice').classList.add('on');send({type:'voice',enabled:true});send({type:'ice'});iceTimer=setTimeout(()=>{if(micStream&&!iceReady){iceReady=true;syncPeers();voiceMessage('TEAM VOICE · DIRECT')}},2500);
 }catch(e){voicePending=false;voiceMessage('MICROPHONE NOT GRANTED');console.warn(e)}};
function stopVoice(){voiceEpoch++;voicePending=false;clearTimeout(iceTimer);if(micStream)micStream.getTracks().forEach(t=>t.stop());micStream=null;iceReady=false;send({type:'voice',enabled:false});for(let p of [...peers.keys()])dropPeer(p);$('voice').classList.remove('on');$('voice').textContent='MIC OFF';voiceMessage('')}
function dropPeer(pid){let p=peers.get(pid);if(!p)return;peers.delete(pid);p.pc.close();p.audio.srcObject=null;p.audio.remove()}
function getPeer(pid){
 if(peers.has(pid))return peers.get(pid);if(!micStream||!iceReady)return null;let pc=new RTCPeerConnection({iceServers,iceCandidatePoolSize:1}),audio=document.createElement('audio');audio.autoplay=true;audio.playsInline=true;audio.hidden=true;document.body.append(audio);let p={pc,audio,queue:[],offered:false};peers.set(pid,p);
 for(let track of micStream.getAudioTracks())pc.addTrack(track,micStream);
 pc.onicecandidate=e=>{if(e.candidate)send({type:'signal',to:pid,payload:{candidate:e.candidate.toJSON()}})};
 pc.ontrack=e=>{audio.srcObject=e.streams[0]||new MediaStream([e.track]);audio.play().catch(()=>voiceMessage('TAP MIC TO RECONNECT AUDIO'))};
 pc.onconnectionstatechange=()=>{if(pc.connectionState==='connected')voiceMessage('VOICE CONNECTED');else if(pc.connectionState==='failed')voiceMessage('VOICE NETWORK BLOCKED · RETRY MIC')};
 return p;
}
async function offer(pid,p){if(p.offered)return;p.offered=true;try{await p.pc.setLocalDescription(await p.pc.createOffer());send({type:'signal',to:pid,payload:{description:p.pc.localDescription.toJSON()}})}catch(e){dropPeer(pid)}}
function syncPeers(){if(!me||!micStream||!iceReady)return;let active=new Set(players.filter(p=>p.id!==id&&!p.bot&&p.voice&&(voiceScope==='room'||p.team===me.team)).map(p=>p.id));for(let pid of [...peers.keys()])if(!active.has(pid))dropPeer(pid);for(let pid of active){let p=getPeer(pid);if(p&&id<pid)offer(pid,p)}}
async function signal(m){if(!micStream)return;if(!iceReady){setTimeout(()=>signal(m),150);return}let p=getPeer(m.from);if(!p)return;try{if(m.payload.description){let d=m.payload.description;if(d.type==='offer'&&p.pc.signalingState!=='stable')return;await p.pc.setRemoteDescription(d);for(let c of p.queue)await p.pc.addIceCandidate(c);p.queue=[];if(d.type==='offer'){await p.pc.setLocalDescription(await p.pc.createAnswer());send({type:'signal',to:m.from,payload:{description:p.pc.localDescription.toJSON()}})}}else if(m.payload.candidate){if(p.pc.remoteDescription)await p.pc.addIceCandidate(m.payload.candidate);else p.queue.push(m.payload.candidate)}}catch(e){console.warn('Voice signal error',e)}}
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
