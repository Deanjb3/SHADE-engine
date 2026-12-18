// Main controller linking synchronized Before & After maps, manual placement, research-calibrated cooling, and drivers.
const $ = id => document.getElementById(id)
const { wards } = evidence
let phase = 'DAY', repeated = false, mapLayer = 'heat', planMode = 'budget', selectedZone = null
let toolMode = 'inspect', anchor = null, manualItems = [], excludedKeys = new Set()
const siteKey = SHADEPlan.key
const edits = []
function rememberEdit() {
  edits.push({manual:manualItems.slice(),excluded:new Set(excludedKeys),auto:lastAutoChosen.slice()})
  if (edits.length > 100) edits.shift()
}
const signed = n => (n > 0 ? '+' : '') + n.toFixed(2)
const format = n => n.toLocaleString('en-IN', { maximumFractionDigits: 2 })

const projectWard = ([lon, lat]) => [Math.round(250 + (lon - 77.53964) * 9900), Math.round(267 + (13.02165 - lat) * 10200)]
const wardPalette = ['#63b1b0', '#93cdbe', '#bfdfce', '#dce9d6', '#f5edd5', '#f9d4ac', '#f9b584', '#f78d61', '#ed6947']
wards.forEach((w, i) => $('ward').add(new Option(w.name, i)))
$('ward').value = '3'

function rates() {
  return {
    tree: $('treeRate').valueAsNumber,
    path: $('pathRate').valueAsNumber,
    roof: $('roofRate').valueAsNumber,
    pavement: $('pavementRate').valueAsNumber
  }
}
function cap() { return $('cap').valueAsNumber }

function renderResearchStrip() {
  const scale = Number($('researchScale').value) || 1
  const isDay = phase === 'DAY'
  const cards = [
    ['Urban Trees', RESEARCH_COOLING.tree],
    ['Shade Corridors', RESEARCH_COOLING.corridor],
    ['Cool Roofs', RESEARCH_COOLING.roof],
    ['Cool Pavements (Experimental)', RESEARCH_COOLING.pavement]
  ]
  $('researchStrip').innerHTML = cards.map(([title, info]) => {
    const val = (info.surface * scale * Number(!!Number($('flux').value))).toFixed(1)
    const headline = isDay ? `−${val}°C local surface (daytime assumption)` : 'Nighttime ΔT: Unverified locally'
    return `<div class="research-card"><b>${title}</b><span>${headline}</span><div>${info.label}</div><div class="caution">${info.nightNote}</div><small><a href="${info.url}" target="_blank" rel="noopener noreferrer">${info.source}</a></small></div>`
  }).join('')
}

function updateLegend() {
  document.querySelector('.map-title h2').textContent = {
    heat:'Surface temperature',risk:'Heat risk',repeat:'Repeated warm nights',built:'Built cover',trees:'Tree cover'
  }[mapLayer]
  const rampClass = mapLayer === 'risk' ? 'ramp risk' : mapLayer === 'built' ? 'ramp built' : mapLayer === 'trees' ? 'ramp trees' : 'ramp'
  const text = {
    heat: (phase === 'NIGHT' ? 'Nighttime' : 'Afternoon') + ' vs seven-ward mean · −1°C to +1°C · Grey indicates gaps',
    repeat: 'Persistent night heat · 0 (blue) to 7 of 7 nights hotter than average (red) · Grey = incomplete',
    risk: 'Composite Heat Risk (0–100) · Complete day, night & ward overlap (244 zones) · Grey = incomplete/outside',
    built: 'Built-up surface share (buildings, concrete & paved roads) · Light (0%) to dense urban cover (100%)',
    trees: 'Existing tree cover · Sparse (<5%) to shaded canopy (50%+)'
  }[mapLayer]
  $('heatLegend').innerHTML = `<span class="${rampClass}"></span><span>${text}</span>`
}

function nightDifference(drop) {
  return drop < .001 ? '↓ <0.001°C' : '−' + drop.toFixed(drop < .01 ? 3 : 2) + '°C'
}
function renderZoneCard(cell, coolMap) {
  const el = $('cellStats')
  $('zonePicker').value = cell?.id || ''
  $('zoneTitle').textContent = cell ? cell.id+' · '+cell.wardName : ''
  if (!cell) {
    $('beforeTemp').textContent = '—'
    $('afterTemp').textContent = '—'
    el.textContent = 'Click any zone on either map or pick a hotspot to compare before and after conditions.'
    return
  }
  const beforeStr = cell.temp === null ? 'Incomplete' : cell.temp.toFixed(2) + '°C'
  $('beforeTemp').textContent = repeated && cell.warmNights != null ? `${beforeStr} · ${cell.warmNights}/7` : beforeStr
  if (cell.temp === null) {
    $('afterTemp').textContent = 'Incomplete'
    el.innerHTML = `<strong>Zone ${cell.id} · ${cell.wardName}</strong><br>Satellite data has missing passes here, so no cooling estimate is shown. Land cover: ${Math.round(cell.built)}% buildings &amp; paving · ${Math.round(cell.trees)}% trees.`
    return
  }
  const isDay = phase === 'DAY'
  const sim = coolMap?.get(cell.id)
  const drop = sim?.drop || 0
  const dropFmt = d => d >= 0.01 ? `−${d.toFixed(2)}°C` : '−<0.01°C'
  const count = repeated ? thermal.warmCount(cell, drop) : null
  const precision = !isDay && drop < .01 ? 3 : 2
  $('afterTemp').textContent = drop > 0 ?
    `${sim.after.toFixed(precision)}°C (${isDay ? dropFmt(drop) : nightDifference(drop)})${repeated ? ' · ' + count + '/7' : ''}` : $('beforeTemp').textContent

  const riskBadge = cell.riskScore !== null ?
    `<span class="badge ${cell.riskTier}">${cell.riskTier} Risk · ${cell.riskScore}/100</span>` :
    `<span class="badge">Incomplete heat or census</span>`
  const popTxt = cell.density !== null ? `~${format(Math.round(cell.density))} people/km² (2011 ward census)` : 'No ward census overlap'
  const dates = cell.rows.map(row=>row.ist).join(' · ')
  const warmTxt = cell.warmNightsAll != null ? `hot on ${cell.warmNightsAll} of 7 nights` : 'night record incomplete'
  const parts = []
  if (sim?.area) parts.push(`${format(sim.area)} m² ground shade`)
  if (sim?.pavementArea) parts.push(`${format(sim.pavementArea)} m² cool pavement`)
  if (sim?.roofArea) parts.push(`${format(Math.round(sim.roofArea))} m² cool roof (${(sim.watts / 1000).toFixed(1)} kW solar avoided)`)

  const simTxt = !isDay ?
    `<br><b>Night what-if</b> · ${drop > 0 ?
      nightDifference(drop) + ' averaged over this square using ' + format(sim.area + sim.roofArea + sim.pavementArea) + ' m² of treated footprint.' :
      Number($('nightContrast').value) === 0 ? 'No change assumed.' : 'No treated footprint here.'}${repeated ? ' Warm nights above the original ward reference: ' + cell.warmNights + ' → ' + count + ' of 7.' : ''}` :
    drop > 0 ?
      `<br><b>Afternoon sensitivity:</b> 100 m block avg ${cell.temp.toFixed(2)}°C → <b>${sim.after.toFixed(2)}°C (${dropFmt(drop)}</b> across 10,000 m² from ${parts.join(', ')}; pixel noise ±1.5 K).` :
      `<br><b>Afternoon sensitivity:</b> No modeled change at these settings.`

  const components = cell.components ? '<details><summary>District score breakdown</summary>Heat /45 · environment /30 · census /25 — '+cell.components.join(' · ')+'. This is separate from the atlas ward score.</details>' : ''
  el.innerHTML = `<strong>Zone ${cell.id} · ${cell.wardName}</strong>${riskBadge}${components}<br>` +
    `<b>Observed baseline (${cell.passes} passes):</b> ${cell.temp.toFixed(2)}°C ${isDay ? 'afternoon' : 'night'} (${signed(cell.delta)}°C vs 7-ward average) · ${warmTxt}<br>` +
    `<b>Exposure &amp; community:</b> ${Math.round(cell.built)}% buildings &amp; paving · ${Math.round(cell.trees)}% tree cover · ${popTxt}${simTxt}<details><summary>Acquisitions · IST</summary>${dates}</details>`
}

