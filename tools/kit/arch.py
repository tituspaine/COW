import kit
from kit import *
STOR=3.2
def wallhole(name,w,h,hx,hy,hw,hh,depth=.22,arch=0):
    """wall slab with one opening, face at z=0"""
    x0,x1,y0,y1=-w/2,w/2,0,h; a,b,c,d=hx-hw/2,hx+hw/2,hy,hy+hh
    v=[];f=[]
    def q(p): i=len(v); v.extend(p); f.append(tuple(range(i,i+4)))
    for (X0,X1,Y0,Y1) in((x0,a,y0,y1),(b,x1,y0,y1),(a,b,y0,c),(a,b,d,y1)): q([[X0,Y0,0],[X1,Y0,0],[X1,Y1,0],[X0,Y1,0]])
    q([[a,c,0],[a,d,0],[a,d,-depth],[a,c,-depth]]); q([[b,d,0],[b,c,0],[b,c,-depth],[b,d,-depth]]); q([[a,d,0],[b,d,0],[b,d,-depth],[a,d,-depth]]); q([[b,c,0],[a,c,0],[a,c,-depth],[b,c,-depth]])
    o=mesh('wh',np.array(v,float),f,False); return add(o,PAINT,1)
def sash(cx,y,w,h,z=-.16,mull=1,bars=1,frame=WHITE):
    t=.06; B((cx,y+h/2,z-.035),(w,h,.02),GLASS,bevel=.002,low=1)
    for s in(-1,1): B((cx+s*(w/2-t/2),y+h/2,z),(t,h,.07),frame,bevel=.008,low=0)
    for yy in(y+t/2,y+h-t/2): B((cx,yy,z),(w,t,.07),frame,bevel=.008,low=0)
    if bars: B((cx,y+h*.5,z+.005),(w,.05,.07),frame,bevel=.008,low=0)
    for k in range(mull): B((cx+(k+1)*w/(mull+1)-w/2,y+h/2,z-.008),(.035,h,.05),frame,bevel=.006,low=0)
def sill(cx,y,w,mat=TRIM): B((cx,y-.05,.05),(w+.26,.10,.24),mat,bevel=.012,low=1)
def bay_a():
    begin('baybrick',74); wallhole('w',2,STOR,0,.85,1.05,1.75); sash(0,.85,1.05,1.75); sill(0,.85,1.05)
    for k in range(7): a=(k-3)*.075; B(((k-3)*.185,2.735+.0,.012),(.165,.27,.05),TRIM if k==3 else PAINT,(0,0,-a),.008,.0 if k!=3 else 0)
    B((0,2.73,.014),(1.42,.25,.03),PAINT,bevel=.006,low=1); B((0,.02,.02),(2,.10,.05),TRIM,bevel=.008,low=1)
def bay_b():
    begin('baybalcony',330); wallhole('w',2,STOR,0,.12,1.25,2.45); sash(0,.12,1.25,2.45,-.16,1,0)
    for k in(.9,1.75): B((0,.12+k,-.155),(1.25,.04,.06),WHITE,bevel=.006,low=0)
    B((0,2.68,.03),(1.55,.20,.12),TRIM,bevel=.02,low=1); B((0,.02,.42),(1.86,.13,.86),CONC,bevel=.02,low=1)
    for s in(-1,1): B((s*.70,-.14,.26),(.12,.24,.42),TRIM,(.3,0,0),.03,1)
    for y in(.14,1.02): 
        B((0,y,.80),(1.80,.045,.045),DARK,bevel=.008,low=1)
        for s in(-1,1): B((s*.88,y,.42),(.045,.045,.80),DARK,bevel=.008,low=1)
    for k in range(13): B((-.88+k*1.76/12,.58,.80),(.022,.88,.022),DARK,bevel=.003,low=1 if k%2==0 else .0)
    for s in(-1,1):
        for k in range(3): B((s*.88,.58,.18+k*.25),(.022,.88,.022),DARK,bevel=.003,low=1 if k==1 else 0)
    B((.52,.34,.52),(.5,.40,.30),TAIL,bevel=.03,low=0) if False else None
