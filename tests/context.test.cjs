const test=require('node:test')
const assert=require('node:assert/strict')
const evidence=require('../data/evidence')
const {compare}=require('../src/model')
const {analyse}=require('../src/context')
const temp=phase=>compare(evidence,phase).temperatures

test('R2 • night built share and canopy match the independent seven-ward review',()=>{
  const night=analyse(evidence.wards,temp('NIGHT'))
  assert.equal(night.built_pct.r.toFixed(2),'0.83')
  assert.deepEqual(night.built_pct.range.map(n=>n.toFixed(2)),['0.59','0.96'])
  assert.equal(night.canopy_frac.r.toFixed(2),'0.02')
  assert.equal(night.canopy_frac.values[3].toFixed(1),'16.5')
  assert.equal(analyse(evidence.wards,temp('DAY')).built_pct.r.toFixed(2),'-0.21')
})

test('R3 • hotter and denser wards stay distinct from young-child share',()=>{
  const result=analyse(evidence.wards,temp('NIGHT'))
  assert.equal(result.density.r.toFixed(2),'0.81')
  assert.equal(result.child_pct.r.toFixed(2),'-0.29')
  assert.deepEqual(result.density.aboveBoth,[43,66,68])
  assert.deepEqual(result.child_pct.aboveBoth,[43,68])
})

test('R2 R3 • missing evidence cannot become zero or change the reference cohort',()=>{
  const sample=structuredClone(evidence.wards)
  sample[0].child_pct=null
  const result=analyse(sample,temp('DAY'))
  assert.equal(result.child_pct.values[0],null)
  assert.equal(result.child_pct.r,null)
  assert.equal(result.child_pct.aboveBoth,null)
  assert.equal(result.built_pct.r.toFixed(2),'-0.21')
})
