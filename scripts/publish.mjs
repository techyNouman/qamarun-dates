#!/usr/bin/env node
/**
 * Turns dates.json into the signed file the Qamarun app downloads.
 *
 *   node scripts/publish.mjs            check dates.json and print the dates (no key needed)
 *   node scripts/publish.mjs --sign     also sign and write site/ (needs DATES_SIGNING_KEY)
 *
 * The GitHub Action runs it with --sign on every change to dates.json. Nothing is published
 * if the file has a mistake: the app keeps the last good file.
 */
import { createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Committees the app knows (its AuthorityId list). A typo here would silently do nothing. */
export const COMMITTEES = [
  'saudi',
  'calculation',
  'india-markazi',
  'india-kerala',
  'pakistan-central',
  'pakistan-peshawar',
  'bangladesh',
  'turkey-diyanet',
  'singapore-muis',
  'fcna',
];

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** "seen", "Seen ", "yes" → "seen"; "not seen", "not-seen", "no" → "not seen"; null stays null. */
export function outcome(value, where) {
  if (value === null || value === undefined) return null;
  const v = String(value).trim().toLowerCase().replace(/[-_]/g, ' ').replace(/\s+/g, ' ');
  if (v === 'seen' || v === 'yes' || v === 'sighted') return 'seen';
  if (v === 'not seen' || v === 'notseen' || v === 'no' || v === 'not sighted') return 'not seen';
  throw new Error(`${where}: "${value}" should be "seen" or "not seen" (or null if not announced yet)`);
}

export function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function diffDays(a, b) {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
}

function checkDate(value, where) {
  if (typeof value !== 'string' || !DATE.test(value) || addDays(value, 0) !== value) {
    throw new Error(`${where}: "${value}" should be a date like 2027-02-07`);
  }
  return value;
}

/**
 * One committee's dates. On the evening of 29 Sha'ban the committee looks for the moon:
 * seen → Ramadan starts the next day; not seen → Sha'ban completes 30 days, so a day later.
 * Eid works the same from 29 Ramadan, which is 28 days after Ramadan starts.
 */
export function resolveCommittee(entry, where) {
  if (!entry || typeof entry !== 'object') throw new Error(`${where}: missing`);
  if (entry.fixed) {
    const ramadan = checkDate(entry.fixed.ramadan, `${where}.fixed.ramadan`);
    const eid = checkDate(entry.fixed.eid, `${where}.fixed.eid`);
    const length = diffDays(eid, ramadan);
    if (length !== 29 && length !== 30) {
      throw new Error(`${where}: Eid ${eid} is ${length} days after Ramadan ${ramadan} (should be 29 or 30)`);
    }
    return { ramadan, ramadanStatus: 'fixed', eid, eidStatus: 'fixed' };
  }
  const r = entry.ramadan;
  const e = entry.eid;
  if (!r || !e) throw new Error(`${where}: needs "ramadan" and "eid" (or "fixed")`);
  const eve = checkDate(r.lookForMoonOnEvening, `${where}.ramadan.lookForMoonOnEvening`);
  const rExpected = outcome(r.expected, `${where}.ramadan.expected`);
  const eExpected = outcome(e.expected, `${where}.eid.expected`);
  if (!rExpected || !eExpected) throw new Error(`${where}: "expected" must be "seen" or "not seen"`);
  const rAnnounced = outcome(r.announced, `${where}.ramadan.announced`);
  const eAnnounced = outcome(e.announced, `${where}.eid.announced`);
  if (eAnnounced && !rAnnounced) {
    throw new Error(`${where}: Eid is announced but Ramadan is not. Fill in ramadan.announced first`);
  }
  const ramadan = addDays(eve, (rAnnounced ?? rExpected) === 'seen' ? 1 : 2);
  const eid = addDays(ramadan, (eAnnounced ?? eExpected) === 'seen' ? 29 : 30);
  return {
    ramadan,
    ramadanStatus: rAnnounced ? 'announced' : 'expected',
    eid,
    eidStatus: eAnnounced ? 'announced' : 'expected',
    // The evening the committee looks for the moon, for the app's "moon sighting tonight".
    ramadanEve: eve,
  };
}

/** Checks the whole file and works out every committee's dates. */
export function resolveDates(file) {
  const years = {};
  for (const [key, value] of Object.entries(file)) {
    if (key === 'howToUpdate') continue;
    if (!/^1[45]\d\d$/.test(key)) throw new Error(`"${key}" is not a Hijri year like 1448`);
    years[key] = {};
    for (const [id, entry] of Object.entries(value)) {
      if (!COMMITTEES.includes(id)) {
        throw new Error(`${key}.${id}: unknown committee. Use one of: ${COMMITTEES.join(', ')}`);
      }
      years[key][id] = resolveCommittee(entry, `${key}.${id}`);
    }
  }
  if (Object.keys(years).length === 0) throw new Error('No years in dates.json');
  return years;
}

/** The text the app verifies: signed bytes are exactly this string. */
export function buildPayload(years, issuedAt) {
  return JSON.stringify({ format: 1, issuedAt, years });
}

/** Ed25519 signature of the payload, as the published file carries it. */
export function signPayload(payload, privateKeyPem) {
  const key = createPrivateKey(privateKeyPem);
  const signature = sign(null, Buffer.from(payload, 'utf8'), key).toString('base64');
  // The raw 32-byte public key, base64: what the app has built in.
  const publicKey = createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32);
  return { payload, signature, publicKey: publicKey.toString('base64') };
}

