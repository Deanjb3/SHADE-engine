# SHADE

**A street-level heat planner for Bengaluru.** Set a budget, choose sites for trees, shade corridors and cool roofs, and see how the proposal changes the surface temperature model. The two maps stay aligned as you pan, zoom and edit.

[Run locally](#run-locally) · [Try the ₹1 lakh plan](#try-the-1-lakh-plan) · [Methods](docs/thermal.md) · [Data and licences](NOTICES.md)

![SHADE comparing the observed surface temperature in Marappana Palya with a modelled cool roof across two grid squares](docs/planner.png)

*Yeshwanthpur pilot, square C128. The roof outlined on the left crosses a grid boundary. SHADE divides the treated area between the two squares, which is why the map on the right shows two different changes.*

## Run locally

Download and extract the [project ZIP](https://github.com/Deanjb3/SHADE-engine/archive/refs/heads/main.zip), or clone the repository.

```sh
git clone https://github.com/Deanjb3/SHADE-engine.git SHADE
cd SHADE
```

Open **`index.html`** in a browser. The map data, planning code and browser libraries are bundled. Keep the folders together. No build, account or API key is required.

If your browser blocks local files, run `python -m http.server 8000 --bind 127.0.0.1` in the project folder and visit [localhost:8000](http://127.0.0.1:8000/). The optional OpenStreetMap background sends tile requests for the area in view. Leave it off to work offline.

## Try the ₹1 lakh plan

1. **Inspect the opening square.** The afternoon example starts in Marappana Palya. The observed mean is **34.68°C**. Applying the scenario gives **34.49°C** in this 100 m square. The 0.19°C difference is a model calculation and falls below typical satellite uncertainty.
2. **Select Edit budget.** The default mixed plan spends **₹99,008** on two trees, a shade corridor and a cool roof. Change a unit rate or try a smaller cap. Open the alternatives table to see which sites and costs change.
3. **Check the same sites at night.** Leave the sites locked and switch to **Night**. Choose zero for the assumed temperature change to recover the baseline. **Repeated nights** counts how often the square exceeded the seven-ward mean for that pass. A small change can leave the count unchanged.
4. **Edit the map.** Select a tree location, a building for a roof, or two endpoints for a corridor. Pavement is an experimental manual option. The schedule lists the proposed sites, costs and checks to make on the ground.
5. **Keep the plan.** Select **Save draft** before closing the page. **Open draft** reloads the JSON against local geometry. **Print summary** creates a site map and schedule for the active plan.

On a keyboard, use the arrow keys on a district map to move one square and Enter to apply the selected tool. The ward atlas has a cell selector and a button to apply the current tool at its centre.

## Read the maps

| View | What it answers | Evidence |
| --- | --- | --- |
| Planner | Where does heat persist near Yeshwanthpur APMC? | Two afternoon and seven night ECOSTRESS passes in March–April 2025. The 100 m grid uses a seven-ward reference. |
| Heat drivers | How does heat vary with built cover, vegetation and resident density? | Local associations, group sizes and a seven-ward comparison using 2021 land cover and 2011 Census data. |
| Ward atlas | Which parts of Bengaluru merit a closer look? | 198 historical BBMP wards, 70 m native cells and eight daytime and eight night passes across 2025–26. Inspect a cell for its actual dates. |

The atlas and pilot have different dates and comparison areas. **Surface temperature** measures the ground or roof seen by the satellite. Air temperature, pedestrian comfort and indoor conditions require separate measurements. Grey areas indicate gaps in the selected evidence.

### How sites are chosen

New recommendations require positive heat relative to the selected reference and a mapped sign of potential activity. A nearby path can suggest where shade might help. It cannot establish how many people use it. Manual edits reserve their cost and space before the next ranking.

| Strategy | Selection rule |
| --- | --- |
| Mixed | Rotate through trees, corridors and roofs, prioritising heat and risk. |
| Area per rupee | Compare additional shade per rupee and roof area per rupee within their respective categories. |
| Largest shade first | Prefer the greatest remaining shade gain before considering roofs. |
| Equity first | Restrict the shortlist to qualifying priority or high-risk locations. |

The planner can leave funds unspent. For example, ward 144 has no daytime cell above the city reference in this dataset. Prices are illustrative installation rates. Check walking routes, existing shade, roof condition, utilities, permissions, footfall and local quotes before committing funds.

## Project layout

| Path | Contents |
| --- | --- |
| [index.html](index.html) | Static entry point for local use or hosting |
| [src/](src/) | Map views, geometry, thermal calculations, site ranking and draft exports |
| [styles/](styles/) | Layout, controls, print styles and the SHADE mark |
| [data/](data/) | Satellite and land-cover layers, pilot streets and 198 [ward bundles](data/wards/) loaded on demand |
| [scripts/](scripts/) | Python preparation and independent window checks |
| [tests/](tests/) | Node tests, offline browser workflows and the citywide sweep |
| [docs/](docs/) | [Thermal methods](docs/thermal.md), [audit register](docs/AUDIT-STATUS.md) and the planner screenshot |
| [vendor/](vendor/) | Offline browser libraries and [their licences](vendor/LICENSES.md) |

## Verification

Run from the repository root. The default Node tests use only bundled files. The longer sweep checks day and night plans for all 198 wards, including spatial conflicts, placement costs and cooling bounds.

```sh
node --test
node tests/audit-sweep.cjs
```

For the browser checks, install Playwright locally and use Chrome. No browser dependencies are needed to run SHADE itself.

```sh
npm install --no-save --package-lock=false playwright
node tests/browser-check.cjs
```

Set `SHADE_CHECK_PDF=1` with Python and PyMuPDF installed to verify the text and totals in the printed reports. Run `python -B scripts/thermal_check.py -v` with NumPy and Pillow for the synthetic window check. The raw observation comparison runs when the separate [research archive](NOTICES.md#offline-and-rebuild-checklist) is present.

## Team and credits

**CODE4CLIMATE · Team 20 · B.O.A.T**

Dean Joah Bell · Ramsa Thomas V · Allen Jijo Mathew · Pratheek Prashanth

This repository includes improvements made after the event. The [MIT licence](LICENSE) covers the team's original code. NASA ECOSTRESS, ESA WorldCover, OpenStreetMap contributors, Overture Maps, DataMeet, Census of India and Open-Meteo are credited in the [source inventory](NOTICES.md).
