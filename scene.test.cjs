const test=require('node:test')
const assert=require('node:assert/strict')
const {building, elevation}=require('./geometry.js')

test('R2 R4 • metric footprints retain explicit height, storey proxy or unknown',()=>{
  const square=[[0,0],[10,0],[10,10],[0,10],[0,0]]
  const sample=tags=>building({id:42,tags,coords:square})
  assert.equal(sample({}).area,100)
  assert.equal(sample({}).height,null)
  assert.equal(sample({'building:levels':'4'}).height,12)
  assert.equal(sample({height:'14','building:levels':'4'}).height,14)
})

test('R1 R2 • terrain interpolates within the tile and rejects missing coverage',()=>{
  const grid=[[900,910],[920,930]]
  assert.equal(elevation(grid,.5,.5),915)
  assert.equal(elevation(grid,1,1),930)
  assert.equal(elevation(grid,-1,0),null)
})

test('R2 • footprint coverage clips at cell edges, counts overlaps once and leaves missing mapping unknown',()=>{
  const {coverage}=require('./geometry')
  const blocks=[-6,10].map(x=>({coords:[[x,0],[x+20,0],[x+20,20],[x,20],[x,0]]}))
  assert.equal(coverage(blocks,[0,0]),6)
  assert.equal(coverage(blocks,[200,200]),null)
})

test('R1 R4 • perspective scales near buildings and reverses clicks at known ground height',()=>{
  const {camera}=require('./geometry')
  const view=camera(800,600,1,0,Math.PI/4,0,0)
  assert.ok(view.project([50,100,0])[0]>view.project([50,-100,0])[0])
  const tilted=camera(900,450,2,.64,.52,-202,122)
  const target=[-214,164,9]
  const result=tilted.locate(...tilted.project(target),9)
  assert.ok(Math.hypot(result[0]+214,result[1]-164)<1e-7)
  const overhead=camera(800,600,2,0,Math.PI/2,0,0)
  assert.deepEqual(overhead.project([10,20,0]),[420,340])
})

test('R1 R4 • zoom preserves a roof under the pointer as terrain elevation changes',()=>{
  const {camera,anchorCenter}=require('./geometry')
  const make=(x,y)=>camera(820,470,3,.65,.53,x,y,.04*x+.02*y)
  const roof=[40,60,15],cursor=[595,167]
  const center=anchorCenter(make,[0,0],roof,cursor)
  const screen=make(...center).project(roof)
  assert.ok(Math.hypot(screen[0]-595,screen[1]-167)<.05)
})

test('R1 R4 • a moving two-finger pinch pans with the midpoint while scaling by finger distance',()=>{
  const {pinchFrame,camera,anchorCenter}=require('./geometry')
  const start=pinchFrame([[200,200],[300,200]])
  const end=pinchFrame([[200,160],[400,160]])
  assert.equal(end.distance/start.distance,2)
  const view=(x,y)=>camera(800,400,2,0,Math.PI/2,x,y)
  const center=anchorCenter(view,[0,0],[-150,0,0],end.point)
  assert.deepEqual(center,[-100,20])
})

test('R1 R4 • zooming on a wall anchors its visible height, not the ground',()=>{
  const {camera,wallPoint}=require('./geometry')
  const view=camera(856,450,.8,-.42,.72,0,0)
  const hit=wallPoint(view,view.project([-202,122,4]),[-212,122,0],[-192,122,0])
  assert.ok(Math.abs(hit[2]-4)<.001)
})
