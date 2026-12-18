const test=require('node:test')
const assert=require('node:assert/strict')
const sim=require('../src/ward_sim.js')
const {simulateInterventions}=require('../src/cooling.js')
const square=(x,y,w,h=w)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]]
test('R5 buffered ward 25 keeps all neighbouring collision geometry',()=>{
  const w=require('../data/wards/w025.js')
  assert.ok(w.buildings.length>28000)
  assert.ok(w.boundary.length&&w.buildings[0].id&&w.roads[0].id)
})
test('R4 crossing roof conserves available and unobserved area, even with courtyard and duplicate selection',()=>{
  const item={a:[80,50],roof:{id:'a',coords:square(10,0,300,100),area:29900,holes:[square(45,45,10)]}}
  const s=simulateInterventions({items:[item,item],lookup:(x,y)=>x<300?{id:Math.floor(x/100),temp:35}:null})
  assert.equal(s.cells.size,3)
  assert.equal(s.cells.get(0).roofArea,8900)
  assert.equal(s.cells.get(1).drop,12)
  assert.equal(s.excludedRoofArea,1000)
  assert.equal(s.contributions[1].roofArea,0)
})
const geom={lat0:13,lon0:77,sx:100000,sy:100000,ward:1,boundary:[[square(-100,-100,500)]],buildings:[],roads:[]}
const pixel=(x,y)=>({lon:77+x/1e5,lat:13-y/1e5,id:x+'-'+y,dayTemp:30,nightTemp:20,dayAnom:-.3,nightAnom:-.2})
test('R3 • partial observations cannot inherit a numerical score even with a rated parent ward',()=>{
  const complete={...pixel(0,0),built:75,tree:12}
  const ward={riskScore:82,riskTier:'High'}
  assert.equal(sim.prepareWardIndex(geom,[complete],ward).cells[0].riskScore,82)
  for(const field of ['dayTemp','nightTemp','dayAnom','nightAnom','built','tree']){
    const cell=sim.prepareWardIndex(geom,[{...complete,[field]:null}],ward).cells[0]
    assert.equal(cell.riskScore,null)
    assert.equal(cell.riskTier,null)
  }
})
test('R1 R4 ward pixel gaps, missing counts and signed anomalies are preserved',()=>{
  const idx=sim.prepareWardIndex(geom,[pixel(0,0),pixel(140,0)])
  assert.equal(idx.lookup(60,0),null)
  assert.equal(idx.lookup(0,0,'DAY',true).delta,-.3)
  assert.equal(idx.lookup(0,0).warmNights,null)
  assert.equal(idx.lookup(0,0).riskScore,null)
  assert.equal(sim.tryPlaceSegment(idx,[20000,20000],[20010,20000]).ok,false)
})
test('R4 R5 ward 85 observed large roof is allocated across the real raster',()=>{
  const city=require('../src/city')
  const idx=sim.prepareWardIndex(require('../data/wards/w085'),city.wardPixels(85),city.byWard(85))
  const b=idx.buildings.reduce((p,q)=>p.area>q.area?p:q)
  assert.ok(b.area>52000)
  const placement=sim.tryPlaceRoof(idx,...b.center)
  assert.ok(placement.ok)
  const result=sim.simulateWard(idx,[placement.item])
  assert.ok(result.cells.size>10&&result.peakDrop<=12)
  assert.ok(Math.abs(result.simulatedRoofArea+result.excludedRoofArea-b.area)<1e-5)
})
test('R5 pavement needs road evidence and corridor needs a mapped path',()=>{
  const idx=sim.prepareWardIndex(geom,[pixel(0,0)])
  assert.equal(sim.tryPlaceSegment(idx,[0,0],[10,0],[],true).ok,false)
  assert.equal(sim.tryPlaceSegment(idx,[0,0],[10,0]).ok,false)
  const s=require('../src/shade')
  const pavement={a:[0,0],b:[20,0],pavement:true}
  assert.ok(s.conflict(pavement,[{coords:square(2,2,2)}],[]))
  assert.ok(s.clashes(pavement,{a:[0,4.6],b:[20,4.6],pavement:true}))
})
test('R4 mapped walkway coverage counts overlapping path segments once and includes trees',()=>{
  const {shade}=require('../src/shade')
  const road={walk:true,pts:[[-5,0],[5,0]]}
  const tree={a:[0,1.75]}
  const sh=shade([tree],false,true,[road,road])
  assert.ok(sh.shadedLength>=2&&sh.shadedLength<=2.5)
  assert.equal(shade([tree],false,true,[]).shadedLength,0)
})
test('R4 no sunlight means no direct solar roof response or avoided watts',()=>{
  const idx=sim.prepareWardIndex({...geom,buildings:[{a:100,c:square(0,0,10)}]},[pixel(0,0)])
  const roof=sim.tryPlaceRoof(idx,5,5).item
  const dark=sim.simulateWard(idx,[roof],{irradiance:0})
  assert.equal(dark.watts,0)
  assert.equal(dark.peakDrop,0)
  assert.equal(sim.simulateWard(idx,[roof],{irradiance:500}).watts,15000)
})