def bay_c():
    begin('bayshutter',110); wallhole('w',2,STOR,0,.95,.95,1.6); sash(0,.95,.95,1.6,-.16,1,1); sill(0,.95,.95)
    B((0,2.66,.05),(1.24,.16,.16),TRIM,bevel=.03,low=1); B((0,2.77,.08),(1.42,.07,.24),TRIM,bevel=.015,low=1)
    for s in(-1,1):
        B((s*.735,1.75,.03),(.46,1.62,.04),TARP,bevel=.006,low=1)
        for u in(-1,1): B((s*.735+u*.20,1.75,.05),(.06,1.62,.03),TARP,bevel=.006,low=0)
        for y in(.98,1.75,2.52): B((s*.735,y,.05),(.46,.07,.03),TARP,bevel=.006,low=0)
        for k in range(20): B((s*.735,1.05+k*.074,.045),(.36,.05,.016),TARP,(.5,0,0),.003,0)
    B((0,.02,.02),(2,.10,.05),TRIM,bevel=.008,low=1)
def bay_d():
    begin('bayplain',150); B((0,STOR/2,-.05),(2,STOR,.10),PAINT,bevel=.0005,low=1); B((0,.02,.02),(2,.10,.05),TRIM,bevel=.008,low=1)
    B((.42,1.55,.17),(.80,.56,.34),WHITE,bevel=.03,low=1)
    add(lathe((0,0,0),[(.001,.02),(.21,.02),(.23,0),(.23,-.02)],24),BLK,0); o=kit.cur.high[-1][0]; P=co(o); setco(o,np.stack([P[:,2]+.32,P[:,1]+1.55,P[:,0]+.345],1)); fix(o)
    for k in range(6): T([(.32+.21*math.cos(a)*(k+1)/6,1.55+.21*math.sin(a)*(k+1)/6,.365) for a in np.linspace(0,6.283,20,endpoint=False)],.004,STEEL,5,True,0)
    for k in range(6): B((.68,1.36+k*.075,.345),(.18,.03,.012),BLK,bevel=.004,low=0)
    for s in(-1,1): B((.42+s*.3,1.22,.17),(.04,.10,.36),STEEL,bevel=.005,low=.6)
    T(spline([(.08,1.4,.2),(-.05,1.2,.06),(-.06,.0,.05)],14),.022,WHITE,6,low=.6); T([(-.72,0,.09),(-.72,STOR,.09)],.055,DARK,10,low=.8)
    for y in(.5,2.1): B((-.72,y,.07),(.17,.05,.15),DARK,bevel=.008,low=.6)
    B((-.25,2.45,.02),(.36,.36,.05),DARK,bevel=.01,low=.6)
    for k in range(6): B((-.25,2.32+k*.05,.05),(.30,.022,.03),STEEL,(.5,0,0),.003,0)
def cornice():
    begin('cornice',60); B((0,.10,.05),(2,.20,.16),TRIM,bevel=.015,low=1); B((0,.27,.13),(2,.16,.32),TRIM,bevel=.03,low=1); B((0,.38,.18),(2,.07,.42),TRIM,bevel=.012,low=1); B((0,.68,-.10),(2,.56,.26),PAINT,bevel=.004,low=1); B((0,.985,-.10),(2,.09,.36),TRIM,bevel=.015,low=1)
    for k in range(8): B((-.875+k*.25,.135,.17),(.11,.13,.12),TRIM,bevel=.01,low=0)
    begin('corner',60); B((0,STOR/2,0),(.38,STOR,.38),PAINT,bevel=.012,low=1)
    for k in range(8): B((0,.20+k*.4,0),(.44,.34,.44),TRIM,bevel=.018,low=0 if k else 0)
    lowonly(gbox('p',(0,STOR/2,0),(.44,STOR,.44),(0,0,0),.012))
