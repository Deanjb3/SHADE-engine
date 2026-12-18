// R5 • draft implementation costs, rounded up to whole rupees per site.
function kind(site){return site.roof?'roof':site.pavement?'pavement':site.b?'path':'tree'}
function quantity(s){return s.roof?s.roof.area:s.pavement?Math.hypot(s.a[0]-s.b[0],s.a[1]-s.b[1])*5:s.b?Math.hypot(s.a[0]-s.b[0],s.a[1]-s.b[1]):1}
function quote(site,rates){
  const rate=rates[kind(site)],cost=Math.ceil(quantity(site)*rate)
  return Number.isFinite(rate)&&rate>0&&Number.isSafeInteger(cost)&&cost>0?cost:null
}
function exposureTier(site){
  if(site.segment&&!site.b&&!site.walkShade&&!site.futureShade)return 0
  if(site.market||site.walkShade>0)return 3
  if(!Number.isFinite(site.distance)||site.distance>75)return 0
  return site.distance<=25?2:1
}
function outranks(a,b){
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]>b[i]
  return false
}
const activeDelta=(site,phase)=>phase==='NIGHT'?site.nightDelta:site.day?.delta
function recommend(sites,rates,cap,strategy,grown=false,phase='DAY',manual=[]){
  const geo=typeof module==='undefined'?{shade,clashes}:require('./shade.js')
  let spent=0
  const chosen=[],used=geo.shade(manual.filter(s=>!s.roof&&!s.pavement),grown,true).cells,gains=[]
  const equity=strategy==='equity'
  if(!Number.isSafeInteger(cap)||cap<0)return {chosen,spent,gains}
  let pending=sites.filter(s=>{
    const d=activeDelta(s,phase)
    return Number.isFinite(d)&&d>0&&exposureTier(s)>0&&quote(s,rates)!==null&&quote(s,rates)<=cap&&(!equity||s.priority||s.riskScore>=65)
  }).map(site=>({
    site,cost:quote(site,rates),cells:site.roof?[]:[...geo.shade([site],grown,true).cells]
  }))
  const sequence=strategy==='mixed'?['tree','path','roof']:['shade','roof']
  for(;;){
    const count=chosen.length
    for(const type of sequence){
      let best=null
      for(const entry of pending){
        const {site,cost,cells}=entry
        if(type==='shade'?site.roof:kind(site)!==type)continue
        if(cost>cap-spent)continue
        // Roof area is proportional to avoided watts at fixed sun and gain.
        // Only compare scores within a single physical outcome.
        const gain=site.roof?site.roof.area:cells.reduce((n,c)=>n+Number(!used.has(c)),0)/4
        const merit=strategy==='economy'?gain/cost:gain
        const d=activeDelta(site,phase)
        const hasRisk=Number.isFinite(site.riskScore)&&site.riskScore>0
        const riskBand=hasRisk?Math.floor((site.riskScore+Math.min(14,d*12))/5):0
        const signals=[Math.floor(d/.25),exposureTier(site),
          Number(site.warmNights>=4&&site.nightDelta>0),Number.isFinite(site.night)?site.night:-Infinity]
        const rank=strategy==='economy'||strategy==='maximum'
          ?[merit,exposureTier(site),riskBand,...signals,-cost]
          :equity?[Number(!!site.priority),site.riskScore||0,exposureTier(site),...signals,merit,-cost]
          :[riskBand,...signals.slice(0,3),merit,-cost,signals[3]]
        if(merit>0&&(!best||outranks(rank,best.rank))){
          best=entry;best.rank=rank;best.gain=gain
        }
      }
      if(!best)continue
      chosen.push(best.site)
      gains.push(best.gain)
      spent+=best.cost
      pending=pending.filter(e=>e.cost<=cap-spent&&!geo.clashes(e.site,best.site))
      for(const c of best.cells)used.add(c)
      if(type==='shade'&&strategy!=='economy')break
    }
    if(count===chosen.length)break
  }
  return {chosen,spent,gains}
}
if(typeof module!=='undefined')module.exports={recommend,quote,kind,quantity}