function renderHotspots() {
  const list = thermal.hotspots(phase, 8)
  const container = $('hotspotList')
  container.replaceChildren()
  list.forEach(cell => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'hotspot-btn' + (selectedZone?.id === cell.id ? ' active' : '')
    btn.setAttribute('aria-pressed',String(selectedZone?.id === cell.id))
    btn.innerHTML = `<div class="hotspot-top"><span>${cell.id} · ${cell.wardName}</span><span class="badge ${cell.riskTier}">${cell.riskScore}/100</span></div>` +
      `<div class="hotspot-meta">${cell.temp.toFixed(1)}°C · ${signed(cell.delta)}°C vs mean · ${cell.warmNightsAll}/7 warm nights</div>`
    btn.onclick = () => {
      selectedZone = cell
      districtMap.focus(cell.x, cell.y, 1.9)
      updateAll()
    }
    container.append(btn)
  })
}

function renderDrivers() {
  const d = thermal.drivers(phase)
  if (!d) return
  const time = phase === 'NIGHT' ? 'nighttime' : 'afternoon'
  const valid = thermal.cellsFor(phase).filter(c=>c.temp!==null)
  const card = (label,key,r,hi,lo,a,b) => {
    const n = valid.filter(c=>c[key]>=hi).length, m = valid.filter(c=>c[key]<lo).length
    const gap = n && m ? signed(a-b)+'°C' : 'unknown'
    const sign = r==null ? 'unknown' : r>0 ? 'positive' : r<0 ? 'negative' : 'zero'
    return '<div class="driver-card"><small>'+label.toUpperCase()+' · '+time+'</small><h3>'+
      sign+' association · r '+(r==null?'unavailable':signed(r))+'</h3>'+
      '<div class="driver-bar signed"><div class="driver-fill '+(r>0?'warm':'')+'" style="margin-left:'+
      (50+Math.min(0,r)*50)+'%;width:'+Math.abs(r)*50+'%"></div></div>'+
      '<small>−1 · centre 0 · +1</small><p>≥'+hi+'% cover ('+n+' squares, '+(a??'—')+'°C) vs &lt;'+lo+
      '% ('+m+' squares, '+(b??'—')+'°C). Difference '+gap+'. Across '+valid.length+
      ' squares. Spatial correlation cannot isolate a causal effect.</p></div>'
  }
  $('driverCards').innerHTML = card('Built-up','built',d.builtR,80,60,d.highBuiltMean,d.lowBuiltMean) +
    card('Trees','trees',d.treesR,15,5,d.highTreesMean,d.lowTreesMean)
}

function renderWards() {
  const index = Number($('ward').value)
  const selected = wards[index]
  const { rows, temperatures } = compare(evidence, phase)
  const validTemps = temperatures.filter(Number.isFinite)
  const mean = validTemps.length ? average(validTemps) : null
  const shapes = wards.map((w, i) => {
    const path = w.rings.map(r => 'M' + r.map(projectWard).join('L') + 'Z').join('')
    let [x, y] = projectWard(w.center)
    if (w.ward === 42) { x -= 47; y += 17 }
    const delta = temperatures[i] == null || mean == null ? null : temperatures[i] - mean
    const color = delta == null ? '#ddd' : wardPalette[Math.max(0, Math.min(8, Math.round(4 + delta * 4)))]
    return `<g data-id="${i}"><title>${w.name} · ${temperatures[i] == null ? 'Unknown' : temperatures[i].toFixed(2) + '°C'}</title>
      <path d="${path}" fill="${color}" fill-rule="evenodd" stroke="${i === index ? '#143e37' : 'white'}" stroke-width="${i === index ? 4 : 2}"/>
      <text x="${x}" y="${y - 6}">${w.ward}</text><text x="${x}" y="${y + 13}">${delta == null ? '—' : signed(delta) + '°'}</text></g>`
  })
  shapes.push(...shapes.splice(index, 1))
  $('map').innerHTML = shapes.join('')
  $('caption').textContent = `${rows.length} matched satellite passes (≥50% ward coverage) · Select any neighbourhood to inspect local heat and vulnerability.`
  $('number').textContent = 'NEIGHBOURHOOD ' + selected.ward + ' · ' + (phase === 'NIGHT' ? 'NIGHT' : 'AFTERNOON')
  $('temp').textContent = temperatures[index] == null ? 'Unknown' : temperatures[index].toFixed(2) + '°C'
  $('diff').textContent = temperatures[index] == null || mean == null ? 'Unknown' : signed(temperatures[index] - mean) + '°C'
  $('mean').textContent = mean == null ? '' : 'Local 7-ward mean: ' + mean.toFixed(2) + '°C.'
  $('context').innerHTML = [
    ['Built-up cover (2021)', 'built_pct', 1], ['Tree canopy ≥3 m', 'canopy_frac', 100],
    ['Residents / km² (2011)', 'density', 1], ['Young children 0–6 (2011)', 'child_pct', 1]
  ].map(([label, key, factor]) => {
    const show = n => key === 'density' ? format(Math.round(n)) : (n * factor).toFixed(1) + '%'
    return `<tr><td>${label}</td><td>${show(selected[key])}</td><td>${show(average(wards.map(w => w[key])))}</td></tr>`
  }).join('')
  wardContext.update({ wards, temperatures, phase, index, render: renderWards })
}

