const test=require('node:test')
const assert=require('node:assert/strict')
const {shade,conflict}=require('../src/shade.js')
const corridor={a:[0,0],b:[20,0]}
const tree={a:[10,0]}

test('R4 • a 3 m wide cover gives 60 m² over 20 m, overlapping covers count once',()=>{
  const result=shade([corridor,{a:[10,0],b:[30,0]}],false,true)
  assert.equal(result.area,90)
  assert.equal(shade([corridor],false,true).area,60)
  assert.equal(shade([],false,true).area,0)
})

test('R4 • growth increases shade, a tree inside cover adds no duplicate area, night gives zero',()=>{
  assert.equal(shade([tree,corridor],false,true).area,60)
  assert.ok(shade([tree],true,true).area>shade([tree],false,true).area)
  assert.equal(shade([tree,corridor],true,false).area,0)
})

test('R4 R5 • reject building intersections along the full corridor and tree sites on roads',()=>{
  const walls=[{coords:[[9,-1],[11,-1],[11,1],[9,1],[9,-1]]}]
  assert.match(conflict(corridor,walls,[]),/building/)
  assert.match(conflict({a:[10,2]},walls,[]),/building/)
  assert.match(conflict(tree,[],[{pts:[[0,0],[20,0]],width:5}]),/road/)
  assert.equal(conflict({a:[10,10]},walls,[]),null)
})

test('R4 • covered length and projected shade on the path differ with orientation',()=>{
  const northSouth={a:[0,0],b:[0,20]}
  assert.equal(shade([corridor],false,true).shadedLength,0)
  assert.equal(shade([northSouth],false,true).shadedLength,18.5)
  assert.equal(shade([northSouth],false,false).shadedLength,0)
})

test('R4 • zero-length corridor segment does not produce NaN',()=>{
  const zero=shade([{a:[10,10],b:[10,10]}],false,true)
  assert.equal(zero.area,0)
  assert.equal(zero.shadedLength,0)
})

test('R4 R5 • clearIntervals recovers clear walkway span and alignToSun shifts E-W canopy onto walking line',()=>{
  const {clearIntervals,alignToSun,pavementCells,alignManualCorridor,clashes}=require('../src/shade.js')
  const crossRoad=[{pts:[[0,-5],[0,5]],width:6,walk:false}]
  const intervals=clearIntervals([0,0],[30,0], [], crossRoad)
  assert.equal(intervals.length,1)
  assert.ok(intervals[0][0][0]>=4&&intervals[0][1][0]===30)
  const site=alignToSun(intervals[0][0],intervals[0][1],[],crossRoad)
  assert.ok(site&&site.a[1]>0)
  const sh=shade([site],false,true)
  assert.ok(sh.shadedLength>20)
  const pav=pavementCells([{a:[0,0],b:[20,0],pavement:true}])
  assert.equal(pav.area,100)
  assert.ok(alignManualCorridor([0,0],[20,0],[],[])?.a[1]>0)
  assert.equal(clashes({a:[0,0],b:[10,0],pavement:true},{a:[5,0],b:[15,0],pavement:true}),true)
  assert.equal(clashes({a:[0,0],b:[10,0],pavement:true},{a:[5,0]}),false)
})
