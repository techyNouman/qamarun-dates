# Qamarun: Ramadan and Eid dates

The Qamarun app reads this file to know when Ramadan and Eid start for each moon-sighting committee.
You only update it on the evenings committees announce. Everything else is automatic.

- **See the dates the app is using:** https://techynouman.github.io/qamarun-dates/
- **The file you edit:** [`dates.json`](dates.json)

## How it works

Each committee looks for the new moon on the evening of the 29th of the month.

- Moon **seen**: the new month starts the next day.
- Moon **not seen**: the month completes 30 days, so the new month starts a day later.

`dates.json` already holds the likely outcome for every committee (`"expected"`), worked out from
the moon's age and height at sunset, so the app shows sensible dates before anything is announced.
When a committee announces, you record what it said in `"announced"`. The dates follow from that:
you never type a date on the night.

After every change, a GitHub Action checks the file, signs it (so the app can tell it is really
from you) and publishes it within about 2 minutes. Phones pick it up the next time the app opens,
or within 15 minutes if it is open. If the file has a mistake, nothing is published, GitHub emails
you, and the app keeps the last good dates.

## When to update

| When (evening, after sunset) | What is announced | Committees |
| --- | --- | --- |
| **Sun 7 Feb 2027** | Ramadan 1448: does it start Mon 8 Feb or Tue 9 Feb? | Saudi Arabia, Pakistan (central and Peshawar), India, Kerala, Bangladesh |
| **Mon 8 Mar 2027** | Eid: Tue 9 Mar or Wed 10 Mar? | Committees that started Ramadan on 8 Feb |
| **Tue 9 Mar 2027** | Eid: Wed 10 Mar or Thu 11 Mar? | Committees that started Ramadan on 9 Feb |
| **Thu 27 Jan 2028** | Ramadan 1449 | Same committees |
| 29 Ramadan 1449 (25 or 26 Feb 2028) | Eid | Same committees |

The Eid evening is always 28 days after that committee's Ramadan started (that is the 29th of
Ramadan). The page above shows each committee's dates, so you can see which evening applies.

Turkey (Diyanet), Singapore (MUIS), North America (FCNA) and "Astronomical calculation" use
calculated calendars (`"fixed"` dates). Leave them alone unless the authority publishes a
different date.

Announcements come from each committee, usually 1 to 4 hours after sunset, through national TV
and news: the Saudi Supreme Court (Saudi Press Agency), Pakistan's Central Ruet-e-Hilal Committee
(PTV), the Peshawar committee at Masjid Qasim Ali Khan, India's Markazi Chand Committee and city
Ruet-e-Hilal committees, the Qazis of Kerala, and Bangladesh's National Moon Sighting Committee
(Islamic Foundation).

## How to update (phone or computer)

1. Open [`dates.json`](dates.json) on github.com or in the GitHub app, signed in as yourself.
2. Tap the **pencil** (Edit). In the GitHub phone app: **…** then **Edit file**, or open the file in a
   browser.
3. Find the year (`"1448"`), then the committee, then `"ramadan"` (or `"eid"`).
4. Change `"announced": null` to `"announced": "seen"` or `"announced": "not seen"`. Keep the
   quotes and the comma exactly as they are.
5. Tap **Commit changes**. The message can be anything, for example "Pakistan: Ramadan moon not seen".
6. After about 2 minutes, open https://techynouman.github.io/qamarun-dates/ and check the committee
   now says **Announced** with the right date.

Example: Pakistan's committee says the moon was not seen on 7 Feb 2027.

```diff
     "pakistan-central": {
       "name": "Pakistan: Central Ruet-e-Hilal Committee",
       "ramadan": {
         "lookForMoonOnEvening": "2027-02-07",
         "expected": "not seen",
         "why": "Moon 21 hours old at sunset in Karachi: rarely sighted",
-        "announced": null
+        "announced": "not seen"
       },
```

Ramadan for Pakistan is then confirmed as Tue 9 Feb, and its Eid evening becomes 9 Mar.

You can update several committees in one commit. Record Ramadan before Eid: the check refuses an
Eid announcement for a committee whose Ramadan is still `null`.

### Special cases

- **A committee meets on a different evening** (its month started a day earlier or later than
  expected): change that committee's `"lookForMoonOnEvening"` to the evening it actually meets,
  as a date like `2027-02-08`, then record the result as usual.
- **You made a mistake:** edit the file again and commit. The newest version always wins.
- **The check failed** (GitHub emails you; the **Actions** tab shows a red cross): open the failed
  run. The last lines say what is wrong, for example
  `1448.saudi.ramadan.announced: "sen" should be "seen" or "not seen"`. Fix it and commit again.
- **Nobody announced yet:** leave `null`. The app shows the expected date and says it is expected.

## Next year

Each year needs its own block (`"1448"`, `"1449"`, …). 1448 (2027) and 1449 (2028) are ready.
For 1450 (2029), copy the 1449 block, change the key to `"1450"`, set each
`"lookForMoonOnEvening"` to the evening of 29 Sha'ban 1450 and update the expected outcomes and
the fixed calendars. This needs the moon's position for that year; ask for it to be worked out
the same way.

## Security

- The file is public so the app can download it without logging in. Only you (and people you add
  as collaborators) can change it.
- The app only accepts the file with a valid signature from the key stored in this repository's
  **Settings → Secrets → Actions → `DATES_SIGNING_KEY`**. Nobody can read that secret, including
  you. Never paste it anywhere.
- If you think the key was exposed, a new key pair has to be generated and the new public key
  shipped in an app update.
- Public key built into the app (Ed25519, base64): `KQoTr0dEpvonu7nuaYeG2/FoPjvr5Ym6HZps7JocWK0=`

## For developers

- `node scripts/publish.mjs` checks `dates.json` and prints every committee's dates.
- `node --test scripts/publish.test.mjs` runs the tests.
- The published file is `{ "payload": "<JSON text>", "signature": "<base64 Ed25519>", "publicKey": … }`.
  The app verifies the signature over the exact payload text with its built-in public key, and
  ignores a file older than the one it already has (`issuedAt`).