def roofkit():
    begin('hvac',620); B((0,.62,0),(2.3,1.0,1.3),WHITE,bevel=.03,low=1); B((0,.08,0),(2.1,.16,1.1),DARK,bevel=.01,low=1)
    for s in(-1,1):
        o=lathe((0,0,0),[(.46,0),(.46,.14),(.43,.14),(.42,.02),(.001,.02)],26); P=co(o); setco(o,np.stack([P[:,1]+s*.56,P[:,0]+1.12,P[:,2]],1)); fix(o); add(o,STEEL,1)
        for k in range(5): a=k*1.2566; B((s*.56+math.cos(a)*.2,1.16,math.sin(a)*.2),(.34,.02,.13),BLK,(.35,-a,0),.004,0)
        for r in(.14,.26,.38): T([(s*.56+r*math.cos(a),1.27,r*math.sin(a)) for a in np.linspace(0,6.283,20,endpoint=False)],.007,DARK,5,True,0)
        for k in range(14): B((s*.56,.28+k*.05,.655),(.95,.026,.02),BLK,(.4,0,0),.003,0)
    B((1.55,.55,0),(.85,.55,.55),STEEL,bevel=.02,low=1); B((1.95,.28,0),(.55,.55,.55),STEEL,bevel=.02,low=1)
    for k in range(3): B((1.3+k*.28,.55,0),(.03,.60,.60),STEEL,bevel=.005,low=0)
    T(spline([(-1.15,.4,.3),(-1.45,.4,.3),(-1.5,.05,.35),(-2.1,.05,.4)],12),.04,DARK,7,low=.6)
    begin('tank',760)
    o=lathe((0,0,0),[(.001,4.25),(1.42,3.55),(1.42,3.48),(1.28,3.48),(1.28,1.45),(.001,1.45)],28); P=co(o); setco(o,np.stack([P[:,1],P[:,0],P[:,2]],1)); fix(o); add(o,WOOD,0); q=dup(o); lowonly(q)
    for k in range(34): a=k/34*6.283; B((math.sin(a)*1.285,2.47,math.cos(a)*1.285),(.215,2.02,.05),WOOD,(0,a,0),.012,0)
    for y in(1.7,2.15,2.6,3.05,3.35): T([(math.sin(a)*1.325,y,math.cos(a)*1.325) for a in np.linspace(0,6.283,30,endpoint=False)],.018,DARK,5,True,0)
    for k in range(16): a=k/16*6.283; T([(math.sin(a)*.05,4.27,math.cos(a)*.05),(math.sin(a)*1.42,3.57,math.cos(a)*1.42)],.012,DARK,4,low=0)
    for x in(-.85,.85):
        for z in(-.85,.85): B((x,.70,z),(.13,1.4,.13),DARK,bevel=.01,low=1)
        T([(x,.1,-.85),(x,1.35,.85)],.03,DARK,5); T([(x,.1,.85),(x,1.35,-.85)],.03,DARK,5); T([(-.85,.1,x),(.85,1.35,x)],.03,DARK,5); T([(.85,.1,x),(-.85,1.35,x)],.03,DARK,5)
    B((0,1.40,0),(2.35,.10,2.35),WOOD,bevel=.01,low=1); T([(.3,1.45,1.3),(.3,.0,1.35)],.05,STEEL,8,low=.7)
    for s in(-1,1): T([(-.5+s*.18,.0,1.42),(-.5+s*.18,3.5,1.42)],.02,DARK,5)
    for k in range(11): B((-.5,.25+k*.3,1.42),(.36,.025,.025),DARK,bevel=.004,low=.8 if k%2 else 0)
    begin('stairhead',190); B((0,1.2,0),(2.4,2.4,2.6),PAINT,bevel=.008,low=1); B((0,2.45,.05),(2.64,.12,2.9),TRIM,bevel=.015,low=1); B((-.35,1.05,1.31),(1.04,2.12,.06),DARK,bevel=.01,low=1); B((-.35,1.05,1.335),(.90,2.0,.04),TARP,bevel=.01,low=0); B((-.35,1.62,1.355),(.5,.5,.03),GLASS,bevel=.02,low=0); B((-.0,1.05,1.375),(.12,.04,.05),STEEL,bevel=.01,low=0); B((.78,1.7,1.32),(.5,.5,.05),DARK,bevel=.01,low=.7)
    for k in range(8): B((.78,1.52+k*.05,1.35),(.44,.024,.02),STEEL,(.5,0,0),.003,0)
    B((-.35,2.24,1.42),(.32,.12,.22),AMB,bevel=.03,low=.7)
    begin('mast',330); T([(0,0,0),(0,5.2,0)],.045,STEEL,8); 
    for k,(y,w) in enumerate(((4.9,1.1),(4.55,1.35),(4.2,1.0))):
        T([(-w/2,y,0),(w/2,y,0)],.014,STEEL,5)
        for j in range(5): T([(-w/2+j*w/4,y,-.24),(-w/2+j*w/4,y,.24)],.010,STEEL,4,low=.9)
    for a in(.4,2.5,4.6): T([(0,3.6,0),(math.sin(a)*1.5,.02,math.cos(a)*1.5)],.008,DARK,4)
    o=lathe((0,0,0),[(.001,0),(.2,.03),(.36,.11),(.46,.21),(.45,.215),(.35,.12),(.001,.012)],24); P=co(o); setco(o,np.stack([P[:,1]+.16,P[:,2]+2.0,P[:,0]+.12],1)); fix(o); add(o,WHITE,1); T([(.16,1.65,.18),(.16,2.0,.62)],.012,STEEL,5); B((.16,2.0,.62),(.07,.07,.09),BLK,bevel=.015,low=.8); B((0,.06,0),(.5,.12,.5),CONC,bevel=.015,low=1)
    begin('chimney',170); B((0,.75,0),(.95,1.5,.62),PAINT,bevel=.006,low=1); B((0,1.54,0),(1.10,.14,.78),TRIM,bevel=.02,low=1)
    for s in(-1,1): o=lathe((0,0,0),[(.15,0),(.12,.42),(.145,.46),(.145,.52),(.10,.52),(.09,.1),(.001,.1)],14); P=co(o); setco(o,np.stack([P[:,1]+s*.24,P[:,0]+1.6,P[:,2]],1)); fix(o); add(o,TAIL if False else WOOD,.7)
    begin('skylight',120); B((0,.16,0),(2.2,.32,1.5),CONC,bevel=.015,low=1)
    for s in(-1,1): B((0,.55,s*.36),(2.1,.05,.95),STEEL,(s*.62,0,0),.01,.8); B((0,.58,s*.38),(1.98,.04,.80),GLASS,(s*.62,0,0),.004,.8)
    for s in(-1,1):
        for k in range(5): B((-1.0+k*.5,.60,s*.39),(.05,.05,.86),STEEL,(s*.62,0,0),.004,0)
