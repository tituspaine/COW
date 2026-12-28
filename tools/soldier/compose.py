import sys,numpy as np,cv2
SET=sys.argv[1]; OUT=int(sys.argv[2]); d=np.load(SET+'.npz'); rng=np.random.default_rng(7)
N=cv2.imread('/tmp/%s_N.png'%SET)[:,:,::-1].astype(np.float32)/255; A=cv2.imread('/tmp/%s_A.png'%SET)[:,:,0].astype(np.float32)/255; S=N.shape[0]
P,UV,mat,I=d['near_p'],d['near_uv'],d['near_mat'],d['near_i'].reshape(-1,3); NN=d['near_n']
pos=np.zeros((S,S,3),np.float32); mid=np.full((S,S),-1,np.int16); nor=np.zeros((S,S,3),np.float32)
xy=UV*[S,-S]+[0,S]
for t in I:
    a,b,c=xy[t]; x0,y0=np.floor(np.minimum(np.minimum(a,b),c)-3).astype(int); x1,y1=np.ceil(np.maximum(np.maximum(a,b),c)+3).astype(int); x0,y0=max(x0,0),max(y0,0); x1,y1=min(x1,S),min(y1,S)
    if x1<=x0 or y1<=y0: continue
    X,Y=np.meshgrid(np.arange(x0,x1)+.5,np.arange(y0,y1)+.5); D=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1])
    if abs(D)<1e-6: continue
    w1=((X-a[0])*(c[1]-a[1])-(c[0]-a[0])*(Y-a[1]))/D; w2=((b[0]-a[0])*(Y-a[1])-(X-a[0])*(b[1]-a[1]))/D; w0=1-w1-w2
    e=3.2/max(1.,np.sqrt(abs(D))); inn=(w0>=0)&(w1>=0)&(w2>=0); pad=(w0>-e*2)&(w1>-e*2)&(w2>-e*2)&(mid[y0:y1,x0:x1]<0); m=inn|pad
    W=np.stack([w0,w1,w2],2)[m]; pos[y0:y1,x0:x1][m]=W@P[t]; nor[y0:y1,x0:x1][m]=W@NN[t]; mid[y0:y1,x0:x1][m]=mat[t[0]]
used=mid>=0; print('coverage',used.mean())
def noise3(p,f,seed):
    r=np.random.default_rng(seed); n=64; G=r.random((n,n,n)).astype(np.float32); q=p*f+seed*3.7; i=np.floor(q).astype(int); t=q-i; t=t*t*(3-2*t); o=0
    for a in(0,1):
        for b in(0,1):
            for c in(0,1): o=o+G[(i[...,0]+a)%n,(i[...,1]+b)%n,(i[...,2]+c)%n]*(t[...,0] if a else 1-t[...,0])*(t[...,1] if b else 1-t[...,1])*(t[...,2] if c else 1-t[...,2])
    return o
def fbm(p,f,seed,o=4,g=.5): 
    s=0;t=0
    for k in range(o): s=s+noise3(p,f*2**k,seed+k)*g**k; t+=g**k
    return s/t
P3=pos; an=np.abs(nor); lead=an.argmax(2)
u=np.where(lead==0,P3[...,2],P3[...,0]); v=np.where(lead==1,P3[...,2],P3[...,1])
# layered field camouflage
q=P3*np.array([1,1.25,1]); tone=np.ones((S,S,3),np.float32)*np.array([.80,.74,.60])
for f,seed,th,col in((7.5,3,.53,(.60,.59,.45)),(9.5,11,.56,(.53,.45,.34)),(13,23,.60,(.88,.83,.70)),(15,31,.625,(.34,.33,.27))):
    m=np.clip((fbm(q,f,seed,4,.55)-th)/.022+.5,0,1)[...,None]; tone=tone*(1-m)+np.array(col)*m
fold=cv2.imread('/tmp/field.png')[512:,:512].astype(np.float32).mean(2); fold=fold-cv2.GaussianBlur(fold,(0,0),5); 
def tile(im,scale): 
    h,w=im.shape; return cv2.remap(im,((u*scale)%1*(w-1)).astype(np.float32),((-v*scale)%1*(h-1)).astype(np.float32),cv2.INTER_LINEAR)
