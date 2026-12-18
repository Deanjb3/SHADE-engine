const {test}=require('node:test')
const assert=require('node:assert/strict')
const {recommend,quote}=require('../src/budget.js')
const rates={tree:500,path:100,roof:50}
const observed={day:{delta:.4},distance:4}
const tree={...observed,a:[0,0]}, path={...observed,a:[10,0],b:[20,0]}, roofSite={...observed,roof:{area:40,id:7}}
const batch=[tree,path,roofSite]

test('R5 • mixed round includes three distinct actions at exact cap, never overspends',()=>{
  assert.equal(recommend(batch,rates,3500,'mixed').chosen.length,3)
  assert.equal(recommend(batch,rates,3499,'mixed').spent,1500)
  assert.equal(recommend(batch,rates,499,'mixed').spent,0)
  assert.equal(quote(tree,{tree:null}),null)
  assert.equal(recommend(batch,{...rates,path:null},3500,'mixed').spent,2500)
})

test('R4 R5 • shade economy prefers more area per rupee, rejects overlapping sites and duplicate roofs',()=>{
  const twin={...observed,a:[0,0]}
  const pool=[tree,twin,path,roofSite,roofSite]
  assert.equal(recommend(pool,rates,1000,'economy').chosen[0],path)
  assert.equal(recommend(pool,rates,10000,'mixed').spent,3500)
  assert.equal(recommend(pool,rates,NaN,'mixed').chosen.length,0)
})

test('R3 R5 • pilot suggestions include mapped pedestrian segments, nearby planting and real roof IDs',()=>{
  const ways=JSON.parse(require('node:fs').readFileSync(__dirname+'/../data/streets.js','utf8').split('const ways=')[1])
  const {building}=require('../src/geometry')
  const blocks=ways.filter(w=>w.tags.building).map(w=>({...building(w),center:[0,1].map(i=>w.coords.reduce((n,p)=>n+p[i],0)/w.coords.length)}))
  const roads=ways.filter(w=>w.tags.highway).map(w=>require('../src/budget').road(w,w.coords))
  const options=require('../src/budget').candidates(blocks,roads,ways.filter(w=>w.tags.amenity==='marketplace'))
  const plan=recommend(options,{tree:2500,path:3500,roof:250},100000,'mixed')
  assert.ok(plan.chosen.some(s=>s.b&&s.route))
  assert.ok(plan.chosen.some(s=>!s.b&&!s.roof))
  assert.ok(plan.chosen.some(s=>s.roof?.id))
  assert.ok(plan.chosen.some(s=>s.riskScore>=75&&s.density>=40000))
  assert.ok(plan.chosen.every(s=>s.day.delta>0&&s.day.id!=='C225'))
  assert.ok(plan.chosen.every(s=>s.market||s.distance<=75))
  assert.ok(plan.spent<=100000)
})

test('R3 R5 • equity holds on indistinguishable sites, prioritizes declared zone when available',()=>{
  const near={...observed,a:[20,0],priority:true}
  const distant={...observed,a:[80,0]}
  assert.equal(recommend([tree,distant],rates,500,'equity').chosen.length,0)
  assert.deepEqual(recommend([tree,near,distant],rates,500,'equity').chosen,[near])
})
test('R1 R5 • repeated hot surfaces resolve equal-benefit ties without replacing measured impact',()=>{
  const hotter={...observed,a:[20,0],night:26}
  const cooler={...observed,a:[80,0],night:23}
  assert.equal(recommend([cooler,hotter],rates,500,'economy').chosen[0],hotter)
})

test('R4 R5 • maximum cooling completes the shade search before spending on roofs',()=>{
  const additional={...observed,a:[30,0]}
  const plan=recommend([tree,additional,path,roofSite],rates,3000,'maximum')
  assert.equal(plan.chosen.length,3)
  assert.equal(plan.spent,2000)
  assert.ok(!plan.chosen.some(s=>s.roof))
})

test('R3 R4 R5 • sun-aligned corridor covers east-west path when south side is clear, rejects if blocked from shading',()=>{
  const routes=[{pts:[[0,0],[20,0]],walk:true,width:5,id:1},{pts:[[50,0],[50,20]],walk:true,width:5,id:2}]
  const clearPaths=require('../src/budget').candidates([],routes).filter(s=>s.b)
  assert.deepEqual(clearPaths.map(s=>s.route),[1,2])
  const southBlocked=[{id:99,area:192,center:[10,4.8],coords:[[-5,1.6],[25,1.6],[25,8],[-5,8],[-5,1.6]]}]
  const blockedPaths=require('../src/budget').candidates(southBlocked,routes).filter(s=>s.b)
  assert.deepEqual(blockedPaths.map(s=>s.route),[2])
})