function setTool(next) {
  toolMode = next; anchor = null
  refreshHint()
  updateSimulation()
}
function refreshHint() {
  const effect = key => phase === 'DAY'
    ? 'assumed −' + (RESEARCH_COOLING[key].surface * Number($('researchScale').value) * Number(!!Number($('flux').value))).toFixed(1) + '°C local surface'
    : 'night what-if ' + $('nightContrast').value + '°C contrast, unverified'
  const r = rates()
  const rateText = (v, unit) => Number.isFinite(v) && v > 0 ? `₹${format(v)}${unit}` : 'unpriced'
  const map = { inspect: 'toolInspect', tree: 'toolTree', corridor: 'toolCorridor', roof: 'toolRoof', pavement: 'toolPavement', remove: 'toolRemove' }
  for (const [k, id] of Object.entries(map)) $(id).setAttribute('aria-pressed', toolMode === k)
  $('placeHint').textContent = {
    inspect: 'Select a square to compare it on both maps. Drag to pan or scroll to zoom.',
    tree: `Click open ground on either map to plant a tree (${rateText(r.tree, '/tree')} · ${effect('tree')}).`,
    corridor: `Click start and end (3–150 m) along a footpath or clear strip (${rateText(r.path, '/m')} · ${effect('corridor')} · verify pedestrian access).`,
    roof: `Click any building footprint on either map to apply a cool roof (${rateText(r.roof, '/m²')} · ${effect('roof')}).`,
    pavement: `Click two endpoints (3–150 m) along a street or paved strip (${rateText(r.pavement, '/m²')} across 5 m width · ${effect('pavement')} · verify paving).`,
    remove: 'Remove mode: click directly on any tree, corridor, cool roof, or cool pavement on either map to remove it.'
  }[toolMode]
}

function removeSite(site) {
  rememberEdit()
  if (site.manual) {
    const idx = manualItems.indexOf(site)
    if (idx >= 0) manualItems.splice(idx, 1)
    return 'manual'
  }
  excludedKeys.add(siteKey(site))
  return 'planned'
}

function handlePlace(world) {
  const warn = msg => { $('placeHint').textContent = msg }
  if (world[0] < -990 || world[0] > 990 || world[1] < -790 || world[1] > 790) return warn('Stay inside the mapped district area.')
  const allActive = [...lastAutoChosen, ...manualItems]
  const r = rates()
  const priceTag = item => { const c = quote(item, r); return c !== null ? `Est. +₹${format(c)}` : 'Unpriced' }

  if (toolMode === 'remove') {
    let match = lastCombined.find(o => o.roof && polygonContains(world, o.roof.coords)) || null
    if (!match) {
      let bestDist = 9
      for (const o of lastCombined) {
        if (o.roof) continue
        const d = o.b ? distanceTo(world, o.a, o.b) : Math.hypot(world[0] - o.a[0], world[1] - o.a[1])
        if (d < bestDist) { bestDist = d; match = o }
      }
    }
    if (!match) return warn('Click directly on an active tree, corridor, cool roof, or cool pavement to remove it.')
    const label = match.roof ? 'cool roof' : match.pavement ? 'cool pavement' : match.b ? 'shade corridor' : 'tree'
    const kindTag = removeSite(match)
    const zoneTxt = match.day?.id ? ` in ${match.day.id}` : ''
    warn(`Removed ${kindTag} ${label}${zoneTxt}.`)
    updateSimulation(); return
  }

  const sumActive = () => {
    const cs = lastCombined.map(s => quote(s, r))
    return cs.includes(null) ? null : cs.reduce((a, b) => a + b, 0)
  }
  const budgetEnforced = planMode === 'budget' || $('capCounts').checked
  const canAfford = item => {
    if (!inBoundary(item)) return 'Outside the chosen target. Change the boundary or select another location.'
    if (!budgetEnforced) return null
    const c = quote(item, r), bCap = cap()
    if (c === null) return 'Enter a valid positive unit rate before adding under a budget cap.'
    if (!Number.isSafeInteger(bCap) || bCap < 0) return 'Enter a valid budget cap ≥ 0 first.'
    const cur = sumActive()
    if (cur === null) return 'Complete missing unit rates before adding under a budget cap.'
    if (cur + c > bCap) return `Cannot add (+₹${format(c)}): exceeds remaining ₹${format(Math.max(0, bCap - cur))} of ₹${format(bCap)} cap.`
    return null
  }

  if (toolMode === 'roof') {
    const b = districtMap.buildingAt(world)
    if (!b) return warn('Click directly inside a building footprint to add a cool roof.')
    if (allActive.some(o => o.roof?.id === b.id)) return warn('This building already has a cool roof in the scenario.')
    const cell = thermal.at(...b.center, 'DAY')
    const item = { roof: b, a: b.center, day: cell, manual: true }
    const err = canAfford(item); if (err) return warn(err)
    rememberEdit()
    manualItems.push(item)
    selectedZone = cell || selectedZone
    warn(`Added cool roof (${Math.round(b.area)} m² · ${priceTag(item)}). Click another building or switch back to Inspect.`)
    updateSimulation(false); return
  }

  if (toolMode === 'tree') {
    const issue = conflict({ a: world }, districtMap.blocks, districtMap.roads)
    if (issue) return warn(issue)
    const item = { a: world, day: thermal.at(...world, 'DAY'), manual: true }
    if (allActive.some(o => clashes(item, o))) return warn('Too close to an existing tree or corridor. Choose an open spot.')
    const err = canAfford(item); if (err) return warn(err)
    rememberEdit()
    manualItems.push(item)
    selectedZone = item.day || selectedZone
    warn(`Planted manual tree (${priceTag(item)}). Click another open spot or switch back to Inspect.`)
    updateSimulation(false); return
  }

  if (toolMode === 'corridor' || toolMode === 'pavement') {
    if (!anchor) {
      if (toolMode === 'corridor') {
        const issue = conflict({ a: world, b: world }, districtMap.blocks, districtMap.roads)
        if (issue) return warn(issue)
      } else if (conflict({ a: world, b: world, pavement:true }, districtMap.blocks, [])) {
        return warn('Start point is too close to a building. Click on a street or paved strip.')
      }
      anchor = world
      $('undoManual').disabled = false
      warn('Start point set. Click the endpoint 3–150 m away (Undo cancels).')
      updateSimulation(false); return
    }
    const len = Math.hypot(world[0] - anchor[0], world[1] - anchor[1])
    if (len < 3 || len > 150) return warn('Choose an endpoint 3–150 m from the start point (or click Undo).')

    let item
    if (toolMode === 'corridor') {
      const aligned = alignManualCorridor(anchor, world, districtMap.blocks, districtMap.roads)
      if (!aligned) return warn('Corridor conflicts with a building or street buffer. Try another endpoint or Undo.')
      const mid = [(aligned.a[0] + aligned.b[0]) / 2, (aligned.a[1] + aligned.b[1]) / 2]
      item = { ...aligned, day: thermal.at(...mid, 'DAY'), manual: true }
    } else {
      if (conflict({ a: anchor, b: world, pavement:true }, districtMap.blocks, [])) return warn('Cool pavement cannot overlap buildings. Retry endpoint or Undo.')
      const mid = [(anchor[0] + world[0]) / 2, (anchor[1] + world[1]) / 2]
      const road = segmentEvidence(anchor,world,districtMap.roads,true)
      if (!road) return warn('Follow a mapped street wide enough for 5 m of pavement. Check the surface before use.')
      item = { a: anchor, b: world, route:road.id, pavement: true, day: thermal.at(...mid, 'DAY'), manual: true }
    }
    if (allActive.some(o => clashes(item, o))) return warn('Overlaps an existing placement. Choose a clear stretch.')
    const err = canAfford(item); if (err) return warn(err)
    anchor = null
    rememberEdit()
    manualItems.push(item)
    selectedZone = item.day || selectedZone
    const areaNote = item.pavement ? ` / ${Math.round(len * 5)} m²` : ' / '+format(shade([item],false,true,districtMap.roads).shadedLength)+' m mapped path shade · verify access'
    warn(`Added manual ${toolMode === 'corridor' ? (item.alignment === 'direct' ? 'direct corridor (shade may miss path)' : 'offset shade corridor') : 'cool pavement'} (${Math.round(len)} m${areaNote} · ${priceTag(item)}).`)
    updateSimulation(false); return
  }
}

