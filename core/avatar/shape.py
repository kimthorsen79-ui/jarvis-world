import numpy as np
z=np.load('ict.npz'); v0=z['v'].astype(np.float64)
LM=[1225,1888,1052,367,1719,1722,2199,1447,966,3661,4390,3927,3924,2608,3272,4088,3443,268,493,1914,2044,1401,3615,4240,4114,2734,2509,978,4527,4942,4857,1140,2075,1147,4269,3360,1507,1542,1537,1528,1518,1511,3742,3751,3756,3721,3725,3732,5708,5695,2081,0,4275,6200,6213,6346,6461,5518,5957,5841,5702,5711,5533,6216,6207,6470,5517,5966]
def ss(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def g(p,c,r): return np.exp(-(((p-np.array(c))/np.array(r))**2).sum(1))
def gs(p,c,r): # symmetrisk
    c=np.array(c,float); return g(p,c,r)+g(p,c*[-1,1,1],r)
def build(seed=4,k=.55,verbose=False):
    L=v0[LM]; d=np.zeros((68,3)); sx=np.sign(L[:,0])
    # kæbe bredere og lavere, hage stærk
    for i in range(0,17):
        t=abs(i-8)/8; d[i,0]=sx[i]*(.55 if .3<t<.8 else .3); 
        if t<.45: d[i,1]=-.45; d[i,2]=.35
    d[17:27,2]=.25; d[17:27,1]=-.18            # bryn frem og ned
    d[27:31,2]=[.15,.3,.35,.25]; d[31:36,0]=np.array([-1,-.5,0,.5,1])*.18; d[30,1]=-.15
    d[48:55,0]=np.linspace(-.25,.25,7)
    I=z['idd'].astype(np.float64); A=I[:,LM].reshape(100,-1).T; lam=6.
    w=np.linalg.solve(A.T@A+lam*np.eye(100)*np.trace(A.T@A)/100/8,A.T@d.ravel())
    rng=np.random.default_rng(seed); w=np.clip(w,-1.6,1.6)+k*rng.normal(size=100)*np.where(np.arange(100)<45,1,.35)*.6
    dv=np.tensordot(w,I,1)
    p=v0+dv; 
    # symmetrisér let: et menneske er lidt skævt, men identitetens skævhed dæmpes 70 %
    mi=mirror(); s=.5*(p+p[mi]*[-1,1,1]); p=.7*s+.3*p
    q=p.copy(); L=p[LM]; eR,eL=L[36:42].mean(0),L[42:48].mean(0); ey=eL[1]; ez=eL[2]; ex=eL[0]; ch=L[8]; ns=L[30]; mo=L[60:68].mean(0); br=L[24]
    if verbose: print('øje',eL,'hage',ch,'næse',ns,'mund',mo,'bryn',br,'kæbe',L[12],L[14])
    def add(m,dx=0,dy=0,dz=0):
        q[:,0]+=np.tanh(p[:,0]*1.2)*m*dx; q[:,1]+=m*dy; q[:,2]+=m*dz
    add(gs(p,[ex*.95,br[1]-.1,br[2]],[2.5,.75,1.8]),dz=.42,dy=-.16)   # øjenbrynsbue
    add(g(p,[0,br[1]-.1,br[2]+.4],[1.1,.8,1.8]),dz=.24,dy=-.06)         # glabella
    add(gs(p,[ex+2.1,ey-1.7,ez-.3],[1.7,.95,2.2]),dx=.30,dz=.16)       # kindben
    add(gs(p,[ex+1.4,ey-4.5,ez-.8],[1.5,1.6,2.2]),dx=-.40,dz=-.22)     # hule kinder
    add(gs(p,[L[12][0],L[12][1]+.3,L[12][2]],[2.0,1.9,3.]),dx=.62,dy=-.1) # kæbevinkel
    add(gs(p,[1.5,ch[1]+.4,ch[2]-.4],[1.5,1.3,1.6]),dx=.36,dz=.24)       # bred hage
    add(g(p,[0,ch[1]+.4,ch[2]],[1.8,1.2,1.8]),dy=-.32,dz=.34)
    add(g(p,[0,ns[1]+2.2,ns[2]-1.],[.7,.9,1.4]),dz=.20)                # næseryg
    neck=ss(-9.0,-13.5,p[:,1]); trap=ss(-10,-17,p[:,1])
    q[:,0]*=1+.20*neck; q[:,2]+=(q[:,2]-1.)*.10*neck
    q[:,0]*=1+.42*trap*ss(3.5,8,np.abs(p[:,0]))
    q[:,1]+=trap*ss(5,2.,np.abs(p[:,0]))*0+ .9*trap*g(p,[0,-15,-3],[7,4,5])
    top=ss(6,14,p[:,1]); q[:,1]-=.25*top
    # øjne og tænder følger stift med
    for a,b in ((21451,23021),(23021,24591),(17039,21451),(14062,17039)): 
        q[a:b]=p[a:b]+(q[a:b]-p[a:b]).mean(0)
    for a,b,e in ((21451,23021,eL),(23021,24591,eR)): q[a:b]+=[0,0,-.12]
    return q,w,dict(eL=eL,eR=eR,LM=q[LM])
_m=None
def mirror():
    global _m
    if _m is None:
        from scipy.spatial import cKDTree
        _m=cKDTree(v0).query(v0*[-1,1,1])[1]
    return _m
