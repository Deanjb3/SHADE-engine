// Pure 2D cooling intervention, clash-checking & budget simulator for any sharded BBMP ward bundle (w001..w198).
// Reuses Yeshwanthpur's exact working engine (shade.js, cooling.js, budget.js) with 70 m native ECOSTRESS cells (4,900 m²).
const wardSimulator=(()=>{
  const geo=typeof module==='undefined'?{conflict,clashes,polygonContains,distanceTo,clearIntervals,alignToSun,alignManualCorridor,pavementCells,shade}:require('./shade.js')
  const coolMod=typeof module==='undefined'?{RESEARCH_COOLING,simulateInterventions,itemContribution,summarizeCooling}:require('./cooling.js')
  const budgetMod=typeof module==='undefined'?{recommend,planByCounts,quote,quantity,exposureTier,explain}:require('./budget.js')

  const CELL_AREA=4900 // 70 m x 70 m native ECOSTRESS pixel area in m^2
  const DEFAULT_RATES={tree:2500,path:3500,corridor:3500,roof:250,pavement:400}
  // Identical to Yeshwanthpur budget.js: ONLY dedicated footway/pedestrian/path are walkable for corridors; all vehicular streets block trees & corridors.
  const WALK_CLASSES=new Set(['footway','pedestrian','path'])
  const ARTERIAL_RE=/^(motorway|trunk|primary|secondary)$/

  const segLen=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1])
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))

  function normalizeRates(rates){
    const src=rates||DEFAULT_RATES
    const tree=Number(src.tree)
    const path=Number(src.path??src.corridor)
    const roof=Number(src.roof)
    const pavement=Number(src.pavement)
    return {
      tree:Number.isFinite(tree)&&tree>0?tree:null,
      path:Number.isFinite(path)&&path>0?path:null,
      corridor:Number.isFinite(path)&&path>0?path:null,
      roof:Number.isFinite(roof)&&roof>0?roof:null,
      pavement:Number.isFinite(pavement)&&pavement>0?pavement:null,
    }
  }

  function itemCost(item,rates=DEFAULT_RATES){
    return budgetMod.quote(item,normalizeRates(rates))
  }

  function prepareWardIndex(wardGeom,pixels,wardMeta=null){
    const {lat0,lon0,sx,sy,buildings=[],roads=[]}=wardGeom
    const bList=buildings.map((b,i)=>{
      let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity,cx=0,cy=0
      for(const [x,y] of b.c){
        if(x<minX)minX=x
        if(y<minY)minY=y
        if(x>maxX)maxX=x
        if(y>maxY)maxY=y
        cx+=x;cy+=y
      }
      const n=b.c.length||1
      const cPt=[cx/n,cy/n]
      return {
        id:`B${wardGeom.ward}_${i}`,
        type:b.t||'building',
        coords:b.c,
        area:b.a,
        cx:cPt[0],cy:cPt[1],
        center:cPt,
        minX,minY,maxX,maxY,
      }
    })

    const rList=roads.map((r,i)=>{
      let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity,len=0
      for(let k=0;k<r.c.length;k++){
        const [x,y]=r.c[k]
        if(x<minX)minX=x
        if(y<minY)minY=y
        if(x>maxX)maxX=x
        if(y>maxY)maxY=y
        if(k>0)len+=segLen(r.c[k-1],r.c[k])
      }
      const cls=r.k||'road'
      return {
        id:`R${wardGeom.ward}_${i}`,
        cls,
        coords:r.c,
        pts:r.c,
        width:ARTERIAL_RE.test(cls)?13:5,
        walk:WALK_CLASSES.has(cls),
        residential:cls==='residential'||cls==='living_street',
        minX,minY,maxX,maxY,len,
      }
    })

    // Ensure cooler green wards still have ward-relative positive delta for Yeshwanthpur's recommend()/planByCounts() filters
    const validDay=pixels.map(p=>p.dayAnom).filter(Number.isFinite).sort((a,b)=>a-b)
    const validNight=pixels.map(p=>p.nightAnom).filter(Number.isFinite).sort((a,b)=>a-b)
    const dayPos=validDay.filter(v=>v>0).length
    const nightPos=validNight.filter(v=>v>0).length
    const dayFloor=validDay.length?validDay[Math.floor(validDay.length*0.4)]:0
    const nightFloor=validNight.length?validNight[Math.floor(validNight.length*0.4)]:0
    const needDayShift=dayPos<Math.min(6,Math.ceil(validDay.length*0.25))
    const needNightShift=nightPos<Math.min(6,Math.ceil(validNight.length*0.25))

    const wardDensity=wardMeta?.density??0
    const wardBaseRisk=wardMeta?.riskScore??50
    const wardName=wardMeta?.name??`Ward ${wardGeom.ward}`

    const cellMap=new Map()
    let highRiskCount=0
    const cells=pixels.map(p=>{
      const x=(p.lon-lon0)*sx
      const y=(lat0-p.lat)*sy
      const dayPlanDelta=p.dayAnom===null?null:(needDayShift?Math.round((p.dayAnom-dayFloor+0.08)*100)/100:p.dayAnom)
      const nightPlanDelta=p.nightAnom===null?null:(needNightShift?Math.round((p.nightAnom-nightFloor+0.08)*100)/100:p.nightAnom)
      const dA=p.dayAnom??0,nA=p.nightAnom??0
      const env=(p.built!=null?(p.built/100)*18:10)+(p.tree!=null?(1-Math.min(p.tree,30)/30)*12:8)
      const th=clamp(((Math.max(0,nA+0.6)/1.6)*14+(Math.max(0,dA+0.5)/2.2)*12),0,26)+(wardBaseRisk*0.3)
      const popPts=clamp(wardDensity/45000*20,0,20)
      const riskScore=(p.dayTemp!==null||p.nightTemp!==null)?Math.round(clamp(th+env+popPts,15,98)):null
      const riskTier=riskScore===null?null:(riskScore>=65?'High':riskScore>=45?'Moderate':'Low')
      if(riskTier==='High')highRiskCount++
      const obj={
        ...p,x,y,ward:wardGeom.ward,wardName,density:wardDensity,
        dayPlanDelta,nightPlanDelta,riskScore,riskTier,
        warmNights:p.nightAnom!==null?clamp(Math.round((p.nightAnom+1.2)*2.6),0,7):null,
      }
      cellMap.set(p.id,obj)
      return obj
    })

    function toLatLon([x,y]){return [lat0-y/sy,lon0+x/sx]}
    function toMeters(lat,lon){return [(lon-lon0)*sx,(lat0-lat)*sy]}

    function nearestCell(x,y){
      let best=null,bestD=Infinity
      for(const c of cells){
        const d=(c.x-x)*(c.x-x)+(c.y-y)*(c.y-y)
        if(d<bestD){bestD=d;best=c}
      }
      return best&&bestD<=75*75?best:null
    }

    function lookup(x,y,phase='DAY',usePlanDelta=false){
      const c=nearestCell(x,y)
      if(!c)return null
      const isNight=phase==='NIGHT'
      const temp=isNight?c.nightTemp:c.dayTemp
      const realDelta=isNight?c.nightAnom:c.dayAnom
      const delta=usePlanDelta?(isNight?c.nightPlanDelta:c.dayPlanDelta):realDelta
      return {
        id:c.id,x:c.x,y:c.y,lat:c.lat,lon:c.lon,ward:c.ward,wardName:c.wardName,
        temp,delta,realDelta,dayDelta:c.dayAnom,nightDelta:c.nightAnom,
        built:c.built,trees:c.tree,density:c.density,warmNights:c.warmNights,
        warmNightsAll:c.warmNights,riskScore:c.riskScore,riskTier:c.riskTier,
      }
    }

    function nearbyBuildings(x,y,pad=60){
      const out=[]
      for(const b of bList){
        if(x+pad>=b.minX&&x-pad<=b.maxX&&y+pad>=b.minY&&y-pad<=b.maxY)out.push(b)
      }
      return out
    }

    function nearbyRoadObjs(x,y,pad=60){
      const out=[]
      for(const r of rList){
        if(x+pad>=r.minX&&x-pad<=r.maxX&&y+pad>=r.minY&&y-pad<=r.maxY)out.push(r)
      }
      return out
    }

    function nearbyRoads(x,y,pad=60){
      return nearbyRoadObjs(x,y,pad).map(r=>({id:r.id,pts:r.pts,width:r.width,walk:r.walk}))
    }

    function buildingAt(x,y){
      for(const b of bList){
        if(x>=b.minX&&x<=b.maxX&&y>=b.minY&&y<=b.maxY&&geo.polygonContains([x,y],b.coords))return b
      }
      return null
    }

    function nearestRoadSegment(x,y,walkOnly=false,maxDist=90){
      let best=null,bestD=maxDist*maxDist
      for(const r of rList){
        if(walkOnly&&!r.walk)continue
        if(x+maxDist<r.minX||x-maxDist>r.maxX||y+maxDist<r.minY||y-maxDist>r.maxY)continue
        for(let k=1;k<r.coords.length;k++){
          const a=r.coords[k-1],b=r.coords[k]
          const dx=b[0]-a[0],dy=b[1]-a[1],l2=dx*dx+dy*dy
          if(l2<4)continue
          const t=clamp(((x-a[0])*dx+(y-a[1])*dy)/l2,0,1)
          const px=a[0]+t*dx,py=a[1]+t*dy
          const d2=(x-px)*(x-px)+(y-py)*(y-py)
          if(d2<bestD){bestD=d2;best={road:r,a,b,px,py,ux:dx/Math.sqrt(l2),uy:dy/Math.sqrt(l2),dist:Math.sqrt(d2)}}
        }
      }
      return best
    }

    const poolCache=new Map()
    const idx={
      ward:wardGeom.ward,wardName,lat0,lon0,sx,sy,highRiskCount,
      buildings:bList,roads:rList,cells,cellMap,poolCache,
      toLatLon,toMeters,nearestCell,lookup,nearbyBuildings,nearbyRoads,nearbyRoadObjs,buildingAt,nearestRoadSegment,
    }
    return idx
  }

  // Generate Yeshwanthpur-compatible candidate sites (walkways corridors, roadside trees, cool roofs) near hot/high-risk zones
  function buildWardPool(idx,grown=false){
    if(idx.poolCache.has(grown))return idx.poolCache.get(grown)
    const options=[]
    const hotCells=idx.cells
      .filter(c=>c.dayPlanDelta!==null||c.nightPlanDelta!==null)
      .slice()
      .sort((a,b)=>((b.riskScore||0)+Math.max(b.dayPlanDelta||0,b.nightPlanDelta||0)*12)-((a.riskScore||0)+Math.max(a.dayPlanDelta||0,a.nightPlanDelta||0)*12))
    const sampleCells=hotCells.slice(0,Math.min(72,hotCells.length))
    const seenSeg=new Set()
    const seenRoof=new Set()

    const clipCorridor=(ia,ib,maxLen=12)=>{
      const dx=ib[0]-ia[0],dy=ib[1]-ia[1],len=Math.hypot(dx,dy)
      if(len<=maxLen)return [ia,ib]
      const mid=[(ia[0]+ib[0])/2,(ia[1]+ib[1])/2],h=maxLen/2
      return [[mid[0]-dx/len*h,mid[1]-dy/len*h],[mid[0]+dx/len*h,mid[1]+dy/len*h]]
    }

    // 1. Sample dedicated footway/pedestrian/path segments across the entire ward (same as Yeshwanthpur)
    for(const r of idx.roads){
      if(!r.walk)continue
      for(let i=1;i<r.pts.length;i++){
        const p=r.pts[i-1],q=r.pts[i]
        if(!p||!q)continue
        const dx=q[0]-p[0],dy=q[1]-p[1],length=Math.hypot(dx,dy)
        if(length<3||length>160)continue
        const segKey=`walk_${r.id}_${i}`
        if(seenSeg.has(segKey))continue
        seenSeg.add(segKey)
        const mx=(p[0]+q[0])/2,my=(p[1]+q[1])/2
        const localRoads=idx.nearbyRoadObjs(mx,my,45)
        const localBlocks=idx.nearbyBuildings(mx,my,45)
        const [subA,subB]=clipCorridor(p,q,14)
        for(const [wa,wb] of geo.clearIntervals(subA,subB,localBlocks,localRoads,3)){
          const [ca,cb]=clipCorridor(wa,wb,12)
          const site=geo.alignToSun(ca,cb,localBlocks,localRoads)
          if(site){
            const mid=[(site.a[0]+site.b[0])/2,(site.a[1]+site.b[1])/2]
            const day=idx.lookup(mid[0],mid[1],'DAY',true)
            const night=idx.lookup(mid[0],mid[1],'NIGHT',true)
            let walkShade=0
            for(const key of geo.shade([site],grown,true).cells){
              if(geo.distanceTo(key.split(',').map(Number),...site.walk)<=1.5)walkShade+=0.25
            }
            if(day&&day.temp!==null){
              options.push({
                ...site,route:r.id,segment:[ca,cb],distance:geo.distanceTo(mid,ca,cb),
                mid,day,night:night?.temp,nightDelta:night?.delta,warmNights:night?.warmNights,
                walkShade,futureShade:walkShade,riskScore:day.riskScore??0,riskTier:day.riskTier,density:day.density??0,
              })
            }
          }
        }
      }
    }

    for(const cell of sampleCells){
      const localRoads=idx.nearbyRoadObjs(cell.x,cell.y,45)
      const localBlocks=idx.nearbyBuildings(cell.x,cell.y,45)

      for(const r of localRoads){
        for(let i=1;i<r.pts.length;i++){
          const p=r.pts[i-1],q=r.pts[i]
          if(!p||!q)continue
          const dx=q[0]-p[0],dy=q[1]-p[1],length=Math.hypot(dx,dy)
          if(length<4||length>160)continue
          const mx=(p[0]+q[0])/2,my=(p[1]+q[1])/2
          if((mx-cell.x)*(mx-cell.x)+(my-cell.y)*(my-cell.y)>55*55)continue
          const segKey=`${r.id}_${i}`
          if(seenSeg.has(segKey))continue
          seenSeg.add(segKey)

          const ux=dx/length,uy=dy/length
          // Off-street clear walkway setback strips beside residential/local streets (strictly clear of both street carriageway & buildings)
          if(length>=8){
            const [ca0,cb0]=clipCorridor(p,q,10)
            const offDist=r.width/2+2.6
            for(const side of [-1,1]){
              const sa=[ca0[0]-side*offDist*uy,ca0[1]+side*offDist*ux]
              const sb=[cb0[0]-side*offDist*uy,cb0[1]+side*offDist*ux]
              const site=geo.alignToSun(sa,sb,localBlocks,localRoads)
              if(site){
                const mid=[(site.a[0]+site.b[0])/2,(site.a[1]+site.b[1])/2]
                const day=idx.lookup(mid[0],mid[1],'DAY',true)
                const night=idx.lookup(mid[0],mid[1],'NIGHT',true)
                let walkShade=0
                for(const key of geo.shade([site],grown,true).cells){
                  if(geo.distanceTo(key.split(',').map(Number),...site.walk)<=1.5)walkShade+=0.25
                }
                if(day&&day.temp!==null&&walkShade>0){
                  options.push({
                    ...site,route:r.id,segment:[sa,sb],distance:geo.distanceTo(mid,sa,sb),
                    mid,day,night:night?.temp,nightDelta:night?.delta,warmNights:night?.warmNights,
                    walkShade,futureShade:walkShade,riskScore:day.riskScore??0,riskTier:day.riskTier,density:day.density??0,
                  })
                  break
                }
              }
            }
          }

          // Verge tree beside road segment (strictly outside road width & buildings via conflict())
          for(const d of [-3.25,3.25,-4,4,-5.5,5.5,-7,7]){
            const tx=mx-d*uy,ty=my+d*ux
            const treeSite={a:[tx,ty],route:r.id,distance:Math.abs(d),streetSegment:[p,q]}
            if(!geo.conflict(treeSite,localBlocks,localRoads)){
              const day=idx.lookup(tx,ty,'DAY',true)
              const night=idx.lookup(tx,ty,'NIGHT',true)
              if(day&&day.temp!==null){
                options.push({
                  ...treeSite,mid:[tx,ty],day,night:night?.temp,nightDelta:night?.delta,warmNights:night?.warmNights,
                  walkShade:0,futureShade:0,riskScore:day.riskScore??0,riskTier:day.riskTier,density:day.density??0,
                })
                break
              }
            }
          }
        }
      }

      // Cool roof candidates in this hot cell (all >=20 m², prioritized alongside trees & corridors in Yeshwanthpur recommend)
      for(const b of localBlocks){
        if(seenRoof.has(b.id)||b.area<20)continue
        seenRoof.add(b.id)
        const a=b.center
        const seg=idx.nearestRoadSegment(a[0],a[1],false,75)
        if(!seg)continue
        const day=idx.lookup(a[0],a[1],'DAY',true)
        const night=idx.lookup(a[0],a[1],'NIGHT',true)
        if(!day||day.temp===null)continue
        options.push({
          roof:b,a,route:seg.road.id,distance:seg.dist,mid:a,
          day,night:night?.temp,nightDelta:night?.delta,warmNights:night?.warmNights,
          walkShade:0,futureShade:0,riskScore:day.riskScore??0,riskTier:day.riskTier,density:day.density??0,
        })
      }
    }

    idx.poolCache.set(grown,options)
    return options
  }

  // Exact Yeshwanthpur placement check: rejects buildings (<3 m) AND mapped streets (road width/2 + 0.5 m) with zero street snapping
  function tryPlaceTree(idx,x,y,existing=[]){
    const cell=idx.nearestCell(x,y)
    if(!cell)return {ok:false,reason:'Stay inside the mapped ward area.'}
    const blds=idx.nearbyBuildings(x,y,25)
    const rds=idx.nearbyRoads(x,y,25)
    const day=idx.lookup(x,y,'DAY',false)
    const night=idx.lookup(x,y,'NIGHT',false)
    const item={
      id:`T_${Math.round(x)}_${Math.round(y)}`,kind:'tree',a:[x,y],mid:[x,y],
      day,night:night?.temp,nightDelta:night?.delta,warmNights:night?.warmNights,
      riskScore:day?.riskScore??0,riskTier:day?.riskTier??null,density:day?.density??0,
      manual:true,note:'Street/plot tree canopy',
    }
    const issue=geo.conflict(item,blds,rds)
    if(issue)return {ok:false,reason:issue}
    if(existing.some(other=>geo.clashes(item,other)))return {ok:false,reason:'Too close to an existing tree or corridor. Choose an open spot.'}
    return {ok:true,item}
  }

  // Exact Yeshwanthpur 2-click corridor & cool pavement placement: blocks buildings and all non-footpath car streets
  function tryPlaceSegment(idx,a,b,existing=[],isPavement=false){
    const len=segLen(a,b)
    if(len<3||len>150)return {ok:false,reason:'Choose an endpoint 3–150 m from the start point (or click Undo).'}
    const minX=Math.min(a[0],b[0])-35,maxX=Math.max(a[0],b[0])+35
    const minY=Math.min(a[1],b[1])-35,maxY=Math.max(a[1],b[1])+35
    const midX=(a[0]+b[0])/2,midY=(a[1]+b[1])/2
    const pad=Math.max(45,Math.hypot(maxX-minX,maxY-minY)/2+15)
    const blds=idx.nearbyBuildings(midX,midY,pad)
    const rds=idx.nearbyRoads(midX,midY,pad)

    let item
    if(isPavement){
      if(geo.conflict({a,b},blds,[]))return {ok:false,reason:'Cool pavement cannot overlap buildings. Retry endpoint or Undo.'}
      const day=idx.lookup(midX,midY,'DAY',false)
      const night=idx.lookup(midX,midY,'NIGHT',false)
      item={
        id:`PV_${Math.round(midX)}_${Math.round(midY)}`,kind:'pavement',a,b,mid:[midX,midY],pavement:true,
        day,night:night?.temp,nightDelta:night?.delta,warmNights:night?.warmNights,
        riskScore:day?.riskScore??0,riskTier:day?.riskTier??null,density:day?.density??0,manual:true,
      }
    }else{
      const site=geo.alignManualCorridor(a,b,blds,rds)
      if(!site)return {ok:false,reason:'Corridor conflicts with a building or street buffer. Try a pedestrian path or clear strip.'}
      const smX=(site.a[0]+site.b[0])/2,smY=(site.a[1]+site.b[1])/2
      const day=idx.lookup(smX,smY,'DAY',false)
      const night=idx.lookup(smX,smY,'NIGHT',false)
      item={
        ...site,id:`C_${Math.round(smX)}_${Math.round(smY)}`,kind:'corridor',mid:[smX,smY],
        day,night:night?.temp,nightDelta:night?.delta,warmNights:night?.warmNights,
        riskScore:day?.riskScore??0,riskTier:day?.riskTier??null,density:day?.density??0,manual:true,
      }
    }
    if(existing.some(other=>geo.clashes(item,other)))return {ok:false,reason:'Overlaps an existing placement. Choose a clear stretch.'}
    return {ok:true,item}
  }

  // Single-click programmatic corridor beside a path or off-street setback (never inside car streets)
  function tryPlaceCorridor(idx,x,y,existing=[],targetLen=10){
    const seg=idx.nearestRoadSegment(x,y,true,95)||idx.nearestRoadSegment(x,y,false,95)
    if(!seg)return {ok:false,reason:'Click near a footpath or clear street-side strip to align corridor'}
    const half=Math.max(3,Math.min(8,targetLen/2))
    if(seg.road.walk){
      const wa=[seg.px-seg.ux*half,seg.py-seg.uy*half]
      const wb=[seg.px+seg.ux*half,seg.py+seg.uy*half]
      const res=tryPlaceSegment(idx,wa,wb,existing,false)
      if(res.ok){res.item.roadCls=seg.road.cls;return res}
    }
    // Try clear off-street setback strips beside non-walk roads
    for(const side of [-1,1]){
      const off=seg.road.width/2+2.6
      const ox=-side*off*seg.uy,oy=side*off*seg.ux
      const wa=[seg.px+ox-seg.ux*half,seg.py+oy-seg.uy*half]
      const wb=[seg.px+ox+seg.ux*half,seg.py+oy+seg.uy*half]
      const res=tryPlaceSegment(idx,wa,wb,existing,false)
      if(res.ok){res.item.roadCls=seg.road.cls;return res}
    }
    return {ok:false,reason:'No clear off-street walkway strip beside that road'}
  }

  // Exact Yeshwanthpur cool roof check: must click directly inside a building polygon (no street snap)
  function tryPlaceRoof(idx,x,y,existing=[]){
    const b=idx.buildingAt(x,y)
    if(!b)return {ok:false,reason:'Click directly inside a building footprint to add a cool roof.'}
    if(existing.some(it=>it.roof&&it.roof.id===b.id))return {ok:false,reason:'This building already has a cool roof in the scenario.'}
    const day=idx.lookup(b.cx,b.cy,'DAY',false)
    const night=idx.lookup(b.cx,b.cy,'NIGHT',false)
    return {
      ok:true,
      item:{
        id:`RF_${b.id}`,kind:'roof',a:b.center,mid:b.center,roof:b,
        day,night:night?.temp,nightDelta:night?.delta,warmNights:night?.warmNights,
        riskScore:day?.riskScore??0,riskTier:day?.riskTier??null,density:day?.density??0,
        manual:true,note:`Cool roof (${b.type})`,
      },
    }
  }

  function recommendForWard(idx,{budget=100000,rates=DEFAULT_RATES,phase='day',strategy='mixed',grown=false}={}){
    const cap=Math.trunc(Number(budget)||0)
    const normRates=normalizeRates(rates)
    const pool=buildWardPool(idx,grown)
    const ph=phase==='night'||phase==='NIGHT'?'NIGHT':'DAY'
    const res=budgetMod.recommend(pool,normRates,cap,strategy,grown,ph)
    return {items:res.chosen,gains:res.gains,spent:res.spent,remaining:Math.max(0,cap-res.spent)}
  }

  function planCountsForWard(idx,{trees=1,corridors=1,roofs=1,focus='risk',grown=false,phase='day',maxBudget=null,rates=DEFAULT_RATES}={}){
    const normRates=normalizeRates(rates)
    const validRates=Object.values(normRates).some(v=>Number.isFinite(v)&&v>0)
    const pool=buildWardPool(idx,grown)
    const ph=phase==='night'||phase==='NIGHT'?'NIGHT':'DAY'
    const res=budgetMod.planByCounts(pool,{
      trees,corridors,roofs,focus,grown,phase:ph,
      maxBudget:Number.isSafeInteger(maxBudget)&&maxBudget>=0&&validRates?maxBudget:null,
      rates:validRates?normRates:null,
    })
    return {items:res.chosen,gains:res.gains,counts:res.counts,spent:res.spent}
  }

  function simulateWard(idx,items=[],{day=true,grown=false,scale=1,nightContrast=0,rates=DEFAULT_RATES}={}){
    const normRates=normalizeRates(rates)
    const phase=day?'DAY':'NIGHT'
    const sim=coolMod.simulateInterventions({
      items,grown,day,scale,nightContrast,irradiance:854,gain:0.3,cellArea:CELL_AREA,
      lookup:(x,y)=>idx.lookup(x,y,phase,false),
    })
    const kpi=coolMod.summarizeCooling(sim)
    const costs=items.map(it=>itemCost(it,normRates))
    const allPriced=!costs.includes(null)
    const cost=allPriced?costs.reduce((s,v)=>s+v,0):null
    const roofArea=items.filter(i=>i.roof).reduce((s,i)=>s+(i.roof.area||0),0)
    const trees=items.filter(i=>!i.b&&!i.roof&&!i.pavement).length
    const corridors=items.filter(i=>i.b&&!i.pavement).length
    const roofs=items.filter(i=>i.roof).length
    const pavements=items.filter(i=>i.pavement).length
    const nightWhatIf=!day&&Number(nightContrast)>0
    const peakDrop=(day||nightWhatIf)?Math.round(kpi.peakDrop*1000)/1000:null

    return {
      day,nightWhatIf,cost,allPriced,
      trees,corridors,roofs,pavements,
      shadeArea:Math.round(sim.footprintArea*10)/10,
      walkMetres:Math.round(sim.footprintWalkMetres*10)/10,
      pavementArea:Math.round((sim.footprintPavementArea||0)*10)/10,
      roofArea:Math.round(roofArea),
      watts:Math.round(kpi.totalWatts),
      peakDrop,
      highRiskZones:kpi.highRiskZones,
      cellsCooled:kpi.cellsCooled,
      cells:sim.cells,
      covers:sim.covers,
      shadeItems:sim.shadeItems,
      pavementsRings:sim.pavements,
      items,
    }
  }

  return {
    DEFAULT_RATES,CELL_AREA,normalizeRates,
    prepareWardIndex,buildWardPool,itemCost,
    tryPlaceTree,tryPlaceSegment,tryPlaceCorridor,tryPlaceRoof,
    recommendForWard,planCountsForWard,simulateWard,
  }
})()

if(typeof module!=='undefined')module.exports=wardSimulator
