# one.network Roadworks Tiles

This workspace contains notes and a small extractor for the public one.network roadworks vector tiles.

## What the site does

The public app loads a JavaScript shell from `https://one.network`, then the real portal bundle from `https://static.one.network/portal/dist/bundle.js`.

For GB, roadworks are rendered from Mapbox Vector Tiles:

```text
https://eu2-prd-pg-ts{1..8}.one.network/tileserv.maplayer_roadworks/{z}/{x}/{y}.pbf?...query...
```

The app chooses the tile region from map bounds:

```text
GB -> eu2
US -> us1
```

Roadworks use source layer `default`. The layer config comes from:

```text
https://api-gb.one.network/layers/all?site_code=v7&user_id=1&organisation_id=1
```

The relevant public layers are:

```text
ROADWORKS_CURRENT
ROADWORKS_FULL_GEOMETRIES_LIVE
RW_ANCILLARY_INFORMATION_LIVE
```

The compiled styles use:

```text
tileserv.maplayer_roadworks
roadworks-polygons-...
roadworks-lines-...
roadworks-low/medium/high/blue-...
roadworks-symbols-low/medium/high-...
```

The public roadworks config currently has `max_zoom: 10`. In the app this means low zooms show circles, and full marker icons appear at `max_zoom + 3`, so around z13 for current roadworks.

## Extract A Bbox

Install dependencies once:

```sh
npm install
```

Example for central London:

```sh
npm run extract -- \
  --bbox -0.15,51.49,-0.10,51.52 \
  --zoom 13 \
  --start 2026-05-05T00:00:00+01:00 \
  --end 2026-05-19T23:59:59+01:00 \
  --output roadworks.geojson
```

The script writes GeoJSON and deduplicates features by the roadwork `id` property.
It uses `@mapbox/vector-tile` and `pbf` for MVT/PBF decoding; the rest of the script is just tile URL construction, bbox tiling, filtering, and output formatting.

Useful properties in the tile include:

```text
id, mapsymbol, delay, swtype, pub_name, resporg_name, source,
works_ref, permit_ref, start_date, end_date, works_state, impact,
max_impact, works_desc, tm_cat, is_emergency, region, road_name,
traffman, permit_status
```

## GeoJSON Property Labels

The vector tile contains the lightweight map feature. When a roadwork is clicked, the app uses the feature `id` to fetch a richer callout from:

```text
https://api-gb.one.network/map/callout/streetwork?id={id}&phase_id=1&mode=v7...
```

So some GeoJSON fields are displayed directly or as fallbacks, while others are IDs/flags used to fetch or format the popup.

| GeoJSON property | Popup label / use in app | Notes |
| --- | --- | --- |
| `id` | Internal roadwork id | Used to fetch `/map/callout/streetwork`; also useful for deduplication across tiles. |
| `mapsymbol` | Popup title / map icon | Determines title type: `Roadworks`, `Skip`, `Scaffolding`, `Materials on highway`, `Crane`, `Hoarding`, etc. Also drives marker icon/industry. |
| `delay` | Title impact text | Human label such as `delays unlikely`, `delays possible`, `delays likely`. The app can also derive this from `impact`. |
| `impact` | Title impact text; marker severity | `1` = `delays unlikely`, `2` = `delays possible`, `3`/`4` = `delays likely`; also maps to green/amber/red severity. |
| `max_impact` | Maximum impact | Present in tiles; not normally shown as a separate public popup row for standard roadworks. |
| `road_name` | `Location` | Used as a location fallback. Rich callouts prefer `swdata.roadlocation`. |
| `start_date` | `Date` / schedule chip | Start of the work, shown in the popup header/date summary. |
| `end_date` | `Date` / schedule chip | End of the work, shown with `start_date`. |
| `start_date_tz` | Timezone | Used to format local event times. |
| `end_date_tz` | Timezone | Used to format local event times. |
| `works_ref` | `Works reference` / `Work Reference` | Rich callouts call this `swdata.originator_ref`; the base model can display `Work Reference` or combined `Work Reference/Permit Reference`. |
| `permit_ref` | `Permit reference` / `Permit Reference` | Rich callouts use `swdata.permit_ref`; if both refs are present the base model can combine them. |
| `works_state` | `Work status` | Status chip mapping: `1` Forward planning, `2` Advanced planning, `3` About to start, `0`/`4` In progress, `8` Completed, `7` Cancelled. |
| `permit_status` | `Permit status` | Status chip mapping includes `1` Application, `14` PAA Pending, `30` Under Assessment, `25` Modification Request, `11` PAA Granted, `31` Progressed, `4` Granted, `29` Closed, `9` Cancelled. |
| `works_desc` | `Description` / `Public facing description` | In rich callouts, `swdata.works_desc` appears under `Work descriptions`. The app may replace or supplement it with richer callout text. |
| `traffman` | `Traffic management` | Tile fallback. Rich callouts use `swdata.traffman_desc` for `Traffic management` and `swdata.current_traffman_desc` for `Current traffic management`. |
| `lha_id` | `Highway Authority` / `Roads Authority` | Used to choose authority labelling, especially Scottish roads authorities. Rich callouts show `swdata.highwaysauthority_name`. |
| `pub_name` | Organisation / source context | Publisher name in the tile. Rich roadworks popups usually show promoter/publisher details from `swdata.promoter_name` and related fields. |
| `pub_organisation_id` | Organisation logo/id | Used for logos and organisation identity. |
| `pub_orgref` | Organisation reference | Internal/public organisation reference; not usually a visible row. |
| `resporg_name` | Organisation fallback | Base callout fallback for organisation name when richer organisation details are unavailable. |
| `resporg_organisation_id` | Organisation logo/id | Organisation identity metadata; not usually a visible row. |
| `resporg_orgref` | Organisation reference | Internal/public organisation reference; not usually a visible row. |
| `source` | Data source context | Present in tiles; rich popup footer may show `swdata.data_source` when supplied. |
| `swtype` | Work/source type | Internal type code such as streetworks/works classification; not normally shown verbatim in the public popup. |
| `tm_cat` | Work category | Example value `Streetworks`; not normally shown as a separate public popup row in the standard callout. |
| `is_covid19` | Marker styling flag | Affects icon/sprite selection; not normally shown as text. |
| `is_emergency` | Emergency marker/status flag | Affects marker styling and categorisation; not normally shown as a standalone row. |
| `archived` | Archived state | Archived works suppress some interactive callout sections. |
| `published` | Unpublished badge/state | If false, the callout header can show unpublished state. Public tiles usually contain `true`. |
| `region` | Region/deep-link routing | Used for region-specific URLs and formatting. |
| `route_length` | `Affected road length` | Only appears on some tiles/features. Displayed after converting metres to the user's preferred units. |

Richer callout-only fields seen after clicking include `swdata.highwaysauthority_name`, `swdata.works_state_name`, `swdata.permit_status_desc`, `swdata.current_traffman_desc`, `swdata.traffman_desc`, `swdata.location_desc`, `swdata.roadlocation`, `swdata.promoter_name`, `swdata.publisher_name`, `swdata.permit_conditions`, and `swdata.ancillary_information`.

## Caveats

The output is a rendering feed, not a documented bulk data API. The set of features depends on tile zoom, bbox, date query, layer filters, and site release. Larger areas should be tiled at a moderate zoom and deduplicated by `id`.
