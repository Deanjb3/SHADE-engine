# SHADE · Urban Heat Intelligence & Cooling Action Planner

**CODE4CLIMATE Submission · Team No. 20 · Team Name: `B.O.A.T`**  
**Team Members:** Dean Joah Bell · Ramsa Thomas V · Allen Jijo Mathew · Pratheek Prashanth

**SHADE** maps hyperlocal urban heat islands, quantifies built-environment and vegetation drivers alongside census vulnerability, and simulates budget-constrained cooling interventions across both the **Yeshwanthpur 7-ward pilot** and **all 198 BBMP wards of Bengaluru**.

It runs **100% offline in the browser** (`index.html`, no build step or backend server required) and integrates NASA ECOSTRESS satellite thermal imagery, ESA WorldCover `10 m` land cover, Census of India demographics, Open-Meteo ERA5 meteorology, and Overture Maps building/road footprints.

> **Project Demo Video:** [`brag-output/brag.mp4`](brag-output/brag.mp4) (rendered showcase of live SHADE workflows)

---

## Step-by-Step Workflow & Procedure

1. **Ingest & align satellite thermal passes (`thermal_prepare.py`, `thermal.js`, `city_prepare.py`)**: Filter NASA ECOSTRESS V002 `70 m` land-surface temperature observations (`QC = 00`, error `<= 3 K`, cloud/water masked) across matched Afternoon and Night orbits; aggregate to `100 m` cells (Yeshwanthpur, requiring `>= 50%` pixel completeness) and `70 m` / `274 m` grids (all `198` Bengaluru wards).
2. **Quantify built-environment & tree drivers (`evidence.js`, `city-data.js`)**: Intersect thermal cells with ESA WorldCover `10 m` built-up/canopy fractions and Census of India 2011 ward densities (`8.44M` residents, children `0–6`, workers) alongside ERA5 weather baselines (`854 W/m²` clear-sky sun load).
3. **Score composite vulnerability (`0–100`)**: Weight thermal anomaly + repeated warm-night persistence (`45 pts`), built-up & low-tree exposure (`30 pts`), and human density / young-child exposure (`25 pts`) to rank priority micro-zones and wards.
4. **Extract conflict-free 2D intervention geometry (`shade.js`, `ward_prepare.py`, `wards_sim/`)**: Index OpenStreetMap and Overture building footprints (`1,110,208` Bengaluru buildings) and road segments (`281,259` roads), recovering clear pedestrian intervals (`clearIntervals`), sun-aligning shade corridors to `60°` south (`alignToSun`), and enforcing strict setbacks from buildings and vehicular streets.
5. **Optimize & simulate Before vs. After cooling (`budget.js`, `cooling.js`, `ward_sim.js`, `scene.js`, `city.js`)**: Compute union-grid projected shade (`0.5 m` cells, zero double counting), cool-roof solar avoidance, and budget-capped `₹` portfolios (`Mixed`, `Best cooling per ₹`, `Max shade first`) rendered live on synchronized Before/After 2D maps.

---

## Problem Statement & How SHADE Solves It

### The Urban Heat Challenge
Dense urban construction, loss of tree canopy, impervious paving, and heat-retaining roofs create sharp neighbourhood-to-neighbourhood temperature disparities—especially during **nighttime heat-retention cycles**. Urban planners and communities need tools that go beyond coarse city averages to identify which micro-zones stay hottest at night, quantify which land-use factors and vulnerable populations compound risk, and test practical cooling deployments before spending municipal budgets.

### Our Solution
SHADE tackles all four parts of the challenge end to end in a single interactive decision-support platform:

| Challenge Requirement | How SHADE Solves It | Observed Evidence in Dataset |
|---|---|---|
| **1. Map hyperlocal heat islands & nighttime retention** | Processes matched **NASA ECOSTRESS V002** passes (`70 m` native pixels across all **198 BBMP wards** covering `711.63 km²`, and `100 m` micro-zones in the Yeshwanthpur pilot). Separates **Afternoon Peak**, **Night Heat**, and **Persistent Nights (`0–7` hot nights)**; keeps incomplete pixels honestly grey. | Citywide baselines: `38.61°C` afternoon / `24.04°C` night; Yeshwanthpur pilot has `284` complete afternoon & `303` complete night `100 m` cells. |
| **2. Quantify land-use & environmental drivers** | Crosses thermal anomalies with **ESA WorldCover `10 m`** built-up/canopy percentages and **ERA5** weather (`854 W/m²` clear-sky reference), computing statistical correlations across wards and micro-zones. | Across 198 wards: built-up cover strongly drives night warming (`r = +0.774`), while tree canopy cools both night (`r = −0.566`) and afternoon (`r = −0.549`) surfaces. |
| **3. Pinpoint high-risk zones & vulnerable communities** | Computes a **Composite Heat Risk Score (`0–100`)** combining thermal severity & persistence (`45 pts`), built/low-tree exposure (`30 pts`), and **Census 2011** vulnerability (`25 pts` weighting density across `8.44M` residents & children aged `0–6`). | Flags **41 high-risk wards** citywide (`Night density r = +0.609`) and ranks top micro-zones (`Risk ≥ 65`) with ward-level demographic exposure breakdowns. |
| **4. Simulate practical, budget-constrained cooling** | Synchronized **Before & After** 2D maps over real OpenStreetMap & Overture building/road footprints evaluate **Urban Trees (`−15.0°C` ground shade)**, **Sun-Aligned Shade Corridors (`−13.0°C`)**, **High-SRI Cool Roofs (`−12.0°C` roof + `854 × 0.30 W/m²` solar avoided)**, and **Cool Pavements (`−9.0°C`, exp.)** on a `0.5 m` non-overlapping union grid under configurable `₹` caps (`Mixed`, `Best cooling per ₹`, `Max shade first`). | Enforces physical geometry checks (blocks placement in vehicular streets & colliding footprints), prevents double counting across overlapping shade, and keeps nighttime solar credits strictly zero. |

---

## Quick Start

### Option 1 · Open directly in any modern browser
1. Clone the repository:
   ```bash
   git clone https://github.com/Deanjb3/SHADE-engine.git
   cd SHADE-engine
   ```
2. Double-click `index.html` (or open it in Chrome / Edge / Firefox).
   > **Note:** On `file:///`, SHADE automatically switches the Leaflet basemap tiles to Esri World Street Map so tile servers never reject local referrers, and loads per-ward Overture 2D geometry bundles dynamically via offline `<script>` tags (`wards_sim/w001.js`–`w198.js`).

### Option 2 · Serve locally over HTTP
```bash
python -m http.server 8000
```
Then open `http://localhost:8000`.

---

## How to Use SHADE

### 1. Switch Time-of-Day Heat Cycles
Use the top bar (`Night Heat`, `Afternoon Peak`, `Persistent Nights`) to analyze how heat behaves across daily cycles:
- **Night Heat**: Examines stored heat release across 7 matched nighttime satellite overpasses. When simulating cooling at night, SHADE activates the **Night what-if** control (default `1°C cooler` illustrative surface reduction, `0°C` / `0.5°C` / `1°C` / `2°C` options) while crediting `0 kW` solar reflection at night.
- **Afternoon Peak**: Examines daytime surface spikes (`854 W/m²` clear-sky reference load) and computes research-calibrated cooling (`−15.0°C` tree ground shade, `−13.0°C` shade corridor surface, `−12.0°C` cool roof surface, `−9.0°C` cool pavement surface) area-weighted across each cell.
- **Persistent Nights**: Highlights zones exceeding the cohort reference temperature repeatedly (`0–7` nights).

### 2. Inspect Micro-Zones on the Before & After Maps (Yeshwanthpur District View)
- Choose any **Map view**:
  - `Surface Heat Anomaly` (`−1°C` cool blue to `+1°C` hot crimson vs. 7-ward cohort mean)
  - `Composite Heat Risk` (`0–100` score across 244 complete zones: Thermal `45` + Built/Low-Tree `30` + Population/Child Density `25`)
  - `Repeated Night Heat (0–7)`
  - `Built-up Surface % (buildings & paving)`
  - `Tree Cover %`
