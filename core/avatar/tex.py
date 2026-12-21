import numpy as np,cairocffi as C,cv2,shape,math
from shape import ss
q,w,I=shape.build(2); L=I['LM']; eL=I['eL']; S=2048; U=26.; X0,Y0=-13.,14.; Z0=-13.
rng=np.random.default_rng(5); SH=np.array([.95,8.15])   # splintens sted i panden
class Cv:
    def __init__(s): s.s=C.ImageSurface(C.FORMAT_ARGB32,S,S); s.c=C.Context(s.s); s.c.set_source_rgb(0,0,0); s.c.paint(); s.c.set_line_cap(1); s.c.set_line_join(1)
    def P(s,p): return ((p[0]-X0)/U*S,(Y0-p[1])/U*S)
    def line(s,pts,w,v=1.,op=None):
        c=s.c; c.set_operator(op or C.OPERATOR_LIGHTEN); c.set_source_rgb(v,v,v); c.set_line_width(w/U*S); c.new_path()
        for p in pts: c.line_to(*s.P(p))
        c.stroke()
    def dot(s,p,r,v=1.,fill=True):
        c=s.c; c.set_operator(C.OPERATOR_LIGHTEN); c.set_source_rgb(v,v,v); c.arc(*s.P(p),r/U*S,0,6.2832); c.fill() if fill else (c.set_line_width(.045/U*S),c.stroke())
    def a(s): return np.frombuffer(s.s.get_data(),np.uint8).reshape(S,S,4)[...,0].astype(np.float32)/255
def spline(p,n=40):
    p=np.array(p,float); p=np.vstack([2*p[0]-p[1],p,2*p[-1]-p[-2]]); o=[]
    for i in range(1,len(p)-2):
        for t in np.linspace(0,1,n,endpoint=False): a,b,c,d=p[i-1:i+3]; o.append(.5*(2*b+(c-a)*t+(2*a-5*b+4*c-d)*t*t+(3*b-a-3*c+d)*t**3))
    return o+[p[-2]]
mirr=lambda ps:[(-p[0],p[1]) for p in ps]
def pcb(a,b,rnd):   # 45-graders printbane fra a til b
    a=np.array(a,float);b=np.array(b,float);d=b-a; m=min(abs(d)); g=np.sign(d); lead=rnd.uniform(.15,.6)
    if abs(d[0])>abs(d[1]): r=abs(d[0])-m; p1=a+[g[0]*r*lead,0]; p2=p1+g*m
    else: r=abs(d[1])-m; p1=a+[0,g[1]*r*lead]; p2=p1+g*m
    return [a,p1,p2,b]
H,Gd,En,Ph=Cv(),Cv(),Cv(),Cv()       # højde (furer), guld, energi, fase
SHH,SG,SE,SP=[ [Cv(),Cv()] for _ in range(4)]
# ---- alderslinjer foran
age=[]
for k,(y,wd,a) in enumerate(((8.7,4.2,.55),(9.55,4.6,.7),(10.35,4.0,.5))): age.append((spline([(-wd,y-.45),(-wd*.5,y+.1),(0,y-.14),(wd*.5,y+.1),(wd,y-.45)]),.10,a))
ex,ey=eL[0],eL[1]
for s in (1,-1):
    M=(lambda p:p) if s==1 else mirr
    age+= [(M(spline([(.42,5.0),(.52,5.9),(.40,6.8)])),.13,.8),(M(spline([(1.75,.4),(2.55,-.9),(3.25,-2.3),(3.4,-3.5)])),.20,.55),(M(spline([(ex-1.4,ey-.75),(ex-.2,ey-1.42),(ex+1.3,ey-1.15)])),.12,.5),(M(spline([(ex-1.1,ey-1.2),(ex+.2,ey-1.95),(ex+1.6,ey-1.7)])),.12,.3)]
    for a in (-.45,-.12,.2,.5): age.append((M(spline([(ex+1.75,ey+a*.5),(ex+2.4,ey+a*1.05),(ex+3.0,ey+a*1.9)])),.07,.55))
