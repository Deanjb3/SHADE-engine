// R2 R4 • coordinates in local metres, east and south positive.
function building({id,tags,coords}){
  let twiceArea=0
  for(let i=1;i<coords.length;i++){
    const [x,y]=coords[i-1], [a,b]=coords[i]
    twiceArea+=x*b-y*a
  }
  const levels=Number(tags['building:levels'])
  const tagged=Number(tags.height)
  return {id,coords,area:Math.abs(twiceArea)/2,
    height:tagged>0?tagged:levels>0?levels*3:null,
    basis:tagged>0?'OSM height':levels>0?'Estimated at 3 m per storey':'Unknown · shown at 6 m'}
}
if(typeof module!=='undefined') module.exports={building}

function elevation(grid,u,v){
  const xmax=grid[0].length-1,ymax=grid.length-1
  if(u<0||v<0||u>xmax||v>ymax)return null
  const i=Math.min(Math.floor(u),xmax-1),j=Math.min(Math.floor(v),ymax-1)
  const row=k=>grid[k][i]*(1-u+i)+grid[k][i+1]*(u-i)
  return row(j)*(1-v+j)+row(j+1)*(v-j)
}
if(typeof module!=='undefined') module.exports.elevation=elevation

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

// R1 R4 • oblique camera converges to an exact metric plan at top view.
// Local z is relative to the orbit target. The depth guard is outside the view.
function camera(width,height,scale,angle,pitch,cx,cy,base=0){
  const c=Math.cos(angle),a=Math.sin(angle),v=Math.sin(pitch)
  const h=pitch===Math.PI/2?0:Math.cos(pitch)
  const range=height*1.45/scale
  const k=h/range
  function project([x,y,z]){
    x-=cx;y-=cy;z-=base
    const forward=a*x+c*y
    const factor=scale/Math.max(.18,1-k*(h*forward+v*z))
    return [width/2+(c*x-a*y)*factor,height/2+(v*forward-h*z)*factor]
  }
  function locate(x,y,z){
    z-=base
    const vertical=(y-height/2)/scale
    const forward=(vertical*(1-k*v*z)+h*z)/(v+vertical*k*h)
    const side=(x-width/2)/scale*(1-k*(h*forward+v*z))
    return [cx+c*side+a*forward,cy-a*side+c*forward]
  }
  return {project,locate,range}
}
if(typeof module!=='undefined')module.exports.camera=camera

// R1 R4 • reproject a fixed world point at the requested screen position.
// The camera target follows the terrain, so solve again after shifting it.
function anchorCenter(makeView,[cx,cy],[x,y,z],[sx,sy]){
  for(let i=0;i<8;i++){
    const [u,v]=makeView(cx,cy).locate(sx,sy,z)
    cx+=x-u
    cy+=y-v
    if(Math.hypot(x-u,y-v)<.001)break
  }
  return [cx,cy]
}
if(typeof module!=='undefined')module.exports.anchorCenter=anchorCenter

function pinchFrame([[x,y],[u,v]]){
  return {distance:Math.max(1,Math.hypot(u-x,v-y)),point:[(x+u)/2,(y+v)/2]}
}
if(typeof module!=='undefined')module.exports.pinchFrame=pinchFrame

// Intersect the viewing ray with the vertical plane through a wall edge.
function wallPoint(view,[x,y],a,b){
  const side=([u,v])=>(u-a[0])*(b[1]-a[1])-(v-a[1])*(b[0]-a[0])
  const start=side(view.locate(x,y,0))
  const slope=side(view.locate(x,y,1))-start
  if(Math.abs(slope)<1e-8)return null
  const z=-start/slope
  return [...view.locate(x,y,z),z]
}
if(typeof module!=='undefined')module.exports.wallPoint=wallPoint
