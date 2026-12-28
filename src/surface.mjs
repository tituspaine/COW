import { Vector4 } from 'three';
// One moving light shared by every surface: blasts, fire and muzzle flashes.
export const burstLight = { value: new Vector4() };
// Shared surface response for the static world. The photographs carry colour
// only, so relief is taken from their fine contrast, then lit by the same sun
// and the same sky photograph as the rest of the scene.
export const skyLookup = (shift, lift, flip) => `
 uniform sampler2D skyMap;
 vec3 skyColor(vec3 d,float blur){
   vec2 uv=vec2(atan(d.z,-d.x)*.15915494,.5+asin(clamp(d.y,-1.,1.))*.31830989);
   uv.x=${flip ? `${shift}-uv.x` : `uv.x+${shift}`};uv.y-=${lift};
   vec3 c=textureLod(skyMap,fract(uv),blur).rgb;
   return mix(hazeColor*.62,c,smoothstep(-.12,.1,d.y));
 }`;
export const skies = {
  crossing: ['1.446', '.004', true],
  harbor: ['.24', '.004', false],
  meridian: ['.12', '.066', false],
};
// c: lit colour. grainy: height source, 0-1. depth: relief strength in metres.
// gloss: 0 dry and rough, 1 polished. shade: 0 in sun shadow, 1 in sunlight.
export const relief = `
 uniform vec4 burstLight;
 float faceNear;
 vec3 faceNormal(vec3 p){vec3 n=normalize(cross(dFdx(p),dFdy(p)));return dot(n,cameraPosition-p)<0.?-n:n;}
 vec3 bumped(vec3 p,vec3 n,float h,float depth){
   vec3 px=dFdx(p),py=dFdy(p);
   vec3 rx=cross(py,n),ry=cross(n,px);
   float det=dot(px,rx);
   vec3 g=sign(det)*(dFdx(h)*rx+dFdy(h)*ry)*depth;
   return normalize(abs(det)*n-g);
 }
 vec3 respond(vec3 c,vec3 p,float grainy,float depth,float gloss,float shade){
   vec3 away=p-cameraPosition;float d=length(away);
   vec3 n=faceNormal(p),v=away/max(d,.001);
   faceNear=1.-smoothstep(7.,26.,d);
   vec3 b=faceNear>.001?normalize(mix(n,bumped(p,n,grainy,depth),faceNear)):n;
   vec3 key=vec3(-.5599,.6899,-.4599);
   float sun=max(dot(b,key),0.)-max(dot(n,key),0.);
   float fill=(b.y-n.y)*.34+dot(b-n,vec3(.22,0.,.31))*.5;
   c*=clamp(1.+sun*.95*(.25+.75*shade)+fill,.42,1.7);
   vec3 r=reflect(v,b);
   float edge=pow(1.-clamp(-dot(v,b),0.,1.),5.);
   vec3 env=skyColor(r,mix(6.4,3.2,gloss));
   c=mix(c,env,(.018+.05*gloss+edge*(.1+.5*gloss)*(1.-.5*grainy)));
   if(burstLight.w>0.){
     vec3 to=burstLight.xyz-p;float d2=dot(to,to);
     c+=(c*vec3(4.4,2.5,1.05)+vec3(.05,.026,.01))*burstLight.w*max(dot(b,to)*inversesqrt(d2+.001),.06)/(1.+d2*.13);
   }
   float spark=pow(max(dot(r,key),0.),mix(14.,90.,gloss));
   return c+vec3(1.,.86,.66)*spark*shade*(.035+.42*gloss);
 }`;

// Dirt, fading and fine grain for painted metal, plaster and timber. Colour
// photographs repeat; this layer follows world position, so no two walls match.
export const wear = `
 uniform sampler2D detailMap;
 void weather(inout vec3 c,inout float grainy,vec3 p,float amount,float coarse){
   vec3 n=abs(faceNormal(p));
   bool level=n.y>.6;
   vec2 uv=level?p.xz:n.x>n.z?p.zy:p.xy;
   float mean=textureLod(detailMap,vec2(.5),11.).g,d=length(p-cameraPosition);
   float close=1.-smoothstep(5.,18.,d);
   float fine=texture2D(detailMap,uv*1.07).g-mean;
   float broad=texture2D(detailMap,uv*.093+.37).g-mean;
   float run=level?0.:texture2D(detailMap,vec2(uv.x*.71+.19,uv.y*.045)).g-mean;
   c*=1.+amount*(fine*mix(.7,1.5,coarse)*close+broad*1.1);
   float drip=smoothstep(.015,.1,-run);
   c=mix(c,c*vec3(.6,.53,.46)+vec3(.018,.012,.007),drip*amount*.6);
   if(!level){
     float mud=1.-smoothstep(.02,.62,p.y+broad*2.4+fine*.9);
     c=mix(c,vec3(.17,.155,.135)*(1.+fine*2.),mud*.55*amount);
   }
   // Paint lifts at random chips and shows primer under it.
   float chip=smoothstep(.085,.115,fine+broad*.55)*close;
   c=mix(c,vec3(.24,.165,.12)*(1.+fine),chip*amount*.62);
   grainy=clamp(grainy*mix(.5,1.,coarse)+fine*2.*close*coarse-chip*.35*amount,0.,1.4);
 }`;
