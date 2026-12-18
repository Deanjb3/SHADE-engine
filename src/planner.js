// R3–R5 • one planning contract for the district and the 70 m ward maps.
const SHADEPlan=(()=>{
  const api=typeof module==='undefined'?{quote,kind,recommend,planByCounts,exposureTier}:require('./budget')
  const geometry=typeof module==='undefined'?{clashes,shade}:require('./shade')
  const key=s=>s.roof?'roof:'+s.roof.id:[api.kind(s),s.a.join(','),s.b?.join(',')].join(':')
  function cost(items,rates){
    let n=0
    for(const s of items){
      const c=api.quote(s,rates)
      if(c===null||!Number.isSafeInteger(n+c))return null
      n+=c
    }
    return n
  }
  function resolve({sites=[],rates,cap,mode='budget',enforce=false,strategy='mixed',grown=false,
    phase='DAY',counts={},manual=[],excluded=new Set(),locked=null}){
    phase=phase.toUpperCase()
    const capped=mode==='budget'||enforce
    const reserved=cost(manual,rates)
    let error=''
    if(capped&&(!Number.isSafeInteger(cap)||cap<0))error='Enter a non-negative whole-rupee cap.'
    else if(reserved===null)error='Manual work needs a positive unit rate.'
    else if(capped&&reserved>cap)error='Manual work exceeds the cap by ₹'+(reserved-cap).toLocaleString('en-IN')+'. Remove sites or raise the cap.'
    else if(capped&&!['tree','path','roof'].some(k=>Number.isFinite(rates[k])&&rates[k]>0))error='Enter a positive automatic unit rate.'
    const focus=mode==='counts'?counts.focus:null
    const inScope=s=>focus==='pedestrian'?s.walkShade>0:focus==='residential'?!!s.residential:true
    const options=sites.filter(s=>inScope(s)&&!excluded.has(key(s))&&!manual.some(m=>geometry.clashes(s,m)))
    const validSite=s=>(phase==='NIGHT'?s.nightDelta:s.day?.delta)>0&&api.exposureTier(s)>0
    const equity=mode==='budget'&&strategy==='equity'
    const qualifying=options.filter(s=>validSite(s)&&(!equity||s.priority||s.riskScore>=65))
    const eligible=qualifying.length
    let auto=[],gains=[]
    if(!error){
      const avail=capped?cap-reserved:null
      const keep=locked?.filter(s=>!excluded.has(key(s))&&!manual.some(m=>geometry.clashes(m,s)))
      const keepCost=keep&&cost(keep,rates)
      if(keep&&(!capped||(keepCost!==null&&keepCost<=avail))){
        auto=keep
      }else{
        const result=mode==='budget'?api.recommend(options,rates,avail,strategy,grown,phase,manual):
          api.planByCounts(options,{...counts,grown,phase,maxBudget:avail,rates,manual})
        auto=result.chosen
        gains=result.gains
      }
    }
    const combined=auto.concat(manual),spent=cost(combined,rates)
    if(!error&&spent===null)error='Missing unit rate. Total cannot be verified.'
    if(!error&&capped&&spent>cap)error='Plan exceeds the active cap.'
    const totals={tree:0,path:0,roof:0}
    for(const s of auto)totals[api.kind(s)]++
    const availability={tree:0,path:0,roof:0}
    for(const site of qualifying)availability[api.kind(site)]++
    const missing=[]
    if(mode==='counts')for(const [type,field] of [['tree','trees'],['path','corridors'],['roof','roofs']]){
      const n=counts[field]-totals[type]
      const reason=!availability[type]?'no eligible sites':!Number.isFinite(rates[type])||rates[type]<=0?'missing rate':
        capped&&!qualifying.some(s=>api.kind(s)===type&&api.quote(s,rates)<=cap-spent)?'remaining cap':'site conflicts or limited supply'
      if(n>0)missing.push(n+' '+field+' ('+reason+')')
    }
    let shortfall=missing.length?'Unfilled targets · '+missing.join(', ')+'. Check heat, clearance and available funds.':''
    if(!eligible)shortfall+=equity?' Equity unavailable. No warm high-risk or priority site qualifies with mapped activity.':' No warmer sites with activity evidence qualify after boundary, evidence and exclusion checks.'
    else if(!auto.length&&mode==='budget'&&!error&&!locked)shortfall+=' No priced option fits the remaining balance.'
    if(locked&&auto.some(s=>!validSite(s)))shortfall+=' Held sites include cooler or unobserved locations in this period. Reapply to rank this period.'
    return {auto,gains,combined,spent,valid:!error,error,shortfall,eligible,availability,counts:totals}
  }
  function pack(items){
    return items.map(({a,b,mid,walk,roof,pavement,manual,route})=>({
      a,b,mid:mid??(b?a.map((v,i)=>(v+b[i])/2):a),walk,roofId:roof?.id,pavement:!!pavement,manual:!!manual,route
    }))
  }
  function unpack(items,blocks){
    if(!Array.isArray(items)||items.length>5000)throw Error('Invalid site list')
    const point=p=>Array.isArray(p)&&p.length===2&&p.every(x=>Number.isFinite(x)&&Math.abs(x)<=50000)
    const roofs=new Map(blocks.map(b=>[b.id,b]))
    return items.map(s=>{
      const roof=roofs.get(s.roofId)
      if(s.roofId!=null&&!roof)throw Error('Unknown roof in this dataset')
      const a=roof?roof.center:s.a,b=s.b
      if(!point(a)||s.pavement&&!b||b&&(!point(b)||roof||Math.hypot(b[0]-a[0],b[1]-a[1])<2.999||Math.hypot(b[0]-a[0],b[1]-a[1])>160))throw Error('Invalid site geometry')
      const mid=b?a.map((x,i)=>(x+b[i])/2):a
      const item={a,b,mid,roof,pavement:!!s.pavement,manual:!!s.manual}
      if(s.walk){
        if(!b||!Array.isArray(s.walk)||s.walk.length!==2||!s.walk.every((p,i)=>point(p)&&Math.hypot(...p.map((x,k)=>x-[a,b][i][k]))<=4))throw Error('Invalid walking strip')
        item.walk=s.walk
      }
      if(s.route!=null&&/^[\w.-]{1,100}$/.test(String(s.route)))item.route=typeof s.route==='number'?s.route:String(s.route)
      return item
    })
  }
  return {key,cost,resolve,pack,unpack}
})()
if(typeof module!=='undefined')module.exports=SHADEPlan