def escape():
    begin('escape',520) # one storey of an iron fire escape: 3.0 wide, 0.95 deep, platform at y=0
    B((0,-.03,.50),(3.0,.05,.90),DARK,bevel=.004,low=1)
    for k in range(15): B((0,.004,.08+k*.06),(2.96,.02,.02),STEEL,bevel=.002,low=0)
    for y in(.52,1.02):
        T([(-1.48,y,.94),(1.48,y,.94)],.018,DARK,5)
        for s in(-1,1): T([(s*1.48,y,.04),(s*1.48,y,.94)],.018,DARK,5)
    for k in range(9): T([(-1.48+k*.37,0,.94),(-1.48+k*.37,1.02,.94)],.011,DARK,4,low=1)
    for s in(-1,1): T([(s*1.48,0,.94),(s*1.48,1.02,.94)],.02,DARK,5); T([(s*1.2,-.05,.88),(s*1.2,-.75,.03)],.022,DARK,5)
    # flight up to the next platform
    a=np.array([-1.0,.0,.72]);b=np.array([1.05,3.17,.72])
    for z in(.52,.90):
        T([(a[0],0,z),(b[0],b[1],z)],.026,DARK,5); T([(a[0],.85,z),(b[0]-.1,b[1]+.70,z)],.014,DARK,4)
    for k in range(12): q=a+(b-a)*(k+.5)/12; B((q[0],q[1],.71),(.20,.025,.38),STEEL,bevel=.003,low=1)
