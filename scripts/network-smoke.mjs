const base=process.argv[2]||'https://cow-mobile.tituspainework.workers.dev';
const room='T'+Math.random().toString(36).slice(2,8).toUpperCase();
console.log('testing',base,room);
const health=await fetch(base+'/api/health');console.log('health',health.status,await health.text());
const url=base.replace(/^http/,'ws')+'/api/match?room='+room+'&map=harbor';
const clients=[];const timer=setTimeout(()=>{console.error('Network smoke timed out');for(let c of clients)c.sock.close();process.exit(1)},20000);
function client(name){return new Promise((resolve,reject)=>{const sock=new WebSocket(url),c={sock,id:null,state:null,ice:null,signal:null};clients.push(c);sock.addEventListener('message',e=>{let m=JSON.parse(e.data);if(m.type==='hello'){c.id=m.id;sock.send(JSON.stringify({type:'join',name,weapon:'VELA'}))}if(m.type==='state'){c.state=m;if(m.players.some(p=>p.id===c.id))resolve(c)}if(m.type==='ice')c.ice=m.servers;if(m.type==='signal')c.signal=m});sock.addEventListener('error',e=>reject(new Error('WebSocket connection failed')));})}
const sleep=n=>new Promise(r=>setTimeout(r,n));
try{
 const a=await client('Smoke A'),b=await client('Smoke B');await sleep(600);
 if(!a.state.players.some(p=>p.id===b.id)||!b.state.players.some(p=>p.id===a.id))throw Error('Shared snapshot missing');
 console.log('shared room verified',a.state.players.filter(p=>!p.bot).length,b.state.players.filter(p=>!p.bot).length);
 let start=a.state.players.find(p=>p.id===a.id);
 for(let seq=1;seq<=20;seq++){a.sock.send(JSON.stringify({type:'input',seq,x:0,z:1,yaw:start.yaw,pitch:0,fire:true}));await sleep(50)}
 let end=a.state.players.find(p=>p.id===a.id);console.log('server movement',Math.hypot(end.x-start.x,end.z-start.z).toFixed(2),'ammo',start.ammo,'->',end.ammo);if(end.ammo>=start.ammo)throw Error('No authoritative firing');
 a.sock.send(JSON.stringify({type:'voice',enabled:true}));b.sock.send(JSON.stringify({type:'voice',enabled:true}));a.sock.send(JSON.stringify({type:'ice'}));b.sock.send(JSON.stringify({type:'ice'}));
 for(let i=0;i<45&&(!a.ice||!b.ice);i++)await sleep(200);
 let types=s=>(s||[]).flatMap(e=>Array.isArray(e.urls)?e.urls:[e.urls]).filter(Boolean).map(x=>x.split(':')[0]);
 console.log('ICE server types',types(a.ice),types(b.ice));if(!types(a.ice).some(x=>x==='turn'||x==='turns'))throw Error('No TURN credentials');
 a.sock.send(JSON.stringify({type:'signal',to:b.id,payload:{candidate:{candidate:'fixture candidate',sdpMid:'0',sdpMLineIndex:0}}}));await sleep(500);
 if(b.signal?.from!==a.id)throw Error('Signal relay missing');console.log('TURN credentials and match-only signaling verified; actual media not tested.');
}finally{clearTimeout(timer);for(let c of clients)c.sock.close()}
