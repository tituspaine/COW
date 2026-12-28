import os
ABD=float(os.environ.get('ABD',-6));FAN=float(os.environ.get('FAN',7))
# Loads the CC0 MakeHuman body, applies targets, converts to game axes and
# poses it on COW's own skeleton.
import numpy as np, json, gzip, re
D='/home/claude/work/mpfb2/src/mpfb/data/'
def load():
    v=[];groups={};faces=[];g=None;uv=[]
    for l in open(D+'3dobjs/base.obj'):
        if l.startswith('v '): v.append([float(x) for x in l.split()[1:4]])
        elif l.startswith('g '): g=l[2:].strip(); groups.setdefault(g,[])
        elif l.startswith('f '):
            f=[int(p.split('/')[0])-1 for p in l.split()[1:]]
            groups[g].append(f)
    return np.array(v),groups
def target(v,path,w):
    for l in gzip.open(D+'targets/'+path+'.target.gz','rt'):
        if l.startswith('#') or not l.strip(): continue
        a=l.split(); i=int(a[0]); v[i]+=w*np.array([float(x) for x in a[1:4]])
def human(muscle=.75):
    v,g=load()
    target(v,'macrodetails/caucasian-male-young',.6); target(v,'macrodetails/african-male-young',.4)
    target(v,'macrodetails/universal-male-young-maxmuscle-averageweight',muscle)
    target(v,'macrodetails/universal-male-young-averagemuscle-averageweight',1-muscle)
    v=v*.1; v=v*np.array([-1,1,-1])
    J=lambda n: v[sorted({i for f in g['joint-'+n] for i in f})].mean(0)
    return v,g,J
WMAP=[('root',0),('pelvis',0),('spine05',0),('spine04',0),('spine',1),('clavicle',1),('shoulder',1),('breast',1),('neck01',1),
 ('upperarm','U'),('lowerarm','F'),('wrist','H'),('metacarpal','H'),('finger','H'),('upperleg','T'),('lowerleg','S'),('foot','A'),('toe','A')]
SLOT={'L':{'U':10,'F':11,'H':12,'T':4,'S':5,'A':6},'R':{'U':13,'F':14,'H':15,'T':7,'S':8,'A':9}}
def weights(n):
    w=json.load(open(D+'rigs/standard/weights.default.json'))['weights']; W=np.zeros((n,20))
    for name,l in w.items():
        s=2
        for k,t in WMAP:
            if name.startswith(k): s=t if isinstance(t,int) else SLOT[name[-1]][t]; break
        for i,x in l: W[i,s]+=x
    t=W.sum(1,keepdims=True); W[t[:,0]==0,1]=1; W/=W.sum(1,keepdims=True); return W
BIND={0:(0,.987,0),1:(0,.987,0),2:(0,1.535,-.038),4:(-.099,.94,0),5:(-.099,.516,0),6:(-.099,.092,0),7:(.099,.94,0),8:(.099,.516,0),9:(.099,.092,0),
10:(-.204,1.422,-.012),11:(-.162,1.256,-.277),12:(.044,1.362,-.555),13:(.204,1.422,-.012),14:(.273,1.18,-.126),15:(.096,1.334,-.305)}
WRIST={12:(.040,1.352,-.512),15:(.152,1.322,-.247)}
def rot(a,b):
    a=a/np.linalg.norm(a);b=b/np.linalg.norm(b);c=np.cross(a,b);d=a@b
    K=np.array([[0,-c[2],c[1]],[c[2],0,-c[0]],[-c[1],c[0],0]]); return np.eye(3)+K+K@K/(1+d)
def pose(v,J,W,arms=True):
    """returns posed v, scale"""
    hip=(J('l-upper-leg')+J('r-upper-leg'))/2; ank=(J('l-ankle')+J('r-ankle'))/2
    s=(.94-.092)/(hip[1]-ank[1])
    M={}
    def seg(slot,a,b,A,B,twist=None):
        A=np.array(A,float);B=np.array(B,float); d=b-a;L=np.linalg.norm(d);u=d/L
        R=rot(d,B-A); k=np.linalg.norm(B-A)/(L*s)
        S=s*(np.eye(3)+(k-1)*np.outer(u,u)); X=R@S
        if twist:
            ax=(B-A)/np.linalg.norm(B-A);K=np.array([[0,-ax[2],ax[1]],[ax[2],0,-ax[0]],[-ax[1],ax[0],0]])
            X=(np.eye(3)+np.sin(twist)*K+(1-np.cos(twist))*K@K)@X
        M[slot]=(X,A-X@a)
    for side,o in (('l',4),('r',7)):
        seg(o,J(side+'-upper-leg'),J(side+'-knee'),BIND[o],BIND[o+1]); seg(o+1,J(side+'-knee'),J(side+'-ankle'),BIND[o+1],BIND[o+2])
        X=s*np.eye(3); M[o+2]=(X,np.array(BIND[o+2])-X@J(side+'-ankle'))
    sh=(J('l-shoulder')+J('r-shoulder'))/2
    ky=(1.422-.94)/((sh[1]-hip[1])*s)
    X=s*np.diag([1,ky,1]); t=np.array([0,.94-ky*s*hip[1],-.0-s*(hip[2]*.4+sh[2]*.6)]); M[0]=M[1]=(X,t)
    eye=(J('l-eye')+J('r-eye'))/2
    X=s*np.eye(3)*1.0; M[2]=(X,np.array([0,1.657,-.156])-X@eye)
    if arms:
        for side,o in (('l',10),('r',13)):
            seg(o,J(side+'-shoulder'),J(side+'-elbow'),BIND[o],BIND[o+1]); seg(o+1,J(side+'-elbow'),J(side+'-hand'),BIND[o+1],WRIST[o+2])
            M[o+2]=(M[o+1][0],np.array(WRIST[o+2])-M[o+1][0]@J(side+'-hand'))
    out=np.zeros_like(v)
    for k,(X,t) in M.items(): out+=W[:,k:k+1]*(v@X.T+t)
    return out,s,M

