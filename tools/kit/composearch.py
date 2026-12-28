import numpy as np,cv2,json,gzip,struct
d=np.load('arch.npz'); names=list(d['names']); P=d['p'];N=d['n'];U=d['uv'];aid=d['aid']
rd=lambda k:cv2.imread('/tmp/arch_%s.png'%k)[:,:,::-1].astype(np.float32)/255
nm,A,C,G,M=rd('N'),rd('A')[...,0],rd('C'),rd('G')[...,0],rd('M')[...,0]; S=C.shape[0]
pos=np.zeros((S,S,3),np.float32);nor=np.zeros_like(pos);own=np.full((S,S),-1,np.int16); xy=U*[S,-S]+[0,S]
for k in range(len(aid)):
    a,b,c=xy[3*k:3*k+3]; x0,y0=np.maximum(np.floor(np.minimum(np.minimum(a,b),c)-3).astype(int),0); x1,y1=np.minimum(np.ceil(np.maximum(np.maximum(a,b),c)+3).astype(int),S)
    if x1<=x0 or y1<=y0: continue
    D=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1])
    if abs(D)<1e-6: continue
    X,Y=np.meshgrid(np.arange(x0,x1)+.5,np.arange(y0,y1)+.5); w1=((X-a[0])*(c[1]-a[1])-(c[0]-a[0])*(Y-a[1]))/D; w2=((b[0]-a[0])*(Y-a[1])-(X-a[0])*(b[1]-a[1]))/D; w0=1-w1-w2; e=5./max(1.,np.sqrt(abs(D)))
    m=((w0>=0)&(w1>=0)&(w2>=0))|((w0>-e)&(w1>-e)&(w2>-e)&(own[y0:y1,x0:x1]<0)); W=np.stack([w0,w1,w2],2)[m]; pos[y0:y1,x0:x1][m]=W@P[3*k:3*k+3]; nor[y0:y1,x0:x1][m]=W@N[3*k:3*k+3]; own[y0:y1,x0:x1][m]=aid[k]
used=own>=0; print('coverage',used.mean())
def noise3(p,f,seed):
    r=np.random.default_rng(seed); n=64; T=r.random((n,n,n)).astype(np.float32); q=p*np.asarray(f,np.float32)+seed*3.7; i=np.floor(q).astype(int); t=q-i; t=t*t*(3-2*t); o=0
    for a in(0,1):
        for b in(0,1):
            for c in(0,1): o=o+T[(i[...,0]+a)%n,(i[...,1]+b)%n,(i[...,2]+c)%n]*(t[...,0] if a else 1-t[...,0])*(t[...,1] if b else 1-t[...,1])*(t[...,2] if c else 1-t[...,2])
    return o
def fbm(p,f,seed,o=4,g=.5):
    s=0;t=0
    for k in range(o): s=s+noise3(p,np.asarray(f,np.float32)*2**k,seed+k)*g**k; t+=g**k
    return s/t
q=pos+own[...,None]*7.3; big=fbm(q,1.1,3)-.5; mid=fbm(q,9,13)-.5; fine=fbm(q,45,23,3,.7)-.5; run=fbm(q,(6,.45,6),31,4)-.5; y=pos[...,1]
paint=np.clip(M*.86/np.maximum(C.max(2),.02),0,1); glass=np.clip((G-.86)/.09,0,1); near=lambda c,w=.004:np.exp(-((C-np.array(c))**2).sum(2)/w)*(1-paint)
is_=lambda *n:np.isin(own,[names.index(x) for x in n]); wood=near([.60,.45,.29]); trim=near([.72,.68,.60]); steel=near([.62,.63,.64])+near([.16,.17,.18],.0015)+near([.82,.82,.78],.003); ware=is_('wpanel','wblank','wdoor','wroof','gantry')
ao=np.clip(cv2.GaussianBlur(A,(0,0),.8),0,1); col=C*(1+fine*.14+big*.12)[...,None]
along=pos[...,0]+pos[...,2]; gr=fbm(np.stack([along*9,y*.9,own*3.1],2),(3,3,1),41,4,.6)-.5; col*=(1+wood*(gr*1.2+mid*.4))[...,None]
gloss=G*(1-.0*glass)
# soot and rain runs on stone and steel, rust bleeding from fixings
soot=np.clip(-run*2.6+big*.5-.03,0,1)*(1-glass)*(.55*trim+.42*steel+.30*paint+.4*wood); col*=(1-soot*.62)[...,None]
rust=np.clip((fbm(q,3.1,51,5,.6)-.60+run*.25)/.06,0,1)*(1-glass)*np.clip(steel*.75+paint*ware*.55,0,1); rc=np.array([.36,.19,.10])*(1+mid*1.5+fine*.9)[...,None]; col=col*(1-rust[...,None])+rc*rust[...,None]; gloss=gloss*(1-rust)+.05*rust
film=np.clip(1-(y+big*.5)/.55,0,1)*is_('wpanel','wblank','wdoor','gantry')*(1-glass*.5)*.7; dust=np.array([.30,.27,.23]); col=col*(1-film[...,None])+dust*film[...,None]; gloss=gloss*(1-film)
g2=glass*np.clip(mid*1.4+.25,0,.45); col=col*(1-g2[...,None])+np.array([.24,.25,.25])*g2[...,None]
share=paint*(1-np.clip(rust+film,0,1)); col*=(.20+.80*ao**1.35)[...,None]
n=nm*2-1; h=(gr*wood*1.2+rust*.6+mid*rust); n[...,0]-=cv2.Sobel(h.astype(np.float32),cv2.CV_32F,1,0)*.35; n[...,1]+=cv2.Sobel(h.astype(np.float32),cv2.CV_32F,0,1)*.35; n/=np.linalg.norm(n,axis=2,keepdims=True)+1e-6
def fill(im):
    w=cv2.blur(used.astype(np.float32),(21,21)); b=cv2.blur(im*(used[...,None] if im.ndim==3 else used),(21,21)); r=b/(w[...,None] if im.ndim==3 else w).clip(1e-5); o=im.copy(); o[~used]=r[~used]; return o
