// R4 • illustrative horizontal canopies. Local axes point east and south.
function polygonContains([x,y],polygon){
  let inside=false
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
    const [a,b]=polygon[i],[c,d]=polygon[j]
    if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)inside=!inside
  }
  return inside
}
function stripRing(a,b,halfWidth=1.5){
  const length=Math.hypot(b[0]-a[0],b[1]-a[1])
  if(!length)return {length:0,ring:[a,a,a,a]}
  const u=halfWidth*(a[1]-b[1])/length,v=halfWidth*(b[0]-a[0])/length
  return {length,ring:[a,b,b,a].map(([x,y],i)=>i<2?[x+u,y+v]:[x-u,y-v])}
}
function samplePolygon(polygon,cells=new Set()){
  const xs=polygon.map(p=>p[0]),ys=polygon.map(p=>p[1])
  const right=Math.max(...xs),bottom=Math.max(...ys)
  for(let x=Math.floor(Math.min(...xs))+.25;x<right;x+=.5)
    for(let y=Math.floor(Math.min(...ys))+.25;y<bottom;y+=.5)
      if(polygonContains([x,y],polygon))cells.add(x+','+y)
  return cells
}
function cover({a,b},grown){
  if(!b){
    const radius=grown?3:1.25
    const ring=Array.from({length:32},(_,i)=>{
      const t=i*Math.PI/16
      return [a[0]+radius*Math.cos(t),a[1]+radius*Math.sin(t)]
    })
    return {radius,ring,height:grown?6:3,length:0}
  }
  const {length,ring}=stripRing(a,b,1.5)
  return {length,height:3,ring}
}
function shade(items,grown,day,roads){
  const cells=new Set()
  const covers=items.map(item=>{
    const shape=cover(item,grown)
    if(!day)return {...shape,shadow:[]}
    const shadow=shape.ring.map(([x,y])=>[x,y-shape.height/Math.sqrt(3)])
    samplePolygon(shadow,cells)
    return {...shape,shadow}
  })
  // Sample the actual walking line against the union of projected polygons.
  // A cover can miss the centreline when the sun is across the path.
  let shadedLength=0
  if(day&&roads)shadedLength=walkUnion(roads,covers)
  if(day&&!roads)items.forEach((item,i)=>{
    if(!item.b||!covers[i].length)return
    const [wa,wb]=item.walk||[item.a,item.b]
    const length=Math.hypot(wb[0]-wa[0],wb[1]-wa[1]),n=Math.ceil(length*2)
    if(!n)return
    let hits=0
    for(let k=0;k<n;k++){
      const point=wa.map((v,j)=>v+(wb[j]-v)*(k+.5)/n)
      if(covers.some(c=>polygonContains(point,c.shadow)))hits++
    }
    shadedLength+=length*hits/n
  })
  return {area:cells.size/4,covers,cells,shadedLength}
}
if(typeof module!=='undefined')module.exports={shade}

