# SalonDesk

A digital khata for small Indian salons and parlours: daily entries, udhaar, hisaab, staff share, stock and WhatsApp messages. Works offline, installs on the phone, and speaks Hindi, Bhojpuri, Marathi and English.

```
npm install
npm run dev      # local development
npm test         # money, voice, backup and language checks
npm run build    # type-check and build into dist/
npm run migrate  # update the online database's tables
npm run deploy   # test, build and publish to Cloudflare
```

Live at https://salondesk.ibrahimkapasi999.workers.dev (Cloudflare Workers with a D1 database, free plan). Publishing is done with `npm run deploy`, not by pushing to GitHub. The old Vercel site stays on its last version: `ignoreCommand` in `vercel.json` stops pushes from updating it, because sign-in only works on Cloudflare.

| File | What is in it |
| --- | --- |
| `src/core.ts` | Every money rule, voice reading, backup format. No UI. |
| `src/i18n.ts` | Every line of text, in four languages. |
| `src/store.ts` | Saving on the phone (IndexedDB), screens and the Back button, owner PIN. |
| `src/screens.tsx`, `src/main.tsx` | Pages and pop-up sheets. |
| `src/icons.tsx` | The service pictures. |
| `src/cloud.ts` | Google sign-in and keeping every phone of a salon up to date. |
| `src/desk.tsx` | What a staff phone or the counter phone shows. |
| `src/check.tsx` | For the owner: connecting staff phones, approvals, closing the day. |
| `src/wire.ts` | What the phone and the server say to each other. |
| `worker/index.ts` | The server: sign-in, one khata per salon, and what a staff phone may do. |
| `migrations/` | The online database's tables. |

## How salons are kept apart

All salons share one database and every record carries its salon's number. The server takes that number from the signed-in session, never from the request, and `worker/index.test.ts` tries to get around it.

The phone saves first and works without internet. Changed records wait in a queue on the phone until the server has them. If two phones change the same record, the later change wins.

To try sign-in locally, put `GOOGLE_CLIENT_ID`, `AUTH_URL` and `CERTS_URL` in `.dev.vars`, pointing at a stand-in for Google.

## Staff phones

The owner connects a phone from More → Staff by showing a QR. It works once, for 30 minutes. There are two kinds: a person's own phone, where the name is fixed, and a counter phone kept in the shop, where people tap their name.

- A staff phone has its own key, which opens only `/api/work` and `/api/logout`. The server sends it the salon's name, UPI ID, rates and names, plus that person's own recent entries. It never sends sales, expenses, dues, other people's work or customers' full numbers.
- A staff phone sends only what was done and how it was paid. The server adds the rates, the phone, the time and, on a person's own phone, their name.
- It can't change or delete anything. Staff can ask the owner to strike out an entry.
- Udhaar from a staff phone counts only once the owner says yes.
- Commission counts only from entries the owner has checked by closing the day.
- The optional counter PIN only stops casual misuse, because the counter phone holds its fingerprint so that it also works offline.
- Run `npm run migrate` before a deploy that adds tables.

## Not built yet

- Notifications. The owner sees requests from staff when the app is open.
- Taking the Rs 399 subscription. The app shows the 30 free days but does not lock or charge.
- Bhojpuri and Marathi text need checking by native speakers.
