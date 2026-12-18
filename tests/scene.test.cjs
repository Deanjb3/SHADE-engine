const test=require('node:test')
const assert=require('node:assert/strict')
const {building}=require('../src/geometry.js')

test('R2 R4 • metric footprints retain explicit height, storey proxy or unknown',()=>{
  const square=[[0,0],[10,0],[10,10],[0,10],[0,0]]
  const sample=tags=>building({id:42,tags,coords:square})
  assert.equal(sample({}).area,100)
  assert.equal(sample({}).height,null)
  assert.equal(sample({'building:levels':'4'}).height,12)
  assert.equal(sample({height:'14','building:levels':'4'}).height,14)
})


test('R2 • footprint coverage clips at cell edges, counts overlaps once and leaves missing mapping unknown',()=>{
  const {coverage}=require('../src/geometry')
  const blocks=[-6,10].map(x=>({coords:[[x,0],[x+20,0],[x+20,20],[x,20],[x,0]]}))
  assert.equal(coverage(blocks,[0,0]),6)
  assert.equal(coverage(blocks,[200,200]),null)
})

test('R1 R4 • current 2D pinch keeps a moving midpoint and positive distance',()=>{
  const {pinchFrame}=require('../src/geometry')
  assert.deepEqual(pinchFrame([[4,9],[4,9]]),{distance:1,point:[4,9]})
  assert.deepEqual(pinchFrame([[0,0],[6,8]]),{distance:10,point:[3,4]})
})
