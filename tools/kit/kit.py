import sys; sys.path.insert(0,'/home/claude/work/sol')
import bpy,bmesh,math,numpy as np
from view import *; import gear
from gear import box as gbox, tube, finish, mod, apply, spline, Surf, UG, G
PAINT,GLASS,RUB,BLK,STEEL,HEAD,TAIL,WOOD,TRIM,CONC,TARP,DARK,AMB,YEL,WHITE,CARD=range(16)
ASSETS={}; cur=None
class A:
    def __init__(s,name,tris): s.high=[];s.low=[];s.name=name;s.tris=tris
def begin(n,t):
    global cur; cur=A(n,t); ASSETS[n]=cur
def lowonly(o): cur.low.append((o,1.0)); return o
def dup(o):
    q=o.copy(); q.data=o.data.copy(); bpy.context.scene.collection.objects.link(q); return q
def add(o,mat,low=1.0): cur.high.append((o,mat,low)); return o
def B(c,s,mat,rot=(0,0,0),bevel=.008,low=1,taper=0): return add(gbox('b',c,s,rot,bevel,0,taper),mat,low)
def T(p,r,mat,n=8,closed=False,low=1): return add(tube('t',p,r,n,closed),mat,low)
def co(o): return UG(np.array([v.co for v in o.data.vertices]))
def setco(o,P): o.data.vertices.foreach_set('co',G(P).ravel().astype(np.float32)); o.data.update()
def fix(o):
    bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-5); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(o.data); bm.free(); return o
def split(o,mask):
    """returns (kept where mask false, piece where mask true)"""
    q=o.copy(); q.data=o.data.copy(); bpy.context.scene.collection.objects.link(q)
    for ob,m in((o,mask),(q,~mask)):
        bm=bmesh.new(); bm.from_mesh(ob.data); bm.faces.ensure_lookup_table(); bmesh.ops.delete(bm,geom=[bm.faces[i] for i in np.nonzero(m)[0]],context='FACES'); bm.to_mesh(ob.data); bm.free()
    return o,q