def ware():
    begin('wpanel',150) # 3.0 x 4.5, plinth, brick base, corrugated upper, strip window
    B((0,.18,.04),(3,.36,.10),CONC,bevel=.012,low=1); B((0,1.25,-.03),(3,1.85,.10),TRIM,bevel=.003,low=1); B((0,2.2,.05),(3,.12,.14),STEEL,bevel=.01,low=1)
    o=corr(-1.5,1.5,2.2,4.5,.06,'z',.20,.032); add(o,PAINT,0); lowonly(gbox('p',(0,3.35,-.01),(3,2.3,.10),(0,0,0),.003)); B((0,3.35,-.08),(3,2.3,.05),PAINT,bevel=.003,low=0)
    B((0,3.52,.05),(2.4,.92,.11),DARK,bevel=.01,low=1)
    for k in range(4): B((-.885+k*.59,3.52,.10),(.53,.78,.03),GLASS,bevel=.006,low=0)
    B((0,3.52,.115),(2.34,.045,.03),DARK,bevel=.004,low=0); B((0,3.03,.12),(2.56,.06,.20),STEEL,bevel=.008,low=1); B((0,4.02,.10),(2.56,.05,.18),STEEL,bevel=.008,low=1)
    B((0,4.44,.10),(3,.14,.18),STEEL,bevel=.01,low=1); B((-1.5,2.25,.07),(.16,4.5,.12),STEEL,bevel=.008,low=1); T([(1.32,.1,.13),(1.32,4.4,.13)],.055,DARK,9,low=.8)
    for y in(.6,1.9,3.1,4.1): B((1.32,y,.11),(.18,.05,.17),STEEL,bevel=.006,low=0)
    begin('wblank',110)
    B((0,.18,.04),(3,.36,.10),CONC,bevel=.012,low=1); B((0,1.25,-.03),(3,1.85,.10),TRIM,bevel=.003,low=1); B((0,2.2,.05),(3,.12,.14),STEEL,bevel=.01,low=1)
    o=corr(-1.5,1.5,2.2,4.5,.06,'z',.20,.032); add(o,PAINT,0); lowonly(gbox('p',(0,3.35,-.01),(3,2.3,.10),(0,0,0),.003)); B((0,3.35,-.08),(3,2.3,.05),PAINT,bevel=.003,low=0)
    B((0,4.44,.10),(3,.14,.18),STEEL,bevel=.01,low=1); B((-1.5,2.25,.07),(.16,4.5,.12),STEEL,bevel=.008,low=1); B((.5,3.3,.08),(.9,.9,.10),DARK,bevel=.01,low=1)
    for k in range(9): B((.5,2.94+k*.09,.13),(.80,.05,.04),STEEL,(.55,0,0),.004,0)
    B((-.55,1.35,.10),(.55,.75,.20),STEEL,bevel=.02,low=1); B((-.55,1.42,.205),(.12,.12,.02),YEL,(0,0,0),.004,0); T([(-.55,1.7,.08),(-.55,2.9,.10)],.024,STEEL,6,low=.7)
    begin('wdoor',330) # 4.2 wide roller door bay
    B((0,2.25,-.06),(4.2,4.5,.10),TRIM,bevel=.003,low=1); o=corr(-2.1,2.1,3.35,4.5,.06,'z',.20,.032); add(o,PAINT,0); lowonly(gbox('p',(0,3.92,-.01),(4.2,1.15,.10),(0,0,0),.003)); B((0,3.92,-.08),(4.2,1.15,.05),PAINT,bevel=.003,low=0)
    for s in(-1,1): B((s*1.72,1.5,.06),(.20,3.0,.18),DARK,bevel=.012,low=1); B((s*1.72,.55,.19),(.24,1.1,.20),YEL,bevel=.03,low=1); 
    for s in(-1,1):
        for k in range(3): B((s*1.72,.22+k*.36,.195),(.25,.15,.205),BLK,(0,0,.0),.03,0)
    for k in range(27): B((0,.10+k*.106,.03),(3.24,.098,.035),WHITE,bevel=.018,low=0)
    lowonly(gbox('p',(0,1.48,.02),(3.24,2.94,.04),(0,0,0),.004)); B((0,1.5,-.0),(3.24,2.9,.01),DARK,bevel=.001,low=0); B((0,.06,.05),(3.24,.10,.05),BLK,bevel=.01,low=0); B((0,3.16,.16),(3.85,.42,.42),STEEL,bevel=.04,low=1); B((0,4.44,.10),(4.2,.14,.18),STEEL,bevel=.01,low=1)
    B((1.95,1.45,.08),(.22,.34,.12),STEEL,bevel=.015,low=.8); B((1.95,1.53,.145),(.06,.06,.02),TAIL,bevel=.02,low=0); B((1.95,1.40,.145),(.06,.06,.02),TARP,bevel=.02,low=0); B((0,3.75,.35),(1.4,.10,.24),DARK,bevel=.02,low=1); B((0,3.69,.35),(1.3,.03,.18),HEAD,bevel=.008,low=.8)
    for s in(-1,1): T([(s*.5,3.8,.05),(s*.5,3.78,.3)],.02,DARK,5,low=.6)
    begin('wroof',90); B((0,.12,0),(3,.24,.62),STEEL,bevel=.02,low=1); B((0,.27,-.05),(3,.06,.80),DARK,bevel=.008,low=1); T([(-1.5,1.1,-.1),(1.5,1.1,-.1)],.028,YEL,6); T([(-1.5,.7,-.1),(1.5,.7,-.1)],.02,YEL,5); T([(0,.25,-.1),(0,1.1,-.1)],.024,YEL,6); T([(-1.48,.25,-.1),(-1.48,1.1,-.1)],.024,YEL,6)
