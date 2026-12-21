import numpy as np, shape
from scipy.spatial import cKDTree
from shape import ss
z=np.load('ict.npz'); q,w,I=shape.build(2); L=I['LM']
F=z['F'][:11144]; tri=np.concatenate([F[:,[0,1,2]],F[F[:,3]>=0][:,[0,2,3]]]); 
def normals(p,t):
    n=np.zeros_like(p); fn=np.cross(p[t[:,1]]-p[t[:,0]],p[t[:,2]]-p[t[:,0]])
    for k in range(3): np.add.at(n,t[:,k],fn)
    return n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9)
N=normals(q,tri); sk=np.unique(tri); KD=cKDTree(q[sk])
rng=np.random.default_rng(7)
nrm=lambda a:a/np.maximum(np.linalg.norm(a,axis=-1,keepdims=True),1e-9)
def sample(mask,n):
    A=np.linalg.norm(np.cross(q[tri[:,1]]-q[tri[:,0]],q[tri[:,2]]-q[tri[:,0]]),axis=1); c=q[tri].mean(1); m=np.clip(mask(c,N[tri].mean(1)),0,1)*A
    out=[];vid=[];no=[]
    i=rng.choice(len(tri),n,p=m/m.sum()); u=rng.random((n,2)); f=u.sum(1)>1; u[f]=1-u[f]; b=np.c_[1-u.sum(1),u]
    P=(q[tri[i]]*b[...,None]).sum(1); NN=nrm((N[tri[i]]*b[...,None]).sum(1)); V=tri[i,b.argmax(1)]; return P,NN,V
def smin_push(p,h):  # hold strået uden for huden i højden h
    d,i=KD.query(p,k=3); wt=1/(d+.05); wt/=wt.sum(1,keepdims=True); s=(q[sk[i]]*wt[...,None]).sum(1); n=nrm((N[sk[i]]*wt[...,None]).sum(1)); e=((p-s)*n).sum(1); return p+n*np.maximum(h-e,0)[:,None]
def grow(P,NN,flow,length,lift,height,k,curl=0,seg=None):
    pts=[P-NN*.06]; p=P.copy(); d=nrm(flow(p,NN,0.)+NN*lift[:,None]) ; st=(length/(k-1))[:,None]
    for j in range(1,k):
        t=j/(k-1); d=nrm(d*.55+flow(p,NN,t)*.62); p=p+d*st; p=smin_push(p,height*(ss(0,.35,np.full(len(p),t))*(1-.35*t)+.12)); pts.append(p.copy())
    return np.stack(pts,1)
def clump(C,CP,P,pull=.8,per=None):
    # C: strå (n,k,3), CP: lokkenes rødder; hvert strå trækkes mod sin lok
    _,i=cKDTree(CP).query(P); return i
# ---------- skæg ----------
mo=L[60:68].mean(0); nb=L[33]; ch=L[8]
def beardmask(c,n):
    x=np.abs(c[:,0]);y=c[:,1];zc=c[:,2]
    cheek=np.interp(x,[0,1.6,3.0,4.0,5.2,6.4,7.2,8.2],[-1.0,-1.15,-2.1,-2.5,-2.2,-.6,1.6,3.4])
    m=ss(.25,-.55,y-cheek)
    lip=((c[:,0]/2.95)**2+((y-(mo[1]-.12))/1.02)**2); m*=ss(.88,1.12,lip)
    m*=ss(-9.6,-8.7,y)*ss(1.6,3.2,zc)*np.where(x>4.2,ss(-8.2,-7.2,y),1); m*=1+1.5*ss(3.2,2.0,x)*ss(-3.2,-2.4,y)
    m*=np.where(zc<4.4,ss(8.4,7.2,x),1)
    m*=np.where((x>3.0)&(x<4.2)&(y>-5)&(y<-3.),1.1,1)
    return m
def bflow(p,n,t):
    x,y,zc=p.T; ax=np.abs(x); s=np.tanh(x*1.6)
    mus=ss(-3.3,-2.3,y)*ss(3.8,2.6,ax)*ss(8,9,zc)
    d=np.stack([-.10*s-.33*np.tanh(x*.45)*ss(-5.5,-9,y), -np.ones_like(x), .16+.12*ss(-8,-11,y)*0+.30*ss(6,3,ax)*ss(-4,-8,y)-.35*ss(-9.5,-13,y)],1)
    s=np.tanh(x*7); m=np.stack([1.0*s,-.52*np.ones_like(x)-.5*ss(1.4,3.2,ax),.05*np.ones_like(x)],1); d=d*(1-mus[:,None])+m*mus[:,None]
    side=ss(5.0,6.8,ax); d+=side[:,None]*np.array([0,0,.42]); return nrm(d)
def blen(P):
    x=np.abs(P[:,0]);y=P[:,1]; l=np.interp(x,[0,2,3.6,5.2,6.6,8],[5.4,4.7,3.5,2.7,1.7,.9])*ss(-1,-7,y)*.62+1.0
    mus=ss(-3.3,-2.3,y)*ss(3.8,2.6,x); l=l*(1-mus)+mus*(.85+.78*x); l*=np.where(y<-8.6,.85,1); return l
