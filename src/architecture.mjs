// Structural geometry comes directly from the authoritative player controller.
// One static mesh per building keeps the interior cullable on small screens.
import * as T from 'three';
import { BUILDINGS, BREAKABLES, LEVEL, nearBuilding } from './interiors.mjs';

// One shared lettering sheet for the entire city. The per-address UVs are
// part of the shell, so a shop sign adds no mesh, material or per-frame work.
function lettering() {
  if (typeof document === 'undefined') return null;
  if (lettering.cache) return lettering.cache;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const c = canvas.getContext('2d');
  const labels = [
    ...BUILDINGS.map((b) => b.title.toUpperCase()),
    'FIRST AID',
    'PRESCRIPTIONS',
    'SERVICE',
    'PRODUCE',
    'ON AIR',
    'STAIRS  ↑',
    'STOCKROOM',
    'PRIVATE',
    'RECEIVING',
    'POWER',
  ];
  for (const [i, text] of labels.entries()) {
    c.save();
    c.translate((i % 2) * 512, Math.floor(i / 2) * 64);
    c.fillStyle =
      i < 22 ? '#' + BUILDINGS[i].accent.toString(16).padStart(6, '0') : i === 22 ? '#026549' : '#25353b';
    c.fillRect(0, 0, 512, 64);
    c.strokeStyle = '#d7cbb187';
    c.lineWidth = 2;
    c.strokeRect(5, 4, 502, 56);
    c.font = 'bold 40px Arial, sans-serif';
    c.textAlign = 'center';
    c.fillStyle = '#f4e9d1';
    c.fillText(text, i < 22 ? 225 : 256, 46, i < 22 ? 396 : 458);
    if (i < 22) {
      c.fillStyle = '#e5d6bb';
      c.fillRect(438, 10, 61, 44);
      c.fillStyle = '#29251e';
      c.font = 'bold 31px monospace';
      c.fillText(String(i + 1).padStart(2, '0'), 468, 43);
    }
    c.restore();
  }
  return (lettering.cache = new T.CanvasTexture(canvas));
}

