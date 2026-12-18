// R4 • Research-calibrated cooling sensitivity across ground shade, cool pavements & cool roofs.
// Citations (surface temperature contrasts in °C):
// - Trees (15.0°C): Vailshery et al. 2013, Bengaluru (road surfaces up to 27.5°C cooler under tree shade; ~5.6°C air).
// - Shade corridors (13.0°C): Urban shade sail / EPA hardscape studies (11–25°C surface drop; 6–9°C UTCI comfort drop).
// - Cool roofs (12.0°C): Bengaluru & Indian high-SRI cool roof trials (10–14°C Bengaluru / 13–15°C Hyderabad roof surface; 2–4°C indoor).
// - Cool pavements (9.0°C): High-albedo asphalt coating field trials (5–15°C asphalt drop; 1–3°C local air drop).
const RESEARCH_COOLING={
  tree:{
    surface:15.0,
    label:'Up to 27.5°C road / 5.6°C air (Bengaluru)',
    nightNote:'Nighttime cooling unverified locally; canopy can slow cooling under still skies.',
    source:'Vailshery et al. (2013), Bengaluru',
    url:'https://www.sciencedirect.com/science/article/abs/pii/S1618866713000289'
  },
  corridor:{
    surface:13.0,
    label:'11–25°C surface; 6–9°C pedestrian comfort',
    nightNote:'Nighttime effect uncertain; shade structures can trap radiant heat after sunset.',
    source:'50 Grades of Shade (AMS, 2021)',
    url:'https://journals.ametsoc.org/view/journals/bams/102/9/BAMS-D-20-0193.1.xml'
  },
  roof:{
    surface:12.0,
    label:'12.3°C ext. roof / 2.1°C indoor (Hyderabad); 9.5°C (Nagpur)',
    nightNote:'Reduces daytime heat storage; Bengaluru nighttime LST drop unverified.',
    source:'Garg et al. (2015), Hyderabad & Nagpur',
    url:'https://www.sciencedirect.com/science/article/pii/S0378778815300724'
  },
  pavement:{
    surface:9.0,
    label:'Experimental: lowers asphalt, can raise daytime pedestrian heat load',
    nightNote:'Phoenix study saw ~0.28°C lower night air but higher daytime radiant exposure.',
    source:'City of Phoenix / ASU Cool Pavement Study',
    url:'https://www.phoenix.gov/administration/departments/streets/initiatives/pavement-maintenance/cool-pavement-program.html'
  }
}

