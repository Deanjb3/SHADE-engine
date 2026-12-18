# Pilot thermal grid · R1 and R2

The overlay measures land surface temperature, not air temperature, roof temperatures, cooling rates or intervention impacts. Each square represents approximately 100 m by 100 m in scene coordinates. Compare only cells with matched acquisition dates within a phase. Small differences can be less than individual pixel uncertainty. The source review reported mean pixel errors of about 1.5 K at night and 1.6 K by day.

## R1 · Matched overpasses

- [NASA LP DAAC ECOSTRESS ECO_L2T_LSTE.002](https://doi.org/10.5067/ECOSTRESS/ECO_L2T_LSTE.002), tile 43PGQ, 70 m, March–May 2025 screening. Seven night orbits and two late afternoons cleared the original 50% valid coverage requirement across all seven historical wards. Timestamps in thermal-data.js are in IST with the UTC offset. They identify the start of the pass.
- A native pixel must have finite LST, positive error up to 3 K, mandatory QC bits 00, no cloud and no water. For multiple frames per orbit, keep the lower-error valid pixel, breaking ties by the earlier frame. Convert kelvin to °C by subtracting 273.15.
- Transform UTM 43N pixel centres into scene coordinates using a local affine approximation centred at 77.547° E, 13.017° N. Assign each centre to one grid square. Do not interpolate into unobserved squares. With only a few pixels per cell, individual pixels can strongly influence the result.
- For each cell, average valid samples if at least half its native centres are usable. Use an equal-weight mean only when all retained phase passes meet that minimum. This leaves 284/320 afternoon cells and 303/320 nighttime cells. Incomplete cells stay grey. Colours saturate at ±1°C relative to the equal-weight seven-ward mean for the same passes. No urban–rural contrast is inferred.
- The 200 m APMC and Ullas windows are independent summaries over circular neighbourhoods. A single 100 m cell at a marker can differ from its window mean.

## R2 · Ground cover

[ESA WorldCover project 2021 v200](https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N12E075_Map.tif) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), spatially aggregated into percentages. Assign nominal 10 m pixel centres to the same cells, excluding zero data codes. Built-up class 50 and tree cover class 10 give historical shares. They do not quantify all impervious surfaces, roof material, human presence or the causal effects of greenery. The earlier land cover may have changed before the thermal passes.

## Reproduction · R1 and R2

The bundled JS extract works offline. To regenerate from the local research archive, install Python with Pillow, NumPy and tifffile. The sibling Pilot evidence folder must contain ECOSTRESS-2025, ECOSTRESS-ward-results.json and WorldCover-2021-N12E075.tif.

1. Run `python -B scripts/thermal_check.py` in SHADE. Validate pixel counts and temperatures against the 18 independently reviewed 200 m windows.
2. Run `python -B scripts/thermal_prepare.py` to regenerate thermal-data.js.
3. Run `node --test tests/thermal.test.cjs` to verify the offline reader, coverage and land-cover fractions.

## R1 · Reading the city atlas

The pilot afternoon sample starts at 17:37 IST on 13 March 2025 and 16:00 IST on 17 March 2025. These are snapshots. Seven separate night observations allow a count of above-reference readings, not a measured cooling rate.

The independent city atlas uses **eight daytime and eight night passes** across March–April 2025 and March–April 2026. The orbit list and IST start times are in `city-data.js` under `passes`. Native pixels retain a bitmask of valid observation dates for each phase and a count of actual warmer-than-city night observations. Anomaly means the average of each available observation minus the city mean on that pass. Temperature means the mean of the corresponding actual readings. Across all eight passes, city means average 35.77°C by day and 24.04°C at night. For partial samples, adding those all-pass references to the anomaly will not recover observed temperature.

- Original ward polygons are projected into UTM 43N. Ownership uses strict interior containment of each 70 m pixel centre. Exact boundary-only points are unassigned. Polygon overlaps go to the lowest ward number. Reversing traversal must produce the same mask. The 145,243 assigned centres include 418 in W44. A cubic inverse maps native centres and corners to latitude/longitude. The build rejects residuals above 0.05 m on an independent calibration grid. This checks transformation consistency, not satellite geolocation accuracy.
- The native grid admits at least one valid pass. Only 56,132 centres have all eight daytime observations and 89,757 have all eight at night. Compare dates and counts before ranking unlike samples. The ~274 m overview averages the valid native anomalies per pass inside each bin, then gives each available pass equal weight. A bin can straddle ward lines. Its ward label is assigned by bin centre.
- Ward summaries accept each pass with at least 50% valid ward centres. The retained range is 5–8 day and 7–8 night passes. Warm-night counts use the matched city mean, without interpolating missing nights. Both native temperatures and anomalies are stored to 0.01°C. Display precision does not imply that level of accuracy.
- City land-cover statistics use ESA WorldCover class 50 and class 10. Native cell percentages use direct pixel-centre assignment. Ward percentages use a 20 m ward mask. The 2011 Census density label describes the ward as a whole.

## R2–R3 · Screening scores

These ordinal screens are not probabilities. Historical ward scoring allocates up to 25 night and 20 day points using each anomaly shifted by +0.5°C and divided by 2.6°C, bounded to 0–1. Built-up fraction contributes up to 18 points. A tree-cover shortfall below 30% contributes up to 12. Density between the 5th and 95th percentiles contributes up to 15. The observed range of child share contributes up to 10. A total ≥65 is high and ≥45 is moderate. The city ward planner uses ward risk as geographic context.

The seven-ward pilot instead uses 25 points for repeated above-reference nights, up to 20 combined for positive night and day anomalies and the same 18/12 environmental split. Its 15/10 demographic components normalize to the range of the seven wards. Incomplete pilot evidence leaves risk unknown. These scores have different comparison groups. Do not compare their numeric values directly or infer household risk. See [notices and build instructions](../NOTICES.md).