col=fill(np.clip(col,0,1).astype(np.float32)); gloss=fill(gloss.astype(np.float32)); share=fill(share.astype(np.float32)); n[~used]=[0,0,1]
c8=(np.clip(col,0,1)*255).astype(np.uint8)[:,:,::-1]; n=cv2.resize(n.astype(np.float32),(1024,1024),interpolation=cv2.INTER_AREA); n/=np.linalg.norm(n,axis=2,keepdims=True); n8=((n*.5+.5)*255).round().astype(np.uint8)[:,:,::-1]; g8=(cv2.resize(gloss,(1024,1024),interpolation=cv2.INTER_AREA).clip(0,1)*255).astype(np.uint8)
O='/home/claude/cow/public/'; cv2.imwrite(O+'arch-color.webp',np.dstack([c8,(255*(.4+.6*np.clip(share,0,1))).astype(np.uint8)]),[cv2.IMWRITE_WEBP_QUALITY,80]); cv2.imwrite(O+'arch-normal.webp',n8,[cv2.IMWRITE_WEBP_QUALITY,86]); cv2.imwrite(O+'arch-gloss.webp',cv2.merge([g8]*3),[cv2.IMWRITE_WEBP_QUALITY,88]); cv2.imwrite('/tmp/ac.png',cv2.resize(c8,(1100,1100)))
blobs=[];off=0;head={}
def put(x):
    global off
    b=np.ascontiguousarray(x).tobytes(); pad=(-len(b))%4; blobs.append(b+b'\0'*pad); o=off; off+=len(b)+pad; return [o,int(x.size),{'int16':'i2','int8':'i1','uint16':'u2'}[str(x.dtype)]]
for a,k in enumerate(names):
    s=np.repeat(aid==a,3)
    if k=='cargo': # its drums are placed as separate barrel instances
        t=P.reshape(-1,3,3); s&=~np.repeat((t[...,0].min(1)>.08)&(t[...,2].min(1)>.08),3)
    SCQ=1024 if k=='gantry' else 4096; p,nn,uu=P[s],N[s],U[s]; key=np.concatenate([np.round(p*SCQ),np.round(nn*50),np.round(uu*16384)],1).astype(np.int32); _,f,inv=np.unique(key,axis=0,return_index=True,return_inverse=True)
    lo,hi=p.min(0),p.max(0); size=[float(2*max(abs(lo[0]),abs(hi[0]))),float(hi[1]),float(2*max(abs(lo[2]),abs(hi[2])))]
    head[k]=dict(p=put(np.round(p[f]*SCQ).astype(np.int16)),n=put(np.round(nn[f]/np.linalg.norm(nn[f],axis=1,keepdims=True)*127).astype(np.int8)),uv=put(np.round(np.clip(uu[f],0,1)*65535).astype(np.uint16)),i=put(inv.reshape(-1).astype(np.uint16)),size=[round(v,4) for v in size],q=SCQ); print(k,len(f),s.sum()//3,head[k]['size'])
h=json.dumps(head,separators=(',',':')).encode(); h+=b' '*((-len(h)-4)%4); z=gzip.compress(struct.pack('<I',len(h))+h+b''.join(blobs),9,mtime=0); open(O+'arch.bin','wb').write(z); print(len(z))