function renderSchedule(items, gains, grown, strategyLabel, sim) {
  const tbody = $('scheduleRows'), tfoot = $('scheduleTotal')
  tbody.replaceChildren()
  if (tfoot) tfoot.replaceChildren()
  if (!items.length) {
    tbody.innerHTML = '<tr><td colspan="10">No interventions currently active.</td></tr>'
    return
  }
  const r = rates(), isDay = phase === 'DAY'
  let totalCost = 0, allPriced = true
  items.forEach((site, i) => {
    const tr = document.createElement('tr')
    const type = site.roof ? 'Cool roof' : site.pavement ? 'Cool pavement' : site.b ? 'Shade corridor' : 'Tree'
    const qty = site.roof || site.pavement ? format(quantity(site)) + ' m²' : site.b ? format(quantity(site)) + ' m' : '1 tree'
    const cost = quote(site, r)
    if (cost === null) allPriced = false
    else totalCost += cost

    const mid = site.mid || (site.b ? site.a.map((v, j) => (v + site.b[j]) / 2) : site.a)
    const activeCell = mid ? thermal.at(mid[0], mid[1], phase) : site.day
    const zoneLabel = activeCell ? `${activeCell.wardName} (${activeCell.id})` : (site.day?.id || '—')
    const deltaVal = activeCell?.delta ?? (phase === 'NIGHT' ? site.nightDelta : site.day?.delta)
    const anomalyTxt = Number.isFinite(deltaVal) ? `${deltaVal >= 0 ? '+' : ''}${deltaVal.toFixed(2)}°C` : '—'
    const rScore = activeCell?.riskScore ?? site.riskScore
    const rTier = activeCell?.riskTier ?? site.riskTier
    const riskHtml = Number.isFinite(rScore) && rTier ? `<span class="badge ${rTier}">${rScore} ${rTier}</span>` : '—'

    const c = sim.contributions[i]
    const area = c.shadeArea + c.roofArea + c.pavementArea
    const dropTxt = '<b>' + (c.peakDrop ? nightDifference(c.peakDrop) : '0°C') + ' largest marginal cell change</b><br>' +
      format(area) + ' m² supported · ' + c.cellIds.length + ' cells' +
      (c.excludedArea ? ' · ' + format(c.excludedArea) + ' m² excluded' : '') +
      (c.watts ? ' · ' + format(c.watts / 1000) + ' kW' : '')
    const fieldCheck = site.roof ? 'Verify roof ownership & surface condition.' :
      site.pavement ? 'Experimental: check pedestrian radiant load & cleaning.' :
        site.b ? 'Verify footpath clearance & utilities.' : 'Verify soil, utilities & street clearance.'
    const note = (site.manual ? 'Manual ' + (site.alignment || '') : explain(site, gains[i] ?? (site.roof?.area || c.shadeArea), strategyLabel, grown, phase)) +
      (site.roof ? ' Building ' + site.roof.id : '') + ' · ' + (13.017-mid[1]/110630).toFixed(5) + ', ' + (77.547+mid[0]/108478).toFixed(5)
    tr.innerHTML = `<td>${i + 1}</td><td><b>${type}</b> (${qty})</td><td>${site.manual ? 'Manual' : 'Planned'}</td><td>${zoneLabel}</td><td>${anomalyTxt}</td><td>${riskHtml}</td><td>${dropTxt}</td><td>${cost !== null ? '₹' + format(cost) : 'Unpriced'}</td><td>${note} ${fieldCheck}</td><td><button type="button" class="remove-row">Remove</button></td>`
    tr.querySelector('button').onclick = () => {
      const kindTag = removeSite(site)
      $('placeHint').textContent = `Removed ${kindTag} ${type.toLowerCase()}${activeCell ? ' in ' + activeCell.id : ''}.`
      updateSimulation(false)
    }
    tbody.append(tr)
  })
  if (tfoot) {
    tfoot.innerHTML = `<tr><th colspan="7">Total estimated cost (${items.length} interventions)</th><th>${allPriced ? '₹' + format(totalCost) : 'Partial / unpriced'}</th><th colspan="2"></th></tr>`
  }
}

