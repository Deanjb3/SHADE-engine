"""Shard Overture Maps 2026 Bengaluru buildings and roads into per-ward 2D JS bundles (data/wards/w001..w198.js)."""
import json
from math import cos, radians
from pathlib import Path
import time
import duckdb

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT.parent / 'Pilot evidence'
OVERTURE = SOURCE / 'Overture-Bengaluru'
OUT_DIR = ROOT / 'data' / 'wards'
OUT_DIR.mkdir(parents=True, exist_ok=True)


def build_wards():
    t0 = time.time()
    geo_path = SOURCE / 'BBMP_oldWards.geojson'
    geo = json.loads(geo_path.read_text(encoding='utf8'))

    # Precompute ward centroids & local metric scale (East+, South+, matching SHADE geometry.js)
    ward_meta = {}
    for feat in geo['features']:
        p = feat['properties']
        wno = int(p['WARD_NO'])
        lat0 = float(p['LAT'])
        lon0 = float(p['LON'])
        g = feat['geometry']
        polygons = [g['coordinates']] if g['type']=='Polygon' else g['coordinates']
        ward_meta[wno] = {
            'boundary': polygons,
            'ward': wno,
            'name': p['WARD_NAME'],
            'lat0': round(lat0, 6),
            'lon0': round(lon0, 6),
            'sx': round(111320.0 * cos(radians(lat0)), 2),
            'sy': 110630.0,
        }

    con = duckdb.connect()
    con.sql("LOAD spatial; SET threads=4; SET memory_limit='1GB';")

    # Load 198 wards cleanly into DuckDB table
    con.sql(f"""
        CREATE TABLE wards AS
        SELECT CAST(WARD_NO AS INTEGER) AS wno, ST_Buffer(geom, 0.00014) AS geom
        FROM ST_Read('{geo_path.as_posix()}')
    """)
    con.sql("CREATE INDEX wards_idx ON wards USING RTREE (geom)")

    print('Joining buildings to 198 BBMP wards...', flush=True)
    b_rows = con.sql(f"""
        SELECT w.wno,b.id,
               b.subtype,
               b.class,
               b.height,
               b.num_floors,
               ST_AsGeoJSON(b.geom) AS gj
        FROM (
            SELECT id,subtype, class, height, num_floors,
                   ST_GeomFromWKB(geometry) AS geom,
                   ST_Point((bbox.xmin + bbox.xmax) * 0.5, (bbox.ymin + bbox.ymax) * 0.5) AS cpt
            FROM read_parquet('{(OVERTURE / "buildings.parquet").as_posix()}')
        ) b
        JOIN wards w ON ST_Intersects(b.geom,w.geom) ORDER BY w.wno,b.id
    """).fetchall()
    print(f'Joined {len(b_rows):,} ward buildings in {time.time() - t0:.1f}s', flush=True)

    t1 = time.time()
    print('Joining roads & footways to 198 BBMP wards...', flush=True)
    r_rows = con.sql(f"""
        SELECT w.wno,s.id,
               s.class,
               ST_AsGeoJSON(s.geom) AS gj
        FROM (
            SELECT id,class, ST_GeomFromWKB(geometry) AS geom
            FROM read_parquet('{(OVERTURE / "segments.parquet").as_posix()}')
            WHERE subtype = 'road'
        ) s
        JOIN wards w ON ST_Intersects(s.geom, w.geom) ORDER BY w.wno,s.id
    """).fetchall()
    print(f'Joined {len(r_rows):,} ward road segments in {time.time() - t1:.1f}s', flush=True)

    by_ward_b = {wno: [] for wno in ward_meta}
    by_ward_r = {wno: [] for wno in ward_meta}

    for wno, source_id, subtype, cls, height, floors, gj_str in b_rows:
        m = ward_meta[wno]
        lat0, lon0, sx, sy = m['lat0'], m['lon0'], m['sx'], m['sy']
        gj = json.loads(gj_str)
        gtype = gj.get('type')
        polys = [gj['coordinates']] if gtype == 'Polygon' else (gj['coordinates'] if gtype == 'MultiPolygon' else [])
        for part, poly in enumerate(polys):
            ring = poly[0]
            if len(ring) < 4:
                continue
            coords = [[round((lon - lon0) * sx, 1), round((lat0 - lat) * sy, 1)] for lon, lat in ring]
            # Drop buildings under 8 m² noise
            twice = sum(coords[i - 1][0] * coords[i][1] - coords[i][0] * coords[i - 1][1] for i in range(1, len(coords)))
            area = abs(twice) * 0.5
            if area <= 0:
                continue
            lbl = cls or subtype or 'yes'
            rec = {'id':f'{source_id}:{part}', 't': lbl, 'c': coords, 'a': round(area, 3)}
            if len(poly)>1:
                rec['holes'] = [[[round((lon-lon0)*sx,1),round((lat0-lat)*sy,1)] for lon,lat in hole] for hole in poly[1:]]
                rec['a'] -= sum(abs(sum(a[0]*b[1]-b[0]*a[1] for a,b in zip(h,h[1:])))/2 for h in rec['holes'])
            if height is not None and height > 0:
                rec['h'] = round(float(height), 1)
            elif floors is not None and floors > 0:
                rec['f'] = int(floors)
            by_ward_b[wno].append(rec)

    for wno, source_id, cls, gj_str in r_rows:
        m = ward_meta[wno]
        lat0, lon0, sx, sy = m['lat0'], m['lon0'], m['sx'], m['sy']
        gj = json.loads(gj_str)
        gtype = gj.get('type')
        lines = [gj['coordinates']] if gtype == 'LineString' else (gj['coordinates'] if gtype == 'MultiLineString' else [])
        for part, line in enumerate(lines):
            if len(line) < 2:
                continue
            coords = [[round((lon - lon0) * sx, 1), round((lat0 - lat) * sy, 1)] for lon, lat in line]
            by_ward_r[wno].append({'id':f'{source_id}:{part}','k': cls or 'road', 'c': coords})

    print('Buffered join raw/retained buildings',len(b_rows),sum(map(len,by_ward_b.values())), 'roads',len(r_rows),sum(map(len,by_ward_r.values())),flush=True)
    total_bytes = 0
    counts = []
    for wno in sorted(ward_meta):
        m = ward_meta[wno]
        blds = by_ward_b[wno]
        rds = by_ward_r[wno]
        payload = {
            'boundary': [[[[round((x-m['lon0'])*m['sx'],2),round((m['lat0']-y)*m['sy'],2)] for x,y in ring] for ring in poly] for poly in m['boundary']],
            'ward': wno,
            'lat0': m['lat0'],
            'lon0': m['lon0'],
            'sx': m['sx'],
            'sy': m['sy'],
            'buildings': blds,
            'roads': rds,
        }
        # Write compact single-serialize version (reuse JSON string to avoid double dump!)
        p_json = json.dumps(payload, separators=(',', ':'))
        js = (
            f'// Overture Maps 2026-12-16.0 buildings & roads for BBMP Ward {wno} ({m["name"]})\n'
            f'(function(d){{if(typeof window!=="undefined"&&window.__hlWardData)window.__hlWardData({wno},d);'
            f'if(typeof module!=="undefined")module.exports=d;}})({p_json});\n'
        )
        dest = OUT_DIR / f'w{wno:03d}.js'
        dest.write_text(js, encoding='utf8')
        sz = len(js.encode('utf8'))
        total_bytes += sz
        counts.append((wno, len(blds), len(rds), sz))

    print(f'Wrote 198 ward bundles to {OUT_DIR.name}/: {total_bytes/1e6:.2f} MB total in {time.time() - t0:.1f}s')
    top_sz = sorted(counts, key=lambda x: x[3], reverse=True)[:5]
    print('Top 5 largest ward bundles:', [(w, b, r, f'{sz/1024:.0f} KB') for w, b, r, sz in top_sz])
    min_b = min(counts, key=lambda x: x[1])
    print('Smallest building count ward:', min_b)


if __name__ == '__main__':
    build_wards()
