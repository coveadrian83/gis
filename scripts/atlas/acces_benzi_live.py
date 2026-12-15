# Mașina, trafic REAL (TomTom, marți 15 dec. 2026): actualizează cs/cl/cd, cst/cdt (tipic), medianele pe unități și benzile în acces.json. Intrări: car_live_spre.json, car_live_dinspre.json (scratchpad, nu în depozit).
import json, numpy as np, shapely, contourpy, statistics as st
from shapely.ops import unary_union
from scipy.interpolate import griddata
from scipy.ndimage import gaussian_filter
from pyproj import Transformer
T=Transformer.from_crs(4326,32635,always_xy=True); TI=Transformer.from_crs(32635,4326,always_xy=True)
SP='/tmp/claude-0/s/241416621313/scratchpad/'; P='/home/user/gis/public/data/'; A='/home/user/gis/scripts/atlas/static/'
acc=json.load(open(A+'acces.json')); LS=json.load(open(SP+'acces/car_live_spre.json')); LD=json.load(open(SP+'acces/car_live_dinspre.json')); PJALL=json.load(open(A+'proiectie.json'))
def inv(panel,X,Y):
    p=PJALL[panel]; M=np.array([[p['cx'][0],p['cx'][1]],[p['cy'][0],p['cy'][1]]]); return np.linalg.solve(M,np.array([X-p['cx'][2],Y-p['cy'][2]]))
old={k:[c.get(k) for c in acc['c15']] for k in ('cs','cl','cd')}
pts=[]
for i,c in enumerate(acc['c15']):
    X=sum(p[0] for p in c['z'])/4; Y=sum(p[1] for p in c['z'])/4; lon,lat=inv('zmi',X,Y); x,y=T.transform(lon,lat); pts.append((x,y))
    s=LS.get(str(i),{}); d=LD.get(str(i),{}); ok=lambda q: q and 'min' in q and q['snap']<=1500
    c['cs']=round(s['min'],1) if ok(s) else None; c['cl']=round(s['liber'],1) if ok(s) else None; c['cd']=round(d['min'],1) if ok(d) else None
    c['cst']=round(s['tipic'],1) if ok(s) and s.get('tipic') else None; c['cdt']=round(d['tipic'],1) if ok(d) and d.get('tipic') else None
# medianele pe unități (zona construită; altfel toate celulele)
for u,U in acc['unitati'].items():
    b=[c for c in acc['c15'] if c['u']==u and c['b']] or [c for c in acc['c15'] if c['u']==u]
    for k in ('cs','cl','cd','cst','cdt'):
        L=[c[k] for c in b if c[k] is not None]; U[k]=round(st.median(L),1) if L else None
ZMI=unary_union([shapely.transform(shapely.geometry.shape(f['geometry']),lambda c: np.c_[T.transform(c[:,0],c[:,1])]) for f in json.load(open(P+'zmi_uat_web.geojson'))['features']]).buffer(0)
LV=[0,15,30,45,60,90,100000]
corn=[inv('ias',x,y) for x,y in ((-40,-40),(680,-40),(680,640),(-40,640))]
BOXI=shapely.Polygon([T.transform(lo,la) for lo,la in corn])
def svg_path(geom,panel):
    p=PJALL[panel]
    def ring(c):
        xy=np.array(TI.transform(*np.array(c).T)).T
        X=p['cx'][0]*xy[:,0]+p['cx'][1]*xy[:,1]+p['cx'][2]; Y=p['cy'][0]*xy[:,0]+p['cy'][1]*xy[:,1]+p['cy'][2]
        return 'M'+'L'.join(f'{x:.1f} {y:.1f}' for x,y in zip(X,Y))+'Z'
    out=''
    for q in (geom.geoms if hasattr(geom,'geoms') else [geom]):
        if q.is_empty or q.geom_type!='Polygon': continue
        out+=ring(q.exterior.coords)+''.join(ring(i.coords) for i in q.interiors)
    return out
def benzi(vals,step=200):
    xy=np.array([p for p,v in zip(pts,vals) if v is not None]); v=np.minimum(np.array([x for x in vals if x is not None],float),150)
    x0,y0,x1,y1=ZMI.bounds; gx=np.arange(x0,x1+step,step); gy=np.arange(y0,y1+step,step); GX,GY=np.meshgrid(gx,gy)
    Z=griddata(xy,v,(GX,GY),method='linear'); Zn=griddata(xy,v,(GX,GY),method='nearest'); Z=gaussian_filter(np.where(np.isnan(Z),Zn,Z),1.5)
    cg=contourpy.contour_generator(gx,gy,Z,fill_type='OuterOffset'); res=[]
    for i in range(len(LV)-1):
        P_,O_=cg.filled(LV[i],LV[i+1]); polys=[]
        for a,o in zip(P_,O_):
            rings=[a[o[k]:o[k+1]] for k in range(len(o)-1)]
            if len(rings[0])>=4: polys.append(shapely.Polygon(rings[0],[r for r in rings[1:] if len(r)>=4]))
        res.append(unary_union(polys).buffer(0).intersection(ZMI).simplify(80) if polys else shapely.Polygon())
    return res
for k in ('cst','cdt'):
    acc['iz_km2'][k]=[round(b.area/1e6,1) for b in benzi([c[k] for c in acc['c15']])]
    print(k,'km2',acc['iz_km2'][k])
for k in ('cs','cl','cd'):
    B=benzi([c[k] for c in acc['c15']])
    acc['iz'][k]=[svg_path(b,'zmi') for b in B]; acc['iz_ias'][k]=[svg_path(b.intersection(BOXI),'ias') for b in B]
    acc['iz_km2'][k]=[round(b.area/1e6,1) for b in B]
    a=[x for x in old[k] if x is not None]; n=[c[k] for c in acc['c15'] if c[k] is not None]
    print(k,'km2',acc['iz_km2'][k],'| mediana celule veche',st.median(a),'nouă',st.median(n),'n',len(a),len(n))
acc['meta']['masina']='TomTom, trafic real măsurat marți 15 decembrie 2026 (07:22–07:25 spre centru, 17:22–17:25 din centru), comparat cu traficul tipic TomTom pentru aceeași oră'
json.dump(acc,open(A+'acces.json','w'),separators=(',',':'),ensure_ascii=False)
for u in ('UAT-95088','UAT-97919','UAT-95159','UAT-96254'): print(acc['unitati'][u]['n'],{k:acc['unitati'][u][k] for k in ('cs','cst','cl','cd','cdt')})