function inBoundary(s, boundary = $('boundary').value) {
  const points = s.roof ? s.roof.coords : [s.a]
  if (s.b) {
    const steps = Math.ceil(Math.hypot(s.b[0]-s.a[0],s.b[1]-s.a[1]))
    for (let i=1;i<=steps;i++) points.push(s.a.map((v,j)=>v+(s.b[j]-v)*i/steps))
  }
  return points.every(([x,y])=>{
    const cell = thermal.at(x,y,phase)
    if (!cell) return false
    if (boundary === 'market') return districtMap.markets.some(m=>polygonContains([x,y],m.coords))
    if (boundary === 'apmc500') return Math.hypot(x+202,y-122)<=500
    return boundary !== 'highrisk' || cell.riskScore >= 65
  })
}

let lastAutoChosen = [], lastCombined = [], hasPlan = false, pilotSnapshot
let forcedSites = null
function simulatePilot(items) {
  return simulateInterventions({
    items, grown: $('grown').checked, day: phase==='DAY', scale: Number($('researchScale').value),
    nightContrast: Number($('nightContrast').value), irradiance: Number($('flux').value), gain:.3,
    buildings:districtMap.blocks, roads:districtMap.roads, lookup:(x,y)=>thermal.at(x,y,phase)
  })
}

function comparePlans(options, plan, active) {
  if (!$('strategyCompare').open) return
  const tbody = $('compareRows')
  tbody.replaceChildren()
  function row(name, result, sim) {
    const tr = tbody.insertRow()
    tr.insertCell().textContent = name
    if (!result.valid) {
      const msg = tr.insertCell()
      msg.colSpan = 6
      msg.textContent = result.error
      return
    }
    const k = summarizeCooling(sim)
    const mix = ['tree','path','roof','pavement'].map(t=>result.combined.filter(s=>kind(s)===t).length)
    for (const val of [mix.join(' / '), '₹'+format(result.spent),format(k.totalShadeArea)+' m²',format(k.totalRoofArea)+' m²',
      k.highRiskZones+' of 65', k.peakDrop ? nightDifference(k.peakDrop) : '0°C']) tr.insertCell().textContent = val
  }
  row('Active · '+phase.toLowerCase(), plan, active)
  for (const strategy of ['mixed','economy','maximum','equity']) {
    const alternative = SHADEPlan.resolve({...options,strategy,locked:null,mode:'budget'})
    row('Fresh · '+strategy, alternative, simulatePilot(alternative.combined))
  }
}

function setCounts(...values) {
  ;['treesCount','corridorsCount','roofsCount'].forEach((id,i)=>{
    $(id).max = Math.max(Number($(id).max),values[i])
    $(id).value = values[i]
  })
}

function syncPlannerModeUI() {
  const isBudget = planMode === 'budget'
  $('modeBudget').setAttribute('aria-pressed', isBudget)
  $('modeCounts').setAttribute('aria-pressed', !isBudget)
  $('budgetBar').classList.toggle('mode-active', isBudget)
  $('simControls').classList.toggle('mode-active', !isBudget)
  $('simControls').classList.toggle('mode-muted', isBudget)
  for (const id of ['strategy', 'applyBudget']) $(id).disabled = !isBudget
  for (const id of ['focus', 'treesCount', 'corridorsCount', 'roofsCount', 'capCounts']) $(id).disabled = isBudget
}

