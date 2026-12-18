const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const city = require('../src/city.js')
const wardSim = require('../src/ward_sim.js')

test('Citywide dataset includes all 198 BBMP wards with UTM areas, ERA5 weather, and 2025-2026 thermal passes', () => {
  const s = city.summaryStats()
  assert.equal(s.wardCount, 198)
  assert.ok(s.totalAreaKm2 > 700 && s.totalAreaKm2 < 730, `Unexpected area ${s.totalAreaKm2}`)
  assert.equal(s.totalPop, 8443675)
  assert.equal(s.dayPassCount, 8)
  assert.equal(s.nightPassCount, 8)
  assert.equal(s.high + s.mod + s.low, 198)
  assert.ok(s.high > 20)
  assert.ok(s.dayRefC > 34 && s.nightRefC < s.dayRefC)
  assert.ok(s.weather.day.airTempMean > s.weather.night.airTempMean)
  assert.ok(s.weather.day.solarMean > 0 && s.weather.night.solarMean === 0)
  assert.deepEqual(s.rasterShape, { w: 507, h: 495, cellM: 70 })
})

test('R2 • 198-ward correlation snapshot keeps its observed directions', () => {
  const c = city.summaryStats().correlations
  assert.ok(c.nightBuilt > 0.7, `nightBuilt ${c.nightBuilt}`)
  assert.ok(c.nightTree < -0.5, `nightTree ${c.nightTree}`)
  assert.ok(c.nightDensity > 0.55, `nightDensity ${c.nightDensity}`)
  assert.ok(c.dayTree < -0.5, `dayTree ${c.dayTree}`)
})

test('R4 R5 • all 198 Overture bundles exist and four sampled wards run budget and impact checks', () => {
  const dir = path.join(__dirname, '../data/wards')
  const files = fs.readdirSync(dir).filter(f => /^w\d{3}\.js$/.test(f))
  assert.equal(files.length, 198)

  for (const wno of [68, 87, 135, 150]) {
    const geom = require(`../data/wards/w${String(wno).padStart(3, '0')}.js`)
    assert.equal(geom.ward, wno)
    assert.ok(geom.buildings.length > 200, `Expected buildings in W${wno}`)
    assert.ok(geom.roads.length > 100, `Expected roads in W${wno}`)

    const idx = wardSim.prepareWardIndex(geom, city.wardPixels(wno), city.byWard(wno))
    const rec = wardSim.recommendForWard(idx, { budget: 100000, phase: 'day' })
    assert.ok(rec.spent > 0 && rec.spent <= 100000, `Budget cap violated on W${wno}: ${rec.spent}`)
    assert.ok(rec.items.length >= 2)

    const daySim = wardSim.simulateWard(idx, rec.items, { day: true })
    assert.equal(daySim.cost, rec.spent)
    assert.ok(daySim.peakDrop > 0 && daySim.peakDrop < 5)
    assert.ok(daySim.shadeArea > 0 || daySim.roofArea > 0)

    const nightSim = wardSim.simulateWard(idx, rec.items, { day: false })
    assert.equal(nightSim.peakDrop, null)
    assert.equal(nightSim.nightWhatIf, false)
    assert.equal(nightSim.watts, 0)
    assert.equal(nightSim.cost, rec.spent)

    const nightWhatIf = wardSim.simulateWard(idx, rec.items, { day: false, nightContrast: 1.0 })
    assert.equal(nightWhatIf.nightWhatIf, true)
    assert.ok(nightWhatIf.peakDrop > 0 && nightWhatIf.peakDrop <= 12)
    assert.equal(nightWhatIf.watts, 0)
  }
})

test('Shade corridors snap onto dense residential Overture streets without silent rejection', () => {
  const geom = require('../data/wards/w068.js')
  const idx = wardSim.prepareWardIndex(geom, city.wardPixels(68), city.byWard(68))
  const items = []
  let placed = 0
  for (const r of idx.roads) {
    if (!r.walk && r.coords.length >= 2) {
      const mid = r.coords[Math.floor(r.coords.length / 2)]
      const res = wardSim.tryPlaceCorridor(idx, mid[0], mid[1], items, 10)
      if (res.ok) {
        items.push(res.item)
        placed++
        if (placed >= 3) break
      }
    }
  }
  assert.ok(placed >= 3, `Expected at least 3 corridors placed on W68 roads, got ${placed}`)
})

test('Yeshwanthpur recommend + planByCounts + 2-click segment placement work on Bengaluru wards', () => {
  const geom = require('../data/wards/w068.js')
  const idx = wardSim.prepareWardIndex(geom, city.wardPixels(68), city.byWard(68))

  const rec = wardSim.recommendForWard(idx, { budget: 100000, phase: 'day', strategy: 'mixed' })
  assert.ok(rec.spent > 0 && rec.spent <= 100000)
  assert.ok(rec.items.some(i => !i.b && !i.roof), 'Expected tree in mixed plan')
  assert.ok(rec.items.some(i => i.b), 'Expected shade corridor in mixed plan')
  assert.ok(rec.items.some(i => i.roof), 'Expected cool roof in mixed plan')

  const custom = wardSim.planCountsForWard(idx, { trees: 2, corridors: 1, roofs: 2, focus: 'risk', phase: 'day' })
  assert.equal(custom.items.filter(i => !i.b && !i.roof).length, 2)
  assert.equal(custom.items.filter(i => i.b).length, 1)
  assert.equal(custom.items.filter(i => i.roof).length, 2)

  const b1 = idx.buildings.find(b => b.area >= 30)
  const rRes = wardSim.tryPlaceRoof(idx, b1.cx, b1.cy, [])
  assert.equal(rRes.ok, true)

  // Clicking on vehicular street midpoints must reject trees, roofs, and corridors (matching Yeshwanthpur)
  const road = idx.roads.find(r => !r.walk && r.coords.length >= 2)
  const p = road.coords[0], q = road.coords[1]
  const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2
  assert.equal(wardSim.tryPlaceTree(idx, mx, my, []).ok, false)
  assert.equal(wardSim.tryPlaceRoof(idx, mx, my, []).ok, false)
  assert.equal(wardSim.tryPlaceSegment(idx, p, q, [], false).ok, false)

  const sim = wardSim.simulateWard(idx, [...custom.items, rRes.item], { day: true })
  assert.ok(sim.peakDrop > 0 && sim.watts > 0)
})

