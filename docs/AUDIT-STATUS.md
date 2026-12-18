# SHADE remediation register

18 December 2026 · local working copy based on a645465 · R1–R5 · 2D only

IDs refer to the original 78-item SHADE audit. **Implemented** describes a code or documentation change, not a guarantee of field performance. **External check** identifies a delivered safeguard whose underlying evidence still needs validation. **Superseded** means the audited materials were already absent in this checkout. No submission, deployment or external publication was made.

## How to verify

- Run `node --test` from the project root for the 2D suite.
- Run `node tests/audit-sweep.cjs` for 198 wards × day and night. The sweep uses a ₹1,00,000 mixed portfolio and a 1°C hypothetical night contrast. It checks accounting, spatial support, conflict geometry, signed eligibility and local contrast bounds. Use `--partial` to rerun just the wards containing any incomplete native cell.
- Run `node tests/browser-check.cjs` with Playwright and Chrome available. Set `SHADE_CHECK_PDF=1` with Python and PyMuPDF installed to check selectable text and scenario totals. Tests create a temporary browser profile and never publish data.
- See [source notes](../NOTICES.md) before running `python -B scripts/thermal_check.py`. This comparison uses the local raw archive. The browser app runs without that archive.
- The checks do not cover every rate, strategy or manual geometry combination. Synthetic touch and mobile viewports leave physical-device usability as a separate check. A local anti-regression test cannot measure actual street or roof cooling.

## Decisions that still need evidence

The costliest error would be to budget around an unverified treatment effect. For a field pilot, pair treated sites with untreated sites of similar material, orientation and baseline canopy. Measure surface and shaded pedestrian conditions separately before and after, at comparable times and weather. Record survival, cleaning, ownership, access, installation quotes and anonymous footfall separately. Do not convert a small cell-average sensitivity into a guaranteed benefit to residents.

## Release blockers

| ID | Priority | Brief | Status | Change and evidence |
|---|---|---|---|---|
| 1 | P0 | R4 | Implemented | Distribute each roof over intersecting cells with holes and union overlap. The largest W85 footprint now reaches 25 cells. See allocation.test.cjs. |
| 2 | P0 | R1 R3 | Implemented | Rebuild the native mask with deterministic centre ownership. Reverse order must give the same mask. 145,243 assigned centres, including 418 in W44. See city_prepare.py and city.test.cjs. |
| 3 | P0 | R5 | Implemented | Validate a cached ward plan against current settings, reject invalid output and retain manual work. See browser-check.cjs W68 → W44 → W68. |
| 4 | P0 | R5 | Implemented | Both modes reject invalid capped input. Blank, negative, fractional, zero and unsafe values have separate tests in planner.test.cjs and city-ui.test.cjs. |
| 5 | P0 | R4 R5 | Implemented | Validate the entire buffered strip, its alignment and ward membership. W44 off-map regression in allocation.test.cjs. |

## Temperature, geography and risk

