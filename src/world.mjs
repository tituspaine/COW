import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {MAPS,WEAPONS,angle} from './sim.mjs';
const V=T.Vector3, C=T.Color;
const random=(seed=10)=>()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296};
function texture(kind,repeat=1,snow=false){
 const can=document.createElement('canvas');can.width=can.height=256;let ctx=can.getContext('2d'),rn=random(kind.length*733),im=ctx.createImageData(256,256);
 const base=kind==='ground'?(snow?[113,127,134]:[61,67,67]):kind==='concrete'?[126,133,132]:kind==='wood'?[104,80,49]:[105,111,106];
 for(let y=0;y<256;y++)for(let x=0;x<256;x++){let i=(y*256+x)*4;let noise=(rn()-.5)*20+Math.sin(x*.11)*4+Math.sin(y*.23)*3+Math.sin(x*.033+y*.05)*8;for(let j=0;j<3;j++)im.data[i+j]=base[j]+noise;im.data[i+3]=255}ctx.putImageData(im,0,0);
 if(kind==='ground'){for(let i=0;i<250;i++){ctx.fillStyle=rn()>.5?'#ffffff10':'#04090b40';let x=rn()*256,y=rn()*256;ctx.fillRect(x,y,1+rn()*3,1+rn()*2)}ctx.strokeStyle='#0c141538';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(0,90);ctx.lineTo(81,102);ctx.lineTo(150,90);ctx.lineTo(256,120);ctx.stroke()}
 if(kind==='concrete'){for(let i=0;i<24;i++){let x=rn()*256;let grad=ctx.createLinearGradient(x,0,x,256);grad.addColorStop(0,'#111e251c');grad.addColorStop(1,'#111e2500');ctx.fillStyle=grad;ctx.fillRect(x,0,1+rn()*7,256)}}
 if(kind==='metal'){for(let x=0;x<256;x+=32){ctx.fillStyle='#1c212330';ctx.fillRect(x,0,5,256);ctx.fillStyle='#c8d1cd45';ctx.fillRect(x+5,0,2,256)}}
 if(kind==='concrete'||kind==='wood'){ctx.strokeStyle='#222a2b40';for(let i=0;i<20;i++){let x=rn()*256,y=rn()*256;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+rn()*46,y+rn()*8);ctx.stroke()}}
 const tx=new T.CanvasTexture(can);tx.wrapS=tx.wrapT=T.RepeatWrapping;tx.repeat.set(repeat,repeat);tx.colorSpace=T.SRGBColorSpace;tx.anisotropy=4;return tx;
}
const mat=(color,roughness=.85,metalness=0,props={})=>new T.MeshStandardMaterial({color,roughness,metalness,...props});
const unit=new T.BoxGeometry(1,1,1);
function box(parent,material,x,y,z,w,h,d,rot=0,shadow=true){const m=new T.Mesh(unit,material);m.position.set(x,y,z);m.scale.set(w,h,d);m.rotation.y=rot;m.castShadow=shadow;m.receiveShadow=true;parent.add(m);return m}
function cylinder(parent,material,x,y,z,r,h,r2=r,rot=0){let m=new T.Mesh(new T.CylinderGeometry(r2,r,h,8),material);m.position.set(x,y,z);m.rotation.x=rot;m.castShadow=true;m.receiveShadow=true;parent.add(m);return m}
function ball(parent,material,x,y,z,r,scale=[1,1,1]){let o=new T.Mesh(new T.SphereGeometry(r,10,7),material);o.position.set(x,y,z);o.scale.set(...scale);o.castShadow=true;parent.add(o);return o}
function batch(parent,scene){
 const groups=new Map();parent.updateMatrixWorld(true);
 parent.traverse(o=>{if(!o.isMesh)return;let key=o.material.uuid+':'+o.castShadow;let g=groups.get(key);if(!g){g={material:o.material,cast:o.castShadow,geometries:[]};groups.set(key,g)}let geo=o.geometry.clone();geo.applyMatrix4(o.matrixWorld);g.geometries.push(geo)});
 for(const {material,cast,geometries} of groups.values()){
  const geo=mergeGeometries(geometries,false);geometries.forEach(g=>g.dispose());if(!geo)continue;let mesh=new T.Mesh(geo,material);mesh.castShadow=cast;mesh.receiveShadow=true;scene.add(mesh)}
}
export class World{
 constructor(canvas,quality='auto'){
  this.renderer=new T.WebGLRenderer({canvas,antialias:false,powerPreference:'high-performance',alpha:false});
  this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.4));this.renderer.setSize(innerWidth,innerHeight);this.renderer.outputColorSpace=T.SRGBColorSpace;this.renderer.toneMapping=T.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.16;this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=T.PCFShadowMap;this.renderer.shadowMap.autoUpdate=false;this.renderer.shadowMap.needsUpdate=true;
  this.camera=new T.PerspectiveCamera(74,innerWidth/innerHeight,.07,170);this.camera.rotation.order='YXZ';this.weaponScene=new T.Scene();this.weaponCamera=new T.PerspectiveCamera(62,innerWidth/innerHeight,.02,10);this.weaponScene.add(new T.HemisphereLight(0xcfe7f2,0x58554d,2.4));let wl=new T.DirectionalLight(0xf4ebd8,2);wl.position.set(-1,4,2);this.weaponScene.add(wl);
  this.actors=new Map();this.effects=[];this.quality=quality;this.fastMaterials=false;this.fastMatCache=new Map();this.scale=0;this.lastFPS=60;this.kick=0;this.flash=0;this.bob=0;this.aimBlend=0;this.menuAngle=0;this.setQuality(quality);this.build('harbor');this.buildWeapon('VELA');
  addEventListener('resize',()=>this.resize());
 }
 resize(){this.renderer.setSize(innerWidth,innerHeight);this.camera.aspect=this.weaponCamera.aspect=innerWidth/innerHeight;this.camera.updateProjectionMatrix();this.weaponCamera.updateProjectionMatrix()}
 setQuality(q){this.quality=q;this.scale=q==='low'?.72:q==='high'?Math.min(devicePixelRatio,1.5):Math.min(devicePixelRatio,1.05);this.renderer.setPixelRatio(this.scale);this.renderer.setSize(innerWidth,innerHeight);this.renderer.shadowMap.enabled=q!=='low';this.renderer.shadowMap.needsUpdate=true;this.fastMaterials=q==='low';this.updateMaterials()}
 adapt(fps){if(this.quality!=='auto')return;if(fps<34){if(!this.fastMaterials){this.fastMaterials=true;this.updateMaterials()}if(this.renderer.shadowMap.enabled){this.renderer.shadowMap.enabled=false;this.renderer.shadowMap.needsUpdate=true}this.scale=Math.max(.48,this.scale*.78)}else if(fps<47&&this.scale>.60)this.scale=Math.max(.60,this.scale*.91);else if(fps>59&&this.scale<Math.min(devicePixelRatio,1.2))this.scale=Math.min(devicePixelRatio,1.2,this.scale+.025);else return;this.renderer.setPixelRatio(this.scale);this.renderer.setSize(innerWidth,innerHeight)}
 updateMaterials(){const apply=root=>root?.traverse(o=>{if(!o.isMesh)return;const original=o.userData.standardMaterial||o.material;if(!original?.isMeshStandardMaterial)return;o.userData.standardMaterial=original;if(!this.fastMaterials){o.material=original;return}let fast=this.fastMatCache.get(original.uuid);if(!fast){fast=new T.MeshLambertMaterial({color:original.color,map:original.map,emissive:original.emissive,emissiveIntensity:original.emissiveIntensity,transparent:original.transparent,opacity:original.opacity,side:original.side,depthWrite:original.depthWrite});this.fastMatCache.set(original.uuid,fast)}o.material=fast});apply(this.scene);apply(this.weaponScene)}
 build(mapName){
  if(this.scene){this.scene.traverse(o=>{if(o.isMesh&&o.geometry!==unit)o.geometry?.dispose();if(o.material&&o.material!==this.actorMat) o.material.dispose?.()});this.actors.clear();this.effects=[]}
  this.zone=null;this.mapName=mapName;const map=MAPS[mapName],snow=map.theme==='snow',rn=random(snow?345:19);this.scene=new T.Scene();this.scene.background=new C(snow?0x9eafbc:0x6e8488);this.scene.fog=new T.FogExp2(snow?0xa2b1bf:0x73888a,snow?.018:.015);
  let hemi=new T.HemisphereLight(snow?0xc7d9f2:0xb0cad1,0x575347,2.1);this.scene.add(hemi);
  let sun=new T.DirectionalLight(snow?0xffe6cc:0xf7e1b7,2.2);sun.position.set(-34,42,19);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);sun.shadow.camera.left=-49;sun.shadow.camera.right=49;sun.shadow.camera.top=49;sun.shadow.camera.bottom=-49;sun.shadow.camera.far=120;sun.shadow.bias=-.0005;sun.shadow.normalBias=.02;this.scene.add(sun);this.sun=sun;
  let sky=new T.Mesh(new T.SphereGeometry(135,20,12),new T.ShaderMaterial({side:T.BackSide,depthWrite:false,uniforms:{top:{value:new C(snow?0x405c79:0x394d5b)},bottom:{value:new C(snow?0xc9d3db:0xc0c3ad)}},vertexShader:'varying vec3 v; void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'varying vec3 v; uniform vec3 top;uniform vec3 bottom;void main(){float h=pow(max(normalize(v).y,0.),.6);gl_FragColor=vec4(mix(bottom,top,h),1.);}'}));this.scene.add(sky);
  let g=new T.Group(),con=mat(0xc4c5ba,.97,0,{map:texture('concrete',1)}),conDark=mat(0x7c8989,.98,0,{map:texture('concrete')}),roof=mat(0x38464b,.86,.1),glass=mat(0x1f373c,.35,.35),window=mat(0xe6bc77,.7,0,{emissive:0xb67532,emissiveIntensity:.35}),steel=mat(0x536267,.75,.45),rust=mat(0x895344,.78,.35,{map:texture('metal')}),moss=mat(0x45615b,.81,.38,{map:texture('metal')}),cream=mat(0xb29b71,.81,.32,{map:texture('metal')}),wood=mat(0xb19c75,.95,0,{map:texture('wood')}),edge=mat(0xb9bdaf,.7,.25),dark=mat(0x252e30,.87,.1),line=mat(snow?0x657775:0xa9a47a,.9),orange=mat(0xad642b,.88);
  const ground=new T.Mesh(new T.PlaneGeometry(200,200),mat(snow?0xc8d1d5:0x9da6a5,snow?.96:.74,snow?0:.09,{map:texture('ground',48,snow)}));ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;this.scene.add(ground);
  for(let i=-38;i<=38;i+=8){box(g,line,i,.011,-37,4,.012,.12,0,false);box(g,line,i,.011,37,4,.012,.12,0,false)}
  for(let j=-29;j<30;j+=6){box(g,line,-34,.012,j,.1,.012,2.8,0,false);box(g,line,34,.012,j,.1,.012,2.8,0,false)}
  if(!snow){let puddle=mat(0x52656b,.15,.48,{transparent:true,opacity:.40});for(let i=0;i<28;i++){let x=(rn()-.5)*74,z=(rn()-.5)*74;let p=new T.Mesh(new T.CircleGeometry(.8+rn()*1.7,12),puddle);p.position.set(x,.013,z);p.rotation.x=-Math.PI/2;p.scale.set(1.7,.5+rn(),1);g.add(p)}}
  for(let i=0;i<38;i++){let x=(rn()-.5)*78,z=(rn()-.5)*78;box(g,conDark,x,.015,z,.6+rn()*2,.025,.3+rn()*.7,rn()*Math.PI,false)}
  map.blocks.forEach(([x,z,w,d,h,kind],i)=>{
   if(kind==='warehouse'){
    box(g,con,x,h/2,z,w,h,d);box(g,roof,x,h+.12,z,w+.5,.28,d+.5);box(g,conDark,x,.24,z,w+.14,.48,d+.14);
    for(let side of [-1,1]){
     for(let a=-w/2+1.4;a<w/2-1;a+=2.6){let zz=z+side*(d/2+.03);box(g,dark,x+a,h*.72,zz,1.55,1.18,.08);box(g,i%2?glass:window,x+a,h*.72,zz+side*.07,1.38,.99,.06);box(g,edge,x+a,h*.72,zz+side*.12,.05,1.08,.07);box(g,edge,x+a,h*.72,zz+side*.12,1.48,.05,.07)}
     for(let a=-d/2+1.4;a<d/2-1;a+=2.6){let xx=x+side*(w/2+.03);box(g,glass,xx,h*.73,z+a,.08,1.05,1.45);box(g,edge,xx+side*.07,h*.73,z+a,.08,.05,1.4)}
    }
    let zz=z+(i%2?d/2:-d/2);box(g,dark,x,1.7,zz,Math.min(3.2,w*.7),3.4,.13);for(let k=.3;k<3.2;k+=.28)box(g,steel,x,k,zz+(i%2?.08:-.08),Math.min(3,w*.7),.025,.04);
    for(let a=-w/2+.3;a<w/2;a+=3.2){box(g,conDark,x+a,h/2,z+d/2+.08,.15,h,.18);box(g,conDark,x+a,h/2,z-d/2-.08,.15,h,.18)}
    box(g,steel,x+w*.25,h+.5,z+d*.1,1.4,.75,1.2);for(let sign of [-1,1]){box(g,steel,x+w/2-.2,h+.37,z+sign*(d/2-.1),.12,.35,.12);box(g,steel,x+w/2-.2,h+.67,z+sign*(d/2-.1),.13,.03,.13)}if(snow)box(g,mat(0xcbd8da,.98),x,h+.3,z,w+.25,.07,d+.25,0,false);
   }else if(kind==='container'){
    let m=[rust,moss,cream][i%3];box(g,m,x,h/2,z,w,h,d);for(let sign of [-1,1]){
     if(w>d){for(let j=-w/2+.2;j<w/2;j+=.37)box(g,m,x+j,h/2,z+sign*d/2,.09,h-.15,.12)}
     else{for(let j=-d/2+.2;j<d/2;j+=.37)box(g,m,x+sign*w/2,h/2,z+j,.12,h-.15,.09)}
     box(g,steel,x+sign*(w/2-.08),h/2,z+d/2,.13,h,.11);box(g,steel,x+sign*(w/2-.08),h/2,z-d/2,.13,h,.11);
    }box(g,dark,x,h-.06,z,w+.08,.12,d+.08);box(g,dark,x,.06,z,w+.08,.12,d+.08);
   }else if(kind==='crate'){box(g,wood,x,h/2,z,w,h,d);for(let sign of [-1,1]){box(g,dark,x+sign*(w/2-.1),h/2,z+d/2,.12,h,.09);box(g,dark,x+sign*(w/2-.1),h/2,z-d/2,.12,h,.09)}box(g,wood,x,h-.04,z,w+.08,.13,d+.08)}
   else {box(g,conDark,x,h/2,z,w,h,d);box(g,con,x,h-.08,z,w+.06,.15,d+.06);if(kind==='barrier')box(g,line,x,h*.7,z+d/2+.01,w-.2,.12,.02)}
  });
  // Perimeter, industrial skyline, cranes, towers, pipes. Decorative geometry outside playable bounds.
  for(let side of [-1,1]){
   box(g,conDark,side*42,1.25,0,.5,2.5,85);box(g,conDark,0,1.25,side*42,85,2.5,.5);
   for(let i=-41;i<=41;i+=5){box(g,steel,side*42,1.9,i,.2,3.8,.2);box(g,steel,i,1.9,side*42,.2,3.8,.2)}
   box(g,steel,side*42,3.15,0,.08,.08,83);box(g,steel,0,3.15,side*42,83,.08,.08);
   for(let i=-33;i<=33;i+=15){let x=side*38,z=i;cylinder(g,dark,x,4,z,.11,8);box(g,steel,x-side*.45,7.95,z,1.1,.12,.2);box(g,window,x-side*.9,7.88,z,.42,.14,.32)}
  }
  for(let i=0;i<16;i++){let x=(rn()-.5)*135,z=(rn()>.5?1:-1)*(49+rn()*18);let w=5+rn()*15,h=4+rn()*19,d=6+rn()*10;box(g,roof,x,h/2,z,w,h,d,0,false);box(g,steel,x,h+.1,z,w+.2,.2,d+.2,0,false)}
  for(let x of [-31,30]){let z=-49,h=snow?26:23;box(g,orange,x,h/2,z,.65,h,.7);box(g,orange,x+1.2,h/2,z,.65,h,.7);box(g,orange,x+7,h,z,17,.6,.7);box(g,dark,x+14,h/2+3,z,.12,h-6,.14);box(g,steel,x+14,5,z,1.2,.7,1.2);for(let y=2;y<h;y+=3)box(g,orange,x+.6,y,z,1.7,.23,.7)}
  if(snow){for(let i=0;i<22;i++){let x=(rn()-.5)*160,z=(rn()>.5?1:-1)*(53+rn()*28);let m=new T.Mesh(new T.ConeGeometry(9+rn()*15,12+rn()*24,5),conDark);m.position.set(x,4,z);g.add(m)}}
  batch(g,this.scene);
  this.weatherGeo=new T.BufferGeometry();this.weatherCount=220;let arr=new Float32Array(this.weatherCount*6);for(let i=0;i<this.weatherCount;i++){let x=(rn()-.5)*80,z=(rn()-.5)*80,y=rn()*12;arr.set([x,y,z,x+.04,y+(snow?.10:.42),z+.04],i*6)}this.weatherGeo.setAttribute('position',new T.BufferAttribute(arr,3));this.weather=new T.LineSegments(this.weatherGeo,new T.LineBasicMaterial({color:snow?0xe1eff5:0xa9c2c6,transparent:true,opacity:snow?.48:.19,depthWrite:false}));this.weather.frustumCulled=false;this.scene.add(this.weather);
  this.renderer.shadowMap.needsUpdate=true;this.camera.position.set(-28,3.1,28);this.camera.rotation.set(-.04,-.58,0);this.camera.fov=74;this.camera.updateProjectionMatrix();this.updateMaterials();
 }
 setRule(rule){if(this.zone){this.scene.remove(this.zone);this.zone.geometry.dispose();this.zone.material.dispose();this.zone=null}if(rule==='control'){let mat=new T.MeshBasicMaterial({color:0xd5e89b,transparent:true,opacity:.65,side:T.DoubleSide,depthWrite:false});this.zone=new T.Mesh(new T.RingGeometry(5.3,5.5,64),mat);this.zone.rotation.x=-Math.PI/2;this.zone.position.y=.045;this.scene.add(this.zone)}}
 zoneState(zone){if(this.zone&&zone)this.zone.material.color.setHex(zone.contested?0xe7c952:zone.owner===0?0x76bae7:zone.owner===1?0xeaa07e:0xd5e89b)}
 buildWeapon(id){
  if(this.weaponRig){this.weaponScene.remove(this.weaponRig);this.weaponRig.traverse(o=>{if(o.isMesh&&o.geometry!==unit)o.geometry.dispose();if(o.material)o.material.dispose()})}
  const g=new T.Group();this.weaponRig=g;this.weaponScene.add(g);
  const gun=new T.Group();g.add(gun);let polymer=mat(0x282e2c,.85,.08),metal=mat(0x4b5554,.44,.65),rubber=mat(0x171c1b,.93),accent=mat(0x8f9b84,.72,.2),glove=mat(0x303e38,.88),cloth=mat(0x5a6251,.95);
  const length=id==='TERN'?1.12:id==='ARK'?.68:.94;
  box(gun,metal,0,0,-.25,.115,.13,.40);box(gun,polymer,0,.015,-.54,.105,.105,.46);box(gun,rubber,0,-.02,.01,.12,.12,.23);box(gun,metal,0,.087,-.45,.1,.023,.53);
  cylinder(gun,metal,0,.011,-length+.1,.026,.31,.026,Math.PI/2);cylinder(gun,rubber,0,.011,-length-.08,.039,.14,.039,Math.PI/2);
  let pistol=box(gun,polymer,0,-.133,-.16,.079,.20,.11);pistol.rotation.x=-.23;let mag=box(gun,accent,0,-.165,-.34,.087,.24,.12);mag.rotation.x=.17;
  for(let zz=-.63;zz<-.27;zz+=.052){box(gun,rubber,0,.102,zz,.115,.017,.025);box(gun,metal,.054,.01,zz,.017,.058,.018);box(gun,metal,-.054,.01,zz,.017,.058,.018)}
  box(gun,metal,.064,.025,-.20,.025,.04,.19);box(gun,accent,.079,.03,-.23,.018,.024,.08);box(gun,rubber,0,.115,-.28,.08,.085,.12);box(gun,metal,0,.17,-.28,.095,.024,.12);box(gun,metal,-.047,.137,-.28,.018,.065,.10);box(gun,metal,.047,.137,-.28,.018,.065,.10);box(gun,metal,0,.11,-.73,.018,.068,.035);
  for(let i=0;i<4;i++)box(gun,metal,0,.076,-.1+i*.045,.115,.012,.018);
  let arm=box(g,cloth,.12,-.21,.03,.15,.17,.42);arm.rotation.x=-.31;let hand=ball(g,glove,.022,-.126,-.15,.082,[.7,1.15,1.2]);box(g,glove,.075,-.145,-.16,.075,.115,.12);
  let arm2=box(g,cloth,-.18,-.24,-.30,.15,.15,.52);arm2.rotation.y=-.25;arm2.rotation.x=-.28;ball(g,glove,-.04,-.095,-.52,.078,[.85,.75,1.4]);for(let i=0;i<4;i++)box(g,glove,-.075,-.052,-.48-i*.03,.045,.07,.027);
  this.muzzle=new T.PointLight(0xffc775,0,2);this.muzzle.position.set(0,.015,-length-.1);g.add(this.muzzle);this.muzzleMesh=ball(g,new T.MeshBasicMaterial({color:0xffd999,transparent:true,opacity:.8}),0,.015,-length-.1,.11,[.5,.5,2]);this.muzzleMesh.visible=false;this.updateMaterials();
 }
 makeActor(p){
  const g=new T.Group(),uniform=mat(p.team?0x65614f:0x495e5f,.95),dark=mat(0x252c2b,.9),vest=mat(p.team?0x866e55:0x596c6b,.89),skin=mat(0x9c7b62,.85),glass=mat(0x243d3e,.27,.15),patch=mat(p.team?0xb16250:0x74a5cb,.84),steel=mat(0x424b47,.65,.45);
  box(g,uniform,0,1.19,0,.47,.55,.27);box(g,vest,0,1.24,-.04,.49,.43,.31);box(g,dark,0,1.0,0,.49,.12,.31);for(let x of [-.15,0,.15])box(g,vest,x,1.15,-.216,.12,.23,.13);
  ball(g,skin,0,1.65,0,.14,[.85,1, .88]);ball(g,dark,0,1.73,.025,.153,[1.05,.73,1.05]);box(g,glass,0,1.68,-.119,.20,.071,.04);box(g,dark,0,1.57,-.03,.24,.10,.2);
  box(g,vest,0,1.24,.20,.36,.48,.18);box(g,patch,-.23,1.34,.01,.05,.13,.15);box(g,patch,.23,1.34,.01,.05,.13,.15);
  const left=new T.Group(),right=new T.Group();left.position.set(-.125,.94,0);right.position.set(.125,.94,0);g.add(left,right);
  for(let leg of [left,right]){box(leg,uniform,0,-.28,0,.19,.51,.19);box(leg,dark,0,-.50,-.025,.18,.15,.19);box(leg,dark,0,-.72,-.035,.19,.25,.20);box(leg,dark,0,-.85,-.085,.20,.14,.31)}
  for(let x of [-.31,.31]){let a=box(g,uniform,x,1.29,-.10,.16,.31,.18);a.rotation.x=-.55;let b=box(g,dark,x*.78,1.19,-.235,.14,.16,.32);b.rotation.y=x>0?.35:-.35}
  box(g,steel,.18,1.24,-.45,.12,.14,.46);box(g,dark,.18,1.24,-.76,.055,.06,.25);box(g,steel,.18,1.31,-.43,.08,.04,.1);
  const body=new T.Group();for(let child of [...g.children])if(child!==left&&child!==right)body.add(child);batch(body,g);for(let joint of [left,right]){const parts=new T.Group();for(let child of [...joint.children])parts.add(child);batch(parts,joint)}g.userData={left,right,walk:0,x:p.x,z:p.z};g.position.set(p.x,0,p.z);g.rotation.y=p.yaw;this.scene.add(g);this.actors.set(p.id,g);if(this.fastMaterials)this.updateMaterials();return g;
 }
 applyEvent(e,me,reduced){
  if(e.type!=='shot')return;if(e.id===me){this.kick=Math.min(.12,this.kick+.048);this.flash=reduced?0:.04}
  let start=new V(e.x,1.38,e.z),dx=-Math.sin(e.yaw),dz=-Math.cos(e.yaw),end=new V(e.x+dx*e.distance,1.38+Math.tan(e.pitch)*e.distance,e.z+dz*e.distance);
  if(e.id!==me){let geometry=new T.BufferGeometry().setFromPoints([start,end]);let mesh=new T.Line(geometry,new T.LineBasicMaterial({color:0xffd291,transparent:true,opacity:.43}));this.scene.add(mesh);this.effects.push({mesh,age:.065})}
  let puff=new T.Mesh(new T.SphereGeometry(.055,5,5),new T.MeshBasicMaterial({color:e.hit?0x966359:0xd6cbb0,transparent:true,opacity:.6}));puff.position.copy(end);this.scene.add(puff);this.effects.push({mesh:puff,age:.20});
 }
 draw(dt,me,players,inp,running,reduced){
  const t=performance.now()*.001;this.bob+=dt*(inp?.sprint?12:8);this.kick*=Math.exp(-dt*17);this.flash=Math.max(0,this.flash-dt);
  const positions=this.weatherGeo.attributes.position.array;for(let i=0;i<this.weatherCount;i++){let a=i*6;positions[a+1]-=dt*(this.mapName==='harbor'?7:1.5);positions[a+4]-=dt*(this.mapName==='harbor'?7:1.5);if(positions[a+1]<0){positions[a+1]+=12;positions[a+4]+=12}}this.weatherGeo.attributes.position.needsUpdate=true;
  if(running&&me){
   const movement=Math.min(1,Math.hypot(inp.x,inp.z)),bob=reduced?0:Math.sin(this.bob)*.027*movement;let crouch=inp.crouch?.38:0;
   this.camera.position.set(me.x,1.63-crouch+bob+(me.y||0),me.z);this.camera.rotation.set(inp.pitch,inp.yaw,reduced?0:Math.sin(this.bob*.5)*movement*.006);
   this.aimBlend+=(Number(inp.aim)-this.aimBlend)*Math.min(1,dt*12);
   const fov=74-this.aimBlend*22+(inp.sprint?3:0);if(Math.abs(this.camera.fov-fov)>.3){this.camera.fov=fov;this.camera.updateProjectionMatrix()}
   this.weaponRig.position.set(.32*(1-this.aimBlend),-.245-this.aimBlend*.013+(reduced?0:Math.sin(this.bob)*.012*movement),-.26+this.kick);this.weaponRig.rotation.set(-this.kick*1.5+Math.sin(t*.8)*.003,0,(reduced?0:Math.sin(this.bob*.5)*.018*movement));
   if(me.reloading>0){this.weaponRig.rotation.x=-.55*Math.sin(Math.min(1,me.reloading/WEAPONS[me.weapon].reload)*Math.PI);this.weaponRig.position.y-=.14}
   this.muzzle.intensity=this.flash>0?2.5:0;this.muzzleMesh.visible=this.flash>0;
  }else{this.menuAngle+=dt*.045;this.camera.position.set(-30+Math.sin(this.menuAngle)*4,3.1,28+Math.cos(this.menuAngle)*2);this.camera.rotation.set(-.03,-.58+Math.sin(this.menuAngle)*.055,0);this.camera.fov=74;this.camera.updateProjectionMatrix()}
  const ids=new Set();for(let p of players||[]){if(p.id===me?.id)continue;ids.add(p.id);let a=this.actors.get(p.id)||this.makeActor(p);let d=Math.hypot(p.x-a.position.x,p.z-a.position.z);if(d>8){a.position.x=p.x;a.position.z=p.z}else{a.position.x+=(p.x-a.position.x)*Math.min(1,dt*13);a.position.z+=(p.z-a.position.z)*Math.min(1,dt*13)}a.rotation.y+=angle(p.yaw-a.rotation.y)*Math.min(1,dt*10);a.userData.walk+=dt*(d>.08?10:0);let walk=Math.sin(a.userData.walk)*(d>.03?.47:0);a.userData.left.rotation.x=walk;a.userData.right.rotation.x=-walk;a.position.y=(p.y||0)-(p.crouch?.32:0);a.visible=p.hp>0}
  for(let [id,a] of this.actors)if(!ids.has(id)){this.scene.remove(a);this.actors.delete(id);a.traverse(o=>{if(o.isMesh&&o.geometry!==unit)o.geometry.dispose();if(o.material)o.material.dispose()})}
  for(let i=this.effects.length-1;i>=0;i--){let e=this.effects[i];e.age-=dt;if(e.age<=0){this.scene.remove(e.mesh);e.mesh.geometry.dispose();e.mesh.material.dispose();this.effects.splice(i,1)}}
  this.renderer.autoClear=true;this.renderer.render(this.scene,this.camera);if(running&&me?.hp>0){this.renderer.autoClear=false;this.renderer.clearDepth();this.renderer.render(this.weaponScene,this.weaponCamera)}
 }
}