function updateSimulation(replan = false) {
  syncPlannerModeUI()
  const scale = Number($('researchScale').value) || 1
  const grown = $('grown').checked
  const focus = $('focus').value
  const strategy = $('strategy').value
  const enforceCap = $('capCounts').checked
  const lock = $('lockPlan').checked
  const budgetCap = cap()
  const r = rates()
  const allSites = districtMap.pool(grown)
  const target = $('boundary').value
  const eligible = allSites.filter(site=>inBoundary(site,target))
  const options = {sites:eligible, rates:r, cap:budgetCap, mode:planMode, enforce:enforceCap, strategy, grown, phase,
    counts:{trees:$('treesCount').valueAsNumber,corridors:$('corridorsCount').valueAsNumber,roofs:$('roofsCount').valueAsNumber,focus},
    manual:manualItems,excluded:excludedKeys,locked:forcedSites ?? (replan || !hasPlan || !lock ? null : lastAutoChosen)}
  forcedSites = null
  const plan = SHADEPlan.resolve(options)
  if (manualItems.some(s=>!inBoundary(s,target))) {
    plan.valid = false
    plan.error = 'Manual work outside target. Change boundary or remove it.'
  }
  const {auto:autoChosen,gains,combined,spent:totalSpent,counts} = plan
  const activeManual = manualItems, autoSpent = SHADEPlan.cost(autoChosen,r)
  hasPlan = plan.valid
  lastAutoChosen = autoChosen
  lastCombined = combined
  if (planMode === 'budget') setCounts(counts.tree,counts.path,counts.roof)
  $('restoreRemoved').hidden = !excludedKeys.size
  $('restoreRemoved').textContent = 'Restore removed ('+excludedKeys.size+')'
  $('printBtn').disabled = $('pilotSave').disabled = !plan.valid || !combined.length
  const overCap = Number.isSafeInteger(budgetCap) && budgetCap >= 0 && totalSpent !== null && totalSpent > budgetCap
  const budgetMsg = planMode==='budget' || enforceCap ? '₹'+format(totalSpent ?? 0)+' of ₹'+format(budgetCap)+' cap' :
    'Uncapped · ₹'+format(totalSpent ?? 0)
  const mCounts = { tree: 0, corridor: 0, roof: 0, pavement: 0 }
  for (const m of activeManual) mCounts[m.roof ? 'roof' : m.pavement ? 'pavement' : m.b ? 'corridor' : 'tree']++

  $('treesVal').textContent = counts.tree + (mCounts.tree ? ` +${mCounts.tree}` : '')
  $('corridorsVal').textContent = counts.path + (mCounts.corridor ? ` +${mCounts.corridor}` : '')
  $('roofsVal').textContent = counts.roof + (mCounts.roof ? ` +${mCounts.roof}` : '')
  const {tree,path,roof} = plan.availability
  $('budgetStatus').textContent = plan.error || [budgetMsg,tree+' tree sites',path+' corridors',roof+' roofs eligible',plan.shortfall].filter(Boolean).join(' · ')
  $('undoManual').disabled = !edits.length && !anchor
  $('clearManual').disabled = !manualItems.length && !anchor

  const isDay = phase === 'DAY'
  const nightContrast = Number($('nightContrast').value)
  const sim = simulatePilot(combined)
  const kpi = summarizeCooling(sim)
  pilotSnapshot = {...options,ward:null,items:combined,sim,valid:plan.valid,spent:totalSpent,locked:lock,
    excluded:[...excludedKeys],scale,nightContrast,flux:Number($('flux').value),boundary:target,repeated}
  $('flux').disabled = !isDay
  $('weatherPill').textContent = 'ECOSTRESS · Mar–Apr 2025 · '+(isDay?'2 afternoons':'7 nights')
  $('quickCost').textContent = plan.valid ? '₹'+format(totalSpent) : 'Check costs'
  $('nightWhatIf').hidden = isDay
  $('afterLabel').textContent = isDay ? 'After · Modelled' : 'After · Night scenario'
  $('researchScale').disabled = !isDay
  if (!isDay) {
    const peak = [...sim.cells.values()].find(row => row.drop > 0 && row.drop === kpi.peakDrop)
    $('nightSummary').textContent = 'Illustrative only. ' + (peak ?
      'Largest 100 m change ' + nightDifference(peak.drop) + ' in ' + peak.id + '.' :
      !nightContrast ? 'No change assumed.' : combined.length ? 'No complete night data for these sites.' : 'Add a placement to compare.') +
      (repeated ? ' Colors change only when a night crosses its original average.' : '')
    $('showNightPeak').hidden = !peak
    $('showNightPeak').onclick = peak ? () => {
      selectedZone = thermal.at(peak.x, peak.y, 'NIGHT')
      districtMap.focus(peak.x, peak.y, 2.8)
      renderZoneCard(selectedZone, sim.cells)
      renderHotspots()
      districtMap.update({ selectedId: peak.id })
    } : null
  }
  const roofAreaTotal = combined.filter(s => s.roof).reduce((n, s) => n + s.roof.area, 0)
  const uniqueZones = new Map([...sim.cells.values()].filter(c=>c.drop>0).map(c=>[c.id,thermal.at(c.x,c.y,phase)]))
  const highRiskCount = kpi.highRiskZones
  const warmNightsVals = [...uniqueZones.values()].map(c => c.warmNightsAll).filter(Number.isFinite)
  const avgWarm = warmNightsVals.length ? (warmNightsVals.reduce((a, b) => a + b, 0) / warmNightsVals.length).toFixed(1) : null
  const pops = [...uniqueZones.values()].map(c => c.density).filter(Number.isFinite)
  const avgPop = pops.length ? Math.round(pops.reduce((a, b) => a + b, 0) / pops.length) : null

  // 4 Primary Practical Outcome Cards
  $('kpiCost').textContent = totalSpent !== null ? `₹${format(totalSpent)}` : 'Unpriced'
  if (!plan.valid) {
    $('kpiCostNote').textContent = plan.error
  } else if (totalSpent === null) {
    $('kpiCostNote').textContent = 'Missing unit rate — total & cap unverified'
  } else if (overCap) {
    $('kpiCostNote').textContent = `Over ₹${format(budgetCap)} cap by ₹${format(totalSpent - budgetCap)}`
  } else if (planMode === 'budget' || enforceCap) {
    $('kpiCostNote').textContent = `₹${format(budgetCap - totalSpent)} remaining under cap`
  } else {
    $('kpiCostNote').textContent = activeManual.length ? `Includes ${activeManual.length} manual placement${activeManual.length > 1 ? 's' : ''}` : 'Custom mix (cap off)'
  }

  $('kpiRisk').textContent = `${highRiskCount} of 65 high-risk`
  $('kpiPop').textContent = avgPop ? `${avgWarm ? avgWarm + '/7 warm nights · ' : ''}Ward census ~${format(avgPop)}/km²` : 'Select or add sites to assess'

  $('kpiShade').textContent = `${format(Math.round(sim.footprintArea * 10) / 10)} m²`
  $('kpiShadeSub').textContent = isDay ? `${format(Math.round(sim.footprintWalkMetres * 10) / 10)} m shaded walkway` : `${format(Math.round(sim.footprintWalkMetres * 10) / 10)} m daytime walk footprint`

  $('kpiRoof').textContent = `${format(Math.round(roofAreaTotal))} m²`
  $('kpiWatts').textContent = isDay ? `${(kpi.totalWatts / 1000).toFixed(1)} kW at ${$('flux').value} W/m²` : 'Nighttime heat-storage drop unverified'

  // Scientific Temperature Sensitivity Banner (separating Day physics from Unverified Night)
  const banner = $('tempBanner')
  banner.classList.toggle('unverified', !isDay)
  if (!combined.length) {
    banner.textContent = 'Place or select interventions to compare temperatures.'
  } else if (!isDay) {
    banner.textContent = 'Night what-if · Each square uses the assumed ' + nightContrast + '°C reduction multiplied by the fraction covered by daytime shade, roof treatment or pavement coating. The same reduction is tested on each of seven nights. Actual night effects are unknown. No solar power is credited at night.'
  } else {
    const peakFmt = kpi.peakDrop > 0 ? (kpi.peakDrop >= 0.01 ? `−${kpi.peakDrop.toFixed(2)}°C` : '−<0.01°C') : '0°C'
    banner.innerHTML = `<b>Daytime temperature sensitivity (${scale}× reference)</b> · Largest 100 m square change <b>${peakFmt}</b> across ${kpi.cellsCooled} micro-zone${kpi.cellsCooled === 1 ? '' : 's'} (10,000 m² per square, typical satellite uncertainty ±1.5 K). ${Number($('flux').value)?'Local contrasts range from −'+format(9*scale)+' to −'+format(15*scale)+'°C.':'Zero sunlight · no direct response.'}`
  }

  const plural = (n, s, p = s + 's') => `${n} ${n === 1 ? s : p}`
  const itemList = [
    counts.tree + mCounts.tree ? plural(counts.tree + mCounts.tree, 'tree') : '',
    counts.path + mCounts.corridor ? plural(counts.path + mCounts.corridor, 'shade corridor') : '',
    counts.roof + mCounts.roof ? plural(counts.roof + mCounts.roof, 'cool roof') : '',
    mCounts.pavement ? plural(mCounts.pavement, 'cool pavement') : ''
  ].filter(Boolean)
  const itemPhrase = itemList.length ? itemList.join(', ') : 'no active interventions'

  if (!combined.length) {
    $('actionSummary').textContent = 'No active interventions. Use Budget Cap Mode, Custom Count Mode, or map edit tools.'
  } else {
    $('actionSummary').textContent = itemPhrase+' · '+plural(uniqueZones.size,'square')+' with modelled change.'+
      (lock?' Locations stay fixed when you change the period or canopy size.':'')+
      (activeManual.length && autoSpent !== null?' Automatic placements cost ₹'+format(autoSpent)+'.':'')
  }

  banner.textContent += ' Supported roof '+format(kpi.totalRoofArea)+' m² · excluded '+format(sim.excludedRoofArea+sim.excludedGroundArea)+' m². Shade is gross potential before existing canopy and shadow.'
  renderResearchStrip()
  comparePlans(options,plan,sim)
  renderSchedule(combined, gains, grown, planMode === 'budget' ? strategy : 'counts', sim)

  districtMap.update({
    phase, layer: mapLayer, repeated, grown, mode: toolMode, anchor, rates: r,
    items: combined, shadeItems: sim.shadeItems, covers: sim.covers, pavements: sim.pavements, changes: sim.cells,
    selectedId: selectedZone?.id ?? null,
    onPlace: handlePlace,
    onSelect: world => {
      const cell = thermal.at(world[0], world[1], phase)
      if (cell) { selectedZone = cell; updateAll() }
    }
  })
  renderZoneCard(selectedZone ? thermal.at(selectedZone.x, selectedZone.y, phase) : null, sim.cells)
}

