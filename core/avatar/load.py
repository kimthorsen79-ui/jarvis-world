import numpy as np,glob,os
D='/home/claude/src3d/ict/FaceXModel/'
def V(f):
    return np.array([l.split()[1:4] for l in open(f) if l.startswith('v ')],np.float32)
n=D+'generic_neutral_mesh.obj'
v0=V(n); F=[];mats=[];cur=None
vt=[];
for l in open(n):
    if l.startswith('usemtl'): cur=l.split()[1]
    elif l.startswith('vt '): vt.append(l.split()[1:3])
    elif l.startswith('f '):
        p=[x.split('/') for x in l.split()[1:]]; F.append(([int(x[0])-1 for x in p],[int(x[1])-1 for x in p],cur))
names=[];del_=[];idn=[];idd=[]
for f in sorted(glob.glob(D+'*.obj')):
    b=os.path.basename(f)[:-4]
    if b=='generic_neutral_mesh':continue
    d=V(f)-v0
    (idn if b.startswith('identity') else names).append(b);(idd if b.startswith('identity') else del_).append(d)
quads=np.array([f[0] if len(f[0])==4 else f[0]+[-1] for f in F],np.int32); tq=np.array([f[1] if len(f[1])==4 else f[1]+[-1] for f in F],np.int32)
np.savez('ict.npz',v=v0,F=quads,T=tq,M=np.array([f[2] for f in F]),vt=np.array(vt,np.float32),names=np.array(names),d=np.stack(del_),idn=np.array(idn),idd=np.stack(idd))
print(v0.shape,v0.min(0),v0.max(0),len(names),len(idn),set(len(f[0]) for f in F))
