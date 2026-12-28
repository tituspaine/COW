import sys,time; from human import *; from view import *
reset(); v,g,J=human(); W=weights(len(v)); p,s,M=pose(v,J,W); f=g['body']
hand=W[:,[12,15]].sum(1); foot=W[:,[6,9]].sum(1); head=W[:,2]
body=mesh('body',p,f)
keep=[q for q in f if all(hand[i]<.5 and foot[i]<.35 and head[i]<.35 and p[i,1]<1.53 for i in q) and max(q)<13380]
idx=sorted({i for q in keep for i in q}); re_={i:k for k,i in enumerate(idx)}
P=p[idx].copy(); F=[[re_[i] for i in q] for q in keep]
# relax anatomy then inflate
nb=[set() for _ in idx]
for q in F:
    for a,b in zip(q,q[1:]+q[:1]): nb[a].add(b); nb[b].add(a)
edge={}
for q in F:
    for a,b in zip(q,q[1:]+q[:1]): k=(min(a,b),max(a,b)); edge[k]=edge.get(k,0)+1
rim=np.zeros(len(P),bool)
for (a,b),n in edge.items():
    if n==1: rim[a]=rim[b]=True
for _ in range(14):
    Q=np.array([P[list(n)].mean(0) for n in nb]); Q[rim]=P[rim]; P=P*.5+Q*.5
def normals(P):
    N=np.zeros_like(P)
    for q in F:
        n=np.cross(P[q[2]]-P[q[0]],P[q[3 if len(q)>3 else 1]]-P[q[1]]); 
        for i in q: N[i]+=n
    return N/np.linalg.norm(N,axis=1,keepdims=True)
N=normals(P); w=W[idx]
leg=w[:,[4,5,7,8]].sum(1); arm=w[:,[10,11,13,14]].sum(1)
shin=w[:,[5,8]].sum(1)
th=.012+.017*leg+.006*shin+.007*arm+.008*arm*w[:,[11,14]].sum(1)
# trousers and sleeves stand clear at knee, seat and elbow
P=P+N*th[:,None]*np.where(rim,.35,1)[:,None]
o=mesh('suit',P,F)
m=o.modifiers.new('s','SUBSURF'); m.levels=2; bpy.context.view_layer.objects.active=o; o.select_set(True); bpy.ops.object.modifier_apply(modifier='s')
n=len(o.data.vertices); print('verts',n)
co=UG(np.array([x.co for x in o.data.vertices]))
pin=np.zeros(n)
pin=np.maximum(pin,np.clip(1-np.abs(co[:,1]-.985)/.035,0,1))            # belt
pin=np.maximum(pin,np.clip((co[:,1]-1.455)/.05,0,1)*(np.abs(co[:,0])<.13))  # collar
low=np.clip((.205-co[:,1])/.03,0,1); pin=np.maximum(pin,low)             # boots
for h,e in ((12,11),(15,14)):
    A=np.array(BIND[e]);B=np.array(WRIST[h]); t=((co-A)@(B-A))/((B-A)@(B-A)); d=np.linalg.norm(co-(A+t[:,None]*(B-A)),axis=1)
    pin=np.maximum(pin,np.where(d<.1,np.clip((t-.88)/.06,0,1),0))
vg=o.vertex_groups.new(name='pin')
for i in np.nonzero(pin>.01)[0]: vg.add([int(i)],float(pin[i]),'REPLACE')
c=body.modifiers.new('col','COLLISION'); body.collision.thickness_outer=.004; body.collision.cloth_friction=14
cl=o.modifiers.new('cloth','CLOTH'); S=cl.settings; S.quality=7; S.mass=.32; S.air_damping=1.5
S.tension_stiffness=S.compression_stiffness=22; S.shear_stiffness=9; S.bending_stiffness=.35; S.tension_damping=S.compression_damping=9
S.vertex_group_mass='pin'; S.pin_stiffness=1; S.shrink_min=-float(sys.argv[1] if len(sys.argv)>1 else .1)
cl.collision_settings.distance_min=.004; cl.collision_settings.collision_quality=3; cl.collision_settings.use_self_collision=False
sc=bpy.context.scene; T=int(sys.argv[2] if len(sys.argv)>2 else 45); cl.point_cache.frame_end=T; sc.frame_end=T; t=time.time()
for k in range(1,T+1): sc.frame_set(k)
print('sim',time.time()-t)
dg=bpy.context.evaluated_depsgraph_get(); ev=o.evaluated_get(dg); me=ev.to_mesh()
co=UG(np.array([x.co for x in me.vertices])); fs=[list(q.vertices) for q in me.polygons]
np.savez('suit.npz',v=co,f=np.array(fs))
bpy.data.objects.remove(o); mesh('suit2',co,fs); shoot('/tmp/c',samples=20)
