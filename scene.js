// Synchronized Before & After 2D map renderer with manual placement & live previews.
const districtMap=(()=>{
  const beforeCanvas=document.getElementById('beforeMap')
  const afterCanvas=document.getElementById('city')
  const blocks=[],roads=[],parks=[],markets=[]
  for(const w of ways){
    if(w.tags.building){
      blocks.push(building(w))
    }else if(w.tags.highway){
      roads.push(road(w,w.coords))
    }else if(w.tags.leisure){
      parks.push(w.coords)
    }else if(w.tags.amenity==='marketplace'){
      markets.push(w)
    }
  }
  const cache=new Map()
  function pool(grown){
    if(!cache.has(grown))cache.set(grown,candidates(blocks,roads,markets,grown))
    return cache.get(grown)
  }

  let cx=-190,cy=90,zoom=.88,queued=false,cursor=null
  let state={phase:'DAY',layer:'heat',repeated:false,grown:false,mode:'inspect',anchor:null,
    items:[],shadeItems:[],covers:[],pavements:[],changes:new Map(),selectedId:null,onSelect:null,onPlace:null}

  function unit(canvas){return Math.max(.42,canvas.clientWidth/680)*zoom}
  function project(canvas,[x,y]){
    const s=unit(canvas)
    return [canvas.clientWidth/2+(x-cx)*s,canvas.clientHeight/2+(y-cy)*s]
  }
  function unproject(canvas,[sx,sy]){
    const s=unit(canvas)
    return [cx+(sx-canvas.clientWidth/2)/s,cy+(sy-canvas.clientHeight/2)/s]
  }
  function schedule(){if(!queued){queued=true;requestAnimationFrame(draw)}}

  function buildingAt(world){
    return blocks.find(b=>polygonContains(world,b.coords))||null
  }

  function drawOne(canvas,showScenario){
    const ctx=canvas.getContext('2d')
    const W=canvas.clientWidth,H=canvas.clientHeight,s=unit(canvas),ratio=Math.min(devicePixelRatio,2)
    if(!W||!H)return
    if(canvas.width!==Math.round(W*ratio)||canvas.height!==Math.round(H*ratio)){
      canvas.width=Math.round(W*ratio);canvas.height=Math.round(H*ratio)
    }
    ctx.setTransform(ratio,0,0,ratio,0,0)
    ctx.fillStyle='#eef3ee'
    ctx.fillRect(0,0,W,H)

    const proj=pt=>project(canvas,pt)
    function drawPath(points,fill,stroke,width=1,dash=null){
      if(!points.length)return
      ctx.beginPath()
      points.forEach((p,i)=>{
        const [sx,sy]=proj(p)
        if(i===0)ctx.moveTo(sx,sy)
        else ctx.lineTo(sx,sy)
      })
      if(dash)ctx.setLineDash(dash)
      if(fill){ctx.closePath();ctx.fillStyle=fill;ctx.fill()}
      if(stroke){ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke()}
      if(dash)ctx.setLineDash([])
    }

    for(const p of parks)drawPath(p,'#cde3d0','#9bc0a2',1)

    ctx.lineJoin='round';ctx.lineCap='round'
    for(const r of roads){
      drawPath(r.pts,null,r.walk?'#ede4cc':'#b4c0ba',Math.max(1.2,r.width*s))
    }

    if(showScenario){
      for(const pav of state.pavements||[]){
        if(pav.ring?.length)drawPath(pav.ring,'#9ad4e8','#2b6d85',1.3)
      }
    }else{
      for(const pav of state.pavements||[]){
        if(pav.ring?.length)drawPath(pav.ring,null,'#2b6d85',1.2,[4,3])
      }
    }

    const roofIds=new Set(state.items.filter(i=>i.roof).map(i=>i.roof.id))
    for(const b of blocks){
      const [sx,sy]=proj(b.center)
      const pad=120*s
      if(sx<-pad||sx>W+pad||sy<-pad||sy>H+pad)continue
      const cool=roofIds.has(b.id)
      if(cool&&showScenario)drawPath(b.coords,'#278ef2','#0b5394',1.6)
      else if(cool)drawPath(b.coords,'#dcd9ce','#0b5394',1.5,[4,3])
      else drawPath(b.coords,'#dcd9ce','#aeb6b1',.6)
    }

    thermal.draw({
      ctx,project:proj,phase:state.phase,layer:state.layer,repeated:state.repeated,
      changes:showScenario?state.changes:null,selectedId:state.selectedId
    })

    const placements=state.shadeItems||[]
    if(showScenario){
      for(const c of state.covers){
        if(state.phase==='DAY'&&c.shadow?.length)drawPath(c.shadow,'#04cfd96b','#045966',1)
      }
      state.covers.forEach(({ring,radius},i)=>{
        const item=placements[i]
        if(item?.b){
          if(item.walk)drawPath(item.walk,null,'#fff8dc',Math.max(1.5,1.8*s),[4,4])
          drawPath(ring,'#e07b1f','#8f4408',1.4)
        }else if(item){
          const [sx,sy]=proj(item.a)
          const r=Math.max(4,radius*s)
          const g=ctx.createRadialGradient(sx-.3*r,sy-.3*r,0,sx,sy,r)
          g.addColorStop(0,'#a7eb6a');g.addColorStop(.6,'#4da43b');g.addColorStop(1,'#146642')
          ctx.beginPath();ctx.arc(sx,sy,r,0,Math.PI*2);ctx.fillStyle=g;ctx.fill()
          ctx.strokeStyle=item.manual?'#f6ff96':'#ffffff';ctx.lineWidth=item.manual?1.6:1;ctx.stroke()
        }
      })

      if(state.changes?.size&&['heat','repeat'].includes(state.layer)){
        ctx.font='600 11px system-ui';ctx.textAlign='center'
        for(const row of state.changes.values()){
          if(!row.drop)continue
          const [sx,sy]=proj([row.x,row.y])
          if(sx<45||sx>W-45||sy<20||sy>H-32)continue
          const label=row.drop>=0.01?`−${row.drop.toFixed(2)}°C`:state.phase==='NIGHT'?(row.drop<.001?'↓ <0.001°C':`−${row.drop.toFixed(3)}°C`):'−<0.01°C'
          const w=ctx.measureText(label).width+12
          ctx.fillStyle='#063e55eb'
          ctx.fillRect(sx-w/2,sy-11,w,19)
          ctx.fillStyle='#fff'
          ctx.fillText(label,sx,sy+2)
        }
      }
    }else{
      // Show dashed site outlines on the Before map so proposed/manual placements stay visible on both maps.
      state.covers.forEach(({ring,radius},i)=>{
        const item=placements[i]
        if(item?.b){
          drawPath(ring,null,'#8f4408',1.3,[4,3])
        }else if(item){
          const [sx,sy]=proj(item.a)
          const r=Math.max(4,radius*s)
          ctx.beginPath();ctx.arc(sx,sy,r,0,Math.PI*2)
          ctx.setLineDash([3,3]);ctx.strokeStyle='#146642';ctx.lineWidth=1.5;ctx.stroke()
          ctx.setLineDash([])
        }
      })
    }

    if(state.anchor){
      const [ax,ay]=proj(state.anchor)
      if(cursor){
        const [tx,ty]=proj(cursor)
        const len=Math.hypot(cursor[0]-state.anchor[0],cursor[1]-state.anchor[1])
        drawPath([state.anchor,cursor],null,state.mode==='pavement'?'#1f6c8a':'#b34b0e',2.6,[6,5])
        const c=state.rates?quote(state.mode==='pavement'?{a:state.anchor,b:cursor,pavement:true}:{a:state.anchor,b:cursor},state.rates):null
        const label=len.toFixed(1)+' m'+(c!==null?' · ₹'+c.toLocaleString('en-IN'):'')
        ctx.font='600 11.5px system-ui';ctx.textAlign='center'
        const w=ctx.measureText(label).width+14
        ctx.fillStyle='#123932'
        ctx.fillRect(tx-w/2,ty-30,w,20)
        ctx.fillStyle='#fff'
        ctx.fillText(label,tx,ty-16)
      }
      ctx.beginPath();ctx.arc(ax,ay,5.5,0,Math.PI*2);ctx.fillStyle='#d96317';ctx.fill()
      ctx.strokeStyle='#fff';ctx.lineWidth=1.5;ctx.stroke()
    }else if(state.mode==='roof'&&cursor){
      const b=buildingAt(cursor)
      if(b){
        drawPath(b.coords,showScenario?'#38baf988':null,'#0b5394',2)
        const [tx,ty]=proj(cursor)
        const c=state.rates?quote({roof:b,a:b.center},state.rates):null
        const label=Math.round(b.area)+' m²'+(c!==null?' · ₹'+c.toLocaleString('en-IN'):'')
        ctx.font='600 11.5px system-ui';ctx.textAlign='center'
        const w=ctx.measureText(label).width+14
        ctx.fillStyle='#123932'
        ctx.fillRect(tx-w/2,ty-30,w,20)
        ctx.fillStyle='#fff'
        ctx.fillText(label,tx,ty-16)
      }
    }

    ctx.font='600 11.5px system-ui';ctx.textAlign='center'
    for(const [label,pt] of [['APMC Market',[-202,122]],['Ullas', [540,-284]]]){
      const [sx,sy]=proj(pt)
      if(sx<-60||sx>W+60||sy<-30||sy>H+30)continue
      ctx.beginPath();ctx.arc(sx,sy,4,0,Math.PI*2);ctx.fillStyle='#f87336';ctx.fill()
      ctx.strokeStyle='#fff';ctx.lineWidth=1.5;ctx.stroke()
      const w=ctx.measureText(label).width+14
      ctx.fillStyle='#123932eb'
      ctx.fillRect(sx-w/2,sy-26,w,18)
      ctx.fillStyle='#fff';ctx.fillText(label,sx,sy-13)
    }

    const metres=[500,200,100,50,20].find(m=>m*s<=86)||20
    const scaleEl=document.getElementById(canvas===beforeCanvas?'scaleBefore':'scale')
    if(scaleEl){
      scaleEl.style.width=Math.max(32,metres*s)+'px'
      scaleEl.textContent=metres+' m'
    }
  }

  function draw(){
    queued=false
    drawOne(beforeCanvas,false)
    drawOne(afterCanvas,true)
  }

  function setZoom(next,canvas,anchorScreen){
    const clamped=Math.max(.35,Math.min(5,next))
    const ref=canvas||afterCanvas
    const before=anchorScreen?unproject(ref,anchorScreen):null
    zoom=clamped
    if(before&&anchorScreen){
      const after=unproject(ref,anchorScreen)
      cx=Math.max(-950,Math.min(950,cx+before[0]-after[0]))
      cy=Math.max(-750,Math.min(750,cy+before[1]-after[1]))
    }
    schedule()
  }

  for(const canvas of [beforeCanvas,afterCanvas]){
    canvas.addEventListener('wheel',e=>{
      e.preventDefault()
      const rect=canvas.getBoundingClientRect()
      const pt=[e.clientX-rect.left,e.clientY-rect.top]
      const factor=Math.exp(Math.max(-.4,Math.min(.4,-e.deltaY*.002)))
      setZoom(zoom*factor,canvas,pt)
    },{passive:false})
    const contacts=new Map()
    let drag=null
    function local(e) {
      const r=canvas.getBoundingClientRect()
      return [e.clientX-r.left,e.clientY-r.top]
    }
    canvas.onpointerdown=e=>{
      if(e.button!==0)return
      canvas.setPointerCapture(e.pointerId)
      contacts.set(e.pointerId,local(e))
      drag=contacts.size===1?{p:local(e),cx,cy,tap:true}:null
    }
    canvas.onpointermove=e=>{
      const pt=local(e)
      if(!contacts.has(e.pointerId)){
        if(state.anchor||state.mode==='roof'){cursor=unproject(canvas,pt);schedule()}
        return
      }
      const old=contacts.size===2?pinchFrame([...contacts.values()]):null
      contacts.set(e.pointerId,pt)
      if(old){
        const next=pinchFrame([...contacts.values()])
        const world=unproject(canvas,old.point)
        zoom=Math.max(.35,Math.min(5,zoom*next.distance/old.distance))
        const after=unproject(canvas,next.point)
        cx=Math.max(-950,Math.min(950,cx+world[0]-after[0]))
        cy=Math.max(-750,Math.min(750,cy+world[1]-after[1]))
      }else if(drag){
        const dx=pt[0]-drag.p[0],dy=pt[1]-drag.p[1]
        if(Math.hypot(dx,dy)>=5)drag.tap=false
        if(drag.tap)return
        cx=Math.max(-950,Math.min(950,drag.cx-dx/unit(canvas)))
        cy=Math.max(-750,Math.min(750,drag.cy-dy/unit(canvas)))
      }
      schedule()
    }
    canvas.onpointerleave=()=>{if(cursor){cursor=null;schedule()}}
    canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
      if(!contacts.delete(e.pointerId))return
      const pt=local(e)
      const tap=e.type==='pointerup'&&drag?.tap&&Math.hypot(pt[0]-drag.p[0],pt[1]-drag.p[1])<5
      drag=contacts.size===1?{p:[...contacts.values()][0],cx,cy,tap:false}:null
      if(tap){
        const world=unproject(canvas,pt)
        if(state.mode!=='inspect')state.onPlace?.(world)
        else state.onSelect?.(world)
      }
    }
    new ResizeObserver(schedule).observe(canvas)
  }

  document.getElementById('in').onclick=()=>setZoom(zoom*1.35)
  document.getElementById('out').onclick=()=>setZoom(zoom/1.35)
  document.getElementById('home').onclick=()=>{cx=-190;cy=90;zoom=.88;schedule()}

  return {
    pool,
    blocks,
    roads,
    markets,
    buildingAt,
    focus(x,y,level=2.1){cx=x;cy=y;zoom=Math.max(zoom,level);schedule()},
    update(next){
      state={...state,...next}
      if(!state.anchor&&state.mode!=='roof')cursor=null
      for(const c of [beforeCanvas,afterCanvas])c.classList.toggle('placing',state.mode!=='inspect')
      schedule()
    }
  }
})()
