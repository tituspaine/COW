import bpy, bmesh, math
from human import *; from view import *
from mathutils import Vector
from mathutils.bvhtree import BVHTree
CLOTH,GEAR,HARD,SKIN,LENS,BAND,BOOT,HELM,MASK=range(9)
parts=[]  # name, object, material, weight spec, low ratio
def add(o,mat,slot,low): parts.append((o,mat,slot,low)); return o
def apply(o):
    bpy.context.view_layer.objects.active=o
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
    return o
def mod(o,kind,**k):
    m=o.modifiers.new(kind,kind)
    for a,b in k.items(): setattr(m,a,b)
    return m
def finish(o,bevel=0,sub=0,solid=0,off=1):
    if solid: mod(o,'SOLIDIFY',thickness=solid,offset=off)
    if bevel: mod(o,'BEVEL',width=bevel,segments=3,limit_method='ANGLE',angle_limit=.7)
    if sub: mod(o,'SUBSURF',levels=sub)
    apply(o); o.data.shade_smooth(); return o
def box(name,c,size,rot=(0,0,0),bevel=.006,sub=0,taper=0):
    x,y,z=np.array(size)/2
    v=np.array([[i*x*(1-taper*(j>0)),j*y,k*z*(1-taper*(j>0))] for i in(-1,1) for j in(-1,1) for k in(-1,1)])
    f=[(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)]
    a,b,g=rot; ca,sa=math.cos(a),math.sin(a); cb,sb=math.cos(b),math.sin(b); cg,sg=math.cos(g),math.sin(g)
    R=np.array([[cb,0,sb],[0,1,0],[-sb,0,cb]])@np.array([[1,0,0],[0,ca,-sa],[0,sa,ca]])@np.array([[cg,-sg,0],[sg,cg,0],[0,0,1]])
    o=mesh(name,v@R.T+np.array(c),f)
    bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(o.data); bm.free()
    return finish(o,bevel=min(bevel,min(size)*.45),sub=sub)
def tube(name,pts,r,n=8,closed=False):
    pts=np.array(pts,float); m=len(pts); r=np.broadcast_to(r,(m,)); v=[];f=[]
    ref=np.array([0.1,.2,1.])
    for i,p in enumerate(pts):
        t=(pts[(i+1)%m] if closed or i<m-1 else p)-(pts[i-1] if closed or i else p); t/=np.linalg.norm(t)
        a=np.cross(t,ref);a/=np.linalg.norm(a);b=np.cross(t,a)
        for k in range(n): q=k/n*2*math.pi; v.append(p+r[i]*(a*math.cos(q)+b*math.sin(q)))
    for i in range(m if closed else m-1):
        for k in range(n): j=((i+1)%m)*n; f.append((i*n+k,i*n+(k+1)%n,j+(k+1)%n,j+k))
    if not closed: f+=[tuple(range(n))[::-1],tuple(range((m-1)*n,m*n))]
    return mesh(name,np.array(v),f)
def spline(pts,n):
    pts=np.array(pts,float); t=np.linspace(0,len(pts)-1,n); out=[]
    P=np.vstack([2*pts[0]-pts[1],pts,2*pts[-1]-pts[-2]])
    for x in t:
        i=min(int(x),len(pts)-2);u=x-i;a,b,c,d=P[i:i+4]
        out.append(.5*((2*b)+(c-a)*u+(2*a-5*b+4*c-d)*u*u+(3*b-a-3*c+d)*u**3))
    return np.array(out)
class Surf:
    def __init__(s,v,f): s.t=BVHTree.FromPolygons([Vector(x) for x in v],[list(map(int,q)) for q in f])
    def ray(s,o,d):
        h=s.t.ray_cast(Vector(o),Vector(d)); return None if h[0] is None else (np.array(h[0]),np.array(h[1]))
    def near(s,p): h=s.t.find_nearest(Vector(p)); return np.array(h[0]),np.array(h[1])