weave=tile(fold,2.4)/255
nyl=cv2.imread('/tmp/field.png')[700:812,600:960].astype(np.float32).mean(2); nyl=nyl-cv2.GaussianBlur(nyl,(0,0),6)
grit=fbm(P3,90,51,3,.7)-.5; big=fbm(P3,5,61,4)-.5; mid_=fbm(P3,24,71,3)-.5
C=np.ones((S,S,3),np.float32)*.5
def put(k,c): m=mid==k; C[m]=(np.broadcast_to(c,(S,S,3)))[m]
cl=tone*(1+weave*1.5+grit*.28+big*.3)[...,None]
put(0,cl); put(7,cl*1.02)
g0=(.62*(1+tile(nyl,4.6)/255*2.2+grit*.3+big*.34+mid_*.16))[...,None]; put(1,g0*np.array([1,.985,.95]))
put(2,(.55*(1+grit*.3+mid_*.35))[...,None]*np.array([1,1,1.])); put(3,np.array([.74,.52,.41])*(1+mid_*.25+grit*.12)[...,None]); put(4,np.ones((S,S,3))*.5); put(5,(.92*(1+grit*.16+big*.2))[...,None]*np.ones(3))
put(6,(.62*(1+grit*.4+mid_*.5+big*.3))[...,None]*np.array([1,.9,.78])); put(8,(.6*(1+grit*.5+tile(nyl,9)/255*3+big*.2))[...,None]*np.ones(3))
# scuffed edges on hard parts, mud and dust that climb the boots and shins
A=cv2.GaussianBlur(A,(0,0),S/1400.); ao=np.clip(A,0,1)
if SET=='body':
    y=P3[...,1]; mud=np.clip(1-(y+big*.42+mid_*.16)/.40,0,1)**1.35*.72+np.clip(1-np.abs(y-.51)/.09,0,1)*(P3[...,2]<-.05)*.3*(mid_+.6)
    mud=(mud*(mid!=5)).clip(0,.8)[...,None]; C=C*(1-mud)+np.array([.47,.40,.31])*(1+grit*.4)[...,None]*mud
sh=(.24+.76*ao**1.25)[...,None]; C=C*sh
# small-scale cloth and nylon texture joins the baked folds
h=np.zeros((S,S),np.float32); h[(mid==0)|(mid==7)]=(weave*1.4)[(mid==0)|(mid==7)]; h[mid==1]=(tile(nyl,4.6)/255*2)[mid==1]; h[mid==8]=(tile(nyl,9)/255*3)[mid==8]; h[mid==6]=(mid_+grit)[mid==6]*.5
gx=cv2.Sobel(h,cv2.CV_32F,1,0)*.5*S/2048; gy=cv2.Sobel(h,cv2.CV_32F,0,1)*.5*S/2048
n=N*2-1; n[...,0]-=gx; n[...,1]+=gy; n/=np.linalg.norm(n,axis=2,keepdims=True)+1e-6
C=np.clip(C,0,1); 
def fill(im):
    m=(~used).astype(np.uint8); b=cv2.blur(im*used[...,None],(25,25)); w=cv2.blur(used.astype(np.float32),(25,25))[...,None]; o=im.copy(); k=(m==1); o[k]=(b/(w+1e-5))[k]; return o
C=fill(C); n[~used]=[0,0,1]
C=cv2.resize(C,(OUT,OUT),interpolation=cv2.INTER_AREA); n=cv2.resize(n,(OUT,OUT),interpolation=cv2.INTER_AREA); n/=np.linalg.norm(n,axis=2,keepdims=True)
c8=(np.clip(C,0,1)*255).astype(np.uint8)[:,:,::-1]; n8=((n*.5+.5)*255).round().clip(0,255).astype(np.uint8)[:,:,::-1]
nm={'body':'soldier','arms':'arms'}[SET]
cv2.imwrite(nm+'-color.webp',c8,[cv2.IMWRITE_WEBP_QUALITY,84]); cv2.imwrite(nm+'-normal.webp',n8,[cv2.IMWRITE_WEBP_QUALITY,88]); cv2.imwrite('/tmp/%s_c.png'%SET,c8); cv2.imwrite('/tmp/%s_n.png'%SET,n8)
