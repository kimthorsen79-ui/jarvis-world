import numpy as np,json,struct,shape,base64
z=np.load('ict.npz'); q,w,I=shape.build(2); names=list(z['names']); D=z['d']; g=lambda n:D[names.index(n)]
pair=lambda n:g(n+'_L')+g(n+'_R')
T={'jawOpen':g('jawOpen'),'funnel':g('mouthFunnel'),'pucker':g('mouthPucker'),'close':g('mouthClose'),'rollLower':g('mouthRollLower'),'rollUpper':g('mouthRollUpper'),
 'upperUp':pair('mouthUpperUp'),'lowerDown':pair('mouthLowerDown'),'stretch':pair('mouthStretch'),'smileL':g('mouthSmile_L'),'smileR':g('mouthSmile_R'),'frown':pair('mouthFrown'),'press':pair('mouthPress'),
 'jawSide':g('jawLeft'),'cheekSquint':pair('cheekSquint'),'sneer':pair('noseSneer'),'browDownL':g('browDown_L'),'browDownR':g('browDown_R'),'browInner':pair('browInnerUp'),'browOuterL':g('browOuterUp_L'),'browOuterR':g('browOuterUp_R'),
 'blinkL':g('eyeBlink_L'),'blinkR':g('eyeBlink_R'),'squint':pair('eyeSquint'),'wide':pair('eyeWide'),'lookUp':pair('eyeLookUp'),'lookDown':pair('eyeLookDown')}
NV=21451; SC=27/32767; DS=1/2000
tri=[]
parts=[0]
for a,b in ((0,14034),(14034,21496)):
    f=z['F'][a:b]; tri.append(np.concatenate([f[:,[0,1,2]],f[f[:,3]>=0][:,[0,2,3]]])); parts.append(parts[-1]+len(tri[-1])*3)
tri=np.concatenate(tri); assert tri.max()<NV
s=np.load('strands.npz'); buf=b'';H={'parts':parts,'nv':NV,'scale':SC,'dscale':DS,'targets':[],'bufs':{}}
def put(n,a):
    global buf
    while len(buf)%4: buf+=b'\0'
    H['bufs'][n]=[len(buf),a.size,a.dtype.str[1:]]; buf+=a.tobytes()
put('pos',np.round(q[:NV]/SC).astype(np.int16)); put('idx',tri.astype(np.uint16))
from scipy.spatial import cKDTree
for n,d in T.items():
    d=d[:NV]; m=np.where(np.abs(d).max(1)>.0025)[0]; put('i_'+n,m.astype(np.uint16)); put('d_'+n,np.round(d[m]/DS).clip(-32767,32767).astype(np.int16)); H['targets'].append(n)
rng=np.random.default_rng(1)
for k,(c,v,wd) in {'beard':('C','V','w'),'hair':('C2','V2','w2'),'brow':('C3','V3','w3')}.items():
    o=rng.permutation(len(s[c])); put(k+'_p',np.round(s[c][o]/SC).astype(np.int16)); put(k+'_v',s[v][o].astype(np.uint16)); put(k+'_w',np.round(s[wd][o]*2000).astype(np.uint8)); H[k]=list(s[c].shape[:2])
eyes=[]
for a in (21451,23021):
    e=q[a:a+770]; A=np.c_[2*e,np.ones(len(e))]; x=np.linalg.lstsq(A,(e**2).sum(1),rcond=None)[0]; c=x[:3]; r=float(np.sqrt(x[3]+c@c)); ir=q[a+770:a+1570]; eyes.append([*map(float,c),r]); print('øje',c,r,'iris z',ir[:,2].max()-c[2],'iris r',np.hypot(ir[:,0]-c[0],ir[:,1]-c[1]).max(), 'sclera front',e[:,2].max()-c[2])
H['eyes']=eyes
sk=np.where(z['F'][:9230].max(1)>=0)[0]; f=np.arange(9409); i=f[np.argmin(np.hypot(q[f,0]-.95,q[f,1]-8.15)+(q[f,2]<0)*99)]; H['shard']=[*map(float,q[i]),int(i)]
H['clasp']=[*map(float,s['cz']),int(I['LM'] is not None and shape.LM[8])]
h=json.dumps(H,separators=(',',':')).encode(); h+=b' '*(-(len(h)+4)%4)
out='/home/claude/jw/core/public/'; open(out+'thor.bin','wb').write(struct.pack('<I',len(h))+h+buf); print(len(buf),len(tri),H['shard'],H['clasp'])