- Click any **100 m square** on either **Before · Observed surface** or **After · Cooling scenario**, or click a zone in **Top high-risk micro-zones**, to inspect its observed temperature, risk tier, land cover, census density, and simulated cooling delta.
- Both maps stay synchronized on pan and zoom (`Zoom to zone` jumps straight to the active square).

### 3. Plan & Edit Cooling Interventions

#### Automated Planning Modes (`#simulator`)
- **Budget Cap Mode**: Enter any cap in ₹ (default `₹1,00,000`), pick a strategy (`Mixed (trees, walkways, roofs)`, `Best cooling per rupee`, or `Maximum shade first`), choose a target boundary (`Entire district (320 zones)`, `Yeshwanthpur APMC Market only`, `APMC & surrounding streets (500 m)`, or `High-risk zones only (Risk ≥ 65)`), and click **`Apply budget plan`**. Expand **`Edit indicative rates`** to customize unit prices (`₹2,500/tree`, `₹3,500/m corridor`, `₹250/m² cool roof`, `₹400/m² experimental cool pavement`).
- **Custom Count Mode**: Set exact counts for **Trees**, **Shade corridors**, and **Cool roofs** with sliders prioritized by `High-risk & hot zones first`, `Hottest surface spikes first`, or `Walkway comfort first`.
- **Scenario Controls**:
  - **Effect assumption**: `0.75×`, `1.0×`, or `1.25×` sensitivity scaling.
  - **Year 5 canopy (6 m)**: Projects mature tree canopy shade growth (from 2.5 m to 6 m diameter).
  - **Lock sites across views**: Keeps the exact same selected intervention sites fixed when toggling Day/Night or Year 5 growth so scenarios stay directly comparable.

#### Manual Map Editing (`+ Plant tree`, `+ Shade corridor`, `+ Cool roof`, `+ Cool pavement`, `− Remove`)
Select any tool in the edit toolbar and click directly on **either** the Before or After map:
- **`+ Plant tree`**: Click open ground (`≥ 3 m` clear of buildings and outside mapped streets) to plant a tree canopy. Clicking inside a building or car street is automatically rejected.
- **`+ Shade corridor`**: Two-click placement — click a pedestrian path or clear off-street strip to set the start point, move to see the live dashed line + metre/rupee preview (`3–150 m`), and click the end point. SHADE automatically aligns the canopy perpendicular to the sun (`60°` southern angle) and prevents placement inside buildings or vehicular roadways.
- **`+ Cool roof`**: Click directly inside any building footprint to coat its roof (`₹250/m²` default). Hovering over buildings highlights the polygon and previews area & estimated cost.
- **`+ Cool pavement`**: Two-click street/paving strip (`3–150 m` × `5 m` width, cannot overlap buildings).
- **`− Remove` / `Undo` / `Restore removed`**: Click directly on any placed marker/roof/corridor to remove it, or remove individual interventions from the **`Selected & manual interventions`** table below the KPI cards.
  > **Tip:** In `Budget Cap Mode`, manual additions enforce the active `₹ Cap`. If you hit the cap while experimenting manually, click **`Switch to Custom Count Mode`** (or uncheck `Enforce ₹ budget cap`) to add interventions without a ceiling.

