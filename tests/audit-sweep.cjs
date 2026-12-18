// R1–R5 • offline integration check with actual ward-level metadata
const assert = require('node:assert/strict')
const city = require('../src/city')
const ws = require('../src/ward_sim')
const {clashes} = require('../src/shade')
const results = {wards:0,plans:0,sites:0,empty:0,cells:0}
const failures = []
const partialOnly=process.argv.includes('--partial')
for(let n=1;n<=198;n++){
  const path = require.resolve('../data/wards/w'+String(n).padStart(3,'0')+'.js')
  const data = require(path)
  delete require.cache[path]
  const pixels = city.wardPixels(n)
  const partial=p=>![p.dayTemp,p.nightTemp,p.dayAnom,p.nightAnom,p.tree,p.built].every(Number.isFinite)
  if(partialOnly&&!pixels.some(partial))continue
  const idx = ws.prepareWardIndex(data,pixels,city.byWard(n))
  for(const c of idx.cells)if(partial(c))assert.equal(c.riskScore,null)
  assert.equal(data.ward,n)
  results.wards++
  results.cells += pixels.length
  for (const phase of ['day','night']) {
    try {
      const plan=ws.recommendForWard(idx,{budget:100000,phase})
      const sim=ws.simulateWard(idx,plan.items,{day:phase==='day',nightContrast:1})
      results.plans++
      results.sites+=plan.items.length
      if (!plan.items.length) {
        results.empty++
        console.log('No eligible portfolio',n,phase,idx.poolStats)
        assert.equal(ws.buildWardPool(idx,false,phase.toUpperCase()).filter(s=>ws.itemCost(s)<=100000&&require('../src/budget').exposureTier(s)>0).length,0)
      }
      assert.equal(sim.cost,plan.spent)
      assert.ok(plan.spent<=100000)
      assert.equal(sim.contributions.length,plan.items.length)
      for(const key of ['watts','roofArea','pavementArea','shadeArea']){
        const combined=[...sim.cells.values()].reduce((n,c)=>n+c[key==='shadeArea'?'area':key],0)
        const allocated=sim.contributions.reduce((n,c)=>n+c[key],0)
        assert.ok(Math.abs(combined-allocated)<.00001,key+' failed to reconcile')
      }
      if(phase==='night') assert.equal(sim.watts,0)
      for(const c of sim.cells.values()){
        assert.ok(Number.isFinite(c.before)&&c.drop>=0&&c.drop<=(phase==='day'?15:1)+1e-6)
        assert.ok(c.area+c.pavementArea+c.roofArea<=c.support+1e-6)
      }
      plan.items.forEach((s,i)=>{
        const pos=s.mid||(s.b?s.a.map((v,j)=>(v+s.b[j])/2):s.a)
        const cell=idx.lookup(...pos,phase.toUpperCase())
        assert.ok(cell?.realDelta>0,'missing or cool '+JSON.stringify([pos,cell?.realDelta,s.roof?.id]))
        assert.ok(!plan.items.slice(0,i).some(o=>clashes(s,o)),'overlap')
        if(s.roof) assert.ok(idx.validRoof(s.roof),'invalid roof')
        else assert.equal(require('../src/shade').conflict(s,idx.buildings,idx.roads),null)
      })
    } catch(error) {failures.push([n,phase,error.message]); if(failures.length<6)console.error(failures.at(-1))}
  }
  if(n%25===0)console.log(results)
}
console.log(results)
assert.deepEqual(failures,[])
assert.equal(results.plans,partialOnly?results.wards*2:396)
assert.ok(results.sites>0)
