# Packs the ONNX file into: literal bytes + int8 block-quantised weights, rebuilt to fp32 in the browser.
import onnx,numpy as np,json,gzip,sys,struct
src=open('downloads/m/dyn.onnx','rb').read(); B=64
m=onnx.load_model_from_string(src)
segs=[];cur=0;lit=bytearray();q=bytearray();sc=[]
pos=0;items=[]
for t in m.graph.initializer:
    if len(t.raw_data)>=20000 and t.data_type==1:
        i=src.find(t.raw_data); assert i>=0 and src.find(t.raw_data,i+1)<0; items.append((i,t))
items.sort(key=lambda x:x[0])
out=bytearray(src)
for i,t in items:
    a=np.frombuffer(t.raw_data,np.float32); n=len(a); p=np.pad(a,(0,-n%B)).reshape(-1,B)
    s=np.abs(p).max(1)/127; s[s==0]=1e-12; s=s.astype(np.float32)
    k=np.clip(np.round(p/s[:,None]),-127,127).astype(np.int8)
    lit+=src[cur:i]; segs.append([i-cur,n]); cur=i+4*n
    q+=k.reshape(-1)[:n].tobytes(); sc.append(s)
    out[i:cur]=(k*s[:,None]).astype(np.float32).reshape(-1)[:n].tobytes()
segs.append([len(src)-cur,0]); lit+=src[cur:]
sc=np.concatenate(sc)
open('model_dq.onnx','wb').write(out)
hdr=json.dumps({'total':len(src),'block':B,'lit':len(lit),'scales':len(sc),'segs':segs}).encode()
blob=struct.pack('<I',len(hdr))+hdr+bytes(lit)+sc.tobytes()+bytes(q)
z=gzip.compress(blob,9); open('model.pack.gz','wb').write(z); print(len(blob),len(z))
