import sys,time; from arch import *; import kit
S=int(sys.argv[1]); AOS=int(sys.argv[2]); reset(); t0=time.time()
SC=dict(gantry=.13,tank=.62,hvac=.8,stairhead=.55,mast=.45,chimney=.6,skylight=.6,escape=.8,wpanel=.72,wblank=.72,wdoor=.8,wroof=.6,cornice=.95,corner=.75,baybrick=1.15,baybalcony=1.05,bayshutter=1.15,bayplain=.85)
# albedo (sRGB-ish neutral), gloss level. Paint sits at .75 and is tinted in the shader
ALB={PAINT:(.86,.86,.86),GLASS:(.045,.06,.07),RUB:(.10,.10,.10),BLK:(.085,.088,.09),STEEL:(.62,.63,.64),HEAD:(.80,.83,.86),TAIL:(.52,.05,.035),WOOD:(.60,.45,.29),TRIM:(.72,.68,.60),CONC:(.6,.6,.58),TARP:(.17,.27,.24),DARK:(.16,.17,.18),AMB:(.85,.45,.08),YEL:(.85,.60,.10),WHITE:(.82,.82,.78),CARD:(.6,.47,.32)}
GL={PAINT:.75,GLASS:1,RUB:.08,BLK:.14,STEEL:.44,HEAD:.5,TAIL:.5,WOOD:.05,TRIM:.45,CONC:.03,TARP:.12,DARK:.2,AMB:.5,YEL:.34,WHITE:.42,CARD:.03}
def emit(name,col):
    m=bpy.data.materials.new(name); m.use_nodes=True; n=m.node_tree; n.nodes.clear(); e=n.nodes.new('ShaderNodeEmission'); o=n.nodes.new('ShaderNodeOutputMaterial'); e.inputs[0].default_value=(*col,1); n.links.new(e.outputs[0],o.inputs[0]); return m
MC={k:emit('c%d'%k,v) for k,v in ALB.items()}; MM={k:emit('m_%d'%k,(1,1,1) if k==PAINT else (0,0,0)) for k in GL}; MG={k:emit('g%d'%k,(v,v,v)) for k,v in GL.items()}
lows=[]
def process(n,A0):
    a=len(lows)
    L=[]
    for o,mat,lw in A0.high+[(o,None,q) for o,q in A0.low]:
        if lw<=0: continue
        l=o.copy(); l.data=o.data.copy(); bpy.context.scene.collection.objects.link(l); bpy.context.view_layer.objects.active=l
        m=l.modifiers.new('t','TRIANGULATE'); bpy.ops.object.modifier_apply(modifier='t'); L.append((l,lw,mat is None))
        if mat is None: bpy.data.objects.remove(o)
    area=np.array([sum(p.area for p in l.data.polygons)*lw*(1.6 if big else 1) for l,lw,big in L]); cnt=np.array([len(l.data.polygons) for l,_,_ in L]); w=area**.45; lo=np.where([b and c<90 for (_,_,b),c in zip(L,cnt)],cnt,12); B0=np.minimum(cnt,np.maximum(lo,A0.tris*w/w.sum()))
    for _ in range(4): rest=A0.tris-B0.sum(); B0=np.minimum(cnt,np.maximum(lo,B0+rest*w/w.sum()))
    for (l,_,_),b in zip(L,B0):
        m=l.modifiers.new('d','DECIMATE'); m.ratio=float(min(1,b/len(l.data.polygons))); m.use_collapse_triangulate=True; bpy.context.view_layer.objects.active=l; bpy.ops.object.modifier_apply(modifier='d'); l.data.materials.clear()
    bpy.ops.object.select_all(action='DESELECT')
    for l,_,_ in L: l.select_set(True)
    bpy.context.view_layer.objects.active=L[0][0]; bpy.ops.object.join(); q=bpy.context.object; q.name='low_'+n; q.location=(0,0,0)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(48)); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.quads_convert_to_tris(); bpy.ops.object.mode_set(mode='OBJECT'); bpy.ops.object.modifier_apply(modifier=q.modifiers[0].name) if q.modifiers else None
    at=q.data.attributes.new('aid','INT','FACE'); at.data.foreach_set('value',np.full(len(q.data.polygons),a,np.int32)); lows.append(q)
    groups={}
    for o,mat,_ in A0.high: groups.setdefault(mat,[]).append(o)
    A0.high=[]
    for mat,L2 in groups.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in L2: o.data.materials.clear(); o.select_set(True)
        bpy.context.view_layer.objects.active=L2[0]
        if len(L2)>1: bpy.ops.object.join()
        o=bpy.context.view_layer.objects.active; A0.high.append((o,mat,0)); bpy.context.scene.collection.objects.unlink(o)
    bpy.context.scene.collection.objects.unlink(q); print(n,len(q.data.polygons),round(time.time()-t0),flush=True)

for f in BUILD:
    k0=set(ASSETS); f()
    for n in [x for x in ASSETS if x not in k0]: process(n,ASSETS[n])
