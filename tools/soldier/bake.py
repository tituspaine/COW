import sys,time,json; from gear import *; import gear
from scipy.spatial import cKDTree
SET=sys.argv[1]; SIZE=int(sys.argv[2]); AOS=int(sys.argv[3]) if len(sys.argv)>3 else 24
p,W,f,M,J,g=build(); t0=time.time()
W=W.copy(); body_ids=sorted({i for q in f for i in q if i<13380}); tree=cKDTree(p[body_ids]); BW=W[body_ids]
# soften joint weights a little for cloth
def wbody(P):
    d,i=tree.query(P,k=8); w=1/(d+.004)**2; w/=w.sum(1,keepdims=True); return (BW[i]*w[:,:,None]).sum(1)
def weigh(P,spec,name):
    w=np.zeros((len(P),20))
    if spec=='body':
        w=wbody(P); a=w[:,[12,15]].sum(1)  # sleeves never follow the hand
        for h,e in((12,11),(15,14)): w[:,e]+=w[:,h]; w[:,h]=0
        for a,s in((6,5),(9,8)): w[:,s]+=w[:,a]; w[:,a]=0
        w[:,1]+=w[:,2]; w[:,2]=0
        # the belt line belongs to the hips, the chest to the torso
    elif spec=='neck': t=np.clip((P[:,1]-1.50)/.07,0,1); w[:,2]=t; w[:,1]=1-t
    elif isinstance(spec,tuple): a,b,y0,y1=spec; t=np.clip((P[:,1]-y0)/(y1-y0),0,1); w[:,b]=t; w[:,a]=1-t
    else: w[:,spec]=1
    return w
ARM=('glove','knuck','cuff','gaunt','watch','dial','wstrap')
if SET=='arms':
    keep=[]
    for q in list(parts):
        o=q[0]
        if o.name=='suit':
            co=UG([x.co for x in o.data.vertices]); w=wbody(co); ok=(w[:,[11,14,12,15]].sum(1)>.40)
            bm=bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm,geom=[bm.verts[i] for i in np.nonzero(~ok)[0]],context='VERTS'); bm.to_mesh(o.data); bm.free(); keep.append((o,CLOTH,'body',.13))
        elif o.name.startswith(ARM): keep.append((o,q[1],q[2],min(1,q[3]*(1.5 if o.name.startswith('glove') else 1.25))))
        else: bpy.data.objects.remove(o)
    parts[:]=keep
lows=[]
for k,(o,mat,spec,ratio) in enumerate(parts):
    l=o.copy(); l.data=o.data.copy(); l.name='low_'+o.name; bpy.context.scene.collection.objects.link(l)
    tq=l.modifiers.new('t','TRIANGULATE'); bpy.context.view_layer.objects.active=l; bpy.ops.object.modifier_apply(modifier='t')
    n0=len(l.data.polygons); dim=max(o.dimensions); nm=o.name
    B=(44 if dim<.08 else 84 if dim<.2 else 140)
    for a,b0 in (('suit',3700),('skin',260),('mask',520),('glove',620),('boot',430),('sole',90),('helmet',430),('roll',330),('front',220),('back',220),('pack',170),('cumm',110),('yoke',110),('belt',170),('lens',90),('frame',150),('lace',14),('e',30) if nm in('el','er') else ('zz',0)):
        if nm.startswith(a) and nm not in('packp','packt','packb','bbuckle'): B=b0
    if SET=='arms': B={'suit':3000,'glove':2300,'watch':170,'dial':30,'knuck':90,'cuff':260,'gaunt':260,'wstrap':240}[next(k for k in('suit','glove','watch','dial','knuck','cuff','gaunt','wstrap') if nm.startswith(k))]
    m=l.modifiers.new('d','DECIMATE'); m.ratio=min(1,B/max(1,n0)); m.use_collapse_triangulate=True; bpy.context.view_layer.objects.active=l; bpy.ops.object.modifier_apply(modifier='d')
    if len(l.data.polygons)<1: bpy.data.objects.remove(l); continue
    a=l.data.attributes.new('pid','INT','FACE'); a.data.foreach_set('value',np.full(len(l.data.polygons),k,np.int32)); lows.append((l,k))
    if ratio>.3 and len(l.data.polygons)>400: print('dense',o.name,len(l.data.polygons))
