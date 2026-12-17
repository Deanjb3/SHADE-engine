// Main controller linking synchronized Before & After maps, manual placement, research-calibrated cooling, and drivers.
const $ = id => document.getElementById(id)
const { wards } = evidence
let phase = 'DAY', repeated = false, mapLayer = 'heat', planMode = 'budget', selectedZone = null
let toolMode = 'inspect', anchor = null, manualItems = [], excludedKeys = new Set()
const siteKey = s => s.roof ? 'roof:' + s.roof.id : s.b ? 'line:' + Math.round(s.a[0] * 10) + ',' + Math.round(s.a[1] * 10) + ':' + Math.round(s.b[0] * 10) + ',' + Math.round(s.b[1] * 10) : 'tree:' + Math.round(s.a[0] * 10) + ',' + Math.round(s.a[1] * 10)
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
    const val = (info.surface * scale).toFixed(1)
    const headline = isDay ? `−${val}°C local surface (daytime assumption)` : 'Nighttime ΔT: Unverified locally'
    return `<div class="research-card"><b>${title}</b><span>${headline}</span><div>${info.label}</div><div class="caution">${info.nightNote}</div><small><a href="${info.url}" target="_blank" rel="noopener noreferrer">${info.source}</a></small></div>`
  }).join('')
}