| ID | Priority | Brief | Status | Change and evidence |
|---|---|---|---|---|
| 6 | P1 | R1 | Implemented | Compute day and night references from matching dates. See city_prepare.py, thermal.md and city.test.cjs. |
| 7 | P1 | R1 | Implemented | Store date bitmasks and counts. Inspect acquisition times or restrict new ward rankings to eight valid passes. browser-check.cjs exercises the filter. |
| 8 | P1 | R1 R5 | Implemented | Replace inferred hot-night counts with observed exceedances and valid denominators in city-rasters.js. See city.test.cjs. |
| 9 | P1 | R1 R5 | Implemented | Use signed city anomalies for eligibility. W144 has no above-city daytime cell. The solver returns no option instead of silently changing the reference. |
| 10 | P1 | R1 | Implemented | Use one signed cell color scale for the reference and scenario. Label smoothed output as display-only. See city.js gridTint. |
| 11 | P1 | R1 R3 | Implemented | Use native centres and corners with an inverse projection check. The rebuild measured about 0.000108 m numerical residual. This is not a ground survey. |
| 12 | P1 | R1 R4 | Implemented | Use containing polygons with indexed candidates. Reject gaps. See allocation.test.cjs. |
| 13 | P1 | R3 | Implemented | Show the parent ward score as context only. Suppress even that numeric value at a pixel missing either phase or land cover. See allocation.test.cjs. |
| 14 | P1 | R3 | Implemented | Separate ward and pilot risk formulas, expose the components and avoid a second density term in ranking. See thermal.md, thermal.js and city.js. |
| 15 | P1 | R1 R5 | Implemented | Use only the requested phase for new choices. Warn about locked sites and report shortages. See planner.test.cjs and audit-sweep.cjs. |
| 16 | P1 | R1 R2 | Implemented | Use period means and expose acquisition times in both inspectors. Distinguish surface observations from air temperature and scenario changes. |
| 17 | P1 | R2 R4 | Implemented | Selectable 854, 470 and 0 W/m² references. Ground and roofs respond to zero direct sunlight. Night watts stay zero. The 0.30 gain remains a scenario input in the simulation API. |
| 18 | P1 | R2 R3 | External check | Show associations, years, omission ranges and historical census limits. Check context.js and context.test.cjs. Present-day activity needs field evidence. |
| 19 | P2 | R2 | Implemented | Use signed bars with a zero midpoint and subgroup sizes. See app.js renderDrivers. |
| 20 | P2 | R1 R2 | Implemented | Identify WorldCover 2021 classes 10 and 50 separately from ≥3 m canopy and building outlines. See index.html and NOTICES.md. |
| 21 | P2 | R1 | Implemented | Preserve hundredths and explicit missing masks. Distinguish illustrative tiny changes from uncertainty and show color saturation. See city-rasters.js and city.js. |

## Interventions, geometry and feasibility

| ID | Priority | Brief | Status | Change and evidence |
|---|---|---|---|---|
| 22 | P1 | R1 R4 | Implemented | Rebuild all 198 collision bundles without the 12,000 cap. W25 is covered in allocation.test.cjs. Display limits apply only at overview zoom. |
| 23 | P1 | R4 | Implemented | Choose an interior point for each polygon. Use intersections for impact. See geometry.js and scene.js. |
| 24 | P1 | R4 R5 | Implemented | Retain source identifiers, holes and nearby geometry. Accept whole eligible roofs within a ward and reject boundary-crossing roofs rather than billing a partial building. |
| 25 | P1 | R4 | External check | Exclude building interiors. A separate sun study deducts shadows using supplied heights or storeys. Existing individual tree shadows and unmeasured structures remain unknown. |
| 26 | P1 | R4 | External check | Test three solar directions, immediate and year-five canopy sizes and all or zero tree survival. These are sensitivity cases. No species, slope or date-specific growth observations were supplied. |
| 27 | P1 | R4 | External check | Expose zero and positive night assumptions, keep observed counts separate from the repeat scenario and give no night solar credit. No validated local night response model exists in the inputs. |
| 28 | P1 | R4 R5 | Implemented | Use 2.5 m pavement half-width and reject overlap between strips. See shade.js and allocation.test.cjs. |
| 29 | P1 | R4 R5 | External check | Require mapped roads for paving. Distinguish mapped paths and inferred verges. Pilot free corridors can contribute shade but only mapped paths earn walkway metres. Verify paving and access on site. |
| 30 | P1 | R4 R5 | Implemented | Recheck buffers at the final geometry. audit-sweep.cjs also checks accepted ground sites against the full ward layer. |
| 31 | P1 | R4 | Implemented | Allocate overlap once using the strongest local contrast. Individual rows show affected cells and allocated peak change. audit-sweep.cjs reconciles the area and watt ledgers. |
| 32 | P1 | R3 R4 | Implemented | Use cells with positive changes for risk reach. The pilot night example and comparison agree on three high-risk cells. See browser-check.cjs. |
| 33 | P2 | R4 | Implemented | Union shaded intervals across mapped pedestrian lines, including tree shade. See shade.js walkUnion and allocation.test.cjs. |
| 34 | P2 | R4 | Implemented | Record direct versus offset alignment and distinguish usable mapped-path length. See shade.js, app.js and city.js. |
| 35 | P2 | R4 | Implemented | Separate costed area from supported and excluded area. Test partial coverage, courtyards and duplicate footprints in allocation.test.cjs. |
| 36 | P2 | R4 | Implemented | Refresh tool guidance with rates, phase and reference settings. Remove fixed indoor promises. See app.js and city.js. |