// R5 • conservative buffers around each proposed centreline, including its ends.
function distanceTo(p,a,b){
  const x=b[0]-a[0],y=b[1]-a[1]
  const t=Math.max(0,Math.min(1,((p[0]-a[0])*x+(p[1]-a[1])*y)/(x*x+y*y||1)))
  return Math.hypot(p[0]-a[0]-t*x,p[1]-a[1]-t*y)
}
function conflict({a,b,pavement,clearance},blocks,roads){
  const end=b||a
  const side=(p,q,r)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0])
  function near(points,r){
    for(let i=1;i<points.length;i++){
      const p=points[i-1],q=points[i]
      if(!p||!q)continue
      if(Math.max(p[0],q[0])+r<Math.min(a[0],end[0])||Math.min(p[0],q[0])-r>Math.max(a[0],end[0])||
         Math.max(p[1],q[1])+r<Math.min(a[1],end[1])||Math.min(p[1],q[1])-r>Math.max(a[1],end[1]))continue
      if(side(a,end,p)*side(a,end,q)<0&&side(p,q,a)*side(p,q,end)<0)return true
      if(Math.min(distanceTo(a,p,q),distanceTo(end,p,q),distanceTo(p,a,end),distanceTo(q,a,end))<=r)return true
    }
    return false
  }
  if(blocks.some(w=>polygonContains(a,w.coords)||near(w.coords,pavement?2.5:b?1.5:3)))return 'Too close to a building. Choose open ground.'
  if(roads.some(r=>!(b&&r.walk)&&near(r.pts,r.width/2+(clearance??(b?1.5:.5)))))return 'Mapped road conflict. Try a clear strip or pedestrian path.'
  return null
}
function clashes(item,other){
  if(item.roof||other.roof)return !!item.roof&&item.roof.id===other.roof?.id
  if(item.pavement||other.pavement)return !!(item.pavement&&other.pavement)&&!!conflict(item,[],[{pts:[other.a,other.b],width:7}])
  if(!item.b&&!other.b)return distanceTo(item.a,other.a,other.a)<3
  if(item.b&&other.b)return !!conflict(item,[],[{pts:[other.a,other.b],width:2.98}])
  return item.b?distanceTo(other.a,item.a,item.b)<1.75:distanceTo(item.a,other.a,other.b)<1.75
}
function pavementCells(items){
  const cells=new Set()
  const rings=items.map(item=>{
    const {length,ring}=stripRing(item.a,item.b,2.5)
    if(length>0)samplePolygon(ring,cells)
    return {length,ring}
  })
  return {area:cells.size/4,cells,rings}
}
function alignManualCorridor(wa,wb,blocks,roads){
  const aligned=alignToSun(wa,wb,blocks,roads)
  if(aligned)return {...aligned,alignment:'offset'}
  const direct={a:wa,b:wb,walk:[wa,wb],alignment:'direct'}
  return conflict(direct,blocks,roads)?null:direct
}
// Extract maximal conflict-free intervals (>= minLen) along segment p->q.
function clearIntervals(p,q,blocks,roads,minLen=3){
  const dx=q[0]-p[0],dy=q[1]-p[1],len=Math.hypot(dx,dy)
  if(len<minLen)return []
  const pad=20,minX=Math.min(p[0],q[0])-pad,maxX=Math.max(p[0],q[0])+pad,minY=Math.min(p[1],q[1])-pad,maxY=Math.max(p[1],q[1])+pad
  const nearBox=pts=>{let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;for(const v of pts)if(v){if(v[0]<x0)x0=v[0];if(v[0]>x1)x1=v[0];if(v[1]<y0)y0=v[1];if(v[1]>y1)y1=v[1]}return x1>=minX&&x0<=maxX&&y1>=minY&&y0<=maxY}
  const localBlocks=blocks.filter(w=>nearBox(w.coords))
  const localRoads=roads.filter(r=>nearBox(r.pts))
  const at=t=>[p[0]+dx*t,p[1]+dy*t]
  const free=t=>!conflict({a:at(t),b:at(t)},localBlocks,localRoads)
  const refine=(lo,hi,wantFree)=>{
    for(let k=0;k<8;k++){
      const mid=(lo+hi)/2
      if(free(mid)===wantFree)lo=mid
      else hi=mid
    }
    return lo
  }
  const n=Math.max(4,Math.ceil(len*2)),out=[]
  let start=null
  for(let i=0;i<=n;i++){
    const t=i/n,ok=free(t)
    if(ok&&start===null)start=i===0?0:refine(t,(i-1)/n,true)
    else if(!ok&&start!==null){
      const end=refine((i-1)/n,t,true)
      if((end-start)*len>=minLen)out.push([at(start),at(end)])
      start=null
    }
  }
  if(start!==null&&(1-start)*len>=minLen)out.push([at(start),at(1)])
  return out.filter(([a,b])=>!conflict({a,b},blocks,roads))
}
// Offset canopy perpendicular to walkway to compensate for the 60° southern sun.
function alignToSun(wa,wb,blocks,roads){
  const dx=wb[0]-wa[0],dy=wb[1]-wa[1],len=Math.hypot(dx,dy)
  if(len<3)return null
  const nx=-dy/len,ny=dx/len
  const sPerp=-(3/Math.sqrt(3))*ny
  const factors=Math.abs(sPerp)<.05?[0]:[1,.75,.5,.25,0]
  for(const f of factors){
    if(Math.abs((1-f)*sPerp)>=1.5)continue
    const ox=-f*sPerp*nx,oy=-f*sPerp*ny
    const site={a:[wa[0]+ox,wa[1]+oy],b:[wb[0]+ox,wb[1]+oy],walk:[wa,wb]}
    if(!conflict(site,blocks,roads))return site
  }
  return null
}
if(typeof module!=='undefined')Object.assign(module.exports,{conflict,clashes,polygonContains,distanceTo,clearIntervals,alignToSun,alignManualCorridor,pavementCells})
if(typeof module!=='undefined')Object.assign(module.exports,{samplePolygon,stripRing})