function updateAll() {
  document.body.classList.toggle('is-night', phase === 'NIGHT')
  document.body.classList.toggle('is-repeat', repeated)
  $('night').setAttribute('aria-pressed', phase === 'NIGHT' && !repeated)
  $('day').setAttribute('aria-pressed', phase === 'DAY' && !repeated)
  $('repeat').setAttribute('aria-pressed', repeated)
  $('mapLayer').value = mapLayer
  refreshHint()
  updateLegend()
  renderHotspots()
  renderDrivers()
  renderWards()
  updateSimulation(false)
}

$('night').onclick = () => { phase = 'NIGHT'; repeated = false; mapLayer = 'heat'; updateAll() }
$('day').onclick = () => { phase = 'DAY'; repeated = false; mapLayer = 'heat'; updateAll() }
$('repeat').onclick = () => { phase = 'NIGHT'; repeated = !repeated; mapLayer = repeated ? 'repeat' : 'heat'; updateAll() }
$('mapLayer').onchange = e => { mapLayer = e.target.value; repeated = mapLayer === 'repeat'; if (repeated) phase = 'NIGHT'; updateAll() }

$('toolInspect').onclick = () => setTool('inspect')
$('toolTree').onclick = () => setTool('tree')
$('toolCorridor').onclick = () => setTool('corridor')
$('toolRoof').onclick = () => setTool('roof')
$('toolPavement').onclick = () => setTool('pavement')
$('toolRemove').onclick = () => setTool('remove')
$('undoManual').onclick = () => {
  if (anchor) { anchor = null; $('placeHint').textContent = 'Cancelled start point.'; updateSimulation(false); return }
  const previous = edits.pop()
  if (previous) {
    manualItems = previous.manual
    excludedKeys = previous.excluded
    forcedSites = previous.auto.filter(s=>inBoundary(s))
    $('placeHint').textContent = 'Undid the last map edit.'
    updateSimulation()
  }
}
$('clearManual').onclick = () => { rememberEdit(); anchor = null; manualItems = []; $('placeHint').textContent = 'Cleared all manual interventions.'; updateSimulation(false) }
$('restoreRemoved').onclick = () => { rememberEdit(); excludedKeys.clear(); $('placeHint').textContent = 'Restored removed options and recalculated.'; updateSimulation(true) }

$('zoomZone').onclick = () => { if (selectedZone) districtMap.focus(selectedZone.x, selectedZone.y, 2.8) }
$('modeBudget').onclick = () => { planMode = 'budget'; updateSimulation(true) }
$('modeCounts').onclick = () => {
  if (planMode==='budget') { forcedSites=hasPlan?lastAutoChosen:null; $('capCounts').checked=true }
  planMode = 'counts'
  updateSimulation()
}
$('applyBudget').onclick = () => { planMode = 'budget'; updateSimulation(true) }
$('presetRupee').onclick = () => {
  $('cap').value = 100000; $('strategy').value = 'mixed'; $('grown').checked = false; planMode = 'budget'
  updateAll()
  updateSimulation(true)
  const topSite = [...lastAutoChosen].sort((a, b) => (b.riskScore || 0) - (a.riskScore || 0))[0]
  const topCell = topSite ? thermal.at(topSite.mid[0], topSite.mid[1], phase) : thermal.hotspots(phase, 1)[0]
  if (topCell && topCell.id !== selectedZone?.id) { selectedZone = topCell; updateAll() }
  if (selectedZone) districtMap.focus(selectedZone.x, selectedZone.y, 1.6)
}
$('presetPilot').onclick = () => { planMode = 'counts'; $('capCounts').checked = true; $('treesCount').value = 6; $('corridorsCount').value = 4; $('roofsCount').value = 4; $('grown').checked = false; updateSimulation(true) }
$('presetNeighbourhood').onclick = () => { planMode = 'counts'; $('capCounts').checked = true; $('treesCount').value = 16; $('corridorsCount').value = 10; $('roofsCount').value = 12; $('grown').checked = true; updateSimulation(true) }
$('presetClear').onclick = () => { edits.length = 0; excludedKeys.clear(); anchor = null; manualItems = []; planMode = 'counts'; $('treesCount').value = 0; $('corridorsCount').value = 0; $('roofsCount').value = 0; updateSimulation(true) }
$('strategyCompare').ontoggle = () => { if ($('strategyCompare').open) updateSimulation() }
$('flux').onchange = () => { refreshHint(); updateSimulation() }

for (const id of ['treesCount', 'corridorsCount', 'roofsCount', 'focus', 'capCounts']) {
  $(id).oninput = () => { planMode = 'counts'; updateSimulation(true) }
}
for (const id of ['cap', 'strategy']) {
  $(id).oninput = () => updateSimulation(true)
}
for (const id of ['treeRate', 'pathRate', 'roofRate', 'pavementRate']) {
  $(id).oninput = () => { refreshHint(); updateSimulation(true) }
}
$('boundary').onchange = () => updateSimulation(true)
$('researchScale').oninput = () => { refreshHint(); updateSimulation() }
$('nightContrast').onchange = () => { refreshHint(); updateSimulation() }
$('grown').oninput = () => updateSimulation(!$('lockPlan').checked)
$('lockPlan').onchange = () => updateSimulation(!$('lockPlan').checked)

$('map').onclick = e => {
  const g = e.target.closest('g')
  if (g) { $('ward').value = g.dataset.id; renderWards() }
}
$('ward').onchange = renderWards