for p,wd,a in age: H.line(p,wd,a)
wr=cv2.GaussianBlur(H.a(),(0,0),5.0); H=Cv()
# ---- pladesamlinger (titan)
seams=[[(0,12.4),(0,10.9),(.55,10.3)],[(2.2,12.2),(2.9,10.9),(4.6,9.3),(5.6,7.6),(6.4,6.9)],[(6.9,4.1),(5.7,2.6),(4.9,1.0),(4.6,-.6),(3.9,-1.5)],[(4.9,1.0),(6.0,.2),(7.2,.5)]]
for p in seams:
    for f in (lambda x:x,mirr): H.line(f(p),.05,1.)
# ---- guldkredsløb fra splinten og ud
ports=[(2.1,7.5),(2.9,7.9),(3.6,8.5),(4.3,7.4),(5.3,6.4),(6.2,5.3),(5.9,3.3),(5.3,2.1),(4.5,.5),(3.6,-.3),(5.6,-.9),(1.9,9.6),(3.1,10.4),(.5,10.8),(1.5,11.6)]
for s in (1,-1):
    M=(lambda p:p) if s==1 else mirr; rr=np.random.default_rng(3+s); o=[(.35,7.0),(.8,7.2),(1.2,7.5)] if s==1 else [(.35,7.0),(.7,7.3),(.3,7.9)]
    chain=[((1.0,7.1),(2.3,7.6)),((2.3,7.6),(4.4,7.3)),((4.4,7.3),(6.0,5.6)),((6.0,5.6),(6.1,2.4)),((6.1,2.4),(4.7,.2)),((4.7,.2),(4.1,-1.0)),((1.2,8.9),(2.6,10.2)),((2.6,10.2),(3.6,11.3)),((.9,7.4),(3.4,8.7)),((3.4,8.7),(5.2,8.1)),((5.2,8.1),(6.4,6.6)),((6.4,6.6),(6.6,3.4)),((6.6,3.4),(5.7,.9)),((5.7,.9),(5.4,-1.2)),((.55,6.6),(.62,4.2)),((.62,4.2),(1.35,2.0)),((1.35,2.0),(1.6,.9))]
    for a,b in chain:
        pts=pcb(a,b,rr)
        for k in range(rr.integers(1,4)):
            of=np.array([.17*k,-.17*k]); pp=[tuple(p+of) for p in pts]; Gd.line(M(pp),.042,1.)
            if rr.random()<.45: Gd.dot(M([pp[-1]])[0],.085); 
        if rr.random()<.7:
            e=pts[1]+np.array([rr.choice([-1,1]),rr.choice([-1,1])])*rr.uniform(.25,.6); Gd.line(M([pts[1],tuple(e)]),.034,1.); Gd.dot(M([tuple(e)])[0],.095,1.,False); Gd.dot(M([tuple(e)])[0],.04)
for a in (.62,.86): Gd.dot(SH,a,1.,False)
for k in range(24): t=k/24*6.283; Gd.line([SH+np.array([math.cos(t),math.sin(t)])*.70,SH+np.array([math.cos(t),math.sin(t)])*(.80 if k%3 else .86)],.03)
# ---- energiårer: forgrenede lyn (Lichtenberg)
def bolt(cv,pv,p,ang,ln,wd,dist,rr,depth,keep,M=lambda p:p,sc=26.):
    p=np.array(p,float)
    while ln>0:
        st=rr.uniform(.16,.42); ang+=rr.normal()*.42; n=p+np.array([math.cos(ang),math.sin(ang)])*st
        if not keep(n): ang+=rr.choice([-1,1])*.9; ln-=.12; continue
        cv.line(M([tuple(p),tuple(n)]),wd,min(1,.45+wd*7)); pv.line(M([tuple(p),tuple(n)]),wd+.30,min(1,(dist+st)/sc)); dist+=st; ln-=st; p=n; wd=max(.022,wd*.975)
        if depth and rr.random()<.27: bolt(cv,pv,p,ang+rr.choice([-1,1])*rr.uniform(.5,1.1),ln*rr.uniform(.25,.6),wd*.62,dist,rr,depth-1,keep,M,sc)