// R4 R5 • the full alignment must follow a single mapped feature.
// Verifying a road-buffer proxy never establishes that a sidewalk exists.
function segmentEvidence(a,b,roads,pavement=false){
  const steps=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])*2)
  if(!steps||!Number.isFinite(steps)||steps>300)return null
  function follows(r){
    if(pavement&&r.walk)return false
    for(let i=0;i<=steps;i++){
      const p=a.map((v,k)=>v+(b[k]-v)*i/steps)
      let distance=Infinity
      for(let j=1;j<r.pts.length;j++){
        if(r.pts[j-1]&&r.pts[j])distance=Math.min(distance,distanceTo(p,r.pts[j-1],r.pts[j]))
      }
      const limit=pavement?r.width/2-2.5+.1:r.walk?1.5:r.width/2+4
      if(distance>limit||(!pavement&&!r.walk&&distance<=r.width/2+1.5))return false
    }
    return true
  }
  return roads.find(r=>r.walk&&follows(r))||roads.find(r=>!r.walk&&follows(r))
}
if(typeof module!=='undefined')module.exports.segmentEvidence=segmentEvidence

// Union length of all mapped pedestrian lines under proposed shadows. Merge
// intervals with the same direction and line offset, including reversed lines.
function walkUnion(roads,covers){
  if(!covers.length)return 0
  const polygons=covers.map(({shadow})=>{
    const xs=shadow.map(p=>p[0]),ys=shadow.map(p=>p[1])
    return {shadow,left:Math.min(...xs),right:Math.max(...xs),top:Math.min(...ys),bottom:Math.max(...ys)}
  })
  const lines=new Map()
  for(const road of roads){
    if(!road.walk)continue
    for(let i=1;i<road.pts.length;i++){
      const a=road.pts[i-1],b=road.pts[i]
      if(!a||!b)continue
      const x=b[0]-a[0],y=b[1]-a[1],len=Math.hypot(x,y)
      if(!len)continue
      const sign=x<0||(!x&&y<0)?-1:1
      const dx=sign*x/len,dy=sign*y/len
      const h=([u,v])=>u*dx+v*dy
      const offset=([u,v])=>u*dy-v*dx
      const z=offset(a)
      const line=[dx.toFixed(6),dy.toFixed(6),z.toFixed(3)].join(',')
      for(const {shadow,left,right,top,bottom} of polygons){
        if(Math.max(a[0],b[0])<left||Math.min(a[0],b[0])>right||Math.max(a[1],b[1])<top||Math.min(a[1],b[1])>bottom)continue
        const hits=[]
        for(let j=0,k=shadow.length-1;j<shadow.length;k=j++){
          const p=shadow[k],q=shadow[j],m=offset(p),n=offset(q)
          if((m>z)!==(n>z))hits.push(h(p)+(z-m)/(n-m)*(h(q)-h(p)))
        }
        if(hits.length<2)continue
        const start=Math.max(Math.min(h(a),h(b)),Math.min(...hits))
        const end=Math.min(Math.max(h(a),h(b)),Math.max(...hits))
        if(start>=end)continue
        if(!lines.has(line))lines.set(line,[])
        lines.get(line).push([start,end])
      }
    }
  }
  let total=0
  for(const spans of lines.values()){
    let last=-Infinity
    for(const [start,end] of spans.sort((a,b)=>a[0]-b[0])){
      total+=Math.max(0,end-Math.max(start,last))
      last=Math.max(last,end)
    }
  }
  return total
}