## Budgets, recommendations and state

| ID | Priority | Brief | Status | Change and evidence |
|---|---|---|---|---|
| 37 | P1 | R5 | Implemented | Flag retained over-cap edits as infeasible, block export and rerank on cap or rate changes. Manual work stays editable. See planner.test.cjs. |
| 38 | P1 | R5 | Implemented | Reserve manual spending and shade, remove conflicts before selection. Test mandatory trees and displaced candidates in planner.test.cjs. |
| 39 | P1 | R5 | Implemented | Unpriced manual work blocks allocation. Both planners preserve the draft in the editor. See planner.js. |
| 40 | P1 | R5 | Implemented | Expand count limits as needed. Carry resolved sites and cap enforcement into custom mode. Both controllers are exercised by browser-check.cjs. |
| 41 | P1 | R5 | Implemented | Show the active plan separately from fresh alternatives. Use identical manual work, exclusions, phase, growth and target constraints. See app.js comparePlans. |
| 42 | P1 | R5 | Implemented | Describe area per rupee within category and largest-shade-first. Test a small exhaustive benchmark and a ranking reversal in planner.test.cjs. No global optimum is claimed. |
| 43 | P1 | R3 R5 | Implemented | Add equity priority to both planners with an explicit unavailable state. See planner.test.cjs. |
| 44 | P1 | R3 R5 | External check | Separate walking-strip and residential-street targets using activity proxies. A hotter unrelated roof cannot fill these goals. Actual occupancy and footfall remain unmeasured. |
| 45 | P1 | R5 | Implemented | Sample the active phase and distribute additional samples geographically. Show eligible, sampled and rejected counts. Coverage remains a shortlist, not a search of every site. |
| 46 | P1 | R5 | External check | Use the same boundary check for automatic and manual placements, flag invalid retained work and show option counts by type. Market polygons require field confirmation. |
| 47 | P2 | R5 | Implemented | Apply exclusions before selection. Keep edits and exclusions through reranking, with undo and explicit restore in both views. |
| 48 | P2 | R5 | Implemented | Use intervention type, both unrounded endpoints or stable building ID as keys. See planner.test.cjs. |
| 49 | P2 | R5 | Implemented | Build confirmations from the active strategy. Ward totals now include manual pavement and the actual ward name. |
| 50 | P2 | R5 | Implemented | Preserve rates and exclusions in presets. Explain changes, enforce the cap for count presets and provide separate clear controls. |
| 51 | P2 | R4 R5 | External check | Use one quote function and ceil once per site. Show more quantity precision. Unit prices remain illustrative pending dated contractor quotes. |
| 52 | P2 | R5 | Implemented | Describe manual-only pavement. Report unmet count targets by type with eligibility, price, remaining cap or conflict explanations. |

## Map interaction, accessibility and reliability