test('Native 70 m ward pixels decode accurately for Leaflet heat, built-up, and tree overlays across wards', () => {
  for (const wno of [1, 68, 135, 150]) {
    const w = city.byWard(wno)
    assert.ok(w && Array.isArray(w.rings) && w.rings.length > 0 && w.bbox.length === 4)
    const pts = city.wardPixels(wno)
    assert.ok(pts.length > 50, `Expected >50 70m pixels for W${wno}, got ${pts.length}`)
    const sample = pts[Math.floor(pts.length / 2)]
    assert.ok(sample.lat > 12.8 && sample.lat < 13.2)
    assert.ok(sample.lon > 77.4 && sample.lon < 77.85)
    assert.ok(pts.some(p => p.built !== null && p.built >= 0 && p.built <= 100))
    assert.ok(pts.some(p => p.tree !== null && p.tree >= 0 && p.tree <= 100))
    assert.ok(pts.some(p => Number.isFinite(p.dayTemp) && Number.isFinite(p.nightTemp)))
  }
})

test('274 m thermal heatmap cells and Census exposure weighting behave accurately', () => {
  const { nx, ny } = city.summaryStats().heatmapShape
  assert.equal(nx, 128)
  assert.equal(ny, 125)
  const mid = city.cellAt(64, 62)
  assert.ok(mid && mid.ward, 'Center grid cell must belong to a BBMP ward')
  assert.ok(Number.isFinite(mid.dayTemp) && Number.isFinite(mid.nightTemp))
  assert.ok(city.cellAt(-1, 0) === null && city.cellAt(nx, 0) === null)

  const wLow = city.byWard(38)
  const wHigh = city.byWard(134)
  assert.ok(city.censusFactor(wHigh, 'density') > city.censusFactor(wLow, 'density'))
  assert.ok(city.cellExposure(1.0, wHigh, 'density') > city.cellExposure(1.0, wLow, 'density'))
})

test('Yeshwanthpur 7-ward pilot subset and triage filtering behave consistently', () => {
  const pilot = city.filter({ pilotOnly: true })
  assert.deepEqual(pilot.map(w => w.ward).sort((a, b) => a - b), [38, 42, 43, 44, 66, 67, 68])
  const search = city.filter({ query: 'Padarayanapura' })
  assert.equal(search.length, 1)
  assert.equal(search[0].ward, 135)
  const w68 = city.byWard(68)
  assert.ok(w68 && w68.pilot)
  for (const layer of ['night', 'day', 'exposure', 'risk', 'built', 'trees', 'density']) {
    assert.match(city.tint(w68, layer), /^#[0-9a-f]{6}$/)
  }
})

test('R1 R3 • original W44 polygon owns exactly 418 native centres with accurate coordinate transform',()=>{
  assert.equal(city.wardPixels(44).length,418)
  assert.ok(require('../data/city-rasters.js').fitErrM<.05)
})

test('R1 • observed means use matched dates and warm nights are counted from actual observations',()=>{
  for(const phase of ['day','night']){
    const passes=city.data.passes[phase]
    const ref=passes.reduce((n,p)=>n+p.cityMean,0)/passes.length
    assert.ok(Math.abs(city.data[phase+'RefC']-ref)<.01)
    for(const p of city.wardPixels(44)){
      const dates=p[phase+'Dates']
      assert.equal(dates.length,p[phase+'Count'])
      const subset=passes.filter(r=>dates.includes(r.ist))
      const mean=subset.reduce((n,p)=>n+p.cityMean,0)/subset.length
      assert.ok(Math.abs(p[phase+'Temp']-p[phase+'Anom']-mean)<.021)
      assert.equal(p.corners.length,4)
      assert.ok(p.warmNights>=0&&p.warmNights<=p.nightCount)
    }
  }
})

test('R1 • W44 native fixture, six daytime and seven nighttime samples',()=>{
  const p=city.wardPixels(44).find(c=>c.id==='r190c134')
  assert.deepEqual([p.dayCount,p.dayTemp,p.dayAnom],[6,35.37,.12])
  assert.deepEqual([p.nightCount,p.nightTemp,p.warmNights],[7,24.62,7])
  assert.ok(!p.dayDates.includes('2026-03-15 16:22 IST'))
  assert.ok(Math.abs(p.lat-13.02519045)<1e-7&&Math.abs(p.lon-77.54608255)<1e-7)
})

test('R1 R3 • all archived centres have unique owners, explicit sample support and missing values',()=>{
  const owners=new Set()
  for(const w of city.data.wards){
    for(const p of city.wardPixels(w.ward)){
      assert.ok(!owners.has(p.id))
      owners.add(p.id)
      for(const phase of ['day','night']){
        const n=p[phase+'Count']
        assert.ok(n>=0&&n<=8)
        assert.equal(Number.isFinite(p[phase+'Temp']),n>0)
        assert.equal(Number.isFinite(p[phase+'Anom']),n>0)
      }
      assert.ok(p.nightCount?p.warmNights>=0&&p.warmNights<=p.nightCount:p.warmNights===null)
    }
  }
  assert.equal(owners.size,145243)
})
