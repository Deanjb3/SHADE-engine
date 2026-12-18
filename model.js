const average = values => values.length ? values.reduce((sum,value)=>sum+value,0)/values.length : null

// R1 • equal weight per common pass. Keep local windows separate from wards.
function compare(data, phase) {
  const rows = data.passes.filter(p=>p.phase===phase && p.coverage.every(c=>c>=0.5) && p.mean.every(Number.isFinite))
    .map(p=>{
      const valid = p.pair.every(([total,count,t])=>count/total>=0.5 && Number.isFinite(t))
      return {...p,delta:valid ? p.pair[0][2]-p.pair[1][2] : null}
    })
  const temperatures = data.wards.map((_,i)=>average(rows.map(p=>p.mean[i])))
  return {rows, temperatures, contrast:average(rows.map(r=>r.delta).filter(Number.isFinite))}
}
if(typeof module !== 'undefined') module.exports={compare}

// R4 R5 • isolated daytime solar example. An unknown rate cannot qualify a plan.
function roof({area,flux,gain,rate,budget}) {
  if (![area,flux,gain].every(x=>Number.isFinite(x)&&x>=0) || gain>1) return null
  const price = typeof module==='undefined' ? quote : require('./budget').quote
  const cost = area===0 ? 0 : price({roof:{area}},{roof:rate})
  return {watts:area*flux*gain,cost,fits:cost!==null && Number.isSafeInteger(budget) && cost<=budget}
}
if(typeof module !== 'undefined') module.exports.roof=roof
