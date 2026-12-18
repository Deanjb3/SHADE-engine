const test = require('node:test')
const assert = require('node:assert/strict')
const thermal = require('../src/thermal.js')
test('R1 R4 • repeat what-if crosses only the relevant nightly threshold and preserves observations',()=>{
  const cell=thermal.at(-550,550,'NIGHT')
  assert.equal(thermal.warmCount(cell,.03),7)
  assert.equal(thermal.warmCount(cell,.2),6)
  assert.equal(cell.warmNights,7)
  assert.equal(thermal.warmCount(thermal.cellsFor('NIGHT').find(c=>c.temp===null),.2),null)
})

test('R1 • grid cells preserve the reviewed matched pass dates and local reference',()=>{
  const night=thermal.at(-202,122,'NIGHT')
  assert.equal(night.passes,7)
  assert.ok(Math.abs(night.temp-night.delta-24.51)<.02)
  const day=thermal.details(-202,122,'DAY')
  assert.deepEqual(day.map(r=>r.orbit),['37897','37958'])
  assert.ok(day.every(r=>r.total>0&&r.valid<=r.total))
  assert.equal(thermal.at(1000,0,'DAY'),null)
})

test('R1 R2 • incomplete contrasts stay unknown, ESA land cover remains comparable',()=>{
  let count=0
  for(let i=0;i<320;i++){
    const c=thermal.at(i%20*100-1000,Math.floor(i/20)*100-800,'NIGHT')
    if(c.passes<7){
      assert.equal(c.temp,null)
      assert.equal(c.delta,null)
    }else count++
    assert.ok(Number.isFinite(c.built)&&Number.isFinite(c.trees))
    assert.ok(c.built>=0&&c.trees>=0&&c.built+c.trees<=100.01)
  }
  assert.equal(count,303)
})

test('R1 • the map identifies incomplete cells and native scale',()=>{
  assert.match(thermal.legend('DAY'),/70 m/)
  assert.match(thermal.legend('DAY'),/284/)
  assert.match(thermal.legend('NIGHT'),/303/)
})

test('R1 • repeated night heat counts matched local anomalies, not cooling rates',()=>{
  assert.equal(thermal.at(-202,122,'NIGHT').warmNights,5)
  assert.equal(thermal.at(-202,122,'DAY').warmNights,null)
})

test('R4 • tiny simulated changes cannot jump an entire colour band',()=>{
  assert.equal(thermal.tint(0),'#f8f1ac')
  assert.equal(thermal.tint(-1.3),'#1344b3')
  assert.equal(thermal.tint(.125),'#fcd781')
})

test('R2 R3 • 100 m land-use drivers show built warming, tree cooling, and composite risk stays null when incomplete',()=>{
  const d=thermal.drivers('NIGHT')
  assert.equal(d.count,303)
  assert.ok(d.builtR>0.2&&d.treesR<-0.2)
  assert.ok(d.builtGap>0&&d.treeCooling>0)
  const top=thermal.hotspots('NIGHT',5)
  assert.equal(top.length,5)
  assert.ok(top[0].riskScore>=top[1].riskScore&&top[0].riskTier==='High')
  const outside=thermal.cellsFor('NIGHT').filter(c=>c.ward===null)
  assert.equal(outside.length,30)
  assert.ok(outside.every(c=>c.density===null&&c.childPct===null&&c.riskScore===null))
})