def keepF(p):
    x,y=abs(p[0]),p[1]; return ((x-ex)/1.75)**2+((y-ey)/.95)**2>1 and (x/2.3)**2+((y+3.4)/.95)**2>1 and (x/1.5)**2+((y-.2)/.8)**2>1 and x<8.6 and y>-9 and y<13
rr=np.random.default_rng(21)
for a,l in ((-.35,8),(-.9,12),(-1.55,9),(-2.3,13),(-2.8,10),(.25,8),(1.0,5),(2.2,6),(3.0,9)): bolt(En,Ph,SH+np.array([math.cos(a),math.sin(a)])*.45,a,l,.085,0,rr,3,keepF)
for s in (1,-1):
    M=(lambda p:p) if s==1 else mirr
    bolt(En,Ph,(6.3,4.6),-1.75,9,.07,8,rr,3,keepF,M); bolt(En,Ph,(4.9,.6),-2.0,6,.05,12,rr,2,keepF,M)
    for x0 in (3.2,5.,7.5,10.): bolt(En,Ph,(x0,-11.9),rr.uniform(1.2,2.2),6,.09,22,rr,3,lambda p:p[1]<-7.,M)
# ---- siderne: (z,y). 0 = venstre (x>0), 1 = højre
RUNE={'th':[[(0,0),(0,1)],[(0,.8),(.38,.52),(0,.25)]],'u':[[(0,0),(0,1),(.32,.72),(.42,0)]],'r':[[(0,0),(0,1),(.36,.78),(.06,.5),(.42,0)]],'i':[[(0,0),(0,1)]],'k':[[(0,0),(0,1)],[(0,.42),(.36,.92)]],':':[[(0,.3),(0,.32)],[(0,.68),(0,.70)]]}
for k in (0,1):
    c0=np.array([1.0,1.6]); hh,gg,ee,pp=SHH[k],SG[k],SE[k],SP[k]
    arc=lambda r,a,b,n=60:[c0+r*np.array([math.cos(t),math.sin(t)]) for t in np.linspace(a,b,n)]
    for r,wd in ((4.55,.05),(6.15,.05),(6.42,.03)): hh.line(arc(r,.62,2.75),wd,1.); gg.line(arc(r,.62,2.75),wd*.8)
    if k==1:
        word=['th','u','r',':','u','i','k','i']; tot=len(word)
        for j,g_ in enumerate(word):
            t=2.50-j*(1.36/(tot-1)); rad=np.array([math.cos(t),math.sin(t)]); tan=np.array([math.sin(t),-math.cos(t)])
            for st in RUNE[g_]: pts=[tuple(c0+rad*(4.85+u[1]*1.0)+tan*((u[0]-.18)*1.0)) for u in st]; hh.line(pts,.15,1.); gg.line(pts,.085)
    else:
        n=11; zz=[c0+(4.85 if j%2 else 5.85)*np.array([math.cos(t),math.sin(t)]) for j,t in enumerate(np.linspace(.75,2.6,2*n+1))]; z2=[c0+(5.85 if j%2 else 4.85)*np.array([math.cos(t),math.sin(t)]) for j,t in enumerate(np.linspace(.75,2.6,2*n+1))]
        for zq in (zz,z2): hh.line(zq,.12,1.); gg.line(zq,.06)
        for t in np.linspace(.75,2.6,2*n+1): gg.dot(c0+5.35*np.array([math.cos(t),math.sin(t)]),.07)
    for a in (-.55,-.2,.15,.5): hh.line(spline([(ez_:=eL[2]-1.3,ey+a*.5),(ez_-.8,ey+a*1.2),(ez_-1.6,ey+a*2.1)]),.06,.0)
    rs=np.random.default_rng(40+k)
    for (a,b) in (((7.4,7.2),(5.2,7.0)),((5.2,7.0),(4.0,5.0)),((4.0,5.0),(3.2,2.0)),((3.2,2.0),(4.6,.2)),((7.2,6.6),(4.7,5.8)),((4.7,5.8),(3.6,3.4)),((-4.,7.6),(-7.6,5.4)),((-7.6,5.4),(-8.,1.5)),((-3.6,4.2),(-6.6,3.2)),((-6.6,3.2),(-6.8,-1.)),((-2.6,-1.6),(-5.6,-3.4)),((-2.2,-2.6),(-4.,-6.4)),((1.,-6.5),(0,-10.5)),((2.2,-7),(2.4,-11))):
        p_=pcb(a,b,rs)
        for m in range(rs.integers(2,5)): o=np.array([.18*m,.18*m*(-1 if m%2 else 1)]); pq=[tuple(x+o) for x in p_]; gg.line(pq,.045); (rs.random()<.6) and gg.dot(pq[-1],.09)
    kS=lambda p:-11<p[0]<9 and p[1]>-12 and p[1]<9.6 and ((p[0]-.4)/1.9)**2+((p[1]-1.6)/2.6)**2>1 and not (p[0]>-3.5 and p[1]>5.7)
    for (p,a,l,d) in (((6.8,5.4),-2.5,9,7),((3.6,4.6),-1.9,12,9),((-2.6,3.),2.9,11,14),((-3.,-1.),-2.4,10,16),((1.6,-6.),-1.9,8,20),((-3.,-11.5),1.9,8,22),((3.4,-11.5),1.4,7,22)): bolt(ee,pp,p,a,l,.085,d,rs,3,kS)