function updateLegend() {
  const rampClass = mapLayer === 'risk' ? 'ramp risk' : mapLayer === 'built' ? 'ramp built' : mapLayer === 'trees' ? 'ramp trees' : 'ramp'
  const text = {
    heat: (phase === 'NIGHT' ? 'Nighttime' : 'Afternoon') + ' surface temperature vs. 7-ward average · Cooler (−1°C) to Hotter (+1°C) · Grey = incomplete',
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
    `<span class="badge">Outside 7-ward census</span>`
  const popTxt = cell.density !== null ? `~${format(Math.round(cell.density))} people/km² (2011 ward census)` : 'No ward census overlap'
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
      `<br><b>Afternoon sensitivity:</b> No active interventions in this square yet.`

  el.innerHTML = `<strong>Zone ${cell.id} · ${cell.wardName}</strong>${riskBadge}<br>` +
    `<b>Observed baseline:</b> ${cell.temp.toFixed(2)}°C ${isDay ? 'afternoon' : 'night'} (${signed(cell.delta)}°C vs 7-ward average) · ${warmTxt}<br>` +
    `<b>Exposure &amp; community:</b> ${Math.round(cell.built)}% buildings &amp; paving · ${Math.round(cell.trees)}% tree cover · ${popTxt}${simTxt}`
}

function renderHotspots() {
  const list = thermal.hotspots(phase, 8)
  const container = $('hotspotList')
  container.replaceChildren()
  list.forEach(cell => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'hotspot-btn' + (selectedZone?.id === cell.id ? ' active' : '')
    btn.innerHTML = `<div class="hotspot-top"><span>${cell.id} · ${cell.wardName}</span><span class="badge ${cell.riskTier}">${cell.riskScore}/100</span></div>` +
      `<div class="hotspot-meta">${cell.temp.toFixed(1)}°C (${signed(cell.delta)}°C vs avg) · ${cell.warmNightsAll ?? 0}/7 hot nights · ${Math.round(cell.built)}% paved · ${Math.round(cell.trees)}% trees</div>`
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
  const builtGap = d.builtGap != null ? `+${d.builtGap.toFixed(2)}°C` : 'n/a'
  const treeCool = d.treeCooling != null ? `−${d.treeCooling.toFixed(2)}°C` : 'n/a'
  $('driverCards').innerHTML = `
    <div class="driver-card">
      <small>LAND-USE ASSOCIATION · BUILT-UP COVER</small>
      <h3>Dense construction aligns with higher ${time} heat</h3>
      <div class="driver-bar"><div class="driver-fill warm" style="width:${Math.min(100, Math.round(Math.abs(d.builtR || 0) * 220))}%"></div></div>
      <p>Across ${d.count} complete micro-zones, ≥80% built-up squares (buildings, concrete &amp; paved roads) average <b>${builtGap} higher</b> (${d.highBuiltMean?.toFixed(2)}°C vs. ${d.lowBuiltMean?.toFixed(2)}°C where built cover is &lt;60%; r = ${d.builtR?.toFixed(2)}). Observational association only.</p>
    </div>
    <div class="driver-card">
      <small>VEGETATION ASSOCIATION · TREE COVER</small>
      <h3>Higher tree cover aligns with cooler surfaces</h3>
      <div class="driver-bar"><div class="driver-fill" style="width:${Math.min(100, Math.round(Math.abs(d.treesR || 0) * 220))}%"></div></div>
      <p>Micro-zones with ≥15% tree cover average <b>${treeCool} lower</b> (${d.highTreesMean?.toFixed(2)}°C vs. ${d.lowTreesMean?.toFixed(2)}°C where trees are &lt;5%; r = ${d.treesR?.toFixed(2)}). Typical satellite pixel error is ~1.5–1.6 K.</p>
    </div>`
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
  const r = rates()
  const rateText = (v, unit) => Number.isFinite(v) && v > 0 ? `₹${format(v)}${unit}` : 'unpriced'
  const map = { inspect: 'toolInspect', tree: 'toolTree', corridor: 'toolCorridor', roof: 'toolRoof', pavement: 'toolPavement', remove: 'toolRemove' }
  for (const [k, id] of Object.entries(map)) $(id).setAttribute('aria-pressed', toolMode === k)
  $('placeHint').textContent = {
    inspect: 'Inspect mode: click any zone to compare before and after, or pick a tool above to add or remove cooling interventions.',
    tree: `Click open ground on either map to plant a tree (${rateText(r.tree, '/tree')} · −15.0°C shaded ground cooling).`,
    corridor: `Click start and end (3–150 m) along a footpath or clear strip (${rateText(r.path, '/m')} · −13.0°C shaded walkway, sun-aligned).`,
    roof: `Click any building footprint on either map to apply a cool roof (${rateText(r.roof, '/m²')} · −12.0°C roof surface, −2 to 4°C indoor).`,
    pavement: `Click two endpoints (3–150 m) along a street or paved strip (${rateText(r.pavement, '/m²')} across 5 m width · −9.0°C asphalt surface).`,
    remove: 'Remove mode: click directly on any tree, corridor, cool roof, or cool pavement on either map to remove it.'
  }[toolMode]
  updateSimulation()
}

function removeSite(site) {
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
      } else if (conflict({ a: world, b: world }, districtMap.blocks, [])) {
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
      if (conflict({ a: anchor, b: world }, districtMap.blocks, [])) return warn('Cool pavement cannot overlap buildings. Retry endpoint or Undo.')
      const mid = [(anchor[0] + world[0]) / 2, (anchor[1] + world[1]) / 2]
      item = { a: anchor, b: world, pavement: true, day: thermal.at(...mid, 'DAY'), manual: true }
    }
    if (allActive.some(o => clashes(item, o))) return warn('Overlaps an existing placement. Choose a clear stretch.')
    const err = canAfford(item); if (err) return warn(err)
    anchor = null
    manualItems.push(item)
    selectedZone = item.day || selectedZone
    const areaNote = item.pavement ? ` / ${Math.round(len * 5)} m²` : ''
    warn(`Added manual ${toolMode === 'corridor' ? 'sun-aligned shade corridor' : 'cool pavement'} (${Math.round(len)} m${areaNote} · ${priceTag(item)}).`)
    updateSimulation(false); return
  }
}

