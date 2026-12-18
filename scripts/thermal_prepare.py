"""R1 R2. Generate offline 100 m surface temperature and land cover layers."""
import json
from pathlib import Path
from math import cos, sin, tan, radians, sqrt
from PIL import Image
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT.parent / 'Pilot evidence'


def utm(lon, lat):
    """WGS84 Transverse Mercator series about the 75 E meridian, zone 43N only."""
    a, f = 6378137., 1 / 298.257223563
    e = f*(2-f)
    p = radians(lat)
    t = tan(p)**2
    c = e/(1-e)*cos(p)**2
    n = a/sqrt(1-e*sin(p)**2)
    u = radians(lon-75)*cos(p)
    m = a*((1-e/4-3*e**2/64-5*e**3/256)*p
           -(3*e/8+3*e**2/32+45*e**3/1024)*sin(2*p)
           +(15*e**2/256+45*e**3/1024)*sin(4*p)-35*e**3/3072*sin(6*p))
    x = n*(u+(1-t+c)*u**3/6+(5-18*t+t*t+72*c-58*e/(1-e))*u**5/120)
    y = m+n*tan(p)*(u*u/2+(5-t+9*c+4*c*c)*u**4/24
                     +(61-58*t+t*t+600*c-330*e/(1-e))*u**6/720)
    return np.array([500000+.9996*x, .9996*y])


def matched():
    raw = json.loads((SOURCE/'ECOSTRESS-ward-results.json').read_text())
    return [p for p in raw['passes'] if min(p['coverage']) >= .5]


def observation(orbit):
    files = sorted((SOURCE/'ECOSTRESS-2025').rglob(f'*_{orbit}_*_LST.tif'))
    if not files:
        raise FileNotFoundError(orbit)
    shape = (1568, 1568)
    accepted = np.full(shape, np.nan)
    best = np.full(shape, np.inf)
    for path in files:
        def band(suffix):
            with Image.open(str(path)[:-7]+suffix+'.tif') as image:
                assert image.tag_v2[33550][:2] == (70.,70.)
                assert image.tag_v2[33922][3:5] == (699960.,1500000.)
                assert image.size == shape
                return np.array(image)
        temp, err = band('LST'), band('LST_err')
        valid = (np.isfinite(temp) & (err > 0) & (err <= 3) & (err < best)
                 & ((band('QC') & 3) == 0) & (band('cloud') == 0) & (band('water') == 0))
        accepted[valid] = temp[valid].astype(float)-273.15
        best[valid] = err[valid]
    return accepted


EAST = 699960 + (np.arange(1568)+.5)*70
NORTH = 1500000 - (np.arange(1568)+.5)*70


def window(grid, location):
    x,y = utm(*location)
    subset = grid[(EAST-x)**2 + (NORTH[:,None]-y)**2 <= 200**2]
    return subset.size, np.isfinite(subset).sum(), np.nanmean(subset)

def cell_ids(x,y):
    rows,cols = np.floor((y+800)/100),np.floor((x+1000)/100)
    return np.where((rows>=0)&(rows<16)&(cols>=0)&(cols<20), rows*20+cols, -1).astype(int)


def land_cover():
    import tifffile
    counts=np.zeros((3,320))
    with tifffile.TiffFile(SOURCE/'WorldCover-2021-N12E075.tif') as f:
        page=f.pages[0]
        ox,oy=page.tags[33922].value[3:5]
        sx,sy=page.tags[33550].value[:2]
        width,height=page.tilewidth,page.tilelength
        cols=(page.imagewidth+width-1)//width
        for k,offset in enumerate(page.dataoffsets):
            x=(ox+((k%cols)*width+np.arange(width)+.5)*sx-77.547)*108478
            y=(13.017-oy+((k//cols)*height+np.arange(height)+.5)*sy)*110630
            if x.min()>=1000 or x.max()<-1000 or y.min()>=800 or y.max()<-800:
                continue
            f.filehandle.seek(offset)
            tile=page.decode(f.filehandle.read(page.databytecounts[k]),k)[0].squeeze()
            ids=cell_ids(x,y[:,None])
            for i,mask in enumerate([tile!=0,tile==50,tile==10]):
                counts[i]+=np.bincount(ids[(ids>=0)&mask],minlength=320)
    assert counts[0].min()>0
    return (100*counts[1:]/counts[0]).T.round(2).tolist()


def build():
    # Invert the local scene axes at the pilot centre. Transform the native
    # 70 m pixel centres once without resampling their actual temperatures.
    lon,lat=77.547,13.017
    o=utm(lon,lat)
    axes=np.column_stack([utm(lon+1/108478,lat)-o,utm(lon,lat-1/110630)-o])
    ii=np.where(abs(EAST-o[0])<1100)[0]
    jj=np.where(abs(NORTH-o[1])<900)[0]
    xy=np.meshgrid(EAST[ii]-o[0],NORTH[jj]-o[1])
    x,y=np.linalg.solve(axes,np.array(xy).reshape(2,-1))
    ids=cell_ids(x,y)
    bins=[np.where(ids==i)[0] for i in range(320)]
    layers=[]
    for p in matched():
        arr=observation(p['orbit'])[np.ix_(jj,ii)].flatten()
        values=[]
        for indices in bins:
            group=arr[indices]
            valid=group[np.isfinite(group)]
            mean=round(float(valid.mean()),4) if valid.size and valid.size*2>=group.size else None
            values.append([mean,valid.size,group.size])
        layers.append(dict(phase=p['phase'],ist=p['ist'],orbit=p['orbit'],
                           reference=float(np.mean(p['mean'])),values=values))
    return dict(layers=layers,cover=land_cover())


if __name__=='__main__':
    data=build()
    output='// NASA ECOSTRESS V002 and ESA WorldCover project 2021 CC BY 4.0 · see docs/thermal.md\nconst thermalData='+json.dumps(data,separators=(',',':'),allow_nan=False)
    (ROOT/'data'/'thermal-data.js').write_text(output+'\nif(typeof module!=="undefined")module.exports=thermalData\n',encoding='utf8')
