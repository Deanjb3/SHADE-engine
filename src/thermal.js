// R1 R2 • 100 m thermal cells, land-use drivers, and composite heat risk.
const thermal=(()=>{
  const data=typeof module==='undefined'?thermalData:require('../data/thermal-data.js')
  const ev=typeof module==='undefined'?evidence:require('../data/evidence.js')
  const inside=typeof module==='undefined'?polygonContains:require('./shade.js').polygonContains
  const round=n=>Math.round(n*100)/100
  const mean=arr=>arr.reduce((a,b)=>a+b,0)/arr.length
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))

  const wardBoxes=ev.wards.map(w=>({
    ward:w.ward,name:w.name,density:w.density,child_pct:w.child_pct,
    rings:w.rings.map(r=>r.map(([lon,lat])=>[(lon-77.547)*108478,(13.017-lat)*110630]))
  }))
  const densities=ev.wards.map(w=>w.density),children=ev.wards.map(w=>w.child_pct)
  const dMin=Math.min(...densities),dSpan=Math.max(...densities)-dMin||1
  const cMin=Math.min(...children),cSpan=Math.max(...children)-cMin||1

  const cellWard=Array.from({length:320},(_,i)=>{
    const cx=i%20*100-950,cy=Math.floor(i/20)*100-750
    return wardBoxes.find(w=>w.rings.some(r=>inside([cx,cy],r)))||null
  })

  const cells={}
  for(const phase of ['DAY','NIGHT']){
    const layers=data.layers.filter(layer=>layer.phase===phase)
    const reference=mean(layers.map(layer=>layer.reference))
    cells[phase]=Array.from({length:320},(_,i)=>{
      const rows=layers.map(({ist,orbit,values})=>{
        const [temp,valid,total]=values[i]
        return {ist,orbit,temp,valid,total}
      })
      const temps=rows.map(r=>r.temp).filter(Number.isFinite)
      const t=temps.length===layers.length?mean(temps):null
      const w=cellWard[i]
      return {id:'C'+String(i+1).padStart(3,'0'),index:i,x:i%20*100-950,y:Math.floor(i/20)*100-750,
        passes:temps.length,rows,
        warmNights:phase==='NIGHT'&&t!==null?rows.filter((r,j)=>r.temp>layers[j].reference).length:null,
        built:data.cover[i][0],trees:data.cover[i][1],
        ward:w?.ward??null,wardName:w?.name??'Outside 7-ward census',
        density:w?.density??null,childPct:w?.child_pct??null,
        temp:t===null?null:round(t),delta:t===null?null:round(t-reference)}
    })
  }

  for(let i=0;i<320;i++){
    const dayCell=cells.DAY[i],nightCell=cells.NIGHT[i]
    const complete=dayCell.temp!==null&&nightCell.temp!==null&&dayCell.ward!==null
    let score=null,tier=null
    if(complete){
      const thermalPts=(nightCell.warmNights/7)*25+clamp((Math.max(0,nightCell.delta)/.75)*10+(Math.max(0,dayCell.delta)/1.4)*10,0,20)
      const envPts=clamp((dayCell.built/100)*18+(1-Math.min(dayCell.trees,30)/30)*12,0,30)
      const popPts=clamp(((dayCell.density-dMin)/dSpan)*15+((dayCell.childPct-cMin)/cSpan)*10,0,25)
      score=Math.round(thermalPts+envPts+popPts)
      dayCell.components=nightCell.components=[thermalPts,envPts,popPts].map(round)
      tier=score>=65?'High':score>=45?'Moderate':'Low'
    }
    dayCell.dayDelta=dayCell.delta;dayCell.nightDelta=nightCell.delta;dayCell.warmNightsAll=nightCell.warmNights
    nightCell.dayDelta=dayCell.delta;nightCell.nightDelta=nightCell.delta;nightCell.warmNightsAll=nightCell.warmNights
    dayCell.riskScore=score;dayCell.riskTier=tier
    nightCell.riskScore=score;nightCell.riskTier=tier
  }

  function at(x,y,phase){
    if(!(x>=-1000&&x<1000&&y>=-800&&y<800))return null
    return cells[phase][Math.floor((y+800)/100)*20+Math.floor((x+1000)/100)]
  }

  function correlation(xs,ys){
    const mx=mean(xs),my=mean(ys)
    let xx=0,yy=0,xy=0
    for(let i=0;i<xs.length;i++){
      const a=xs[i]-mx,b=ys[i]-my
      xx+=a*a;yy+=b*b;xy+=a*b
    }
    return xx&&yy?xy/Math.sqrt(xx*yy):null
  }

  function drivers(phase){
    const valid=cells[phase].filter(c=>c.temp!==null)
    if(!valid.length)return null
    const temps=valid.map(c=>c.temp),built=valid.map(c=>c.built),trees=valid.map(c=>c.trees)
    const highBuilt=valid.filter(c=>c.built>=80),lowBuilt=valid.filter(c=>c.built<60)
    const lowTrees=valid.filter(c=>c.trees<5),highTrees=valid.filter(c=>c.trees>=15)
    return {
      count:valid.length,
      builtR:correlation(built,temps),
      treesR:correlation(trees,temps),
      highBuiltMean:highBuilt.length?round(mean(highBuilt.map(c=>c.temp))):null,
      lowBuiltMean:lowBuilt.length?round(mean(lowBuilt.map(c=>c.temp))):null,
      builtGap:highBuilt.length&&lowBuilt.length?round(mean(highBuilt.map(c=>c.temp))-mean(lowBuilt.map(c=>c.temp))):null,
      lowTreesMean:lowTrees.length?round(mean(lowTrees.map(c=>c.temp))):null,
      highTreesMean:highTrees.length?round(mean(highTrees.map(c=>c.temp))):null,
      treeCooling:lowTrees.length&&highTrees.length?round(mean(lowTrees.map(c=>c.temp))-mean(highTrees.map(c=>c.temp))):null
    }
  }

  function hotspots(phase,limit=8){
    return cells[phase].filter(c=>c.temp!==null&&c.riskScore!==null)
      .sort((a,b)=>(b.riskScore-a.riskScore)||(b.delta-a.delta))
      .slice(0,limit)
  }

  const colors=['#1344b3','#1674c0','#27a8d7','#58d2c8','#f8f1ac','#ffbd56','#ff863d','#e63631','#a50e39']
  function tint(delta){
    const index=Math.max(0,Math.min(8,4+4*delta))
    const lo=Math.floor(index),hi=Math.ceil(index)
    if(lo===hi)return colors[lo]
    return '#'+[1,3,5].map(start=>{
      const channel=i=>parseInt(colors[i].slice(start,start+2),16)
      return Math.round(channel(lo)*(hi-index)+channel(hi)*(index-lo)).toString(16).padStart(2,'0')
    }).join('')
  }

  const nightRefs=data.layers.filter(l=>l.phase==='NIGHT').map(l=>l.reference)
  function warmCount(cell,drop=0){
    if(cell.warmNights==null)return null
    return cell.rows.filter((r,i)=>r.temp-drop>nightRefs[i]).length
  }
  function cellFill(cell,layer,repeated,drop){
    if(layer==='built')return `hsla(18,76%,${Math.round(92-cell.built*.48)}%,0.62)`
    if(layer==='trees')return `hsla(138,54%,${Math.round(90-Math.min(cell.trees,50)*.95)}%,0.65)`
    if(cell.delta===null)return '#5b627582'
    if(layer==='risk')return cell.riskScore===null?'#5b627582':tint((cell.riskScore-45)/35)+'9c'
    if(layer==='repeat'||repeated){
      const count=warmCount(cell,drop)??cell.warmNightsAll
      return count==null?'#5b627582':tint(count*2/7-1)+'99'
    }
    return tint(cell.delta-drop)+'99'
  }

  function draw({ctx,project,ground,phase,layer='heat',repeated=false,changes,selectedId}){
    ctx.save()
    cells[phase].forEach((cell,i)=>{
      const x=i%20*100-1000,y=Math.floor(i/20)*100-800
      ctx.beginPath()
      for(const [u,v] of [[x,y],[x+100,y],[x+100,y+100],[x,y+100]]){
        ctx.lineTo(...project(ground?ground([u,v]):[u,v]))
      }
      ctx.closePath()
      const drop=changes?.get(cell.id)?.drop??0
      ctx.fillStyle=cellFill(cell,layer,repeated,drop)
      ctx.fill()
      const isSelected=selectedId===cell.id
      ctx.lineWidth=isSelected?2.5:drop?2:.75
      ctx.strokeStyle=isSelected?'#123932':drop?'#054c69':'#ffffffb0'
      ctx.stroke()
    })
    ctx.restore()
  }

  function legend(phase){
    const count=cells[phase].filter(c=>c.temp!==null).length
    return count+'/320 complete · 100 m cells from 70 m pixels · blue −1°C to red +1°C vs seven wards · grey incomplete'
  }

  return {draw,legend,tint,at,drivers,hotspots,warmCount,cellsFor:phase=>cells[phase],details:(x,y,phase)=>at(x,y,phase)?.rows??[]}
})()
if(typeof module!=='undefined')module.exports=thermal
