# HeatLens · Urban Heat Intelligence & Cooling Solutions

HeatLens helps urban planners and communities pinpoint hyperlocal heat islands, quantify the land-use and demographic drivers behind nighttime and daytime temperature spikes, and simulate the combined cooling impact of **urban trees**, **sun-aligned shade corridors**, and **cool roofs**.

## Core Capabilities

1. **Hyperlocal Heat & Risk Mapping (`index.html`, `thermal.js`, `scene.js`)**
   - Switch between **Night Heat** (default), **Afternoon Peak**, and **Repeated Night Heat** (`0–7` warm nights) across 100 m micro-zones in Yeshwanthpur, Bengaluru.
   - Explore five 2D map layers: **Surface Heat Anomaly**, **Composite Heat Risk**, **Repeated Night Heat**, **Built-up Surface %**, and **Tree Cover %**.
   - Click any zone on the map or pick from the **Top high-risk micro-zones** shortlist to inspect surface heat, persistence, land cover, resident density, and simulated cooling.

2. **Perfected Shade Corridor Placement (`shade.js`, `budget.js`)**
   - Extracts maximal conflict-free intervals (`≥ 3 m`) along mapped walking routes (`clearIntervals`), recovering clear sections even when one end meets a cross-street or building corner.
   - Automatically offsets corridor canopies perpendicular to the path (`alignToSun`) to compensate for the 60° southern sun angle, landing projected shade directly onto the walking centerline without building or road conflicts.

3. **Before & After Comparison + Manual & Budget Simulation (`cooling.js`, `app.js`, `scene.js`)**
   - Synchronized side-by-side **Before · Observed surface** and **After · Cooling scenario** 2D maps sharing pan, zoom, and zone selection over the real Yeshwanthpur data.
   - Supports direct manual placement on the map (**Plant tree**, **Shade corridor**, **Cool roof**, **Cool pavement** with Undo/Remove) combined with either the INR budget solver (`₹1 lakh pilot`, editable cap & rates) or count sliders.
   - Calibrates cooling magnitudes to published urban heat studies: Bengaluru street trees (`−15.0°C` shaded ground; Vailshery et al. 2013), urban shade corridors (`−13.0°C` shaded pavement), Indian high-SRI cool roofs (`−12.0°C` outer roof + `854 W/m² × 0.30` solar heat blocked), and cool pavements (`−9.0°C` coated asphalt). Nighttime enforces zero direct solar benefit.

4. **Land-Use Drivers & Vulnerable Communities (`thermal.js`, `context.js`)**
   - Quantifies warming from dense built-up cover and cooling from vegetation across all valid 100 m micro-zones (284 afternoon / 303 night).
   - Maps overlapping heat and population vulnerability (resident density and children aged 0–6) across the seven historical neighbourhoods.

## Verification

Run the offline unit test suite with Node:
```bash
node --test *.test.cjs
```

## Data Sources
- **Surface temperature:** NASA ECOSTRESS V002 (Mar–Apr 2025, 9 matched passes aggregated to 100 m cells).
- **Land cover & canopy:** ESA WorldCover 2021 & Meta/WRI canopy height (CC BY 4.0).
- **Neighbourhood boundaries & demographics:** DataMeet Bengaluru wards (CC BY-SA 2.5 India) & Census of India 2011.
- **Walkways & building footprints:** OpenStreetMap contributors (ODbL).
- **Clear-sky solar reference:** Open-Meteo (854 W/m² peak solar load, CC BY 4.0).
