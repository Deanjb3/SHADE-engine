const test = require('node:test')
const assert = require('node:assert/strict')
const {compare, roof} = require('../src/model.js')
const data = require('../data/evidence.js')

test('R1 • matched night passes reproduce ward 44 and the 200 m pilot contrast', () => {
  const result = compare(data, 'NIGHT')
  assert.equal(result.rows.length, 7)
  assert.equal(result.temperatures[3].toFixed(2), '24.44')
  assert.equal(result.contrast.toFixed(2), '0.29')
  assert.equal(result.rows.filter(r => r.delta > 0).length, 7)
})

test('R1 • missing pilot measurements stay unknown without losing valid ward readings', () => {
  const p = compare(data,'DAY').rows[0]
  const partial = {...p, pair:[[27,0,null],p.pair[1]]}
  const result = compare({...data,passes:[partial]},'DAY')
  assert.equal(result.contrast,null)
  assert.equal(result.rows[0].delta,null)
  assert.ok(result.temperatures[3]>30)
})

test('R4 R5 • hypothetical 100 m² roof saves 25,620 W within cap, rejects overrun and clears',()=>{
  const example = {area:100,flux:854,gain:0.30,rate:200,budget:20000}
  assert.deepEqual(roof(example),{watts:25620,cost:20000,fits:true})
  assert.equal(roof({...example,budget:19999}).fits,false)
  assert.deepEqual(roof({...example,area:0}),{watts:0,cost:0,fits:true})
  assert.equal(roof({...example,rate:null}).cost,null)
})
