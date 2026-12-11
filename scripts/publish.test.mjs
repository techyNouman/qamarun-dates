import assert from 'node:assert/strict';
import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  addDays,
  buildPayload,
  outcome,
  renderPage,
  resolveCommittee,
  resolveDates,
  signPayload,
} from './publish.mjs';

const sighting = (r, e) => ({
  name: 'Test committee',
  ramadan: { lookForMoonOnEvening: '2027-02-07', expected: 'not seen', announced: r },
  eid: { expected: 'seen', announced: e },
});

test('the real dates.json is valid', () => {
  const years = resolveDates(JSON.parse(readFileSync(new URL('../dates.json', import.meta.url))));
  assert.deepEqual(years['1448']['pakistan-central'], {
    ramadan: '2027-02-09',
    ramadanStatus: 'expected',
    eid: '2027-03-10',
    eidStatus: 'expected',
    ramadanEve: '2027-02-07',
  });
  assert.equal(years['1448']['turkey-diyanet'].ramadanEve, undefined);
  for (const year of Object.values(years)) {
    for (const d of Object.values(year)) {
      const length = (Date.parse(d.eid) - Date.parse(d.ramadan)) / 86_400_000;
      assert.ok(length === 29 || length === 30, `${d.ramadan} to ${d.eid}`);
    }
  }
});

test('seen starts Ramadan the next day; not seen a day later', () => {
  assert.equal(resolveCommittee(sighting('seen', null), 'x').ramadan, '2027-02-08');
  assert.equal(resolveCommittee(sighting('not seen', null), 'x').ramadan, '2027-02-09');
  // Not announced: the expected outcome
  assert.equal(resolveCommittee(sighting(null, null), 'x').ramadan, '2027-02-09');
});

test('Eid follows from the Ramadan start: 29 or 30 days', () => {
  // Ramadan 8 Feb; 29 Ramadan is the evening of 8 Mar
  assert.equal(resolveCommittee(sighting('seen', 'seen'), 'x').eid, '2027-03-09');
  assert.equal(resolveCommittee(sighting('seen', 'not seen'), 'x').eid, '2027-03-10');
  // A later Ramadan moves the expected Eid with it
  assert.equal(resolveCommittee(sighting('not seen', null), 'x').eid, '2027-03-10');
});

test('reports what is announced and what is expected', () => {
  assert.deepEqual(resolveCommittee(sighting('seen', null), 'x'), {
    ramadan: '2027-02-08',
    ramadanStatus: 'announced',
    eid: '2027-03-09',
    eidStatus: 'expected',
    ramadanEve: '2027-02-07',
  });
});

test('accepts loose spellings of seen / not seen', () => {
  for (const v of ['seen', 'Seen', ' SEEN ', 'yes', 'sighted']) assert.equal(outcome(v, 'x'), 'seen');
  for (const v of ['not seen', 'Not Seen', 'not-seen', 'not_seen', 'notseen', 'no', 'not  seen'])
    assert.equal(outcome(v, 'x'), 'not seen');
  assert.equal(outcome(null, 'x'), null);
});

test('refuses mistakes, with a message that says where', () => {
  assert.throws(() => outcome('maybe', '1448.saudi.ramadan.announced'), /1448\.saudi.*"maybe"/);
  assert.throws(() => resolveCommittee(sighting(null, 'seen'), 'x'), /Ramadan is not/);
  assert.throws(
    () => resolveCommittee({ ...sighting(null, null), ramadan: { lookForMoonOnEvening: '2027-02-30', expected: 'seen' } }, 'x'),
    /2027-02-30/,
  );
  assert.throws(() => resolveCommittee({ name: 'x', fixed: { ramadan: '2027-02-08', eid: '2027-03-20' } }, 'x'), /40 days/);
  assert.throws(() => resolveDates({ 1448: { 'pakistan-centrl': sighting(null, null) } }), /unknown committee/);
  assert.throws(() => resolveDates({ 2027: {} }), /not a Hijri year/);
  assert.throws(() => resolveDates({ howToUpdate: '' }), /No years/);
  assert.throws(() => resolveCommittee({ name: 'x' }, 'x'), /needs "ramadan" and "eid"/);
});

test('signs the exact payload text with Ed25519', () => {
  const { privateKey } = generateKeyPairSync('ed25519');
  const pem = privateKey.export({ format: 'pem', type: 'pkcs8' });
  const payload = buildPayload({ 1448: {} }, '2026-12-11T00:00:00.000Z');
  const signed = signPayload(payload, pem);
  assert.equal(signed.payload, payload);
  const pub = createPublicKey(privateKey);
  assert.ok(verify(null, Buffer.from(payload), pub, Buffer.from(signed.signature, 'base64')));
  assert.ok(!verify(null, Buffer.from(payload.replace('1448', '1449')), pub, Buffer.from(signed.signature, 'base64')));
  assert.equal(Buffer.from(signed.publicKey, 'base64').length, 32);
});

test('the page shows every committee and escapes names', () => {
  const file = { 1448: { saudi: { name: 'Saudi <Arabia>' } } };
  const years = { 1448: { saudi: { ramadan: '2027-02-08', ramadanStatus: 'announced', eid: '2027-03-10', eidStatus: 'expected' } } };
  const html = renderPage(file, years, 'now');
  assert.match(html, /Saudi &lt;Arabia&gt;/);
  assert.match(html, /Mon, 8 Feb 2027/);
  assert.match(html, /Announced/);
});

test('date arithmetic crosses months and leap years', () => {
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2027-02-28', 1), '2027-03-01');
  assert.equal(addDays('2027-12-31', 1), '2028-01-01');
});
