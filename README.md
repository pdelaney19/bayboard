# BayBoard – auto repair shop manager

A shop management app for a 4-bay shop (3 techs + manager), built for iPhone, iPad and desktop.

## Run it on this PC
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File serve.ps1
```
Then open http://localhost:5173. No install or build step needed.

## What's in it
| Area | What it does |
|---|---|
| Job board | 4 bays, workflow columns, today's numbers, "only my jobs" for techs |
| Repair orders | Estimates → approval → work → invoice → payment; labor + parts + supplies + tax; tech time clock |
| Vehicles | Every make/model from the NHTSA database; VIN decode fills year/make/model/trim/engine |
| Labor guide | 86 common operations with typical hours; save exact times per make/model |
| Parts sourcing | Your parts stores, one-tap searches, quote comparison, markup to sell price, parts status |
| Inspections | Red/yellow/green checklist with camera photos; diagnostic reports (complaint/cause/correction, codes, tests); customer report with approve/decline |
| Leads | Pipeline, follow-up dates, close rate by source, convert to customer + estimate |
| Warranties | Auto-created on invoice; manual factory/extended warranties; expiration by date + miles; claims log; alert on the RO |
| Reports | Sales, car count, ARO, gross profit, parts margin, tech efficiency, leads by source |
| Home | Big New RO / New customer & vehicle / Schedule / Import scan buttons, quick search, today's appointments, parts due, approvals waiting |
| Customer approval | Customer approves or declines each line on the iPad and signs; phone/text approvals logged by the advisor; techs can't clock in on unapproved lines; only approved lines are invoiced |
| Scan import | Reads PDF/TXT/CSV/HTML scan-tool reports, pulls codes, module, status, VIN and mileage, then adds them to the diagnostic report (sample: `testdata/sample-autel-scan.pdf`) |
| Account price book | Import each store's price list/order history CSV; every quote is remembered; prices compared across stores when sourcing parts |
| Calendar | Day/week appointments, check-in creates the RO, ordered parts shown on their arrival day, late parts flagged |

## Cloud (shared data across devices)
See **SETUP.md**. With Supabase connected: logins per person, shop join code, live sync
across every device, offline queue, photos in cloud storage, and texted approval links
customers sign on their own phone. Without it, the app runs in single-device mode.

## Limits of this version
- In single-device mode, data lives on that device only (Settings → Download backup).
- Labor times are shop-editable estimates, not licensed OEM data.
- Parts prices are entered from the store sites (no live API yet).
- No texting or card processing yet.

## Next phases
1. **Cloud database + logins** (Supabase) so all devices share live data, plus hosting so the iPads can reach it.
2. **Texting** (Twilio): send inspection reports and estimates with approve/decline links.
3. **Payments** (Stripe Terminal / Tap to Pay on iPhone).
4. **Live account pricing**: PartsTech integration (its "punchout" lets a shop system open PartsTech with the vehicle, and returns the cart with each store's commercial account price). Requires applying to PartsTech's partner program. Plus MOTOR/ALLDATA labor times.
5. Appointments calendar, service reminders, QuickBooks export.

## Code layout
- `js/db.js`: data store (swap point for the cloud backend)
- `js/vehicles.js`: NHTSA vPIC make/model/VIN lookups
- `js/seed.js`: starter labor guide, inspection checklist, demo data
- `js/views/*`: one file per section