names=list(ASSETS); link=bpy.context.scene.collection.objects.link; unlink=bpy.context.scene.collection.objects.unlink
for q in lows: link(q)
# unwrap each, scaled, then pack together
for q,n in zip(lows,names):
    bpy.ops.object.select_all(action='DESELECT'); q.select_set(True); bpy.context.view_layer.objects.active=q
    if not q.data.uv_layers: q.data.uv_layers.new(name='uv')
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(62),island_margin=.001,correct_aspect=True,scale_to_bounds=False); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode='OBJECT')
    me=q.data; me.calc_loop_triangles(); U=np.zeros(len(me.loops)*2,np.float32); me.uv_layers.active.data.foreach_get('uv',U); U=U.reshape(-1,2); T3=U.reshape(-1,3,2); ua=np.abs((T3[:,1,0]-T3[:,0,0])*(T3[:,2,1]-T3[:,0,1])-(T3[:,2,0]-T3[:,0,0])*(T3[:,1,1]-T3[:,0,1])).sum()/2; ga=sum(p.area for p in me.polygons)
    U*=math.sqrt(ga/ua)*SC.get(n,1.0 if n in('sedan','suv','van') else 1.25)*.05; me.uv_layers.active.data.foreach_set('uv',U.ravel()); me.uv_layers.active.name='uv'
bpy.ops.object.select_all(action='DESELECT')
for q in lows: q.select_set(True)
bpy.context.view_layer.objects.active=lows[0]; bpy.ops.object.join(); low=bpy.context.object
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(rotate=True,margin_method='FRACTION',margin=.0011); bpy.ops.object.mode_set(mode='OBJECT')
sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.use_denoising=False; w=bpy.data.worlds.new('w'); sc.world=w; w.light_settings.distance=.45
img={}
for k,c in(('N',(.5,.5,1)),('A',(1,1,1)),('C',(0,0,0)),('G',(0,0,0)),('M',(0,0,0))):
    img[k]=bpy.data.images.new(k,S,S,is_data=True); img[k].pixels.foreach_set(np.tile(np.array([*c,1],np.float32),S*S))
mt=bpy.data.materials.new('bk'); mt.use_nodes=True; nd=mt.node_tree.nodes.new('ShaderNodeTexImage'); mt.node_tree.nodes.active=nd; low.data.materials.clear(); low.data.materials.append(mt)
sep=[]
for a in range(len(names)):
    c=low.copy(); c.data=low.data.copy(); sc.collection.objects.link(c); bm=bmesh.new(); bm.from_mesh(c.data); ly=bm.faces.layers.int['aid']; bmesh.ops.delete(bm,geom=[q for q in bm.faces if q[ly]!=a],context='FACES'); bm.to_mesh(c.data); bm.free(); c.hide_render=True; sep.append(c)
low.hide_render=True
floor=mesh('floor',np.array([[-30,-.002,-30],[30,-.002,-30],[30,-.002,30],[-30,-.002,30]]),[(0,1,2,3)]); floor.hide_render=True
for kind,key in(('NORMAL','N'),('EMIT','C'),('EMIT','G'),('EMIT','M'),('AO','A')):
    nd.image=img[key]; sc.cycles.samples=AOS if key=='A' else 6; t=time.time(); floor.hide_render=True
    for a,n in enumerate(names):
        H=ASSETS[n].high; bpy.ops.object.select_all(action='DESELECT')
        for o,mat,_ in H:
            link(o); o.hide_render=False; o.select_set(True)
            if key in 'CGM': o.data.materials.clear(); o.data.materials.append({'C':MC,'G':MG,'M':MM}[key][mat])
        c=sep[a]; c.hide_render=False; c.select_set(True); bpy.context.view_layer.objects.active=c; big=n in('sedan','suv','van','bus','truck','box7','box14')
        bpy.ops.object.bake(type=kind,use_selected_to_active=True,cage_extrusion=.10 if n=='gantry' else .065 if n[0]=='w' or n.startswith('bay') or n=='corner' else .04,max_ray_distance=.3 if n=='gantry' else .20 if n.startswith('bay') or n[0]=='w' else .12,margin=5,use_clear=False,normal_space='TANGENT')
        for o,_,_ in H: unlink(o)
        c.hide_render=True
    img[key].filepath_raw='/tmp/arch_%s.png'%key; img[key].file_format='PNG'; img[key].save(); print(kind,key,time.time()-t,flush=True)
me=low.data; n=len(me.loops); vi=np.zeros(n,np.int32); me.loops.foreach_get('vertex_index',vi); P=np.zeros(len(me.vertices)*3,np.float32); me.vertices.foreach_get('co',P); P=UG(P.reshape(-1,3)); cn=np.zeros(n*3,np.float32); me.corner_normals.foreach_get('vector',cn); cn=UG(cn.reshape(-1,3)); U=np.zeros(n*2,np.float32); me.uv_layers.active.data.foreach_get('uv',U); U=U.reshape(-1,2); aid=np.zeros(len(me.polygons),np.int32); me.attributes['aid'].data.foreach_get('value',aid); assert n==3*len(aid)
np.savez('arch.npz',p=P[vi],n=cn,uv=U,aid=aid,names=np.array(names)); print('done',time.time()-t0,len(aid))
