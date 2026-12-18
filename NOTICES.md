# SHADE · Source inventory and reproduction

The [MIT licence](LICENSE) covers the team's original software. Dataset rights, map services and vendored code have separate terms. Retain the relevant provider notices in exports and redistributions. This is a working inventory, not blanket clearance to republish data.

## R1–R3 · Observational inputs

- [NASA LP DAAC ECOSTRESS V002](https://doi.org/10.5067/ECOSTRESS/ECO_L2T_LSTE.002), ECO_L2T_LSTE.002, tile 43PGQ. Derived surface temperatures, quality masks and date lists in `thermal-data.js`, `evidence.js`, `city-data.js` and `city-rasters.js`. The pilot uses nine overpasses in 2025 and the city uses sixteen overpasses across 2025–26. [Methods](thermal.md).
- [ESA WorldCover 2021 v200](https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N12E075_Map.tif), © ESA WorldCover project, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Aggregated tree class 10 and built-up class 50 percentages. Separate seven-ward canopy summaries derive from Meta/WRI canopy height v1, CC BY 4.0, using ≥3 m via [Aman Bagrecha's Bengaluru workshop](https://github.com/amanbagrecha/urban-heat-bengaluru/releases/tag/data-v1). Confirm canopy vintage before interpreting temporal changes.
- [DataMeet Bengaluru historical BBMP boundaries](https://github.com/datameet/Municipal_Spatial_Data/tree/master/Bangalore), [CC BY-SA 2.5 India](https://creativecommons.org/licenses/by-sa/2.5/in/). The adapted geographic outlines, raster ownership masks and projected areas retain that licence. Historical 2012 geography. [Census of India 2011](https://censusindia.gov.in/nada/index.php/catalog/6763/) ward aggregates joined by ward number. Confirm India Census reuse terms before further distribution. No individual records are required.
- [Open-Meteo](https://open-meteo.com/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), weather interpolated between hourly ERA5 values for the 16 city passes at the model location near 13° N, 77.5° E. Contains modified Copernicus Climate Change Service information for 2025–26. Neither the European Commission nor ECMWF is responsible for how this information is used. The separate 854 W/m² example comes from an Open-Meteo forecast hour ending 13 December 2026 at noon IST.

## R4–R5 · Geometry and reference material

- © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The pilot [adapted geometry](streets.js) contains selected tags and metric coordinates. Optional background tiles use the [OSM tile service](https://operations.osmfoundation.org/policies/tiles/).
- [Overture Maps Foundation](https://docs.overturemaps.org/attribution/), buildings and transportation segments, release labelled 2026-12-16.0 in the local bundles. Local metric coordinates and ward filtering in `wards_sim/`. A buffered join may repeat a feature across ward bundles. Confirm the original release, per-theme licences and upstream attribution before public distribution. Segment presence does not establish walkability.
- Historical terrain only, [Mapzen Terrain Tiles via AWS](https://registry.opendata.aws/terrain-tiles/), Terrarium 12/2930/1898, global SRTM and GMTED2010 courtesy USGS and global ETOPO1 courtesy NOAA. [Credits](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
- The team's prior reference inventory includes God's Eye and Local City Brain. Their code and assets are outside the active app. Earlier project materials cite Vailshery et al. (2013), Middel et al. (2021), Garg et al. (2015) and the Phoenix/ASU pavement study as background. They do not establish local effect sizes. Pavement reflectance may increase pedestrian radiant exposure.

## Browser libraries

Keep the bundled headers and include full upstream licence texts with any redistribution. Check the pinned vendor copies before release.

- [Leaflet 1.9.4](https://github.com/Leaflet/Leaflet/blob/v1.9.4/LICENSE), BSD 2-Clause. Copyright 2010–2023 Volodymyr Agafonkin and 2010–2011 CloudMade. `vendor/leaflet.js` and `vendor/leaflet.css`.
- [Leaflet.heat](https://github.com/Leaflet/Leaflet.heat/blob/gh-pages/LICENSE) and [simpleheat](https://github.com/mourner/simpleheat/blob/gh-pages/LICENSE), Vladimir Agafonkin. `vendor/leaflet-heat.js` bundles both. Confirm the exact version against the file hash below.

## Offline and rebuild checklist

A clone only needs the bundled files for the offline UI and Node tests. The Python checks and full regeneration additionally need the separately held archive. Run regeneration in a copy because the scripts overwrite generated files. Python 3.14.2, NumPy 2.4.2, Pillow 12.2.0, tifffile 2026.8.23, Shapely 2.1.2 and DuckDB 2.0.1 were available during the local review. DuckDB's matching spatial extension must already be installed or be installed separately with network access. No credentials belong in these files.

From the project directory, put the following in the sibling directory `../Pilot evidence/`.

| Input | Purpose |
|---|---|
| `BBMP_oldWards.geojson`, `BBMP-2011-198-wards.json` | Historical ward polygons and aggregates |
| `ECOSTRESS-2025/`, `ECOSTRESS-2026/` | GeoTIFF LST, LST_err, QC, cloud and water bands in original filenames for all orbit IDs listed in `city_prepare.py`, plus pilot passes |
| `ECOSTRESS-ward-results.json` | Reviewed pilot pass/windows and ward statistics used as the validation reference |
| `WorldCover-2021-N12E075.tif` | ESA classes |
| `weather-ERA5.json`, `weather-ERA5-2026.json` | Open-Meteo hourly arrays, IST |
| `Overture-Bengaluru/buildings.parquet`, `Overture-Bengaluru/segments.parquet` | Ward geometry |

```sh
python -B thermal_check.py
python -B thermal_prepare.py
python -B city_prepare.py
python -B ward_prepare.py
node --test
```

The pilot context and OSM bundles are existing inputs to this sequence. The archive is not distributed with the source. Independent full reconstruction from public URLs alone remains unverified. To check the bundled offline W44 fixture without the archive, run `node --test --test-name-pattern "W44" city.test.cjs`.

### SHA-256 of local files on 18 December 2026

Compare raw bytes before line-ending conversion. The hashes identify local snapshots only.

```text
F78F2D7FAD17F3388809A7FD4F71F47CBA589B161F2E8807E2AEE9E22CFD664A city-data.js
152AA86CF3BF48E0DB27D82FF854049A08227D2A88A36EBF745C4451902E4FA8 city-rasters.js
507332CCE987AE244BC7F0A57938F5F79E39E254709BFF6BCC86860E02FAEAB2 thermal-data.js
EB952AAE5806A1102729F291BAB887DDE783ACE859819A354827A776E73E486A vendor/leaflet-heat.js
A7837102824184820DFA198D1EBCD109FF6D0FF9A2672A074B9A1B4D147D04C6 vendor/leaflet.css
DB49D009C841F5CA34A888C96511AE936FD9F5533E90D8B2C4D57596F4E5641A vendor/leaflet.js
```
