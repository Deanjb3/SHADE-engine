"""Build offline Bengaluru-wide 198-ward dataset, 280 m city heatmap, native 70 m ECOSTRESS/WorldCover ward rasters, and ERA5 weather."""
import base64
import json
from pathlib import Path
from datetime import datetime, timezone, timedelta
import numpy as np
from PIL import Image
import shapely
import tifffile
import thermal_prepare as prep

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT.parent / 'Pilot evidence'
IST = timezone(timedelta(hours=5, minutes=30))
PILOT_WARDS = {38, 42, 43, 44, 66, 67, 68}

DAY_PASSES = [
    ('ECOSTRESS-2025', '37897'),
    ('ECOSTRESS-2025', '37958'),
    ('ECOSTRESS-2026', '43543'),
    ('ECOSTRESS-2026', '43604'),
    ('ECOSTRESS-2026', '43666'),
    ('ECOSTRESS-2026', '43727'),
    ('ECOSTRESS-2026', '43789'),
    ('ECOSTRESS-2026', '43964'),
]

NIGHT_PASSES = [
    ('ECOSTRESS-2025', '37714'),
    ('ECOSTRESS-2025', '37775'),
    ('ECOSTRESS-2025', '37827'),
    ('ECOSTRESS-2025', '37836'),
    ('ECOSTRESS-2025', '38117'),
    ('ECOSTRESS-2025', '38178'),
    ('ECOSTRESS-2025', '38553'),
    ('ECOSTRESS-2026', '43482'),
]


def _rdp(pts, eps):
    """Ramer-Douglas-Peucker polyline simplification in projected meters."""
    if len(pts) < 4:
        return pts
    a = np.asarray(pts[0], dtype=float)
    b = np.asarray(pts[-1], dtype=float)
    ab = b - a
    norm = np.hypot(ab[0], ab[1])
    best_i, best_d = 0, -1.0
    for i in range(1, len(pts) - 1):
        p = np.asarray(pts[i], dtype=float)
        d = abs(ab[0] * (p[1] - a[1]) - ab[1] * (p[0] - a[0])) / norm if norm > 1e-9 else np.hypot(*(p - a))
        if d > best_d:
            best_i, best_d = i, d
    if best_d > eps:
        return _rdp(pts[:best_i + 1], eps)[:-1] + _rdp(pts[best_i:], eps)
    return [pts[0], pts[-1]]


def _ring_area(pts):
    xs = np.array([p[0] for p in pts])
    ys = np.array([p[1] for p in pts])
    return 0.5 * abs(float(np.dot(xs, np.roll(ys, -1)) - np.dot(ys, np.roll(xs, -1))))


def _load_orbit_sub(folder, orbit, iy, ix):
    files = sorted((SOURCE / folder).glob(f'*_{orbit}_*_LST.tif'))
    if not files:
        raise FileNotFoundError(f'{folder}/{orbit}')
    h, w = len(iy), len(ix)
    acc = np.full((h, w), np.nan)
    best = np.full((h, w), np.inf)
    for path in files:
        def band(suffix):
            with Image.open(str(path)[:-7] + suffix + '.tif') as im:
                assert im.tag_v2[33550][:2] == (70., 70.)
                assert im.tag_v2[33922][3:5] == (699960., 1500000.)
                return np.array(im)[np.ix_(iy, ix)]
        t, e, qc, c, w_b = band('LST'), band('LST_err'), band('QC'), band('cloud'), band('water')
        v = np.isfinite(t) & (e > 0) & (e <= 3) & (e < best) & ((qc & 3) == 0) & (c == 0) & (w_b == 0)
        acc[v] = t[v].astype(float) - 273.15
        best[v] = e[v]
    ts = files[0].name.split('_')[6]
    dt_ist = datetime.strptime(ts, '%Y%m%dT%H%M%S').replace(tzinfo=timezone.utc).astimezone(IST)
    return acc, dt_ist