// R4. Evaluate each observed cell once. Roof intersection is continuous;
// ground exposure uses the union of 0.5 m grid samples outside buildings.
function simulateInterventions({items=[],grown=false,day=true,scale=1,nightContrast=0,irradiance=854,gain=.3,cellArea=10000,lookup,
  buildings=[],roads,roofCells,groundSamples,groundContrast,roofContrast,buildingAt}={}){
  const geo=typeof module==='undefined'?{shade,pavementCells,polygonContains,samplePolygon}:require('./shade.js')
  const union=typeof module==='undefined'?roofUnion:require('./geometry.js').roofUnion
  if(!Number.isFinite(irradiance)||irradiance<0||!Number.isFinite(gain)||gain<0||gain>1)throw new RangeError('Check solar irradiance and reflectivity gain.')
  if(!irradiance)scale=0
  if(!gain||!irradiance)roofContrast=0
  const shadeItems=items.filter(s=>!s.roof&&!s.pavement)
  const pavementItems=items.filter(s=>s.pavement)
  const allShade=geo.shade(shadeItems,grown,true,roads)
  const pav=geo.pavementCells(pavementItems)
  const cells=new Map(),seen=new Set(),assigned=new Map()
  const contributions=items.map(()=>({shadeArea:0,pavementArea:0,roofArea:0,watts:0,excludedArea:0,peakDrop:0,cellIds:[],weights:new Map()}))
  let excluded=0,excludedRoofArea=0,blockedArea=0
  const active=day||(Number.isFinite(nightContrast)&&nightContrast>0)
  function rowFor(observed){
    if(!cells.has(observed.id))cells.set(observed.id,{id:observed.id,before:observed.temp,area:0,roofArea:0,pavementArea:0,watts:0,
      weightedCooling:0,riskTier:observed.riskTier??null,x:observed.x,y:observed.y,support:observed.support||cellArea})
    return cells.get(observed.id)
  }
  function record(c,row,weight){
    c.weights.set(row.id,(c.weights.get(row.id)||0)+weight)
    row.weightedCooling+=weight
  }
  function gridCells(b){
    const xs=b.coords.map(p=>p[0]),ys=b.coords.map(p=>p[1]),step=Math.sqrt(cellArea)
    const out=[],maxX=Math.max(...xs),maxY=Math.max(...ys)
    for(let x=Math.floor(Math.min(...xs)/step)*step;x<maxX;x+=step)
      for(let y=Math.floor(Math.min(...ys)/step)*step;y<maxY;y+=step){
        const obs=lookup(x+step/2,y+step/2)
        if(obs)out.push({...obs,polygon:[[x,y],[x+step,y],[x+step,y+step],[x,y+step]]})
      }
    return out
  }
  const roofs=items.filter(s=>s.roof?.coords).map(s=>s.roof)
  if(active)items.forEach((item,i)=>{
    const b=item.roof
    if(!b||seen.has(b.id??b)||!(b.area>0))return
    seen.add(b.id??b)
    const c=contributions[i]
    const targets=b.coords?(roofCells||gridCells)(b):[lookup(...item.a)]
    let unallocated=b.area
    for(const obs of targets){
      if(!Number.isFinite(obs?.temp))continue
      let area=b.area
      if(b.coords){
        const allocation=assigned.get(obs.id)||{roofs:[],area:0}
        allocation.roofs.push(b)
        const next=union(allocation.roofs,obs.polygon)
        area=Math.max(0,next-allocation.area)
        allocation.area=next
        assigned.set(obs.id,allocation)
      }else if(area>cellArea)continue
      if(area<1e-8)continue
      const row=rowFor(obs)
      area=Math.min(area,Math.max(0,row.support-row.roofArea))
      row.roofArea+=area
      c.roofArea+=area
      unallocated-=area
      const watts=day?area*irradiance*gain:0
      row.watts+=watts
      c.watts+=watts
      record(c,row,(day?(roofContrast??RESEARCH_COOLING.roof.surface*scale):nightContrast)*area)
    }
    c.excludedArea=Math.max(0,unallocated)
    excludedRoofArea+=c.excludedArea
  })
  const samples=new Map()
  let shadeIndex=0,pavingIndex=0
  items.forEach((item,i)=>{
    if(item.roof)return
    const keys=groundSamples??geo.samplePolygon(item.pavement?pav.rings[pavingIndex++].ring:allShade.covers[shadeIndex++].shadow)
    const contrast=groundContrast??(item.pavement?RESEARCH_COOLING.pavement:item.b?RESEARCH_COOLING.corridor:RESEARCH_COOLING.tree).surface*scale
    for(const key of keys){
      const old=samples.get(key)
      if(!old||contrast>old.contrast)samples.set(key,{i,contrast,paved:!!item.pavement})
    }
  })
  const contains=(b,p)=>geo.polygonContains(p,b.coords)&&!b.holes?.some(h=>geo.polygonContains(p,h))
  let shadeArea=0,pavementArea=0
  for(const [key,{i,contrast,paved}] of samples){
    const p=key.split(',').map(Number)
    if((buildingAt?buildingAt(...p):buildings.some(b=>contains(b,p)))||roofs.some(b=>contains(b,p))){blockedArea+=.25;continue}
    if(paved)pavementArea+=.25
    else shadeArea+=.25
    if(!active)continue
    const obs=lookup(...p),c=contributions[i]
    if(!Number.isFinite(obs?.temp)){excluded+=.25;c.excludedArea+=.25;continue}
    const row=rowFor(obs)
    const area=Math.min(.25,Math.max(0,row.support-row.roofArea-row.area-row.pavementArea))
    if(paved){row.pavementArea+=area;c.pavementArea+=area}
    else {row.area+=area;c.shadeArea+=area}
    record(c,row,(day?contrast:nightContrast)*area)
  }
  for(const row of cells.values()){
    row.drop=row.weightedCooling/row.support
    row.after=row.before-row.drop
  }
  for(const c of contributions){
    c.cellIds=[...c.weights.keys()]
    c.peakDrop=Math.max(0,...c.cellIds.map(id=>c.weights.get(id)/cells.get(id).support))
    delete c.weights
  }
  return {cells,excluded,excludedGroundArea:excluded,excludedRoofArea,blockedArea,contributions,
    covers:allShade.covers,shadeItems,pavements:pav.rings,
    shadedWalkMetres:day?allShade.shadedLength:0,
    totalShadeArea:day?shadeArea:0,totalPavementArea:day?pavementArea:0,
    footprintArea:shadeArea,footprintPavementArea:pavementArea,footprintWalkMetres:allShade.shadedLength}
}

