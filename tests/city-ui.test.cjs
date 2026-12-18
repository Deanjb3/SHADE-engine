const test=require('node:test')
const assert=require('node:assert/strict')
const ui=require('../src/city-ui.js')
test('R5 • blank, negative, fractional and unsafe caps cannot activate a ward budget',()=>{
  for(const n of ['', ' ', '-1','0.5','9007199254740992','Infinity'])assert.ok(Number.isNaN(ui.cap(n)))
  assert.equal(ui.cap('0'),0)
  assert.equal(ui.cap('100000'),100000)
})
test('R5 • reuse requires matching cap, rates, count, focus, mode, lock and exclusions',()=>{
  const settings={mode:'budget',rates:{tree:500},cap:1000,counts:{trees:1},strategy:'mixed',locked:true,excluded:[]}
  for(const change of [{cap:0},{rates:{tree:600}},{counts:{trees:3}},{strategy:'economy'},{mode:'counts'},{locked:false},{excluded:['a']}]){
    assert.notEqual(ui.signature(settings),ui.signature({...settings,...change}))
  }
  assert.equal(ui.signature(settings),ui.signature({...settings,phase:'NIGHT',grown:true}))
  assert.notEqual(ui.signature({...settings,locked:false}),ui.signature({...settings,locked:false,phase:'NIGHT'}))
})

test('R5 • restore rejects an off-map auto site and reuses trusted pool geometry',()=>{
  const pool=[{a:[1,2],id:'real'}]
  const key=s=>s.a.toString()
  assert.deepEqual(ui.recover([{a:[1,2],id:'fake'}],{key,pool}),pool)
  assert.throws(()=>ui.recover([{a:[20000,20000]}],{key,pool}),/candidate/)
  assert.throws(()=>ui.recover([...pool,...pool],{key,pool,clashes:()=>true}),/conflict/)
})