function road(w,pts){
  const type=w.tags.highway
  return {id:w.id,pts,width:/trunk|primary|secondary/.test(type)?13:5,walk:['footway','pedestrian','path'].includes(type),residential:['residential','living_street'].includes(type)}
}
// R3 R5 • sample footpaths district-wide plus high-risk residential streets and roofs.
function candidates(blocks,roads,markets=[],grown=false){
  const map=typeof module==='undefined'?thermal:require('./thermal.js')
  const geo=typeof module==='undefined'?{polygonContains,distanceTo,conflict,shade,clearIntervals,alignToSun}:require('./shade.js')
  const marketAt=point=>markets.find(w=>geo.polygonContains(point,w.coords))?.id
  const check=geo.conflict
  const shadow=geo.shade
  const options=[],anchors=[],streetAnchors=[]
  for(const r of roads.filter(r=>r.walk)){
    for(let i=1;i<r.pts.length;i++){
      const p=r.pts[i-1],q=r.pts[i]
      if(!p||!q)continue
      const x=q[0]-p[0],y=q[1]-p[1],length=Math.hypot(x,y)
      const mid=[p[0]+x/2,p[1]+y/2]
      if(length<3||length>150)continue
      anchors.push({p,q,mid,len:length,id:r.id})
      for(const [wa,wb] of geo.clearIntervals(p,q,blocks,roads)){
        const site=geo.alignToSun(wa,wb,blocks,roads)
        if(site)options.push({...site,route:r.id,segment:[wa,wb]})
      }
      for(const d of [-3.25,3.25,-4,4]){
        const site={a:[mid[0]-d*y/length,mid[1]+d*x/length],route:r.id}
        if(!check(site,blocks,roads))options.push({...site,segment:[p,q]})
      }
    }
  }
  for(const r of roads.filter(r=>r.residential)){
    for(let i=1;i<r.pts.length;i++){
      const p=r.pts[i-1],q=r.pts[i]
      if(!p||!q)continue
      const x=q[0]-p[0],y=q[1]-p[1],length=Math.hypot(x,y)
      const mid=[p[0]+x/2,p[1]+y/2]
      if(length<6||length>150)continue
      const cell=map.at(...mid,'DAY')
      if(!cell||cell.riskScore===null||cell.riskScore<70)continue
      streetAnchors.push({p,q,mid,len:length,id:r.id,residential:true})
      for(const d of [-4,4,-4.5,4.5]){
        const site={a:[mid[0]-d*y/length,mid[1]+d*x/length],route:r.id,distance:Math.abs(d)}
        if(!check(site,blocks,roads)){
          options.push({...site,streetSegment:[p,q],residential:true})
          break
        }
      }
    }
  }
  for(const b of [...blocks].sort((a,b)=>a.id-b.id)){
    if(b.area<20)continue
    const a=b.center.slice(0,2)
    const market=Math.hypot(a[0]+202,a[1]-122)<=500&&marketAt(a)
    let nearest=null,dist=Infinity
    for(const seg of anchors){
      if(Math.hypot(a[0]-seg.mid[0],a[1]-seg.mid[1])>75+seg.len/2)continue
      const d=geo.distanceTo(a,seg.p,seg.q)
      if(d<=75&&d<dist){dist=d;nearest=seg}
    }
    if(!nearest){
      const cell=map.at(...a,'DAY')
      if(cell&&cell.riskScore!==null&&cell.riskScore>=70){
        for(const seg of streetAnchors){
          if(Math.hypot(a[0]-seg.mid[0],a[1]-seg.mid[1])>75+seg.len/2)continue
          const d=geo.distanceTo(a,seg.p,seg.q)
          if(d<=75&&d<dist){dist=d;nearest=seg}
        }
      }
    }
    if(market||nearest)options.push({roof:b,a,market,route:nearest?.id,distance:nearest?dist:null,residential:!!nearest?.residential})
  }
  return options.map(site=>{
    const mid=site.b?site.a.map((v,i)=>(v+site.b[i])/2):site.a
    const day=map.at(...mid,'DAY'),night=map.at(...mid,'NIGHT')
    let walkShade=0
    if(site.segment){
      site.distance=geo.distanceTo(mid,...site.segment)
      site.market=marketAt(mid)
      // Count only projected shade landing within a nominal 3 m walking strip.
      function onWalk(later){
        let area=0
        for(const key of shadow([site],later,true).cells){
          if(geo.distanceTo(key.split(',').map(Number),...site.segment)<=1.5)area+=.25
        }
        return area
      }
      walkShade=onWalk(grown)
      site.futureShade=site.b||grown?walkShade:onWalk(true)
    }
    return {...site,mid,day,night:night?.temp,nightDelta:night?.delta,warmNights:night?.warmNights,walkShade,futureShade:site.futureShade??0,riskScore:day?.riskScore??0,riskTier:day?.riskTier??null,density:day?.density??0}
  })
}
function planByCounts(sites,{trees=0,corridors=0,roofs=0,focus='risk',grown=false,phase='DAY',maxBudget=null,rates=null,manual=[]}={}){
  const geo=typeof module==='undefined'?{shade,clashes}:require('./shade.js')
  const limits={tree:trees,path:corridors,roof:roofs}
  const counts={tree:0,path:0,roof:0}
  const chosen=[],used=geo.shade(manual.filter(s=>!s.roof&&!s.pavement),grown,true).cells,gains=[]
  let spent=0
  const capOn=Number.isSafeInteger(maxBudget)&&maxBudget>=0&&rates
  let pending=sites.filter(s=>{
    if(exposureTier(s)<=0)return false
    const d=activeDelta(s,phase)
    return Number.isFinite(d)&&d>0
  }).map(site=>({
    site,type:kind(site),cost:rates?quote(site,rates):null,
    cells:site.roof?[]:[...geo.shade([site],grown,true).cells]
  }))
  const order=['path','tree','roof']
  for(;;){
    const before=chosen.length
    for(const type of order){
      if(counts[type]>=limits[type])continue
      let best=null
      for(const entry of pending){
        if(entry.type!==type)continue
        if(capOn&&(entry.cost===null||entry.cost>maxBudget-spent))continue
        const {site,cells}=entry
        const gain=site.roof?site.roof.area:cells.reduce((n,c)=>n+Number(!used.has(c)),0)/4
        if(gain<=0)continue
        const d=activeDelta(site,phase)
        const dSafe=Number.isFinite(d)?d:0
        const warm=Number(dSafe>0)
        const risk=site.riskScore??site.day?.riskScore??0
        const riskBand=Math.floor((risk+Math.min(14,Math.max(0,dSafe)*12))/5)
        const heat=Math.floor(dSafe/.25)
        const tier=exposureTier(site)
        const night=Number(site.warmNights>=4&&site.nightDelta>0)
        const rank=focus==='walkways'?[warm,tier>=2?1:0,riskBand,site.walkShade||gain,night,gain]:
          focus==='heat'?[warm,heat,riskBand,tier,night,gain]:
          [warm,riskBand,heat,tier,night,gain]
        if(!best||outranks(rank,best.rank)){best=entry;best.rank=rank;best.gain=gain}
      }
      if(!best)continue
      chosen.push(best.site);gains.push(best.gain);counts[type]++
      if(best.cost!==null)spent+=best.cost
      pending=pending.filter(e=>!geo.clashes(e.site,best.site))
      for(const c of best.cells)used.add(c)
    }
    if(before===chosen.length)break
  }
  return {chosen,gains,counts,spent}
}
if(typeof module!=='undefined')Object.assign(module.exports,{road,candidates,planByCounts})

