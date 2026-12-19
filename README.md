# SalonDesk

A digital khata for small Indian salons and parlours: daily entries, udhaar, hisaab, staff share, stock and WhatsApp messages. Works offline, installs on the phone, and speaks Hindi, Bhojpuri, Marathi and English.

```
npm install
npm run dev      # local development
npm test         # money, voice, backup and language checks
npm run build    # type-check and build into dist/
```

| File | What is in it |
| --- | --- |
| `src/core.ts` | Every money rule, voice reading, backup format. No UI. |
| `src/i18n.ts` | Every line of text, in four languages. |
| `src/store.ts` | Saving on the phone (IndexedDB), screens and the Back button, owner PIN. |
| `src/screens.tsx`, `src/main.tsx` | Pages and pop-up sheets. |
| `src/icons.tsx` | The service pictures. |

## Not built yet

- Login and cloud backup. The khata is stored only on the phone, with a manual backup file. Each record already has an id, a change time and a struck-out mark, so phones can be merged later.
- Taking the Rs 399 subscription. The app shows the 30 free days but does not lock or charge.
- Bhojpuri and Marathi text need checking by native speakers.
