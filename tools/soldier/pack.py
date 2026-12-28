import numpy as np,json,gzip,struct
b=np.load('body.npz');a=np.load('arms.npz');g=np.load('guns.npz'); blobs=[];head={'meshes':{}};off=0
def put(x):
    global off
    x=np.ascontiguousarray(x); d=x.tobytes(); pad=(-len(d))%4; blobs.append(d+b'\0'*pad); o=off; off+=len(d)+pad; return [o,x.size,{'int16':'i2','int8':'i1','uint16':'u2','uint8':'u1'}[str(x.dtype)]]
q=lambda p:np.round(p*8192).astype(np.int16); n8=lambda n:np.round(n/np.maximum(1e-6,np.linalg.norm(n,axis=1,keepdims=True))*127).astype(np.int8); uv=lambda u:np.round(np.clip(u,0,1)*65535).astype(np.uint16)
def body(k,s):
    return dict(p=put(q(b[k+'_p'])),n=put(n8(b[k+'_n'])),uv=put(uv(b[k+'_uv'])),m=put(b[k+'_mat']),j=put(b[k+'_j']),w=put(b[k+'_w']),i=put(b[k+'_i'].astype(np.uint16)))
head['meshes']['near']=body('near',0); head['meshes']['far']=body('far',0)
for id in('VELA','ARK','TERN','WASP','MAKO','HERON','ROOK'):
    for lod in('near','far'):
        k=id+'_'+lod; c=g[k+'_c']; head['meshes'][k]=dict(p=put(q(g[k+'_p'])),n=put(n8(g[k+'_n'])),c=put(np.round(np.sqrt(np.clip(c[:,:3],0,1))*255).astype(np.uint8)),s=put(c[:,3].astype(np.uint8)),i=put(g[k+'_i'].astype(np.uint16)))
names=a['names'];pid=a['near_pid'];j=a['near_j'][:,0];I=a['near_i'].reshape(-1,3).astype(int)
left=np.isin(j,(10,11,12))
for side,mask in(('left',left),('right',~left)):
    t=I[mask[I].all(1)]; use=np.unique(t); re=np.zeros(len(mask),int); re[use]=np.arange(len(use))
    P=(a['near_p'][use]-[.106,1.42,-.262])/.86
    head['meshes'][side]=dict(p=put(np.round(P*8192).astype(np.int16)),n=put(n8(a['near_n'][use])),uv=put(uv(a['near_uv'][use])),m=put(a['near_mat'][use]),i=put(re[t].reshape(-1).astype(np.uint16)))
    print(side,len(use),len(t),P.min(0),P.max(0))
h=json.dumps(head,separators=(',',':')).encode(); h+=b' '*((-len(h)-4)%4); raw=struct.pack('<I',len(h))+h+b''.join(blobs)
z=gzip.compress(raw,9,mtime=0); open('/home/claude/cow/public/soldier.bin','wb').write(z); print(len(raw),len(z))