def crane():
    begin('gantry',2300) # ship-to-shore crane, 26 m high, boom along +z
    for x in(-7,7):
        for z in(-5,5): B((x,9.5,z),(.9,19,.9),PAINT,bevel=.05,low=1); B((x,.6,z),(2.4,1.0,1.1),DARK,bevel=.08,low=1); [B((x+k*.7,.3,z),(.5,.6,.7),STEEL,bevel=.08,low=.5) for k in(-1,1)]
        B((x,4.2,0),(.7,.9,10),PAINT,bevel=.05,low=1); T([(x,4.6,-4.6),(x,18,4.6)],.22,PAINT,7); B((x,18.6,0),(.9,1.2,12),PAINT,bevel=.05,low=1)
        T([(x*.35,27.5,-1),(x,19,-5)],.28,PAINT,7); T([(x*.35,27.5,-1),(x,19,5)],.28,PAINT,7)
    for z in(-5,5): B((0,18.6,z),(14,1.1,.9),PAINT,bevel=.05,low=1); B((0,5,z),(14,.7,.6),PAINT,bevel=.05,low=1) if z<0 else None
    B((0,27.6,-1),(5.4,.7,.7),PAINT,bevel=.05,low=1)
    for s in(-1,1):
        B((s*1.9,20.4,7),(.55,1.3,46),PAINT,bevel=.04,low=1)
        T([(s*1.9,21.0,28),(s*1.9,27.6,-1)],.12,STEEL,6); T([(s*1.9,21.0,14),(s*1.9,27.6,-1)],.12,STEEL,6); T([(s*1.9,21.0,-15),(s*1.9,27.6,-1)],.12,STEEL,6)
        for k in range(23): T([(s*1.9,21.05,-15+k*2),(s*1.9,22.1,-15+k*2)],.03,YEL,4,low=.5 if k%2 else 0)
        T([(s*1.9,22.1,-15.5),(s*1.9,22.1,29.5)],.04,YEL,5)
    for k in range(12): B((0,20.3,-15+k*4),(3.8,.4,.35),PAINT,bevel=.03,low=.7); T([(-1.9,20.3,-15+k*4),(1.9,20.3,-11+k*4)],.09,PAINT,5,low=.7) if k<11 else None
    B((0,22.0,-9),(5.2,3.0,7),WHITE,bevel=.1,low=1); B((0,23.6,-9),(5.6,.2,7.4),DARK,bevel=.03,low=1)
    for k in range(5): B((2.62,22.2,-11.6+k*1.3),(.06,.9,.8),BLK,bevel=.02,low=0); B((-2.62,22.2,-11.6+k*1.3),(.06,.9,.8),BLK,bevel=.02,low=0)
    B((0,19.2,17),(3.2,1.0,3.6),DARK,bevel=.06,low=1); B((1.2,17.6,19.2),(1.7,2.0,2.0),WHITE,bevel=.08,low=1); B((1.2,17.6,20.22),(1.5,1.4,.05),GLASS,bevel=.03,low=0); B((1.2,17.6,19.2),(1.74,1.1,1.5),GLASS,bevel=.03,low=0)
    for x in(-1,1):
        for z in(-1,1): T([(x*.8,19,17+z*1.2),(x*.8,11.2,17+z*1.2)],.05,DARK,5)
    B((0,11,17),(2.5,.5,6.1),YEL,bevel=.06,low=1)
    for k in range(9): B((-7.7,1.6+k*2,-4.6+(k%2)*.0),(1.0,.12,2.2),STEEL,bevel=.02,low=.7); T([(-7.7,1.6+k*2,-5.5 if k%2 else -3.7),(-7.7,3.6+k*2,-3.7 if k%2 else -5.5)],.07,STEEL,5,low=.7) if k<8 else None