def ribbon(name,path,width,thick,surf=None,lift=.004,n=40,side=None,closed=False,smooth=2):
    """a strap that follows the surface along a path"""
    P=spline(path,n)
    if surf:
        Q=[];N=[]
        for p in P: q,m=surf.near(p); Q.append(q); N.append(m if (p-q)@m>=0 or np.linalg.norm(p-q)<.03 else m)
        P=np.array(Q);N=np.array(N)
        for _ in range(smooth): N[1:-1]=(N[:-2]+2*N[1:-1]+N[2:])/4; P[1:-1]=(P[:-2]+2*P[1:-1]+P[2:])/4
        N/=np.linalg.norm(N,axis=1,keepdims=True)
    else: N=np.tile(np.array(side,float),(n,1))
    T=np.gradient(P,axis=0); T/=np.linalg.norm(T,axis=1,keepdims=True); S=np.cross(N,T); S/=np.linalg.norm(S,axis=1,keepdims=True)
    v=[];f=[]
    for p,m,s in zip(P,N,S):
        for a in(-1,-.33,.33,1): v.append(p+m*lift+s*a*width/2)
    for i in range(n-1):
        for k in range(3): f.append((i*4+k,i*4+k+1,i*4+k+5,i*4+k+4))
    o=mesh(name,np.array(v),f); mod(o,'SOLIDIFY',thickness=thick,offset=1 if True else -1); 
    # orientation: make the thickness grow outwards
    e=np.array(o.data.polygons[len(f)//2].normal); w=UG([e])[0]
    if w@N[n//2]<0: o.data.flip_normals()
    mod(o,'BEVEL',width=thick*.35,segments=2,limit_method='ANGLE',angle_limit=.7); apply(o); o.data.shade_smooth(); return o
def panel(name,surf,cx,cy,w,h,front,lift,thick,power=4,nx=22,ny=26,top=0,bevel=.012,curve=1):
    """a rounded plate laid over the chest or back"""
    v=[];f=[]; sgn=-1 if front else 1
    # sample depth on a coarse smooth grid: carriers bridge hollows
    for j in range(ny):
        for i in range(nx):
            a=i/(nx-1)*2-1;b=j/(ny-1)*2-1
            # square to superellipse
            r=max(abs(a),abs(b)); q=(abs(a)**power+abs(b)**power)**(1/power) if r else 1
            k=r/q if r else 0; x=a*k*w/2; y=b*k*h/2
            if top and b>0: x*=1-top*max(0,b)**3
            v.append([cx+x,cy+y,0])
    v=np.array(v); z=[]
    for x,y,_ in v:
        hit=surf.ray((x,y,sgn*1.0),(0,0,-sgn)); z.append(hit[0][2] if hit else np.nan)
    z=np.array(z); good=~np.isnan(z); A=np.stack([np.ones(len(v)),v[:,0],v[:,1],v[:,0]**2,v[:,1]**2,v[:,0]*v[:,1]],1)
    c,_,_,_=np.linalg.lstsq(A[good],z[good],rcond=None); zz=A@c
    if front: d=(zz-z)[good].max(); zz-=max(0,d)*.75
    else: d=(z-zz)[good].max(); zz+=max(0,d)*.75
    v[:,2]=zz+sgn*lift
    for j in range(ny-1):
        for i in range(nx-1): q=(j*nx+i,j*nx+i+1,(j+1)*nx+i+1,(j+1)*nx+i); f.append(q if not front else q[::-1])
    o=mesh(name,v,f); return finish(o,solid=thick,bevel=bevel)
def shell(name,center,rad,cut,thick,nu=56,nv=26,shape=None):
    """helmet: an ellipsoid cut by a rim curve"""
    v=[];f=[]
    for j in range(nv+1):
        for i in range(nu):
            a=i/nu*2*math.pi; lo=cut(a); ph=math.pi/2-(math.pi/2-lo)*j/nv
            d=np.array([math.sin(a)*math.cos(ph),math.sin(ph),-math.cos(a)*math.cos(ph)])
            p=d*rad
            if shape: p=shape(p,a,ph)
            v.append(p+center)
    for j in range(nv):
        for i in range(nu): f.append((j*nu+i,j*nu+(i+1)%nu,(j+1)*nu+(i+1)%nu,(j+1)*nu+i))
    o=mesh(name,np.array(v),f); bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-5); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(o.data); bm.free()
    return finish(o,solid=thick,bevel=.002,off=1)

def build():
    reset(); v,g,J=human(); W=weights(len(v)); p,s,M=pose(v,J,W); f=g['body']
    S=np.load('suit.npz'); sv,sf=S['v'],S['f']
    # smooth torso for fitting gear
    suit=mesh('suit',sv,sf); add(suit,CLOTH,'body',.052)
    tor=[q for q in f if all(W[i,[0,1]].sum()>.5 and .9<p[i,1]<1.55 for i in q)]
    arms=W[:,[10,11,12,13,14,15]].sum(1)
    skin=p.copy(); torso=Surf(skin*np.array([1.07,1,1.09]),tor); whole=Surf(sv,sf)
    # ---- plate carrier
    add(panel('front',torso,0,1.255,.31,.35,True,.012,.034,5,top=.3),GEAR,1,.10)
    add(panel('back',torso,0,1.25,.31,.37,False,.012,.03,5,top=.25),GEAR,1,.10)
    fz=min(q[2] for q in UG([x.co for x in parts[-2][0].data.vertices])); bz=max(q[2] for q in UG([x.co for x in parts[-1][0].data.vertices]))
    print('front z',fz,'back z',bz)
    front=Surf(UG([x.co for x in parts[-2][0].data.vertices]),[list(q.vertices) for q in parts[-2][0].data.polygons])
    back=Surf(UG([x.co for x in parts[-1][0].data.vertices]),[list(q.vertices) for q in parts[-1][0].data.polygons])
    def fz_at(x,y,sf=front,d=-1):
        h=sf.ray((x,y,d*1.),(0,0,-d)); return h[0][2] if h else (fz if d<0 else bz)
    for sx in(-1,1):
        add(ribbon('cumm%d'%sx,[(sx*.135,1.165,fz_at(sx*.13,1.165)+.012),(sx*.19,1.165,-.06),(sx*.205,1.165,.0),(sx*.19,1.165,.07),(sx*.135,1.165,fz_at(sx*.13,1.165,back,1)-.012)],.15,.011,None,side=(sx,0,0),lift=0,n=26),GEAR,1,.3)
        ystrap=[(sx*.105,1.39,fz_at(sx*.1,1.37)+.002),(sx*.108,1.462,-.095),(sx*.112,1.497,-.03),(sx*.112,1.49,.045),(sx*.105,1.41,fz_at(sx*.1,1.37,back,1)+.004)]
        P=spline(ystrap,30); T=np.gradient(P,axis=0); T/=np.linalg.norm(T,axis=1,keepdims=True)
        vv=[];ff=[]
        for q,t in zip(P,T):
            nrm=np.cross(np.array([1.,0,0]),t); nrm*=np.sign(nrm@(q-np.array([sx*.108,1.3,-.02])))
            for a in(-1,-.4,.4,1): vv.append(q+np.array([a*.03,-(abs(a)**2)*.004,0])+nrm*.004)
        for i in range(29):
            for k in range(3): ff.append((i*4+k,i*4+k+1,i*4+k+5,i*4+k+4))
        o=mesh('yoke%d'%sx,np.array(vv),ff); bm=bmesh.new(); bm.from_mesh(o.data)
        if (UG([bm.faces[:][40].normal])[0])[1]<0: bmesh.ops.reverse_faces(bm,faces=bm.faces)
        bm.to_mesh(o.data); bm.free(); add(finish(o,solid=.017,bevel=.005),GEAR,1,.25)
        add(box('buckle%d'%sx,(sx*.104,1.402,fz_at(sx*.1,1.37)-.018),(.046,.036,.012),(-.25,0,0),.004),HARD,1,.35)
    # webbing rows, front and back
    for y in(1.31,1.27):
        add(ribbon('mollef%d'%int(y*1000),[(x,y,fz_at(x,y)) for x in(-.13,-.065,0,.065,.13)],.024,.0035,front,lift=.0005,n=24),GEAR,1,.35)
    # three magazine pouches with flaps, tabs and a visible magazine
    for k in(-1,0,1):
        x=k*.092; z=fz_at(x,1.15)-.021; r=k*.16
        add(box('pouch%d'%k,(x,1.138,z),(.083,.142,.043),(0,-r,0),.012,taper=.05),GEAR,1,.22)
        add(box('mag%d'%k,(x,1.222,z+.002),(.062,.06,.026),(.05,-r,0),.004),HARD,1,.4)
        add(ribbon('tab%d'%k,[(x,1.245,z+.02),(x,1.262,z),(x,1.236,z-.022),(x,1.19,z-.0265),(x,1.15,z-.0265)],.027,.004,None,side=(0,0,-1),lift=0,n=16),GEAR,1,.4)
        add(box('snap%d'%k,(x,1.158,z-.031),(.02,.014,.006),(0,-r,0),.002),HARD,1,.6)
    # admin pouch and patch
    add(box('admin',(0,1.352,fz_at(0,1.352)-.014),(.155,.072,.028),(.02,0,0),.01),GEAR,1,.22)
    add(box('patch',(0,1.358,fz_at(0,1.352)-.0305),(.088,.032,.004),(.02,0,0),.0015),BAND,1,1)
    # radio on the left, antenna, cable and push-to-talk
    add(box('radiop',(-.178,1.255,.035),(.05,.12,.075),(0,.1,.05),.01),GEAR,1,.25)
    add(box('radio',(-.178,1.335,.035),(.036,.09,.055),(0,.1,.05),.006),HARD,1,.4)
    add(tube('antenna',spline([(-.18,1.375,.052),(-.186,1.5,.075),(-.2,1.66,.115)],10),np.linspace(.0065,.0035,10),6),HARD,1,.6)
    add(tube('cable',spline([(-.172,1.38,.02),(-.15,1.46,-.0),(-.128,1.43,-.115),(-.115,1.36,fz_at(-.115,1.34)-.012)],22),.0042,6),HARD,1,.6)
    add(box('ptt',(-.112,1.335,fz_at(-.112,1.335)-.012),(.034,.056,.02),(0,0,.1),.005),HARD,1,.45)
    # tourniquet, shears and utility pouches on the sides
    for sx in(-1,1):
        add(box('util%d'%sx,(sx*.2,1.13,-.035),(.05,.12,.09),(0,sx*-.18,0),.013),GEAR,1,.2)
    add(box('tq',(.112,1.43,fz_at(.1,1.37)-.012),(.03,.085,.02),(-.2,0,.12),.007),BOOT,1,.35)
    # assault pack
    zb=fz_at(0,1.25,back,1)
    add(box('pack',(0,1.262,zb+.052),(.27,.345,.1),(0,0,0),.035,taper=.12),GEAR,1,.2)
    add(box('packp',(0,1.195,zb+.115),(.21,.175,.05),(0,0,0),.022,taper=.08),GEAR,1,.2)
    add(box('packt',(0,1.352,zb+.108),(.19,.085,.034),(0,0,0),.014,taper=.08),GEAR,1,.2)
    add(box('packb',(0,1.36,zb+.127),(.10,.034,.004),(0,0,0),.0015),BAND,1,1)
    for sx in(-1,1): add(ribbon('comp%d'%sx,[(sx*.14,1.285,zb+.01),(sx*.137,1.285,zb+.07),(sx*.112,1.285,zb+.102),(sx*.06,1.285,zb+.112)],.022,.0035,None,side=(sx*.6,0,.8),lift=.001,n=16),GEAR,1,.4)
    add(tube('hyd',spline([(.06,1.45,zb+.04),(.125,1.512,.02),(.128,1.46,-.1),(.12,1.36,fz_at(.12,1.34)-.012)],24),.0085,8),HARD,1,.4)
    # ---- belt, holster, dump pouch
    ang=np.linspace(0,2*math.pi,41); ring=[]
    for a in ang:
        h=Surf(sv,sf).ray((0,.985,-.0),(math.sin(a),0,-math.cos(a))) if False else whole.ray((math.sin(a)*.6,.985,-math.cos(a)*.6),(-math.sin(a),0,math.cos(a)))
        ring.append(h[0] if h else np.array([math.sin(a)*.17,.985,-math.cos(a)*.13]))
    ring=np.array(ring); ring[-1]=ring[0]
    for _ in range(3): ring[1:-1]=(ring[:-2]+2*ring[1:-1]+ring[2:])/4
    vv=[];ff=[]
    for a,q in zip(ang,ring):
        d=np.array([math.sin(a),0,-math.cos(a)])
        for y in(-.027,-.009,.009,.027): vv.append(q+d*.007+np.array([0,y,0]))
    for i in range(40):
        for k in range(3): ff.append((i*4+k,i*4+k+1,i*4+k+5,i*4+k+4))
    o=mesh('belt',np.array(vv),ff); bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-4); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(o.data); bm.free()
    add(finish(o,solid=.009,bevel=.003),GEAR,0,.3)
    bz0=ring[0][2]; add(box('bbuckle',(0,.985,bz0-.021),(.066,.045,.013),(0,0,0),.004),HARD,0,.4)
    for sx,n0,sz in((-1,'dump',(.055,.13,.1)),(1,'ifak',(.05,.11,.12))): add(box(n0,(sx*.198,.955,.055),sz,(0,-sx*.25,0),.018),GEAR,0,.2)
    # drop holster with pistol grip
    add(box('holst',(.196,.79,-.012),(.038,.16,.082),(.05,0,.03),.012,taper=-.12),HARD,7,.25)
    add(box('pgrip',(.2,.895,.012),(.027,.085,.046),(-.32,0,.03),.007),HARD,7,.35)
    for y in(.83,.765): 
        rr=[]
        for a in np.linspace(0,2*math.pi,25):
            h=whole.ray((.099+math.sin(a)*.095,y,.004-math.cos(a)*.13),(-math.sin(a)*.095,0,math.cos(a)*.13)); rr.append(h[0] if h else np.array([.099+math.sin(a)*.08,y,-math.cos(a)*.09]))
        rr=np.array(rr); vv=[];ff=[]
        for i,q in enumerate(rr):
            d=q-np.array([.099,y,0]); d/=np.linalg.norm(d)
            for t in(-.014,0,.014): vv.append(q+d*.003+np.array([0,t,0]))
        for i in range(24):
            for k in range(2): ff.append((i*3+k,i*3+k+1,i*3+k+4,i*3+k+3))
        o=mesh('strap%d'%int(y*100),np.array(vv),ff); bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(o.data); bm.free(); add(finish(o,solid=.004,bevel=.001),GEAR,7,.35)
    # cargo pockets
    for sx in(-1,1):
        h=whole.ray((sx*.6,.72,.01),(-sx,0,0)); x=h[0][0]
        add(box('cargo%d'%sx,(x+sx*-.002,.70,.006),(.03,.165,.135),(0,0,sx*.05),.012),CLOTH,7 if sx>0 else 4,.22)
        add(box('cflap%d'%sx,(x+sx*.012,.768,.006),(.012,.05,.14),(0,0,sx*.12),.005),CLOTH,7 if sx>0 else 4,.4)
    # ---- knee pads: cupped shells with a hard cap
    for sx in(-1,1):
        slot=8 if sx>0 else 5; c=np.array([sx*.099,.512,-.008])
        def cap(ry,rx,rz,lift,th,nm,mat,low,ribs=0):
            vv=[];ff=[];n=16
            for j in range(n):
                for i in range(n):
                    a=i/(n-1)*2-1;b=j/(n-1)*2-1;r=max(abs(a),abs(b));q=(abs(a)**3+abs(b)**3)**(1/3) if r else 1;k=r/q if r else 0
                    x,y=a*k,b*k; vv.append(c+np.array([math.sin(x*1.15)*rx,y*ry,-math.cos(x*1.15)*rz*(1-.16*y*y)-lift]))
            for j in range(n-1):
                for i in range(n-1): ff.append((j*n+i,(j+1)*n+i,(j+1)*n+i+1,j*n+i+1))
            o=mesh(nm+str(sx),np.array(vv),ff); add(finish(o,solid=th,bevel=.004),mat,slot,low)
        cap(.088,.074,.074,.0,.012,'kneeb',GEAR,.2); cap(.062,.058,.062,.024,.007,'kneec',HARD,.25)
        for dy in(-.055,.05):
            rr=[c+np.array([math.sin(a)*.071,dy,-math.cos(a)*.074+.008]) for a in np.linspace(.9,2*math.pi-.9,16)]
            o=ribbon('kstrap%d%d'%(sx,int(dy*1000)),rr,.024,.004,whole,lift=.002,n=18); add(o,GEAR,slot,.35)
    # ---- boots
    for sx in(-1,1):
        side=6 if sx<0 else 9; shin=5 if sx<0 else 8
        q0=[q for q in f if max(q)<13380 and all((W[i,side]>.02 or (W[i,shin]>.5 and p[i,1]<.25)) and p[i,1]<.245 for i in q)]
        ids=sorted({i for q in q0 for i in q}); mp={i:k for k,i in enumerate(ids)}; P=p[ids].copy(); ax=sx*.099
        toe=np.clip((-P[:,2]-.05)/.1,0,1)
        o=mesh('boot%d'%sx,P,[[mp[i] for i in q] for q in q0])
        bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.holes_fill(bm,edges=[e for e in bm.edges if e.is_boundary]); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(o.data); bm.free()
        mod(o,'DISPLACE',strength=.013,mid_level=0); mod(o,'REMESH',mode='VOXEL',voxel_size=.0055); mod(o,'SMOOTH',factor=.5,iterations=14); apply(o)
        co=UG([x.co for x in o.data.vertices]); low=co[:,1]<.03; co[low,1]=.03-(.03-co[low,1])*.25
        fr=np.clip((-co[:,2]-.02)/.1,0,1); up=co[:,1]>.05; co[up,1]+=fr[up]*.006
        o.data.vertices.foreach_set('co',G(co).ravel()); o.data.update(); o.data.shade_smooth(); add(o,BOOT,(side,shin,.12,.17),.10)
        zmin,zmax=co[:,2].min(),co[:,2].max(); xs=co[co[:,1]<.06]
        vv=[];n=36
        for a in np.linspace(0,2*math.pi,n,endpoint=False):
            zc=(zmin+zmax)/2; hz=(zmax-zmin)/2+.004; x=math.sin(a); z=-math.cos(a)
            wide=.047+.0085*np.clip((-(z*hz+zc)-.03)/.09,-1,1)-.006*max(0,z)
            cx=xs[:,0].mean()+sx*.0; vv.append([cx+np.sign(x)*abs(x)**.8*wide,0,zc+z*hz])
        vv=np.array(vv); allv=np.vstack([vv+[0,.002,0],vv*[1,1,1]+[0,.012,0],vv+[0,.034,0]]); ff=[tuple(range(n))[::-1],tuple(range(2*n,3*n))]
        for r in range(2):
            for i in range(n): ff.append((r*n+i,r*n+(i+1)%n,(r+1)*n+(i+1)%n,(r+1)*n+i))
        o=mesh('sole%d'%sx,allv,ff); bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(o.data); bm.free()
        add(finish(o,bevel=.003),HARD,side,.35)
        bs=Surf(co,[list(q.vertices) for q in parts[-2][0].data.polygons]); cx=xs[:,0].mean()
        for k in range(6):
            y=.098+.021*k; h=bs.ray((cx,y+.03,-.5),(0,-.06,1)); 
            if h:
                q=h[0]; pp=[]
                for t in np.linspace(-1,1,9):
                    m,nn=bs.near(q+np.array([t*.026,.004*(-1)**k*t,.012*abs(t)])); pp.append(m+nn*.002)
                add(tube('lace%d%d'%(sx,k),pp,.0028,5),HARD,side if y<.16 else shin,.6)
    # ---- head
    hf=[q for q in f if max(q)<13380 and all(W[i,2]>.5 or p[i,1]>1.50 for i in q)]
    ids=sorted({i for q in hf for i in q}); mp={i:k for k,i in enumerate(ids)}; H=p[ids].copy(); HF=[[mp[i] for i in q] for q in hf]
    print('head',H.min(0),H.max(0))
    eyel,eyer=[ (M[2][0]@J(k+'-eye')+M[2][1]) for k in('l','r')]
    print('eyes',eyel,eyer)
    skf=[q for q in HF if all(1.615<H[i,1]<1.725 and H[i,2]<-.075 for i in q)]; add(mesh('skin',H,skf),SKIN,2,.5); mod(parts[-1][0],'SUBSURF',levels=1); apply(parts[-1][0])
    for nm,c in(('el',eyel),('er',eyer)):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20,ring_count=12,radius=.0122,location=tuple(G([c+np.array([0,0,.001])])[0])); o=bpy.context.object; o.name=nm; o.data.shade_smooth(); add(o,LENS,2,.3)
    # knitted mask over the lower face, ears and neck
    o=mesh('mask',H,[q for q in HF if all(H[i,1]<1.79 and not(H[i,1]>1.648 and H[i,2]<-.10 and abs(H[i,0])<.063) for i in q)])
    bm=bmesh.new(); bm.from_mesh(o.data)
    dead=[x for x in bm.verts if not x.link_faces]; bmesh.ops.delete(bm,geom=dead,context='VERTS'); bm.to_mesh(o.data); bm.free()
    vg=o.vertex_groups.new(name='m'); co=UG([x.co for x in o.data.vertices])
    for i,c in enumerate(co): vg.add([i],float(np.clip((1.652-c[1])/.03,.25,1) if c[2]<-.08 else 1),'REPLACE')
    mod(o,'SMOOTH',factor=.6,iterations=9,vertex_group='m'); mod(o,'SUBSURF',levels=1); mod(o,'DISPLACE',strength=.0055,mid_level=0); apply(o); o.data.shade_smooth(); add(o,MASK,'neck',.12)
    # gaiter roll at the neck
    for k,(rad0,y0,r0) in enumerate(((.094,1.496,.026),(.083,1.528,.021))):
        a=np.linspace(0,2*math.pi,40,endpoint=False)
        rr=np.stack([np.sin(a)*rad0,y0-.014*np.cos(a)+.004*np.sin(a*3+k),-.043-np.cos(a)*(rad0+.004)],1)
        o=tube('roll%d'%k,rr,r0+.0045*np.sin(a*5+k*2)+.003*np.sin(a*11),14,True); mod(o,'SUBSURF',levels=1); apply(o); o.data.shade_smooth(); add(o,MASK,1,.13)
    # helmet: high cut over the ears, deeper at the nape
    hc=np.array([0,1.695,-.075])
    top=H[:,1].max(); hw=np.abs(H[H[:,1]>1.70][:,0]).max(); hz0,hz1=H[H[:,1]>1.70][:,2].min(),H[H[:,1]>1.70][:,2].max(); hc[2]=(hz0+hz1)/2; print('skull',top,hw,hz0,hz1)
    rad=np.array([hw+.021,top-hc[1]+.024,(hz1-hz0)/2+.022])
    def cut(a):
        f0=math.cos(a) # 1 front, -1 back
        s0=abs(math.sin(a)); return math.radians(-1 + (21*s0**6) - 24*max(0,-f0)**1.6)
    def hshape(q,a,ph):
        q=q.copy(); q[0]*=1-.03*max(0,-q[1]*20)*0; 
        if math.cos(a)>0 and ph<.35: q[2]-= .006*(1-ph/.35)*math.cos(a)**2
        return q
    hel=add(shell('helmet',hc,rad,cut,.008,shape=hshape),HELM,2,.10)
    hs=Surf(UG([x.co for x in hel.data.vertices]),[list(q.vertices) for q in hel.data.polygons])
    # rim
    rim=[]
    for a in np.linspace(0,2*math.pi,48,endpoint=False):
        ph=cut(a); d=np.array([math.sin(a)*math.cos(ph),math.sin(ph),-math.cos(a)*math.cos(ph)]); rim.append(hc+hshape(d*(rad+.004),a,ph))
    add(tube('rim',rim,.0052,6,True),HARD,2,.5)
    add(box('shroud',(0,hc[1]+.052,hc[2]-rad[2]-.001),(.05,.058,.02),(.42,0,0),.005),HARD,2,.3)
    add(box('mount',(0,hc[1]+.062,hc[2]-rad[2]-.014),(.026,.03,.018),(.42,0,0),.004),HARD,2,.5)
    for sx in(-1,1):
        rl=[]
        for a in np.linspace(.75,2.25,12): 
            ph=math.radians(19+4*math.sin((a-.75)/1.5*3.14)); d=np.array([sx*math.sin(a)*math.cos(ph),math.sin(ph),-math.cos(a)*math.cos(ph)]); rl.append(hc+d*(rad+.012))
        o=tube('rail%d'%sx,rl,.0085,6); add(o,HARD,2,.5)
        # headset
        e=np.array([sx*(hw+.012),1.642,hc[2]+.006])
        add(box('cup%d'%sx,e+np.array([sx*.012,0,0]),(.036,.078,.06),(0,0,sx*.06),.0165),HARD,2,.16)
        add(box('cupo%d'%sx,e+np.array([sx*.031,.002,0]),(.01,.05,.038),(0,0,sx*.06),.0045),GEAR,2,.4)
        add(tube('arm%d'%sx,spline([e+np.array([sx*.014,.035,0]),e+np.array([sx*.02,.06,0]),e+np.array([sx*.016,.088,0])],8),.0055,6),HARD,2,.6)
        add(tube('chin%d'%sx,spline([(sx*(hw+.012),1.70,hc[2]-.045),(sx*(hw+.004),1.62,hc[2]-.056),(sx*.045,1.553,-.135),(0,1.541,-.152)],18),.0065,5),GEAR,2,.6)
    add(tube('boom',spline([(-hw-.03,1.625,hc[2]-.012),(-hw-.018,1.59,-.135),(-.05,1.583,-.186),(-.026,1.585,-.2)],14),.0032,5),HARD,2,.7)
    add(box('mic',(-.021,1.585,-.203),(.026,.014,.013),(0,.2,0),.005),HARD,2,.5)
    q,nn=hs.ray((0,1.765,.5),(0,0,-1)); add(box('counter',q+np.array([0,-.03,.012]),(.09,.055,.026),(-.35,0,0),.009),GEAR,2,.25)
    add(box('cband',q+np.array([0,-.03,.027]),(.055,.012,.003),(-.35,0,0),.001),BAND,2,1)
    for sx in(-1,1):
        pp=[]
        for t in np.linspace(.25,1.2,8): d=np.array([sx*.55,math.sin(t+.35),-math.cos(t+.35)]); d/=np.linalg.norm(d); h=hs.ray(hc+d*.4,-d); pp.append(h[0])
        add(ribbon('velcro%d'%sx,pp,.03,.002,hs,lift=.0006,n=14),GEAR,2,.4)
    # goggles: one curved lens, thick frame, strap around the helmet
    def gog(ax,ay,r,z0):
        a=ax*1.02; notch=.013*math.exp(-(ax/.17)**2)*(ay<0)*abs(ay)
        return np.array([math.sin(a)*r,1.660+ay*(.031-.006*abs(ax)**2)+notch,z0-math.cos(a)*r*.86+.012])
    z0=-.139+.0; R=.083
    vv=[];ff=[];nx,ny=26,9
    for j in range(ny):
        for i in range(nx):
            a=i/(nx-1)*2-1;b=j/(ny-1)*2-1;r=max(abs(a),abs(b));q=(abs(a)**5+abs(b)**5)**.2 if r else 1;k=r/q if r else 0; vv.append(gog(a*k,b*k,R,z0))
    for j in range(ny-1):
        for i in range(nx-1): ff.append((j*nx+i,(j+1)*nx+i,(j+1)*nx+i+1,j*nx+i+1))
    o=mesh('lens',np.array(vv),ff); add(finish(o,solid=.004),LENS,19,.35)
    ed=[]
    for t in np.linspace(0,2*math.pi,44,endpoint=False):
        a,b=math.cos(t),math.sin(t); q=(abs(a)**5+abs(b)**5)**.2; ed.append(gog(a/q,b/q,R-.004,z0))
    add(tube('frame',ed,.0085,8,True),HARD,19,.45)
    for sx in(-1,1):
        st=[(sx*.08,1.662,-.125),(sx*(hw+.022),1.685,hc[2]-.02),(sx*(hw+.024),1.70,hc[2]+.04),(sx*.05,1.70,hc[2]+rad[2]+.012),(0,1.70,hc[2]+rad[2]+.014)]
        P=spline(st,22); vv=[];ff=[]
        for q in P:
            m,nn=hs.near(q); nn=np.array([nn[0],0,nn[2]]); nn/=np.linalg.norm(nn)+1e-9; m=m if q[2]>-.085 else q
            for t in(-.013,0,.013): vv.append(np.array([m[0],q[1]+t,m[2]])+nn*(.005 if q[2]>-.085 else 0))
        for i in range(21):
            for k in range(2): ff.append((i*3+k,i*3+k+1,i*3+k+4,i*3+k+3))
        o=mesh('gstrap%d'%sx,np.array(vv),ff); add(finish(o,solid=.004,off=0),GEAR,19,.35)
    # gloves
    for side,slot,e in(('l',12,11),('r',15,14)):
        hv,ok=handpose(v,J,g,side,s); F=[q for q in f if max(q)<13380 and all(ok[i] for i in q)]
        ids=sorted({i for q in F for i in q}); mp={i:k for k,i in enumerate(ids)}
        o=mesh('glove'+side,hv[ids],[[mp[i] for i in q] for q in F]); mod(o,'SUBSURF',levels=1); mod(o,'DISPLACE',strength=.0022,mid_level=0); apply(o); o.data.shade_smooth(); add(o,BOOT,slot,.32)
        gs=Surf(UG([x.co for x in o.data.vertices]),[list(q.vertices) for q in o.data.polygons]); G0=GRIP[side]; d=unit(G0['d']); n=np.array(G0['n'],float); n=unit(n-d*(n@d)); ac=np.cross(n,d); w0=np.array(WRIST[slot])
        # moulded knuckle guard and strap
        for k,q in enumerate(np.linspace(-.03,.03,4)):
            m,nn=gs.near(w0+d*.088+ac*q-n*.03); add(box('knuck%s%d'%(side,k),m+nn*.003,(.015,.009,.021),(0,math.atan2(-d[0],-d[2]),0),.0035),HARD,slot,.3)
        A=np.array(BIND[e]); ax=unit(w0-A); u=unit(np.cross(ax,[0,1,.1])); wv=np.cross(ax,u)
        for t,r0,mat,wd,nm in((.004,.035,GEAR,.021,'cuff'),(-.022,.0375,BOOT,.03,'gaunt')):
            vv=[];ff=[];n0=24
            for q in(-.5,-.17,.17,.5):
                for i in range(n0):
                    a=i/n0*6.2832; vv.append(w0+ax*(t+q*wd)+(u*math.cos(a)*1.08+wv*math.sin(a)*.95)*r0)
            for j in range(3):
                for i in range(n0): ff.append((j*n0+i,j*n0+(i+1)%n0,(j+1)*n0+(i+1)%n0,(j+1)*n0+i))
            o=mesh(nm+side,np.array(vv),ff); bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(o.data); bm.free(); add(finish(o,solid=.004,bevel=.0012),mat,slot,.4)
    # wristwatch on the support arm
    A=np.array(BIND[11]);w0=np.array(WRIST[12]); ax=unit(w0-A); c=w0-ax*.052; h=whole.ray(c+np.array([-.05,.12,0]),(.05,-.12,0)); up=unit([-.05,.12,0]); up=unit(up-ax*(up@ax)); q=h[0] if h else c+up*.045
    for r0,t0,t1,mat,nm in((.0225,-.004,.0105,HARD,'watch'),(.0185,.0100,.0118,LENS,'dial')):
        add(finish(tube(nm,[q+up*t0,q+up*t1],r0,28),bevel=.0015),mat,11,.4)
    bs=[];
    u=up; wv=np.cross(ax,u)
    for a in np.linspace(0,2*math.pi,29)[:-1]:
        d=u*math.cos(a)+wv*math.sin(a); h=whole.ray(c+d*.2,-d); bs.append(c+d*(np.linalg.norm(h[0]-c)+.002 if h else .045))
    vv=[];ff=[]
    for t in(-.010,0,.010):
        for b0 in bs: vv.append(b0+ax*t)
    for j in range(2):
        for i in range(28): ff.append((j*28+i,j*28+(i+1)%28,(j+1)*28+(i+1)%28,(j+1)*28+i))
    o=mesh('wstrap',np.array(vv),ff); bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(o.data); bm.free(); mod(o,'SMOOTH',factor=.5,iterations=4); add(finish(o,solid=.003,bevel=.001),HARD,11,.4)
    # sleeve band and shoulder patches
    for o0,o1,sx in((10,11,-1),(13,14,1)):
        A=np.array(BIND[o0]);B=np.array(BIND[o1]);ax=(B-A)/np.linalg.norm(B-A); u=np.cross(ax,[0,1,.2]);u/=np.linalg.norm(u);w=np.cross(ax,u)
        for t0,t1,mat in((.42,.56,BAND),):
            vv=[];ff=[];n=22
            for t in np.linspace(t0,t1,5):
                c=A+(B-A)*t
                for i in range(n):
                    d=u*math.cos(i/n*6.2832)+w*math.sin(i/n*6.2832); h=whole.ray(c+d*.2,-d); r=np.linalg.norm(h[0]-c) if h else .06; vv.append(c+d*(min(r,.085)+.003))
            for j in range(4):
                for i in range(n): ff.append((j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i))
            o=mesh('band%d'%sx,np.array(vv),ff); bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(o.data); bm.free(); mod(o,'SMOOTH',factor=.5,iterations=2); add(finish(o,solid=.003),mat,o0,.4)
    return p,W,f,M,J,g
