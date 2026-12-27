"""One set of 8-bit weights, two model files rebuilt from it in the browser:
gpu: float32 ONNX (basic-optimised). cpu: the same graph with dynamic int8 MatMuls.
Segments: 'l' literal; 'b' block-quantised float tensor; 'c' per-column int8 matrix (raw for cpu, times scale for gpu)."""
import onnx,numpy as np,json,struct,sys
from onnx import numpy_helper as nh
F=onnx.load('work/bench/basic.onnx'); Q=onnx.load('work/bench/int8.onnx')
B=64; data=bytearray(); ref={}   # shared data area
fi={t.name:t for t in F.graph.initializer}; qi={t.name:t for t in Q.graph.initializer}
def put(b):
    while len(data)%4: data.append(0)
    o=len(data); data.extend(b); return o
def raw(m):   # force raw_data everywhere so tensors can be found in the file
    for t in m.graph.initializer:
        if not t.raw_data: a=nh.to_array(t); t.CopyFrom(nh.from_array(a,t.name))
raw(F);raw(Q); fi={t.name:t for t in F.graph.initializer}; qi={t.name:t for t in Q.graph.initializer}
plan={'gpu':[],'cpu':[]}
for n,t in list(qi.items()):
    if n.endswith('_quantized') and t.data_type==onnx.TensorProto.INT8:
        base=n[:-len('_quantized')]; s=nh.to_array(qi[base+'_scale']); z=nh.to_array(qi[base+'_zero_point']); assert (z==0).all() and s.size==t.dims[1],(n,s.shape,t.dims)
        o=put(t.raw_data); so=put(s.astype('<f4').tobytes())
        plan['cpu'].append((n,['c',o,so,t.dims[0],t.dims[1]]))
        fi[base].raw_data=(nh.to_array(t).astype('f4')*s[None,:]).astype('<f4').tobytes(); plan['gpu'].append((base,['c',o,so,t.dims[0],t.dims[1]]))
for n,t in fi.items():
    if t.data_type==1 and len(t.raw_data)>=20000 and not any(p[0]==n for p in plan['gpu']):
        a=nh.to_array(t).ravel(); k=np.pad(a,(0,-a.size%B)).reshape(-1,B); s=np.maximum(np.abs(k).max(1)/127,1e-12).astype('f4'); q=np.clip(np.round(k/s[:,None]),-127,127).astype('i1')
        o=put(q.ravel()[:a.size].tobytes()); so=put(s.tobytes()); d=(q*s[:,None]).astype('<f4').ravel()[:a.size].tobytes(); t.raw_data=d; plan['gpu'].append((n,['b',o,so,a.size,B]))
        assert n in qi,n; qi[n].raw_data=d; plan['cpu'].append((n,['b',o,so,a.size,B]))
hdr={}
for kind,m,ini in (('gpu',F,fi),('cpu',Q,qi)):
    src=m.SerializeToString(); segs=[]; its=[]
    for n,p in plan[kind]:
        r=ini[n].raw_data; i=src.find(r); assert i>=0; its.append((i,len(r),p))
    its.sort(); cur=0
    for i,l,p in its:
        assert i>=cur; segs.append(['l',put(src[cur:i]),i-cur]); segs.append(p); cur=i+l
    segs.append(['l',put(src[cur:]),len(src)-cur]); hdr[kind]={'total':len(src),'segs':segs}; open(f'work/bench/final_{kind}.onnx','wb').write(src)
h=json.dumps(hdr).encode(); h+=b' '*(-len(h)%4); blob=struct.pack('<I',len(h))+h+bytes(data); open('work/model2.pack','wb').write(blob); print('pack MB',len(blob)/1e6,len(plan['cpu']),len(plan['gpu']))