BUILD=[bay_a,bay_b,bay_c,bay_d,cornice,roofkit,escape,ware,crane]
if __name__=='__main__':
    reset(); [b() for b in BUILD]
    C={PAINT:(.42,.17,.11),GLASS:(.02,.03,.04),RUB:(.02,.02,.02),BLK:(.012,.012,.012),STEEL:(.4,.4,.4),HEAD:(.8,.8,.8),TAIL:(.4,.02,.01),WOOD:(.30,.19,.10),TRIM:(.5,.46,.38),CONC:(.35,.35,.35),TARP:(.05,.14,.11),DARK:(.05,.05,.055),AMB:(.8,.4,.05),YEL:(.7,.45,.03),WHITE:(.6,.6,.58),CARD:(.4,.3,.2)}
    M={}
    for k,c in C.items(): m=bpy.data.materials.new('m%d'%k); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value=(*c,1); b.inputs['Roughness'].default_value=.08 if k==GLASS else .75; M[k]=m
    row=dict(baybrick=(-8,0),baybalcony=(-5.8,0),bayshutter=(-3.6,0),bayplain=(-1.4,0),cornice=(-8,3.4),corner=(0,0),hvac=(3,0),tank=(7,0),stairhead=(10.5,0),mast=(13,0),chimney=(14.6,0),skylight=(3,2.2),escape=(-5,-5),wpanel=(-9,5),wblank=(-5.8,5),wdoor=(-2,5),wroof=(-9,9.8),gantry=(60,0))
    for n,(px,py) in row.items():
        for o,m,_ in ASSETS[n].high: o.data.materials.clear(); o.data.materials.append(M[m]); o.location=(px,0,py)
        for o,_ in ASSETS[n].low: o.hide_render=True
        print(n,sum(len(o.data.polygons) for o,_,_ in ASSETS[n].high))
    for o in ASSETS['escape'].high: o[0].location=(4,0,5)
    shoot('/tmp/x',views=((180,6),(215,18)),target=(2.5,0,4.6),dist=24,res=(1500,760),lens=36,samples=20)
    shoot('/tmp/y',views=((215,8),),target=(60,0,13),dist=62,res=(900,700),lens=36,samples=20)
