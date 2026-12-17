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

1. Run `python -B thermal_check.py` in HeatLens. Validate pixel counts and temperatures against the 18 independently reviewed 200 m windows.
2. Run `python -B thermal_prepare.py` to regenerate thermal-data.js.
3. Run `node --test thermal.test.cjs` to verify the offline reader, coverage and land-cover fractions.