| ID | Priority | Brief | Status | Change and evidence |
|---|---|---|---|---|
| 53 | P1 | R1 R5 | Implemented | Clear stale outputs, invalidate failed loads and offer retry. browser-check.cjs simulates a failed W85 load followed by successful retry. |
| 54 | P1 | R1 R5 | Implemented | Use the same native polygon lookup in smooth and grid views. browser-check.cjs exercises both. |
| 55 | P1 | R1 R5 | Implemented | Refresh geometry on final view changes, including programmatic fit and zoom. Browser test covers fit, zoom and selection. |
| 56 | P1 | R5 | Implemented | Start with local vectors. Optional external tiles require opt-in. The offline Chrome check rejects all HTTP requests. |
| 57 | P1 | R5 | Implemented | Use text nodes for user search strings. See the punctuation regression in browser-check.cjs. |
| 58 | P1 | R1 R5 | Implemented | Table filters no longer invoke ward rendering. browser-check.cjs checks simulation object identity across a search. |
| 59 | P2 | R4 R5 | Implemented | Index cells, buildings and roads spatially and cap prepared ward indexes at six. Large custom portfolios can still take longer than a preset. |
| 60 | P2 | R4 R5 | Implemented | Disclose overview limits, restrict edits by zoom and draw all in-view geometry at editing zoom. Keep the full collision index. |
| 61 | P2 | R1 R3 | Implemented | Expose weighting, period, units and exposure score in the legend, table or tooltip. Disable inapplicable options. |
| 62 | P2 | R1 R3 | Implemented | Add table-only filter labels, result counts, keyboard activation and paging beyond 25 results. |
| 63 | P2 | R1 R4 | Implemented | Reset to heat when changing to afternoon or night and synchronize repeat mode. See app.js and browser-check.cjs. |
| 64 | P2 | R1 R4 | Implemented | Constrain grid and control widths. Browser checks expand rate inputs at 320, 360, 390 and 768 px across all three tabs. |
| 65 | P2 | R1 R4 | Implemented | Track pointer IDs, preserve the geographic midpoint under pinch and suppress taps on drag, multi-touch and cancellation. Tested with synthetic Chrome touches. |
| 66 | P2 | R1 R4 | Implemented | Add keyboard focus and district arrow and Enter controls, text cell selectors and a native ward cell action button. |
| 67 | P2 | R1 R4 | Implemented | Use one reference ID on both panes and display extrema separately. See city.js renderWardLeaflet. |
| 68 | P2 | R5 | Implemented | Invalidate asynchronous results after tool or ward changes and return to inspect. Browser checks rapid ward switching. |

## Exports, engineering and verification

| ID | Priority | Brief | Status | Change and evidence |
|---|---|---|---|---|
| 69 | P1 | R5 | Implemented | Print only the chosen scenario, with a location map, repeating schedule header, rates, assumptions and totals. Browser checks both A4 outputs. |
| 70 | P1 | R3 R5 | Implemented | Include site numbers, coordinates, source IDs where available, thermal evidence, field checks and provisional status. See plans.js. |
| 71 | P1 | R5 | Implemented | Save local versioned JSON. Validate coordinates, settings, area, geometry, conflicts, exclusions and pricing on import. Browser checks automatic and manual drafts, including malformed imports. |
| 72 | P1 | R1–R5 | Implemented | Separate the fast sample from audit-sweep.cjs. The sweep loads all 198 ward bundles with real metadata in day and night modes. |
| 73 | P1 | R1–R5 | External check | Document dependencies, rebuild inputs and checksums. Provide an embedded W44 fixture. The original archive remains external for full regeneration and the Python window comparison. |
| 74 | P2 | R1–R5 | Superseded | The three obsolete PDFs were absent at checkout. Current reports are generated from the selected live plan. Browser checks selectable text, area and total. Historical submission files were left untouched. |
| 75 | P2 | R1–R5 | External check | Ship a source and notices inventory, area total and export credits. Confirm upstream reuse rights separately before redistribution. |
| 76 | P2 | R4 R5 | Implemented | Retire inactive perspective code, terrain data and five historical checks from the 2D project. Use production quote logic for the standalone example. |
| 77 | P2 | R4 R5 | Implemented | Share validation, pricing, constraints, keys, packing and resolution between both spatial adapters. Use browser tests for matching transitions. |
| 78 | P2 | R1–R5 | External check | Add spatial, accounting, missing-data, cold-start and workflow checks. The numerical tests cannot establish field effectiveness or out-of-sample prediction. |
