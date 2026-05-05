#!/usr/bin/env node
'use strict';

const fs = require('fs');
const { VectorTile } = require('@mapbox/vector-tile');
const pbfModule = require('pbf');
const Pbf = pbfModule.default || pbfModule;

const args = parseArgs(process.argv.slice(2));

if (!args.bbox) {
  usage('Missing --bbox west,south,east,north');
}

const bbox = args.bbox.split(',').map(Number);
if (bbox.length !== 4 || bbox.some(Number.isNaN)) {
  usage('Invalid --bbox. Example: --bbox -0.15,51.49,-0.10,51.52');
}

const zoom = Number(args.zoom || 13);
const layer = args.layer || 'ROADWORKS_CURRENT';
const tileLayer = args.tileLayer || 'tileserv.maplayer_roadworks';
const sourceLayer = args.sourceLayer || 'default';
const timezone = args.tz || 'Europe/London';
const organisationId = String(args.organisationId || 1);
const publicUser = args.publicUser || '1';
const output = args.output || 'roadworks.geojson';
const start = args.start ? formatDateForOneNetwork(args.start) : undefined;
const end = args.end ? formatDateForOneNetwork(args.end) : undefined;
const region = args.region || regionForBbox(bbox);
const tileHostRegion = { gb: 'eu2', us: 'us1', eu2: 'eu2', us1: 'us1' }[region] || region;

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});

async function main() {
  const tiles = tilesForBbox(bbox, zoom);
  const seen = new Set();
  const features = [];

  for (const tile of tiles) {
    const url = tileUrl(tile, tileHostRegion, tileLayer);
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Tile request failed ${response.status}: ${url}`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    const decoded = decodeMvt(buffer, tile, sourceLayer);
    for (const feature of decoded.features) {
      if (!intersectsBbox(feature, bbox)) continue;
      const key = feature.properties.id || `${tile.z}/${tile.x}/${tile.y}:${feature.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      features.push(feature);
    }
  }

  const collection = { type: 'FeatureCollection', features };
  fs.writeFileSync(output, `${JSON.stringify(collection, null, 2)}\n`);
  console.error(`Wrote ${features.length} features from ${tiles.length} tiles to ${output}`);
}

function tileUrl(tile, hostRegion, source) {
  const randomizer = ((tile.x + tile.y) % 8) + 1;
  const host = `${hostRegion}-prd-pg-ts${randomizer}.one.network`;
  const params = new URLSearchParams();
  if (start && end) {
    params.set('startdate', start);
    params.set('enddate', end);
    params.set('tz', timezone);
  }
  params.set('publicuser', publicUser);
  params.set('organisationid', organisationId);
  params.set('extendedfunctionid', layer.endsWith('_TRIAL') ? '15' : '14');
  params.set('ownworksflag', layer.includes('OWN_WORKS') ? '1' : '0');
  params.set('tmshowunpublished', '0');
  params.set('lang', args.lang || 'en-GB');
  if (layer.includes('ROADWORKS_FULL_GEOMETRIES')) {
    params.set('includefullgeom', 'true');
  }
  if (args.filters) params.set('filters', args.filters);
  if (args.tags) params.set('tags', args.tags);
  return `https://${host}/${source}/${tile.z}/${tile.x}/${tile.y}.pbf?${params}`;
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (!item.startsWith('--')) usage(`Unexpected argument: ${item}`);
    const eq = item.indexOf('=');
    if (eq !== -1) {
      out[toCamel(item.slice(2, eq))] = item.slice(eq + 1);
    } else {
      const key = toCamel(item.slice(2));
      out[key] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
    }
  }
  return out;
}

function toCamel(value) {
  return value.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

function usage(message) {
  if (message) console.error(message);
  console.error([
    'Usage:',
    '  node extract-roadworks.js --bbox west,south,east,north --zoom 13 --start 2026-05-05T00:00:00+01:00 --end 2026-05-19T23:59:59+01:00 --output roadworks.geojson',
    '',
    'Options:',
    '  --region gb|us|eu2|us1   Defaults from bbox.',
    '  --layer ROADWORKS_CURRENT|ROADWORKS_FULL_GEOMETRIES_LIVE',
    '  --tile-layer tileserv.maplayer_roadworks',
    '  --source-layer default    MVT source layer to decode.',
    '  --filters <encoded>       Pass through one.network layer filters if needed.',
    '  --tags tag1,tag2          Pass through tag filtering.',
  ].join('\n'));
  process.exit(message ? 1 : 0);
}

function formatDateForOneNetwork(input) {
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) {
    usage(`Invalid date: ${input}. Use an ISO string with an offset, for example 2026-05-05T00:00:00+01:00`);
  }
  const pad = (n) => String(n).padStart(2, '0');
  return [
    `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`,
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`,
  ].join(' ');
}

function regionForBbox([west, south, east, north]) {
  const intersectsGb = west < 1.790451 && east > -5.768143 && north > 49.922974 && south < 55.85685;
  return intersectsGb ? 'gb' : 'us';
}

function tilesForBbox([west, south, east, north], z) {
  const min = lonLatToTile(west, north, z);
  const max = lonLatToTile(east, south, z);
  const tiles = [];
  for (let x = min.x; x <= max.x; x += 1) {
    for (let y = min.y; y <= max.y; y += 1) {
      tiles.push({ z, x, y });
    }
  }
  return tiles;
}

function lonLatToTile(lon, lat, z) {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const rad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  return { x, y };
}

function decodeMvt(buffer, tile, layerName) {
  const vectorTile = new VectorTile(new Pbf(buffer));
  const layers = layerName === '*'
    ? Object.values(vectorTile.layers)
    : [vectorTile.layers[layerName]].filter(Boolean);
  const features = [];
  for (const layer of layers) {
    for (let i = 0; i < layer.length; i += 1) {
      const feature = layer.feature(i).toGeoJSON(tile.x, tile.y, tile.z);
      features.push(feature);
    }
  }
  return { type: 'FeatureCollection', features };
}

function intersectsBbox(feature, [west, south, east, north]) {
  let hit = false;
  visitCoords(feature.geometry && feature.geometry.coordinates, (lon, lat) => {
    if (lon >= west && lon <= east && lat >= south && lat <= north) hit = true;
  });
  return hit;
}

function visitCoords(coords, fn) {
  if (!coords || coords.length === 0) return;
  if (typeof coords[0] === 'number') {
    fn(coords[0], coords[1]);
    return;
  }
  for (const child of coords) visitCoords(child, fn);
}