test('R1 R3 R5 • reject cool or unobserved sites and prioritize high heat over extra area',()=>{
  const options=[-.3,null,.1,.8].map((delta,i)=>({
    roof:{area:100-i*20,id:i},day:{delta},distance:10
  }))
  const plan=recommend(options,rates,5000,'mixed')
  assert.equal(plan.chosen[0].roof.id,3)
  assert.deepEqual(recommend(options.slice(0,2),rates,5000,'mixed').chosen,[])
})

test('R3 R5 • within a heat band prefer a market roof, then nearer footways and skip no activity signal',()=>{
  const roofs=[{distance:60},{distance:17},{market:42},{}].map((e,i)=>({...e,day:{delta:.61},roof:{id:i,area:100-i*5}}))
  const {chosen}=recommend(roofs,rates,30000,'mixed')
  assert.deepEqual(chosen.map(s=>s.roof.id),[2,1,0])
})


test('R3 R4 R5 • a tree near a path must reach the assumed walking strip now or by year five',()=>{
  const miss={...tree,segment:[[0,4],[10,4]],walkShade:0,futureShade:0}
  const later={...miss,a:[10,0],futureShade:4}
  assert.deepEqual(recommend([miss,later],rates,2000,'mixed').chosen,[later])
})

test('R1 R3 R5 • selection notes identify heat, proxy, horizon and incremental benefit without inventing missing nights',()=>{
  const {explain}=require('../src/budget')
  const note=explain({...tree,day:{id:'C123',temp:34.4,delta:.52},route:72,walkShade:0,futureShade:4},5,'mixed',false)
  for(const part of ['C123','+0.52','night incomplete','72','year 5','5 m²'])assert.ok(note.includes(part),note)
})

test('R5 • clustered site markers stay visible around the edges of the comparison map',()=>{
  const {pinPosition}=require('../src/budget')
  const occupied=[]
  for(let i=0;i<7;i++){
    const p=pinPosition([270,55],occupied,420,360)
    assert.ok(p[0]>=15&&p[0]<=405&&p[1]>=65&&p[1]<=300)
    assert.ok(occupied.every(q=>Math.hypot(p[0]-q[0],p[1]-q[1])>=28))
    occupied.push(p)
  }
})

test('R1 R3 R5 • recurring night heat breaks priority ties before shade area without treating missing as cool',()=>{
  const cool={...observed,a:[20,0],night:24,nightDelta:-.1,warmNights:2}
  const hot={...observed,a:[40,0],night:25,nightDelta:.5,warmNights:6}
  for(const strategy of ['mixed','economy','maximum','equity']){
    const options=[{...cool,priority:true},{...hot,priority:true}]
    const plan=recommend(options,rates,500,strategy)
    assert.equal(plan.chosen[0],options[1])
    assert.ok(plan.spent<=500)
  }
})

test('R3 R5 • roofs within 75 m of a long walking segment end are retained and finite night wins ties regardless of order',()=>{
  const longRoute=[{pts:[[-250,120],[-110,120]],walk:true,width:5,id:9}]
  const nearEnd={id:901,coords:[[-105,125],[-95,125],[-95,135],[-105,135],[-105,125]],area:100,center:[-100,130]}
  const roofs=require('../src/budget').candidates([nearEnd],longRoute,[]).filter(s=>s.roof)
  assert.equal(roofs.length,1)
  assert.ok(Math.abs(roofs[0].distance-Math.hypot(10,10))<1e-6)
  const missing={...observed,a:[20,0]}
  const known={...observed,a:[40,0],night:24}
  assert.equal(recommend([missing,known],rates,500,'economy').chosen[0],known)
  assert.equal(recommend([known,missing],rates,500,'economy').chosen[0],known)
})

test('R3 R5 • planByCounts selects requested mix prioritizing high-risk sites without clashes',()=>{
  const {planByCounts}=require('../src/budget')
  const a={...observed,a:[0,0],riskScore:85,nightDelta:.5,warmNights:7}
  const b={...observed,a:[20,0],b:[40,0],walkShade:20,riskScore:70,nightDelta:.3,warmNights:5}
  const c={...observed,a:[80,0],roof:{area:120,id:5},riskScore:80,nightDelta:.4,warmNights:6}
  const plan=planByCounts([a,b,c],{trees:1,corridors:1,roofs:1,focus:'risk'})
  assert.deepEqual(plan.counts,{tree:1,path:1,roof:1})
  assert.equal(plan.chosen.length,3)
  assert.equal(quote({a:[0,0],b:[20,0],pavement:true},{pavement:400}),40000)

  const blue={...observed,a:[10,0],day:{id:'C265',temp:33.4,delta:-0.49},nightDelta:0.68,warmNights:7,riskScore:85,density:47211}
  const hot={...observed,a:[30,0],day:{id:'C304',temp:33.96,delta:0.07},nightDelta:0.68,warmNights:7,riskScore:85,density:47211}
  assert.equal(planByCounts([blue,hot],{trees:1,focus:'risk',phase:'DAY'}).chosen[0],hot)
  assert.equal(planByCounts([blue,hot],{trees:1,focus:'risk',phase:'NIGHT'}).chosen[0],blue)
})
