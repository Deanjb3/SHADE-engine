// R1–R3 • build a compact offline extract from reviewed public inputs.
const fs = require('node:fs')
const source = require('../Pilot evidence/ECOSTRESS-ward-results.json')
const {features} = JSON.parse(fs.readFileSync(__dirname+'/../Pilot evidence/BBMP_oldWards.geojson'))
const wards = source.ward_order.map((id,i) => {
  const w = source.ward_inputs[i]
  const {geometry,properties} = features.find(f=>f.properties.WARD_NO===id)
  if (w.ward !== id || geometry.type !== 'MultiPolygon') throw Error('Check ward '+id)
  return {...w, center:[properties.LON,properties.LAT], rings:geometry.coordinates.flat()}
})
const passes = source.passes.map(({ist,phase,coverage,mean,point_windows}) =>
  ({ist,phase,coverage,mean,pair:point_windows[200]}))
fs.writeFileSync(__dirname+'/evidence.js', '// Historical boundaries adapted from DataMeet, CC BY-SA 2.5 India. See README.\nconst evidence = '+JSON.stringify({wards,passes})+'\nif(typeof module !== "undefined") module.exports=evidence\n')