COL={CLOTH:(.25,.24,.17),GEAR:(.13,.125,.09),HARD:(.02,.021,.022),SKIN:(.45,.27,.18),LENS:(.01,.012,.015),BAND:(.9,.25,.05),BOOT:(.11,.085,.06),HELM:(.2,.19,.13),MASK:(.035,.036,.036)}
def paint():
    mats={}
    for k,c in COL.items():
        m=bpy.data.materials.new('m%d'%k); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value=(*c,1); b.inputs['Roughness'].default_value=.12 if k==LENS else .45 if k==HARD else .85; mats[k]=m
    for o,mat,_,_ in parts: o.data.materials.clear(); o.data.materials.append(mats[mat])
if __name__=='__main__':
    build(); paint(); bpy.ops.wm.save_as_mainfile(filepath='/home/claude/work/sol/high.blend')
    print('high tris',sum(len(o.data.polygons) for o,*_ in parts)*2)
    shoot('/tmp/g',views=((25,4),(115,4),(205,6)),samples=24); shoot('/tmp/h',views=((20,0),(80,0),(180,5)),target=(0,.08,1.62),dist=.95,res=(520,520),samples=24)

    shoot('/tmp/k',views=((-70,10),(20,20),(110,10)),target=(.06,.42,1.36),dist=1.1,res=(520,420),samples=24)