function cooling(samples,contrast,lookup,{roofs=[],roofContrast=0,irradiance=854,gain=.3,day=true,cellArea=10000}={}){
  const {cells,excluded,excludedRoofArea}=simulateInterventions({items:[{a:[0,0]},...roofs],groundSamples:samples,groundContrast:contrast,roofContrast,lookup,day,irradiance,gain,cellArea})
  return {cells,excluded,excludedRoofArea}
}

function itemContribution(item,{grown=false,day=true,scale=1,irradiance=854,gain=.3,cellArea=10000}={}){
  const geo=typeof module==='undefined'?{shade,pavementCells}:require('./shade.js')
  if(item.roof){
    const area=item.roof.area||0
    const local=RESEARCH_COOLING.roof.surface*scale
    return {
      area,localDrop:day?local:null,watts:day?area*irradiance*gain:0,walkMetres:0,
      zoneDrop:day?(local*area)/cellArea:null
    }
  }
  if(item.pavement){
    const area=geo.pavementCells([item]).area
    const local=RESEARCH_COOLING.pavement.surface*scale
    return {
      area,localDrop:day?local:null,watts:0,walkMetres:0,
      zoneDrop:day?(local*area)/cellArea:null
    }
  }
  const sh=geo.shade([item],grown,true)
  const local=(item.b?RESEARCH_COOLING.corridor.surface:RESEARCH_COOLING.tree.surface)*scale
  return {
    area:sh.area,localDrop:day?local:null,watts:0,walkMetres:sh.shadedLength,
    zoneDrop:day?(local*sh.area)/cellArea:null
  }
}

function summarizeCooling(result,shadedWalkMetres=0){
  const rows=[...result.cells.values()]
  const drops=rows.map(r=>r.drop)
  return {
    cellsCooled:rows.filter(r=>r.drop>0).length,
    peakDrop:drops.length?Math.max(...drops):0,
    meanDrop:drops.length?drops.reduce((a,b)=>a+b,0)/drops.length:0,
    totalShadeArea:rows.reduce((n,r)=>n+r.area,0),
    totalPavementArea:rows.reduce((n,r)=>n+(r.pavementArea||0),0),
    totalRoofArea:rows.reduce((n,r)=>n+r.roofArea,0),
    totalWatts:rows.reduce((n,r)=>n+r.watts,0),
    shadedWalkMetres:result.shadedWalkMetres??shadedWalkMetres,
    highRiskZones:rows.filter(r=>r.drop>0&&r.riskTier==='High').length
  }
}
if(typeof module!=='undefined')module.exports={cooling,summarizeCooling,simulateInterventions,itemContribution,RESEARCH_COOLING}
