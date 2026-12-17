"""R1 R2 R4. Rebuild local scene layers with Pillow and the reviewed OSM extract."""
from pathlib import Path
import math, json
from PIL import Image

root = Path(__file__).resolve().parent
source = root.parent / 'Pilot evidence'
tile = Image.open(source/'terrain-12-2930-1898.png')
def write(file, name, data, credit):
    (root/file).write_text('// '+credit+'\nconst '+name+'='+json.dumps(data,separators=(',',':'))+'\n',encoding='utf8')

# Keep native Terrarium pixel centres. Use the local Mercator scale for display.
def metres(x,y):
    return [round((x-77.547)*108478,2),round((13.017-y)*110630,2)]
def height(x,y):
    r,g,b=tile.getpixel((x,y))
    return r*256+g+b/256-32768
def coord(x,y):
    return metres((2930+(x+.5)/256)*360/4096-180,
        math.degrees(math.atan(math.sinh(math.pi*(1-2*(1898+(y+.5)/256)/4096)))))
grid=[[height(x,y) for x in range(51,110)] for y in range(130,180)]
write('terrain.js','terrain',dict(grid=grid,start=coord(51,130),end=coord(109,179)),
      'Mapzen Terrain Tiles via AWS. Global SRTM and GMTED2010 courtesy USGS.')
ways=[]
for w in json.loads((source/'OSM-ways.json').read_text()):
    tags={k:v for k,v in w['tags'].items() if v and k in ('building','height','building:levels','highway','leisure')}
    if w['tags'].get('amenity')=='marketplace':
        tags['amenity']='marketplace'
    if not (tags.get('building') or tags.get('highway') or tags.get('amenity') or tags.get('leisure') in ('park','garden','playground')): continue
    ways.append(dict(id=w['id'],tags=tags,coords=[metres(*p) for p in w['coords']]))
write('streets.js','ways',ways,'© OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright')
print(coord(51,130),coord(109,179),min(map(min,grid)),max(map(max,grid)),len(ways))
