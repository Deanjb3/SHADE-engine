// Citywide 198-ward Bengaluru hot-to-cold thermal heatmap, ERA5 weather, Census explorer & Leaflet ward micro-map
const bengaluruCity=(()=>{
  const data=typeof module==='undefined'?cityData:require('./city-data.js')
  const rasters=typeof module==='undefined'?(typeof cityRasters!=='undefined'?cityRasters:null):require('./city-rasters.js')
  const round=(n,d=2)=>Math.round(n*10**d)/10**d
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))
  const byNo=new Map(data.wards.map((w,i)=>[w.ward,{...w,_idx:i}]))
  const hm=data.heatmap

  // Decode packed 70m native ECOSTRESS & WorldCover rasters lazily once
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
    const dayU8=decodeB64Bytes(rasters.dayAnomB64)
    const nightU8=decodeB64Bytes(rasters.nightAnomB64)
    decoded={
      w:rasters.w,h:rasters.h,
      wardMask:decodeB64Bytes(rasters.wardMaskB64),
      dayI8:new Int8Array(dayU8.buffer,dayU8.byteOffset,dayU8.byteLength),
      nightI8:new Int8Array(nightU8.buffer,nightU8.byteOffset,nightU8.byteLength),
      builtPct:decodeB64Bytes(rasters.builtPctB64),
      treePct:decodeB64Bytes(rasters.treePctB64),
    }
    return decoded
  }

  function cellLatLon(r,c){
    return [
      rasters.lat0+rasters.dLatRow*r+rasters.dLatCol*c,
      rasters.lon0+rasters.dLonRow*r+rasters.dLonCol*c,
    ]
  }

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
        const dRaw=R.dayI8[k],nRaw=R.nightI8[k]
        const built=R.builtPct[k]===255?null:R.builtPct[k]
        const tree=R.treePct[k]===255?null:R.treePct[k]
        const dayAnom=dRaw===-128?null:dRaw/10
        const nightAnom=nRaw===-128?null:nRaw/10
        out.push({
          id:`r${r}c${c}`,
          r,c,lat,lon,built,tree,dayAnom,nightAnom,
          dayTemp:dayAnom===null?null:round(data.dayRefC+dayAnom,1),
          nightTemp:nightAnom===null?null:round(data.nightRefC+nightAnom,1),
        })
      }
    }
    return out
  }

  function pointInRing(lat,lon,ring){
    let inside=false
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const [yi,xi]=ring[i],[yj,xj]=ring[j]
      if(((yi>lat)!==(yj>lat))&&(lon<(xj-xi)*(lat-yi)/(yj-yi||1e-12)+xi))inside=!inside
    }
    return inside
  }
  function pointInWard(lat,lon,w){
    return (w.rings||[]).some(r=>pointInRing(lat,lon,r))
  }

  // Exact HeatLens Yeshwanthpur 9-stop thermal palette for ward grid squares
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
      dayTemp:dayAnom===null?null:round(data.dayRefC+dayAnom,1),
      nightTemp:nightAnom===null?null:round(data.nightRefC+nightAnom,1),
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
        title:`${isDay?'Afternoon Peak':'Nighttime'} Thermal Heatmap (~274 m · Cold → Hot °C, city mean ${ref}°C)`,
        low:`Cold ≤${round(ref-span,1)}°C`,mid:`Mean ${ref}°C`,high:`Hot ≥${round(ref+span,1)}°C`,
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

  let localOsmFeatures=null
  function getLocalYeshFeatures(){
    if(localOsmFeatures)return localOsmFeatures
    if(typeof ways==='undefined')return {blds:[],parks:[],trees:[]}
    const toLL=([x,y])=>[13.017-y/110630,77.547+x/108478]
    const blds=[],parks=[]
    for(const item of ways){
      const t=item.tags||{}
      if(t.building&&item.coords&&item.coords.length>=3){
        const latlngs=item.coords.map(toLL)
        const c=latlngs.reduce((a,p)=>[a[0]+p[0],a[1]+p[1]],[0,0])
        blds.push({lat:c[0]/latlngs.length,lon:c[1]/latlngs.length,latlngs,label:t.building==='yes'?'Building':t.building})
      }else if((t.leisure==='park'||t.leisure==='garden'||t.leisure==='playground')&&item.coords&&item.coords.length>=3){
        const latlngs=item.coords.map(toLL)
        const c=latlngs.reduce((a,p)=>[a[0]+p[0],a[1]+p[1]],[0,0])
        parks.push({lat:c[0]/latlngs.length,lon:c[1]/latlngs.length,latlngs,label:t.leisure})
      }
    }
    localOsmFeatures={blds,parks,trees:[]}
    return localOsmFeatures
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

    const wardMapEl=document.getElementById('wardLeafletMap')
    const wardTitleEl=document.getElementById('wardLeafletTitle')
    const wardSubEl=document.getElementById('wardLeafletSub')
    const wardStatusEl=document.getElementById('wardLeafletStatus')
    const wardFitBtn=document.getElementById('wardFitBtn')
    const wardHeatModeSel=document.getElementById('wardHeatMode')
    const wardHeatStyleSel=document.getElementById('wardHeatStyle')
    const wardShowHeatCb=document.getElementById('wardShowHeat')
    const wardShowBuildingsCb=document.getElementById('wardShowBuildings')
    const wardShowTreesCb=document.getElementById('wardShowTrees')
    const wardShowTilesCb=document.getElementById('wardShowTiles')

    const s=summaryStats()
    if(statsEl){
      statsEl.innerHTML=`
        <div class="kpi"><small>Bengaluru Extent</small><strong>${s.wardCount} wards</strong><span>${s.totalAreaKm2.toLocaleString('en-IN')} km² · ${(s.totalPop/1e6).toFixed(2)}M residents</span></div>
        <div class="kpi"><small>High-Risk Wards</small><strong>${s.high} of ${s.wardCount}</strong><span>${s.mod} Moderate · ${s.low} Low vulnerability</span></div>
        <div class="kpi"><small>Thermal Range (Hot ↔ Cold)</small><strong>${s.dayRefC}°C day</strong><span>${s.nightRefC}°C night surface baseline (~${Math.round(hm.cellM)} m)</span></div>
        <div class="kpi"><small>Built-Up &amp; Tree Drivers</small><strong>r = +${s.correlations.nightBuilt.toFixed(2)}</strong><span>Night built warming · r = ${s.correlations.dayTree.toFixed(2)} day tree cooling</span></div>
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
    let zoom=1,panX=0,panY=0

    let lmap=null,tileLayer=null,buildingVecGroup=null,heatGridGroup=null,boundaryGroup=null,treeGroup=null,labelGroup=null,heatLayer=null
    let currentFitBounds=null
    const osmCache=new Map()
    let osmAbort=null

    if(wardMapEl&&typeof L!=='undefined'){
      lmap=L.map(wardMapEl,{zoomControl:true,preferCanvas:true,attributionControl:true}).setView([13.017,77.547],14)
      const isFileOrNoRef=typeof location!=='undefined'&&location.protocol==='file:'
      const fallbackUrl='https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'
      const fallbackOpts={maxZoom:19,maxNativeZoom:17,attribution:'Tiles &copy; Esri'}
      const osmOpts={
        maxZoom:19,
        maxNativeZoom:18,
        referrerPolicy:'strict-origin-when-cross-origin',
        attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }
      let swappedFallback=isFileOrNoRef
      let tileErrCount=0
      tileLayer=isFileOrNoRef
        ?L.tileLayer(fallbackUrl,fallbackOpts).addTo(lmap)
        :L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',osmOpts).addTo(lmap)
      tileLayer.on('tileerror',()=>{
        tileErrCount++
        if(!swappedFallback&&tileErrCount>=2&&lmap){
          swappedFallback=true
          const wasOn=lmap.hasLayer(tileLayer)
          if(wasOn)lmap.removeLayer(tileLayer)
          tileLayer=L.tileLayer(fallbackUrl,fallbackOpts)
          if(wasOn)tileLayer.addTo(lmap)
        }
      })
      // Layer stack matching Yeshwanthpur: buildings underneath -> translucent white-bordered 70m grid -> trees & boundary -> dark-teal pill badges
      buildingVecGroup=L.layerGroup().addTo(lmap)
      heatGridGroup=L.layerGroup().addTo(lmap)
      treeGroup=L.layerGroup().addTo(lmap)
      boundaryGroup=L.layerGroup().addTo(lmap)
      labelGroup=L.layerGroup().addTo(lmap)

      lmap.on('zoomend',()=>{
        const z=lmap.getZoom()
        const rHeat=clamp(Math.round(3.8*Math.pow(2,z-12)),15,68)
        if(heatLayer)heatLayer.setOptions({radius:rHeat,blur:Math.round(rHeat*0.78),maxZoom:Math.max(12,Math.round(z))})
      })
    }

    function addPillBadge(lat,lon,text,tone='hot'){
      if(!labelGroup)return
      const icon=L.divIcon({
        className:'wl-pill-wrap',
        iconSize:[0,0],
        html:`<div class="wl-pill-box"><span class="wl-pill">${text}</span><span class="wl-pin ${tone}"></span></div>`,
      })
      L.marker([lat,lon],{icon,interactive:false}).addTo(labelGroup)
    }

    function drawVectorBuildingsAndParks(w,osm){
      if(!buildingVecGroup||!treeGroup||!osm)return
      const showB=wardShowBuildingsCb?wardShowBuildingsCb.checked:true
      const showT=wardShowTreesCb?wardShowTreesCb.checked:true
      buildingVecGroup.clearLayers()

      if(showB&&osm.blds.length){
        const shown=osm.blds.slice(0,2200)
        for(const b of shown){
          if(!pointInWard(b.lat,b.lon,w))continue
          L.polygon(b.latlngs,{
            color:'#334155',
            weight:0.75,
            opacity:0.72,
            fillColor:'#64748b',
            fillOpacity:0.18,
            interactive:false,
          }).addTo(buildingVecGroup)
        }
      }
      if(showT&&osm.parks&&osm.parks.length){
        for(const pk of osm.parks){
          if(!pointInWard(pk.lat,pk.lon,w))continue
          L.polygon(pk.latlngs,{color:'#15803d',weight:1.2,fillColor:'#22c55e',fillOpacity:0.30})
            .bindPopup(`<b>Green space (${pk.label})</b> · W${w.ward} ${w.name}`)
            .addTo(treeGroup)
        }
      }
      if(showT&&osm.trees&&osm.trees.length){
        for(const tr of osm.trees.slice(0,1200)){
          if(!pointInWard(tr.lat,tr.lon,w))continue
          L.circleMarker([tr.lat,tr.lon],{radius:3.5,color:'#ffffff',weight:1.2,fillColor:'#2d8a4e',fillOpacity:0.92}).addTo(treeGroup)
        }
      }
    }

    async function loadOsmForWard(w,pixels){
      if(!lmap)return
      const local=getLocalYeshFeatures()
      const overlapsYesh=w.pilot||(w.bbox[0]<=13.025&&w.bbox[2]>=13.008&&w.bbox[1]<=77.558&&w.bbox[3]>=77.537)
      if(overlapsYesh&&local.blds.length){
        const cnt=local.blds.filter(b=>pointInWard(b.lat,b.lon,w)).length
        if(cnt>80){
          drawVectorBuildingsAndParks(w,local)
          if(wardStatusEl)wardStatusEl.textContent=`${pixels.length} cells (70 m) · ${cnt.toLocaleString('en-IN')} buildings · ${w.treePct}% trees`
          return
        }
      }
      if(osmCache.has(w.ward)){
        const cached=osmCache.get(w.ward)
        drawVectorBuildingsAndParks(w,cached)
        if(wardStatusEl)wardStatusEl.textContent=`${pixels.length} cells (70 m) · ${cached.inWardCount.toLocaleString('en-IN')} buildings · ${w.treePct}% trees`
        return
      }
      if(osmAbort){osmAbort.abort();osmAbort=null}
      if(typeof fetch==='undefined')return

      const [sLat,wLon,nLat,eLon]=w.bbox
      const spanAreaKm2=(nLat-sLat)*111*(eLon-wLon)*108
      if(spanAreaKm2>28){
        if(wardStatusEl)wardStatusEl.textContent=`${pixels.length} cells (70 m) · Built ${w.builtPct}% · Trees ${w.treePct}%`
        return
      }
      if(wardStatusEl)wardStatusEl.textContent=`${pixels.length} cells (70 m) · loading buildings...`
      const ctrl=new AbortController()
      osmAbort=ctrl
      const timer=setTimeout(()=>ctrl.abort(),12000)
      const q=`[out:json][timeout:10][maxsize:6000000];(way["building"](${sLat},${wLon},${nLat},${eLon});way["leisure"~"park|garden"](${sLat},${wLon},${nLat},${eLon});node["natural"="tree"](${sLat},${wLon},${nLat},${eLon}););out geom;`
      try{
        const resp=await fetch('https://overpass-api.de/api/interpreter',{method:'POST',body:'data='+encodeURIComponent(q),signal:ctrl.signal})
        clearTimeout(timer)
        if(!resp.ok)throw new Error(`HTTP ${resp.status}`)
        const raw=await resp.json()
        const blds=[],parks=[],trees=[]
        for(const el of (raw.elements||[])){
          if(el.type==='node'&&el.lat&&el.lon){
            trees.push({lat:el.lat,lon:el.lon})
          }else if(el.type==='way'&&el.geometry&&el.geometry.length>=3){
            const latlngs=el.geometry.map(g=>[g.lat,g.lon])
            const c=latlngs.reduce((a,p)=>[a[0]+p[0],a[1]+p[1]],[0,0])
            const obj={lat:c[0]/latlngs.length,lon:c[1]/latlngs.length,latlngs,label:el.tags?.building==='yes'?'Building':(el.tags?.building||el.tags?.leisure||'feature')}
            if(el.tags?.building)blds.push(obj)
            else parks.push(obj)
          }
        }
        const inWardCount=blds.filter(b=>pointInWard(b.lat,b.lon,w)).length
        const bundle={blds,parks,trees,inWardCount}
        osmCache.set(w.ward,bundle)
        if(selectedWard===w.ward){
          drawVectorBuildingsAndParks(w,bundle)
          if(wardStatusEl)wardStatusEl.textContent=`${pixels.length} cells (70 m) · ${inWardCount.toLocaleString('en-IN')} buildings · ${w.treePct}% trees`
        }
      }catch(_err){
        clearTimeout(timer)
        if(selectedWard===w.ward&&wardStatusEl){
          wardStatusEl.textContent=`${pixels.length} cells (70 m) · Built ${w.builtPct}% · Trees ${w.treePct}%`
        }
      }
    }

    function cellColor(p,mode,wardMeanAnom){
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
      // Blend city anomaly + within-ward local contrast so every ward shows crisp Yeshwanthpur-style thermal separation
      const contrast=(anom*0.6+(anom-wardMeanAnom)*0.65)/1.35
      return gridTint(contrast)
    }

    function renderWardLeaflet(wno,refit=false){
      const w=byNo.get(wno)
      if(!w||!lmap)return
      const pixels=wardPixels(wno)
      const mode=wardHeatModeSel?wardHeatModeSel.value:'day'
      const styleMode=wardHeatStyleSel?wardHeatStyleSel.value:'grid'
      const showHeat=wardShowHeatCb?wardShowHeatCb.checked:true
      const showTrees=wardShowTreesCb?wardShowTreesCb.checked:true
      const showTiles=wardShowTilesCb?wardShowTilesCb.checked:true

      if(wardTitleEl)wardTitleEl.textContent=`Ward ${w.ward} · ${w.name}`
      if(wardSubEl)wardSubEl.textContent=`${(w.const||'').toUpperCase()} CONSTITUENCY · ${w.areaKm2} KM² · LEAFLET × ECOSTRESS × BUILDINGS & TREES`

      if(tileLayer){
        if(showTiles&&!lmap.hasLayer(tileLayer))tileLayer.addTo(lmap)
        else if(!showTiles&&lmap.hasLayer(tileLayer))lmap.removeLayer(tileLayer)
      }

      buildingVecGroup.clearLayers()
      heatGridGroup.clearLayers()
      treeGroup.clearLayers()
      boundaryGroup.clearLayers()
      labelGroup.clearLayers()
      if(heatLayer){lmap.removeLayer(heatLayer);heatLayer=null}

      const wardPolys=w.rings.map(r=>L.polygon(r,{color:'#123932',weight:2.2,opacity:0.85,fill:false,dashArray:'5 4',interactive:false}))
      wardPolys.forEach(p=>boundaryGroup.addLayer(p))
      const fg=L.featureGroup(wardPolys)
      currentFitBounds=fg.getBounds()
      if(refit){
        selectedCellId=null
        lmap.fitBounds(currentFitBounds,{padding:[14,14],maxZoom:16,animate:false})
      }

      const finAnoms=pixels.map(p=>mode==='night'?p.nightAnom:p.dayAnom).filter(Number.isFinite)
      const wardMeanAnom=finAnoms.length?finAnoms.reduce((a,b)=>a+b,0)/finAnoms.length:0

      // Find hottest & coolest/canopy landmark cell for Yeshwanthpur-style pill badges
      let hottest=null,coolest=null
      for(const p of pixels){
        const v=mode==='trees'?p.tree:mode==='built'?p.built:(mode==='night'?p.nightAnom:p.dayAnom)
        if(v===null)continue
        if(!hottest||v>hottest.val)hottest={p,val:v}
        if(!coolest||v<coolest.val)coolest={p,val:v}
      }

      if(showHeat&&styleMode==='grid'){
        const halfLat=Math.abs(rasters.dLatRow)*0.5
        const halfLon=Math.abs(rasters.dLonCol)*0.5
        for(const p of pixels){
          const isSel=selectedCellId===p.id
          const fill=cellColor(p,mode,wardMeanAnom)
          const hasData=(mode==='trees'?p.tree:mode==='built'?p.built:(mode==='night'?p.nightAnom:p.dayAnom))!==null
          const rect=L.rectangle([[p.lat-halfLat,p.lon-halfLon],[p.lat+halfLat,p.lon+halfLon]],{
            color:isSel?'#123932':'#ffffff',
            weight:isSel?2.6:1.05,
            opacity:isSel?1:0.78,
            fillColor:fill,
            fillOpacity:hasData?0.58:0.48,
          })
          const aDay=p.dayAnom===null?'—':`${p.dayTemp}°C (${p.dayAnom>=0?'+':''}${p.dayAnom}°C)`
          const aNight=p.nightAnom===null?'—':`${p.nightTemp}°C (${p.nightAnom>=0?'+':''}${p.nightAnom}°C)`
          rect.bindPopup(`<b>70 m Zone · W${w.ward} ${w.name}</b><br>Afternoon: ${aDay}<br>Night: ${aNight}<br>Built-up: ${p.built??'—'}% · Trees: ${p.tree??'—'}%`)
          rect.on('click',()=>{selectedCellId=p.id;renderWardLeaflet(wno,false)})
          rect.addTo(heatGridGroup)
        }
      }else if(showHeat&&styleMode==='smooth'&&typeof L.heatLayer==='function'){
        const pts=[]
        for(const p of pixels){
          let weight=null
          if(mode==='day'&&p.dayAnom!==null)weight=clamp((p.dayAnom+2.2)/5.2,0.08,1.0)
          else if(mode==='night'&&p.nightAnom!==null)weight=clamp((p.nightAnom+1.8)/4.4,0.08,1.0)
          else if(mode==='built'&&p.built!==null)weight=clamp(p.built/100,0.08,1.0)
          else if(mode==='trees'&&p.tree!==null&&p.tree>2)weight=clamp(p.tree/55,0.1,1.0)
          if(weight!==null)pts.push([p.lat,p.lon,weight])
        }
        const z=lmap.getZoom()
        const rHeat=clamp(Math.round(3.8*Math.pow(2,z-12)),15,68)
        const grad=mode==='trees'
          ?{0.2:'#dcfce7',0.5:'#4ade80',0.8:'#16a34a',1.0:'#14532d'}
          :{0.15:'#1344b3',0.38:'#58d2c8',0.55:'#f8f1ac',0.78:'#ff863d',1.0:'#a50e39'}
        heatLayer=L.heatLayer(pts,{radius:rHeat,blur:Math.round(rHeat*0.78),maxZoom:Math.max(12,Math.round(z)),max:1.0,minOpacity:0.42,gradient:grad}).addTo(lmap)
      }

      // Crisp emerald tree canopy markers like Yeshwanthpur tree pins
      if(showTrees){
        for(const p of pixels){
          if(p.tree===null||p.tree<15)continue
          L.circleMarker([p.lat,p.lon],{
            radius:p.tree>=40?5:3.5,
            stroke:true,
            color:'#ffffff',
            weight:1.4,
            fillColor:'#2d8a4e',
            fillOpacity:0.9,
          }).bindPopup(`<b>Tree Canopy · W${w.ward} ${w.name}</b><br>Tree cover: ${p.tree}% · Built-up: ${p.built}%`)
            .addTo(treeGroup)
        }
      }

      // Show pill badges matching Yeshwanthpur style: selected cell pill (if clicked) or ward hotspot/coolest callouts
      const selCell=selectedCellId?pixels.find(p=>p.id===selectedCellId):null
      if(selCell){
        const val=mode==='night'?selCell.nightTemp:selCell.dayTemp
        const anom=mode==='night'?selCell.nightAnom:selCell.dayAnom
        const label=mode==='trees'?`${selCell.tree}% trees`:mode==='built'?`${selCell.built}% built`
          :(val!==null?`${val}°C (${anom>=0?'+':''}${anom}°C)`:'Unobserved')
        addPillBadge(selCell.lat,selCell.lon,label,(anom??0)>=0?'hot':'cool')
      }else{
        if(hottest){
          const hp=hottest.p
          const txt=mode==='trees'?`Canopy peak ${hp.tree}%`:mode==='built'?`Built peak ${hp.built}%`
            :`Hotspot ${mode==='night'?hp.nightTemp:hp.dayTemp}°C (${hottest.val>=0?'+':''}${hottest.val}°C)`
          addPillBadge(hp.lat,hp.lon,txt,'hot')
        }
        if(coolest&&coolest!==hottest){
          const cp=coolest.p
          const txt=mode==='trees'?`Low canopy ${cp.tree}%`:mode==='built'?`Open ${cp.built}%`
            :`Cool pocket ${mode==='night'?cp.nightTemp:cp.dayTemp}°C (${coolest.val>=0?'+':''}${coolest.val}°C)`
          addPillBadge(cp.lat,cp.lon,txt,'cool')
        }
      }

      if(wardStatusEl)wardStatusEl.textContent=`${pixels.length} cells (70 m) · Built ${w.builtPct}% · Trees ${w.treePct}%`
      loadOsmForWard(w,pixels)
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
      const isNight=layer==='night'||layer==='exposure'
      const wx=isNight?data.weather.night:data.weather.day
      const passCnt=isNight?data.passes.night.length:data.passes.day.length
      const cwNote=censusWeight==='none'?'':` · Census overlay: ${censusWeight==='child'?'Children 0–6 /km²':censusWeight==='worker'?'Workers /km²':'Total Density /km²'}`
      wxBanner.innerHTML=isNight
        ? `<b>ERA5 Night Weather (${passCnt} passes):</b> Air <b>${wx.airTempMean}°C</b> (${wx.airTempMin}–${wx.airTempMax}°C) · RH <b>${wx.rhMean}%</b> · Wind <b>${wx.windMean} km/h</b> · Stored heat release vs city surface mean <b>${data.nightRefC}°C</b>${cwNote}`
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
      const tierCls=(w.riskTier||'low').toLowerCase()
      const dayEst=w.dayAnom===null?'—':`${round(data.dayRefC+w.dayAnom,1)}°C`
      const nightEst=w.nightAnom===null?'—':`${round(data.nightRefC+w.nightAnom,1)}°C`
      detailEl.innerHTML=`
        <div class="city-detail-head">
          <div>
            <small>WARD ${w.ward} · ${(w.const||'').toUpperCase()} CONSTITUENCY${w.pilot?' · YESHWANTHPUR PILOT':''}</small>
            <h3>${w.name}</h3>
          </div>
          <span class="risk-pill ${tierCls}">${w.riskTier??'—'} Risk · ${w.riskScore??'—'}/100</span>
        </div>
        <div class="city-metrics">
          <div><small>Afternoon Surface (Hot ↔ Cold)</small><strong>${dayEst}</strong><em>${fmtS(w.dayAnom)} vs city (${w.dayPasses}/${s.dayPassCount} passes)</em></div>
          <div><small>Nighttime Surface</small><strong>${nightEst}</strong><em>${fmtS(w.nightAnom)} vs city (${w.nightPasses}/${s.nightPassCount} passes)</em></div>
          <div><small>Built-Up / Trees</small><strong>${w.builtPct}% / ${w.treePct}%</strong><em>ESA WorldCover 10 m</em></div>
          <div><small>Census Population</small><strong>${w.density.toLocaleString('en-IN')}/km²</strong><em>${w.pop.toLocaleString('en-IN')} across ${w.areaKm2} km²</em></div>
        </div>
        <p class="city-detail-foot">Census breakdown: <b>${w.childPct}%</b> aged 0–6 (${(w.childDensity||0).toLocaleString('en-IN')}/km²) · <b>${w.workerPct}%</b> workers (${(w.workerDensity||0).toLocaleString('en-IN')}/km²).${w.pilot?' <strong>Simulated at 100 m &amp; building scale above.</strong>':''}</p>
      `
    }

    function renderAll(refitWard=false){
      const layer=layerSel?layerSel.value:'day'
      const censusWeight=censusSel?censusSel.value:'none'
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
        rowsEl.innerHTML=matches.slice(0,25).map((w,idx)=>`
          <tr class="${w.ward===selectedWard?'is-row-selected':''}" data-ward="${w.ward}">
            <td>${idx+1}</td>
            <td><b>W${w.ward}</b> ${w.name}${w.pilot?' <span class="pilot-tag">Pilot</span>':''}</td>
            <td>${w.riskScore??'—'}</td>
            <td>${fmtS(w.nightAnom)}</td>
            <td>${fmtS(w.dayAnom)}</td>
            <td>${w.builtPct}%</td>
            <td>${w.treePct}%</td>
            <td>${w.density.toLocaleString('en-IN')}</td>
          </tr>
        `).join('')||`<tr><td colspan="8" class="empty">No wards match "${q}".</td></tr>`
        rowsEl.querySelectorAll('tr[data-ward]').forEach(tr=>{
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
        const tStr=isDay?(c.dayTemp===null?'Lake / No data':`${c.dayTemp}°C (${c.dayAnom>=0?'+':''}${c.dayAnom}°C)`)
                        :(c.nightTemp===null?'Lake / No data':`${c.nightTemp}°C (${c.nightAnom>=0?'+':''}${c.nightAnom}°C)`)
        hoverTip.hidden=false
        hoverTip.innerHTML=`<b>W${c.ward.ward} ${c.ward.name}</b> · ${isDay?'Afternoon':'Night'} <b>${tStr}</b> · Density ${c.ward.density.toLocaleString('en-IN')}/km² · 0–6 yrs ${c.ward.childPct}%`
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

    if(wardFitBtn)wardFitBtn.addEventListener('click',()=>{if(lmap&&currentFitBounds)lmap.fitBounds(currentFitBounds,{padding:[14,14],maxZoom:16})});
    [wardHeatModeSel,wardHeatStyleSel,wardShowHeatCb,wardShowBuildingsCb,wardShowTreesCb,wardShowTilesCb].forEach(el=>el&&el.addEventListener('change',()=>renderWardLeaflet(selectedWard,false)));
    [layerSel,censusSel,tierSel,sortSel,pilotCb,bordersCb].forEach(el=>el&&el.addEventListener('change',()=>renderAll(false)));
    if(searchEl)searchEl.addEventListener('input',()=>renderAll(false));
    renderAll(true);
  }

  return {data,byWard:n=>byNo.get(n)||null,gridTint,wardPixels,cellAt,censusFactor,cellExposure,wardExposureScore,tint,legend,rank,filter,summaryStats,mount}
})()

if(typeof document!=='undefined'){
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>bengaluruCity.mount())
  else bengaluruCity.mount()
}
if(typeof module!=='undefined')module.exports=bengaluruCity
