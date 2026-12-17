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

function cooling(samples,contrast,lookup,{roofs=[],roofContrast=0,irradiance=854,gain=.3,day=true,cellArea=10000}={}){
  const cells=new Map()
  let excluded=0
  function ensure(observed,x,y){
    if(!cells.has(observed.id)){
      cells.set(observed.id,{id:observed.id,before:observed.temp,area:0,roofArea:0,pavementArea:0,watts:0,
        weightedCooling:0,riskTier:observed.riskTier??null,
        x:observed.x??Math.floor(x/100)*100+50,y:observed.y??Math.floor(y/100)*100+50})
    }
    return cells.get(observed.id)
  }
  if(day){
    for(const sample of samples){
      const [x,y]=sample.split(',').map(Number)
      const observed=lookup(x,y)
      if(!Number.isFinite(observed?.temp)){excluded+=.25;continue}
      const row=ensure(observed,x,y)
      row.area+=.25
      row.weightedCooling+=contrast*.25
    }
    for(const item of roofs){
      const area=item.roof?.area||0
      if(!area||!irradiance)continue
      const [x,y]=item.a
      const observed=lookup(x,y)
      if(!Number.isFinite(observed?.temp))continue
      const row=ensure(observed,x,y)
      row.roofArea+=area
      row.watts+=area*irradiance*gain
      row.weightedCooling+=roofContrast*area
    }
  }
  for(const row of cells.values()){
    row.drop=row.weightedCooling/cellArea
    row.after=row.before-row.drop
  }
  return {cells,excluded}
}

// Combined simulation with zero double-counting across overlapping ground interventions.
function simulateInterventions({items=[],grown=false,day=true,scale=1,nightContrast=0,irradiance=854,gain=.3,cellArea=10000,lookup}={}){
  const geo=typeof module==='undefined'?{shade,pavementCells}:require('./shade.js')
  const treeItems=items.filter(s=>!s.b&&!s.roof&&!s.pavement)
  const corridorItems=items.filter(s=>s.b&&!s.pavement)
  const pavementItems=items.filter(s=>s.pavement)
  const roofItems=items.filter(s=>s.roof)

  const treeShade=geo.shade(treeItems,grown,true)
  const corridorShade=geo.shade(corridorItems,grown,true)
  const allShade=geo.shade([...treeItems,...corridorItems],grown,true)
  const pav=geo.pavementCells(pavementItems)

  const cells=new Map()
  let excluded=0
  function ensure(observed,x,y){
    if(!cells.has(observed.id)){
      cells.set(observed.id,{id:observed.id,before:observed.temp,area:0,roofArea:0,pavementArea:0,watts:0,
        weightedCooling:0,riskTier:observed.riskTier??null,
        x:observed.x??Math.floor(x/100)*100+50,y:observed.y??Math.floor(y/100)*100+50})
    }
    return cells.get(observed.id)
  }

  const groundKeys=new Set([...treeShade.cells,...corridorShade.cells,...pav.cells])
  // Night is a user-defined sensitivity on the daytime footprint, never solar cooling.
  if(day||(Number.isFinite(nightContrast)&&nightContrast>0)){
    for(const key of groundKeys){
      const [x,y]=key.split(',').map(Number)
      const observed=lookup(x,y)
      if(!Number.isFinite(observed?.temp)){excluded+=.25;continue}
      const row=ensure(observed,x,y)
      const inTree=treeShade.cells.has(key),inCorridor=corridorShade.cells.has(key),inPav=pav.cells.has(key)
      const pick=inTree?RESEARCH_COOLING.tree:inCorridor?RESEARCH_COOLING.corridor:RESEARCH_COOLING.pavement
      // Take the strongest intervention cooling at each 0.5 m ground point without double-counting.
      const localContrast=day?pick.surface*scale:nightContrast
      if(inTree||inCorridor)row.area+=.25
      else if(inPav)row.pavementArea+=.25
      row.weightedCooling+=localContrast*.25
    }
    for(const item of roofItems){
      const area=item.roof?.area||0
      if(!area)continue
      const [x,y]=item.a
      const observed=lookup(x,y)
      if(!Number.isFinite(observed?.temp))continue
      const row=ensure(observed,x,y)
      row.roofArea+=area
      if(day)row.watts+=area*irradiance*gain
      row.weightedCooling+=(day?RESEARCH_COOLING.roof.surface*scale:nightContrast)*area
    }
  }
  for(const row of cells.values()){
    row.drop=row.weightedCooling/cellArea
    row.after=row.before-row.drop
  }
  return {
    cells,excluded,
    covers:allShade.covers,
    shadeItems:[...treeItems,...corridorItems],
    pavements:pav.rings,
    shadedWalkMetres:day?corridorShade.shadedLength:0,
    totalShadeArea:day?allShade.area:0,
    totalPavementArea:day?pav.area:0,
    footprintArea:allShade.area,
    footprintPavementArea:pav.area,
    footprintWalkMetres:corridorShade.shadedLength
  }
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