def grad(h):
    gx=np.gradient(h,axis=1)*S/U; gy=-np.gradient(h,axis=0)*S/U; return gx,gy
B=lambda a,s:cv2.GaussianBlur(a,(0,0),s)
def pack(h,g,e,p,wr=None,name=''):
    ga,ha=g.a(),h.a(); H_=-(B(ha,1.5)*.055+B(ga,1.0)*.022+(wr*.11 if wr is not None else 0)-0)
    gx,gy=grad(H_); en=lambda a:np.clip(a*.42*127+128,0,255)
    ea=e.a(); glow=np.clip(ea*.62+B(ea,7)*1.9+B(ea,22)*1.2,0,1)
    occ=np.clip(1-B(ha,2.4)*.8-(B(wr,3)*.85 if wr is not None else 0),0,1)
    ph=p.a(); m=(ph>0).astype(np.float32); ph=np.where(m>0,ph,B(ph,12)/np.maximum(B(m,12),1e-3))
    return np.stack([gx,gy,ga],-1),np.stack([glow,ph,occ],-1),en
def save(a,b,en,n):
    A=np.stack([a[...,2]*255,en(a[...,1]),en(a[...,0])],-1).clip(0,255).astype(np.uint8); Bm=(b[...,::-1]*255).clip(0,255).astype(np.uint8)
    cv2.imwrite(n+'1.webp',A,[cv2.IMWRITE_WEBP_QUALITY,88]); cv2.imwrite(n+'2.webp',Bm,[cv2.IMWRITE_WEBP_QUALITY,80])
a,b,en=pack(H,Gd,En,Ph,wr); save(a,b,en,'front')
A=[pack(SHH[k],SG[k],SE[k],SP[k]) for k in (0,1)]; save(np.hstack([A[0][0],A[1][0]]),np.hstack([A[0][1],A[1][1]]),A[0][2],'side')
pv=np.hstack([np.stack([En.a()*1.,Gd.a()*.75+En.a()*.6,Gd.a()+wr*.3],-1),np.stack([SE[0].a(),SG[0].a()*.75+SE[0].a()*.6,SG[0].a()],-1)]); cv2.imwrite('tex.png',cv2.resize((pv*255).clip(0,255).astype(np.uint8),None,fx=.4,fy=.4,interpolation=cv2.INTER_AREA))