function renderSchedule(items, gains, grown, strategyLabel, scale) {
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
    const qty = site.roof ? `${format(Math.round(site.roof.area))} m²` : site.pavement ? `${format(Math.round(quantity(site)))} m²` : site.b ? `${format(Math.round(Math.hypot(site.a[0] - site.b[0], site.a[1] - site.b[1])))} m` : '1 tree'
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

    const contrib = itemContribution(site, { grown, day: isDay, scale })
    const dropTxt = isDay ?
      `<b>−${contrib.localDrop.toFixed(1)}°C local</b><br><small>${contrib.zoneDrop >= 0.01 ? '−' + contrib.zoneDrop.toFixed(2) + '°C' : '−<0.01°C'} 100 m avg${contrib.watts ? ' · ' + (contrib.watts / 1000).toFixed(1) + ' kW' : ''}</small>` :
      `<b>${format(Math.round(contrib.area))} m² footprint</b><br><small>Night ΔT unverified</small>`

    const fieldCheck = site.roof ? 'Verify roof ownership & surface condition.' :
      site.pavement ? 'Experimental: check pedestrian radiant load & cleaning.' :
        site.b ? 'Verify footpath clearance & utilities.' : 'Verify soil, utilities & street clearance.'
    const note = site.manual ? `Placed manually (${qty}).` : (site.day && gains[i] != null ? explain(site, gains[i], strategyLabel, grown, phase) : `Selected (${qty}).`)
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

function applyBoundary(sites) {
  const b = $('boundary').value
  if (b === 'market') return sites.filter(s => s.market)
  if (b === 'apmc500') return sites.filter(s => { const m = s.mid || s.a; return Math.hypot(m[0] + 202, m[1] - 122) <= 500 })
  if (b === 'highrisk') return sites.filter(s => (s.riskScore ?? 0) >= 65)
  return sites
}

function renderStrategyComparison(eligible, r, budgetCap, grown, scale) {
  const tbody = $('compareRows')
  if (!tbody) return
  if (!Number.isSafeInteger(budgetCap) || budgetCap < 0 || !Object.values(r).some(v => Number.isFinite(v) && v > 0)) {
    tbody.innerHTML = '<tr><td colspan="7">Enter a valid ₹ budget and unit rates to compare strategies.</td></tr>'
    return
  }
  const strategies = [['mixed', 'Mixed (trees, walkways, roofs)'], ['economy', 'Best cooling per rupee'], ['maximum', 'Maximum shade first']]
  tbody.innerHTML = strategies.map(([key, label]) => {
    const res = recommend(eligible, r, budgetCap, key, grown, phase)
    let tc = 0, cc = 0, rc = 0
    for (const s of res.chosen) { if (s.roof) rc++; else if (s.b) cc++; else tc++ }
    const sim = simulateInterventions({ items: res.chosen, grown, day: true, scale, lookup: (x, y) => thermal.at(x, y, 'DAY') })
    const kpi = summarizeCooling(sim)
    const peak = kpi.peakDrop > 0 ? (kpi.peakDrop >= 0.01 ? `−${kpi.peakDrop.toFixed(2)}°C` : '−<0.01°C') : '0°C'
    return `<tr><td><b>${label}</b></td><td>${tc} / ${cc} / ${rc}</td><td>₹${format(res.spent)}</td><td>${format(Math.round(kpi.totalShadeArea))} m²</td><td>${format(Math.round(kpi.totalRoofArea))} m²</td><td>${kpi.highRiskZones} of 65</td><td>${peak}</td></tr>`
  }).join('')
}

let lastAutoChosen = [], lastCombined = [], lastRawAuto = [], lastRawGains = [], hasPlan = false
function syncPlannerModeUI() {
  const isBudget = planMode === 'budget'
  $('modeBudget').setAttribute('aria-pressed', isBudget)
  $('modeCounts').setAttribute('aria-pressed', !isBudget)
  $('budgetBar').classList.toggle('mode-active', isBudget)
  $('budgetBar').classList.toggle('mode-muted', !isBudget)
  $('simControls').classList.toggle('mode-active', !isBudget)
  $('simControls').classList.toggle('mode-muted', isBudget)
  for (const id of ['cap', 'strategy', 'applyBudget']) $(id).disabled = !isBudget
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
  const eligible = applyBoundary(allSites)

  const sumCost = list => {
    const costs = list.map(s => quote(s, r))
    return costs.includes(null) ? null : costs.reduce((a, b) => a + b, 0)
  }

  let budgetMsg = ''
  if (replan || !hasPlan || !lock) {
    if (planMode === 'budget') {
      if (!Number.isSafeInteger(budgetCap) || budgetCap < 0) {
        lastRawAuto = []; lastRawGains = []
        budgetMsg = 'Enter a whole-rupee budget ≥ 0.'
      } else if (!Object.values(r).some(v => Number.isFinite(v) && v > 0)) {
        lastRawAuto = []; lastRawGains = []
        budgetMsg = 'Enter at least one positive unit rate.'
      } else {
        const mSpent = manualItems.length ? (sumCost(manualItems) ?? budgetCap) : 0
        const avail = Math.max(0, budgetCap - mSpent)
        const res = recommend(eligible, r, avail, strategy, grown, phase)
        lastRawAuto = res.chosen; lastRawGains = res.gains
      }
    } else {
      const trees = $('treesCount').valueAsNumber
      const corridors = $('corridorsCount').valueAsNumber
      const roofs = $('roofsCount').valueAsNumber
      const validRates = Object.values(r).some(v => Number.isFinite(v) && v > 0)
      const mSpent = manualItems.length ? (sumCost(manualItems) ?? 0) : 0
      const maxBudget = enforceCap && Number.isSafeInteger(budgetCap) && budgetCap >= 0 && validRates ? Math.max(0, budgetCap - mSpent) : null
      const res = planByCounts(eligible, { trees, corridors, roofs, focus, grown, phase, maxBudget, rates: validRates ? r : null })
      lastRawAuto = res.chosen; lastRawGains = res.gains
    }
    hasPlan = true
  }

  const kept = lastRawAuto.map((s, i) => [s, lastRawGains[i]]).filter(([s]) => !excludedKeys.has(siteKey(s)))
  const autoChosen = kept.map(([s]) => s), gains = kept.map(([, g]) => g)
  const counts = { tree: 0, path: 0, roof: 0 }
  for (const s of autoChosen) counts[s.roof ? 'roof' : s.b ? 'path' : 'tree']++
  if (planMode === 'budget') {
    $('treesCount').value = counts.tree
    $('corridorsCount').value = counts.path
    $('roofsCount').value = counts.roof
  }

  // Merge automated/budget sites with non-clashing manual interventions and sum total cost.
  const combined = [...autoChosen]
  const activeManual = []
  for (const m of manualItems) {
    if (!combined.some(a => clashes(m, a))) { combined.push(m); activeManual.push(m) }
  }
  lastAutoChosen = autoChosen
  lastCombined = combined
  $('restoreRemoved').hidden = !excludedKeys.size
  if (excludedKeys.size) $('restoreRemoved').textContent = `Restore removed (${excludedKeys.size})`

  const totalSpent = combined.length ? sumCost(combined) : 0
  const autoSpent = autoChosen.length ? sumCost(autoChosen) : 0
  const overCap = Number.isSafeInteger(budgetCap) && budgetCap >= 0 && totalSpent !== null && totalSpent > budgetCap

  if (!budgetMsg) {
    if (planMode === 'budget' && Number.isSafeInteger(budgetCap) && budgetCap >= 0) {
      budgetMsg = totalSpent !== null ?
        `Budget Cap Mode · ₹${format(totalSpent)} of ₹${format(budgetCap)} cap (₹${format(Math.max(0, budgetCap - totalSpent))} unused)` :
        'Budget Cap Mode · Missing unit rate'
    } else {
      budgetMsg = combined.length ? (totalSpent !== null ? `Custom Count Mode${enforceCap ? ' (capped)' : ''} · Est. ₹${format(totalSpent)}` + (overCap ? ` (exceeds ₹${format(budgetCap)} cap)` : '') : 'Custom Count Mode · Enter rates to price') : 'Plan cleared · ₹0'
    }
  }

  const mCounts = { tree: 0, corridor: 0, roof: 0, pavement: 0 }
  for (const m of activeManual) mCounts[m.roof ? 'roof' : m.pavement ? 'pavement' : m.b ? 'corridor' : 'tree']++

  $('treesVal').textContent = counts.tree + (mCounts.tree ? ` +${mCounts.tree}` : '')
  $('corridorsVal').textContent = counts.path + (mCounts.corridor ? ` +${mCounts.corridor}` : '')
  $('roofsVal').textContent = counts.roof + (mCounts.roof ? ` +${mCounts.roof}` : '')
  $('budgetStatus').textContent = budgetMsg
  $('undoManual').disabled = !manualItems.length && !anchor
  $('clearManual').disabled = !manualItems.length && !anchor

  const isDay = phase === 'DAY'
  const nightContrast = Number($('nightContrast').value)
  const sim = simulateInterventions({
    items: combined, grown, day: isDay, scale, nightContrast, irradiance: 854, gain: .3,
    lookup: (x, y) => thermal.at(x, y, phase)
  })
  const kpi = summarizeCooling(sim)
  $('nightWhatIf').hidden = isDay
  $('afterLabel').textContent = isDay ? 'After · Cooling scenario' : 'After · Night what-if'
  $('researchScale').disabled = !isDay
  if (!isDay) {
    const peak = [...sim.cells.values()].find(row => row.drop === kpi.peakDrop)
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
  const dayWarmCells = combined.map(s => { const m = s.mid || (s.b ? s.a.map((v, j) => (v + s.b[j]) / 2) : s.a); return thermal.at(m[0], m[1], phase) }).filter(Boolean)
  const uniqueZones = new Map(dayWarmCells.map(c => [c.id, c]))
  const highRiskCount = [...uniqueZones.values()].filter(c => c.riskTier === 'High').length
  const warmNightsVals = [...uniqueZones.values()].map(c => c.warmNightsAll).filter(Number.isFinite)
  const avgWarm = warmNightsVals.length ? (warmNightsVals.reduce((a, b) => a + b, 0) / warmNightsVals.length).toFixed(1) : null
  const pops = [...uniqueZones.values()].map(c => c.density).filter(Number.isFinite)
  const avgPop = pops.length ? Math.round(pops.reduce((a, b) => a + b, 0) / pops.length) : null

  // 4 Primary Practical Outcome Cards
  $('kpiCost').textContent = totalSpent !== null ? `₹${format(totalSpent)}` : 'Unpriced'
  if (totalSpent === null) {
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
  $('kpiWatts').textContent = isDay ? `${(kpi.totalWatts / 1000).toFixed(1)} kW avoided under peak sun` : 'Nighttime heat-storage drop unverified'

  // Scientific Temperature Sensitivity Banner (separating Day physics from Unverified Night)
  const banner = $('tempBanner')
  banner.classList.toggle('unverified', !isDay)
  if (!combined.length) {
    banner.textContent = 'Place or select interventions to compare temperatures.'
  } else if (!isDay) {
    banner.textContent = 'Night what-if · Each square uses the assumed ' + nightContrast + '°C reduction multiplied by the fraction covered by daytime shade, roof treatment or pavement coating. The same reduction is tested on each of seven nights. Actual night effects are unknown. No solar power is credited at night.'
  } else {
    const peakFmt = kpi.peakDrop > 0 ? (kpi.peakDrop >= 0.01 ? `−${kpi.peakDrop.toFixed(2)}°C` : '−<0.01°C') : '0°C'
    banner.innerHTML = `<b>Daytime temperature sensitivity (${scale}× reference):</b> Peak 100 m block sensitivity <b>${peakFmt}</b> across ${kpi.cellsCooled} micro-zone${kpi.cellsCooled === 1 ? '' : 's'} (area-weighted over 10,000 m²; satellite pixel noise ±1.5 K). Local shaded/roof surface assumptions are −9°C to −15°C.`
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
    $('actionSummary').textContent = `Active plan${lock ? ' (locked across Day/Night & Year 5)' : ''}: ${itemPhrase} covering ${plural(uniqueZones.size, 'micro-zone')}${autoSpent !== null ? ' (auto ₹' + format(autoSpent) + ')' : ''}.`
  }

  renderResearchStrip()
  renderStrategyComparison(eligible, r, budgetCap, grown, scale)
  renderSchedule(combined, gains, grown, planMode === 'budget' ? strategy : 'mixed', scale)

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
  updateLegend()
  renderHotspots()
  renderDrivers()
  renderWards()
  updateSimulation(false)
}

$('night').onclick = () => { phase = 'NIGHT'; repeated = false; mapLayer = 'heat'; updateAll() }
$('day').onclick = () => { phase = 'DAY'; repeated = false; if (mapLayer === 'repeat') mapLayer = 'heat'; updateAll() }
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
  if (manualItems.length) { manualItems.pop(); $('placeHint').textContent = 'Removed last manual intervention.'; updateSimulation(false) }
}
$('clearManual').onclick = () => { anchor = null; manualItems = []; $('placeHint').textContent = 'Cleared all manual interventions.'; updateSimulation(false) }
$('restoreRemoved').onclick = () => { excludedKeys.clear(); $('placeHint').textContent = 'Restored removed planned interventions.'; updateSimulation(false) }

$('zoomZone').onclick = () => { if (selectedZone) districtMap.focus(selectedZone.x, selectedZone.y, 2.8) }
$('modeBudget').onclick = () => { planMode = 'budget'; updateSimulation(true) }
$('modeCounts').onclick = () => { planMode = 'counts'; updateSimulation(true) }
$('applyBudget').onclick = () => { excludedKeys.clear(); planMode = 'budget'; updateSimulation(true) }
$('presetRupee').onclick = () => {
  excludedKeys.clear()
  $('cap').value = 100000; $('treeRate').value = 2500; $('pathRate').value = 3500; $('roofRate').value = 250; $('strategy').value = 'mixed'; $('grown').checked = false; planMode = 'budget'
  updateAll()
  updateSimulation(true)
  const topSite = [...lastAutoChosen].sort((a, b) => (b.riskScore || 0) - (a.riskScore || 0))[0]
  const topCell = topSite ? thermal.at(topSite.mid[0], topSite.mid[1], phase) : thermal.hotspots(phase, 1)[0]
  if (topCell && topCell.id !== selectedZone?.id) { selectedZone = topCell; updateAll() }
  if (selectedZone) districtMap.focus(selectedZone.x, selectedZone.y, 1.6)
}
$('presetPilot').onclick = () => { excludedKeys.clear(); planMode = 'counts'; $('capCounts').checked = false; $('treesCount').value = 6; $('corridorsCount').value = 4; $('roofsCount').value = 4; $('grown').checked = false; updateSimulation(true) }
$('presetNeighbourhood').onclick = () => { excludedKeys.clear(); planMode = 'counts'; $('capCounts').checked = false; $('treesCount').value = 16; $('corridorsCount').value = 10; $('roofsCount').value = 12; $('grown').checked = true; updateSimulation(true) }
$('presetClear').onclick = () => { excludedKeys.clear(); anchor = null; manualItems = []; planMode = 'counts'; $('treesCount').value = 0; $('corridorsCount').value = 0; $('roofsCount').value = 0; updateSimulation(true) }
$('printBtn').onclick = () => { $('siteSchedule').open = true; window.print() }

for (const id of ['treesCount', 'corridorsCount', 'roofsCount', 'focus', 'capCounts']) {
  $(id).oninput = () => { planMode = 'counts'; updateSimulation(true) }
}
for (const id of ['cap', 'strategy']) {
  $(id).oninput = () => { planMode = 'budget'; updateSimulation(true) }
}
for (const id of ['treeRate', 'pathRate', 'roofRate', 'pavementRate']) {
  $(id).oninput = () => updateSimulation(planMode === 'budget' || $('capCounts').checked)
}
$('boundary').onchange = () => updateSimulation(true)
$('researchScale').oninput = () => updateSimulation(false)
$('nightContrast').onchange = () => updateSimulation(false)
$('grown').oninput = () => updateSimulation(!$('lockPlan').checked)
$('lockPlan').onchange = () => updateSimulation(!$('lockPlan').checked)

$('map').onclick = e => {
  const g = e.target.closest('g')
  if (g) { $('ward').value = g.dataset.id; renderWards() }
}
$('ward').onchange = renderWards

selectedZone = thermal.hotspots('DAY', 1)[0] || thermal.at(-550, 450, 'DAY')
updateAll()

  ; (function initWorkspaceTabs() {
    const panels = ['district', 'drivers', 'bengaluru']
    const tabBtns = [...document.querySelectorAll('#workspaceTabs [data-tab]')]
    const navLinks = [...document.querySelectorAll('header nav a[data-tab]')]
    function activateTab(tab, scrollToTop = false) {
      const normalized = tab === 'simulator' ? 'district' : tab
      const chosen = normalized === 'all' || panels.includes(normalized) ? normalized : 'district'
      for (const id of panels) {
        const el = document.getElementById(id)
        if (el) el.classList.toggle('tab-hidden', chosen !== 'all' && chosen !== id)
      }
      for (const b of tabBtns) b.setAttribute('aria-selected', b.dataset.tab === chosen ? 'true' : 'false')
      for (const a of navLinks) a.classList.toggle('is-active', a.dataset.tab === chosen)
      if (chosen === 'district' || chosen === 'all') districtMap.update({})
      window.dispatchEvent(new CustomEvent('shade:tabchange', { detail: { tab: chosen } }))
      if (tab === 'simulator') document.getElementById('simulator')?.scrollIntoView({ behavior: 'smooth' })
      else if (scrollToTop) window.scrollTo({ top: 0, behavior: 'smooth' })
    }
    for (const b of tabBtns) {
      b.addEventListener('click', () => activateTab(b.dataset.tab, false))
    }
    for (const a of navLinks) {
      a.addEventListener('click', e => { e.preventDefault(); activateTab(a.dataset.tab, true) })
    }
    const initialHash = typeof location !== 'undefined' ? location.hash.replace('#', '') : ''
    activateTab(panels.includes(initialHash) || initialHash === 'simulator' ? initialHash : 'district', false)
  })()