def _utm_grid(lons, lats):
    """Vectorized WGS84 TM projection about 75E meridian for 10 m WorldCover tiles."""
    lon_g = lons[None, :]
    lat_g = lats[:, None]
    p_rad = np.radians(lat_g)
    a_e, f_e = 6378137.0, 1.0 / 298.257223563
    e2 = f_e * (2.0 - f_e)
    t_v = np.tan(p_rad) ** 2
    c_v = e2 / (1.0 - e2) * np.cos(p_rad) ** 2
    n_v = a_e / np.sqrt(1.0 - e2 * np.sin(p_rad) ** 2)
    u_v = np.radians(lon_g - 75.0) * np.cos(p_rad)
    m_v = a_e * (
        (1.0 - e2 / 4.0 - 3.0 * e2 ** 2 / 64.0 - 5.0 * e2 ** 3 / 256.0) * p_rad
        - (3.0 * e2 / 8.0 + 3.0 * e2 ** 2 / 32.0 + 45.0 * e2 ** 3 / 1024.0) * np.sin(2.0 * p_rad)
        + (15.0 * e2 ** 2 / 256.0 + 45.0 * e2 ** 3 / 1024.0) * np.sin(4.0 * p_rad)
    )
    utmx = 500000.0 + 0.9996 * (n_v * (u_v + (1.0 - t_v + c_v) * u_v ** 3 / 6.0))
    utmy = 0.9996 * (m_v + n_v * np.tan(p_rad) * (u_v ** 2 / 2.0))
    # Match thermal_prepare.utm through fifth and sixth order.
    utmx += .9996*n_v*(5-18*t_v+t_v*t_v+72*c_v-58*e2/(1-e2))*u_v**5/120
    utmy += .9996*(-35*e2**3/3072*a_e*np.sin(6*p_rad)+n_v*np.tan(p_rad)*(
        (5-t_v+9*c_v+4*c_v*c_v)*u_v**4/24+
        (61-58*t_v+t_v*t_v+600*c_v-330*e2/(1-e2))*u_v**6/720))
    return utmx, utmy


def _fit_utm_to_latlon(e0, n0):
    """Cubic inverse of the native UTM projection, validated on a separate grid."""
    def samples(size):
        rows, values = [], []
        for lon in np.linspace(77.4, 77.85, size):
            for lat in np.linspace(12.78, 13.21, size):
                e,n=prep.utm(lon,lat)
                r,c=(n0-n)/70,(e-e0)/70
                rows.append([1,r,c,r*r,r*c,c*c,r**3,r*r*c,r*c*c,c**3])
                values.append([lat,lon])
        return np.array(rows),np.array(values)
    a,b=samples(15)
    coef=np.linalg.lstsq(a,b,rcond=None)[0]
    a,b=samples(32)
    residual=(a@coef-b)*[110630,108478]
    error=float(np.max(np.linalg.norm(residual,axis=1)))
    if error>.05:
        raise ValueError(f'Inverse projection failed: {error} m')
    return coef,round(error,6)


def _mask(shapes,x,y,reverse=False):
    """Assign original polygon interiors at sample centres. Boundary-only points stay unknown."""
    mask=np.full((len(y),len(x)),-1,dtype=np.int32)
    indices=range(len(shapes))
    for i in reversed(indices) if reverse else indices:
        shape=shapes[i]
        west,south,east,north=shape.bounds
        rows=np.where((y>=south)&(y<=north))[0]
        cols=np.where((x>=west)&(x<=east))[0]
        if not rows.size or not cols.size:
            continue
        inside=shapely.contains_xy(shape,x[cols],y[rows,None])
        region=mask[rows[0]:rows[-1]+1,cols[0]:cols[-1]+1]
        # Ward numbers are sorted. Deterministically break any polygon overlap.
        region[inside & ((region<0)|(region>i))]=i
    return mask


def _pearson(xs, ys):
    mx, my = xs.mean(), ys.mean()
    xx = ((xs - mx) ** 2).sum()
    yy = ((ys - my) ** 2).sum()
    xy = ((xs - mx) * (ys - my)).sum()
    return round(float(xy / np.sqrt(xx * yy)), 3) if xx > 0 and yy > 0 else None


def _load_era5_lookup():
    by_hour = {}
    for fname in ('weather-ERA5.json', 'weather-ERA5-2026.json'):
        fpath = SOURCE / fname
        if not fpath.exists():
            continue
        raw = json.loads(fpath.read_text(encoding='utf8'))
        h = raw.get('hourly', raw)
        times = h['time']
        for i, t in enumerate(times):
            by_hour[t] = {
                'temp': h['temperature_2m'][i],
                'rh': h['relative_humidity_2m'][i],
                'solar': h['shortwave_radiation'][i],
                'wind': h['wind_speed_10m'][i],
            }
    return by_hour


