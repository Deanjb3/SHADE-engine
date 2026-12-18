// Citywide 198-ward Bengaluru heatmap, ERA5 weather, Census explorer & synchronized Before/After Leaflet Ward Simulator
const bengaluruCity=(()=>{
  const data=typeof module==='undefined'?cityData:require('../data/city-data.js')
  const rasters=typeof module==='undefined'?(typeof cityRasters!=='undefined'?cityRasters:null):require('../data/city-rasters.js')
  const wSim=typeof module==='undefined'?(typeof wardSimulator!=='undefined'?wardSimulator:null):require('./ward_sim.js')
  const shadeMod=typeof module==='undefined'?(typeof shade!=='undefined'?{shade,conflict,clashes,polygonContains,distanceTo}:null):require('./shade.js')
  const round=(n,d=2)=>Math.round(n*10**d)/10**d
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))
  const byNo=new Map(data.wards.map((w,i)=>[w.ward,{...w,_idx:i}]))
  const hm=data.heatmap

  let decoded=null
  function decodeB64Bytes(b64){
    if(typeof Buffer!=='undefined')return Uint8Array.from(Buffer.from(b64,'base64'))
    const bin=atob(b64)
    const out=new Uint8Array(bin.length)
    for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i)
    return out
  }
  function ensureRasters(){
    if(decoded||!rasters)return decoded
    function hundredths(key){
      const bytes=decodeB64Bytes(rasters[key+'100B64'])
      const buf=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
      return Float64Array.from({length:buf.byteLength/2},(_,i)=>{
        const n=buf.getInt16(2*i,true)
        return n===-32768?NaN:n/100
      })
    }
    decoded={
      w:rasters.w,h:rasters.h,
      wardMask:decodeB64Bytes(rasters.wardMaskB64),
      dayAnom:hundredths('dayAnom'),nightAnom:hundredths('nightAnom'),
      dayTemp:hundredths('dayTemp'),nightTemp:hundredths('nightTemp'),
      dayMask:decodeB64Bytes(rasters.dayMaskB64),nightMask:decodeB64Bytes(rasters.nightMaskB64),
      warmNights:decodeB64Bytes(rasters.warmNightsB64),
      builtPct:decodeB64Bytes(rasters.builtPctB64),
      treePct:decodeB64Bytes(rasters.treePctB64),
    }
    return decoded
  }

  function cellLatLon(r,c){
    const terms=[1,r,c,r*r,r*c,c*c,r*r*r,r*r*c,r*c*c,c*c*c]
    let lat=0,lon=0
    for(let i=0;i<terms.length;i++){
      lat+=rasters.projection[i][0]*terms[i]
      lon+=rasters.projection[i][1]*terms[i]
    }
    return [lat,lon]
  }
  function dateTable(passes){
    return Array.from({length:256},(_,mask)=>Object.freeze(passes.filter((p,i)=>mask&(1<<i)).map(p=>p.ist)))
  }
  const dayTable=dateTable(data.passes.day),nightTable=dateTable(data.passes.night)

  function wardPixels(wno){
    const w=byNo.get(wno)
    const R=ensureRasters()
    if(!w||!R||!w.rbox)return []
    const [r0,c0,r1,c1]=w.rbox
    const target=w._idx+1
    const out=[]
    for(let r=r0;r<=r1;r++){
      for(let c=c0;c<=c1;c++){
        const k=r*R.w+c
        if(R.wardMask[k]!==target)continue
        const [lat,lon]=cellLatLon(r,c)
        const dayDates=dayTable[R.dayMask[k]],nightDates=nightTable[R.nightMask[k]]
        const built=R.builtPct[k]===255?null:R.builtPct[k]
        const tree=R.treePct[k]===255?null:R.treePct[k]
        const dayAnom=dayDates.length?R.dayAnom[k]:null
        const nightAnom=nightDates.length?R.nightAnom[k]:null
        out.push({
          id:`r${r}c${c}`,
          r,c,lat,lon,built,tree,dayAnom,nightAnom,
          corners:[cellLatLon(r-.5,c-.5),cellLatLon(r-.5,c+.5),cellLatLon(r+.5,c+.5),cellLatLon(r+.5,c-.5)],
          dayTemp:dayDates.length?R.dayTemp[k]:null,nightTemp:nightDates.length?R.nightTemp[k]:null,
          dayDates,nightDates,dayCount:dayDates.length,nightCount:nightDates.length,
          warmNights:nightDates.length?R.warmNights[k]:null,
        })
      }
    }
    return out
  }

  const GRID_COLORS=['#1344b3','#1674c0','#27a8d7','#58d2c8','#f8f1ac','#ffbd56','#ff863d','#e63631','#a50e39']
  function gridTint(delta){
    const index=Math.max(0,Math.min(8,4+4*delta))
    const lo=Math.floor(index),hi=Math.ceil(index)
    if(lo===hi)return GRID_COLORS[lo]
    return '#'+[1,3,5].map(start=>{
      const ch=i=>parseInt(GRID_COLORS[i].slice(start,start+2),16)
      return Math.round(ch(lo)*(hi-index)+ch(hi)*(index-lo)).toString(16).padStart(2,'0')
    }).join('')
  }

  const lerpRgb=(a,b,t)=>{
    const k=clamp(t,0,1)
    return [Math.round(a[0]+(b[0]-a[0])*k),Math.round(a[1]+(b[1]-a[1])*k),Math.round(a[2]+(b[2]-a[2])*k)]
  }
  const rgbToHex=([r,g,b])=>'#'+[r,g,b].map(x=>x.toString(16).padStart(2,'0')).join('')
  const lerpHex=(c1,c2,t)=>{
    const p=h=>[parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)]
    return rgbToHex(lerpRgb(p(c1),p(c2),t))
  }

  const STOP_COLD_DEEP=[29,78,216]
  const STOP_COOL_CYAN=[56,189,248]
  const STOP_NEUTRAL=[254,243,199]
  const STOP_WARM_ORANGE=[249,115,22]
  const STOP_HOT_CRIMSON=[153,27,27]

  function heatRgb(anom,span=2.8){
    if(!Number.isFinite(anom))return [226,232,240]
    const u=clamp(anom/span,-1,1)
    if(u<=-0.4)return lerpRgb(STOP_COOL_CYAN,STOP_COLD_DEEP,(-u-0.4)/0.6)
    if(u<0)return lerpRgb(STOP_NEUTRAL,STOP_COOL_CYAN,-u/0.4)
    if(u<=0.45)return lerpRgb(STOP_NEUTRAL,STOP_WARM_ORANGE,u/0.45)
    return lerpRgb(STOP_WARM_ORANGE,STOP_HOT_CRIMSON,(u-0.45)/0.55)
  }

  function exposureRgb(score01){
    const s=clamp(score01,0,1)
    if(s<0.33)return lerpRgb([219,234,254],[253,230,138],s/0.33)
    if(s<0.68)return lerpRgb([253,230,138],[234,88,12],(s-0.33)/0.35)
    return lerpRgb([234,88,12],[136,19,55],(s-0.68)/0.32)
  }

  const maxDens=Math.max(...data.wards.map(w=>w.density))||1
  const maxChildDens=Math.max(...data.wards.map(w=>w.childDensity||0))||1
  const maxWorkerDens=Math.max(...data.wards.map(w=>w.workerDensity||0))||1

  function censusFactor(w,censusWeight='none'){
    if(!w||censusWeight==='none')return 1
    if(censusWeight==='density')return clamp(w.density/(maxDens*0.65),0.08,1.25)
    if(censusWeight==='child')return clamp((w.childDensity||0)/(maxChildDens*0.65),0.08,1.25)
    if(censusWeight==='worker')return clamp((w.workerDensity||0)/(maxWorkerDens*0.65),0.08,1.25)
    return 1
  }

  function cellExposure(cellAnom,ward,censusWeight='density'){
    if(!Number.isFinite(cellAnom)||!ward)return null
    const heat01=clamp((cellAnom+1.5)/4.0,0.02,1.0)
    const cf=censusFactor(ward,censusWeight==='none'?'density':censusWeight)
    return clamp(heat01*(0.28+0.72*cf),0,1)
  }

  function wardExposureScore(w,phase='night',censusWeight='density'){
    if(!w)return null
    const a=phase==='day'?w.dayAnom:w.nightAnom
    if(!Number.isFinite(a))return null
    const e=cellExposure(a,w,censusWeight)
    return e===null?null:Math.round(e*100)
  }

  function cellAt(gx,gy){
    if(gx<0||gy<0||gx>=hm.nx||gy>=hm.ny)return null
    const k=gy*hm.nx+gx
    const widx=hm.wardIdx[k]
    const w=widx>=0?data.wards[widx]:null
    const dayAnom=hm.dayAnom10[k]===null?null:hm.dayAnom10[k]/10
    const nightAnom=hm.nightAnom10[k]===null?null:hm.nightAnom10[k]/10
    return {
      gx,gy,ward:w,dayAnom,nightAnom,
      dayTemp:hm.dayTemp[k],nightTemp:hm.nightTemp[k],
      dayDates:dayTable[hm.dayMask[k]],nightDates:nightTable[hm.nightMask[k]],
    }
  }

  function tint(w,layer='night'){
    if(!w)return '#e5e7eb'
    if(layer==='night')return rgbToHex(heatRgb(w.nightAnom,2.2))
    if(layer==='day')return rgbToHex(heatRgb(w.dayAnom,2.0))
    if(layer==='exposure')return rgbToHex(exposureRgb((wardExposureScore(w,'night','density')||0)/100))
    if(layer==='risk'){
      if(!Number.isFinite(w.riskScore))return '#dfe4ea'
      if(w.riskScore>=65)return lerpHex('#ea580c','#991b1b',(w.riskScore-65)/25)
      if(w.riskScore>=45)return lerpHex('#fde68a','#f97316',(w.riskScore-45)/20)
      return lerpHex('#d8f3dc','#74c69d',(w.riskScore-20)/25)
    }
    if(layer==='built')return lerpHex('#f3efe6','#8c2d19',(w.builtPct-25)/75)
    if(layer==='trees')return lerpHex('#f1f5f0','#1b4332',w.treePct/45)
    if(layer==='density')return lerpHex('#fef3c7','#9f1239',(Math.min(w.density,65000)-2000)/63000)
    return '#e5e7eb'
  }

  function legend(layer='day',censusWeight='none'){
    const isDay=layer==='day'
    const ref=isDay?data.dayRefC:data.nightRefC
    if(layer==='exposure'||(censusWeight!=='none'&&(layer==='day'||layer==='night'))){
      const label=censusWeight==='child'?'Children 0–6 density':censusWeight==='worker'?'Worker density':'Total Census density'
      return {
        title:`Hot × Census Exposure (${isDay?'Afternoon':'Night'} heat weighted by ${label})`,
        low:'Low heat / low density',mid:'Moderate overlap',high:'Extreme heat × dense population',
        grad:'linear-gradient(90deg,#dbeafe,#fde68a,#ea580c,#881337)',
      }
    }
    if(layer==='day'||layer==='night'){
      const span=isDay?3.2:2.4
      return {
        title:`${isDay?'Daytime':'Nighttime'} surface anomaly (~274 m · matched city means · all-pass mean ${ref}°C)`,
        low:`≤ −${span}°C`,mid:'City mean',high:`≥ +${span}°C`,
        grad:'linear-gradient(90deg,#1d4ed8,#38bdf8,#fef3c7,#f97316,#991b1b)',
      }
    }
    if(layer==='risk')return {title:'Composite Ward Heat Risk Score (Thermal + Built/Trees + Census)',low:'Low (<45)',mid:'Moderate (45–64)',high:'High (≥65)',grad:'linear-gradient(90deg,#74c69d,#fde68a,#f97316,#991b1b)'}
    if(layer==='built')return {title:'Built-up impervious share (ESA WorldCover 10 m, Class 50)',low:'≤25%',mid:'60%',high:'≥95%',grad:'linear-gradient(90deg,#f3efe6,#d97757,#8c2d19)'}
    if(layer==='trees')return {title:'Tree cover % (ESA WorldCover 10 m, Class 10)',low:'0%',mid:'20%',high:'≥45%',grad:'linear-gradient(90deg,#f1f5f0,#74c69d,#1b4332)'}
    return {title:'Population density (2011 Census / UTM-projected km²)',low:'≤2,000/km²',mid:'30,000/km²',high:'≥65,000/km²',grad:'linear-gradient(90deg,#fef3c7,#fb7185,#9f1239)'}
  }

  function rank(metric='riskScore',limit=198){
    const key=metric==='night'?'nightAnom':metric==='day'?'dayAnom':metric==='risk'?'riskScore':metric==='built'?'builtPct':metric==='trees'?'treePct':metric==='density'?'density':metric
    const copy=data.wards.slice().sort((a,b)=>{
      const va=Number.isFinite(a[key])?a[key]:-Infinity
      const vb=Number.isFinite(b[key])?b[key]:-Infinity
      return vb-va||a.ward-b.ward
    })
    return copy.slice(0,limit)
  }

  function filter({query='',tier='all',pilotOnly=false}={}){
    const q=String(query).trim().toLowerCase()
    return data.wards.filter(w=>{
      if(pilotOnly&&!w.pilot)return false
      if(tier!=='all'&&w.riskTier!==tier)return false
      if(!q)return true
      return String(w.ward)===q||w.name.toLowerCase().includes(q)||(w.const||'').toLowerCase().includes(q)
    })
  }

  function summaryStats(){
    const high=data.wards.filter(w=>w.riskTier==='High').length
    const mod=data.wards.filter(w=>w.riskTier==='Moderate').length
    const low=data.wards.filter(w=>w.riskTier==='Low').length
    const nightTop=rank('nightAnom',1)[0]
    const riskTop=rank('riskScore',1)[0]
    return {
      wardCount:data.wardCount,
      totalAreaKm2:data.totalAreaKm2,
      totalPop:data.totalPop,
      high,mod,low,
      dayPassCount:data.passes.day.length,
      nightPassCount:data.passes.night.length,
      correlations:data.correlations,
      weather:data.weather,
      dayRefC:data.dayRefC,
      nightRefC:data.nightRefC,
      heatmapShape:{nx:hm.nx,ny:hm.ny,cellM:hm.cellM},
      rasterShape:rasters?{w:rasters.w,h:rasters.h,cellM:rasters.cellM}:null,
      nightTopWard:nightTop?`W${nightTop.ward} ${nightTop.name}`:null,
      riskTopWard:riskTop?`W${riskTop.ward} ${riskTop.name}`:null,
    }
  }

  function mount(){
    if(typeof document==='undefined')return
    const svg=document.getElementById('citySvg')
    const canvas=document.getElementById('cityHeatCanvas')
    const stage=document.getElementById('cityStage')
    if(!svg)return

    const layerSel=document.getElementById('cityLayer')
    const censusSel=document.getElementById('cityCensusWeight')
    const tierSel=document.getElementById('cityTier')
    const sortSel=document.getElementById('citySort')
    const searchEl=document.getElementById('citySearch')
    const pilotCb=document.getElementById('cityPilotHighlight')
    const bordersCb=document.getElementById('cityBorders')
    const legendEl=document.getElementById('cityLegend')
    const wxBanner=document.getElementById('cityWeatherBanner')
    const detailEl=document.getElementById('cityDetail')
    const hoverTip=document.getElementById('cityHoverTip')
    const rowsEl=document.getElementById('cityRows')
    const statsEl=document.getElementById('cityHeadline')
    const zoomInBtn=document.getElementById('cityZoomIn')
    const zoomOutBtn=document.getElementById('cityZoomOut')
    const zoomResetBtn=document.getElementById('cityZoomReset')

    const beforeMapEl=document.getElementById('wardBeforeMap')
    const afterMapEl=document.getElementById('wardLeafletMap')
    const beforeTempEl=document.getElementById('wardBeforeTemp')
    const afterLabelEl=document.getElementById('wardAfterLabel')
    const afterTempEl=document.getElementById('wardAfterTemp')
    const wardLegendEl=document.getElementById('wardHeatLegend')
    const wardTitleEl=document.getElementById('wardLeafletTitle')
    const wardSubEl=document.getElementById('wardLeafletSub')
    const wardStatusEl=document.getElementById('wardLeafletStatus')
    const wardFitBtn=document.getElementById('wardFitBtn')
    const wardZoomZoneBtn=document.getElementById('wardZoomZone')
    const wardHeatModeSel=document.getElementById('wardHeatMode')
    const wardHeatStyleSel=document.getElementById('wardHeatStyle')
    const wardShowHeatCb=document.getElementById('wardShowHeat')
    const wardShowBuildingsCb=document.getElementById('wardShowBuildings')
    const wardShowRoadsCb=document.getElementById('wardShowRoads')
    const wardShowTreesCb=document.getElementById('wardShowTrees')
    const wardShowTilesCb=document.getElementById('wardShowTiles')

    const wardModeBudgetBtn=document.getElementById('wardModeBudget')
    const wardModeCountsBtn=document.getElementById('wardModeCounts')
    const wardBudgetBar=document.getElementById('wardBudgetBar')
    const wardCountsBar=document.getElementById('wardCountsBar')
    const wardResearchScale=document.getElementById('wardResearchScale')
    const wardFlux=document.getElementById('wardFlux')
    const wardMatched=document.getElementById('wardMatched')
    const cellPicker=document.getElementById('wardCellPicker')
    const cellAction=document.getElementById('wardCellAction')
    const wardGrownCb=document.getElementById('wardGrown')
    const wardLockPlanCb=document.getElementById('wardLockPlan')
    const wardStrategySel=document.getElementById('wardStrategy')
    const wardBudgetInput=document.getElementById('wardBudgetInput')
    const wardTreeRateEl=document.getElementById('wardTreeRate')
    const wardPathRateEl=document.getElementById('wardPathRate')
    const wardRoofRateEl=document.getElementById('wardRoofRate')
    const wardPavementRateEl=document.getElementById('wardPavementRate')
    const wardBudgetStatus=document.getElementById('wardBudgetStatus')
    const wardFocusSel=document.getElementById('wardFocus')
    const wardTreesCountEl=document.getElementById('wardTreesCount')
    const wardCorridorsCountEl=document.getElementById('wardCorridorsCount')
    const wardRoofsCountEl=document.getElementById('wardRoofsCount')
    const wardTreesValEl=document.getElementById('wardTreesVal')
    const wardCorridorsValEl=document.getElementById('wardCorridorsVal')
    const wardRoofsValEl=document.getElementById('wardRoofsVal')
    const wardEnforceCap=document.getElementById('wardEnforceCap')
    const wardRunPlanBtn=document.getElementById('wardRunPlanBtn')
    const wardPresetClearBtn=document.getElementById('wardPresetClear')

    const wardUndoBtn=document.getElementById('wardUndoManual')
    const wardClearManualBtn=document.getElementById('wardClearManual')
    const wardRestoreRemovedBtn=document.getElementById('wardRestoreRemoved')
    const wardSimHint=document.getElementById('wardSimHint')
    const wardNightWhatIf=document.getElementById('wardNightWhatIf')
    const wardNightContrast=document.getElementById('wardNightContrast')
    const wardNightSummary=document.getElementById('wardNightSummary')
    const wardShowNightPeak=document.getElementById('wardShowNightPeak')
    const wardToDayBtn=document.getElementById('wardToDayBtn')
    const wardCellStatsEl=document.getElementById('wardCellStats')
    const wardTempBannerEl=document.getElementById('wardTempBanner')
    const wardScheduleRowsEl=document.getElementById('wardScheduleRows')
    const wardScheduleTotalEl=document.getElementById('wardScheduleTotal')

    // Ensure browser session/bfcache restore never overrides calibrated defaults silently
    if(wardNightContrast)wardNightContrast.value='1'
    if(wardHeatModeSel)wardHeatModeSel.value='day'

    const fmtNum=v=>Math.round(v).toLocaleString('en-IN')
    const nightDiffText=drop=>drop<0.001?'↓ <0.001°C':'−'+drop.toFixed(drop<0.01?3:2)+'°C'
    function setSimHint(msg,tone='',unlockCap=false){
      if(!wardSimHint)return
      wardSimHint.className=tone?`ward-sim-hint ${tone}`:'ward-sim-hint'
      if(unlockCap){
        wardSimHint.innerHTML=''
        const sp=document.createElement('span')
        sp.textContent=msg
        const btn=document.createElement('button')
        btn.type='button'
        btn.className='ward-inline-unlock'
        btn.textContent='Switch to Custom Mode (unlock cap)'
        btn.onclick=()=>{
          const st=getWardState(selectedWard)
          st.planMode='counts'
          if(wardEnforceCap)wardEnforceCap.checked=false
          setSimHint('Switched to Custom Count Mode (budget cap unlocked) — click the map to place freely.','ok')
          renderWardLeaflet(selectedWard,false,false)
        }
        wardSimHint.append(sp,btn)
      }else{
        wardSimHint.textContent=msg
      }
    }
    const toolButtons=[
      ['inspect',document.getElementById('wardToolInspect')],
      ['tree',document.getElementById('wardToolTree')],
      ['corridor',document.getElementById('wardToolCorridor')],
      ['roof',document.getElementById('wardToolRoof')],
      ['pavement',document.getElementById('wardToolPavement')],
      ['remove',document.getElementById('wardToolRemove')],
    ]

    const s=summaryStats()
    if(statsEl){
      statsEl.innerHTML=`
        <div class="kpi"><small>Bengaluru Extent</small><strong>${s.wardCount} wards</strong><span>${s.totalAreaKm2.toLocaleString('en-IN')} km² · ${(s.totalPop/1e6).toFixed(2)}M residents</span></div>
        <div class="kpi"><small>High-Risk Wards</small><strong>${s.high} of ${s.wardCount}</strong><span>${s.mod} Moderate · ${s.low} Low vulnerability</span></div>
        <div class="kpi"><small>Thermal Range (Hot ↔ Cold)</small><strong>${s.dayRefC}°C day</strong><span>${s.nightRefC}°C night surface baseline (~${Math.round(hm.cellM)} m)</span></div>
        <div class="kpi"><small>Built-Up &amp; Tree Drivers</small><strong>r = +${s.correlations.nightBuilt.toFixed(2)}</strong><span>Night built association · r = ${s.correlations.dayTree.toFixed(2)} day tree association</span></div>
      `
    }

    const [,,svgW,svgH]=data.viewBox
    const pad=data.pad||12
    svg.setAttribute('viewBox',data.viewBox.join(' '))
    if(canvas){
      canvas.width=svgW
      canvas.height=Math.round(svgH)
    }

    const offscreen=document.createElement('canvas')
    offscreen.width=hm.nx
    offscreen.height=hm.ny
    const offCtx=offscreen.getContext('2d')

    const ns='http://www.w3.org/2000/svg'
    const pathMap=new Map()
    let selectedWard=68
    let selectedCellId=null
    let activeTool='inspect'
    let anchor=null
    let hoverLatLon=null
    let zoom=1,panX=0,panY=0

    const wardIndexCache=new Map()
    const wardLoadPromises=new Map()
    const wardPlans=new Map()

    function getWardState(wno){
      if(!wardPlans.has(wno)){
        wardPlans.set(wno,{
          planMode:'budget',
          hasPlan:false,
          rawAuto:[],
          rawGains:[],
          history:[],manualItems:[],
          excludedKeys:new Set(),
          lastSim:null,
          lastCombined:[],
        })
      }
      return wardPlans.get(wno)
    }

    const siteKey=site=>SHADEPlan.key(site)
    let generation=0,lastWard=null,pendingDraw=0,lastContext=null
    function refreshGeometry(){
      if(pendingDraw)return
      pendingDraw=requestAnimationFrame(()=>{
        pendingDraw=0
        if(!lastContext||lastContext.wno!==selectedWard)return
        populateWardPane(beforePane,lastContext)
        populateWardPane(afterPane,lastContext)
      })
    }
    function settings(st){
      return {
        mode:st.planMode,cap:readCap(),rates:readRates(),enforce:wardEnforceCap.checked,matched:wardMatched.checked,
        counts:{trees:+wardTreesCountEl.value,corridors:+wardCorridorsCountEl.value,roofs:+wardRoofsCountEl.value,focus:wardFocusSel.value},
        strategy:wardStrategySel.value,locked:wardLockPlanCb.checked,
        phase:wardHeatModeSel.value==='night'?'NIGHT':'DAY',grown:wardGrownCb.checked,
        scale:+wardResearchScale.value,flux:Number(wardFlux?.value??854),nightContrast:+wardNightContrast.value,
      }
    }
    function blockOutputs(message){
      lastContext=null
      cellPicker.disabled=cellAction.disabled=true
      cellPicker.replaceChildren()
      for(const p of [beforePane,afterPane]){
        for(const k in p)if(k.endsWith('Group'))p[k].clearLayers()
        if(p.heatLayer){p.map.removeLayer(p.heatLayer);p.heatLayer=null}
        p.map.closePopup()
      }
      for(const el of [beforeTempEl,afterTempEl,wardCellStatsEl,wardBudgetStatus,wardTempBannerEl,wardNightSummary,...document.querySelectorAll('[id^="wKpi"]')])if(el)el.textContent='—'
      wardScheduleRowsEl.replaceChildren()
      wardScheduleTotalEl.replaceChildren()
      for(const name of ['wardPrint','wardSave','wardShowNightPeak']){const el=document.getElementById(name);if(el)el.disabled=true}
      wardStatusEl.textContent=message
    }

    function readRates(){
      const val=el=>{const v=parseFloat(el?.value);return Number.isFinite(v)&&v>0?v:null}
      return {
        tree:val(wardTreeRateEl),
        path:val(wardPathRateEl),
        roof:val(wardRoofRateEl),
        pavement:val(wardPavementRateEl),
      }
    }

    function readCap(){
      return wardUI.cap(wardBudgetInput.value)
    }

    window.__hlWardData=function(wno,payload){
      const px=wardPixels(wno)
      const idx=wSim?wSim.prepareWardIndex(payload,px,byNo.get(wno)||null):null
      if(!idx)return
      idx.displayPixels=px
      wardIndexCache.set(wno,idx)
      if(wardIndexCache.size>6){
        const oldest=[...wardIndexCache.keys()].find(k=>k!==selectedWard)
        wardIndexCache.delete(oldest)
        const stale=wardPlans.get(oldest)
        if(stale){stale.lastSim=null;stale.lastCombined=[];stale.hasPlan=false}
      }
      const resolver=wardLoadPromises.get(wno)?.resolve
      if(resolver)resolver(idx)
    }

    function loadWardIndex(wno){
      if(wardIndexCache.has(wno))return Promise.resolve(wardIndexCache.get(wno))
      if(wardLoadPromises.has(wno))return wardLoadPromises.get(wno).promise
      let resolveFn
      const promise=new Promise(res=>{resolveFn=res})
      wardLoadPromises.set(wno,{promise,resolve:resolveFn})
      const sc=document.createElement('script')
      sc.src=`data/wards/w${String(wno).padStart(3,'0')}.js`
      sc.async=true
      sc.onerror=sc.onload=()=>{
        if(wardLoadPromises.get(wno)?.promise===promise)wardLoadPromises.delete(wno)
        resolveFn(wardIndexCache.get(wno)??null)
        sc.remove()
      }
      document.head.appendChild(sc)
      return promise
    }

    let currentFitBounds=null
    let syncing=false

    function createWardPane(el,isAfter){
      if(!el||typeof L==='undefined')return null
      const map=L.map(el,{zoomControl:!isAfter,preferCanvas:true,attributionControl:isAfter,maxZoom:19,zoomSnap:0.25}).setView([13.017,77.547],17.5)
      // Local vector data is sufficient, with optional external tiles only by request.
      const tileLayer=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
        maxZoom:19,maxNativeZoom:18,referrerPolicy:'strict-origin-when-cross-origin',
        attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      })
      tileLayer.on('tileerror',()=>{
        if(!wardShowTilesCb.checked)return
        wardShowTilesCb.checked=false
        for(const p of [beforePane,afterPane])p.setTileVisible(false)
        setSimHint('Online tiles unavailable. Using local vectors.','warn')
      })
      const pane={
        isAfter,map,
        getTile:()=>tileLayer,
        setTileVisible:show=>{
          if(show&&!map.hasLayer(tileLayer))tileLayer.addTo(map)
          else if(!show&&map.hasLayer(tileLayer))map.removeLayer(tileLayer)
        },
        roadGroup:L.layerGroup().addTo(map),
        buildingGroup:L.layerGroup().addTo(map),
        gridGroup:L.layerGroup().addTo(map),
        treeGroup:L.layerGroup().addTo(map),
        simGroup:L.layerGroup().addTo(map),
        previewGroup:L.layerGroup().addTo(map),
        boundaryGroup:L.layerGroup().addTo(map),
        labelGroup:L.layerGroup().addTo(map),
        heatLayer:null,
      }
      map.on('zoomend',()=>{
        const z=map.getZoom()
        const rHeat=clamp(Math.round(3.8*Math.pow(2,z-12)),15,68)
        if(pane.heatLayer)pane.heatLayer.setOptions({radius:rHeat,blur:Math.round(rHeat*0.78),maxZoom:Math.max(12,Math.round(z))})
        if(!syncing)refreshGeometry()
      })
      map.on('moveend',()=>{
        if(!syncing)refreshGeometry()
      })
      map.on('mousemove',e=>{
        if(activeTool==='roof'||((activeTool==='corridor'||activeTool==='pavement')&&anchor)){
          hoverLatLon=[e.latlng.lat,e.latlng.lng]
          drawHoverPreview()
        }
      })
      map.on('mouseout',()=>{
        if(hoverLatLon){hoverLatLon=null;drawHoverPreview()}
      })
      map.on('click',e=>{
        const idx=wardIndexCache.get(selectedWard)
        if(!idx)return
        if(activeTool==='inspect'){
          const cell=idx.nearestCell(...idx.toMeters(e.latlng.lat,e.latlng.lng))
          selectedCellId=cell?.id??null
          renderWardLeaflet(selectedWard,false,false)
          if(!cell)wardCellStatsEl.textContent='No assigned ward cell here.'
          return
        }
        handleWardMapAction(selectedWard,e.latlng.lat,e.latlng.lng)
      })
      return pane
    }

    if(wardShowTilesCb)wardShowTilesCb.checked=false
    const beforePane=createWardPane(beforeMapEl,false)
    const afterPane=createWardPane(afterMapEl,true)

    function linkPanes(src,dst){
      if(!src||!dst)return
      src.map.on('move',()=>{
        if(syncing)return
        syncing=true
        dst.map.setView(src.map.getCenter(),src.map.getZoom(),{animate:false})
        syncing=false
      })
    }
    linkPanes(beforePane,afterPane)
    linkPanes(afterPane,beforePane)
    cellPicker.onchange=()=>{
      if(!lastContext)return
      const c=lastContext.idx.cells[+cellPicker.value]
      if(!c)return
      selectedCellId=c.id
      beforePane.map.setView([c.lat,c.lon],18,{animate:false})
      renderWardLeaflet(selectedWard,false,false)
    }
    cellAction.onclick=()=>{
      if(cellPicker.value===''||!lastContext)return
      const c=lastContext.idx.cells[+cellPicker.value]
      if(activeTool==='inspect')cellPicker.onchange()
      else handleWardMapAction(selectedWard,c.lat,c.lon)
    }

    function drawHoverPreview(){
      ;[beforePane,afterPane].forEach(pane=>pane?.previewGroup?.clearLayers())
      const idx=wardIndexCache.get(selectedWard)
      if(!idx)return
      const r=readRates()
      const rateTxt=(v)=>Number.isFinite(v)&&v>0?`₹${fmtNum(Math.ceil(v))}`:''
      if(anchor){
        const aLatLon=idx.toLatLon(anchor)
        ;[beforePane,afterPane].forEach(pane=>{
          if(!pane?.previewGroup)return
          L.circleMarker(aLatLon,{radius:5.5,color:'#ffffff',weight:1.5,fillColor:'#d96317',fillOpacity:1,interactive:false}).addTo(pane.previewGroup)
        })
        if(hoverLatLon){
          const bPt=idx.toMeters(hoverLatLon[0],hoverLatLon[1])
          const len=Math.hypot(bPt[0]-anchor[0],bPt[1]-anchor[1])
          const isPav=activeTool==='pavement'
          const estCost=isPav?(r.pavement?len*5*r.pavement:null):(r.path?len*r.path:null)
          const label=`${len.toFixed(1)} m`+(estCost?` · ${rateTxt(estCost)}`:'')
          ;[beforePane,afterPane].forEach(pane=>{
            if(!pane?.previewGroup)return
            L.polyline([aLatLon,hoverLatLon],{color:isPav?'#1f6c8a':'#b34b0e',weight:2.8,dashArray:'6 5',opacity:0.9,interactive:false}).addTo(pane.previewGroup)
            addPillBadge(pane,hoverLatLon[0],hoverLatLon[1],label,'hot',pane.previewGroup)
          })
        }
      }else if(activeTool==='roof'&&hoverLatLon){
        const [mx,my]=idx.toMeters(hoverLatLon[0],hoverLatLon[1])
        const b=idx.buildingAt(mx,my)
        if(b){
          const estCost=r.roof?b.area*r.roof:null
          const label=`${Math.round(b.area)} m²`+(estCost?` · ${rateTxt(estCost)}`:'')
          const latlngs=b.coords.map(idx.toLatLon)
          ;[beforePane,afterPane].forEach(pane=>{
            if(!pane?.previewGroup)return
            L.polygon(latlngs,{color:'#0b5394',weight:2,fillColor:pane.isAfter?'#38baf9':'transparent',fillOpacity:pane.isAfter?0.5:0,interactive:false}).addTo(pane.previewGroup)
            addPillBadge(pane,hoverLatLon[0],hoverLatLon[1],label,'cool',pane.previewGroup)
          })
        }
      }
    }

    function focusWardHotspot(wno,zoomLevel=17.5){
      const pixels=wardIndexCache.get(wno)?.displayPixels||wardPixels(wno)
      const st=getWardState(wno)
      const idx=wardIndexCache.get(wno)
      const mode=wardHeatModeSel?wardHeatModeSel.value:'day'
      let targetLatLon=null
      const sel=selectedCellId?pixels.find(p=>p.id===selectedCellId):null
      if(sel){
        targetLatLon=[sel.lat,sel.lon]
      }else if(st?.lastSim?.cells?.size&&idx){
        const peak=[...st.lastSim.cells.values()].sort((a,b)=>b.drop-a.drop)[0]
        const pc=peak?idx.cellMap.get(peak.id):null
        if(pc)targetLatLon=[pc.lat,pc.lon]
      }
      if(!targetLatLon){
        let hot=null
        for(const p of pixels){
          const v=mode==='night'?p.nightAnom:p.dayAnom
          if(v!==null&&(!hot||v>hot.v))hot={p,v}
        }
        if(hot)targetLatLon=[hot.p.lat,hot.p.lon]
        else if(pixels.length){const mid=pixels[Math.floor(pixels.length/2)];targetLatLon=[mid.lat,mid.lon]}
      }
      if(targetLatLon){
        syncing=true
        if(beforePane)beforePane.map.setView(targetLatLon,zoomLevel,{animate:false})
        if(afterPane)afterPane.map.setView(targetLatLon,zoomLevel,{animate:false})
        syncing=false
        refreshGeometry()
      }
    }

    function setTool(tool,refresh=true){
      generation++
      activeTool=tool
      anchor=null
      hoverLatLon=null
      drawHoverPreview()
      const r=readRates()
      const rt=(v,u)=>Number.isFinite(v)&&v>0?`₹${format(v)}${u}`:'unpriced'
      for(const [name,btn] of toolButtons){
        if(btn)btn.setAttribute('aria-pressed',name===tool?'true':'false')
      }
      ;[beforePane,afterPane].forEach(p=>{
        if(p?.map)p.map.getContainer().classList.toggle('placing-tool',tool!=='inspect')
      })
      if(tool!=='inspect'&&tool!=='remove'&&beforePane&&beforePane.map.getZoom()<16.5){
        focusWardHotspot(selectedWard,17.5)
      }
      const hint=tool==='tree'?'Choose clear ground · '+rt(r.tree,'/tree'):
        tool==='corridor'?'Choose two endpoints 3–150 m apart along a path · '+rt(r.path,'/m'):
        tool==='roof'?'Choose an eligible footprint · '+rt(r.roof,'/m²'):
        tool==='pavement'?'Choose two street points 3–150 m apart · 5 m width · '+rt(r.pavement,'/m²'):
        tool==='remove'?'Click an active placement to remove it.':
        'Inspect a 70 m cell on either map. Drafts require field checks.'
      setSimHint(hint)
      if(refresh)renderWardLeaflet(selectedWard,false,false)
    }

    for(const [name,btn] of toolButtons){
      if(btn)btn.addEventListener('click',()=>setTool(name))
    }

    function rememberWardEdit(st){
      st.history.push({manual:st.manualItems.slice(),excluded:new Set(st.excludedKeys),auto:st.rawAuto.slice(),stamp:st.signature})
      if(st.history.length>100)st.history.shift()
    }
    function removeWardSite(st,site){
      rememberWardEdit(st)
      if(site.manual){
        const idx=st.manualItems.indexOf(site)
        if(idx>=0)st.manualItems.splice(idx,1)
        return 'manual'
      }
      st.excludedKeys.add(siteKey(site))
      return 'planned'
    }

    async function handleWardMapAction(wno,lat,lon){
      const token=generation
      const idx=await loadWardIndex(wno)
      if(!idx||!wSim||token!==generation||wno!==selectedWard)return
      if(beforePane.map.getZoom()<16.5){setSimHint('Zoom to 16.5 or closer before editing.','warn');return}
      const st=getWardState(wno)
      const [x,y]=idx.toMeters(lat,lon)
      const r=readRates()
      const allActive=st.lastCombined
      const priceTag=it=>{const c=wSim.itemCost(it,r);return c!==null?`Est. +₹${fmtNum(c)}`:'Unpriced'}

      if(activeTool==='remove'){
        let match=allActive.find(o=>o.roof&&shadeMod?.polygonContains([x,y],o.roof.coords))||null
        if(!match){
          let bestDist=14
          for(const o of allActive){
            if(o.roof)continue
            const d=o.b?(shadeMod?shadeMod.distanceTo([x,y],o.a,o.b):Math.hypot(x-o.a[0],y-o.a[1])):Math.hypot(x-o.a[0],y-o.a[1])
            if(d<bestDist){bestDist=d;match=o}
          }
        }
        if(!match){setSimHint('Click directly on an active tree, corridor, cool roof, or cool pavement to remove it.','warn');return}
        const label=match.roof?'cool roof':match.pavement?'cool pavement':match.b?'shade corridor':'tree'
        const tag=removeWardSite(st,match)
        setSimHint(`Removed ${tag} ${label}.`,'ok')
        renderWardLeaflet(wno,false,false)
        return
      }

      const budgetEnforced=st.planMode==='budget'||(wardEnforceCap?wardEnforceCap.checked:false)
      const cap=readCap()
      const canAfford=it=>{
        if(!budgetEnforced)return null
        const c=wSim.itemCost(it,r)
        if(c===null)return {msg:'Enter valid positive unit rates before adding under a budget cap.',unlock:false}
        if(!Number.isSafeInteger(cap)||cap<0)return {msg:'Enter a valid ₹ budget cap ≥ 0 first.',unlock:false}
        const curCosts=allActive.map(s=>wSim.itemCost(s,r))
        if(curCosts.includes(null))return {msg:'Complete missing unit rates before adding under a budget cap.',unlock:false}
        const spent=curCosts.reduce((a,b)=>a+b,0)
        if(spent+c>cap){
          return {msg:`Cannot add (+₹${fmtNum(c)}): exceeds remaining ₹${fmtNum(Math.max(0,cap-spent))} of ₹${fmtNum(cap)} cap.`,unlock:true}
        }
        return null
      }

      if(activeTool==='roof'){
        const res=wSim.tryPlaceRoof(idx,x,y,allActive)
        if(!res.ok){setSimHint(res.reason,'warn');return}
        const err=canAfford(res.item);if(err){setSimHint(err.msg,'warn',err.unlock);return}
        rememberWardEdit(st)
        st.manualItems.push(res.item)
        if(res.item.day?.id)selectedCellId=res.item.day.id
        setSimHint(`Added cool roof (${Math.round(res.item.roof.area)} m² · ${priceTag(res.item)}). Click another building or Inspect.`,'ok')
        renderWardLeaflet(wno,false,false)
        return
      }

      if(activeTool==='tree'){
        const res=wSim.tryPlaceTree(idx,x,y,allActive)
        if(!res.ok){setSimHint(res.reason,'warn');return}
        const err=canAfford(res.item);if(err){setSimHint(err.msg,'warn',err.unlock);return}
        rememberWardEdit(st)
        st.manualItems.push(res.item)
        if(res.item.day?.id)selectedCellId=res.item.day.id
        setSimHint(`Planted manual tree (${priceTag(res.item)}). Click another open spot or Inspect.`,'ok')
        renderWardLeaflet(wno,false,false)
        return
      }

      if(activeTool==='corridor'||activeTool==='pavement'){
        if(!anchor){
          // Copy Yeshwanthpur app.js:270-277: check start point strictly against buildings and (for corridors) car streets
          if(activeTool==='corridor'){
            const issue=shadeMod?shadeMod.conflict({a:[x,y],b:[x,y]},idx.nearbyBuildings(x,y,25),idx.nearbyRoads(x,y,25)):null
            if(issue){setSimHint(issue,'warn');return}
          }else if(shadeMod&&shadeMod.conflict({a:[x,y],b:[x,y]},idx.nearbyBuildings(x,y,25),[])){
            setSimHint('Start point is too close to a building. Click on a street or paved strip.','warn');return
          }
          anchor=[x,y]
          if(wardUndoBtn)wardUndoBtn.disabled=false
          drawHoverPreview()
          setSimHint('Start point set. Click the endpoint 3–150 m away (Undo cancels).')
          return
        }
        const res=wSim.tryPlaceSegment(idx,anchor,[x,y],allActive,activeTool==='pavement')
        if(!res.ok){setSimHint(res.reason,'warn');return}
        const err=canAfford(res.item);if(err){setSimHint(err.msg,'warn',err.unlock);return}
        anchor=null
        hoverLatLon=null
        drawHoverPreview()
        rememberWardEdit(st)
        st.manualItems.push(res.item)
        if(res.item.day?.id)selectedCellId=res.item.day.id
        const len=Math.hypot(res.item.b[0]-res.item.a[0],res.item.b[1]-res.item.a[1])
        setSimHint(`Added manual ${activeTool==='corridor'?(res.item.alignment==='direct'?'direct corridor · check path shade':'offset shade corridor'):'cool pavement'} (${Math.round(len)} m · ${priceTag(res.item)}).`,'ok')
        renderWardLeaflet(wno,false,false)
      }
    }

    function addPillBadge(pane,lat,lon,text,tone='hot',targetGroup=null){
      const grp=targetGroup||pane?.labelGroup
      if(!grp)return
      const icon=L.divIcon({
        className:'wl-pill-wrap',
        iconSize:[0,0],
        html:`<div class="wl-pill-box"><span class="wl-pill">${text}</span><span class="wl-pin ${tone}"></span></div>`,
      })
      L.marker([lat,lon],{icon,interactive:false}).addTo(grp)
    }

    function cellColor(p,mode,wardMeanAnom,drop=0,nightWhatIf=false){
      if(mode==='built'){
        if(p.built===null)return '#5b6275'
        return lerpHex('#fbe9de','#d9532f',clamp(p.built/100,0,1))
      }
      if(mode==='trees'){
        if(p.tree===null)return '#5b6275'
        return lerpHex('#e9f5eb','#1d7438',clamp(p.tree/48,0,1))
      }
      const anom=mode==='night'?p.nightAnom:p.dayAnom
      if(anom===null)return '#5b6275'
      const adj=anom-(mode==='day'||(mode==='night'&&nightWhatIf)?drop:0)
      return gridTint(adj)
    }

    function syncWardPlannerUI(st){
      const isBudget=st.planMode==='budget'
      if(wardModeBudgetBtn)wardModeBudgetBtn.setAttribute('aria-pressed',isBudget?'true':'false')
      if(wardModeCountsBtn)wardModeCountsBtn.setAttribute('aria-pressed',!isBudget?'true':'false')
      if(wardBudgetBar){
        wardBudgetBar.classList.toggle('mode-active',isBudget)
        wardBudgetBar.classList.remove('mode-muted')
      }
      if(wardCountsBar){
        wardCountsBar.classList.toggle('mode-active',!isBudget)
        wardCountsBar.classList.toggle('mode-muted',isBudget)
      }
      if(wardBudgetInput)wardBudgetInput.disabled=!isBudget&&!wardEnforceCap.checked
      if(wardStrategySel)wardStrategySel.disabled=!isBudget
      if(wardRunPlanBtn)wardRunPlanBtn.disabled=false
      for(const el of [wardFocusSel,wardTreesCountEl,wardCorridorsCountEl,wardRoofsCountEl,wardEnforceCap]){
        if(el)el.disabled=isBudget
      }
    }

    function renderWardZoneCard(cell,sim,mode,nightContrast){
      if(!wardCellStatsEl)return
      if(!cell){
        wardCellStatsEl.textContent='Click any 70 m zone on either map to compare Before and After conditions.'
        return
      }
      const isNight=mode==='night'
      const baseT=isNight?cell.nightTemp:cell.dayTemp
      const baseAnom=isNight?cell.nightAnom:cell.dayAnom
      const riskBadge=Number.isFinite(cell.riskScore)
        ?`<span class="badge ${cell.riskTier}">${cell.riskTier} ward risk · ${cell.riskScore}/100</span>`
        :''
      if(baseT===null){
        wardCellStatsEl.innerHTML=`<strong>70 m Zone ${cell.id} · ${cell.wardName}</strong>${riskBadge}<br>Incomplete satellite passes here · Land cover: ${cell.built??'—'}% built-up · ${cell.tree??'—'}% trees.`
        return
      }
      const cSim=sim?.cells?.get(cell.id)
      const drop=cSim?.drop||0
      let simTxt=''
      if(isNight){
        simTxt=drop>0
          ?`<br><b>Night what-if (${nightContrast}°C surface):</b> <b>${nightDiffText(drop)}</b> across this native pixel from ${Math.round(cSim.area+cSim.roofArea+(cSim.pavementArea||0))} m² treated footprint (${cSim.after.toFixed(3)}°C illustrative).`
          :`<br><b>Night what-if:</b> ${nightContrast===0?'Unchanged (0°C) selected.':'No treated interventions in this 70 m square.'}`
      }else{
        const parts=[]
        if(cSim?.area)parts.push(`${Math.round(cSim.area)} m² ground shade`)
        if(cSim?.pavementArea)parts.push(`${Math.round(cSim.pavementArea)} m² cool pavement`)
        if(cSim?.roofArea)parts.push(`${Math.round(cSim.roofArea)} m² cool roof (${(cSim.watts/1000).toFixed(1)} kW avoided)`)
        simTxt=drop>0
          ?`<br><b>Afternoon sensitivity:</b> 70 m cell ${baseT.toFixed(2)}°C → <b>${cSim.after.toFixed(2)}°C (${drop>=0.01?'−'+drop.toFixed(2)+'°C':'−<0.01°C'})</b> over this native pixel (${parts.join(', ')}).`
          :`<br><b>Afternoon sensitivity:</b> No modeled change under these settings.`
      }

      wardCellStatsEl.innerHTML=`<strong>70 m Zone ${cell.id} · ${cell.wardName}</strong>${riskBadge}<br>`+
        `<b>Observed baseline:</b> ${baseT.toFixed(2)}°C ${isNight?'night':'afternoon'} (${fmtS(baseAnom)} vs Bengaluru) · Built-up ${cell.built??'—'}% · Trees ${cell.tree??'—'}% · ward density ${Number.isFinite(cell.density)?fmtNum(cell.density):'—'}/km²${simTxt}`
      const px=wardIndexCache.get(selectedWard)?.displayPixels.find(p=>p.id===cell.id)
      const dates=(isNight?px?.nightDates:px?.dayDates)||[]
      if(isNight && px?.nightCount)wardCellStatsEl.append(' · '+px.warmNights+'/'+px.nightCount+' nights above matched reference')
      if(dates.length){
        const details=document.createElement('details')
        const title=document.createElement('summary')
        title.textContent=dates.length+' ECOSTRESS passes · '+(isNight?'night':'day')+' · acquisition times'
        details.append(title,dates.join(' · '))
        wardCellStatsEl.append(details)
      }
    }

    function renderWardSchedule(wno,st,combined,idx,mode,scale,grown){
      if(!wardScheduleRowsEl)return
      wardScheduleRowsEl.replaceChildren()
      if(wardScheduleTotalEl)wardScheduleTotalEl.replaceChildren()
      if(!combined.length){
        wardScheduleRowsEl.innerHTML='<tr><td colspan="8">No active interventions in this ward yet.</td></tr>'
        return
      }
      const r=readRates(),isDay=mode!=='night'
      let totalCost=0,allPriced=true

      combined.forEach((site,i)=>{
        const tr=document.createElement('tr')
        const type=site.roof?'Cool roof':site.pavement?'Cool pavement':site.b?'Shade corridor':'Tree'
        const len=site.b?Math.hypot(site.b[0]-site.a[0],site.b[1]-site.a[1]):0
        const qty=site.roof||site.pavement?format(quantity(site))+' m²':site.b?format(len)+' m':'1 tree'
        const cost=wSim.itemCost(site,r)
        if(cost===null)allPriced=false
        else totalCost+=cost
        const mid=site.b?[(site.a[0]+site.b[0])/2,(site.a[1]+site.b[1])/2]:site.mid||site.a
        const cell=idx.lookup(mid[0],mid[1],isDay?'DAY':'NIGHT',false)
        const anom=cell?.realDelta??cell?.delta
        const anomTxt=Number.isFinite(anom)?`${anom>=0?'+':''}${anom.toFixed(2)}°C`:'—'
        const contribution=st.lastSim?.contributions?.[i]
        const marginal=contribution?.peakDrop
        const dropTxt=Number.isFinite(marginal)
          ?(marginal>0?nightDiffText(marginal):'0°C')+' marginal peak · '+contribution.cellIds.length+' cells'
          :'See combined scenario'
        tr.innerHTML=`<td>${i+1}</td><td><b>${type}</b> (${qty})</td><td>${site.manual?'Manual':'Planned'}</td><td>${cell?.id||'—'}</td><td>${anomTxt}</td><td>${dropTxt}</td><td>${cost!==null?'₹'+fmtNum(cost):'Unpriced'}</td><td><button type="button" class="remove-row">Remove</button></td>`
        tr.querySelector('button').onclick=()=>{
          const tag=removeWardSite(st,site)
          setSimHint(`Removed ${tag} ${type.toLowerCase()}.`,'ok')
          renderWardLeaflet(wno,false,false)
        }
        const info=document.createElement('small')
        info.textContent=' · '+idx.toLatLon(mid).map(n=>n.toFixed(6)).join(', ')+' · '+(site.roof?'Building '+site.roof.id:
          (site.surface||'street proxy')+' '+(site.route??''))+' · '+(cell?.riskTier||'unrated')+' ward risk · '+
          (site.manual?'Manual. ':st.planMode==='budget'?wardStrategySel.selectedOptions[0].textContent+'. ':'Count target. ')+
          (site.roof?'Verify ownership and coating.':site.pavement?'Verify paving and glare.':site.b?'Verify pedestrian access.':'Verify soil and utilities.')+
          (contribution?.excludedArea?' Excluded '+format(contribution.excludedArea)+' m².':'')
        tr.cells[2].append(info)
        const locate=document.createElement('button')
        locate.type='button'
        locate.textContent='Locate'
        locate.onclick=()=>{
          selectedCellId=cell?.id??null
          beforePane.map.setView(idx.toLatLon(mid),18,{animate:false})
          renderWardLeaflet(wno,false,false)
          beforeMapEl.scrollIntoView({block:'center'})
        }
        tr.lastElementChild.prepend(locate)
        wardScheduleRowsEl.append(tr)
      })
      if(wardScheduleTotalEl){
        wardScheduleTotalEl.innerHTML=`<tr><th colspan="6">Total estimated cost (${combined.length} interventions)</th><th>${allPriced?'₹'+fmtNum(totalCost):'Partial / unpriced'}</th><th></th></tr>`
      }
    }

    function updateWardKpis(st,sim,idx,combined,mode,nightContrast,scale){
      const costEl=document.getElementById('wKpiCost')
      const mixEl=document.getElementById('wKpiMix')
      const riskEl=document.getElementById('wKpiRisk')
      const popEl=document.getElementById('wKpiPop')
      const shadeEl=document.getElementById('wKpiShade')
      const walkEl=document.getElementById('wKpiWalk')
      const roofEl=document.getElementById('wKpiRoof')
      const wattsEl=document.getElementById('wKpiWatts')
      if(!costEl)return

      const cap=readCap(),isDay=mode!=='night'
      const enforceCap=wardEnforceCap?wardEnforceCap.checked:false

      const wMeta=byNo.get(idx?.ward||selectedWard)

      if(!sim||!combined.length){
        costEl.textContent='₹0'
        mixEl.textContent=(st.planMode==='budget'||enforceCap)&&Number.isSafeInteger(cap)?`₹${fmtNum(cap)} cap ready`:'No active sites'
        riskEl.textContent='0 sites · 0 cells'
        popEl.textContent=wMeta?`Ward census ~${fmtNum(wMeta.density)}/km²`:'Add sites or Apply ₹ plan'
        shadeEl.textContent='0 m²'
        walkEl.textContent='0 m shaded walkway'
        roofEl.textContent='0 m²'
        wattsEl.textContent=isDay?'0.0 kW avoided under peak sun':'Nighttime heat-storage drop unverified'
      }else{
        const capped=st.planMode==='budget'||enforceCap
        costEl.textContent=sim.cost!==null?'₹'+fmtNum(sim.cost):'Unpriced'
        const balance=capped&&Number.isSafeInteger(cap)&&sim.cost!==null?cap-sim.cost:null
        mixEl.textContent=[sim.trees+' trees',sim.corridors+' corridors',sim.roofs+' roofs',sim.pavements+' pavements',
          balance===null?(capped?'Check rates and cap':'Cap off'):'₹'+fmtNum(Math.abs(balance))+(balance<0?' short':' left')].join(' · ')
        riskEl.textContent=combined.length+' sites · '+sim.cellsCooled+' changed cells'
        popEl.textContent='Ward risk '+(wMeta?.riskTier??'unknown')+' · beneficiaries unknown'
        shadeEl.textContent=sim.shadeArea+' m²'+(isDay?'':' day footprint')
        walkEl.textContent=sim.unknownWalk?'Path coverage incomplete':sim.walkMetres+' m of mapped path shade (day)'
        roofEl.textContent=fmtNum(sim.roofArea)+' m²'
        wattsEl.textContent=isDay?(sim.watts/1000).toFixed(1)+' kW avoided at assumed irradiance':'No direct solar benefit'
      }

      if(wardTempBannerEl){
        wardTempBannerEl.classList.toggle('unverified',!isDay)
        if(!combined.length){
          wardTempBannerEl.textContent='Click Apply ₹ plan, adjust Custom Count sliders, or place interventions on the map.'
        }else if(!isDay){
          wardTempBannerEl.textContent=`Night what-if · Each 70 m square uses the assumed ${nightContrast}°C surface reduction weighted by treated footprint over this native pixel. Actual night effects are unverified; no solar power is credited at night.`
        }else{
          const pk=sim?.peakDrop>0?(sim.peakDrop>=0.01?`−${sim.peakDrop.toFixed(2)}°C`:'−<0.01°C'):'0°C'
          wardTempBannerEl.innerHTML=`<b>Daytime temperature sensitivity (${scale}× reference):</b> Peak 70 m block sensitivity <b>${pk}</b> across ${sim?.cellsCooled||0} micro-zone${sim?.cellsCooled===1?'':'s'} (illustrative area weighting over this native pixel).`
        }
        if(sim){
          const missing=(sim.excludedGroundArea||0)+(sim.excludedRoofArea||0)
          if(missing)wardTempBannerEl.append(' '+fmtNum(missing)+' m² excluded from temperature estimates.')
          wardTempBannerEl.append(' Supported roof area '+format(sim.simulatedRoofArea)+' m². Small changes can fall below satellite uncertainty. Grid colors saturate at ±1°C.')
        }
      }
    }

    function populateWardPane(pane,{wno,w,idx,pixels,items,sim,mode,styleMode,showHeat,showBld,showRds,showTrees,showTiles,grown,wardMeanAnom,hottest,coolest}){
      if(!pane)return
      pane.setTileVisible(showTiles)
      pane.roadGroup.clearLayers()
      pane.buildingGroup.clearLayers()
      pane.gridGroup.clearLayers()
      pane.treeGroup.clearLayers()
      pane.simGroup.clearLayers()
      pane.boundaryGroup.clearLayers()
      pane.labelGroup.clearLayers()
      if(pane.heatLayer){pane.map.removeLayer(pane.heatLayer);pane.heatLayer=null}

      w.rings.forEach(r=>L.polygon(r,{color:'#123932',weight:2.0,opacity:0.8,fill:false,dashArray:'5 4',interactive:false}).addTo(pane.boundaryGroup))
      const nightWhatIf=Boolean(sim&&sim.nightWhatIf)
      const applyDrops=Boolean(pane.isAfter&&sim&&(mode==='day'||(mode==='night'&&nightWhatIf)))
      const treatedRoofIds=new Set(items.filter(it=>it.roof).map(it=>it.roof.id))

      if(idx){
        const zCur=pane.map.getZoom()
        const bnds=pane.map.getBounds()
        const padM=zCur>=16.5?90:900
        const [swX,swY]=idx.toMeters(bnds.getSouthWest().lat,bnds.getSouthWest().lng)
        const [neX,neY]=idx.toMeters(bnds.getNorthEast().lat,bnds.getNorthEast().lng)
        const vx0=Math.min(swX,neX)-padM,vx1=Math.max(swX,neX)+padM
        const vy0=Math.min(swY,neY)-padM,vy1=Math.max(swY,neY)+padM
        const inView=o=>o.maxX>=vx0&&o.minX<=vx1&&o.maxY>=vy0&&o.minY<=vy1

        if(showRds){
        const visR=idx.roads.filter(inView).slice(0,zCur>=16.5?Infinity:2600)
          const rScale=zCur>=17?0.48:zCur>=16?0.26:0.14
          for(const r of visR){
            L.polyline(r.coords.map(idx.toLatLon),{
              color:r.walk?'#ede4cc':'#9fb0a8',
              weight:Math.max(1.2,r.width*rScale),
              opacity:0.86,
              interactive:false,
            }).addTo(pane.roadGroup)
          }
        }
        if(showBld){
          const visB=idx.buildings.filter(inView)
          const sortedB=zCur<16.5&&visB.length>3200
            ?visB.sort((a,b)=>(treatedRoofIds.has(b.id)?1e6:b.area)-(treatedRoofIds.has(a.id)?1e6:a.area)).slice(0,3200)
            :visB
          for(const b of sortedB){
            const isCool=pane.isAfter&&treatedRoofIds.has(b.id)
            L.polygon([b.coords,...(b.holes||[])].map(r=>r.map(idx.toLatLon)),{
              color:isCool?'#0b5394':'#8c9690',
              weight:isCool?1.6:0.85,
              opacity:isCool?0.98:0.85,
              fillColor:isCool?'#278ef2':'#dcd9ce',
              fillOpacity:isCool?0.84:0.65,
              interactive:false,
            }).addTo(pane.buildingGroup)
          }
        }
      }

      if(showHeat&&styleMode==='grid'){
        const halfLat=Math.abs(rasters.dLatRow)*0.5
        const halfLon=Math.abs(rasters.dLonCol)*0.5
        for(const p of pixels){
          const cSim=applyDrops?sim.cells.get(p.id):null
          const drop=cSim?cSim.drop:0
          const isSel=selectedCellId===p.id
          const fill=cellColor(p,mode,wardMeanAnom,drop,nightWhatIf)
          const hasData=(mode==='trees'?p.tree:mode==='built'?p.built:(mode==='night'?p.nightAnom:p.dayAnom))!==null
          const rect=L.polygon(p.corners||[[p.lat-halfLat,p.lon-halfLon],[p.lat-halfLat,p.lon+halfLon],[p.lat+halfLat,p.lon+halfLon],[p.lat+halfLat,p.lon-halfLon]],{
            interactive:false,
            color:isSel?'#123932':drop>0?'#054c69':'#ffffff',
            weight:isSel?2.4:drop>0?1.8:0.95,
            opacity:isSel||drop>0?1:0.76,
            fillColor:fill,
            fillOpacity:hasData?0.56:0.46,
          })
          rect.addTo(pane.gridGroup)
        }
      }else if(showHeat&&styleMode==='smooth'&&typeof L.heatLayer==='function'){
        const pts=[]
        for(const p of pixels){
          const drop=applyDrops?(sim.cells.get(p.id)?.drop||0):0
          let weight=null
          if(mode==='day'&&p.dayAnom!==null)weight=clamp((p.dayAnom-drop+2.2)/5.2,0.08,1.0)
          else if(mode==='night'&&p.nightAnom!==null)weight=clamp((p.nightAnom-drop+1.8)/4.4,0.08,1.0)
          else if(mode==='built'&&p.built!==null)weight=clamp(p.built/100,0.08,1.0)
          else if(mode==='trees'&&p.tree!==null&&p.tree>2)weight=clamp(p.tree/55,0.1,1.0)
          if(weight!==null)pts.push([p.lat,p.lon,weight])
        }
        const z=pane.map.getZoom()
        const rHeat=clamp(Math.round(3.8*Math.pow(2,z-12)),15,68)
        const grad=mode==='trees'
          ?{0.2:'#dcfce7',0.5:'#4ade80',0.8:'#16a34a',1.0:'#14532d'}
          :{0.15:'#1344b3',0.38:'#58d2c8',0.55:'#f8f1ac',0.78:'#ff863d',1.0:'#a50e39'}
        pane.heatLayer=L.heatLayer(pts,{radius:rHeat,blur:Math.round(rHeat*0.78),maxZoom:Math.max(12,Math.round(z)),max:1.0,minOpacity:0.42,gradient:grad}).addTo(pane.map)
      }

      if(showTrees){
        for(const p of pixels){
          if(p.tree===null||p.tree<15)continue
          const m=L.circleMarker([p.lat,p.lon],{
            radius:p.tree>=40?4.5:3.2,
            stroke:true,
            color:'#ffffff',
            weight:1.2,
            fillColor:'#2d8a4e',
            fillOpacity:0.88,
            interactive:false,
          })
          m.addTo(pane.treeGroup)
        }
      }

      if(selectedCellId&&(!showHeat||styleMode==='smooth')){
        const cell=pixels.find(p=>p.id===selectedCellId)
        if(cell?.corners)L.polygon(cell.corners,{fill:false,color:'#123932',interactive:false}).addTo(pane.gridGroup)
      }
      // Cool pavements on Before (dashed) and After (cyan-blue filled strip)
      if(idx&&sim?.pavementsRings?.length){
        for(const pav of sim.pavementsRings){
          if(!pav.ring?.length)continue
          const pts=pav.ring.map(idx.toLatLon)
          if(pane.isAfter){
            L.polygon(pts,{color:'#2b6d85',weight:1.4,fillColor:'#9ad4e8',fillOpacity:0.78,interactive:false}).addTo(pane.simGroup)
          }else{
            L.polygon(pts,{color:'#2b6d85',weight:1.3,dashArray:'4 3',fill:false,interactive:false}).addTo(pane.simGroup)
          }
        }
      }

      // Interventions: dashed outlines on Before map, solid shade/roof/tree marks + ΔT pills on After map
      if(idx&&items.length){
        if(pane.isAfter&&mode==='day'&&sim?.covers?.length){
          for(const c of sim.covers){
            if(c.shadow&&c.shadow.length>=3){
              L.polygon(c.shadow.map(idx.toLatLon),{color:'#045966',weight:0.9,fillColor:'#04cfd9',fillOpacity:0.48,interactive:false}).addTo(pane.simGroup)
            }
          }
        }
        for(const it of items){
          const cCost=wSim.itemCost(it,readRates())
          const priceStr=cCost!==null?`₹${fmtNum(cCost)}`:'Unpriced'
          if(!pane.isAfter){
            if(it.pavement)continue
            if(it.b){
              L.polyline([idx.toLatLon(it.a),idx.toLatLon(it.b)],{color:'#123932',weight:3.2,dashArray:'4 4',opacity:0.85,interactive:false}).addTo(pane.simGroup)
            }else if(it.roof){
              L.polygon(it.roof.coords.map(idx.toLatLon),{color:'#1d4ed8',weight:1.5,dashArray:'3 3',fill:false,opacity:0.9,interactive:false}).addTo(pane.simGroup)
            }else{
              L.circleMarker(idx.toLatLon(it.a),{radius:grown?7:5.2,color:'#14532d',weight:1.8,dashArray:'2 2',fill:false,opacity:0.92,interactive:false}).addTo(pane.simGroup)
            }
          }else{
            if(it.pavement){
              const pl=L.polyline([idx.toLatLon(it.a),idx.toLatLon(it.b)],{color:'#2b6d85',weight:3,opacity:0.9})
              if(activeTool==='inspect')pl.bindPopup(`<b>Cool pavement</b> (${it.manual?'Manual':'Planned'}) · ${priceStr}`)
              pl.on('click',e=>{if(activeTool!=='inspect'){L.DomEvent.stopPropagation(e);handleWardMapAction(wno,e.latlng.lat,e.latlng.lng)}})
              pl.addTo(pane.simGroup)
            }else if(it.b){
              const pl=L.polyline([idx.toLatLon(it.a),idx.toLatLon(it.b)],{color:'#e07b1f',weight:4.5,opacity:0.96})
              if(activeTool==='inspect')pl.bindPopup(`<b>Shade corridor</b> (${it.manual?'Manual':'Planned'}) · ${priceStr}`)
              pl.on('click',e=>{if(activeTool!=='inspect'){L.DomEvent.stopPropagation(e);handleWardMapAction(wno,e.latlng.lat,e.latlng.lng)}})
              pl.addTo(pane.simGroup)
            }else if(!it.roof){
              const cm=L.circleMarker(idx.toLatLon(it.a),{radius:grown?7.2:5.5,color:it.manual?'#f6ff96':'#ffffff',weight:1.6,fillColor:'#15803d',fillOpacity:1})
              if(activeTool==='inspect')cm.bindPopup(`<b>Planted tree</b> (${it.manual?'Manual':'Planned'}) · ${priceStr}`)
              cm.on('click',e=>{if(activeTool!=='inspect'){L.DomEvent.stopPropagation(e);handleWardMapAction(wno,e.latlng.lat,e.latlng.lng)}})
              cm.addTo(pane.simGroup)
            }else{
              const rf=L.circleMarker(idx.toLatLon(it.a),{radius:4.5,color:'#ffffff',weight:1.4,fillColor:'#278ef2',fillOpacity:1})
              if(activeTool==='inspect')rf.bindPopup(`<b>Cool roof</b> (${Math.round(it.roof.area)} m² · ${it.manual?'Manual':'Planned'}) · ${priceStr}`)
              rf.on('click',e=>{if(activeTool!=='inspect'){L.DomEvent.stopPropagation(e);handleWardMapAction(wno,e.latlng.lat,e.latlng.lng)}})
              rf.addTo(pane.simGroup)
            }
          }
        }
      }

      const cooledIds=new Set()
      if(applyDrops){
        const cooled=[...sim.cells.values()].filter(c=>c.drop>0).sort((a,b)=>b.drop-a.drop)
        const shownCoords=[]
        for(const c of cooled){
          const cellObj=idx.cellMap.get(c.id)
          if(!cellObj)continue
          // Skip lower-impact pills that would overlap a nearby higher-drop pill
          if(shownCoords.some(([sx,sy])=>Math.hypot(cellObj.x-sx,cellObj.y-sy)<120))continue
          shownCoords.push([cellObj.x,cellObj.y])
          cooledIds.add(c.id)
          const txt=c.drop>=0.01?`−${c.drop.toFixed(2)}°C`:(mode==='night'?nightDiffText(c.drop):'−<0.01°C')
          addPillBadge(pane,cellObj.lat,cellObj.lon,txt,'cool')
          if(shownCoords.length>=4)break
        }
      }

      const selCell=selectedCellId?pixels.find(p=>p.id===selectedCellId):null
      if(selCell&&!(pane.isAfter&&cooledIds.has(selCell.id))){
        const observed=mode==='night'?selCell.nightTemp:selCell.dayTemp
        const val=applyDrops&&Number.isFinite(observed)?round(observed-(sim.cells.get(selCell.id)?.drop||0),2):observed
        const anom=(mode==='night'?selCell.nightAnom:selCell.dayAnom)-(applyDrops?(sim.cells.get(selCell.id)?.drop||0):0)
        const txt=mode==='trees'?`${selCell.tree}% trees`:mode==='built'?`${selCell.built}% built`
          :(val!==null?`${val}°C (${fmtS(anom)})`:'Unobserved')
        addPillBadge(pane,selCell.lat,selCell.lon,txt,(anom??0)>=0?'hot':'cool')
      }else if(!selCell&&hottest&&(!pane.isAfter||!applyDrops)){
        const hp=hottest.p
        const txt=mode==='trees'?`Canopy ${hp.tree}%`:mode==='built'?`Built ${hp.built}%`
          :`Hotspot ${mode==='night'?hp.nightTemp:hp.dayTemp}°C`
        addPillBadge(pane,hp.lat,hp.lon,txt,'hot')
      }else if(!selCell&&!pane.isAfter&&coolest){
        const cp=coolest.p
        addPillBadge(pane,cp.lat,cp.lon,`Cool ${mode==='night'?cp.nightTemp:cp.dayTemp}°C`,'cool')
      }
    }

    function renderWardLeaflet(wno,refit=false,replan=false){
      const w=byNo.get(wno)
      if(!w||(!beforePane&&!afterPane))return
      if(lastWard!==wno){
        lastWard=wno
        setTool('inspect',false)
        selectedCellId=null
        refit=true
      }
      const st=getWardState(wno)
      syncWardPlannerUI(st)

      const pixels=wardIndexCache.get(wno)?.displayPixels||wardPixels(wno)
      const mode=wardHeatModeSel?wardHeatModeSel.value:'day'
      const styleMode=wardHeatStyleSel?wardHeatStyleSel.value:'grid'
      const showHeat=wardShowHeatCb?wardShowHeatCb.checked:true
      const showBld=wardShowBuildingsCb?wardShowBuildingsCb.checked:true
      const showRds=wardShowRoadsCb?wardShowRoadsCb.checked:true
      const showTrees=wardShowTreesCb?wardShowTreesCb.checked:true
      const showTiles=!!wardShowTilesCb?.checked
      const grown=wardGrownCb?wardGrownCb.checked:false
      const scale=Number(wardResearchScale?.value)||1
      const lock=wardLockPlanCb?wardLockPlanCb.checked:true


      if(wardTitleEl)wardTitleEl.textContent=`Ward ${w.ward} · ${w.name}`
      if(wardSubEl)wardSubEl.textContent=`${(w.const||'').toUpperCase()} CONSTITUENCY · ${w.areaKm2} KM² · BEFORE & AFTER 2D WARD SIMULATOR`
      if(wardLegendEl){
        const rampCls=mode==='built'?'built':mode==='trees'?'trees':''
        const txt=mode==='night'?'Nighttime surface vs. Bengaluru mean · Cooler to Hotter · Grey = incomplete'
          :mode==='built'?'Built-up share · ESA WorldCover 2021 class 50'
          :mode==='trees'?'Tree share · ESA WorldCover 2021 class 10'
          :'Afternoon surface vs. Bengaluru mean · Cooler to Hotter · Grey = incomplete'
        wardLegendEl.innerHTML=`<span class="ramp ${rampCls}"></span><span>${txt}${styleMode==='smooth'?' · Smoothed for display only. Inspect the source cell for values.':''}</span>`
      }

      if(refit){
        selectedCellId=null
        anchor=null
        hoverLatLon=null
        drawHoverPreview()
        const wardPolys=w.rings.map(r=>L.polygon(r))
        currentFitBounds=L.featureGroup(wardPolys).getBounds()
      }

      const nightContrast=mode==='night'?(Number(wardNightContrast?.value)||0):0
      if(wardNightWhatIf)wardNightWhatIf.hidden=mode!=='night'

      const idx=wardIndexCache.get(wno)
      if(!idx){
        blockOutputs('Loading W'+wno+' · local roofs and roads…')
        const token=++generation
        loadWardIndex(wno).then(loaded=>{
          if(token!==generation||selectedWard!==wno)return
          if(loaded){renderWardLeaflet(wno,true,replan);return}
          blockOutputs('Ward data unavailable. ')
          const retry=document.createElement('button')
          retry.type='button'
          retry.textContent='Retry W'+wno
          retry.onclick=()=>renderWardLeaflet(wno,true,true)
          wardStatusEl.append(retry)
        })
        return
      }
      const inputs=settings(st)
      const stamp=wardUI.signature(inputs)
      const reuse=st.hasPlan&&!replan&&stamp===st.signature
      const pool=wSim.buildWardPool(idx,grown,inputs.phase)
      const sites=inputs.matched?pool.filter(s=>{
        const cell=idx.lookup(...s.mid,inputs.phase)
        return (inputs.phase==='DAY'?cell?.dayCount:cell?.nightCount)===8
      }):pool
      const plan=SHADEPlan.resolve({...inputs,sites,manual:st.manualItems,excluded:st.excludedKeys,locked:reuse?st.rawAuto:null})
      const {combined,counts}=plan
      st.rawAuto=plan.auto
      st.rawGains=plan.gains
      st.hasPlan=plan.valid
      if(inputs.mode==='budget'){
        for(const [el,n] of [[wardTreesCountEl,counts.tree],[wardCorridorsCountEl,counts.path],[wardRoofsCountEl,counts.roof]]){
          el.max=Math.max(n,+el.max)
          el.value=n
        }
      }
      st.signature=wardUI.signature(settings(st))
      st.lastCombined=combined
      st.valid=plan.valid
      const r=inputs.rates
      const mCounts={tree:0,corridor:0,roof:0,pavement:0}
      for(const m of st.manualItems)mCounts[m.roof?'roof':m.pavement?'pavement':m.b?'corridor':'tree']++
      if(wardStatusEl)wardStatusEl.textContent=pixels.length+' cells · '+fmtNum(idx.buildings.length)+' roofs · '+fmtNum(idx.roads.length)+' roads · overview limited to 3,200 roofs and 2,600 roads. At editing zoom (16.5+) all visible features are drawn.'
      for(const name of ['wardPrint','wardSave','wardShowNightPeak']){
        const el=document.getElementById(name)
        if(el)el.disabled=name!=='wardShowNightPeak'&&(!plan.valid||!combined.length)
      }
      if(wardTreesValEl)wardTreesValEl.textContent=counts.tree+(mCounts.tree?` +${mCounts.tree}`:'')
      if(wardCorridorsValEl)wardCorridorsValEl.textContent=counts.path+(mCounts.corridor?` +${mCounts.corridor}`:'')
      if(wardRoofsValEl)wardRoofsValEl.textContent=counts.roof+(mCounts.roof?` +${mCounts.roof}`:'')
      if(wardUndoBtn)wardUndoBtn.disabled=!st.history.length&&!anchor
      if(wardClearManualBtn)wardClearManualBtn.disabled=!st.manualItems.length&&!anchor
      if(wardRestoreRemovedBtn){
        wardRestoreRemovedBtn.hidden=!st.excludedKeys.size
        if(st.excludedKeys.size)wardRestoreRemovedBtn.textContent=`Restore removed (${st.excludedKeys.size})`
      }

      const capped=inputs.mode==='budget'||inputs.enforce
      const budgetMsg=plan.valid?'₹'+fmtNum(plan.spent)+(capped?' of ₹'+fmtNum(inputs.cap)+' · ₹'+fmtNum(inputs.cap-plan.spent)+' left':' · uncapped'):'Infeasible draft · '+plan.error
      const rationale=inputs.mode==='budget'?wardStrategySel.selectedOptions[0].textContent:wardFocusSel.selectedOptions[0].textContent
      wardBudgetStatus.textContent=[budgetMsg,rationale,plan.shortfall,
        plan.eligible+' eligible candidates in this phase · '+combined.length+' sites · '+mCounts.pavement+' pavements',
        lock&&reuse?'Locations held · rerun to rank this phase':'',
        idx.poolStats?'Sampled '+idx.poolStats.sampledCells+' of '+idx.poolStats.eligibleCells+' warm cells · '+idx.poolStats.rejected+' screened out of '+idx.poolStats.considered:''
      ].filter(Boolean).join(' · ')
      wardBudgetStatus.classList.toggle('ward-invalid',!plan.valid)
      const sim=wSim.simulateWard(idx,combined,{day:mode!=='night',grown,scale,nightContrast,irradiance:inputs.flux,rates:r})
      if(wardFlux)wardFlux.disabled=mode==='night'
      st.lastSim=sim
      if(refit)focusWardHotspot(wno,17.5)

      if(mode==='night'&&wardNightSummary){
        const peakCell=[...sim.cells.values()].sort((a,b)=>b.drop-a.drop)[0]
        wardNightSummary.textContent='Illustrative only. '+(peakCell&&peakCell.drop>0
          ?`Largest 70 m change ${nightDiffText(peakCell.drop)} in ${peakCell.id}.`
          :!nightContrast?'No change assumed.':combined.length?'No complete night data at placed sites.':'Add sites to compare.')
        if(wardShowNightPeak){
          wardShowNightPeak.hidden=!(peakCell&&peakCell.drop>0)
          wardShowNightPeak.onclick=(peakCell&&peakCell.drop>0)?()=>{
            selectedCellId=peakCell.id
            const pc=idx.cellMap.get(peakCell.id)
            if(pc&&beforePane){
              beforePane.map.setView([pc.lat,pc.lon],17,{animate:false})
            }
            renderWardLeaflet(wno,false,false)
          }:null
        }
      }

      updateWardKpis(st,sim,idx,combined,mode,nightContrast,scale)
      renderWardSchedule(wno,st,combined,idx,mode,scale,grown)

      const finAnoms=pixels.map(p=>mode==='night'?p.nightAnom:p.dayAnom).filter(Number.isFinite)
      const wardMeanAnom=finAnoms.length?finAnoms.reduce((a,b)=>a+b,0)/finAnoms.length:0

      let hottest=null,coolest=null
      for(const p of pixels){
        const v=mode==='trees'?p.tree:mode==='built'?p.built:(mode==='night'?p.nightAnom:p.dayAnom)
        if(v===null)continue
        if(!hottest||v>hottest.val)hottest={p,val:v}
        if(!coolest||v<coolest.val)coolest={p,val:v}
      }

      // Header readouts for Before & After panes
      const selCell=selectedCellId?pixels.find(p=>p.id===selectedCellId):null
      const peakCooled=sim.cells.size?[...sim.cells.values()].sort((a,b)=>b.drop-a.drop)[0]:null
      const refCell=selCell||(peakCooled?idx.cellMap.get(peakCooled.id):null)||hottest?.p
      if(!selectedCellId&&refCell)selectedCellId=refCell.id
      if(lastContext?.idx!==idx || lastContext.mode!==mode){
        cellPicker.replaceChildren(...idx.cells.map((c,i)=>{
          const t=mode==='night'?c.nightTemp:mode==='trees'?c.tree:mode==='built'?c.built:c.dayTemp
          return new Option(c.id+' · '+(t==null?'no reading':t+(['built','trees'].includes(mode)?'%':'°C')),String(i))
        }))
      }
      cellPicker.value=String(idx.cells.indexOf(idx.cellMap.get(selectedCellId)))
      cellPicker.disabled=cellAction.disabled=!idx.cells.length
      renderWardZoneCard(idx.cellMap.get(selectedCellId),sim,mode,nightContrast)
      if(refCell)wardLegendEl.append(' · Comparing '+refCell.id)
      if(hottest&&coolest)wardLegendEl.append(' · Observed range '+coolest.val+' to '+hottest.val+(mode==='trees'||mode==='built'?'%':'°C vs city'))

      if(beforeTempEl&&afterTempEl){
        if(mode==='built'||mode==='trees'){
          const v=refCell?(mode==='built'?refCell.built:refCell.tree):null
          beforeTempEl.textContent=v!==null?`${v}%`:'—'
          afterTempEl.textContent=v!==null?`${v}%`:'—'
          if(afterLabelEl)afterLabelEl.textContent='After · Unchanged layer'
        }else{
          const bTemp=refCell?(mode==='night'?refCell.nightTemp:refCell.dayTemp):null
          const canDrop=mode==='day'||(mode==='night'&&nightContrast>0)
          const cDrop=(canDrop&&refCell)?(sim.cells.get(refCell.id)?.drop||0):0
          beforeTempEl.textContent=bTemp!==null?`${bTemp.toFixed(2)}°C`:'—'
          if(mode==='night'&&nightContrast===0){
            afterTempEl.textContent=combined.length?'Unchanged (0°C)':beforeTempEl.textContent
            if(afterLabelEl)afterLabelEl.textContent='After · Night what-if'
          }else if(mode==='night'&&nightContrast>0){
            if(afterLabelEl)afterLabelEl.textContent='After · Night what-if'
            const prec=cDrop>0&&cDrop<0.01?3:2
            afterTempEl.textContent=bTemp!==null?(cDrop>0?`${(bTemp-cDrop).toFixed(prec)}°C (${nightDiffText(cDrop)})`:`${bTemp.toFixed(2)}°C`):'—'
          }else{
            if(afterLabelEl)afterLabelEl.textContent='After · Cooling scenario'
            afterTempEl.textContent=bTemp!==null?(cDrop>0?`${(bTemp-cDrop).toFixed(2)}°C (${cDrop>=0.01?'−'+cDrop.toFixed(2)+'°C':'−<0.01°C'})`:`${bTemp.toFixed(2)}°C`):'—'
          }
        }
      }

      const ctx={wno,w,idx,pixels,items:combined,sim,mode,styleMode,showHeat,showBld,showRds,showTrees,showTiles,grown,wardMeanAnom,hottest,coolest}
      lastContext=ctx
      populateWardPane(beforePane,ctx)
      populateWardPane(afterPane,ctx)
    }

    for(const w of data.wards){
      const p=document.createElementNS(ns,'path')
      p.setAttribute('d',w.path)
      p.setAttribute('data-ward',w.ward)
      p.setAttribute('class','city-ward'+(w.pilot?' is-pilot':''))
      p.setAttribute('tabindex','0')
      p.setAttribute('role','button')
      p.setAttribute('aria-label',`Ward ${w.ward} ${w.name}`)
      p.addEventListener('click',()=>{selectedWard=w.ward;renderAll(true)})
      p.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectedWard=w.ward;renderAll(true)}})
      svg.appendChild(p)
      pathMap.set(w.ward,p)
    }

    function applyTransform(){
      if(!stage)return
      stage.style.transform=`translate(${panX}px,${panY}px) scale(${zoom})`
    }

    const fmtS=v=>v===null||!Number.isFinite(v)?'—':`${v>=0?'+':''}${v.toFixed(2)}°C`

    function renderWeatherBanner(layer,censusWeight){
      if(!wxBanner)return
      if(!['day','night','exposure'].includes(layer)){
        wxBanner.textContent='Ward summaries · ESA WorldCover 2021 class 50 (built-up), class 10 (trees), Census of India 2011. Associations and risk are descriptive.'
        return
      }
      const isNight=layer==='night'||layer==='exposure'
      const wx=isNight?data.weather.night:data.weather.day
      const passCnt=isNight?data.passes.night.length:data.passes.day.length
      const cwNote=censusWeight==='none'?'':` · Census overlay: ${censusWeight==='child'?'Children 0–6 /km²':censusWeight==='worker'?'Workers /km²':'Total Density /km²'}`
      wxBanner.innerHTML=isNight
        ? `<b>ERA5 Night Weather (${passCnt} passes):</b> Air <b>${wx.airTempMean}°C</b> (${wx.airTempMin}–${wx.airTempMax}°C) · RH <b>${wx.rhMean}%</b> · Wind <b>${wx.windMean} km/h</b> · Nighttime city surface mean <b>${data.nightRefC}°C</b>${cwNote}`
        : `<b>ERA5 Afternoon Weather (${passCnt} passes):</b> Air <b>${wx.airTempMean}°C</b> (${wx.airTempMin}–${wx.airTempMax}°C) · RH <b>${wx.rhMean}%</b> · Solar <b>${wx.solarMean} W/m²</b> · Wind <b>${wx.windMean} km/h</b> · Surface baseline <b>${data.dayRefC}°C</b>${cwNote}`
    }

    function renderHeatmapRaster(layer,censusWeight){
      if(!canvas||!offCtx)return
      const ctx=canvas.getContext('2d')
      ctx.clearRect(0,0,canvas.width,canvas.height)
      const isRasterLayer=layer==='day'||layer==='night'||layer==='exposure'
      canvas.style.opacity=isRasterLayer?'1':'0'
      if(!isRasterLayer)return

      const img=offCtx.createImageData(hm.nx,hm.ny)
      const buf=img.data
      const useDay=layer==='day'
      const useExposure=layer==='exposure'||censusWeight!=='none'
      const cwKey=censusWeight==='none'?'density':censusWeight
      const span=useDay?3.2:2.4

      for(let k=0;k<hm.nx*hm.ny;k++){
        const widx=hm.wardIdx[k]
        const raw=useDay?hm.dayAnom10[k]:hm.nightAnom10[k]
        const p=k*4
        if(widx<0){
          buf[p]=0;buf[p+1]=0;buf[p+2]=0;buf[p+3]=0
          continue
        }
        if(raw===null){
          buf[p]=186;buf[p+1]=230;buf[p+2]=253;buf[p+3]=210
          continue
        }
        const anom=raw/10
        const w=data.wards[widx]
        const rgb=useExposure?exposureRgb(cellExposure(anom,w,cwKey)):heatRgb(anom,span)
        buf[p]=rgb[0];buf[p+1]=rgb[1];buf[p+2]=rgb[2];buf[p+3]=245
      }
      offCtx.putImageData(img,0,0)
      ctx.imageSmoothingEnabled=true
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(offscreen,pad,pad,svgW-2*pad,canvas.height-2*pad)
    }

    function renderDetail(w){
      if(!detailEl||!w)return
      const tierCls=(w.riskTier||'unknown').toLowerCase()
      const dayEst=Number.isFinite(w.dayTemp)?w.dayTemp.toFixed(2)+'°C':'—'
      const nightEst=Number.isFinite(w.nightTemp)?w.nightTemp.toFixed(2)+'°C':'—'
      detailEl.innerHTML=`
        <div class="city-detail-head">
          <div>
            <small>WARD ${w.ward} · ${(w.const||'').toUpperCase()} CONSTITUENCY${w.pilot?' · YESHWANTHPUR PILOT':''}</small>
            <h3>${w.name}</h3>
          </div>
          <span class="risk-pill ${tierCls}">${w.riskTier??'—'} Risk · ${w.riskScore??'—'}/100</span>
        </div>
        <p class="city-detail-foot">${w.riskComponents?'Ward screening score · heat '+w.riskComponents.thermal+'/45 · environment '+w.riskComponents.environment+'/30 · population '+w.riskComponents.population+'/25. The pixels show ward context only.':'Insufficient evidence for a ward score.'} <a href="docs/thermal.md">Scoring method</a></p>
        <div class="city-metrics">
          <div><small>Daytime surface</small><strong>${dayEst}</strong><em>${fmtS(w.dayAnom)} vs city (${w.dayPasses}/${s.dayPassCount} passes)</em></div>
          <div><small>Nighttime Surface</small><strong>${nightEst}</strong><em>${fmtS(w.nightAnom)} vs city (${w.nightPasses}/${s.nightPassCount} passes)</em></div>
          <div><small>Built-Up / Trees</small><strong>${w.builtPct}% / ${w.treePct}%</strong><em>ESA WorldCover 10 m</em></div>
          <div><small>Census Population</small><strong>${w.density.toLocaleString('en-IN')}/km²</strong><em>${w.pop.toLocaleString('en-IN')} across ${w.areaKm2} km²</em></div>
        </div>
        <p class="city-detail-foot">Census breakdown: <b>${w.childPct}%</b> aged 0–6 (${(w.childDensity||0).toLocaleString('en-IN')}/km²) · <b>${w.workerPct}%</b> workers (${(w.workerDensity||0).toLocaleString('en-IN')}/km²).${w.pilot?' <strong>Simulated at 100 m &amp; building scale above.</strong>':''}</p>
      `
    }

    // R5 • restore against local geometry only. Never trust imported effects or prices.
    window.wardDraft={
      snapshot(){
        if(!lastContext||lastContext.wno!==selectedWard)throw Error('Wait for the ward to finish loading.')
        const st=getWardState(selectedWard)
        return {...settings(st),ward:selectedWard,items:st.lastCombined,valid:st.valid,excluded:[...st.excludedKeys],
          idx:lastContext.idx,sim:st.lastSim,layer:wardHeatModeSel.value}
      },
      async restore(d){
        const wno=d.ward
        if(!byNo.has(wno)||!['budget','counts'].includes(d.mode)||!['DAY','NIGHT'].includes(d.phase))throw Error('Invalid ward or planning mode')
        const fields=[[wardFocusSel,d.counts?.focus],[wardStrategySel,d.strategy],[wardResearchScale,d.scale],[wardNightContrast,d.nightContrast]]
        if(wardFlux)fields.push([wardFlux,d.flux??854])
        if(fields.some(([el,v])=>![...el.options].some(o=>o.value===String(v))))throw Error('Unknown ward settings')
        const counts=[[wardTreesCountEl,d.counts.trees],[wardCorridorsCountEl,d.counts.corridors],[wardRoofsCountEl,d.counts.roofs]]
        if(counts.some(([el,n])=>!Number.isInteger(n)||n<0||n>5000))throw Error('Invalid ward counts')
        if(!Array.isArray(d.excluded)||d.excluded.some(k=>typeof k!=='string'||k.length>500))throw Error('Invalid exclusions')
        const rates=[[wardTreeRateEl,d.rates.tree],[wardPathRateEl,d.rates.path],[wardRoofRateEl,d.rates.roof],[wardPavementRateEl,d.rates.pavement]]
        if(rates.some(([,v])=>v!=null&&(!Number.isFinite(v)||v<=0)))throw Error('Invalid ward rates')
        if(d.cap!=null&&(!Number.isSafeInteger(d.cap)||d.cap<0))throw Error('Invalid ward budget')
        const token=generation
        const idx=await loadWardIndex(wno)
        if(!idx||token!==generation)throw Error('Ward changed or unavailable. Retry import.')
        const items=SHADEPlan.unpack(d.items,idx.buildings)
        const validate=site=>{
          if(site.roof)return idx.validRoof(site.roof)?site:null
          if(!site.b)return wSim.tryPlaceTree(idx,...site.a).item
          const [a,b]=site.walk||[site.a,site.b]
          return wSim.tryPlaceSegment(idx,a,b,[],site.pavement).item
        }
        const pool=wSim.buildWardPool(idx,d.grown,d.phase).slice()
        const known=new Set(pool.map(siteKey))
        if(items.some(s=>!s.manual&&!known.has(siteKey(s)))){
          for(const phase of ['DAY','NIGHT'])for(const grown of [false,true])pool.push(...wSim.buildWardPool(idx,grown,phase))
        }
        const recovered=wardUI.recover(items,{key:siteKey,pool,validate,clashes:shadeMod.clashes})
        const excluded=new Set(d.excluded)
        if(recovered.some(s=>!s.manual&&excluded.has(siteKey(s))))throw Error('An excluded site is active')
        verifyDraftCost(d,recovered)
        for(const [el,n] of counts)el.max=Math.max(n,+el.max)
        for(const [el,value] of [...fields,...counts,...rates,[wardBudgetInput,d.cap]])el.value=value??''
        wardHeatModeSel.value=d.phase==='NIGHT'?'night':(['trees','built'].includes(d.layer)?d.layer:'day')
        wardLockPlanCb.checked=!!d.locked
        wardMatched.checked=!!d.matched
        wardGrownCb.checked=!!d.grown
        wardEnforceCap.checked=!!d.enforce
        const st=getWardState(wno)
        st.history=[]
        st.planMode=d.mode
        st.manualItems=recovered.filter(s=>s.manual)
        st.rawAuto=recovered.filter(s=>!s.manual)
        st.excludedKeys=excluded
        st.hasPlan=true
        st.signature=wardUI.signature(settings(st))
        selectedWard=wno
        setTool('inspect',false)
        renderAll(true)
      }
    }

    let page=0
    const pager=document.createElement('div')
    pager.className='ward-pager'
    pager.setAttribute('aria-live','polite')
    rowsEl?.closest('.city-table-wrap')?.before(pager)
    function renderAll(refitWard=false){
      const layer=layerSel?layerSel.value:'day'
      if(censusSel){
        censusSel.disabled=!['day','night','exposure'].includes(layer)
        censusSel.options[0].disabled=layer==='exposure'
        if(layer==='exposure'&&censusSel.value==='none')censusSel.value='density'
      }
      const censusWeight=censusSel?.disabled?'none':layer==='exposure'&&censusSel?.value==='none'?'density':censusSel?.value||'none'
      const showPilot=pilotCb?pilotCb.checked:true
      const showBorders=bordersCb?bordersCb.checked:true
      const isRaster=layer==='day'||layer==='night'||layer==='exposure'

      renderWeatherBanner(layer,censusWeight)
      renderHeatmapRaster(layer,censusWeight)

      const leg=legend(layer,censusWeight)
      if(legendEl){
        legendEl.innerHTML=`<div class="city-leg-title">${leg.title}</div><div class="city-leg-bar"><span style="background:${leg.grad}"></span><div class="city-leg-labels"><b>${leg.low}</b><b>${leg.mid}</b><b>${leg.high}</b></div></div>`
      }
      svg.classList.toggle('show-pilot',showPilot)
      svg.classList.toggle('is-raster-mode',isRaster)
      svg.classList.toggle('hide-borders',!showBorders)

      for(const w of data.wards){
        const p=pathMap.get(w.ward)
        p.style.fill=isRaster?'transparent':tint(w,layer)
        p.classList.toggle('is-selected',w.ward===selectedWard)
      }
      renderDetail(byNo.get(selectedWard)||data.wards[0])
      renderWardLeaflet(selectedWard,refitWard)

      renderRows()
    }
    function renderRows(){
      const layer=layerSel?.value||'day'
      const censusWeight=censusSel?.disabled?'none':censusSel?.value||'none'
      const q=searchEl?searchEl.value:''
      const tier=tierSel?tierSel.value:'all'
      const sortKey=sortSel?sortSel.value:'riskScore'
      const pilotOnly=tier==='pilot'
      const phaseForExp=layer==='day'?'day':'night'
      const cwForExp=censusWeight==='none'?'density':censusWeight

      const matches=filter({query:q,tier:pilotOnly?'all':tier,pilotOnly}).sort((a,b)=>{
        if(sortKey==='exposure'){
          const ea=wardExposureScore(a,phaseForExp,cwForExp)??-1
          const eb=wardExposureScore(b,phaseForExp,cwForExp)??-1
          return eb-ea||a.ward-b.ward
        }
        const va=Number.isFinite(a[sortKey])?a[sortKey]:-Infinity
        const vb=Number.isFinite(b[sortKey])?b[sortKey]:-Infinity
        return vb-va||a.ward-b.ward
      })
      if(rowsEl){
        const pages=Math.max(1,Math.ceil(matches.length/25))
        page=Math.min(page,pages-1)
        const offset=25*page
        pager.replaceChildren()
        for(const [label,increment] of [['Previous',-1],['Next',1]]){
          const btn=document.createElement('button')
          btn.type='button'
          btn.textContent=label
          btn.disabled=page+increment<0||page+increment>=pages
          btn.onclick=()=>{page+=increment;renderRows()}
          pager.append(btn)
        }
        pager.append('Table only · '+matches.length+' matches · '+(page+1)+' / '+pages)
        const head=rowsEl.closest('table').querySelector('thead tr')
        if(head.children.length===8)head.append(document.createElement('th'))
        head.lastElementChild.textContent='Exposure /100 · '+phaseForExp+' × '+cwForExp
        rowsEl.innerHTML=matches.slice(offset,offset+25).map((w,idx)=>`
          <tr class="${w.ward===selectedWard?'is-row-selected':''}" data-ward="${w.ward}" tabindex="0" aria-selected="${w.ward===selectedWard}">
            <td>${offset+idx+1}</td>
            <td><b>W${w.ward}</b> ${w.name}${w.pilot?' <span class="pilot-tag">Pilot</span>':''}</td>
            <td>${w.riskScore??'—'}</td>
            <td>${fmtS(w.nightAnom)}</td>
            <td>${fmtS(w.dayAnom)}</td>
            <td>${w.builtPct}%</td>
            <td>${w.treePct}%</td>
            <td>${w.density.toLocaleString('en-IN')}</td><td>${wardExposureScore(w,phaseForExp,cwForExp)??'—'}</td>
          </tr>
        `).join('')
        if(!matches.length){
          const msg=rowsEl.insertRow().insertCell()
          msg.colSpan=9;msg.className='empty';msg.textContent='No wards match “'+q+'”.'
        }
        rowsEl.querySelectorAll('tr[data-ward]').forEach(tr=>{
          tr.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();tr.click()}}
          tr.addEventListener('click',()=>{selectedWard=Number(tr.dataset.ward);renderAll(true)})
        })
      }
    }

    const wrap=svg.closest('.city-viewport')
    if(wrap&&hoverTip){
      wrap.addEventListener('mousemove',e=>{
        const rect=svg.getBoundingClientRect()
        const u=(e.clientX-rect.left)/rect.width*svgW
        const v=(e.clientY-rect.top)/rect.height*svgH
        const gx=Math.floor((u-pad)/(svgW-2*pad)*hm.nx)
        const gy=Math.floor((v-pad)/(svgH-2*pad)*hm.ny)
        const c=cellAt(gx,gy)
        if(!c||!c.ward){hoverTip.hidden=true;return}
        const layer=layerSel?layerSel.value:'day'
        const isDay=layer==='day'
        const w=c.ward,weight=censusSel?.value||'none'
        const t=isDay?c.dayTemp:c.nightTemp
        const anomaly=isDay?c.dayAnom:c.nightAnom
        const n=(isDay?c.dayDates:c.nightDates).length
        const weighting=weight==='none'?'density':weight
        const overlay=layer==='exposure'||weight!=='none'
        const title={built:w.builtPct+'% built-up',trees:w.treePct+'% tree cover',risk:'Risk '+(w.riskScore??'—')+'/100',density:fmtNum(w.density)+' residents/km²'}
        const metric=title[layer]||(!Number.isFinite(t)?'No observation':(isDay?'Day':'Night')+' '+t+'°C · '+fmtS(anomaly)+' · '+n+' passes'+
          (overlay?' · '+weighting+' exposure '+Math.round(100*cellExposure(anomaly,w,weighting))+'/100':''))
        hoverTip.hidden=false
        hoverTip.textContent='W'+w.ward+' '+w.name+' · '+metric
      })
      wrap.addEventListener('mouseleave',()=>{hoverTip.hidden=true})
    }

    if(wrap&&stage){
      let dragging=false,sx=0,sy=0,ox=0,oy=0
      wrap.addEventListener('pointerdown',e=>{
        if(zoom<=1)return
        dragging=true;sx=e.clientX;sy=e.clientY;ox=panX;oy=panY
      })
      window.addEventListener('pointermove',e=>{
        if(!dragging)return
        panX=clamp(ox+(e.clientX-sx),-220*zoom,220*zoom)
        panY=clamp(oy+(e.clientY-sy),-220*zoom,220*zoom)
        applyTransform()
      })
      window.addEventListener('pointerup',()=>{dragging=false})
      if(zoomInBtn)zoomInBtn.addEventListener('click',()=>{zoom=Math.min(4,round(zoom*1.35,2));applyTransform()})
      if(zoomOutBtn)zoomOutBtn.addEventListener('click',()=>{zoom=Math.max(1,round(zoom/1.35,2));if(zoom===1){panX=0;panY=0};applyTransform()})
      if(zoomResetBtn)zoomResetBtn.addEventListener('click',()=>{zoom=1;panX=0;panY=0;applyTransform()})
    }

    if(wardModeBudgetBtn){
      wardModeBudgetBtn.addEventListener('click',()=>{
        getWardState(selectedWard).planMode='budget'
        renderWardLeaflet(selectedWard,false,true)
      })
    }
    if(wardModeCountsBtn){
      wardModeCountsBtn.addEventListener('click',()=>{
        const st=getWardState(selectedWard)
        if(st.planMode==='budget'){
          st.planMode='counts'
          wardEnforceCap.checked=true
          st.signature=wardUI.signature(settings(st))
        }
        renderWardLeaflet(selectedWard,false,false)
      })
    }
    if(wardRunPlanBtn){
      wardRunPlanBtn.addEventListener('click',()=>{
        const st=getWardState(selectedWard)
        st.planMode='budget'
        setTool('inspect',false)
        setSimHint('Ranking with '+wardStrategySel.selectedOptions[0].textContent+' · manual edits and exclusions preserved.')
        renderWardLeaflet(selectedWard,false,true)
      })
    }
    if(wardPresetClearBtn){
      wardPresetClearBtn.addEventListener('click',()=>{
        const st=getWardState(selectedWard)
        st.planMode='counts'
        setTool('inspect',false)
        st.history=[];st.rawAuto=[];st.rawGains=[];st.manualItems=[];st.excludedKeys.clear();st.hasPlan=true
        anchor=null;hoverLatLon=null;drawHoverPreview()
        if(wardTreesCountEl)wardTreesCountEl.value=0
        if(wardCorridorsCountEl)wardCorridorsCountEl.value=0
        if(wardRoofsCountEl)wardRoofsCountEl.value=0
        setSimHint('Cleared ward interventions.')
        renderWardLeaflet(selectedWard,false,false)
      })
    }
    if(wardUndoBtn){
      wardUndoBtn.addEventListener('click',()=>{
        const st=getWardState(selectedWard)
        if(anchor){anchor=null;hoverLatLon=null;drawHoverPreview();setSimHint('Cancelled corridor/pavement start point.');renderWardLeaflet(selectedWard,false,false);return}
        const edit=st.history.pop()
        if(!edit)return
        st.manualItems=edit.manual
        st.excludedKeys=edit.excluded
        st.rawAuto=edit.auto
        st.signature=edit.stamp
        setSimHint('Undid the last map edit.')
        renderWardLeaflet(selectedWard,false,false)
      })
    }
    if(wardClearManualBtn){
      wardClearManualBtn.addEventListener('click',()=>{
        const st=getWardState(selectedWard)
        rememberWardEdit(st)
        anchor=null;hoverLatLon=null;drawHoverPreview();st.manualItems=[]
        setSimHint('Cleared all manual ward interventions.')
        renderWardLeaflet(selectedWard,false,false)
      })
    }
    if(wardRestoreRemovedBtn){
      wardRestoreRemovedBtn.addEventListener('click',()=>{
        rememberWardEdit(getWardState(selectedWard))
        getWardState(selectedWard).excludedKeys.clear()
        setSimHint('Removed placements are eligible again. Reranked with current controls.','ok')
        renderWardLeaflet(selectedWard,false,true)
      })
    }
    for(const el of [wardTreesCountEl,wardCorridorsCountEl,wardRoofsCountEl,wardFocusSel,wardEnforceCap]){
      if(el)el.addEventListener('input',()=>{
        getWardState(selectedWard).planMode='counts'
        renderWardLeaflet(selectedWard,false,true)
      })
    }
    for(const el of [wardBudgetInput,wardStrategySel]){
      if(el)el.addEventListener('input',()=>{
        if(el===wardStrategySel)getWardState(selectedWard).planMode='budget'
        setTool('inspect',false)
        renderWardLeaflet(selectedWard,false,true)
      })
    }
    for(const el of [wardTreeRateEl,wardPathRateEl,wardRoofRateEl,wardPavementRateEl]){
      if(el)el.addEventListener('input',()=>{
        const st=getWardState(selectedWard)
        setTool('inspect',false)
        renderWardLeaflet(selectedWard,false,true)
      })
    }
    wardMatched.addEventListener('change',()=>renderWardLeaflet(selectedWard,false,true))
    wardFlux?.addEventListener('change',()=>renderWardLeaflet(selectedWard,false,false))
    if(wardResearchScale)wardResearchScale.addEventListener('input',()=>renderWardLeaflet(selectedWard,false,false))
    if(wardGrownCb)wardGrownCb.addEventListener('change',()=>renderWardLeaflet(selectedWard,false,!(wardLockPlanCb?.checked??true)))
    if(wardLockPlanCb)wardLockPlanCb.addEventListener('change',()=>renderWardLeaflet(selectedWard,false,!(wardLockPlanCb?.checked??true)))
    if(wardToDayBtn&&wardHeatModeSel){
      wardToDayBtn.addEventListener('click',()=>{
        wardHeatModeSel.value='day'
        setTool('inspect',false)
        setSimHint('Daytime sensitivity · illustrative assumptions only.')
        renderWardLeaflet(selectedWard,false,false)
      })
    }
    if(wardZoomZoneBtn){
      wardZoomZoneBtn.addEventListener('click',()=>focusWardHotspot(selectedWard,17.5))
    }
    if(wardFitBtn){
      wardFitBtn.addEventListener('click',()=>{
        if(!currentFitBounds)return
        syncing=true
        if(beforePane)beforePane.map.fitBounds(currentFitBounds,{padding:[12,12],maxZoom:16,animate:false})
        if(afterPane)afterPane.map.fitBounds(currentFitBounds,{padding:[12,12],maxZoom:16,animate:false})
        syncing=false
        refreshGeometry()
      })
    }
    if(wardHeatModeSel){
      wardHeatModeSel.addEventListener('change',()=>{
        setTool('inspect',false)
        const lock=wardLockPlanCb?wardLockPlanCb.checked:true
        renderWardLeaflet(selectedWard,false,!lock)
      })
    }
    [wardHeatStyleSel,wardNightContrast,wardShowHeatCb,wardShowBuildingsCb,wardShowRoadsCb,wardShowTreesCb,wardShowTilesCb].forEach(el=>el&&el.addEventListener('change',()=>renderWardLeaflet(selectedWard,false,false)));
    ;[layerSel,censusSel,pilotCb,bordersCb].forEach(el=>el&&el.addEventListener('change',()=>renderAll(false)))
    for(const el of [tierSel,sortSel,searchEl])el?.addEventListener(el===searchEl?'input':'change',()=>{page=0;renderRows()})
    renderAll(true);
    let bengaluruShownOnce=Boolean(beforePane&&beforePane.map.getSize().x>0);
    window.addEventListener('shade:tabchange',e=>{
      const tab=e.detail?.tab;
      if(tab==='bengaluru'||tab==='all'){
        requestAnimationFrame(()=>{
          if(beforePane)beforePane.map.invalidateSize({animate:false});
          if(afterPane)afterPane.map.invalidateSize({animate:false});
          const hasSize=Boolean(beforePane&&beforePane.map.getSize().x>0);
          renderWardLeaflet(selectedWard,!bengaluruShownOnce,false);
          if(hasSize)bengaluruShownOnce=true;
        });
      }
    });
  }

  return {data,byWard:n=>byNo.get(n)||null,gridTint,wardPixels,cellAt,censusFactor,cellExposure,wardExposureScore,tint,legend,rank,filter,summaryStats,mount}
})()

if(typeof document!=='undefined'){
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>bengaluruCity.mount())
  else bengaluruCity.mount()
}
if(typeof module!=='undefined')module.exports=bengaluruCity