export function rooms({ scene, photo, box, beam, sign, front }) {
  // Fixed circuits use a shared small uniform array. Power changes upload no
  // geometry and do not introduce a draw call for each switch or fixture.
  const voltage = { value: new Float32Array(BUILDINGS.length).fill(1) };
  const aidReady = { value: new Float32Array(BUILDINGS.length).fill(1) };
  const halos = [],
    haloColor = [],
    haloCircuit = [];
  const flash = new T.Vector4(0, 0, 0, 0);
  // Resolve a muzzle's address once per uniform upload, never per vertex.
  const flashBuilding = {
    get value() {
      if (flash.w <= 0) return -2;
      const b = nearBuilding(flash.x, flash.z);
      if (!b || flash.y >= b.h || Math.abs(flash.x - b.x) > b.w / 2 || Math.abs(flash.z - b.z) > b.d / 2)
        return -1;
      return b.id;
    },
  };
  const interior = photo('interior');
  const material = new T.ShaderMaterial({
    uniforms: {
      voltage,
      aidReady,
      addresses: { value: lettering() },
      inventory: { value: photo('rooms') },
      facades: { value: photo('facades') },
      plot: { value: new Float32Array(BUILDINGS.flatMap((b) => [b.x, b.z, b.w * 0.5, b.d * 0.5])) },
      flash: { value: flash },
      flashBuilding,
      fittings: { value: photo('fittings') },
      market: { value: photo('market') },
      albedo: { value: interior },
      cement: { value: photo('concrete_slab_wall_02') },
    },
    vertexShader: `attribute vec3 shade; attribute float tile;attribute vec2 circuit;
   uniform float voltage[${BUILDINGS.length}];
   uniform float aidReady[${BUILDINGS.length}];
   uniform float flashBuilding;varying float acceptsFlash;
   uniform vec4 plot[${BUILDINGS.length}];
   varying vec4 address;varying float current;
   varying vec3 light;varying vec2 st;varying float kind;varying vec3 pos;
   void main(){pos=position;st=uv;kind=tile;
    address=plot[int(circuit.x)];current=voltage[int(circuit.x)];
    bool lamp=abs(tile-10.)<.4 || abs(tile-16.)<.4;
    acceptsFlash=lamp?0.:(circuit.y==0.?float(flashBuilding<0.):float(abs(circuit.x-flashBuilding)<.5));
    float loss=(1.-voltage[int(circuit.x)])*circuit.y;
    // Indirect storm light remains in the room after the warm lamps go out.
    if(abs(tile-16.)<.4)loss=max(loss,1.-aidReady[int(circuit.x)]);
    light=lamp ? mix(shade,vec3(.032,.042,.046),loss) :
      shade*mix(vec3(1.),vec3(.078,.148,.24),loss);
    gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);}`,
    fragmentShader: `varying vec3 light;varying vec2 st;varying float kind;varying vec3 pos;uniform sampler2D albedo,cement,market,fittings,addresses,inventory;
    uniform vec4 flash;varying float acceptsFlash;
    uniform sampler2D facades; varying vec4 address;varying float current;
    void main(){vec3 c;
      if(kind>51.5) {
        float cell=floor(kind-51.5);
        vec2 base=vec2(mod(cell,2.),1.-floor(cell*.5))*.5;
        vec2 uv=base+.00391+fract(st)*.49218;
        c=textureGrad(facades,uv,dFdx(st)*.49218,dFdy(st)*.49218).rgb;
      }else if(kind>19.5) {
        float index=floor(kind-19.5);
        vec2 uv=vec2(.5*mod(index,2.),1.-(1.+floor(index*.5))*.0625);
        c=texture2D(addresses,uv+vec2(.002,.002)+st*vec2(.496,.0585)).rgb;
      }else if(kind>15.5)c=vec3(1.);
      else if(kind>14.5)c=vec3(.75)+.4*texture2D(cement,pos.xz*.44+vec2(pos.y*.61,0.)).rrr;
      else if(kind>10.5){
        float cell=floor(kind-10.5);
        vec2 base=vec2(mod(cell,2.),1.-floor(cell*.5))*.5;
        c=texture2D(inventory,base+vec2(.004)+st*.492).rgb;
      }else if(kind>9.5)c=vec3(1.);
      else if(kind>7.5){
        vec2 uv=vec2(kind>8.5?.5:0.,0.)+.003+st*.494;
        c=texture2D(fittings,uv).rgb;
      }else if(kind>5.5){
        vec2 uv=vec2(kind>6.5?.5:0.,.5)+.004+fract(st)*.492;
        c=textureGrad(fittings,uv,dFdx(st)*.492,dFdy(st)*.492).rgb;
      }else if(kind>3.5){
        vec2 uv=vec2(kind>4.5?.5:0.,.5)+.004+fract(st)*.492;
        c=textureGrad(market,uv,dFdx(st)*.492,dFdy(st)*.492).rgb;
      }else if(kind>2.5)c=texture2D(cement,st).rgb;
      else{
        vec2 base=kind<.5?vec2(0.,.5):kind<1.5?vec2(.5,.5):vec2(0.);
        vec2 uv=base+.006+fract(st)*.488;
        c=textureGrad(albedo,uv,dFdx(st)*.488,dFdy(st)*.488).rgb;
      }
      vec3 lit=c*light;
      // Coordinates remain continuous across individual faces and fixtures.
      // Shade by the closest lamp and doorway, never the neighboring plot.
      vec2 rel=pos.xz-address.xy;
      vec2 edge=address.zw-abs(rel);
      float h=mod(pos.y+.008,3.2);
      bool interior=min(edge.x,edge.y)>.014 && pos.y<6.38;
      if(abs(kind-10.)>.45 && abs(kind-16.)>.45) {
        if(interior){
          vec3 fromLamp=vec3(rel.x-.65,h-2.84,edge.y-1.73);
          float lamp=current/(1.+dot(fromLamp,fromLamp)*.39);
          float corner=min(edge.x,edge.y);
          float contact=min(h,3.045-h);
          float seam=.74+.26*smoothstep(.01,.63,max(contact,0.)+corner);
          float ground=1.-smoothstep(.18,.52,h);
          float alcove=1.-smoothstep(.02,.54,corner);
          vec2 pane=vec2(address.z-rel.x,abs(rel.y)-2.35);
          vec2 door=vec2(rel.x,edge.y);
          float daylight=pos.y<-.05?0.:
             max(1./(1.+.39*dot(pane,pane)),1./(1.+.36*dot(door,door)));
          vec3 tint=pos.y<-.05?vec3(.47,.74,.86):vec3(1.,.72,.44);
          lit*=seam*(.822+.101*daylight-.112*alcove*ground);
          lit+=c*(tint*(.54*lamp)+vec3(.18,.224,.26)*daylight);
          // An elongated light reflection on the varnished timber landing.
          if(abs(kind-2.)<.4 && h<.05 && cameraPosition.y>pos.y){
            float r=2.84/(2.84+cameraPosition.y-pos.y);
            vec2 dp=mix(fromLamp.xz,vec2(cameraPosition.x-pos.x,
              (pos.z-cameraPosition.z)*sign(rel.y)),r);
            dp.y*=2.45;
            lit+=current*vec3(.132,.087,.048)/(1.+dot(dp,dp)*2.6);
          }
        }else if(kind<8. || kind>51.5){
          // Rain-soaked masonry, deeper under the parapet and near soil.
          float wet=1.-smoothstep(.07,.88,pos.y+.16*c.g);
          float lip=1.-smoothstep(.01,.47,3.2-h);
          // Mineral deposits from the two ends of the upper windowsill.
          float run=1.-smoothstep(.016,.133,abs(abs(rel.x)-1.24));
          float deposit=run*smoothstep(1.9,3.69,pos.y)*step(pos.y,3.69)*step(edge.y,.021);
          lit*=1.-deposit*(.085+.139*c.g);
          lit*=vec3(1.)-wet*vec3(.285,.236,.207)-lip*.17;
          if(pos.y<3.2 && edge.y<.1) {
            vec2 l=vec2(abs(rel.x)-1.52,(pos.y-2.19)*.79);
            float sconce=current/(1.+8.3*dot(l,l));
            lit+=vec3(.40,.225,.091)*sconce*(.35+c.r);
          }
        }
      }
      if(flash.w>0.){
        vec3 delta=flash.xyz-pos;
        float d2=max(.001,dot(delta,delta));
        vec3 n=normalize(cross(dFdx(pos),dFdy(pos)));
        float side=max(0.,dot(n,delta)*inversesqrt(d2));
        float radius=max(0.,1.-d2/36.);
        float sameFloor=float(floor((pos.y+n.y*.021)/3.2)==floor(flash.y/3.2));
        float peak=clamp(flash.w,0.,1.)*acceptsFlash*sameFloor;
        lit+=c*vec3(4.5,2.28,.87)*peak*radius*radius*side/(1.+.38*d2);
      }
      float mist=1.-exp(-dot(pos-cameraPosition,pos-cameraPosition)*.00019);
      gl_FragColor=vec4(mix(lit,vec3(.415,.501,.55),mist*.86),1.);
    }`,
  });
  const shadowVertices = [],
    shadowBounds = [];
  function shadow(x, y, z, w, d, extent) {
    const hw = w * 0.5,
      hd = d * 0.5;
    for (const [a, b] of [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const u = a * (hw + extent),
        v = b * (hd + extent);
      shadowVertices.push(x + u, y + 0.008, z + v);
      shadowBounds.push(u, v, hw, hd);
    }
  }
  const unit = new T.BoxGeometry(),
    faces = unit.attributes.position,
    normal = unit.attributes.normal;
  for (const b of BUILDINGS) {
    const verts = [],
      uv = [],
      shade = [],
      tile = [],
      circuit = [],
      indices = [];
    const X = b.x,
      Z = b.z,
      W = b.w / 2,
      D = b.d / 2,
      side = Math.sign(Z);
    const accent = b.accent;
    const profile = [
      [0, 52],
      [4, 53],
      [5, 55],
      [54, 54],
      [52, 4],
      [0, 55],
      [0, 52],
      [55, 54],
      [52, 0],
      [53, 53],
      [4, 54],
      [0, 53],
      [55, 52],
      [5, 5],
      [52, 55],
      [54, 0],
      [55, 4],
      [0, 54],
      [5, 53],
      [54, 52],
      [53, 4],
      [52, 54],
    ][b.id];
    // Lamp lenses and cabinet faces join the existing static building mesh.
    function lens(x, y, z, w, h, d, color, power, halo, isAid = false) {
      const start = verts.length / 3;
      const rgb = new T.Color(color).multiplyScalar(power);
      for (let i = 0; i < faces.count; i++) {
        verts.push(x + faces.getX(i) * w, y + (faces.getY(i) + 0.5) * h, z + faces.getZ(i) * d);
        uv.push(0, 0);
        tile.push(isAid ? 16 : 10);
        circuit.push(b.id, 1);
        shade.push(rgb.r, rgb.g, rgb.b);
      }
      for (let i = 0; i < unit.index.count; i++) indices.push(start + unit.index.getX(i));
      if (halo) {
        halos.push(halo[0], halo[1], halo[2]);
        haloColor.push(rgb.r, rgb.g, rgb.b);
        haloCircuit.push(b.id, halo[3]);
      }
    }
    function plaque(x, y, z, w, h, side, cell, intensity = 1, indoors = true) {
      const start = verts.length / 3,
        half = w * 0.5 * side;
      verts.push(x - half, y, z, x + half, y, z, x + half, y + h, z, x - half, y + h, z);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      for (let i = 0; i < 4; i++) {
        tile.push(cell);
        circuit.push(b.id, indoors ? 0.94 : 0);
        shade.push(intensity, intensity * 0.97, intensity * 0.93);
      }
      indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
    }
    // Accessories are baked into the building's culled draw batch. All
    // substantial volumes originate in the shared movement and shot geometry.
    function finish(x, y, z, w, h, d, color) {
      const start = verts.length / 3;
      const rgb = new T.Color(color).convertLinearToSRGB();
      for (let i = 0; i < faces.count; i++) {
        const top = normal.getY(i),
          vy = faces.getY(i) + 0.5;
        const v = (top > 0 ? 1.025 : top < 0 ? 0.49 : 0.76 + 0.11 * normal.getX(i)) * (0.81 + 0.19 * vy);
        verts.push(x + faces.getX(i) * w, y + vy * h, z + faces.getZ(i) * d);
        tile.push(15);
        uv.push(0, 0);
        circuit.push(b.id, y < -0.01 ? 1 : 0.89);
        shade.push(rgb.r * v, rgb.g * v * 0.99, rgb.b * v * 0.93);
      }
      for (let i = 0; i < unit.index.count; i++) indices.push(start + unit.index.getX(i));
    }
    function cross(x, y, z, s, size, both = false) {
      finish(x, y, z, size, size, 0.066, 0x14674f);
      for (const orientation of both ? [s, -s] : [s])
        for (const a of [true, false])
          lens(
            x,
            y + size * (a ? 0.39 : 0.14),
            z + orientation * 0.042,
            size * (a ? 0.72 : 0.22),
            size * (a ? 0.22 : 0.72),
            0.019,
            0xe5ffe9,
            1.37,
            null,
            true,
          );
    }
    function kitchenette(p) {
      const { x, y, z, w, h, d, kind, side: s } = p,
        face = z + s * d * 0.5,
        top = y + h;
      if (kind === 'stock') {
        // Two cabinets with glass-fronted pantry shelves between them.
        const panel = w * 0.28;
        finish(x, y, z, w, h, d, 0x5e4636);
        plaque(x, y + 0.07, face + s * 0.01, w - 0.16, h - 0.14, s, 13, 0.97);
        for (const j of [-1, 1]) {
          const pos = x + j * (w - panel) * 0.49;
          finish(pos, y + 0.025, face, panel, h - 0.06, 0.066, 0x998062);
          finish(pos, y + 0.084, face + s * 0.036, panel - 0.114, h - 0.18, 0.017, 0x7a6247);
          finish(pos - j * (panel * 0.5 - 0.045), y + 0.33, face + s * 0.082, 0.029, 0.19, 0.06, 0x2a3135);
        }
        return;
      }
      finish(x, y, z, w, h, d, 0x776452);
      finish(x, top - 0.061, z, w + 0.04, 0.079, d + 0.055, 0xe8d9bd);
      const pos = x + w * 0.18;
      finish(pos, y + 0.04, face, 0.73, h - 0.097, 0.04, 0xbfc5bd);
      finish(pos, y + 0.15, face + s * 0.028, 0.63, h - 0.46, 0.026, 0x253435);
      finish(pos, top - 0.26, face + s * 0.059, 0.6, 0.036, 0.066, 0x5c6360);
      for (let i = -1; i <= 1; i++)
        finish(pos + i * 0.18, top - 0.186, face + s * 0.04, 0.055, 0.058, 0.05, 0x2e3736);
      for (const j of [-1, 1]) finish(pos + j * 0.156, top + 0.018, z, 0.225, 0.023, 0.27, 0x303d3f);
      const cx = x - w * 0.259;
      finish(cx, top + 0.018, z, 0.395, 0.038, 0.3, 0xba8e5f);
      finish(cx + 0.09, top + 0.056, z, 0.136, 0.18, 0.137, 0xd7cfb4);
      finish(cx + 0.09, top + 0.236, z, 0.137, 0.025, 0.138, 0x725f47);
    }
    function furnish(p) {
      const { x, y, z, w, h, d, kind, trade, side: s } = p;
      const face = z + s * d * 0.5,
        top = y + h;
      const body = [0x476069, 0xacc3b5, 0x855338, 0x333737][trade];
      const edge = [0xa08c78, 0xe1e0cc, 0xc29a66, 0x867563][trade];
      if (Math.abs(y / LEVEL - Math.round(y / LEVEL)) < 0.001) shadow(x, y, z, w, d, 0.34);
      if (y >= LEVEL && (kind === 'stock' || kind === 'bench') && trade === 0) return kitchenette(p);
      if (kind === 'stock' || kind === 'shelf') {
        finish(x, y, z, w, h, d, body);
        plaque(
          x,
          y + 0.065,
          face + s * 0.008,
          w - 0.094,
          h - 0.15,
          s,
          kind === 'shelf' && y >= LEVEL ? 8 : 11 + trade,
          1.25,
        );
        for (const j of [-1, 1]) finish(x + j * (w / 2 - 0.031), y, face, 0.065, h, 0.12, edge);
        finish(x, top - 0.067, face, w, 0.071, 0.14, edge);
        if (kind === 'stock') {
          const label = y > 3 ? 29 : y < 0 ? 31 : [24, 23, 25, 26][trade];
          plaque(x, top + 0.032, face, Math.min(1.37, w - 0.08), 0.177, s, label + 20, 1.26);
          lens(
            x,
            top - 0.099,
            face + s * 0.034,
            w * 0.87,
            0.025,
            0.05,
            trade === 3 ? 0x7bdbeb : 0xf8d9a9,
            1.38,
          );
        }
        return;
      }
      if (kind === 'bed') {
        finish(x, y, z, w, 0.27, d, 0x4b3932);
        finish(x, y + 0.27, z, w, 0.26, d, 0xd3c5ac);
        finish(x + 0.27, y + 0.3, z, w - 0.54, 0.258, d + 0.028, b.id % 2 ? 0x415754 : 0x764439);
        finish(x - 0.66, top, z, 0.35, 0.1, 0.81, 0xe3dac7);
        finish(x + 0.42, top + 0.03, z, 0.068, 0.035, d + 0.033, 0xb09c77);
        return;
      }
      if (kind === 'benchSeat' || kind === 'sofa' || kind === 'backrest' || kind === 'headboard') {
        const upholstered = kind === 'sofa' || kind === 'backrest';
        finish(x, y, z, w, h, d, upholstered ? 0x5d6855 : 0x664836);
        if (kind === 'sofa' || kind === 'benchSeat') {
          if (w > d) finish(x, top - 0.093, z, w + 0.024, 0.099, d + 0.028, 0x986846);
          else
            for (const j of [-1, 1])
              finish(
                x,
                top - 0.048,
                z + j * d * 0.244,
                w + 0.03,
                0.095,
                d * 0.47,
                upholstered ? 0x8b866c : 0x987558,
              );
        }
        return;
      }
      if (kind === 'lockers' || kind === 'locker') {
        const count = kind === 'locker' ? 1 : 3;
        finish(x, y, z, w, h, d, 0x303b40);
        for (let j = 0; j < count; j++) {
          const center = x + ((j - (count - 1) / 2) * w) / count;
          finish(center, y + 0.09, face, w / count - 0.024, h - 0.13, 0.04, j === 1 ? 0x6b786f : 0x818f88);
          finish(center - 0.18, y + h * 0.51, face + s * 0.032, 0.046, 0.18, 0.055, 0x393934);
          for (let k = 0; k < 3; k++)
            finish(center, top - 0.19 - k * 0.053, face + s * 0.024, 0.3, 0.021, 0.02, 0x313e43);
        }
        return;
      }
      if (kind === 'bins') {
        finish(x, y, z, w, h, d, 0x73533c);
        for (let j = 0; j < 3; j++) finish(x, y + (j * h) / 3, face, w, 0.054, 0.044, 0xc6a079);
        return;
      }
      finish(x, y, z, w, h, d, body);
      finish(x, top - 0.058, z, w + 0.036, 0.064, d + 0.038, edge);
      finish(x, y + 0.023, face, w, 0.095, 0.046, 0x292c28);
      if (kind === 'drawers' || kind === 'dispensary' || kind === 'bench') {
        for (let j = 0; j < 3; j++) {
          const base = y + 0.16 + ((h - 0.25) * j) / 3;
          finish(x, base, face, w - 0.096, (h - 0.26) / 3, 0.039, trade === 0 ? 0x667679 : 0xa1b7aa);
          finish(x, base + 0.078, face + s * 0.025, w * 0.215, 0.034, 0.065, 0x393a3b);
        }
      }
      if (kind === 'studio' || kind === 'till') {
        for (let j = -1; j <= 1; j++) {
          const center = x + (j * w) / 3;
          finish(
            center,
            y + 0.16,
            face,
            w / 3 - 0.042,
            h - 0.29,
            0.038,
            kind === 'studio' ? 0x55625c : 0x6b402a,
          );
          finish(
            center,
            y + 0.23,
            face + s * 0.022,
            w / 3 - 0.13,
            h - 0.43,
            0.019,
            kind === 'studio' ? 0x39443f : 0x825233,
          );
          finish(center, top - 0.24, face + s * 0.046, 0.17, 0.029, 0.06, 0xb29977);
        }
        const mx = x - 0.15 * w,
          screen = top + 0.086;
        finish(mx, top, z, 0.13, 0.16, 0.15, 0x242627);
        finish(mx, screen, z, 0.52, 0.347, 0.18, 0x333537);
        lens(mx, screen + 0.035, z + s * 0.095, 0.46, 0.28, 0.012, 0x318c8b, 1.3);
        for (let j = 0; j < 3; j++)
          lens(
            mx - 0.04,
            screen + 0.2 - j * 0.046,
            z + s * 0.104,
            0.29 - j * 0.05,
            0.01,
            0.006,
            0xb0d6ae,
            1.1,
          );
        finish(mx, top, z + s * 0.22, 0.43, 0.036, 0.137, 0x858376);
      }
      if (kind === 'bench' || kind === 'studio') {
        finish(x + w * 0.3, top, z, 0.27, 0.039, 0.31, 0xe6d4aa);
        finish(x + w * 0.293, top + 0.04, z + 0.035, 0.237, 0.01, 0.29, 0xbebca6);
      }
      if (p.aid) {
        const sideX = x + w * 0.235;
        cross(sideX, y + 0.23, face + s * 0.06, s, 0.45);
        cross(x - 0.3 * w, y + 2.28, z + s * 0.85, -s, 0.44, true);
        // The hanging entrance marker faces the aisle from both directions.
        finish(x - 0.3 * w, y + 2.72, z + s * 0.85, 0.036, 0.32, 0.036, 0x232f33);
      }
    }
    function fitting(p) {
      const start = verts.length / 3,
        electric = p.kind === 'cabinet';
      const half = p.w * 0.5 * p.side,
        z = p.z + p.side * p.d * 0.5;
      verts.push(p.x - half, p.y, z, p.x + half, p.y, z, p.x + half, p.y + p.h, z, p.x - half, p.y + p.h, z);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      const v = electric ? 1.19 : 1.47;
      for (let j = 0; j < 4; j++) {
        tile.push(electric ? 9 : 8);
        circuit.push(b.id, p.floor < 0 ? 1 : 0.87);
        shade.push(v, v * 0.98, v * 0.92);
      }
      indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
    }
    for (const p of b.pieces) {
      if (p.breakId !== undefined || p.street) continue;
      if (p.trade !== undefined) {
        furnish(p);
        continue;
      }
      const start = verts.length / 3;
      for (let i = 0; i < faces.count; i++) {
        const nx = normal.getX(i),
          ny = normal.getY(i),
          nz = normal.getZ(i);
        const x = p.x + faces.getX(i) * p.w,
          y = p.y + (faces.getY(i) + 0.5) * p.h,
          z = p.z + faces.getZ(i) * p.d;
        verts.push(x, y, z);
        const outer = nx * (x - X) >= W - 0.01 || nz * (z - Z) >= D - 0.01;
        const upper = p.y > 6.2,
          sub = p.y < -0.17;
        const step = p.kind === 'step',
          floor = p.kind === 'floor',
          roof = floor && p.y > 6;
        let tex = outer ? [0, 4, 5, 4, 0, 5, 4][b.id % 7] : 1;
        if (outer && !ny) {
          // Ground-floor joins, factory wings and upper stucco differ by address.
          tex = profile[Number(p.y >= LEVEL - 0.17)];
        }
        if (ny || floor || step || p.kind === 'rail') tex = 3;
        if ((floor && ny > 0 && !roof && !sub) || (step && !sub)) tex = 2;
        const facing = nx ? -nx * z : nz * x;
        let U = (ny ? x : facing) / (tex === 0 ? 2.95 : 3.25),
          V = ny ? z / 3.25 : y / (tex === 0 ? 2.95 : 3.2);
        if (tex === 1 && !upper) {
          // Ground floors are tiled in the freight ward, with walnut panels
          // in the old boarding houses. Upper storeys keep their own finishes.
          if (sub || X < -45 || (p.y < LEVEL && b.id % 3 === 1)) tex = 6;
          else if ((Math.abs(Z) > 46 && p.y >= LEVEL) || b.id % 4 === 0) tex = 7;
        }
        if (tex > 51) {
          const size = tex === 52 ? 2.43 : 3.52;
          U = facing / size + b.id * 0.164;
          V = y / size + b.id * 0.651;
        }
        if (tex === 1 || tex === 6 || tex === 7)
          V = 0.015 + 0.97 * V + 0.03 * Math.floor((p.y + 0.02) / LEVEL);
        uv.push(U, V);
        tile.push(tex);
        const edge = Math.min(W - Math.abs(x - X), D - Math.abs(z - Z));
        const top = ny > 0;
        const daylight = outer || upper || (roof && top);
        const window =
          Math.max(0, 1 - Math.abs(x - X - W) / 3) * Math.max(0, 1 - Math.abs(Math.abs(z - Z) - 2.35) / 2.45);
        const entrance = Math.max(0, 1 - Math.abs(x - X) / 2.1) * Math.max(0, 1 - Math.abs(edge) / 2.9);
        circuit.push(b.id, daylight ? 0 : sub ? 1 : 0.9 - 0.29 * Math.max(window, entrance));
        const light = outer
          ? 1.11 + Math.max(0, -nx * 0.39 - nz * 0.36)
          : (roof && top) || upper
            ? 1.4
            : sub
              ? 0.69
              : 0.91;
        const glow = outer ? 0 : (0.05 + (i % 2 === 0 ? 0.06 : 0)) * (sub ? 0.28 : 1);
        const ao =
          (floor && top ? Math.min(1, 0.68 + Math.max(edge, 0) * 0.25) : 1) *
          (ny < 0 ? 0.74 : 1) *
          (ny === 0 && faces.getY(i) < 0 && !step ? 0.78 : 1);
        const v = light * ao * (tex === 4 ? 0.85 : tex === 7 ? 1.39 : tex > 51 ? 0.83 : 1);
        const warm = outer ? 0 : b.id % 3 === 1 ? 0.04 : 0.105;
        shade.push(
          v * (1 + warm) + glow,
          v * (1.02 - warm * 0.31) + glow * 0.62,
          v * (1.06 - warm * 1.26) + glow * 0.33,
        );
      }
      for (let i = 0; i < unit.index.count; i++) indices.push(start + unit.index.getX(i));
      if (p.kind === 'step') {
        box(p.x, p.y + p.h - 0.019, p.z + 0.138, p.w, 0.021, 0.027, 0xb4a47b);
      }
      if (p.kind === 'rail') {
        box(p.x, p.y + p.h, p.z, p.w + 0.05, 0.059, p.d + 0.05, 0x837968, 'concrete_wall_007', 1.2, 1.32);
      }
      if (p.kind === 'glass' || p.kind === 'door') continue;
    }
    // Recessed jambs stay in place after an impact. Avoid opaque fake windows.
    for (const p of b.pieces) {
      if (p.breakId === undefined) continue;
      const alongX = p.w > p.d,
        width = alongX ? p.w : p.d;
      function frame(offset, y, w, h, d, c) {
        box(
          p.x + (alongX ? offset : 0),
          p.y + y,
          p.z + (alongX ? 0 : offset),
          alongX ? w : d,
          h,
          alongX ? d : w,
          c,
        );
      }
      if (p.screen) {
        for (const j of [-1, 1])
          finish(p.x + j * p.w * 0.5, p.y - 0.046, p.z, 0.04, p.h + 0.071, 0.053, 0x938a75);
        finish(p.x, p.y + p.h - 0.025, p.z, p.w, 0.048, 0.051, 0x938a75);
        continue;
      }
      const trim = p.kind === 'door' ? 0x473730 : 0x334744;
      for (const s of [-1, 1]) frame(s * width * 0.5, -0.046, 0.096, p.h + 0.092, 0.276, trim);
      frame(0, p.h - 0.02, width + 0.18, 0.109, 0.283, trim);
      if (p.kind === 'glass') frame(0, -0.074, width + 0.23, 0.104, 0.39, 0xaba593);
      else {
        const facing = Math.sign(p.z - Z);
        sign(p.x, p.h + 0.164, p.z + facing * 0.116, facing, 0, 1.84, 0.304, 13);
      }
    }
    for (const s of [-1, 1]) {
      const wallZ = Z + s * D;
      for (let y of [3.1, 6.26]) {
        box(X, y, wallZ, W * 2 + 0.135, 0.14, 0.22, 0xb4aa94, 'concrete_slab_wall_02', 3, 1.46);
        box(X + s * W, y, Z, 0.21, 0.14, D * 2, 0xb4aa94, 'concrete_slab_wall_02', 3, 1.46);
      }
      const pipe = X + s * (W - 0.34);
      box(pipe, 0.05, wallZ + s * 0.081, 0.089, 6.32, 0.115, 0x374540);
      for (let y of [0.3, 1.94, 3.58, 5.31]) box(pipe, y, wallZ + s * 0.08, 0.134, 0.047, 0.16, 0x9d9982);
      // Plaques, fixed lamps, gutter brackets and the first-storey cornice.
      for (let j of [-1, 1]) {
        const panel = X + j * 1.52;
        box(panel, 1.87, wallZ + s * 0.048, 0.126, 0.55, 0.102, 0x373735);
        lens(panel, 2.085, wallZ + s * 0.138, 0.181, 0.265, 0.178, 0xffc578, 1.92, [
          panel,
          2.19,
          wallZ + s * 0.273,
          1050,
        ]);
        box(panel, 2.35, wallZ + s * 0.138, 0.25, 0.053, 0.238, 0x494e47);
      }
      box(X + s * W, 0.0, Z, 0.14, 0.28, D * 2, 0x71756f, 'concrete_wall_007', 2, 1.26);
    }
    const enter = Z - side * D;
    // Wall-mounted louvres, hoods and sash reveals stay clear of the
    // breakable window. The sill remains the actual 58 cm climb surface.
    const frameTint = [0x3c4b4b, 0x356965, 0x3c5043, 0x435362][b.trade];
    const shutter = b.trade === 2 || b.trade === 1 || b.id === 11;
    const ribbon = b.id % 3 === 2;
    for (const facing of [-side, side]) {
      const frontZ = Z + facing * D;
      if (shutter) {
        const span = b.trade === 1 ? 0.56 : 0.73;
        for (const dir of [-1, 1]) {
          const x = X + dir * (1.29 + span * 0.5);
          box(x, 3.77, frontZ + facing * 0.072, span, 2.04, 0.085, frameTint);
          for (const a of [-1, 1])
            box(x + a * (span * 0.5 - 0.037), 3.75, frontZ + facing * 0.129, 0.072, 2.09, 0.052, 0x708579);
          for (let j = 0; j < 9; j++)
            box(x, 3.8 + j * 0.23, frontZ + facing * 0.137, span - 0.133, 0.078, 0.055, 0x66766b);
        }
      } else {
        // Recessed plaster courses and hood flashing on old tenement windows.
        for (const j of [-1, 1])
          box(
            X + j * 1.25,
            3.73,
            frontZ + facing * 0.04,
            0.156,
            2.19,
            0.103,
            0xcabca1,
            'concrete_slab_wall_02',
            2,
            1.63,
          );
      }
      const head = facing === -side && ribbon ? 0.45 : 0.14;
      box(X, 5.92, frontZ + facing * head * 0.5, 2.81, 0.128, head + 0.035, ribbon ? frameTint : 0xbaa990);
      box(X, 5.87, frontZ + facing * (head + 0.02), 2.86, 0.067, 0.081, 0x565044);
      box(X, 3.647, frontZ + facing * 0.101, 2.69, 0.081, 0.266, 0x837560);
      if (b.trade === 0 || b.trade === 3) {
        const x = X + (b.id % 2 ? 1 : -1) * (W - 1.32);
        // A gridded air vent beside the upstairs window.
        box(x, 4.12, frontZ + facing * 0.083, 0.91, 0.65, 0.17, 0xc0b399);
        box(x, 4.17, frontZ + facing * 0.179, 0.69, 0.54, 0.03, 0x252e2d);
        for (let j = 0; j < 5; j++)
          box(x, 4.19 + j * 0.104, frontZ + facing * 0.212, 0.71, 0.038, 0.06, 0x756d5d);
        box(x - 0.29, 3.34, frontZ + facing * 0.067, 0.059, 0.78, 0.094, 0x564e44);
      }
    }
    if (ribbon || b.trade === 2) {
      for (const sign of [-1, 1]) box(X, 6.78, Z + sign * D, 2 * W + 0.24, 0.125, 0.19, frameTint);
    }
    // The blank stairwell wall faces the west lane. Mount the actual
    // street name and number on this face for navigation from the alley.
    const wallX = X - W - 0.026;
    const panelZ = Z - side * (D - 3.07);
    const panelY = b.trade === 0 ? 4.15 : 2.11;
    box(wallX, panelY - 0.055, panelZ, 0.093, 0.64, 4.24, 0x3f453c);
    {
      const base = verts.length / 3;
      for (const [u, v] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]) {
        verts.push(wallX - 0.054, panelY + 0.53 * v, panelZ + 4.13 * (u - 0.5));
        uv.push(u, v);
        shade.push(1.07, 1.04, 0.99);
        tile.push(20 + b.id);
        circuit.push(b.id, 0);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    for (const s of [-1, 1]) {
      const z = panelZ + s * 1.46;
      box(wallX - 0.11, panelY + 0.83, z, 0.34, 0.043, 0.058, 0x434346);
      box(wallX - 0.24, panelY + 0.76, z, 0.18, 0.091, 0.37, 0x273b3d);
      lens(wallX - 0.24, panelY + 0.725, z, 0.12, 0.04, 0.29, 0xfee4ae, 1.57);
    }
    if (b.trade === 1) {
      const x = X + side * (W - 0.69);
      box(x, 3.58, enter - side * 0.115, 0.81, 0.82, 0.185, 0x12443b);
      for (const upright of [true, false])
        lens(
          x,
          upright ? 3.66 : 3.89,
          enter - side * 0.23,
          upright ? 0.194 : 0.64,
          upright ? 0.64 : 0.194,
          0.049,
          0x97ffc7,
          1.75,
          null,
          true,
        );
    }
    // Shallow display cases on solid wall panels beside the open street door.
    const retail = Math.abs(Z) > 46 || (b.id % 4 === 0 && !b.basement);
    if (retail) {
      const span = W - 2.12;
      for (const j of [-1, 1]) {
        const x = X + j * (1.74 + span * 0.5),
          z = enter - side * 0.051,
          col = b.id % 2 ? 0x154135 : 0x692c23;
        // Both windows reflect the same business. Keep the original produce
        // stalls on the market streets and use stock panels on the others.
        if (b.trade === 2) front(x, z, -side, 0, 0.12, span, 2.34, 2 + Number(j > 0), 1.32, 'market');
        else {
          plaque(x, 0.12, z, span, 2.34, -side, 11 + b.trade, j < 0 ? 0.94 : 1.09, false);
          // The second window is a close view of another portion of stock.
          if (j > 0) {
            for (let i = uv.length - 8; i < uv.length; i += 2) {
              uv[i] = uv[i] * 0.68 + 0.085;
              uv[i + 1] = uv[i + 1] * 0.78 + 0.2;
            }
          }
          for (const k of [-1, 1])
            box(x + k * span * 0.18, 0.12, z - side * 0.034, 0.046, 2.34, 0.042, 0x344240);
          box(x, 1.19, z - side * 0.034, span, 0.062, 0.045, 0x344240);
        }
        for (const i of [-1, 1]) box(x + i * span * 0.5, 0.07, z, 0.079, 2.52, 0.116, col);
        box(x, 0.04, z, span + 0.05, 0.11, 0.14, 0xb3a285);
        box(x, 2.49, z - side * 0.34, span + 0.13, 0.12, 0.83, col);
        for (let i = 0; i < 9; i++)
          box(
            x + (span * (i - 4)) / 9,
            2.34,
            z - side * 0.735,
            span / 9 + 0.004,
            0.21,
            0.059,
            i % 2 ? col : 0xe1cb9c,
          );
        lens(x, 2.42, z - side * 0.24, span * 0.83, 0.054, 0.12, 0xffd895, 1.65);
      }
    }
    box(X, 2.68, enter - side * 0.28, 3.28, 0.12, 0.68, accent);
    box(X, 2.57, enter - side * 0.61, 3.33, 0.19, 0.078, accent);
    box(X, 2.55, enter - side * 0.632, 3.35, 0.04, 0.089, 0xcfc4a9);
    plaque(X, 2.68, enter - side * 0.66, 3.24, 0.37, -side, 20 + b.id, 1.2, false);
    for (let y = b.basement ? -3.2 : 0; y < 6; y += LEVEL) {
      const sX = b.stairX - 0.79;
      beam([sX, y + 0.92, Z + 2.39], [sX, y + 4.12, Z - 2.39], 0.045, 0x87684b);
      for (const s of [-1, 1]) {
        const lX = X + 0.65,
          lZ = Z + s * (D - 1.73);
        box(lX, y + 2.92, lZ, 0.83, 0.108, 0.22, 0x404443);
        lens(lX, y + 2.886, lZ, 0.739, 0.055, 0.161, y < 0 ? 0x89bfcc : 0xf9c088, 1.88, [
          lX,
          y + 2.85,
          lZ,
          940,
        ]);
        const place = X + W - 0.25;
        // Cast iron wall radiators inset well inside the controller margin.
        box(place, y + 0.138, Z + s * 2.29, 0.092, 0.44, 1.375, 0x2c3534);
        for (let k = -5; k < 6; k++)
          box(place - 0.036, y + 0.125, Z + s * 2.29 + k * 0.119, 0.08, 0.418, 0.066, 0x6e7569);
        const zz = Z + s * 0.093;
        const xx = X + (W + 0.87) * 0.5;
        const panel = b.panels.find((p) => p.side === s && p.floor === y);
        if (panel) {
          const ind = panel.kind === 'cabinet',
            span = panel.w,
            height = panel.h,
            base = panel.y;
          const trim = ind ? 0x434d4d : 0x452517;
          fitting(panel);
          for (const j of [-1, 1]) {
            box(xx + j * span * 0.5, base, zz + s * 0.038, 0.082, height, 0.16, trim);
            box(xx, base + (j > 0 ? height : 0), zz + s * 0.062, span + 0.15, 0.068, 0.19, trim);
          }
          if (ind) {
            const sx = xx + s * span * 0.296,
              sy = base + height * 0.52;
            // A small amber telltale faces into the same room as the breaker.
            box(sx, sy - 0.026, zz + s * 0.095, 0.19, 0.102, 0.032, 0x212a2b);
            lens(sx, sy, zz + s * 0.119, 0.121, 0.05, 0.028, 0xffad42, 2.24, [
              sx,
              sy + 0.025,
              zz + s * 0.141,
              136,
            ]);
          }
        } else {
          box(xx, y + 1.09, zz, 1.32, 1.17, 0.058, 0x543c2a);
          box(xx, y + 1.15, zz + s * 0.035, 1.22, 1.05, 0.032, 0xdec7a6, 'plywood', 1.7, 1.18);
          for (let j = -1; j <= 1; j++)
            box(
              xx + j * 0.342,
              y + 1.374,
              zz + s * 0.071,
              0.276,
              0.472,
              0.016,
              j === 0 ? 0x79877b : 0xb1ad98,
            );
        }
        sign(X - 0.42, y + 2.665, Z + s * 0.084, s, 0, 2.015, 0.29, y < 0 ? 4 : y === 0 ? 5 : 7);
      }
    }
    // Narrow runners and worn threshold strips stay flush with the walkable
    // slabs. Never bridge the open stair shaft, even over a cellar entrance.
    const rugColor = [0x706356, 0x457060, 0x81433a, 0x425961][b.trade];
    const threshold = Z - side * (D - 1.11);
    finish(X, 0.003, threshold, 1.58, 0.009, 0.94, 0x3b403f);
    for (let j = -3; j <= 3; j++)
      finish(X, 0.012, threshold + j * 0.112, 1.49, 0.006, 0.054, j % 2 ? 0x64635a : 0x555953);
    if (b.id % 3 !== 1) {
      finish(X, LEVEL + 0.002, Z, 1.38, 0.008, 5.97, rugColor);
      for (const j of [-1, 1]) {
        finish(X + j * 0.59, LEVEL + 0.01, Z, 0.058, 0.004, 5.77, 0xb99f76);
        finish(X, LEVEL + 0.01, Z + j * 2.88, 1.24, 0.004, 0.062, 0xb99f76);
      }
    }
    const mesh = new T.BufferGeometry();
    for (const [name, data, n] of [
      ['position', verts, 3],
      ['uv', uv, 2],
      ['shade', shade, 3],
      ['tile', tile, 1],
      ['circuit', circuit, 2],
    ])
      mesh.setAttribute(name, new T.Float32BufferAttribute(data, n));
    mesh.setIndex(indices);
    mesh.computeBoundingSphere();
    const shell = new T.Mesh(mesh, material);
    shell.name = b.title;
    scene.add(shell);
  }
  unit.dispose();
  // A single soft contact pass anchors solid fixtures to their own storey.
  const contact = new T.BufferGeometry();
  contact.setAttribute('position', new T.Float32BufferAttribute(shadowVertices, 3));
  contact.setAttribute('bounds', new T.Float32BufferAttribute(shadowBounds, 4));
  const shadeMaterial = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    vertexShader: `attribute vec4 bounds;varying vec4 edge;
      void main(){edge=bounds;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec4 edge;
      void main(){float d=length(max(abs(edge.xy)-edge.zw,vec2(0.)));
        gl_FragColor=vec4(.018,.021,.024,.61*(1.-smoothstep(-.06,.33,d)));}`,
  });
  const shadowMesh = new T.Mesh(contact, shadeMaterial);
  shadowMesh.name = 'Furniture contact shadows';
  shadowMesh.renderOrder = -2;
  scene.add(shadowMesh);
  const points = new T.BufferGeometry();
  points.setAttribute('position', new T.Float32BufferAttribute(halos, 3));
  points.setAttribute('circuit', new T.Float32BufferAttribute(haloCircuit, 2));
  points.setAttribute('tint', new T.Float32BufferAttribute(haloColor, 3));
  const glow = new T.ShaderMaterial({
    uniforms: { voltage },
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    vertexShader: `attribute vec2 circuit;attribute vec3 tint;
    uniform float voltage[${BUILDINGS.length}];varying vec3 color;
    void main(){
      vec4 v=modelViewMatrix*vec4(position,1.);
      gl_Position=projectionMatrix*v;
      float on=voltage[int(circuit.x)];
      gl_PointSize=clamp(circuit.y/max(.1,-v.z),2.,128.)*on;
      color=tint*on;
    }`,
    fragmentShader: `varying vec3 color;
      void main(){
        float a=max(0.,1.-length(gl_PointCoord-.5)*2.);
        gl_FragColor=vec4(color,a*a*.29);
      }`,
  });
  scene.add(new T.Points(points, glow));
  const openings = makeOpenings(scene, photo, voltage);
  let previousPower = 0,
    readyMask = 0;
  return {
    ...openings,
    flash,
    sync(broken, powerOff = 0, aidMask = 0) {
      openings.sync(broken);
      if (readyMask !== aidMask) {
        readyMask = aidMask;
        for (let i = 0; i < aidReady.value.length; i++) aidReady.value[i] = aidMask & (1 << i) ? 0 : 1;
      }
      if (powerOff === previousPower) return;
      previousPower = powerOff;
      for (let i = 0; i < voltage.value.length; i++) voltage.value[i] = powerOff & (1 << i) ? 0 : 1;
    },
  };
}

