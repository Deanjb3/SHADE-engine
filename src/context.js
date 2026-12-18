// R2–R3. Ward-level land cover and demographic vulnerability context.
const wardContext=(()=>{
  const layers={built_pct:'Built-up share',canopy_frac:'Canopy ≥3 m',density:'Residents/km²',child_pct:'Children aged 0–6'}
  const mean=values=>values.reduce((a,b)=>a+b,0)/values.length
  function correlation(x,y){
    const mx=mean(x),my=mean(y)
    let xx=0,yy=0,xy=0
    x.forEach((v,i)=>{
      const a=v-mx,b=y[i]-my
      xx+=a*a;yy+=b*b;xy+=a*b
    })
    return xx&&yy?xy/Math.sqrt(xx*yy):null
  }
  function analyse(wards,temperatures){
    const stats={}
    for(const key in layers){
      const values=wards.map(w=>Number.isFinite(w[key])?w[key]*(key==='canopy_frac'?100:1):null)
      if(values.includes(null)||temperatures.length!==values.length||!temperatures.every(Number.isFinite)){
        stats[key]={values,baseline:null,aboveBoth:null,r:null,range:null}
        continue
      }
      const omitted=wards.map((_,i)=>{
        const keep=(_,j)=>i!==j
        return correlation(values.filter(keep),temperatures.filter(keep))
      })
      const baseline=mean(values),reference=mean(temperatures)
      const aboveBoth=wards.filter((w,i)=>values[i]>baseline&&temperatures[i]>reference).map(w=>w.ward)
      const range=omitted.includes(null)?null:[Math.min(...omitted),Math.max(...omitted)]
      stats[key]={values,baseline,aboveBoth,r:correlation(values,temperatures),range}
    }
    return stats
  }
  const byId=id=>document.getElementById(id)
  const label=(n,key)=>n===null?'—':key==='density'?Math.round(n).toLocaleString('en-IN'):n.toFixed(1)+'%'
  const sources={
    built_pct:'Built-up surface share across each neighbourhood. Dark outlines mark the selected neighbourhood.',
    canopy_frac:'Tree canopy share (≥3 m tall). Orange dots mark neighbourhoods hotter than the local average.',
    density:'Resident density (people per km²). Orange dots mark neighbourhoods hotter than the local average.',
    child_pct:'Share of young children (ages 0–6). Orange dots mark neighbourhoods hotter than the local average.'
  }
  let initial
  function update({wards,temperatures,phase,index,render}){
    const map=byId('map'),panel=byId('contextPanel')
    const container=map.closest('.map-box'),legend=container.querySelector('.legend')
    const title=container.querySelector('.bar b')
    if(!initial){
      initial={title:title.textContent,legend:legend.innerHTML,aria:map.getAttribute('aria-label')}
      const control=document.createElement('select')
      control.id='wardLayer'
      control.setAttribute('aria-label','Neighbourhood map layer')
      control.add(new Option('Surface heat difference','heat'))
      for(const key in layers)control.add(new Option(layers[key],key))
      control.onchange=render
      map.before(control)
    }
    const stats=analyse(wards,temperatures),key=byId('wardLayer').value
    const time=phase==='NIGHT'?'night':'afternoon'
    if(key==='heat'){
      title.textContent=initial.title
      legend.innerHTML=initial.legend
      map.setAttribute('aria-label',initial.aria)
    }else{
      const {values}=stats[key]
      const valid=values.filter(Number.isFinite)
      const low=Math.min(...valid),high=Math.max(...valid)
      title.textContent='Neighbourhood context'
      map.setAttribute('aria-label',layers[key]+' by neighbourhood')
      legend.innerHTML=valid.length?label(low,key)+'<span class="contextScale"></span>'+label(high,key):'Unknown'
      byId('caption').textContent=sources[key]
      map.querySelectorAll('g[data-id]').forEach(group=>{
        const i=Number(group.dataset.id),value=values[i]
        const t=(value-low)/(high-low||1)
        group.querySelector('path').setAttribute('fill',value===null?'#ddd':'hsl(167 44% '+(94-38*t)+'%)')
        group.querySelector('title').textContent=wards[i].name+' · '+label(value,key)+' · '+(temperatures[i]==null?'Unknown':temperatures[i].toFixed(2)+'°C')
        const [id,metric]=group.querySelectorAll('text')
        metric.textContent=label(value,key)
        metric.style.fontSize='12px'
        if(temperatures[i]!=null&&temperatures[i]>mean(temperatures.filter(Number.isFinite))){
          const dot=document.createElementNS('http://www.w3.org/2000/svg','circle')
          dot.setAttribute('cx',Number(id.getAttribute('x'))+17)
          dot.setAttribute('cy',Number(id.getAttribute('y'))-5)
          dot.setAttribute('r',5)
          dot.setAttribute('fill','#bf490c')
          dot.setAttribute('stroke','white')
          group.append(dot)
        }
      })
    }
    const namesFor=k=>{
      const ids=stats[k].aboveBoth
      if(!ids)return 'Unknown'
      if(!ids.length)return 'None'
      return ids.map(id=>wards.find(w=>w.ward===id)?.name||id).join(', ')
    }
    panel.innerHTML=`<aside class="overlap-box">
      <b>Where heat &amp; vulnerable populations overlap</b>
      <p>Neighbourhoods above both the ${time} temperature average and the local demographic average:</p>
      <div><span>High resident density</span><b>${namesFor('density')}</b></div>
      <div><span>Higher share of young children (0–6)</span><b>${namesFor('child_pct')}</b></div>
      <details><summary>Correlation stability across seven wards</summary>
        <p>Each range omits one ward at a time. A sign change suggests sensitivity to sampling. Census 2011 cannot establish current footfall or outdoor work.</p>
        ${Object.entries(stats).map(([k,s])=>'<p>'+layers[k]+' · '+(s.range&&s.r!=null?'r '+s.r.toFixed(2)+' · '+s.range.map(r=>r.toFixed(2)).join(' to '):'unknown')+'</p>').join('')}
      </details>
    </aside>`
  }
  return {analyse,update}
})()
if(typeof module!=='undefined')module.exports=wardContext