print('low tris',sum(len(l.data.polygons) for l,_ in lows)); 
big=sorted(((len(l.data.polygons),l.name) for l,_ in lows),reverse=True)[:14]; print(big)
bpy.ops.object.select_all(action='DESELECT')
for l,_ in lows: l.select_set(True)
bpy.context.view_layer.objects.active=lows[0][0]; bpy.ops.object.join(); low=bpy.context.object; low.name='LOW'
q=low.modifiers.new('t','TRIANGULATE'); bpy.ops.object.modifier_apply(modifier='t'); print('joined',len(low.data.polygons))
bpy.ops.object.shade_smooth_by_angle(angle=math.radians(62)) if hasattr(bpy.ops.object,'shade_smooth_by_angle') else None
low.data.uv_layers.new(name='uv') if not low.data.uv_layers else None
me=low.data; nf=len(me.polygons); cen=np.zeros(nf*3,np.float32); me.polygons.foreach_get('center',cen); cen=UG(cen.reshape(-1,3)); fnn=np.zeros(nf*3,np.float32); me.polygons.foreach_get('normal',fnn); fnn=UG(fnn.reshape(-1,3)); pid0=np.zeros(nf,np.int32); me.attributes['pid'].data.foreach_get('value',pid0)
lab=np.full(nf,-1,np.int64); soft_names=('suit','mask','glove','boot','helmet','roll','skin','sole','lens')
for k in sorted(set(pid0)):
    nm=parts[k][0].name; s0=pid0==k; C=cen[s0]
    if not nm.startswith(soft_names): continue
    if nm=='suit':
        w=wbody(C); 
        for a0,b0 in((12,11),(15,14),(6,5),(9,8)): w[:,b0]+=w[:,a0]; w[:,a0]=0
        w[:,0]+=0; D=w.argmax(1); half=np.zeros(len(C),int)
        for sl in set(D):
            m=D==sl
            if sl in BIND and sl+1 in BIND and sl not in(0,1,2): A0=np.array(BIND[sl]);B0=np.array(BIND[sl+1]); ax=unit(B0-A0); r=C[m]-A0; r=r-np.outer(r@ax,ax); ref=np.array([0,0,-1.]) if abs(ax[2])<.8 else np.array([1.,0,0]); ref=unit(ref-ax*(ref@ax)); half[m]=(r@ref>0)
            else: half[m]=C[m][:,2]<-.01
        # tidy single stray faces
        lab[s0]=1000*k+D*2+half
    elif nm.startswith('helmet'): lab[s0]=1000*k+(fnn[s0]@np.array([0,1,0])*0+((C-C.mean(0))*fnn[s0]).sum(1)>0)
    elif nm.startswith('roll'): lab[s0]=1000*k+(np.arctan2(C[:,0],-C[:,2]-.043)//(math.pi/2)).astype(int)+2
    elif nm.startswith('glove'):
        n0=unit(GRIP[nm[-1]]['n']); lab[s0]=1000*k+(fnn[s0]@n0>0)
    else: lab[s0]=1000*k+(C[:,0]>C[:,0].mean() if nm.startswith('boot') else C[:,2]<C[:,2].mean() if nm!='sole' else fnn[s0][:,1]>0)
bm=bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
for _ in range(3):
    for q in bm.faces:
        l=lab[q.index]
        if l<0: continue
        nb=[lab[r.index] for e in q.edges for r in e.link_faces if r is not q]
        if nb and nb.count(l)<=1 and len(nb)>1:
            c=max(set(nb),key=nb.count)
            if nb.count(c)>=2: lab[q.index]=c
for e in bm.edges: e.seam=bool(len(e.link_faces)!=2 or lab[e.link_faces[0].index]!=lab[e.link_faces[1].index])
for q in bm.faces: q.select=False
bm.to_mesh(me); bm.free()
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_mode(type='FACE')
def pick(test):
    bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT'); me.polygons.foreach_set('select',test); me.update(); bpy.ops.object.mode_set(mode='EDIT')
pick(lab<0); bpy.ops.uv.smart_project(angle_limit=math.radians(80),island_margin=.002,correct_aspect=True,scale_to_bounds=False)
pick(lab>=0); bpy.ops.uv.unwrap(method='ANGLE_BASED',margin=.002)
bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(rotate=True,margin_method='FRACTION',margin=.0016)
bpy.ops.object.mode_set(mode='OBJECT')
pid=np.zeros(len(low.data.polygons),np.int32); low.data.attributes['pid'].data.foreach_get('value',pid)
# ---- bake
sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.samples=AOS; sc.cycles.use_denoising=False
img={k:bpy.data.images.new(k,SIZE,SIZE,float_buffer=False,is_data=True) for k in('N','A')}
img['N'].generated_color=(.5,.5,1,1)
import numpy as np
buf=np.tile(np.array([.5,.5,1,1],np.float32),SIZE*SIZE); img['N'].pixels.foreach_set(buf); img['A'].pixels.foreach_set(np.ones(SIZE*SIZE*4,np.float32))
mt=bpy.data.materials.new('bk'); mt.use_nodes=True; nd=mt.node_tree.nodes.new('ShaderNodeTexImage'); mt.node_tree.nodes.active=nd
low.data.materials.clear(); low.data.materials.append(mt)
wld=bpy.data.worlds.new('w'); sc.world=wld; wld.light_settings.distance=.14
low.hide_render=False
sep={}
for k in sorted(set(pid)):
    c=low.copy(); c.data=low.data.copy(); sc.collection.objects.link(c); bm=bmesh.new(); bm.from_mesh(c.data); ly=bm.faces.layers.int['pid']; bmesh.ops.delete(bm,geom=[q for q in bm.faces if q[ly]!=k],context='FACES'); bm.to_mesh(c.data); bm.free(); c.hide_render=True; sep[k]=c
low.hide_render=True
for kind,key in(('NORMAL','N'),('AO','A')):
    nd.image=img[key]; t=time.time()
    if key=='A':
        for o,*_ in parts: o.hide_render=False
    for k,c in sep.items():
        o=parts[k][0]
        if key=='N':
            for q,*_ in parts: q.hide_render=True
            o.hide_render=False
        bpy.ops.object.select_all(action='DESELECT'); c.hide_render=False; o.select_set(True); c.select_set(True); bpy.context.view_layer.objects.active=c
        size=max(o.dimensions)
        try: bpy.ops.object.bake(type=kind,use_selected_to_active=True,cage_extrusion=min(.012,.004+size*.01),max_ray_distance=min(.03,.01+size*.03),margin=6,use_clear=False,normal_space='TANGENT')
        except Exception as e: print('bake',o.name,str(e)[:90])
        c.hide_render=True
    print(kind,time.time()-t)
    img[key].filepath_raw='/tmp/%s_%s.png'%(SET,key); img[key].file_format='PNG'; img[key].save()
for c in sep.values(): bpy.data.objects.remove(c)
bpy.ops.wm.save_as_mainfile(filepath='/tmp/%s.blend'%SET)
# ---- export
def grab(o):
    me=o.data; n=len(me.loops); vi=np.zeros(n,np.int32); me.loops.foreach_get('vertex_index',vi); co=np.zeros(len(me.vertices)*3,np.float32); me.vertices.foreach_get('co',co); co=UG(co.reshape(-1,3))
    cn=np.zeros(n*3,np.float32); me.corner_normals.foreach_get('vector',cn); cn=UG(cn.reshape(-1,3)); uv=np.zeros(n*2,np.float32); me.uv_layers.active.data.foreach_get('uv',uv); uv=uv.reshape(-1,2)
    pd=np.zeros(len(me.polygons),np.int32); me.attributes['pid'].data.foreach_get('value',pd); assert n==3*len(pd)
    pl=np.repeat(pd,3); P=co[vi]; key=np.concatenate([np.round(P*8192),np.round(cn*60),np.round(uv*4096),pl[:,None]],1).astype(np.int32)
    _,first,inv=np.unique(key,axis=0,return_index=True,return_inverse=True); P=P[first];N=cn[first];U=uv[first];K=pl[first]
    w=np.zeros((len(P),20)); mat=np.zeros(len(P),np.uint8)
    for k in set(K): s=K==k; w[s]=weigh(P[s],parts[k][2],parts[k][0].name); mat[s]=parts[k][1]
    ix=np.argsort(-w,1)[:,:4]; ww=np.take_along_axis(w,ix,1); ww/=ww.sum(1,keepdims=True); wq=np.round(ww*255).astype(int); wq[:,0]+=255-wq.sum(1); ix[wq==0]=0
    return dict(p=P,n=N,uv=U,mat=mat,pid=K,j=ix.astype(np.uint8),w=wq.astype(np.uint8),i=inv.reshape(-1).astype(np.uint16))
near=grab(low); out={'near':near}
if SET=='body':
    m=low.modifiers.new('d','DECIMATE'); m.ratio=.2; m.use_collapse_triangulate=True; bpy.context.view_layer.objects.active=low; low.select_set(True); bpy.ops.object.modifier_apply(modifier='d'); out['far']=grab(low)
np.savez('/home/claude/work/sol/%s.npz'%SET,**{a+'_'+k:x for a,d in out.items() for k,x in d.items()},names=np.array([q[0].name for q in parts]),mats=np.array([q[1] for q in parts]))
for a,d in out.items(): print(a,len(d['p']),'verts',len(d['i'])//3,'tris')
print('done',time.time()-t0)
