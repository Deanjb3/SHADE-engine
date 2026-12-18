const {test}=require('node:test')
const assert=require('node:assert/strict')
const {sunStudy}=require('../src/sensitivity')
const tree={a:[0,0]}
const block={coords:[[-4,3],[4,3],[4,12],[-4,12],[-4,3]],height:12}
test('R4 known building blocks new shade at identical sun angle, open site retains it',()=>{
  const a=sunStudy([tree],[],false), b=sunStudy([tree],[block],false)
  assert.ok(a[1].added>0)
  assert.equal(b[1].added,0)
  assert.equal(b[1].existing,a[1].added)
  assert.equal(a.length,3)
})
test('R4 failed establishment leaves structures but removes trees, unknown heights are explicit',()=>{
  const a=sunStudy([tree],[{...block,height:null}],true)
  assert.equal(a[1].unknown,1)
  assert.equal(a[1].noTrees,0)
  assert.ok(a[1].added>sunStudy([tree],[],false)[1].added)
  assert.ok(sunStudy([{a:[0,0],b:[10,0]}],[],false)[1].noTrees>0)
})
