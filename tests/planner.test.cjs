const test=require('node:test')
const assert=require('node:assert/strict')
const planner=require('../src/planner')
const rates={tree:500,roof:20,path:50,pavement:20}
const site=(x)=>({a:[x,0],day:{temp:31,delta:.5},distance:5})
const base={rates,mode:'counts',enforce:true,sites:[site(0),site(20)],counts:{trees:2}}
test('R5 • a capped count request cannot lose its ceiling or ignore unpriced work',()=>{
  for(const cap of [null,NaN,Infinity,-1,1.5,'',Number.MAX_SAFE_INTEGER+1]){
    const x=planner.resolve({...base,cap})
    assert.equal(x.valid,false)
    assert.equal(x.auto.length,0)
  }
  for(const cap of [0,500,1000]){
    const x=planner.resolve({...base,cap})
    assert.equal(x.valid,true)
    assert.equal(x.spent,cap)
  }
  const manual=[site(50)]
  for(const params of [{cap:300},{cap:1000,rates:{...rates,tree:null}}]){
    const x=planner.resolve({...base,...params,manual})
    assert.equal(x.valid,false)
    assert.deepEqual(x.combined,manual)
    assert.equal(x.auto.length,0)
  }
})
test('R1 R3 R5 • no phase fallback, cold padding, double pricing or locked overrun',()=>{
  assert.equal(planner.resolve({...base,phase:'NIGHT',cap:1000}).auto.length,0)
  assert.equal(planner.resolve({...base,sites:[{...site(1),day:{delta:-1}}],cap:500}).auto.length,0)
  const a=site(0),b=site(20)
  assert.deepEqual(planner.resolve({...base,manual:[a],cap:1000}).combined,[b,a])
  assert.equal(planner.resolve({...base,locked:[a,b],cap:500}).spent,500)
  assert.equal(planner.resolve({...base,excluded:new Set([planner.key(a)]),cap:500}).auto[0].a[0],20)
})
test('R5 • selection objectives use real marginal gain, protect high exposure and round once per site',()=>{
  const high={...site(0),riskScore:95}, low={...site(20),b:[40,0],walkShade:30,riskScore:10}
  const quote=require('../src/model').roof({area:5.12,flux:854,gain:.3,rate:2,budget:10.5})
  assert.equal(quote.cost,11)
  for(const strategy of ['economy','maximum'])assert.equal(planner.resolve({...base,mode:'budget',sites:[high,low],cap:1000,strategy}).auto[0],low)
  assert.equal(planner.resolve({...base,mode:'budget',sites:[high,low],cap:1000,strategy:'equity'}).auto[0],high)
})
test('R4 R5 • portable drafts resolve real roofs, reject untrusted geometry and distinguish shared line starts',()=>{
 const roof={id:12,center:[1,4],area:50}
 const plan=[{manual:true,a:[2,3]},{a:roof.center,roof}]
 const restored=planner.unpack(JSON.parse(JSON.stringify(planner.pack(plan))),[roof])
 assert.equal(restored[1].roof,roof)
 assert.equal(restored[0].manual,true)
 assert.notEqual(planner.key({a:[0,1],b:[1,4]}),planner.key({a:[0,1],b:[1,7]}))
 for(const bad of [[{roofId:99}],[{a:[1,2],b:[999,1]}],[{a:[null,1]}],[{a:[0,0],pavement:true}]])assert.throws(()=>planner.unpack(bad,[roof]))
})
test('R3 R5 • equity scope explicitly reports unavailable high-risk evidence',()=>{
  const result=planner.resolve({...base,cap:1000,mode:'budget',strategy:'equity'})
  assert.equal(result.auto.length,0)
  assert.match(result.shortfall,/equity/i)
})
test('R5 economy finds the brute-force gain for one-category, equally priced distinct sites',()=>{
  const sites=[0,1,2,3].map((i)=>({...site(i*50),riskScore:50+i}))
  const {shade}=require('../src/shade')
  const result=planner.resolve({...base,sites,mode:'budget',strategy:'economy',cap:1000})
  const possible=Array.from({length:16},(_,mask)=>sites.filter((_,i)=>mask&(1<<i)))
  const gain=items=>shade(items,false,true).area
  assert.equal(gain(result.combined),Math.max(...possible.filter(items=>planner.cost(items,rates)<=1000).map(gain)))
})
test('R3 R5 • walkway and residential targets remain distinct and cannot be filled with an unrelated hot roof',()=>{
  const path={...site(0),walkShade:3},street={...site(20),residential:true}
  const hot={...site(40),day:{delta:4},riskScore:99,roof:{id:82,area:5}}
  const choose=focus=>planner.resolve({...base,sites:[path,street,hot],counts:{trees:1,roofs:1,focus},cap:1000})
  assert.deepEqual(choose('pedestrian').auto,[path])
  assert.deepEqual(choose('residential').auto,[street])
  assert.match(choose('pedestrian').shortfall,/roofs/)
})