def cut(o,centers,r,w,axis='x'):
    for c in centers:
        n=28; a=np.linspace(0,2*math.pi,n,endpoint=False); P=[]
        for s in(-1,1): P+= [[c[0]+s*w/2,c[1]+r*math.sin(t),c[2]+r*math.cos(t)] for t in a]
        f=[tuple(range(n)),tuple(range(n,2*n))[::-1]]+[(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]
        k=fix(mesh('cut',np.array(P),f,False)); m=o.modifiers.new('b','BOOLEAN'); m.operation='DIFFERENCE'; m.object=k; m.solver='EXACT'; bpy.context.view_layer.objects.active=o; bpy.ops.object.modifier_apply(modifier=m.name); bpy.data.objects.remove(k)
def lathe(c,prof,n=28,side=1):
    """prof: (radius, offset along x)"""
    v=[];f=[];k=len(prof)
    for r,x in prof:
        for i in range(n): t=i/n*2*math.pi; v.append([c[0]+side*x,c[1]+r*math.sin(t),c[2]+r*math.cos(t)])
    for j in range(k-1):
        for i in range(n): f.append((j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i))
    return fix(mesh('l',np.array(v),f))
def wheel(x,y,z,r,w,side,spokes=5,steel=STEEL):
    add(lathe((x,y,z),[(r*.62,w*.40),(r*.70,w*.5),(r*.9,w*.5),(r*.985,w*.38),(r,w*.2),(r,-w*.2),(r*.985,-w*.38),(r*.88,-w*.5),(r*.3,-w*.5)],30,side),RUB,1)
    for k in range(26): t=k/26*2*math.pi; add(gbox('tr',(x,y+r*1.0*math.sin(t),z+r*1.0*math.cos(t)),(w*.8,.012,.016),(-t+math.pi/2,0,0),.002),BLK,0)
    add(lathe((x,y,z),[(r*.70,w*.49),(r*.655,w*.47),(r*.61,w*.30),(r*.56,w*.10),(.001,w*.08)],30,side),DARK,1)
    add(lathe((x,y,z),[(r*.71,w*.44),(r*.69,w*.52),(r*.63,w*.50),(r*.61,w*.34)],30,side),steel,0)
    for k in range(spokes):
        t=k/spokes*2*math.pi+.3; c=np.array([x+side*w*.36,y+r*.36*math.sin(t),z+r*.36*math.cos(t)]); add(gbox('sp',c,(.02,r*.58,r*.20),(-t+math.pi/2 if False else math.pi/2-t,0,0),.008,taper=.2),steel,0)
    add(lathe((x,y,z),[(r*.2,w*.30),(r*.2,w*.42),(r*.13,w*.46),(.001,w*.46)],16,side),steel,0)
def loft(st,ring,close=True):
    n=len(ring[0]); v=np.concatenate(ring); f=[]
    for j in range(len(ring)-1):
        for i in range(n): f.append((j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i))
    if close: f+=[tuple(range(n)),tuple(range((len(ring)-1)*n,len(ring)*n))[::-1]]
    return fix(mesh('loft',v,f))
def seam(surf,pts,r=.0045,mat=BLK,n=40,lift=-.001):
    P=spline(pts,n); Q=[]
    for p in P: q,m=surf.near(p); Q.append(q+m*lift)
    add(tube('s',np.array(Q),r,5),mat,0)
def car(name,L,W,H,belt,cab,roof,hood,tail,tris,wb=2.65,r=.325,kind='sedan'):
    """cab: base z range of the cabin, roof: z range at the roof"""
    begin(name,tris); w=W/2; zs=np.linspace(-L/2,L/2,40); rings=[]
    for z in zs:
        t=z/(L/2); e=max(0,(abs(t)-.80)/.20); ww=w*(1-.045*max(0,-t)**2-.03*max(0,t)**2)*(1-.17*e**2.2)
        top=np.interp(z,[-L/2,-L/2+.12,cab[0]+.05,cab[1]-.05,L/2-.08,L/2],[hood[0]-.10,hood[0],hood[1],tail[0],tail[1],tail[1]-.07]); bot=.20+.10*e**2; sh=top-.05; bulge=.012*math.sin(z*2.2)
        half=[(0,bot),(ww*.80,bot),(ww*.955,bot+.05),(ww*.992,bot+.15),(ww*1.0+bulge,.50),(ww*.997+bulge,(.5+sh)/2+.02),(ww*.975,sh-.03),(ww*.93,sh+.018),(ww*.78,top+.012),(ww*.4,top+.032),(0,top+.038)]
        pts=half+[(-x,y) for x,y in half[-2:0:-1]]; rings.append(np.array([[x,y,z] for x,y in pts]))
    body=loft(zs,rings); mod(body,'SUBSURF',levels=1); apply(body)
    ax=[(-wb/2-.02),(wb/2-.02)]; wc=[(s*w*.92,r+.005,z) for z in ax for s in(-1,1)]
    cut(body,wc,r*1.18,.46); body.data.shade_smooth(); add(body,PAINT,1); S=Surf(co(body),[list(p.vertices) for p in body.data.polygons])
    for c in wc: # dark liners
        add(lathe((c[0]-np.sign(c[0])*.16,c[1],c[2]),[(r*1.2,.14),(r*1.2,-.12),(.02,-.12)],24,np.sign(c[0])),DARK,.4)
    # cabin
    n=176; lv=np.linspace(0,1,44); rings=[]
    for q in lv:
        k=q**1.0; z0=cab[0]+(roof[0]-cab[0])*k-.03*math.sin(math.pi*k); z1=cab[1]+(roof[1]-cab[1])*k+.03*math.sin(math.pi*k); y=belt-.03+(H-belt+.03)*(1-(1-q)**1.25); hw=w*(.93-(.17 if kind!='van' else .06)*k**1.3)
        if q>.86: shr=(q-.86)/.14; hw-=.07*shr**2; z0+=.10*shr**2; z1-=.08*shr**2
        ring=[]
        for i in range(n):
            a=i/n*2*math.pi; c,s=math.cos(a),math.sin(a); p=.26; ring.append([hw*np.sign(c)*abs(c)**p,y+(.02*(1-(c*c))*0),(z0+z1)/2+(z1-z0)/2*np.sign(s)*abs(s)**p])
        rings.append(np.array(ring))
    gh=loft(lv,rings); gh.data.shade_smooth(); lowonly(dup(gh))
    P=co(gh); fc=np.array([P[list(p.vertices)].mean(0) for p in gh.data.polygons]); fnn=UG(np.array([p.normal for p in gh.data.polygons]))
    kk=np.clip((fc[:,1]-belt)/(H-belt),0,1); zz0=cab[0]+(roof[0]-cab[0])*kk; zz1=cab[1]+(roof[1]-cab[1])*kk; side=np.abs(fnn[:,0])>.72; frt=fnn[:,2]<-.45; bak=fnn[:,2]>.45
    hgt=(fc[:,1]>belt+.035)&(fc[:,1]<H-.105); mid=(cab[0]+cab[1])/2+.08; edge=(np.abs(fc[:,0])<w*(.80-.13*kk))
    pill=(np.abs(fc[:,2]-mid)>.045)
    if kind=='suv': pill&=np.abs(fc[:,2]-(roof[1]-.42))>.05
    if kind=='van':
        sg=np.zeros(len(fc),bool)
        for s in(-1,1): B((s*(w*.905),1.50,cab[0]+1.06),(.05,.56,.86),BLK,(0,0,s*.07),.05,0); B((s*(w*.912),1.50,cab[0]+1.06),(.05,.48,.78),GLASS,(0,0,s*.07),.05,0)
    else: sg=np.ones(len(fc),bool)
    glass=hgt&((side&(fc[:,2]>zz0+.13)&(fc[:,2]<zz1-.15)&pill&sg)|((frt)&edge)|(bak&edge&(kind!='van')))
    gh,gl=split(gh,glass); add(gh,PAINT,0); mod(gl,'DISPLACE',strength=-.008,mid_level=0); apply(gl); gl.data.shade_smooth(); add(gl,GLASS,0)
    GS=Surf(P,[list(p) for p in [[*q.vertices] for q in gh.data.polygons]][:0] or [list(q.vertices) for q in gh.data.polygons]) if False else None
    # door shut lines, handles, sills
    for s in(-1,1):
        x=s*w; y0,y1=.33,belt-.05
        for a,b in((cab[0]+.22,mid-.0),(mid+.0,min(cab[1]-.10,ax[1]+.05 if kind!='van' else cab[1]-.2))):
            seam(S,[(x,y1,a),(x,.6,a-.03),(x,y0+.05,a+.02),(x,y0,a+.12),(x,y0,b-.12),(x,y0+.05,b-.03),(x,.6,b),(x,y1,b)])
            q,m=S.near((x,belt-.19,b-.17)); B(q+m*.012,(.022,.028,.135),PAINT if kind=='sedan' else BLK,(0,0,0),.008,0)
        seam(S,[(x,.47,cab[0]+.1),(x,.47,mid),(x,.48,cab[1]-.3)],.010,BLK if kind!='sedan' else STEEL)
        B((s*(w*.97),.235,0),(.05,.075,wb-.80),BLK,(0,0,0),.012,.4)
        m0=np.array([s*(w+.075),belt+.055,cab[0]+.36]); B(m0,(.13,.105,.075),PAINT,(0,s*.2,0),.025,.8); B(m0+[0,0,.037],(.105,.08,.008),GLASS,(0,s*.2,0),.003,0); B(m0-[s*.09,.035,0],(.09,.02,.04),BLK,(0,0,0),.006,.4)
        # lights wrap the corners
        zf=-L/2; q,m=S.near((s*w*.72,hood[0]-.135,zf)); B(q+[0,0,.045],(w*.40,.115,.09),BLK,(0,s*.26,0),.02,.7); B(q+[0,.004,.030],(w*.36,.088,.08),HEAD,(0,s*.26,0),.02,0)
        for k in(-1,1): add(lathe((q[0]+k*w*.085,q[1]+.004,q[2]-.012),[(.036,.0),(.03,.012),(.001,.014)],14,1) if False else gbox('l',(q[0]+k*w*.085,q[1]+.004,q[2]-.011),(.062,.062,.01),(0,s*.26,0),.025),WHITE,0)
        q,m=S.near((s*w*.76,tail[1]-.15,L/2)); ht=.13 if kind=='sedan' else .30; B(q+[0,-(.06 if kind!='sedan' else 0),-.03],(w*.34 if kind=='sedan' else .13,ht,.08),TAIL,(0,-s*.22,0),.018,.7); B(q+[0,-(.10 if kind!='sedan' else .0),-.022],(w*.15 if kind=='sedan' else .11,ht*.32,.085),AMB,(0,-s*.22,0),.012,0)
    # nose and tail furniture
    q,_=S.near((0,hood[0]-.15,-L/2)); B(q+[0,-.02,.018],(w*.95,.115,.05),BLK,(0,0,0),.02,.7)
    for k in range(4): B(q+[0,-.055+k*.024,-.012],(w*.90,.008,.02),STEEL,(0,0,0),.003,0)
    B(q+[0,-.015,-.022],(.075,.075,.014),STEEL,(0,0,0),.03,0)
    q,_=S.near((0,.36,-L/2)); B(q+[0,-.02,.03],(W*.86,.15,.09),BLK,(0,0,0),.03,.6); B(q+[0,.045,-.022],(.46,.105,.012),WHITE,(0,0,0),.004,.3)
    q,_=S.near((0,.36,L/2)); B(q+[0,-.02,-.03],(W*.88,.17,.09),BLK,(0,0,0),.03,.6); q,_=S.near((0,tail[1]-.19,L/2)); B(q+[0,0,.004],(.48,.11,.012),WHITE,(0,0,0),.004,.3)
    T([(-w*.55,.21,L/2-.16),(-w*.55,.21,L/2-.005)],.028,DARK,10,low=.3)
    for s,x in((-1,-.05),(1,.33)): # wipers
        y=belt+.03; zf=cab[0]+.02; T([(x-.32,y+.02,zf-.02),(x+.05,y+.05,zf+.06),(x+.18,y+.10,zf+.10)],.008,BLK,5,low=0)
    if kind=='suv':
        for s in(-1,1): T(spline([(s*w*.66,H-.005,roof[0]+.1),(s*w*.67,H+.045,roof[0]+.25),(s*w*.67,H+.045,roof[1]-.3),(s*w*.66,H-.005,roof[1]-.12)],16),.016,BLK,6,low=.5)
    seam(S,[(-w*.80,hood[0]+.03,-L/2+.14),(-w*.82,hood[1]-.02,cab[0]-.25),(-w*.6,hood[1]+.03,cab[0]-.02),(0,hood[1]+.05,cab[0]-.04),(w*.6,hood[1]+.03,cab[0]-.02),(w*.82,hood[1]-.02,cab[0]-.25),(w*.80,hood[0]+.03,-L/2+.14)],.005,BLK,60)
    seam(S,[(-w*.78,.62,L/2),(-w*.8,tail[1]-.02,L/2-.02),(-w*.78,tail[0]+.0,cab[1]+.06)],.005); seam(S,[(w*.78,.62,L/2),(w*.8,tail[1]-.02,L/2-.02),(w*.78,tail[0]+.0,cab[1]+.06)],.005)
    for x,y,z in wc: wheel(x-np.sign(x)*.035,r,z,r,.215,np.sign(x),5 if kind!='van' else 7,STEEL)
    B((0,.24,0),(W*.8,.10,L*.86),DARK,(0,0,0),.03,.2)
def slab(name): pass
def corr(x0,x1,y0,y1,z,face,pitch=.28,depth=.036):
    """corrugated sheet; face: 'x' sheet normal along x at value z"""
    n=max(2,int(round((x1-x0)/pitch))); p=(x1-x0)/n; us=[];ds=[]
    for i in range(n): us+=[x0+i*p,x0+i*p+p*.26,x0+i*p+p*.42,x0+i*p+p*.84]; ds+=[0,0,-depth,-depth]
    us.append(x1);ds.append(0); v=[];f=[]
    sg=np.sign(z)
    for y in(y0,y1):
        for u,d in zip(us,ds): v.append([z+sg*d,y,u] if face=='x' else [u,y,z+sg*d])
    m=len(us)
    for i in range(m-1): f.append((i,i+1,m+i+1,m+i))
    o=mesh('c',np.array(v),f,False)
    nrm=UG([o.data.polygons[0].normal])[0]; want=np.array([sg,0,0]) if face=='x' else np.array([0,0,sg])
    if nrm@want<0: o.data.flip_normals()
    return o
def container(name,W,H,L,tris):
    begin(name,tris); w,l=W/2,L/2; e=.09
    for s in(-1,1):
        add(corr(-l+e,l-e,.16,H-.12,s*(w-.025),'x'),PAINT,0); lowonly(gbox('p',(s*(w-.07),H/2,0),(.08,H-.2,L-.12),(0,0,0),.004)); B((s*(w-.14),H/2,0),(.08,H-.2,L-.12),PAINT,(0,0,0),.004,0)
    add(corr(-w+e,w-e,.16,H-.12,-(l-.025),'z'),PAINT,0); lowonly(gbox('p',(0,H/2,-l+.07),(W-.12,H-.2,.08),(0,0,0),.004)); B((0,H/2,-l+.14),(W-.12,H-.2,.08),PAINT,(0,0,0),.004,0)
    o=corr(-l+e,l-e,0,W-2*e,1.,'x',.34,.02); P=co(o); P=np.stack([P[:,1]-(w-e),H-.05+(P[:,0]-1),P[:,2]],1); setco(o,P); fix(o); add(o,PAINT,0); lowonly(gbox('p',(0,H-.09,0),(W-.1,.06,L-.1),(0,0,0),.004)); B((0,H-.15,0),(W-.1,.06,L-.1),PAINT,(0,0,0),.004,0)
    for s in(-1,1):
        for t in(-1,1): B((s*(w-.045),H/2,t*(l-.045)),(.09,H-.02,.09),PAINT,(0,0,0),.008,1)
        B((s*(w-.04),.08,0),(.08,.15,L-.1),PAINT,(0,0,0),.008,1); B((s*(w-.04),H-.065,0),(.08,.11,L-.1),PAINT,(0,0,0),.008,1)
        for k in(-1,1): B((s*(w-.035),.08,k*min(.95,L*.2)),(.08,.115,.34),DARK,(0,0,0),.01,0)
    for t in(-1,1): B((0,.08,t*(l-.04)),(W-.1,.15,.08),PAINT,(0,0,0),.008,1); B((0,H-.065,t*(l-.04)),(W-.1,.11,.08),PAINT,(0,0,0),.008,1)
    for s in(-1,1):
        for t in(-1,1):
            for y in(.06,H-.06): B((s*(w-.075),y,t*(l-.08)),(.17,.125,.18),STEEL if False else PAINT,(0,0,0),.012,.5); B((s*(w+.006),y,t*(l-.08)),(.01,.055,.08),DARK,(0,0,0),.02,0); B((s*(w-.075),y,t*(l+.006)),(.07,.055,.01),DARK,(0,0,0),.02,0)
    # doors
    for s in(-1,1):
        B((s*(w-.09)/2,H/2,l-.05),((w-.11),H-.32,.05),PAINT,(0,0,0),.006,1)
        for k in range(5): B((s*(w-.09)/2,.42+k*(H-.75)/4,l-.022),((w-.26),(H-.75)/4*.56,.018),PAINT,(0,0,0),.012,0)
        for u in(.23,.72):
            x=s*(w-.1)*u; T([(x,.18,l+.012),(x,H-.18,l+.012)],.019,STEEL,8,low=.6)
            for y in(.24,.72,H*.55,H-.30): B((x,y,l+.005),(.085,.06,.04),STEEL,(0,0,0),.006,0)
            B((x+s*.09,H*.38,l+.022),(.27,.035,.02),STEEL,(0,0,s*.04),.006,.4); B((x+s*.20,H*.38,l+.016),(.05,.09,.03),STEEL,(0,0,0),.006,0)
        for y in(.4,H*.36,H*.64,H-.4): B((s*(w-.045),y,l-.005),(.07,.13,.045),PAINT,(0,0,0),.01,0)
    B((0,H/2,l-.018),(.018,H-.3,.02),RUB,(0,0,0),.003,0); B((-w*.5,H*.80,l-.008),(.34,.20,.008),WHITE,(0,0,0),.002,0); B((w*.5,H*.76,l-.008),(.42,.34,.006),WHITE,(0,0,0),.002,0)
    for s in(-1,1): B((s*(w+.004),H*.74,-s*(l-.95)),(.012,.24,1.05),WHITE,(0,0,0),.002,0)
def windowstrip(x,z0,z1,y0,y1,n,s,mat=GLASS,gap=.055):
    p=(z1-z0)/n
    for i in range(n): c=z0+(i+.5)*p; B((x,(y0+y1)/2,c),(.03,y1-y0,p-gap),mat,(0,0,0),.03,.5 if i%1==0 else 0); B((x-s*.004,(y0+y1)/2,c),(.03,y1-y0+.06,p-gap+.05),BLK,(0,0,0),.04,0); B((x+s*.012,y1-.24,c),(.014,.018,p-gap-.02),BLK,(0,0,0),.003,0)
def bus():
    begin('bus',1900); W,L,H=2.9,8.,2.88; w,l=W/2,L/2; zs=np.linspace(-l,l,70); rings=[]
    for z in zs:
        t=abs(z)/l; e=max(0,(t-.94)/.06); ww=w*(1-.055*e**2); top=H-.06*e**2; half=[(0,.34),(ww*.94,.34),(ww*.985,.44),(ww,.9),(ww*.998,1.2),(ww*.985,2.2),(ww*.965,2.46),(ww*.90,top-.16),(ww*.72,top-.05),(ww*.3,top),(0,top)]
        rings.append(np.array([[x,y,z] for x,y in half+[(-x,y) for x,y in half[-2:0:-1]]]))
    b=loft(zs,rings); mod(b,'SUBSURF',levels=1); apply(b); wc=[(s*w*.92,.47,z) for z in(-2.35,2.05) for s in(-1,1)]; cut(b,wc,.55,.6)
    P=co(b); fc=np.array([P[list(p.vertices)].mean(0) for p in b.data.polygons]); b.data.shade_smooth(); lowonly(dup(b)); add(b,PAINT,0)
    for c in wc: add(lathe((c[0]-np.sign(c[0])*.2,c[1],c[2]),[(.56,.16),(.56,-.15),(.02,-.15)],24,np.sign(c[0])),DARK,.4); wheel(c[0]-np.sign(c[0])*.06,.47,c[2],.47,.29,np.sign(c[0]),8)
    for s in(-1,1):
        x=s*(w-.012)
        if s<0: windowstrip(x,-3.35,3.72,1.32,2.28,6,s)
        else: # kerb side: two folding doors
            windowstrip(x,-2.15,.55,1.32,2.28,2,s); windowstrip(x,1.75,3.72,1.32,2.28,2,s)
            for z in(-2.95,1.13):
                B((x,1.36,z),(.03,1.98,1.12),BLK,(0,0,0),.02,.6)
                for k in(-1,1): B((x+.012,1.44,z+k*.27),(.02,1.62,.45),GLASS,(0,0,0),.03,0); T([(x+.05,.85,z+k*.1),(x+.05,1.75,z+k*.1)],.013,YEL,6,low=0)
        B((s*(w+.002),1.03,0),(.03,.16,L-.5),TRIM,(0,0,0),.006,.4)
        for y in(.62,.80): B((s*(w+.002),y,0),(.02,.014,L-1.),BLK,(0,0,0),.003,0)
        for z in(-1.4,-.4,.6,3.4): B((s*(w+.001),.66,z),(.016,.34,.62),PAINT,(0,0,0),.01,0)
        for z in(-3.6,-1.2,1.2,3.6): B((s*(w+.003),.5,z),(.02,.04,.09),AMB,(0,0,0),.008,0)
        m=np.array([s*(w+.17),2.02,-l-.02]); B(m,(.16,.36,.10),BLK,(0,s*.2,0),.03,.8); B(m+[0,0,.052],(.13,.31,.01),GLASS,(0,s*.2,0),.01,0); T(spline([(s*(w-.1),2.5,-l+.08),(s*(w+.12),2.42,-l-.05),m+[0,.15,0]],8),.018,BLK,6,low=.5)
        zf=-l; B((s*.98,.80,zf+.02),(.52,.24,.08),BLK,(0,s*.10,0),.05,.7)
        for k in(-1,1): B((s*(.98+k*.115),.80,zf-.028),(.185,.17,.02),HEAD,(0,s*.10,0),.07,0); B((s*(.98+k*.115),.80,zf-.036),(.09,.09,.012),WHITE,(0,s*.10,0),.04,0)
        B((s*1.30,.80,zf+.01),(.10,.14,.06),AMB,(0,s*.3,0),.02,0)
        for y,mm in((.80,TAIL),(1.02,AMB),(1.24,TAIL),(.6,WHITE)): B((s*1.24,y,l-.03),(.17,.17,.07),mm,(0,0,0),.05,.35)
        T(spline([(s*.15,1.36,zf-.035),(s*.62,1.62,zf-.055),(s*.98,2.0,zf-.045)],10),.011,BLK,5,low=.4)
    B((0,1.82,-l+.02),(2.42,1.02,.05),BLK,(.02,0,0),.06,.8)
    for s in(-1,1): B((s*.605,1.82,-l-.004),(1.17,.96,.03),GLASS,(.02,0,0),.05,.7)
    B((0,2.53,-l+.055),(2.1,.30,.06),BLK,(-.18,0,0),.03,.6); B((0,2.53,-l+.024),(1.86,.20,.02),AMB,(-.18,0,0),.01,0)
    B((0,1.82,l-.02),(2.2,.86,.05),GLASS,(0,0,0),.06,.7)
    for k in range(9): B((0,.62+k*.055,l-.012),(1.7,.026,.04),BLK,(.3,0,0),.004,0)
    B((0,.46,-l-.02),(2.62,.25,.14),BLK,(0,0,0),.05,.8); B((0,.46,l+.02),(2.62,.25,.14),BLK,(0,0,0),.05,.8); B((0,.47,-l-.098),(.52,.115,.01),WHITE,(0,0,0),.003,0); B((0,.47,l+.098),(.52,.115,.01),WHITE,(0,0,0),.003,0)
    for k in range(5): B((0,.98+k*.034,-l+.005),(1.0,.014,.03),BLK,(0,0,0),.004,0)
    B((0,H+.09,-.8),(1.5,.24,2.1),WHITE,(0,0,0),.07,.7)
    for k in range(8): B((0,H+.214,-1.5+k*.2),(1.1,.012,.07),BLK,(0,0,0),.004,0)
    B((0,H+.05,2.),(.8,.12,.8),WHITE,(0,0,0),.04,.7); B((0,.38,0),(W*.8,.14,L*.9),DARK,(0,0,0),.03,.3)
def truck():
    begin('truck',1700); W,L,H=2.9,7.,2.88; w,l=W/2,L/2
    zs=np.linspace(-l,-l+1.75,14); rings=[]
    for z in zs:
        t=(z+l)/1.75; f=max(0,1-t/.16); top=2.28-.95*max(0,1-t/.36)**1.4-.05*f; ww=1.12*(1-.07*f**2); half=[(0,.45),(ww*.93,.45),(ww*.99,.56),(ww,.95),(ww*.99,min(top-.05,1.35)),(ww*.93,max(min(top-.04,2.1),1.2)),(ww*.86,top-.03),(ww*.5,top),(0,top)]
        rings.append(np.array([[x,y,z] for x,y in half+[(-x,y) for x,y in half[-2:0:-1]]]))
    b=loft(zs,rings); mod(b,'SUBSURF',levels=1); apply(b); r=.43; wc=[(s*1.02,r,-l+.95) for s in(-1,1)]; cut(b,wc,.52,.55); b.data.shade_smooth(); add(b,TRIM,1); S=Surf(co(b),[list(p.vertices) for p in b.data.polygons])
    B((0,1.72,-l+.30),(1.92,.72,.05),BLK,(-.62,0,0),.05,.8); B((0,1.735,-l+.283),(1.82,.62,.04),GLASS,(-.62,0,0),.05,.8)
    for s in(-1,1):
        B((s*1.085,1.66,-l+1.02),(.05,.60,.86),BLK,(0,0,-s*.10),.05,.7); B((s*1.098,1.67,-l+1.03),(.04,.50,.74),GLASS,(0,0,-s*.10),.05,.7)
        seam(S,[(s*1.1,1.3,-l+.5),(s*1.1,.6,-l+.55),(s*1.1,.6,-l+1.5),(s*1.1,1.3,-l+1.55)],.006); B((s*1.13,1.2,-l+1.4),(.02,.035,.15),BLK,(0,0,0),.008,0)
        m=np.array([s*1.34,1.72,-l+.42]); B(m,(.16,.40,.10),BLK,(0,s*.2,0),.03,.8); B(m+[0,0,.052],(.13,.34,.01),GLASS,(0,s*.2,0),.01,0); T([(s*1.05,1.95,-l+.6),m+[0,.12,0]],.016,BLK,6,low=.5)
        q,_=S.near((s*.86,.92,-l)); B(q+[0,0,.03],(.36,.20,.09),BLK,(0,s*.12,0),.03,.7); B(q+[0,0,.012],(.32,.165,.085),HEAD,(0,s*.12,0),.03,0); B(q+[s*.2,0,.03],(.09,.14,.085),AMB,(0,s*.3,0),.02,0)
        for z in(l-1.35,): 
            for d in(0,): wheel(s*1.12,r,z,r,.36,s,8)
        wheel(s*1.02,r,-l+.95,r,.27,s,8); add(lathe((s*.92,r,-l+.95),[(.53,.16),(.53,-.15),(.02,-.15)],24,s),DARK,.4)
        B((s*(w-.02),H-.14,.92),(.06,.09,5.14),STEEL,(0,0,0),.01,.4); B((s*(w-.02),.74,.92),(.06,.10,5.14),STEEL,(0,0,0),.01,.4)
        for z in np.linspace(-1.55,3.4,11): B((s*(w-.004),1.8,z),(.012,2.0,.035),TRIM,(0,0,0),.003,0)
        B((s*(w+.0),1.95,.95),(.012,.62,2.9),PAINT,(0,0,0),.003,0)
        B((s*1.2,.52,.6),(.10,.36,1.9),STEEL,(0,0,0),.02,.6)
        for z in(-1.5,.9,3.3): B((s*(w+.012),.74,z),(.012,.045,.1),AMB,(0,0,0),.01,0)
        B((s*1.18,.62,l-.02),(.28,.13,.06),TAIL,(0,0,0),.02,.5); T([(s*.36,.86,l+.018),(s*.36,2.74,l+.018)],.017,STEEL,7,low=.6)
    B((0,1.80,.92),(W-.06,2.16,5.16),WHITE,(0,0,0),.025,1); B((0,1.8,l+.002),(.02,1.98,.012),BLK,(0,0,0),.003,0); B((0,.63,.85),(.95,.16,5.1),DARK,(0,0,0),.02,.6)
    for k in range(4): B((0,.80+k*.052,-l+.01),(1.0,.026,.06),BLK,(0,0,0),.006,.0 if k else .5)
    B((0,.52,-l+.02),(2.12,.24,.14),STEEL,(0,0,0),.05,.8); B((0,.53,-l-.056),(.5,.11,.01),WHITE,(0,0,0),.003,0); B((0,.5,l-.04),(2.3,.12,.10),STEEL,(0,0,0),.02,.7)
    B((0,2.52,-l+1.35),(1.9,.44,.72),TRIM,(-.42,0,0),.10,.7)
def crate(c,s,yaw=0,mat=WOOD):
    x,y,z=s; c=np.array(c,float); cy,sy=math.cos(yaw),math.sin(yaw); R=lambda v:c+np.array([v[0]*cy+v[2]*sy,v[1],-v[0]*sy+v[2]*cy])
    B(c,(x-.05,y-.05,z-.05),mat,(0,yaw,0),.004,1)
    for a in(-1,1):
        n=max(3,int(y/.17))
        for k in range(n):
            yy=-y/2+(k+.5)*y/n; B(R((0,yy,a*(z/2-.018))),(x,y/n-.014,.022),mat,(0,yaw,0),.004,0); B(R((a*(x/2-.018),yy,0)),(.022,y/n-.014,z),mat,(0,yaw,0),.004,0)
        for q in(-1,1):
            B(R((q*(x/2-.06),0,a*(z/2+.004))),(.10,y,.026),mat,(0,yaw,0),.004,.35); B(R((a*(x/2+.004),0,q*(z/2-.06))),(.026,y,.10),mat,(0,yaw,0),.004,.35)
            B(R((0,q*(y/2-.05),a*(z/2+.004))),(x,.09,.026),mat,(0,yaw,0),.004,.35); B(R((a*(x/2+.004),q*(y/2-.05),0)),(.026,.09,z),mat,(0,yaw,0),.004,.35)
            for t in(-1,1): B(R((q*(x/2-.06),t*(y/2-.05),a*(z/2+.018))),(.016,.016,.008),STEEL,(0,yaw,0),.004,0)
    n=max(3,int(x/.17))
    for k in range(n): B(R((-x/2+(k+.5)*x/n,y/2-.012,0)),(x/n-.012,.024,z),mat,(0,yaw,0),.004,0)
def pallet(c,yaw=0,s=1.2):
    c=np.array(c,float); cy,sy=math.cos(yaw),math.sin(yaw); R=lambda v:c+np.array([v[0]*cy+v[2]*sy,v[1],-v[0]*sy+v[2]*cy])
    for k in range(7): B(R((0,.132,-s/2+(k+.5)*s/7)),(s,.02,s/7-.03),WOOD,(0,yaw,0),.003,.6)
    for k in(-1,0,1): B(R((k*(s/2-.05),.07,0)),(.095,.10,s),WOOD,(0,yaw,0),.004,.7); B(R((0,.01,k*(s/2-.05))),(s,.02,.095),WOOD,(0,yaw,0),.003,.5)
def drum(c,mat=PAINT,rust=0,h=.88,r=.29):
    c=np.array(c,float); prof=[(.001,h-.025),(r-.03,h-.025),(r-.022,h),(r,h),(r+.004,h-.02),(r-.004,h-.04),(r-.004,h*.67),(r+.012,h*.655),(r-.004,h*.64),(r-.004,h*.35),(r+.012,h*.335),(r-.004,h*.32),(r-.004,.04),(r+.004,.02),(r,0),(.001,0)]
    o=lathe((0,0,0),prof,30); P=co(o); setco(o,np.stack([P[:,1]+c[0],P[:,0]+c[1],P[:,2]+c[2]],1)); fix(o); add(o,mat,0); q=lathe((0,0,0),[(.001,h),(r,h),(r,h*.5),(r,0),(.001,0)],14); P=co(q); setco(q,np.stack([P[:,1]+c[0],P[:,0]+c[1],P[:,2]+c[2]],1)); fix(q); q.data.shade_smooth(); lowonly(q); B(c+[r*.55,h-.012,0],(.07,.02,.07),STEEL,(0,0,0),.02,0); B(c+[-r*.5,h-.014,.05],(.04,.015,.04),STEEL,(0,0,0),.01,0)
def tire(c,r=.33,w=.2,tilt=0):
    prof=[(r*.60,-w*.42),(r*.72,-w*.5),(r*.92,-w*.48),(r,-w*.3),(r,w*.3),(r*.92,w*.48),(r*.72,w*.5),(r*.60,w*.42),(r*.57,0),(r*.60,-w*.42)]
    o=lathe((0,0,0),prof,28); P=co(o); setco(o,np.stack([P[:,1],P[:,0],P[:,2]],1)+np.array(c)); fix(o); add(o,RUB,1)
    for k in range(24):
        t=k/24*2*math.pi; B(np.array(c)+[r*math.sin(t),0,r*math.cos(t)],(.02,w*.62,.016),BLK,(0,t,0),.003,0)
def cargo():
    begin('cargo',620) # 3 x 1.2 x 3
    crate((-.76,.66,-.76),(1.42,1.02,1.42)); pallet((-.76,0,-.76),0,1.42)
    crate((.78,.62,-.80),(1.38,.94,1.32),.03); pallet((.78,0,-.80),.03,1.34)
    pallet((-.74,0,.78),-.02,1.4); B((-.74,.62,.78),(1.36,.92,1.34),TARP,(0,-.02,0),.09,1)
    for k in(-1,1): B((-.74+k*.4,.62,.78),(.05,.945,1.365),YEL,(0,-.02,0),.02,0)
    for x,z in((.44,.44),(1.06,.46),(.46,1.08),(1.08,1.1)): drum((x,.0,z),PAINT,0,1.12,.30)
def cargotall():
    begin('cargotall',760) # 3 x 2.4 x 3
    for x,z,yaw in((-.76,-.76,0),(.77,-.77,.02),(-.76,.77,-.02),(.77,.77,0)): pallet((x,0,z),yaw,1.42); crate((x,.70,z),(1.42,1.08,1.42),yaw)
    crate((-.74,1.80,-.72),(1.40,1.10,1.40),.05); B((.76,1.78,-.2),(1.36,1.06,2.2),TARP,(0,.03,0),.12,1); crate((-.72,1.66,.80),(1.3,.82,1.3),-.09)
    for k in(-.7,.2): B((.76,1.78,-.2+k),(1.385,1.08,.05),YEL,(0,.03,0),.02,0)
def forklift():
    begin('forklift',1500) # 1.2 w, 2.4 l, 2.1 h ; forks -z
    B((0,.52,.35),(1.02,.62,1.35),YEL,(0,0,0),.10,1); B((0,.70,.98),(1.0,.72,.42),DARK,(0,0,0),.16,1); B((0,.86,.35),(.58,.16,.62),BLK,(0,0,0),.06,1); B((0,1.14,.66),(.52,.50,.14),BLK,(.12,0,0),.06,1); B((0,.92,-.22),(.70,.36,.16),BLK,(-.3,0,0),.04,.8)
    T([(0,1.02,-.16),(0,1.20,.0)],.022,BLK,8); o=[(math.sin(a)*.16,1.21+.09*math.cos(a),.02+.10*math.cos(a)) for a in np.linspace(0,6.283,18,endpoint=False)]; T(o,.014,BLK,6,True,.7)
    for s in(-1,1):
        T(spline([(s*.46,.82,-.36),(s*.47,1.9,-.22),(s*.45,2.06,-.05)],10),.032,BLK,8,low=.8); T([(s*.45,2.06,-.05),(s*.45,2.05,.86)],.032,BLK,8); T(spline([(s*.45,2.05,.86),(s*.46,1.3,1.0),(s*.46,1.0,1.02)],8),.032,BLK,8,low=.8)
        wheel(s*.46,.30,-.28,.30,.22,s,6,YEL); wheel(s*.45,.24,.92,.24,.18,s,6,YEL)
        B((s*.27,1.04,-.62),(.07,2.02,.12),DARK,(0,0,0),.01,1); B((s*.23,.09,-1.05),(.12,.045,1.02),STEEL,(0,0,0),.01,1,taper=.1); B((s*.23,.34,-.72),(.12,.5,.05),STEEL,(0,0,0),.01,1); T([(s*.13,.15,-.60),(s*.13,1.85,-.60)],.035,STEEL,8,low=.7); B((s*.36,2.02,-.18),(.13,.13,.08),HEAD,(0,0,0),.03,.5)
    for k in range(6): B((0,2.08,.02+k*.16),(.86,.02,.035),BLK,(0,0,0),.006,.4)
    for y in(.32,.66): B((0,y,-.70),(.78,.08,.045),DARK,(0,0,0),.01,.8)
    for y in(.1,1.0,2.0): B((0,y,-.62),(.60,.08,.08),DARK,(0,0,0),.01,.6)
    for x in np.linspace(-.32,.32,5): T([(x,.7,-.7),(x,1.18,-.7)],.012,DARK,6,low=.4)
    T([(.22,1.14,1.02),(.22,1.9,1.04)],.03,STEEL,8,low=.6); B((0,2.14,.5),(.1,.09,.1),AMB,(0,0,0),.03,.6)
def small():
    begin('barrel',130); drum((0,0,0))
    begin('pallet',210); pallet((0,0,0)); 
    begin('tires',420); tire((0,.10,0)); tire((.03,.30,.02)); tire((-.02,.50,.01)); tire((.62,.10,.18))
    begin('spool',260)
    for y in(.03,.67): add((lambda o:(setco(o,np.stack([co(o)[:,1],co(o)[:,0]+y,co(o)[:,2]],1)),fix(o))[1])(lathe((0,0,0),[(.001,-.03),(.62,-.03),(.62,.03),(.001,.03)],30)),WOOD,1)
    P=[(.3,-.3),(.36,-.3),(.36,.3),(.3,.3)]; o=lathe((0,0,0),[(.34,-.29),(.40,-.2),(.41,.0),(.40,.2),(.34,.29)],30); Q=co(o); setco(o,np.stack([Q[:,1],Q[:,0]+.35,Q[:,2]],1)); fix(o); add(o,RUB,1)
    for k in range(13): T([(math.sin(a)*.415,.10+k*.04,math.cos(a)*.415) for a in np.linspace(0,6.283,26,endpoint=False)],.019,BLK,6,True,0)
    for k in range(5): B((-.5+k*.25,.71,0),(.012,.012,1.1 if abs(k-2)<2 else .6),BLK,(0,0,0),.003,0)
    begin('cone',90); add(fix((lambda o:(setco(o,np.stack([co(o)[:,1],co(o)[:,0],co(o)[:,2]],1)),o)[1])(lathe((0,0,0),[(.165,.03),(.135,.05),(.032,.68),(.02,.70),(.001,.70)],20))),TAIL,1); B((0,.018,0),(.40,.036,.40),BLK,(0,0,0),.015,1)
    for y in(.32,.50): add(fix((lambda o:(setco(o,np.stack([co(o)[:,1],co(o)[:,0],co(o)[:,2]],1)),o)[1])(lathe((0,0,0),[(.137-(y-.045)*.163+.006,y-.05),(.137-(y+.045)*.163+.006,y+.05)],20))),WHITE,0)
    begin('bollard',90); o=lathe((0,0,0),[(.13,0),(.13,.04),(.085,.05),(.085,.84),(.075,.88),(.04,.905),(.001,.91)],18); Q=co(o); setco(o,np.stack([Q[:,1],Q[:,0],Q[:,2]],1)); fix(o); add(o,DARK,1)
    for y in(.62,.76): o=lathe((0,0,0),[(.0875,y-.035),(.0875,y+.035)],18); Q=co(o); setco(o,np.stack([Q[:,1],Q[:,0],Q[:,2]],1)); fix(o); add(o,YEL,0)
    begin('bench',260)
    for k in range(4): B((0,.45,-.17+k*.115),(1.7,.035,.095),WOOD,(0,0,0),.01,.8)
    for k in range(3): B((0,.60+k*.12,.245+k*.03),(1.7,.095,.032),WOOD,(-.2,0,0),.01,.8)
    for s in(-1,1): B((s*.68,.22,-.12),(.05,.44,.05),DARK,(.12,0,0),.01,.8); B((s*.68,.42,.20),(.05,.86,.05),DARK,(-.16,0,0),.01,.8); B((s*.68,.42,0),(.05,.05,.42),DARK,(0,0,0),.01,.6); B((s*.72,.64,-.02),(.05,.035,.42),DARK,(0,0,0),.012,.6)
    begin('bin',200); o=lathe((0,0,0),[(.20,0),(.23,.03),(.245,.78),(.262,.80),(.262,.84),(.20,.86),(.18,.80),(.17,.4),(.001,.4)],24); Q=co(o); setco(o,np.stack([Q[:,1],Q[:,0],Q[:,2]],1)); fix(o); add(o,DARK,1)
    for k in range(22): t=k/22*6.283; B((math.sin(t)*.243,.41,math.cos(t)*.243),(.03,.70,.014),PAINT,(0,t,0),.004,0)
    begin('hydrant',240); o=lathe((0,0,0),[(.17,0),(.17,.05),(.115,.06),(.11,.50),(.145,.51),(.145,.56),(.12,.60),(.07,.68),(.035,.70),(.035,.75),(.001,.75)],18); Q=co(o); setco(o,np.stack([Q[:,1],Q[:,0],Q[:,2]],1)); fix(o); add(o,TAIL,1)
    for s in(-1,1): add(lathe((s*.10,.40,0),[(.055,0),(.055,.07),(.07,.075),(.07,.11),(.03,.115),(.03,.14),(.001,.14)],12,s),TAIL,1)
    add(gbox('n',(0,.37,-.15),(.14,.14,.10),(0,0,0),.03),TAIL,1); add(gbox('n',(0,.37,-.21),(.05,.05,.03),(0,.78,0),.004),STEEL,0)
BUILD=[lambda:car('sedan',4.5,1.80,1.43,.92,(-.98,1.42),(-.28,.80),(.76,.90),(.99,.96),1600),
 lambda:car('suv',4.35,1.86,1.66,1.02,(-1.05,2.02),(-.38,1.72),(.92,1.02),(1.04,1.02),1600,2.6,.35,'suv'),
 lambda:car('van',4.95,1.96,2.02,1.10,(-1.72,2.42),(-.92,2.30),(.92,1.08),(1.12,1.12),1400,3.0,.34,'van'),
 bus,truck,lambda:container('box7',3.3,2.8,7,620),lambda:container('box14',3.4,3.1,14,760),cargo,cargotall,forklift,small]
def build():
    reset()
    for b in BUILD: b()
if __name__=='__main__':
    build(); C={PAINT:(.35,.05,.03),GLASS:(.02,.03,.04),RUB:(.02,.02,.02),BLK:(.012,.012,.012),STEEL:(.4,.4,.4),HEAD:(.5,.5,.5),TAIL:(.4,.02,.01),WOOD:(.35,.22,.11),TRIM:(.5,.4,.2),CONC:(.4,.4,.4),TARP:(.1,.16,.1),DARK:(.05,.05,.055),AMB:(.8,.3,.02),YEL:(.7,.4,.03),WHITE:(.6,.6,.58),CARD:(.4,.3,.2)}
    M={}
    for k,c in C.items(): m=bpy.data.materials.new('m%d'%k); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value=(*c,1); b.inputs['Roughness'].default_value=.08 if k==GLASS else .3 if k in(PAINT,STEEL,HEAD) else .75; M[k]=m
    x=0; row=[('sedan',0,0),('suv',2.8,0),('van',5.6,0),('bus',9.4,0),('truck',13.4,0),('box7',-4,0),('box14',-9,2),('cargo',0,6.6),('cargotall',4,6.6),('forklift',7.6,6.4),('barrel',9.4,6.4),('pallet',11,6.4),('tires',12.6,6.4),('spool',14.4,6.4),('cone',9.4,7.8),('bollard',10.2,7.8),('bench',12,7.9),('bin',13.6,7.9),('hydrant',14.6,7.9)]
    for n,px,pz in row:
        for o,m,_ in ASSETS[n].high: o.data.materials.clear(); o.data.materials.append(M[m]); o.location=(px,pz*1.0-(0 if pz<3 else 0),0)
        print(n,sum(len(o.data.polygons) for o,_,_ in ASSETS[n].high))
    p=mesh('floor',np.array([[-60,0,-60],[60,0,-60],[60,0,60],[-60,0,60]]),[(0,1,2,3)])
    shoot('/tmp/v',views=((28,24),(208,24)),target=(4,2.5,.8),dist=25,res=(1500,700),lens=38,samples=20)
    shoot('/tmp/w',views=((35,10),(215,12)),target=(2.5,0,.8),dist=9.5,res=(1500,700),lens=38,samples=20)