def _interp_weather(by_hour, dt_ist):
    h0 = dt_ist.replace(minute=0, second=0, microsecond=0)
    h1 = h0 + timedelta(hours=1)
    k0, k1 = h0.strftime('%Y-%m-%dT%H:%M'), h1.strftime('%Y-%m-%dT%H:%M')
    w0, w1 = by_hour.get(k0), by_hour.get(k1)
    if not w0 and not w1:
        return None
    if not w1:
        w1 = w0
    if not w0:
        w0 = w1
    f = (dt_ist.minute * 60 + dt_ist.second) / 3600.0
    def lerp(key):
        v0, v1 = w0.get(key), w1.get(key)
        if v0 is None or v1 is None:
            return v0 if v0 is not None else v1
        return round(float(v0 + (v1 - v0) * f), 1)
    return {
        'airTemp': lerp('temp'),
        'rh': round(lerp('rh')),
        'solarWm2': round(lerp('solar')),
        'windKmh': lerp('wind'),
    }


def _b64(arr):
    return base64.b64encode(arr.tobytes()).decode('ascii')


def build():
    geo = json.loads((SOURCE / 'BBMP_oldWards.geojson').read_text(encoding='utf8'))
    census = {int(r['Ward']): r for r in json.loads((SOURCE / 'BBMP-2011-198-wards.json').read_text(encoding='utf8'))}
    era_by_hour = _load_era5_lookup()
    features = sorted(geo['features'], key=lambda f: int(f['properties']['WARD_NO']))

    geom_utm = []
    geom_ll = []
    all_x, all_y = [], []
    for feat in features:
        geom = feat['geometry']
        polys = [geom['coordinates']] if geom['type'] == 'Polygon' else geom['coordinates']
        utm_polys = []
        ll_polys = []
        for poly in polys:
            utm_rings = [[prep.utm(lon, lat) for lon, lat in ring] for ring in poly]
            ll_rings = [[[round(lat, 8), round(lon, 8)] for lon, lat in ring] for ring in poly]
            utm_polys.append(utm_rings)
            ll_polys.append(ll_rings)
            for p in utm_rings[0]:
                all_x.append(float(p[0]))
                all_y.append(float(p[1]))
        geom_utm.append(utm_polys)
        geom_ll.append(ll_polys)

    xmin, xmax = min(all_x), max(all_x)
    ymin, ymax = min(all_y), max(all_y)

    svg_w = 600.0
    pad = 12.0
    span_x = xmax - xmin
    span_y = ymax - ymin
    scale = (svg_w - 2 * pad) / span_x
    svg_h = round(span_y * scale + 2 * pad, 1)

    def to_svg(pt):
        return f'{round(pad + (pt[0] - xmin) * scale, 1)},{round(pad + (ymax - pt[1]) * scale, 1)}'

    ix = np.where((prep.EAST >= xmin - 200) & (prep.EAST <= xmax + 200))[0]
    iy = np.where((prep.NORTH >= ymin - 200) & (prep.NORTH <= ymax + 200))[0]
    x0, y0 = int(ix[0]), int(iy[0])
    W70, H70 = len(ix), len(iy)
    e70, n70 = prep.EAST[x0], prep.NORTH[y0]
    affine_coef, fit_err_m = _fit_utm_to_latlon(e70, n70)

    lc_step = 20.0
    lc_e0, lc_n0 = xmin - 200.0, ymax + 200.0
    W20 = int(np.ceil((xmax - xmin + 400.0) / lc_step))
    H20 = int(np.ceil((ymax - ymin + 400.0) / lc_step))

    gx_n = 128
    cell_m = span_x / gx_n
    gy_n = int(round(span_y / cell_m))

    shapes=[shapely.MultiPolygon([shapely.Polygon(poly[0],poly[1:]) for poly in polys]) for polys in geom_utm]
    shapely.prepare(shapes)
    wmask70=_mask(shapes,prep.EAST[ix],prep.NORTH[iy])
    if not np.array_equal(wmask70,_mask(shapes,prep.EAST[ix],prep.NORTH[iy],True)):
        raise ValueError("Ward ownership changed with feature order")
    wmask20=_mask(shapes,lc_e0+np.arange(W20)*lc_step,lc_n0-np.arange(H20)*lc_step)
    wmask_grid=_mask(shapes,xmin+(np.arange(gx_n)+.5)*cell_m,ymax-(np.arange(gy_n)+.5)*span_y/gy_n)

    wards = []
    for idx, feat in enumerate(features):
        props = feat['properties']
        wno = int(props['WARD_NO'])
        area_m2 = 0.0
        parts = []
        ll_rings_out = []
        lats_all, lons_all = [], []
        for poly_i, rings in enumerate(geom_utm[idx]):
            outer = rings[0]
            area_m2 += _ring_area(outer)
            simp = _rdp(outer[:-1], 45.0)
            if len(simp) >= 3:
                parts.append('M' + 'L'.join(to_svg(q) for q in simp) + 'Z')
            # Preserve the native boundary for placement and display checks.
            ll_ring=geom_ll[idx][poly_i][0][:-1]
            ll_rings_out.append(ll_ring)
            for lat_v, lon_v in ll_ring:
                lats_all.append(lat_v)
                lons_all.append(lon_v)
            for hole in rings[1:]:
                area_m2 -= _ring_area(hole)
        c = census[wno]
        area_km2 = area_m2 / 1e6
        pop = int(c['TOT_P'])
        child_p = int(c['P_06'])
        work_p = int(c['TOT_WORK_P'])
        wards.append({
            'ward': wno,
            'name': props['WARD_NAME'],
            'const': props.get('ASS_CONST1', ''),
            'areaKm2': round(area_km2, 2),
            'pop': pop,
            'density': round(pop / area_km2),
            'childPct': round(100.0 * child_p / pop, 2),
            'childDensity': round(child_p / area_km2),
            'workerPct': round(100.0 * work_p / pop, 2),
            'workerDensity': round(work_p / area_km2),
            'pilot': wno in PILOT_WARDS,
            'path': ''.join(parts),
            'rings': ll_rings_out,
            'bbox': [round(min(lats_all), 5), round(min(lons_all), 5), round(max(lats_all), 5), round(max(lons_all), 5)],
            'cx': round(float(to_svg(prep.utm(float(props['LON']), float(props['LAT']))).split(',')[0]), 1),
            'cy': round(float(to_svg(prep.utm(float(props['LON']), float(props['LAT']))).split(',')[1]), 1),
        })


    # Pixel bounds per ward in 70m grid (for O(ward box) Leaflet layer lookup)
    for idx, w in enumerate(wards):
        ys, xs = np.where(wmask70 == idx)
        w['rbox'] = [int(ys.min()), int(xs.min()), int(ys.max()), int(xs.max())]

    # WorldCover 10m built-up (50) and tree cover (10): BOTH per-ward totals AND per-70m-cell percentages
    counts = np.zeros((3, len(wards)), dtype=np.int64)
    cell70_counts = np.zeros((3, H70 * W70), dtype=np.int32)
    with tifffile.TiffFile(SOURCE / 'WorldCover-2021-N12E075.tif') as f:
        page = f.pages[0]
        ox, oy = page.tags[33922].value[3:5]
        sx, sy = page.tags[33550].value[:2]
        tw, th = page.tilewidth, page.tilelength
        cols = (page.imagewidth + tw - 1) // tw
        lon_min, lon_max, lat_min, lat_max = 77.44, 77.80, 12.82, 13.16
        for k, offset in enumerate(page.dataoffsets):
            c0 = (k % cols) * tw
            r0 = (k // cols) * th
            lons = ox + (c0 + np.arange(tw) + 0.5) * sx
            lats = oy - (r0 + np.arange(th) + 0.5) * sy
            if lons.max() < lon_min or lons.min() > lon_max or lats.max() < lat_min or lats.min() > lat_max:
                continue
            f.filehandle.seek(offset)
            tile = page.decode(f.filehandle.read(page.databytecounts[k]), k)[0].squeeze()
            utmx, utmy = _utm_grid(lons, lats)

            # 20m ward assignment
            col_i = np.rint((utmx - lc_e0) / lc_step).astype(np.int32)
            row_i = np.rint((lc_n0 - utmy) / lc_step).astype(np.int32)
            inb = (col_i >= 0) & (col_i < W20) & (row_i >= 0) & (row_i < H20)
            wids = np.full(tile.shape, -1, dtype=np.int32)
            wids[inb] = wmask20[row_i[inb], col_i[inb]]

            # Direct 70m cell assignment
            c70 = np.rint((utmx - e70) / 70.0).astype(np.int32)
            r70 = np.rint((n70 - utmy) / 70.0).astype(np.int32)
            in70 = (c70 >= 0) & (c70 < W70) & (r70 >= 0) & (r70 < H70)
            ids70 = np.full(tile.shape, -1, dtype=np.int32)
            ids70[in70] = r70[in70] * W70 + c70[in70]

            for ci, m in enumerate([tile != 0, tile == 50, tile == 10]):
                sel = wids[(wids >= 0) & m]
                if sel.size:
                    counts[ci] += np.bincount(sel, minlength=len(wards))
                sel70 = ids70[(ids70 >= 0) & m]
                if sel70.size:
                    cell70_counts[ci] += np.bincount(sel70, minlength=H70 * W70)

    for i, w in enumerate(wards):
        tot = counts[0, i]
        w['builtPct'] = round(100.0 * float(counts[1, i]) / float(tot), 1)
        w['treePct'] = round(100.0 * float(counts[2, i]) / float(tot), 1)

    c70_tot = np.maximum(1, cell70_counts[0])
    built70_u8 = np.where((wmask70.flatten() >= 0) & (cell70_counts[0] > 0),
                          np.clip(np.rint(100.0 * cell70_counts[1] / c70_tot), 0, 100), 255).astype(np.uint8)
    tree70_u8 = np.where((wmask70.flatten() >= 0) & (cell70_counts[0] > 0),
                         np.clip(np.rint(100.0 * cell70_counts[2] / c70_tot), 0, 100), 255).astype(np.uint8)

    sub_e = prep.EAST[ix]
    sub_n = prep.NORTH[iy]
    gcol = np.floor((sub_e - xmin) / cell_m).astype(np.int32)
    grow = np.floor((ymax - sub_n) / (span_y / gy_n)).astype(np.int32)
    gcol_2d = np.broadcast_to(gcol[None, :], (H70, W70))
    grow_2d = np.broadcast_to(grow[:, None], (H70, W70))
    in_coarse = (gcol_2d >= 0) & (gcol_2d < gx_n) & (grow_2d >= 0) & (grow_2d < gy_n) & (wmask70 >= 0)
    flat_cell = np.where(in_coarse, grow_2d * gx_n + gcol_2d, -1)

    packed={}
    def compute_phase(passes,phase):
        ward_temps=[[] for _ in wards]
        dates=[[] for _ in wards]
        grid_obs=np.zeros(gx_n*gy_n)
        grid_bits=np.zeros(gx_n*gy_n,dtype=np.uint8)
        bits=np.zeros((H70,W70),dtype=np.uint8)
        warmer=np.zeros_like(bits)
        obs=np.zeros((H70,W70))
        if len(passes)>8:
            raise ValueError('Version the validity bitmask before adding orbits')
        ward_anoms = [[] for _ in wards]
        grid_sum = np.zeros(gx_n * gy_n, dtype=float)
        grid_cnt = np.zeros(gx_n * gy_n, dtype=np.int32)
        p70_sum = np.zeros((H70, W70), dtype=float)
        p70_cnt = np.zeros((H70, W70), dtype=np.int32)
        meta = []
        for slot,(folder,orb) in enumerate(passes):
            grid, dt_ist = _load_orbit_sub(folder, orb, iy, ix)
            valid_city = np.isfinite(grid) & (wmask70 >= 0)
            city_mean = float(grid[valid_city].mean())
            anom = grid - city_mean
            cov = float(valid_city.sum()) / float((wmask70 >= 0).sum())
            wx = _interp_weather(era_by_hour, dt_ist)
            meta.append({
                'orbit': orb,
                'ist': dt_ist.strftime('%Y-%m-%d %H:%M IST'),
                'hour': dt_ist.hour + dt_ist.minute / 60.0,
                'cityMean': round(city_mean, 2),
                'coverage': round(cov, 3),
                'weather': wx,
            })
            for i in range(len(wards)):
                m = (wmask70 == i)
                vals = anom[m]
                fin = vals[np.isfinite(vals)]
                if fin.size * 2 >= m.sum():
                    ward_anoms[i].append(float(fin.mean()))
                    ward_temps[i].append(float(fin.mean()+city_mean))
                    dates[i].append(meta[-1]['ist'])
            # Native 70m accumulator
            ok70 = valid_city
            p70_sum[ok70] += anom[ok70]
            p70_cnt[ok70] += 1
            bits[ok70] |= 1<<slot
            warmer[ok70 & (anom>0)] += 1
            obs[ok70]+=grid[ok70]
            # Coarse 274m heatmap accumulator
            ok = in_coarse & np.isfinite(anom)
            cids = flat_cell[ok]
            avals = anom[ok]
            csum = np.bincount(cids, weights=avals, minlength=gx_n * gy_n)
            ccnt = np.bincount(cids, minlength=gx_n * gy_n)
            has = ccnt > 0
            grid_sum[has] += csum[has] / ccnt[has]
            grid_cnt[has] += 1
            grid_obs[has]+=csum[has]/ccnt[has]+city_mean
            grid_bits[has]|=1<<slot

        coarse_anom = np.where(grid_cnt > 0, np.round((grid_sum / np.maximum(1, grid_cnt)) * 10), np.nan)
        def encode_mean(sums):
            means=np.rint(100*sums/np.maximum(1,p70_cnt))
            if np.any(np.abs(means)>32767):
                raise ValueError('Temperature outside signed centidegree range')
            return _b64(np.where(p70_cnt>0,means,-32768).astype('<i2'))
        packed[phase+'Anom100B64']=encode_mean(p70_sum)
        packed[phase+'Temp100B64']=encode_mean(obs)
        packed[phase+'MaskB64']=_b64(bits)
        if phase=='night':
            packed['warmNightsB64']=_b64(warmer)
        for i,w in enumerate(wards):
            w[phase+'Temp']=round(float(np.mean(ward_temps[i])),2) if dates[i] else None
            w[phase+'Dates']=dates[i]
        grid_meta={
            phase+'Temp':[round(float(n/k),2) if k else None for n,k in zip(grid_obs,grid_cnt)],
            phase+'Mask':grid_bits.tolist()
        }
        return (
            [round(float(np.mean(v)), 2) if v else None for v in ward_anoms],
            [len(v) for v in ward_anoms],
            coarse_anom,
            grid_meta,
            meta,
        )

    day_anom, day_cnt, day_grid10, day_grid, day_meta = compute_phase(DAY_PASSES,'day')
    night_anom, night_cnt, night_grid10, night_grid, night_meta = compute_phase(NIGHT_PASSES,'night')

    day_ref_c = round(float(np.mean([m['cityMean'] for m in day_meta])), 2)
    night_ref_c = round(float(np.mean([m['cityMean'] for m in night_meta])), 2)
    for m in day_meta + night_meta:
        del m['hour']

    dens_vals = np.array([w['density'] for w in wards], dtype=float)
    child_vals = np.array([w['childPct'] for w in wards], dtype=float)
    d_p05, d_p95 = np.percentile(dens_vals, [5, 95])
    c_min, c_max = child_vals.min(), child_vals.max()

    def clamp(v, lo, hi):
        return max(lo, min(hi, v))

    for i, w in enumerate(wards):
        w['dayAnom'] = day_anom[i]
        w['dayPasses'] = day_cnt[i]
        w['nightAnom'] = night_anom[i]
        w['nightPasses'] = night_cnt[i]
        if day_anom[i] is not None and night_anom[i] is not None:
            t_pts = clamp((night_anom[i] + 0.5) / 2.6, 0.0, 1.0) * 25.0 + clamp((day_anom[i] + 0.5) / 2.6, 0.0, 1.0) * 20.0
            e_pts = clamp((w['builtPct'] / 100.0) * 18.0 + (1.0 - min(w['treePct'], 30.0) / 30.0) * 12.0, 0.0, 30.0)
            p_pts = clamp((w['density'] - d_p05) / max(1.0, d_p95 - d_p05), 0.0, 1.0) * 15.0 + \
                    clamp((w['childPct'] - c_min) / max(0.1, c_max - c_min), 0.0, 1.0) * 10.0
            score = round(t_pts + e_pts + p_pts)
            w['riskComponents']={'thermal':round(t_pts,2),'environment':round(e_pts,2),'population':round(p_pts,2)}
            w['riskScore'] = score
            w['riskTier'] = 'High' if score >= 65 else ('Moderate' if score >= 45 else 'Low')
        else:
            w['riskScore'] = None
            w['riskTier'] = None

    valid_w = [w for w in wards if w['dayAnom'] is not None and w['nightAnom'] is not None]
    night_arr = np.array([w['nightAnom'] for w in valid_w])
    day_arr = np.array([w['dayAnom'] for w in valid_w])
    built_arr = np.array([w['builtPct'] for w in valid_w])
    tree_arr = np.array([w['treePct'] for w in valid_w])
    dens_arr = np.array([w['density'] for w in valid_w])

    correlations = {
        'nightBuilt': _pearson(night_arr, built_arr),
        'nightTree': _pearson(night_arr, tree_arr),
        'nightDensity': _pearson(night_arr, dens_arr),
        'dayBuilt': _pearson(day_arr, built_arr),
        'dayTree': _pearson(day_arr, tree_arr),
        'dayDensity': _pearson(day_arr, dens_arr),
    }

    def wx_summary(meta_list):
        ws = [m['weather'] for m in meta_list if m.get('weather')]
        return {
            'airTempMean': round(float(np.mean([x['airTemp'] for x in ws])), 1),
            'airTempMax': round(float(np.max([x['airTemp'] for x in ws])), 1),
            'airTempMin': round(float(np.min([x['airTemp'] for x in ws])), 1),
            'rhMean': round(float(np.mean([x['rh'] for x in ws]))),
            'solarMean': round(float(np.mean([x['solarWm2'] for x in ws]))),
            'windMean': round(float(np.mean([x['windKmh'] for x in ws])), 1),
        }

    city_payload = {
        'viewBox': [0, 0, int(svg_w), svg_h],
        'pad': pad,
        'wardCount': len(wards),
        'totalAreaKm2': round(sum(w['areaKm2'] for w in wards), 2),
        'totalPop': sum(w['pop'] for w in wards),
        'dayRefC': day_ref_c,
        'nightRefC': night_ref_c,
        'weather': {'day': wx_summary(day_meta), 'night': wx_summary(night_meta)},
        'passes': {'day': day_meta, 'night': night_meta},
        'correlations': correlations,
        'heatmap': {
            **day_grid, **night_grid,
            'nx': gx_n,
            'ny': gy_n,
            'cellM': round(cell_m, 1),
            'wardIdx': [int(v) for v in wmask_grid.flatten().tolist()],
            'dayAnom10': [None if np.isnan(v) else int(v) for v in day_grid10.tolist()],
            'nightAnom10': [None if np.isnan(v) else int(v) for v in night_grid10.tolist()],
        },
        'wards': wards,
    }

    ward_u8 = np.where(wmask70.flatten() >= 0, wmask70.flatten() + 1, 0).astype(np.uint8)
    raster_payload = {
        'w': W70,
        'h': H70,
        'cellM': 70,
        'fitErrM': fit_err_m, 'projection': affine_coef.tolist(),
        'lat0': round(float(affine_coef[0, 0]), 8),
        'dLatRow': round(float(affine_coef[1, 0]), 10),
        'dLatCol': round(float(affine_coef[2, 0]), 10),
        'lon0': round(float(affine_coef[0, 1]), 8),
        'dLonRow': round(float(affine_coef[1, 1]), 10),
        'dLonCol': round(float(affine_coef[2, 1]), 10),
        'wardMaskB64': _b64(ward_u8),
        **packed,
        'builtPctB64': _b64(built70_u8),
        'treePctB64': _b64(tree70_u8),
    }
    return city_payload, raster_payload


if __name__ == '__main__':
    city_payload, raster_payload = build()
    out_city = '// NASA ECOSTRESS V002 (2025-2026), ESA WorldCover 2021, Census 2011, ERA5 & DataMeet BBMP 198 wards\nconst cityData=' + \
               json.dumps(city_payload, separators=(',', ':'), allow_nan=False) + \
               '\nif(typeof module!=="undefined")module.exports=cityData\n'
    out_ras = '// Native 70 m ECOSTRESS & ESA WorldCover (10 m -> 70 m) packed layers for Leaflet ward heatmaps\nconst cityRasters=' + \
              json.dumps(raster_payload, separators=(',', ':'), allow_nan=False) + \
              '\nif(typeof module!=="undefined")module.exports=cityRasters\n'
    for filename,content in [('city-data.js',out_city),('city-rasters.js',out_ras)]:
        target=ROOT/'data'/filename
        stage=target.with_suffix('.js.tmp')
        stage.write_text(content,encoding='utf8')
        stage.replace(target)
    print(f"Wrote city-data.js ({len(out_city)/1024:.1f} KB) + city-rasters.js ({len(out_ras)/1024:.1f} KB) | 70m grid={raster_payload['w']}x{raster_payload['h']} | projection residual={raster_payload['fitErrM']}m")
