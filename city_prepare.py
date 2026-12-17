"""Build offline Bengaluru-wide 198-ward dataset, 280 m city heatmap, native 70 m ECOSTRESS/WorldCover ward rasters, and ERA5 weather."""
import base64
import json
from pathlib import Path
from datetime import datetime, timezone, timedelta
import numpy as np
from PIL import Image, ImageDraw
import tifffile
import thermal_prepare as prep

ROOT = Path(__file__).resolve().parent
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
    return utmx, utmy


def _fit_utm_to_latlon(e0, n0):
    """Fit accurate affine UTM->(lat,lon) across BBMP extent (<1.5 m residual)."""
    pts_ll = []
    pts_rc = []
    for lon in np.linspace(77.42, 77.82, 12):
        for lat in np.linspace(12.80, 13.18, 12):
            u = prep.utm(lon, lat)
            pts_ll.append([lat, lon])
            pts_rc.append([1.0, (n0 - float(u[1])) / 70.0, (float(u[0]) - e0) / 70.0])
    A = np.array(pts_rc)
    B = np.array(pts_ll)
    coef, _, _, _ = np.linalg.lstsq(A, B, rcond=None)
    pred = A @ coef
    err_m = np.max(np.hypot((pred[:, 0] - B[:, 0]) * 110630, (pred[:, 1] - B[:, 1]) * 108478))
    return coef, round(float(err_m), 2)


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
            ll_rings = [[[round(lat, 5), round(lon, 5)] for lon, lat in ring] for ring in poly]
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

    mask70_img = Image.new('I', (W70, H70), -1)
    mask20_img = Image.new('I', (W20, H20), -1)
    maskgrid_img = Image.new('I', (gx_n, gy_n), -1)
    d70, d20, dgrid = ImageDraw.Draw(mask70_img), ImageDraw.Draw(mask20_img), ImageDraw.Draw(maskgrid_img)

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
            d70.polygon([((q[0] - e70) / 70.0, (n70 - q[1]) / 70.0) for q in outer], fill=idx)
            d20.polygon([((q[0] - lc_e0) / lc_step, (lc_n0 - q[1]) / lc_step) for q in outer], fill=idx)
            dgrid.polygon([((q[0] - xmin) / cell_m, (ymax - q[1]) / (span_y / gy_n)) for q in outer], fill=idx)
            simp = _rdp(outer[:-1], 45.0)
            if len(simp) >= 3:
                parts.append('M' + 'L'.join(to_svg(q) for q in simp) + 'Z')
            # Keep compact Leaflet [lat, lon] ring (~35 m simplified)
            ll_outer = geom_ll[idx][poly_i][0][:-1]
            idx_keep = []
            # Map simplified outer boundary indices using lightweight stride/RDP in ll space
            ll_simp = _rdp([(pt[0], pt[1]) for pt in ll_outer], 0.00025)
            ll_ring = [[round(pt[0], 5), round(pt[1], 5)] for pt in ll_simp]
            ll_rings_out.append(ll_ring)
            for lat_v, lon_v in ll_ring:
                lats_all.append(lat_v)
                lons_all.append(lon_v)
            for hole in rings[1:]:
                area_m2 -= _ring_area(hole)
                d70.polygon([((q[0] - e70) / 70.0, (n70 - q[1]) / 70.0) for q in hole], fill=-1)
                d20.polygon([((q[0] - lc_e0) / lc_step, (lc_n0 - q[1]) / lc_step) for q in hole], fill=-1)
                dgrid.polygon([((q[0] - xmin) / cell_m, (ymax - q[1]) / (span_y / gy_n)) for q in hole], fill=-1)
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

    wmask70 = np.array(mask70_img)
    wmask20 = np.array(mask20_img)
    wmask_grid = np.array(maskgrid_img)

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

    def compute_phase(passes):
        ward_anoms = [[] for _ in wards]
        grid_sum = np.zeros(gx_n * gy_n, dtype=float)
        grid_cnt = np.zeros(gx_n * gy_n, dtype=np.int32)
        p70_sum = np.zeros((H70, W70), dtype=float)
        p70_cnt = np.zeros((H70, W70), dtype=np.int32)
        meta = []
        for folder, orb in passes:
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
            # Native 70m accumulator
            ok70 = valid_city
            p70_sum[ok70] += anom[ok70]
            p70_cnt[ok70] += 1
            # Coarse 274m heatmap accumulator
            ok = in_coarse & np.isfinite(anom)
            cids = flat_cell[ok]
            avals = anom[ok]
            csum = np.bincount(cids, weights=avals, minlength=gx_n * gy_n)
            ccnt = np.bincount(cids, minlength=gx_n * gy_n)
            has = ccnt > 0
            grid_sum[has] += csum[has] / ccnt[has]
            grid_cnt[has] += 1

        coarse_anom = np.where(grid_cnt > 0, np.round((grid_sum / np.maximum(1, grid_cnt)) * 10), np.nan)
        mean70 = np.where(p70_cnt > 0, np.clip(np.rint((p70_sum / np.maximum(1, p70_cnt)) * 10), -120, 120), -128).astype(np.int8)
        return (
            [round(float(np.mean(v)), 2) if v else None for v in ward_anoms],
            [len(v) for v in ward_anoms],
            coarse_anom,
            mean70.flatten(),
            meta,
        )

    day_anom, day_cnt, day_grid10, day70_i8, day_meta = compute_phase(DAY_PASSES)
    night_anom, night_cnt, night_grid10, night70_i8, night_meta = compute_phase(NIGHT_PASSES)

    peak_day_passes = [m for m in day_meta if 11.5 <= m['hour'] <= 16.5]
    day_ref_c = round(float(np.mean([m['cityMean'] for m in (peak_day_passes or day_meta)])), 2)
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
        'fitErrM': fit_err_m,
        'lat0': round(float(affine_coef[0, 0]), 8),
        'dLatRow': round(float(affine_coef[1, 0]), 10),
        'dLatCol': round(float(affine_coef[2, 0]), 10),
        'lon0': round(float(affine_coef[0, 1]), 8),
        'dLonRow': round(float(affine_coef[1, 1]), 10),
        'dLonCol': round(float(affine_coef[2, 1]), 10),
        'wardMaskB64': _b64(ward_u8),
        'dayAnomB64': _b64(day70_i8),
        'nightAnomB64': _b64(night70_i8),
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
    (ROOT / 'city-data.js').write_text(out_city, encoding='utf8')
    (ROOT / 'city-rasters.js').write_text(out_ras, encoding='utf8')
    print(f"Wrote city-data.js ({len(out_city)/1024:.1f} KB) + city-rasters.js ({len(out_ras)/1024:.1f} KB) | 70m grid={raster_payload['w']}x{raster_payload['h']} | affine err={raster_payload['fitErrM']}m")
