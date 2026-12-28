import json; from view import *; import bmesh,bpy
from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
END={'VELA':-.68,'ARK':-.54,'TERN':-.79,'WASP':-.47,'MAKO':-.60,'HERON':-.83,'ROOK':-9}
out={}
for id in END:
    data=json.load(open('/home/claude/work/guns/%s.json'%id)); res={k:[[],[],[],[],0] for k in('near','far')}
    for d in data:
        p=np.array(d['p']).reshape(-1,3); c=np.array(d['c']).reshape(-1,3); fi=np.array(d['f']); t=np.array(d['i']).reshape(-1,3)
        # weld by position to find separate pieces
        _,inv=np.unique(np.round(p*1e4).astype(int),axis=0,return_inverse=True); inv=inv.reshape(-1); T=inv[t]; n=inv.max()+1
        g=coo_matrix((np.ones(len(T)*2),(np.r_[T[:,0],T[:,1]],np.r_[T[:,1],T[:,2]])),(n,n)); k,lab=connected_components(g,False); L=lab[inv]
        for q in range(k):
            s=L==q; P=p[s]; lo,hi=P.min(0),P.max(0); dim=(hi-lo).max(); 
            if dim<.024: continue
            slim=np.sort(hi-lo)[1]
            for lod in('near','far'):
                if lod=='far' and (dim<.085 or slim<.03): continue
                if lod=='near' and slim<.008: continue
                bm=bmesh.new(); 
                for x in np.unique(np.round(P,4),axis=0): bm.verts.new(x)
                try: h=bmesh.ops.convex_hull(bm,input=bm.verts)
                except Exception: bm.free(); continue
                bmesh.ops.delete(bm,geom=[v for v in bm.verts if not v.link_faces],context='VERTS')
                me=bpy.data.meshes.new('x'); bm.to_mesh(me); bm.free(); o=bpy.data.objects.new('x',me); bpy.context.scene.collection.objects.link(o); bpy.context.view_layer.objects.active=o
                rnd=len(P)>60 and abs((hi-lo)[0]-(hi-lo)[1])<.004 and (hi-lo)[2]!=dim or (abs((hi-lo)[0]-(hi-lo)[1])<.004)
                B=(44 if rnd and dim>.05 else 16 if dim>.1 else 12) if lod=='near' else (20 if rnd else 12)
                m=o.modifiers.new('d','DECIMATE'); m.ratio=min(1,B/max(1,len(me.polygons))); m.use_collapse_triangulate=True; bpy.ops.object.modifier_apply(modifier='d')
                me=o.data; v=np.array([x.co for x in me.vertices]); f=np.array([list(x.vertices) for x in me.polygons])
                if len(f)<4: bpy.data.objects.remove(o); continue
                nn=np.array([x.normal for x in me.polygons]); ctr=v.mean(0)
                # flat faces for boxes, smooth for barrels
                R=res[lod]; b=R[4]
                if rnd:
                    vn=v-ctr; ax=np.array([1,1,0]) if (hi-lo)[2]>=.6*(hi-lo)[0] or True else 1; N=np.array([x.normal for x in me.vertices]); vv,nv,ff=v,N,f
                else: vv=v[f].reshape(-1,3); nv=np.repeat(nn,3,0); ff=np.arange(len(vv)).reshape(-1,3)
                slot=16 if d['part']=='mag' else 18 if hi[2]<END[id]+.02 else 17 if (lo[1]>.056 or ctr[1]>.075) and id!='ROOK' and -.36<ctr[2]<-.02 else 3
                col=c[s].mean(0); R[0].append(vv);R[1].append(nv);R[2].append(np.tile(np.r_[col,slot,fi[s].mean()],(len(vv),1)));R[3].append(ff+b);R[4]+=len(vv)
                bpy.data.objects.remove(o)
    for lod in res:
        R=res[lod]; out[id+'_'+lod+'_p']=np.concatenate(R[0]); out[id+'_'+lod+'_n']=np.concatenate(R[1]); out[id+'_'+lod+'_c']=np.concatenate(R[2]); out[id+'_'+lod+'_i']=np.concatenate(R[3]); print(id,lod,R[4],'verts',len(out[id+'_'+lod+'_i']),'tris')
np.savez('guns.npz',**out)