def unit(a): a=np.asarray(a,float); return a/np.linalg.norm(a)
def turn(axis,ang):
    k=unit(axis);K=np.array([[0,-k[2],k[1]],[k[2],0,-k[0]],[-k[1],k[0],0]]); return np.eye(3)+np.sin(ang)*K+(1-np.cos(ang))*K@K
GRIP={ # wrist to knuckle, palm normal, finger curls in degrees (thumb first)
 'l':dict(d=(.80,.16,-.58),n=(-.10,1,.12),curl={2:(22,62,42),3:(28,64,44),4:(34,62,44),5:(40,58,42)},thumb=(-4,6,16),abd=ABD,fan=FAN,spread=.55),
 'r':dict(d=(-.16,.20,-.97),n=(-1,-.02,.16),curl={2:(22,46,26),3:(56,82,48),4:(60,84,50),5:(62,84,50)},thumb=(18,26,30),spread=.25)}
def handpose(v,J,g,side,s):
    """a gripping hand, in game space at the wrist target"""
    from json import load as L
    w=L(open(D+'rigs/standard/weights.default.json'))['weights']; S=side.upper(); H=J(side+'-hand')
    fj=lambda k,j: J('%s-finger-%d-%d'%(side,k,j))
    d0=unit(fj(3,1)-H); a0=fj(2,1)-fj(5,1); a0=unit(a0-d0*(a0@d0)); n0=np.cross(d0,a0)
    tip=fj(3,4)-fj(3,2); 
    if tip@n0<(fj(3,2)-fj(3,1))@n0/np.linalg.norm(fj(3,2)-fj(3,1))*np.linalg.norm(tip): n0=-n0
    B=np.stack([d0,a0,n0],1); G=GRIP[side]
    d1=unit(G['d']); n1=np.array(G['n'],float); n1=unit(n1-d1*(n1@d1)); a1=np.cross(n1,d1) if np.dot(np.cross(n0,d0),a0)>0 else np.cross(d1,n1)
    R=np.stack([d1,a1,n1],1)@B.T
    ids=set(); W={}
    def ww(name):
        a=np.zeros(len(v))
        for n,l in w.items():
            if n==name or (name.endswith('*') and n.startswith(name[:-1]) and n.endswith('.'+S)):
                for i,x in l: a[i]+=x
        return a
    base=ww('wrist*')+ww('metacarpal*'); fore=ww('lowerarm02*')
    T=[(base,np.eye(3),np.zeros(3))]
    for k in range(1,6):
        C=np.eye(3); t=np.zeros(3) # cumulative transform in MH space
        for j in range(3):
            c=fj(k,j+1); ax=np.cross(d0,n0)
            if k==1:
                seg=unit(fj(1,j+2)-c); ang=G['thumb'][j]; ax=np.cross(seg,unit(n0*.6+a0*(-.1)+d0*.35))
            else: ang=G['curl'][k][j]
            r=turn(ax,np.radians(ang)); 
            if k==1 and j==0: r=turn(d0,np.radians(G.get('abd',0)))@turn(n0,np.radians(G.get('fan',0)))@r
            C2=C@r; t2=C@(c-r@c)+t; C,t=C2,t2
            T.append((ww('finger%d-%d.%s'%(k,j+1,S)),C,t))
    tot=sum(a for a,_,_ in T); out=np.zeros_like(v)
    for a,C,t in T: out+=a[:,None]*(v@C.T+t)
    ok=tot>0; out[ok]/=tot[ok][:,None]; out[~ok]=v[~ok]
    # blend the open end into the wrist
    out=(out-H)@R.T*s*1.04+np.array(WRIST[12 if side=='l' else 15])
    return out,(tot>.35)