const STATUS = { announced: 'Announced', expected: 'Expected', fixed: 'Calendar' };
const escape = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const pretty = (day) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** A page to check the published dates in a browser. */
export function renderPage(file, years, issuedAt) {
  const sections = Object.entries(years)
    .map(([year, committees]) => {
      const rows = Object.entries(committees)
        .map(
          ([id, d]) =>
            `<tr><td>${escape(file[year][id].name)}</td><td>${pretty(d.ramadan)}</td><td class="${d.ramadanStatus}">${STATUS[d.ramadanStatus]}</td><td>${pretty(d.eid)}</td><td class="${d.eidStatus}">${STATUS[d.eidStatus]}</td></tr>`,
        )
        .join('\n');
      return `<h2>Ramadan ${year} AH</h2>
<table><thead><tr><th>Committee</th><th>Ramadan starts</th><th></th><th>Eid al-Fitr</th><th></th></tr></thead>
<tbody>
${rows}
</tbody></table>`;
    })
    .join('\n');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Qamarun: Ramadan and Eid dates</title>
<style>
body{font-family:system-ui,sans-serif;margin:24px auto;max-width:860px;padding:0 16px;color:#1a1f1c;background:#fbf8f1}
table{border-collapse:collapse;width:100%;margin-bottom:32px}th,td{text-align:left;padding:8px;border-bottom:1px solid #ddd}
.announced{color:#0f5c4d;font-weight:600}.expected{color:#8a6d0b}.fixed{color:#5b6660}
</style></head><body>
<h1>Ramadan and Eid dates used by the Qamarun app</h1>
<p>Published ${escape(issuedAt)}. <b>Announced</b>: the committee has announced it. <b>Expected</b>: not announced yet, this is the likely date. <b>Calendar</b>: fixed by a calculated calendar.</p>
${sections}
<p>Signed data for the app: <a href="announced-dates.json">announced-dates.json</a>. How to update: see the repository README.</p>
</body></html>
`;
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const file = JSON.parse(readFileSync(join(root, 'dates.json'), 'utf8'));
  const years = resolveDates(file);
  for (const [year, committees] of Object.entries(years)) {
    console.log(`\nRamadan ${year}`);
    for (const [id, d] of Object.entries(committees)) {
      console.log(
        `  ${id.padEnd(18)} Ramadan ${d.ramadan} (${d.ramadanStatus.padEnd(9)})  Eid ${d.eid} (${d.eidStatus})`,
      );
    }
  }
  if (!process.argv.includes('--sign')) return;
  const keyPem = process.env.DATES_SIGNING_KEY;
  if (!keyPem) throw new Error('DATES_SIGNING_KEY is not set');
  const issuedAt = new Date().toISOString();
  const signed = signPayload(buildPayload(years, issuedAt), keyPem);
  const site = join(root, 'site');
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, 'announced-dates.json'), JSON.stringify(signed) + '\n');
  writeFileSync(join(site, 'index.html'), renderPage(file, years, issuedAt));
  writeFileSync(join(site, '.nojekyll'), '');
  console.log(`\nSigned with public key ${signed.publicKey}, issued ${issuedAt}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error(`\n✗ ${e.message}\n\nNothing was published. Fix dates.json and commit again.`);
    process.exit(1);
  }
}
