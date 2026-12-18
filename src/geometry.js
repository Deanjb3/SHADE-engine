// R2 R4 • coordinates in local metres, east and south positive.
function building({id,tags,coords}){
  let twiceArea=0
  for(let i=1;i<coords.length;i++){
    const [x,y]=coords[i-1], [a,b]=coords[i]
    twiceArea+=x*b-y*a
  }
  const levels=Number(tags['building:levels'])
  const tagged=Number(tags.height)
  return {id,coords,center:footprintCenter(coords),area:Math.abs(twiceArea)/2,
    height:tagged>0?tagged:levels>0?levels*3:null,
    basis:tagged>0?'OSM height':levels>0?'Estimated at 3 m per storey':'Unknown'}
}
if(typeof module!=='undefined') module.exports={building}


// R2 • union of mapped building footprints at 2 m sample centres.
function coverage(blocks,[x,y]){
  const inside=typeof module==='undefined'?polygonContains:require('./shade.js').polygonContains
  const left=Math.floor(x/100)*100,top=Math.floor(y/100)*100
  const union=new Set()
  for(const {coords} of blocks){
    const xs=coords.map(p=>p[0]),ys=coords.map(p=>p[1])
    const x0=Math.max(0,Math.floor((Math.min(...xs)-left)/2))
    const y0=Math.max(0,Math.floor((Math.min(...ys)-top)/2))
    const x1=Math.min(50,Math.ceil((Math.max(...xs)-left)/2))
    const y1=Math.min(50,Math.ceil((Math.max(...ys)-top)/2))
    if(x0>=x1||y0>=y1)continue
    for(let i=x0;i<x1;i++)for(let j=y0;j<y1;j++){
      if(inside([left+i*2+1,top+j*2+1],coords))union.add(j*50+i)
    }
  }
  return union.size?union.size/25:null
}
if(typeof module!=='undefined')module.exports.coverage=coverage


function pinchFrame([[x,y],[u,v]]){
  return {distance:Math.max(1,Math.hypot(u-x,v-y)),point:[(x+u)/2,(y+v)/2]}
}
if(typeof module!=='undefined')module.exports.pinchFrame=pinchFrame


// R4. Integrate the union of roofs clipped to a convex cell. Between
// consecutive vertices and edge crossings, union height varies linearly.
// Even/odd scanlines handle courtyards, concave parts and overlapping roofs.
function roofUnion(roofs,cell){
  const cuts=new Set(),edges=[]
  const sets=[...roofs.map(b=>[b.coords,...(b.holes||[])]),[cell]]
  const groups=sets.map(rings=>{
    const group=[]
    for(const ring of rings){
      for(let i=0,j=ring.length-1;i<ring.length;j=i++){
        const [x,y]=ring[i],[u,v]=ring[j]
        cuts.add(x)
        if(x===u)continue
        const slope=(y-v)/(x-u)
        const e={min:Math.min(x,u),max:Math.max(x,u),slope,base:y-x*slope}
        group.push(e)
        edges.push(e)
      }
    }
    return group
  })
  const left=Math.min(...cell.map(p=>p[0])),right=Math.max(...cell.map(p=>p[0]))
  for(let i=0;i<edges.length;i++){
    const a=edges[i]
    if(a.min>=right||a.max<=left)continue
    for(let j=0;j<i;j++){
      const b=edges[j]
      if(a.slope===b.slope)continue
      const x=(a.base-b.base)/(b.slope-a.slope)
      if(x>Math.max(a.min,b.min,left)&&x<Math.min(a.max,b.max,right))cuts.add(x)
    }
  }
  const xs=[...cuts].filter(x=>x>=left&&x<=right).sort((a,b)=>a-b)
  let area=0
  for(let i=1;i<xs.length;i++){
    const x=(xs[i]+xs[i-1])/2
    const hits=g=>g.filter(e=>e.min<x&&e.max>x).map(e=>e.base+e.slope*x).sort((a,b)=>a-b)
    const [lo,hi]=hits(groups.at(-1))
    if(hi===undefined)continue
    const spans=[]
    for(const group of groups.slice(0,-1)){
      const ys=hits(group)
      for(let j=1;j<ys.length;j+=2)spans.push([ys[j-1],ys[j]])
    }
    let last=lo
    for(const [a,b] of spans.sort((l,r)=>l[0]-r[0])){
      area+=Math.max(0,Math.min(b,hi)-Math.max(a,last))*(xs[i]-xs[i-1])
      last=Math.max(last,b)
    }
  }
  return area
}

function footprintCenter(coords,holes=[]){
  const inside=typeof module==='undefined'?polygonContains:require('./shade.js').polygonContains
  const valid=p=>inside(p,coords)&&!holes.some(h=>inside(p,h))
  const mid=[0,1].map(i=>coords.reduce((n,p)=>n+p[i],0)/coords.length)
  if(valid(mid))return mid
  // Pick the widest internal scanline gap when a vertex average falls outside.
  const ys=[...new Set(coords.map(p=>p[1]))].sort((a,b)=>a-b)
  for(let k=1;k<ys.length;k++){
    const y=(ys[k]+ys[k-1])/2,xs=[]
    for(const ring of [coords,...holes]){
      for(let i=0,j=ring.length-1;i<ring.length;j=i++){
        const [a,b]=ring[i],[c,d]=ring[j]
        if((b>y)!==(d>y))xs.push(a+(y-b)*(c-a)/(d-b))
      }
    }
    xs.sort((a,b)=>a-b)
    for(let i=1;i<xs.length;i++){
      const p=[(xs[i]+xs[i-1])/2,y]
      if(valid(p))return p
    }
  }
  return null
}

function spatialBins(objects,size=80){
  const bins=new Map(),floor=x=>Math.floor(x/size)
  const key=(x,y)=>x*100000+y
  for(const o of objects){
    for(let i=floor(o.minX);i<=floor(o.maxX);i++)for(let j=floor(o.minY);j<=floor(o.maxY);j++){
      const k=key(i,j)
      if(!bins.has(k))bins.set(k,[])
      bins.get(k).push(o)
    }
  }
  return (x,y,pad=0)=>{
    const found=new Set()
    if(![x,y,pad].every(Number.isFinite))return []
    for(let i=floor(x-pad);i<=floor(x+pad);i++)for(let j=floor(y-pad);j<=floor(y+pad);j++){
      for(const o of bins.get(key(i,j))||[]){
        if(o.minX<=x+pad&&o.maxX>=x-pad&&o.minY<=y+pad&&o.maxY>=y-pad)found.add(o)
      }
    }
    return [...found]
  }
}
if(typeof module!=='undefined')Object.assign(module.exports,{roofUnion,footprintCenter,spatialBins})