### 4. Citywide 198-Ward Bengaluru Explorer & 2D Ward Simulator
Scroll to **`Bengaluru Interactive Weather & Census Heatmap`** to scale analysis across **all 198 BBMP wards (713+ km², 8.44M residents)**:
1. Switch the citywide heatmap between **Afternoon Weather Heat**, **Nighttime Heat Retention**, **Census × Heat Exposure Heatmap** (blend total density, children aged 0–6, or workers), **Composite Ward Heat Risk**, **Built-Up Surface %**, and **Tree Cover Cooling %**.
2. Filter or sort wards in the table, hover anywhere for instant local °C and census density, or **click any ward** to open its dedicated **Side-by-Side 70 m Before/After Ward Simulator** backed by real **Overture Maps** building polygons and street geometries (`wards_sim/w001.js`–`w198.js`).
3. Inside the selected ward view:
   - Toggle **SHADE 70 m Grid** vs. **Smooth (`leaflet.heat`)**, plus **Buildings**, **Roads**, **Trees**, and **Streets** layers.
   - Use **`Zoom to zone`** (street/plot level) and **`Fit ward`** (full ward boundary).
   - Run **Budget Cap Mode** (`Apply ₹ plan`), switch to **Custom Count Mode**, or place/remove trees, shade corridors, cool roofs, and cool pavements directly on real Overture footprints—using the same street-protection and zero-double-counting cooling engine as Yeshwanthpur calibrated to 70 m (`4,900 m²`) grid cells.

---

## Key Modules & Architecture

| File | Role |
|---|---|
| `index.html`, `style.css`, `context.css` | Offline UI, climate-reactive Day/Night theme, synchronized maps, and planners |
| `thermal.js`, `thermal-data.js` | 100 m Yeshwanthpur thermal cells, composite risk scoring, and built/tree regressions |
| `shade.js`, `geometry.js` | Sun-projected polygon shade (`0.5 m` union grid, zero double counting), conflict & clash checks (`clearIntervals`, `alignToSun`) |
| `cooling.js` | Research-calibrated cooling sensitivity, solar watts blocked (`854 W/m² × 0.30`), and configurable cell area (`10,000 m²` / `4,900 m²`) |
| `budget.js` | Mixed/economy/maximum budget optimizer (`recommend`) and count-based selector (`planByCounts`) |
| `scene.js`, `app.js` | Synchronized Yeshwanthpur canvas renderer and main district controller |
| `city.js`, `city-data.js`, `city-rasters.js` | 198-ward Bengaluru citywide atlas, 274 m + 70 m raster decoder, and Leaflet Before/After view controller |
| `ward_sim.js`, `wards_sim/w001..w198.js` | Sharded Overture 2D geometry loader adapting every BBMP ward into SHADE's cooling, conflict, and budget engine |

---

## Running Automated Tests

All simulation logic, shade geometry, Overture 198-ward integrity, and thermal data consistency are covered by offline Node and Python test suites:

```bash
node --test *.test.cjs
python -B -m unittest thermal_check.py
```

---

## Data Sources & Research References
- **Surface Temperature**: NASA ECOSTRESS `ECO_L2T_LSTE.002` (70 m native pixels, March–May 2025 Yeshwanthpur passes & 2025–2026 Bengaluru citywide passes).
- **Land Cover & Canopy**: ESA WorldCover 2021 v200 (10 m classes 10 & 50, CC BY 4.0) & Meta/WRI canopy height.
- **Building Footprints & Roads**: Overture Maps (`2026-12-16.0` buildings & transportation segments) and OpenStreetMap contributors (ODbL).
- **Meteorology & Solar Reference**: Open-Meteo ERA5 reanalysis (`854 W/m²` clear-sky solar reference, CC BY 4.0).
- **Boundaries & Demographics**: DataMeet BBMP 198-ward boundaries (CC BY-SA 2.5 India) & Census of India 2011.
- **Intervention Cooling Studies**:
  - Street Trees (`−15.0°C` ground shade): Vailshery et al. (2013), Bengaluru — road surface differences up to `27.5°C` and `5.6°C` afternoon air cooling.
  - Shade Corridors (`−13.0°C` shaded hardscape): Middel et al. (2021), *50 Grades of Shade* (AMS).
  - Cool Roofs (`−12.0°C` exterior roof surface): Garg et al. (2015), Hyderabad & Nagpur high-SRI field trials (`9.5–12.3°C` roof drop, `1.5–2.1°C` indoor cooling).
  - Cool Pavements (`−9.0°C` surface, experimental): City of Phoenix / ASU Cool Pavement Study (noting daytime pedestrian radiant load trade-offs).
