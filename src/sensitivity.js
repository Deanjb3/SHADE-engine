// R4. A separate physical sensitivity check. No inferred clock or weather.
function sunStudy(items,blocks,grown) {
  const geo=typeof module==='undefined'?{shade,samplePolygon,polygonContains}:require('./shade')
  const bins=typeof module==='undefined'?spatialBins:require('./geometry').spatialBins
  const works=items.filter(s=>!s.roof&&!s.pavement)
  const {covers}=geo.shade(works,grown,true)
  const unknown=blocks.filter(b=>!(b.height>0)).length
  const inside=(b,p)=>geo.polygonContains(p,b.coords)&&!b.holes?.some(h=>geo.polygonContains(p,h))
  // Sweep each vertical facade from the footprint to its sun-projected edge.
  return [[30,105],[60,180],[30,255]].map(([altitude,azimuth])=>{
    const t=azimuth*Math.PI/180,run=1/Math.tan(altitude*Math.PI/180)
    const offset=([x,y],h)=>[x-Math.sin(t)*h*run,y+Math.cos(t)*h*run]
    const sampled=new Set(),fixed=new Set()
    for(const [i,c] of covers.entries()){
      const shadow=c.ring.map(p=>offset(p,c.height))
      geo.samplePolygon(shadow,sampled)
      if(works[i].b)geo.samplePolygon(shadow,fixed)
    }
    let existing=0,added=0,noTrees=0
    if(sampled.size){
      const index=bins(blocks.map(b=>{
        const h=b.height>0?b.height:0
        const coords=b.coords.concat(b.coords.map(p=>offset(p,h)))
        const x=coords.map(p=>p[0]),y=coords.map(p=>p[1])
        return {b,h,minX:Math.min(...x),maxX:Math.max(...x),minY:Math.min(...y),maxY:Math.max(...y)}
      }))
      for(const key of sampled){
        const p=key.split(',').map(Number)
        const nearby=index(...p)
        if(nearby.some(({b})=>inside(b,p)))continue
        const shaded=nearby.some(({b,h})=>h>0&&[b.coords,...(b.holes||[])].some(ring=>
          ring.some((a,i)=>{
            const b=ring[(i+1)%ring.length]
            return geo.polygonContains(p,[a,b,offset(b,h),offset(a,h)])
          })))
        if(shaded)existing+=.25
        else {added+=.25;if(fixed.has(key))noTrees+=.25}
      }
    }
    return {altitude,azimuth,unknown,existing,added,noTrees}
  })
}

if(typeof module!=='undefined')module.exports={sunStudy}
else for(const prefix of ['pilot','ward']){
  const details=document.createElement('details')
  details.className='assumptions'
  const summary=document.createElement('summary')
  summary.textContent='Test existing building shade, sun angle and tree survival'
  const body=document.createElement('div')
  details.append(summary,body)
  document.getElementById(prefix==='ward'?'wardSiteSchedule':'siteSchedule').before(details)
  details.ontoggle=()=>{
    if(!details.open)return
    body.replaceChildren()
    try {
      const plan=window[prefix+'Draft'].snapshot()
      const blocks=plan.idx?.buildings||districtMap.blocks
      const rows=sunStudy(plan.items,blocks,plan.grown)
      const info=document.createElement('p')
      info.textContent='Illustrative daytime positions (altitude / azimuth from north). Estimated additional ground shade outside buildings, excluding modeled facade shadows. '+rows[0].unknown+' of '+blocks.length+' heights unknown. No individual existing crown geometry or off-map shadows. Compare the two survival extremes. The main map uses gross potential at 60° / 180°.'
      body.append(info)
      for(const r of rows){
        const line=document.createElement('p')
        line.textContent=r.altitude+'° / '+r.azimuth+'° · '+r.existing+' m² already shaded · '+r.added+' m² additional if all trees survive · '+r.noTrees+' m² if none survive'
        body.append(line)
      }
    }catch(e){body.textContent=e.message}
  }
  // Avoid retaining an old scenario after an edit or ward switch.
  new MutationObserver(()=>{details.open=false}).observe(document.getElementById(prefix==='ward'?'wardBudgetStatus':'budgetStatus'),{childList:true})
}