function inspectSquare(cell, zoom = 2.1) {
  if (!cell) return
  selectedZone = cell
  districtMap.focus(cell.x,cell.y,zoom)
  renderHotspots()
  renderZoneCard(cell,pilotSnapshot.sim.cells)
  districtMap.update({selectedId:cell.id})
}
for (const c of thermal.cellsFor('DAY')) $('zonePicker').add(new Option(c.id+' · '+c.wardName,c.id))
$('zonePicker').onchange = e => inspectSquare(thermal.cellsFor(phase).find(c=>c.id===e.target.value))
for (const canvas of [$('beforeMap'),$('city')]) canvas.onkeydown = e => {
  const offsets={ArrowLeft:[-100,0],ArrowRight:[100,0],ArrowDown:[0,100],ArrowUp:[0,-100]}
  const {x,y}=selectedZone || {x:50,y:50}
  if (Object.hasOwn(offsets,e.key)) {
    e.preventDefault()
    const [dx,dy]=offsets[e.key]
    inspectSquare(thermal.at(x+dx,y+dy,phase))
  } else if (e.key==='Enter') {
    e.preventDefault()
    if (toolMode==='inspect') inspectSquare(thermal.at(x,y,phase))
    else handlePlace([x,y])
  } else if (e.key==='Escape') setTool('inspect')
}

window.pilotDraft = {
  snapshot:()=>pilotSnapshot,
  restore(d) {
    const fields={focus:d.counts.focus,strategy:d.strategy,flux:d.flux,nightContrast:d.nightContrast,researchScale:d.scale,boundary:d.boundary}
    for (const [id,v] of Object.entries(fields)) if (![...$(id).options].some(o=>o.value===String(v))) throw Error('Invalid setting')
    const items=SHADEPlan.unpack(d.items,districtMap.blocks)
    const pool=[...districtMap.pool(!d.grown),...districtMap.pool(d.grown)]
    function validate(s) {
      const {blocks,roads}=districtMap
      if (s.b && !s.pavement) {
        const [a,b]=s.walk || [s.a,s.b]
        const aligned=alignManualCorridor(a,b,blocks,roads)
        return aligned && {...aligned, manual:true}
      }
      if (s.pavement) {
        const road=segmentEvidence(s.a,s.b,roads,true)
        if(!road)return null
        s.route=road.id
      }
      if (!s.roof && conflict(s,blocks,s.pavement?[]:roads)) return null
      return s
    }
    const recovered=wardUI.recover(items,{key:siteKey,pool,validate,clashes})
    const excluded=new Set(d.excluded)
    if (recovered.some(s=>!inBoundary(s,d.boundary)||(!s.manual&&excluded.has(siteKey(s))))) throw Error('Invalid boundary or exclusions')
    verifyDraftCost(d,recovered)
    for (const [id,v] of Object.entries(fields)) $(id).value=v
    for (const key of ['tree','path','roof','pavement']) $(key+'Rate').value=d.rates[key]??''
    $('cap').value=d.cap??''
    $('lockPlan').checked=d.locked
    $('capCounts').checked=d.enforce
    $('grown').checked=d.grown
    setCounts(d.counts.trees,d.counts.corridors,d.counts.roofs)
    planMode=d.mode
    phase=d.phase
    repeated=d.repeated && phase==='NIGHT'
    mapLayer=repeated?'repeat':'heat'
    anchor=null
    edits.length=0
    excludedKeys=excluded
    manualItems=recovered.filter(s=>s.manual)
    forcedSites=recovered.filter(s=>!s.manual)
    toolMode='inspect'
    const first=recovered[0]
    selectedZone=thermal.at(...(first.mid || first.a),phase)
    if(selectedZone) districtMap.focus(selectedZone.x,selectedZone.y)
    updateAll()
  }
}

selectedZone = thermal.hotspots('DAY', 1)[0] || thermal.at(-550, 450, 'DAY')
updateAll()
// The first comparison should show the same square as the largest modelled change.
const initialPeak = [...pilotSnapshot.sim.cells.values()].sort((a,b)=>b.drop-a.drop)[0]
if (initialPeak?.drop > 0) inspectSquare(thermal.at(initialPeak.x,initialPeak.y,phase),1.04)

  ; (function initWorkspaceTabs() {
    const panels = ['district', 'drivers', 'bengaluru']
    const tabBtns = [...document.querySelectorAll('#workspaceTabs [data-tab]')]
    const views = {
      district: ['Cooling planner','Yeshwanthpur · 100 m grid'],
      drivers: ['Heat drivers','Yeshwanthpur · Seven wards'],
      bengaluru: ['Ward atlas','Bengaluru · 198 wards'],
      all: ['Cooling planner','Yeshwanthpur · 100 m grid']
    }
    function activateTab(tab, scrollToTop = false) {
      const normalized = tab === 'simulator' ? 'district' : tab
      const chosen = normalized === 'all' || panels.includes(normalized) ? normalized : 'district'
      for (const id of panels) {
        const el = document.getElementById(id)
        if (el) el.classList.toggle('tab-hidden', chosen !== 'all' && chosen !== id)
      }
      document.body.dataset.view=chosen
      $('workspaceTitle').textContent=views[chosen][0]
      $('areaLabel').textContent=views[chosen][1]
      for (const b of tabBtns) {
        const active=b.dataset.tab===chosen
        b.setAttribute('aria-selected',String(active))
        b.tabIndex=active?0:-1
      }
      if (chosen === 'district' || chosen === 'all') districtMap.update({})
      window.dispatchEvent(new CustomEvent('shade:tabchange', { detail: { tab: chosen } }))
      if (tab === 'simulator') document.getElementById('simulator')?.scrollIntoView({ behavior: 'smooth' })
      else if (scrollToTop) window.scrollTo({ top: 0, behavior: 'smooth' })
    }
    function navigate(tab) {
      history.replaceState(null,'','#'+tab)
      activateTab(tab,true)
    }
    for (const [i,b] of tabBtns.entries()) {
      b.addEventListener('click',()=>navigate(b.dataset.tab))
      b.addEventListener('keydown',e=>{
        const next={ArrowRight:i+1,ArrowLeft:i-1,Home:0,End:tabBtns.length-1}[e.key]
        if (next===undefined) return
        e.preventDefault()
        const target=tabBtns[(next+tabBtns.length)%tabBtns.length]
        target.focus()
        navigate(target.dataset.tab)
      })
    }
    document.querySelector('.brand').onclick=e=>{e.preventDefault();navigate('district')}
    const route=()=>activateTab(location.hash.slice(1)||'district')
    window.addEventListener('hashchange',route)
    route()
  })()
