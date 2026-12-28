// Final picture: smooth edges, contact shading, glow, grading and film grain.
// The scene renders into a multisampled buffer that keeps the same colour
// encoding as the screen, so existing materials look the same inside it.
import * as T from 'three';
const quad = `varying vec2 uv0;void main(){uv0=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}`;
function pass(fragmentShader, uniforms) {
  return new T.ShaderMaterial({
    vertexShader: quad,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}
export const WEAPON_DEPTH = 0.45;
export function createFinish(renderer) {
  const triangle = new T.BufferGeometry();
  triangle.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new T.Mesh(triangle);
  mesh.frustumCulled = false;
  const stage = new T.Scene();
  stage.add(mesh);
  const camera = new T.Camera();
  let main = null,
    small = [],
    wide = 0,
    high = 0;
  const texel = { value: new T.Vector2() },
    tiny = { value: new T.Vector2() };
  const bright = pass(
    `varying vec2 uv0;uniform sampler2D image;uniform vec2 texel;
    void main(){vec3 c=vec3(0.);
      for(int i=0;i<4;i++){vec2 o=vec2(i<2?-1.:1.,(i==0||i==2)?-1.:1.);c+=min(texture2D(image,uv0+o*texel).rgb,vec3(1.));}
      c*=.25;float l=max(c.r,max(c.g,c.b));
      gl_FragColor=vec4(c*smoothstep(.8,1.,l),1.);}`,
    { image: { value: null }, texel },
  );
  const blur = pass(
    `varying vec2 uv0;uniform sampler2D image;uniform vec2 dir;
    void main(){vec3 c=texture2D(image,uv0).rgb*.204;
      c+=(texture2D(image,uv0+dir*1.41).rgb+texture2D(image,uv0-dir*1.41).rgb)*.304;
      c+=(texture2D(image,uv0+dir*3.29).rgb+texture2D(image,uv0-dir*3.29).rgb)*.094;
      gl_FragColor=vec4(c,1.);}`,
    { image: { value: null }, dir: { value: new T.Vector2() } },
  );
  const contactPass = pass(
    `varying vec2 uv0;uniform highp sampler2D depth;uniform vec2 texel,lens;
    float metres(float z){return 9.7930/(178.-z*177.945);}
    vec3 place(vec2 uv,float z){return vec3((uv*2.-1.)*lens*z,z);}
    void main(){float open=1.;
      float raw=texture2D(depth,uv0).r;
      if(raw>${WEAPON_DEPTH.toFixed(2)} && raw<.9999){
        float z=metres(raw);
        if(z<42.){
          vec3 p=place(uv0,z);
          float zx=metres(texture2D(depth,uv0+vec2(texel.x*2.,0.)).r),zx2=metres(texture2D(depth,uv0-vec2(texel.x*2.,0.)).r);
          float zy=metres(texture2D(depth,uv0+vec2(0.,texel.y*2.)).r),zy2=metres(texture2D(depth,uv0-vec2(0.,texel.y*2.)).r);
          vec3 ex=abs(zx-z)<abs(zx2-z)?place(uv0+vec2(texel.x*2.,0.),zx)-p:p-place(uv0-vec2(texel.x*2.,0.),zx2);
          vec3 ey=abs(zy-z)<abs(zy2-z)?place(uv0+vec2(0.,texel.y*2.),zy)-p:p-place(uv0-vec2(0.,texel.y*2.),zy2);
          vec3 n=normalize(cross(ex,ey));if(n.z>0.)n=-n;
          float turn=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2832,sum=0.;
          vec2 reach=clamp(.42/(z*lens),vec2(0.),vec2(.12));
          for(int i=0;i<9;i++){
            float k=(float(i)+.6)/9.,a=turn+float(i)*2.39996;
            vec2 uv=uv0+vec2(cos(a),sin(a))*reach*sqrt(k);
            float r2=texture2D(depth,uv).r;
            if(r2<${WEAPON_DEPTH.toFixed(2)})continue;
            vec3 d=place(uv,metres(r2))-p;
            float l=length(d);
            sum+=max(0.,dot(n,d)/(l+.001)-.12)*(1.-smoothstep(.25,.62,l));
          }
          open=1.-min(.52,sum*.21)*(1.-smoothstep(24.,42.,z));
        }
      }
      gl_FragColor=vec4(open);
    }`,
    { depth: { value: null }, texel, lens: { value: new T.Vector2() } },
  );
  const compose = pass(
    `varying vec2 uv0;
    uniform sampler2D image,glow,shade;uniform highp sampler2D depth;
    uniform vec2 texel;uniform float clock,occlusion,grain;uniform vec3 shadowTint,lightTint;
    float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
    void main(){
      vec3 c=texture2D(image,uv0).rgb;
      // Restore the fine contrast lost to a reduced drawing resolution.
      vec3 around=texture2D(image,uv0+vec2(texel.x,0.)).rgb+texture2D(image,uv0-vec2(texel.x,0.)).rgb
        +texture2D(image,uv0+vec2(0.,texel.y)).rgb+texture2D(image,uv0-vec2(0.,texel.y)).rgb;
      c+=clamp(c-around*.25,-.06,.06)*.55;
      #ifdef CONTACT
      vec2 half2=texel*2.;
      float open=(texture2D(shade,uv0+half2*vec2(-1.,-1.)).r+texture2D(shade,uv0+half2*vec2(1.,-1.)).r
        +texture2D(shade,uv0+half2*vec2(-1.,1.)).r+texture2D(shade,uv0+half2).r)*.25;
      if(texture2D(depth,uv0).r>${WEAPON_DEPTH.toFixed(2)})c*=mix(1.,open,occlusion);
      #endif
      c+=texture2D(glow,uv0).rgb*vec3(.25,.225,.2);
      float l=dot(c,vec3(.2126,.7152,.0722));
      c=mix(vec3(l),c,.94);
      c*=mix(shadowTint,lightTint,smoothstep(.06,.72,l));
      c=mix(c,c*c*(3.-2.*c),.17);
      c=c*.975+vec3(.013,.015,.019);
      vec2 e=uv0-.5;
      c*=1.-dot(e,e)*.42;
      c+=(hash(gl_FragCoord.xy+fract(clock)*417.)-.5)*grain*(1.-l*.6);
      gl_FragColor=vec4(c,1.);
    }`,
    {
      image: { value: null },
      glow: { value: null },
      depth: { value: null },
      texel,
      shade: { value: null },
      clock: { value: 0 },
      occlusion: { value: 1 },
      grain: { value: 0.028 },
      shadowTint: { value: new T.Vector3(0.95, 0.995, 1.06) },
      lightTint: { value: new T.Vector3(1.035, 1.005, 0.965) },
    },
  );
  function release() {
    main?.depthTexture.dispose();
    main?.dispose();
    for (const t of small) t.dispose();
    main = null;
    small = [];
  }
  function fit(w, h) {
    if (main && w === wide && h === high) return;
    release();
    wide = w;
    high = h;
    main = new T.WebGLRenderTarget(w, h, {
      samples: 4,
      depthTexture: new T.DepthTexture(w, h, T.UnsignedIntType),
      stencilBuffer: false,
      generateMipmaps: false,
      minFilter: T.LinearFilter,
    });
    main.isXRRenderTarget = true;
    main.texture.colorSpace = T.SRGBColorSpace;
    main.texture.internalFormat = 'RGBA8';
    for (let i = 0; i < 2; i++)
      small.push(new T.WebGLRenderTarget(Math.max(1, w >> 2), Math.max(1, h >> 2), { depthBuffer: false }));
    small.push(new T.WebGLRenderTarget(Math.max(1, w >> 1), Math.max(1, h >> 1), { depthBuffer: false }));
    texel.value.set(1 / w, 1 / h);
    tiny.value.set(4 / w, 4 / h);
  }
  function draw(material, target) {
    mesh.material = material;
    renderer.setRenderTarget(target);
    renderer.render(stage, camera);
  }
  const size = new T.Vector2();
  return {
    begin() {
      renderer.getDrawingBufferSize(size);
      fit(size.x, size.y);
      renderer.setRenderTarget(main);
    },
    end(view, clock, contact, reduced) {
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      bright.uniforms.image.value = main.texture;
      draw(bright, small[0]);
      blur.uniforms.image.value = small[0].texture;
      blur.uniforms.dir.value.set(tiny.value.x, 0);
      draw(blur, small[1]);
      blur.uniforms.image.value = small[1].texture;
      blur.uniforms.dir.value.set(0, tiny.value.y);
      draw(blur, small[0]);
      const half = Math.tan((view.fov * Math.PI) / 360);
      if (contact) {
        contactPass.uniforms.depth.value = main.depthTexture;
        contactPass.uniforms.lens.value.set(half * view.aspect, half);
        draw(contactPass, small[2]);
      }
      if (!!compose.defines.CONTACT !== contact) {
        if (contact) compose.defines.CONTACT = 1;
        else delete compose.defines.CONTACT;
        compose.needsUpdate = true;
      }
      const u = compose.uniforms;
      u.image.value = main.texture;
      u.depth.value = main.depthTexture;
      u.glow.value = small[0].texture;
      u.shade.value = small[2].texture;
      u.clock.value = reduced ? 0 : clock % 10;
      draw(compose, null);
      renderer.autoClear = auto;
    },
    release,
  };
}
