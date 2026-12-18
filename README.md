# SHADE · Urban Heat Intelligence & Cooling Action Planner

**CODE4CLIMATE Submission · Team No. 20 · Team Name: `B.O.A.T`**  
**Team Members:** Dean Joah Bell · Ramsa Thomas V · Allen Jijo Mathew · Pratheek Prashanth

This guide covers the local **post-event revision**. The submitted version and older reports may show different results. SHADE helps planners explore surface heat near Yeshwanthpur APMC and across Bengaluru's 198 historical BBMP wards, then shortlist potential cooling works within an implementation budget.

## Start locally

Use the folder containing this guide. To get the team's published version separately, run `git clone https://github.com/Deanjb3/SHADE-engine.git` and open the resulting folder. Local revisions may differ.

1. Keep the full directory together, including `vendor/` and `wards_sim/`. Open `index.html` directly in a current browser. No build step or API key is required.
2. If local file policies prevent a ward bundle from loading, run `python -m http.server 8000 --bind 127.0.0.1` from this folder and visit [localhost](http://127.0.0.1:8000/).
3. The analytical layers and ward geometry are bundled. Optional OpenStreetMap background tiles require a network connection and send the viewed tile coordinates to the provider. Leave external tiles off for an offline demo.

## Walkthrough and checks

| Requirement | Try this | What to check |
|---|---|---|
| R1 · Surface heat | Select a pilot square. Switch between afternoon, night and repeated warm nights. | Observe different acquisition dates. A night above the reference counts once. Missing evidence cannot establish cooling. |
| R2 · Built environment | Compare built-up share and tree cover, then inspect the ward context. | Check source year, group sizes and the sign of the association. Building materials and complete impervious cover remain unknown. |
| R3 · Vulnerability | Inspect the Census layer and compare a market or walking route with a residential area. | Ward demographics provide historical context. A path signals potential activity. Neither establishes who is present now. |
| R4 · Cooling | Compare the synchronized 2D before and after maps with the same sites. Switch canopy horizon and inspect the shaded strip and roof output. | Direct solar credits fall to zero at night. Remove all works to restore baseline. |
| R5 · Priorities | Enter a rupee cap and indicative rates. Apply a plan, inspect site costs and reasons, then try a smaller cap. | Check affordability, skipped sites and whether the planner can fill requested counts. Save the scenario, reopen it and print the plan for inspection. |

### R4–R5 · Plan and edit

- In the pilot choose a target such as the district, APMC, its surroundings or priority zones. In the city atlas choose a ward to load its 70 m grid and geometry. Use the grid for readings. Smoothing is for orientation.
- Try a ₹1,00,000 example. Editable rates such as ₹2,500 per tree, ₹3,500 per corridor metre and ₹250 per roof m² are assumptions. This covers implementation only. An uncapped custom count is an exploratory draft.
- Mixed rotates action types. Economy compares benefit per rupee within comparable categories. Maximum shade prioritizes larger shade gains. Equity uses a priority proxy. These greedy rules may miss better portfolios. Keep solar watts, shade area and pedestrian proxies separate.
- For manual edits, select a tree location, a building footprint for a roof, or two endpoints for a shaded strip. Pavement is an experimental manual action. Use the removal and undo controls to revise the draft. Keep sites locked when comparing the same placements.
- Before spending, inspect trees, underground utilities, loading access, path clearance, roof structure, ownership and permissions. Collect anonymous pedestrian counts at relevant hours and local quotations. Map gaps and estimated widths can hide conflicts.

### R1–R3 · Interpret the evidence

The [thermal methods](thermal.md) distinguish the 2025 pilot from the 2025–26 atlas. Across the **198 historical wards** the summed rounded area is 711.63 km² and the 2011 Census total is 8,443,675 residents. The corrected archive has 40 wards at or above the screening threshold of 65. Pearson associations of nighttime anomaly with built-up share, tree cover and density are +0.777, −0.571 and +0.613. These observational associations may reflect correlated factors, spatial dependence and different source years.

### R4 · Interpret the scenario

Projected ground shade uses a 60° southern sun and a 0.5 m sampling grid to count overlap once. A hypothetical tree crown grows from 2.5 m to 6 m diameter. Existing shade, species survival and local obstructions require field verification. A fully exposed 100 m² roof with a 0.30 reflectivity increase at 854 W/m² avoids 25,620 W of absorbed solar power. This is a separate reference case. The 8 daytime city passes average about 470 W/m² in the interpolated weather context. Any surface temperature contrasts are sensitivity assumptions, including optional nighttime scenarios. They cannot predict air temperature, health outcomes or measured savings.

## Verification and files

See the [78-item audit register](AUDIT-STATUS.md) for the changes, test coverage and remaining field checks. The app is static. These verification commands are separate from normal use.

- `node audit-sweep.cjs` checks 396 mixed portfolios against the actual metadata, raster support and full collision layers. An empty plan can be correct where no warmer location qualifies.
- `node browser-check.cjs` uses Playwright with locally installed Chrome. It exercises both planners offline, simulated touch, keyboard controls, JSON recovery, print, failed data loads and responsive widths. Set `SHADE_CHECK_PDF=1` with Python and PyMuPDF installed to verify selectable PDF text and totals.
- `python -B thermal_check.py -v` runs the offline synthetic window check. The additional raw comparison reports a skip if the external archive is absent.
- Save a draft before closing the page. Opening a saved JSON file restores that area's controls and placements after local validation. Printing creates a separate provisional report for the chosen area. The optional sun study shows the effect of building shadows and tree survival separately from the maps.

Run `node --test` with Node 26 from this directory. For a quick city data check run `node --test --test-name-pattern "R1|R2" city.test.cjs`. The embedded W44 example checks a partially observed pixel. The mask test enumerates all 198 wards. The regular city integration test samples four ward plans, with additional cases in other tests. These checks detect regressions. They do not establish physical accuracy or cover every browser interaction.

| Files | Responsibility |
|---|---|
| `thermal.js`, `context.js`, `evidence.js` | R1–R3 pilot layers and historical ward context |
| `geometry.js`, `shade.js`, `cooling.js` | R4 footprint, projected shade and sensitivity calculations |
| `budget.js`, `planner.js` | R4–R5 portfolio rules and scenario controls |
| `sensitivity.js`, `plans.js`, `plans.css` | R4–R5 building shadows, local drafts and scenario reports |
| `scene.js`, `app.js`, `index.html`, stylesheets | R1–R5 pilot maps and controls |
| `city.js`, `city-ui.js`, `city-data.js`, `city-rasters.js`, `ward_sim.js`, `wards_sim/` | R1–R5 city atlas, ward layers, geometry and planner |

The active viewer uses only 2D maps. Use a fresh printout from the current scenario for the selected locations, rates and assumptions.

See [sources, licences, checksums and regeneration](NOTICES.md). The raw archive is separate from the runnable app.
