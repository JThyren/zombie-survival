"""Shape a MakeHuman body, dress it, and give back plain triangle meshes with skin weights."""
import numpy as np
from pack import load
class Human:
    def __init__(s,assets,mix):
        s.A=assets
        s.m,s.b=load(assets+'base.pack')
        s.v=s.b['positions'].reshape(-1,3).astype(np.float64).copy()
        tm,t=load(assets+'targets.pack')
        for name,w in mix.items():
            st,n,sc=tm['targets'][name]
            i=np.cumsum(t['idx'][st:st+n].astype(np.int64))
            d=np.stack([(t[a+'lo'][st:st+n].astype(np.uint16)|(t[a+'hi'][st:st+n].astype(np.uint16)<<8)).astype(np.int16) for a in 'xyz'],1)
            d=(np.cumsum(d.astype(np.int64),0)+32768)%65536-32768
            s.v[i]+=d*sc*w
        s.names=[b['name'] for b in s.m['bones']]
        s.parent={b['name']:b.get('parent') for b in s.m['bones']}
        # dense weights
        off,bn,val=s.b['wOff'],s.b['wBone'],s.b['wVal']
        s.w=np.zeros((len(s.v),len(s.names)))
        rows=np.repeat(np.arange(len(s.v)),np.diff(off.astype(np.int64)))
        np.add.at(s.w,(rows,bn),val)
        s.w/=np.maximum(1e-9,s.w.sum(1,keepdims=True))
    def joint(s,name,end='head'): return s.v[s.m['joints'][f'{name}____{end}']].mean(0)
    def polys(s,fv,fu):
        return fv.reshape(-1,4).astype(np.int64),fu.reshape(-1,4).astype(np.int64)
    def proxy(s,file):
        m,a=load(s.A+'proxies/'+file+'.pack')
        r=a['refs'].reshape(-1,3); w=a['weights'].reshape(-1,3).astype(np.float64); o=a['offsets'].reshape(-1,3).astype(np.float64)
        sc=np.array([abs(s.v[p][k]-s.v[q][k])/d for k,(p,q,d) in enumerate(m['scale'])]) if m.get('scale') else np.ones(3)
        v=(s.v[r]*w[:,:,None]).sum(1)+o*sc
        sw=(s.w[r]*np.clip(w,0,None)[:,:,None]).sum(1); sw/=np.maximum(1e-9,sw.sum(1,keepdims=True))
        fs=a['faceSizes']; fv=a['faceVerts'].astype(np.int64); fu=a['faceUVs'].astype(np.int64)
        if len(fv)==4*len(fs): q=fv.reshape(-1,4); qu=fu.reshape(-1,4)
        else:
            assert len(fv)==fs.sum(),(len(fv),fs.sum())
            st=np.concatenate([[0],np.cumsum(fs)[:-1]]).astype(int); pick=st[:,None]+np.minimum(np.arange(4),fs[:,None].astype(int)-1)
            q=fv[pick]; qu=fu[pick]
        return dict(v=v,w=sw,q=q,qu=qu,tri3=fs==3,uv=a['uvs'].reshape(-1,2).astype(np.float64),dele=a['deleteVerts'].astype(np.int64),meta=m)
    def skin(s,hide=(),regions=None):
        q=s.b['faceVerts'].reshape(-1,4).astype(np.int64); qu=s.b['faceUVs'].reshape(-1,4).astype(np.int64)
        dead=np.zeros(len(s.v),bool); dead[13380:]=True
        for h in hide: dead[h]=True
        if regions is not None: dead[~np.isin(s.b['regions'],regions)]=True
        ok=~dead[q].any(1)
        return dict(v=s.v,w=s.w,q=q[ok],qu=qu[ok],tri3=np.zeros(ok.sum(),bool),uv=s.b['uvs'].reshape(-1,2).astype(np.float64) if 'uvs' in s.b else None,meta={})
def triangles(p):
    """Split into triangles with one vertex per position+uv pair."""
    q,qu=p['q'],p['qu']; pairs=q*200000+qu
    t=np.concatenate([pairs[:,[0,1,2]],pairs[~p['tri3']][:,[0,2,3]]])
    a=t//200000; ok=(a[:,0]!=a[:,1])&(a[:,1]!=a[:,2])&(a[:,0]!=a[:,2]); t=t[ok]
    u,inv=np.unique(t,return_inverse=True); vi=u//200000; ui=u%200000
    v=p['v'][vi]; idx=inv.reshape(-1,3)
    # smooth normals by position
    P=p['v']; a=vi[idx]; n=np.cross(P[a[:,1]]-P[a[:,0]],P[a[:,2]]-P[a[:,0]]); N=np.zeros_like(P)
    for k in range(3): np.add.at(N,a[:,k],n)
    N/=np.maximum(1e-12,np.linalg.norm(N,axis=1,keepdims=True))
    return dict(v=v,n=N[vi],uv=p['uv'][ui],w=p['w'][vi],idx=idx,src=vi)
