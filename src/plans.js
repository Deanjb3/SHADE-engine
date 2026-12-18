// R3–R5 • portable local drafts and a print view of exactly one resolved plan.
function verifyDraftCost(d,items) {
  const cost=SHADEPlan.cost(items,d.rates)
  if(cost===null || ((d.mode==='budget'||d.enforce) && (!Number.isSafeInteger(d.cap)||cost>d.cap))) throw Error('Invalid plan price or cap')
  return cost
}

;(()=>{
  const version='SHADE/1'
  const source='ECOSTRESS-2025-26/145243/pilot320'
  const money=n=>'₹'+n.toLocaleString('en-IN')
  const fields=['ward','phase','mode','rates','strategy','counts','grown','locked','cap','enforce','scale','nightContrast','flux','boundary','repeated','excluded','layer','matched']
  function encode(d) {
    const values=Object.fromEntries(fields.map(key=>[key,d[key]]))
    return JSON.stringify({version,source,...values,items:SHADEPlan.pack(d.items)},null,2)
  }
  function validate(d,ward){
    if(d?.version!==version||d.source!==source||!['DAY','NIGHT'].includes(d.phase)||
       !['counts','budget'].includes(d.mode)||!['enforce','locked','grown'].every(k=>typeof d[k]==='boolean')||
       !(ward?Number.isInteger(d.ward)&&d.ward>=1&&d.ward<=198:d.ward===null)||
       !['trees','corridors','roofs'].every(k=>Number.isInteger(d.counts?.[k])&&d.counts[k]>=0&&d.counts[k]<=5000)||
       !Array.isArray(d.excluded)||!d.excluded.every(k=>typeof k==='string'&&k.length<500)||
       !Array.isArray(d.items)||!d.items.length||d.items.length>5000||
       !['tree','path','roof','pavement'].every(k=>d.rates?.[k]===null||Number.isFinite(d.rates?.[k])&&d.rates[k]>0)||
       d.cap!==null&&(!Number.isSafeInteger(d.cap)||d.cap<0)) throw Error('Invalid draft or dataset version')
  }
  function append(parent,tag,txt){
    const node=document.createElement(tag)
    if(txt!=null)node.textContent=txt
    parent.append(node)
    return node
  }
  const position=s=>s.mid || (s.b ? s.a.map((v,i)=>(v+s.b[i])/2) : s.a)
  function map(report,d) {
    const canvas=append(report,'canvas')
    canvas.width=1400
    canvas.height=360
    const g=canvas.getContext('2d')
    const sites=d.items.map(position)
    const xs=sites.map(p=>p[0]),ys=sites.map(p=>p[1])
    const cx=(Math.max(...xs)+Math.min(...xs))/2,cy=(Math.max(...ys)+Math.min(...ys))/2
    const z=Math.min(1320/Math.max(280,Math.max(...xs)-Math.min(...xs)),288/Math.max(140,Math.max(...ys)-Math.min(...ys)))
    const xy=([x,y])=>[700+(x-cx)*z,180+(y-cy)*z]
    g.fillStyle='#eff4f2'
    g.fillRect(0,0,1400,360)
    for(const road of d.idx?.roads||districtMap.roads){
      g.strokeStyle='#bfcec9'
      g.lineWidth=2
      g.beginPath()
      for(const p of road.pts||road.coords) g.lineTo(...xy(p))
      g.stroke()
    }
    const used=[]
    sites.forEach((site,i)=>{
      const [x,y]=xy(site)
      const [u,v]=pinPosition([x,y],used,1400,360)
      used.push([u,v])
      g.strokeStyle=g.fillStyle='#124e40'
      g.beginPath();g.moveTo(x,y);g.lineTo(u,v);g.stroke()
      g.beginPath();g.arc(x,y,5,0,Math.PI*2);g.fill()
      g.beginPath();g.arc(u,v,15,0,Math.PI*2);g.fill()
      g.fillStyle='white';g.font='bold 18px sans-serif';g.textAlign='center'
      g.fillText(String(i+1),u,v+6)
    })
    g.fillStyle='#124e40';g.textAlign='left';g.font='bold 22px sans-serif'
    g.fillText('N ↑',12,30)
    const metres=10**Math.floor(Math.log10(200/z))
    g.fillRect(18,334,metres*z,4);g.fillText(metres+' m',18,326)
  }
  function print(d) {
    const total=verifyDraftCost(d,d.items)
    document.getElementById('printPlan')?.remove()
    const report=append(document.body,'section')
    report.id='printPlan'
    const place=d.ward?'Ward '+d.ward+' · '+d.idx.cells[0].wardName:'Yeshwanthpur · '+d.boundary
    append(report,'h1','SHADE / '+place)
    const day=d.phase==='DAY'
    append(report,'p',[new Date().toISOString().slice(0,10),version,day?'Day':'Night what-if',d.mode==='budget'?d.strategy:'Custom counts · '+d.counts.focus,
      d.grown?'Year 5':'Immediate',d.locked?'Locked sites':'Adaptive sites',d.items.length+' sites'].join(' · '))
    append(report,'h2',money(total)+(d.mode==='budget'||d.enforce?' of '+money(d.cap)+' cap':' · uncapped')+' · provisional installation estimate')
    const k=summarizeCooling(d.sim)
    append(report,'p',format(k.totalShadeArea)+' m² ground shade · '+format(k.totalRoofArea)+' m² roof · '+format(k.totalPavementArea)+' m² pavement supported · '+
      format(d.sim.excludedRoofArea+d.sim.excludedGroundArea)+' m² excluded · '+format(k.totalWatts/1000)+' kW avoided · '+k.cellsCooled+
      ' cells with modeled change · '+(k.peakDrop?nightDifference(k.peakDrop):'0°C')+' largest cell change')
    append(report,'p',day?'Illustrative local contrasts × '+d.scale+' · 60° reference sun · '+d.flux+' W/m² · reflectance gain 0.30.':
      'Hypothetical '+d.nightContrast+'°C contrast on treated surfaces. No solar credit. Night cooling has not been measured.')
    map(report,d)
    const table=append(report,'table')
    const head=append(append(table,'thead'),'tr')
    for(const title of ['#','Site / quantity','Latitude, longitude','Selection / verify on site','Marginal effect','Estimate'])append(head,'th',title)
    const tbody=append(table,'tbody')
    d.items.forEach((s,i)=>{
      const tr=append(tbody,'tr')
      const key=kind(s),mid=position(s),c=d.sim.contributions[i]
      const obs=d.idx?d.idx.lookup(...mid,d.phase):thermal.at(...mid,d.phase)
      const coordinates=p=>(d.idx?d.idx.toLatLon(p):[13.017-p[1]/110630,77.547+p[0]/108478]).map(n=>n.toFixed(6)).join(', ')
      const check={roof:'ownership, condition',tree:'soil, utilities',path:'walkway, access',pavement:'paving, glare'}[key]
      const reason=(s.manual?'Manual':'Planned · '+(s.market?'market':s.surface||'route proximity'))+
        ' · '+(obs?.id??'unobserved')+(obs?.delta!=null?' '+signed(obs.delta)+'°C':'')+' · '+(obs?.riskTier||'unrated')+' risk. Check '+check
      for(const text of [i+1,key+' '+(s.roof?.id??s.route??'')+' · '+format(quantity(s))+' '+({roof:'m²',tree:'tree',path:'m',pavement:'m²'})[key],
        coordinates(s.a)+(s.b?' → '+coordinates(s.b):''),reason,
        format(c.shadeArea+c.roofArea+c.pavementArea)+' m² · '+(c.peakDrop?nightDifference(c.peakDrop):'0°C')+' max',money(quote(s,d.rates))])append(tr,'td',text)
    })
    append(report,'p','Illustrative rates, Dec 2026 · '+Object.entries(d.rates).map(([k,v])=>k+' '+(v?money(v):'unpriced')).join(' · ')+'. Round up once per site. Overlapping ground uses the strongest local contrast. Verify shade, occupancy, costs and access before use.')
    append(report,'p','NASA ECOSTRESS surface temperature · '+(d.ward?'2025–26 · 70 m · Overture Maps':'Mar–Apr 2025 · 100 m · two afternoons and seven nights')+
      ' · ESA WorldCover · Census 2011 · © OpenStreetMap contributors (ODbL). See NOTICES.md. Scenarios are unvalidated. Satellite uncertainty can exceed modeled changes.')
    document.body.classList.add('printing')
    window.print()
  }
  window.addEventListener('afterprint',()=>{
    document.body.classList.remove('printing')
    document.getElementById('printPlan')?.remove()
  })
  for(const prefix of ['pilot','ward']){
    const ward=prefix==='ward'
    const api=()=>window[prefix+'Draft']
    const message=$(prefix+'Message'),input=$(prefix+'Load')
    function run(action){
      return async()=>{
        message.textContent=''
        try{await action()}catch(e){message.textContent=e.message}
      }
    }
    function snapshot(){
      const d=api().snapshot()
      if(!d.valid||!d.items.length) throw Error('Resolve the plan and add at least one placement first.')
      return d
    }
    $(prefix+'Save').onclick=run(()=>{
      const d=snapshot(),file=encode(d)
      validate(JSON.parse(file),ward)
      const link=document.createElement('a')
      link.href=URL.createObjectURL(new Blob([file],{type:'application/json'}))
      link.download='SHADE-'+(d.ward?'ward-'+d.ward:'pilot')+'.json'
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),30000)
      message.textContent='Draft downloaded.'
    })
    $(prefix+'Open').onclick=()=>input.click()
    input.onchange=run(async()=>{
      const file=input.files[0]
      input.value=''
      if(!file)return
      if(file.size>4000000)throw Error('Invalid draft size')
      const d=JSON.parse(await file.text())
      validate(d,ward)
      await api().restore(d)
      message.textContent='Restored '+d.items.length+' sites.'
    })
    $(ward?'wardPrint':'printBtn').onclick=run(()=>print(snapshot()))
  }
})()