function makeOpenings(scene, photo, voltage) {
  const doorCircuits = new Map(BUILDINGS.map((b) => [b.pieces.find((p) => p.kind === 'door').breakId, b.id]));
  const pose = new T.Object3D(),
    panels = [];
  for (const glass of [false, true]) {
    const parts = BREAKABLES.filter((p) => (p.kind === 'glass') === glass);
    const mat = new T.ShaderMaterial({
      transparent: glass,
      depthWrite: !glass,
      uniforms: {
        voltage,
        albedo: { value: photo(glass ? 'quay' : 'interior') },
        ...(glass
          ? { sky: { value: photo('crossing-sky') }, smear: { value: photo('concrete_wall_007') } }
          : {}),
      },
      vertexShader: `varying vec2 st;varying vec3 pos;varying float shade;
     ${glass ? '' : `attribute float address;uniform float voltage[${BUILDINGS.length}];`}
     void main(){st=uv;pos=(instanceMatrix*vec4(position,1.)).xyz;
        ${glass ? 'shade=1.;' : 'shade=normal.z*pos.z<0.?voltage[int(address)]:1.;'}
        gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);}`,
      fragmentShader: `uniform sampler2D albedo,sky,smear;varying vec2 st;varying vec3 pos;varying float shade;
     void main(){${
       glass
         ? `
       vec3 ray=normalize(pos-cameraPosition);
       vec3 n=normalize(cross(dFdx(pos),dFdy(pos)));
       vec3 bounce=reflect(ray,n);
       float angle=abs(dot(n,ray));
       vec2 uv=fract(vec2(bounce.x+bounce.z,bounce.y)*.42+pos.xy*.021);
       vec3 block=texture2D(albedo,uv*.486+vec2(.505,.504)).rgb;
       vec3 cloud=texture2D(sky,vec2(.41+.34*(bounce.x-bounce.z),.505+.34*bounce.y)).rgb;
       vec2 s=abs(st-.5);
       float dust=texture2D(smear,st*vec2(.84,.34)).r;
       float rim=max(s.x,s.y);
       float ledge=step(min(s.x,abs(s.y-.24)),.010)+step(.477,rim);
       float fresnel=pow(1.-angle,3.);
       float shine=.17+.46*fresnel+.14*smoothstep(.41,.48,rim)+.18*dust;
       vec3 col=mix(block,cloud,smoothstep(.02,.37,bounce.y));
       gl_FragColor=ledge>.5?vec4(.11,.157,.148,.95):vec4(col*.91+vec3(.048,.105,.135),shine);
     `
         : `
       vec3 col=texture2D(albedo,vec2(.505,.004)+.489*st).rgb;
       gl_FragColor=vec4(col*(1.34-.48*abs(st.y-.52))*mix(vec3(.31,.39,.5),vec3(1.),shade),1.);
     `
     }}`,
    });
    const m = new T.InstancedMesh(new T.BoxGeometry(), mat, parts.length);
    m.frustumCulled = false;
    scene.add(m);
    const address = glass ? null : new T.InstancedBufferAttribute(new Float32Array(parts.length), 1);
    if (address) m.geometry.setAttribute('address', address);
    panels.push({ m, parts, address });
  }
  let previous;
  function sync(broken = []) {
    const key = broken.join(',');
    if (previous === key) return;
    previous = key;
    for (const { m, parts, address } of panels) {
      let n = 0;
      for (const p of parts) {
        if (broken.includes(p.breakId)) continue;
        pose.position.set(p.x, p.y + p.h * 0.5, p.z);
        pose.scale.set(p.w, p.h, p.d);
        pose.updateMatrix();
        if (address) address.setX(n, doorCircuits.get(p.breakId));
        m.setMatrixAt(n++, pose.matrix);
      }
      if (address) address.needsUpdate = true;
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
    }
  }
  sync();
  const shards = new T.InstancedMesh(
    new T.TetrahedronGeometry(1),
    new T.MeshBasicMaterial({ toneMapped: false }),
    96,
  );
  shards.frustumCulled = false;
  shards.count = 0;
  scene.add(shards);
  const chips = [],
    color = new T.Color();
  function hit(e) {
    const p = BREAKABLES[e.breakId];
    if (!p) return;
    const glass = p.kind === 'glass';
    for (let j = 0; j < 25; j++) {
      const x = p.x + (Math.random() - 0.5) * p.w,
        z = p.z + (Math.random() - 0.5) * p.d;
      const floor = Math.round(p.y / LEVEL) * LEVEL;
      chips.push({
        x,
        y: p.y + Math.random() * p.h,
        z,
        floor,
        u: 4 * Math.random() - 2,
        v: 2.4 * Math.random(),
        w: 4 * Math.random() - 2,
        t: 0,
        span: glass ? 0.045 + 0.107 * Math.random() : 0.096 + 0.24 * Math.random(),
        c: glass ? (j % 2 ? 0x97bcc3 : 0xe1e6de) : j % 2 ? 0x28524e : 0x7b6141,
      });
    }
    if (chips.length > 96) chips.splice(0, chips.length - 96);
  }
  function frame(dt, reduced) {
    if (!chips.length && shards.count === 0) return;
    if (reduced) chips.length = 0;
    let n = 0;
    for (let i = chips.length - 1; i >= 0; i--) {
      const p = chips[i];
      p.t += dt;
      if (p.t > 1.8) {
        chips.splice(i, 1);
        continue;
      }
      if (p.y > p.floor + 0.018) {
        p.v -= dt * 12.2;
        p.x += p.u * dt;
        p.z += p.w * dt;
        p.y = Math.max(p.floor + 0.018, p.y + p.v * dt);
      }
      const a = p.y > p.floor + 0.018 ? p.t * 7 : 0;
      pose.rotation.set(a, p.u + a, a * 1.2);
      pose.position.set(p.x, p.y, p.z);
      const r = p.span * Math.min(1, 3 * (1.8 - p.t));
      pose.scale.set(r, 0.1 * r, 0.64 * r);
      pose.updateMatrix();
      shards.setMatrixAt(n, pose.matrix);
      shards.setColorAt(n++, color.setHex(p.c));
    }
    pose.rotation.set(0, 0, 0);
    shards.count = n;
    shards.instanceMatrix.needsUpdate = true;
    if (shards.instanceColor) shards.instanceColor.needsUpdate = true;
  }
  return { sync, hit, frame };
}