// Reasons describe the original pick in plain language.
function explain(site,gain,strategy,grown,phase='DAY'){
  const {day,warmNights,walkShade,futureShade,market,route,roof,b}=site
  const number=value=>value.toLocaleString('en-IN',{maximumFractionDigits:2})
  const useNight=phase==='NIGHT'
  const tempVal=useNight?site.night:day.temp
  const deltaVal=useNight?site.nightDelta:day.delta
  const night=Number.isFinite(warmNights)?warmNights+'/7 nights above average':'night incomplete'
  const heat=!Number.isFinite(tempVal)||!Number.isFinite(deltaVal)?'No reading in this view.':day.id+' · '+tempVal.toFixed(2)+'°C '+(useNight?'night':'afternoon')+' ('+(deltaVal>=0?'+':'')+deltaVal.toFixed(2)+'°C vs average), '+night+'.'
  const place=roof?(market?'Inside market area '+market+'.':number(site.distance)+' m from path/street '+route+'.'):
    b?'Footpath '+route+' · '+number(walkShade)+' m² walking-strip shade.':
    walkShade>0?'Path '+route+' · '+number(walkShade)+' m² immediate walkway shade.':
    futureShade>0?'Path '+route+' · reaches '+number(futureShade)+' m² walkway shade by year 5.':
    'Roadside tree along street '+route+'.'
  const benefit=roof?'Roof footprint '+number(gain)+' m²':'Adds '+number(gain)+' m² gross daytime shade'
  const label={mixed:'Mixed plan',economy:'Area per ₹ within category',maximum:'Largest shade first',equity:'Equity proxy',counts:'Count target'}[strategy]
  return heat+' '+place+' '+label+' ('+(grown?'year 5':'immediate')+') · '+benefit+'.'
}
if(typeof module!=='undefined')Object.assign(module.exports,{explain,exposureTier})

// R5 • keep numbered pins clear of the viewport controls and earlier pins.
function pinPosition([x,y],occupied,width,height){
  for(let radius=31;radius<Math.max(width,height);radius+=30){
    for(let i=0;i<12;i++){
      const angle=i*Math.PI/6
      const u=x+radius*Math.cos(angle),v=y+radius*Math.sin(angle)
      if(u<16||u>width-16||v<65||v>height-60||(u>width-74&&v<100))continue
      if(occupied.every(([a,b])=>Math.hypot(a-u,b-v)>=28))return [u,v]
    }
  }
  return [x,y]
}
if(typeof module!=='undefined')module.exports.pinPosition=pinPosition
