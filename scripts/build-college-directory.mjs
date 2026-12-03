#!/usr/bin/env node
/**
 * Builds the bundled US college directory (ADR 0002, Phase 5B) from two public files:
 *   - IPEDS Institutional Characteristics HD<year>.csv (NCES, U.S. Department of Education;
 *     public domain): https://nces.ed.gov/ipeds/datacenter/data/HD2024.zip
 *   - Hipo university-domains-list world_universities_and_domains.json (MIT License):
 *     https://github.com/Hipo/university-domains-list
 *
 * Only institutional facts are kept: name, alias, city, state, ZIP, coordinates, public or
 * private, the kind of institution (from the Carnegie classification) and web/e-mail domains.
 * People's names and phone numbers in the IPEDS file are left out.
 *
 * Usage: node scripts/build-college-directory.mjs <HD2024.csv> <world_universities_and_domains.json>
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const [csvPath, hipoPath] = process.argv.slice(2);
if (!csvPath || !hipoPath) {
  console.error('Usage: node scripts/build-college-directory.mjs <HD2024.csv> <world_universities_and_domains.json>');
  process.exit(1);
}

/** RFC 4180 CSV rows (quoted fields, doubled quotes, newlines inside quotes). */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.length > 1);
}

// The 50 states, DC and the US territories (Puerto Rico, Guam, the Virgin Islands and the Pacific islands).
const STATES = new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR GU VI AS MP FM MH PW'.split(' '));

export const normName = (s) =>
  s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[.,:;'’()/\\-]+/g, ' ')
    .replace(/^\s*the\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();

const hostOf = (web) => {
  const w = (web || '').trim().toLowerCase();
  if (!w) return '';
  try {
    return new URL(/^https?:\/\//.test(w) ? w : `https://${w}`).hostname.replace(/^www\d?\./, '');
  } catch {
    return '';
  }
};

/** Carnegie 2021 basic classification -> the kind of institution the coach and search use. */
function typeOf(level, basic) {
  if (level === 2 || (basic >= 1 && basic <= 14) || basic === 23) return 'c';
  if (basic === 15 || basic === 16) return 'r';
  return 't';
}

const csvText = fs.readFileSync(csvPath, 'utf8').replace(/^﻿/, '');
const [header, ...data] = parseCsv(csvText);
const col = Object.fromEntries(header.map((h, i) => [h.trim(), i]));
for (const need of ['UNITID', 'INSTNM', 'IALIAS', 'CITY', 'STABBR', 'ZIP', 'WEBADDR', 'LATITUDE', 'LONGITUD', 'ICLEVEL', 'CONTROL', 'DEGGRANT', 'CYACTIVE', 'C21BASIC']) {
  if (!(need in col)) throw new Error(`Missing column ${need}`);
}

const hipo = JSON.parse(fs.readFileSync(hipoPath, 'utf8')).filter((x) => x.alpha_two_code === 'US');
const hipoByName = new Map();
for (const h of hipo) {
  const key = normName(h.name || '');
  if (key) hipoByName.set(key, [...(hipoByName.get(key) ?? []), ...(h.domains ?? [])]);
}

const clean = (s) => (s || '').replace(/[\t\n\r]+/g, ' ').trim();
const out = [];
let hipoMatched = 0;
for (const r of data) {
  const get = (k) => (r[col[k]] ?? '').trim();
  const state = get('STABBR');
  if (!STATES.has(state) || get('CYACTIVE') !== '1') continue;
  const level = Number(get('ICLEVEL'));
  // District offices ("Grossmont-Cuyamaca Community College District") post the jobs of their
  // colleges: kept as places even when they grant no degrees themselves.
  const districtOffice = /\bdistrict\b/i.test(get('INSTNM')) && /\b(?:community college|college|junior college)\b/i.test(get('INSTNM'));
  if (!districtOffice && (get('DEGGRANT') !== '1' || (level !== 1 && level !== 2))) continue;
  const lat = Number(get('LATITUDE'));
  const lon = Number(get('LONGITUD'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
  const name = clean(get('INSTNM'));
  const alias = clean(get('IALIAS')).slice(0, 120);
  const domains = new Set([hostOf(get('WEBADDR'))].filter(Boolean));
  const extra = hipoByName.get(normName(name));
  if (extra) {
    hipoMatched++;
    for (const d of extra) if (d) domains.add(d.toLowerCase().replace(/^www\./, ''));
  }
  out.push([
    get('UNITID'),
    name,
    alias,
    clean(get('CITY')),
    state,
    get('ZIP').slice(0, 5),
    lat.toFixed(4),
    lon.toFixed(4),
    get('CONTROL'),
    districtOffice ? 'c' : typeOf(level, Number(get('C21BASIC'))),
    [...domains].join(','),
    // The district or system the college belongs to ("Los Angeles Community College District"),
    // when it is a district; d = the row is the district office itself.
    /\bdistrict\b/i.test(get('F1SYSNAM')) ? clean(get('F1SYSNAM')) : '',
    districtOffice ? 'd' : '',
  ]);
}
out.sort((a, b) => a[4].localeCompare(b[4]) || a[1].localeCompare(b[1]));

const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const tsv = out.map((r) => r.join('\t')).join('\n');
const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.join(here, '..', 'packages', 'shared', 'src', 'academic', 'collegeData.ts');
const source = {
  ipeds: path.basename(csvPath),
  ipedsSha256: sha(csvPath),
  hipoSha256: sha(hipoPath),
  count: out.length,
};
fs.writeFileSync(
  target,
  [
    '/* eslint-disable */',
    '/**',
    ' * US colleges and universities (ADR 0002, Phase 5B), generated by scripts/build-college-directory.mjs.',
    ' * Do not edit by hand. Sources: IPEDS Institutional Characteristics (NCES, U.S. Department of',
    ' * Education; public domain) and Hipo university-domains-list (MIT License; see',
    ' * packages/shared/THIRD_PARTY_NOTICES.md). Columns: unitid, name, alias, city, state, zip,',
    ' * latitude, longitude, control (1 public, 2 private nonprofit, 3 private for-profit), kind',
    ' * (c community college, t teaching college or university, r research university), domains,',
    ' * district (the district a college belongs to, when its system is a district), flags (d = district office).',
    ' */',
    `export const COLLEGE_DATA_SOURCE = ${JSON.stringify(source)} as const;`,
    `export const COLLEGE_TSV = ${JSON.stringify(tsv)};`,
    '',
  ].join('\n')
);
console.log(`Wrote ${out.length} institutions (${hipoMatched} with Hipo domains) to ${path.relative(process.cwd(), target)} (${Math.round(fs.statSync(target).size / 1024)} KB)`);