K=10
CP,CN,CV=sample(beardmask,330); G=grow(CP,CN,bflow,blen(CP)*1.10,np.full(330,.75),np.interp(blen(CP),[.8,2,5],[.16,.42,.85])*rng.uniform(.75,1.2,330),K)
P,NN,V=sample(beardmask,5200); C=grow(P,NN,bflow,blen(P)*rng.uniform(.82,1.08,5200),np.full(5200,.65),np.interp(blen(P),[.8,2,5],[.12,.34,.7])*rng.uniform(.5,1.15,5200),K)
_,ci=cKDTree(CP).query(P); t=np.linspace(0,1,K)[None,:,None]; off=(P-CP[ci])[:,None]*(1-.80*t**.8); C=C*(1-.86*t**.75)+(G[ci]+off)*(.86*t**.75)
C+=rng.normal(size=(5200,1,3))*.05*t
# hagens skæg samles i en gylden bøsning og ender i en kvast
cz=np.array([0,-13.1,ch[2]-.55]); ctr=(np.abs(P[:,0])<2.7)&(P[:,1]<-5.4)&(P[:,2]>6.2)
R=np.where(ctr)[0]; a=rng.uniform(0,6.283,len(R)); rr=np.sqrt(rng.random(len(R)))
r0=.40; ring=cz+np.c_[np.cos(a)*rr*r0,np.zeros(len(R)),np.sin(a)*rr*r0]; tail=cz+np.c_[np.cos(a)*rr*.62,-1.5-1.5*(1-rr**2)-rng.random(len(R))*.35,np.sin(a)*rr*.45-.25]
S0=C[R,0]; s1=C[R,3]
def bez(a,b,c,d,t): return a*(1-t)**3+3*b*t*(1-t)**2+3*c*t*t*(1-t)+d*t**3
KK=K; T=np.linspace(0,1,7)[None,:,None]; up=bez(S0[:,None],(s1+np.c_[P[R,0]*.10,np.zeros(len(R)),np.full(len(R),.35)])[:,None],(ring+np.c_[(P[R,0])*.30,np.full(len(R),2.1),np.full(len(R),.35)*rr])[:,None],ring[:,None],T)
T2=np.array([.34,.68,1.])[None,:,None]; lo=ring[:,None]*(1-T2)+tail[:,None]*T2; lo[:,:,0]+=(np.cos(a)*rr)[:,None]*.16*np.sin(T2[...,0]*3.14); C[R]=np.concatenate([up,lo],1)
wB=np.where(np.isin(np.arange(5200),R),.050,.046)*rng.uniform(.75,1.3,5200)
# ---------- hår, strøget tilbage; siderne er barberet ----------
def hairmask(c,n):
    x=np.abs(c[:,0]);y=c[:,1];zc=c[:,2]
    line=np.interp(x,[0,1.2,3,4.6,5.6,6.6],[9.35,9.5,9.85,10.2,10.6,11.2]); f=np.where(zc>2,ss(-.05,.5,y-line),1)
    side=np.interp(zc,[-9,-6,-2,2,6],[5.6,8.0,9.5,9.9,9.9]); return f*ss(-.1,.5,y-side)
def hflow(p,n,t):
    x,y,zc=p.T; d=np.stack([-.07*x*ss(3,-6,zc)+.05*x*ss(2,6,zc),.42*ss(0,8,zc)-.75*ss(-3,-9,zc),-np.ones_like(x)],1); d=nrm(d); return nrm(d-n*(d*n).sum(1,keepdims=True)*.6*(1-t))
HK=14
CP2,CN2,_=sample(hairmask,230); hl=lambda P:np.interp(P[:,2],[-8,-2,4,9],[4.,6.5,9.5,11.5]); hh=lambda P:np.interp(np.abs(P[:,0]),[0,4,6.5],[1.35,1.05,.35])
G2=grow(CP2,CN2,hflow,hl(CP2),np.full(230,.9),hh(CP2)*rng.uniform(.75,1.15,230),HK)
P2,N2,V2=sample(hairmask,5200); C2=grow(P2,N2,hflow,hl(P2)*rng.uniform(.85,1.05,5200),np.full(5200,.85),hh(P2)*rng.uniform(.45,1.1,5200),HK)
_,ci=cKDTree(CP2).query(P2); t=np.linspace(0,1,HK)[None,:,None]; off=(P2-CP2[ci])[:,None]*(1-.72*t**.8); C2=C2*(1-.84*t**.6)+(G2[ci]+off)*(.84*t**.6); C2+=rng.normal(size=(5200,1,3))*.045*t
# ---------- bryn ----------
def browmask(c,n):
    x=np.abs(c[:,0]); b=np.array([L[i] for i in range(22,27)]); yy=np.interp(x,np.abs(b[:,0]),b[:,1]-.52+.10*(np.abs(b[:,0])-2.5).clip(0,2)-.0); m=np.exp(-((c[:,1]-yy)/np.interp(x,[1,3,6],[.36,.34,.16]))**4)*ss(abs(b[0,0])-.55,abs(b[0,0])-.1,x)*ss(b[-1,0]+.35,b[-1,0]-.3,x)*(c[:,2]>6); return m
P3,N3,V3=sample(browmask,1100)
bf=lambda p,n,t: nrm(np.stack([np.tanh(p[:,0]*3)*1.,.42*ss(3.0,1.2,np.abs(p[:,0]))-.20*ss(4,6,np.abs(p[:,0])),-.15*np.abs(p[:,0])/5],1))
C3=grow(P3,N3,bf,rng.uniform(.75,1.2,1100),np.full(1100,.55),np.full(1100,.13)*rng.uniform(.6,1.5,1100),6)
if __name__=='__main__':
    np.savez('strands.npz',C=C,V=V,w=wB,C2=C2,V2=V2,w2=rng.uniform(.036,.064,5200),C3=C3,V3=V3,w3=rng.uniform(.028,.042,1100),cz=cz)
    print([a.shape for a in (C,C2,C3)],np.isnan(C).any(),np.isnan(C2).any())
