# Putting BayBoard online (cloud setup)

This takes about 20 minutes. You need two free accounts: **Supabase** (the database,
logins and photo storage) and **Netlify** (hosts the app at a web address the iPads,
iPhones and customers can reach).

## 1. Create the database (Supabase)
1. Go to https://supabase.com, sign up, and click **New project**.
   - Name: `bayboard` (anything works). Pick the region closest to the shop.
   - Save the database password somewhere safe (you won't need it day to day).
2. When the project is ready, open **SQL Editor → New query**, paste the entire contents of
   `supabase/schema.sql`, and click **Run**. It should say "Success. No rows returned".
3. **Authentication → Sign In / Providers → Email**: turn **Confirm email** off.
   (Simpler for a small shop: nobody can see shop data without the shop code anyway.
   Leave it on if you prefer; people then click a link in their email before first sign-in.)
4. **Project Settings → API** (or **API Keys**): copy the **Project URL** and the
   **anon / public** key.

## 2. Connect the app to it
Open `js/config.js` and paste the two values:
```js
export const SUPABASE_URL = 'https://xxxxxxxx.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJ...';
```
(The anon key is designed to be public. The access rules in `schema.sql` are what keep each
shop's data private.)

## 3. Publish it (Netlify)
1. Go to https://app.netlify.com/drop and sign up.
2. Drag the whole BayBoard folder onto the page. You can leave out `testdata`, `.claude`,
   `serve.ps1` and `supabase`. They aren't needed online.
3. Netlify gives you an address like `https://bayboard-1234.netlify.app`. Rename it under
   **Site configuration → Change site name**, or attach your own domain.
4. Back in Supabase: **Authentication → URL Configuration → Site URL** = that address
   (used in password-reset emails).

To publish an update later, drag the folder onto the site's **Deploys** page again.

## 4. First sign-in (manager)
1. On the manager's iPad, open the site in **Safari**, then **Share → Add to Home Screen**.
2. Open BayBoard from the home screen → **Create a login** → **Set up a new shop**.
3. Settings → **Cloud** shows the **shop code**. Give it to the techs.

*Bringing over data you already typed in on this PC:* open BayBoard on this PC
(`serve.ps1`), go to Settings → Cloud, paste the same Project URL and anon key, sign in
as the manager **before anyone else adds data**, and choose **Upload this device's data**.

## 5. Each tech
Open the site in Safari → Add to Home Screen → **Create a login** → **Join my shop** with
the shop code. If their name matches someone already on the team list, they keep that
person's job history.

## How it behaves
- Every change is saved on the device first, then sent to the cloud within a second.
  Other devices update live. The dot by "All changes synced" turns orange when offline.
  Work continues offline and uploads automatically when Wi-Fi returns.
- Photos taken on one device are downloaded by others the first time they're opened.
- **Text approval link** on an RO opens Messages with the estimate link filled in. The
  customer approves or declines each line and signs on their phone. It shows up on the RO
  instantly. Links expire after 14 days and never show your part costs.
- If two devices create an RO at the same moment, the second one gets the next number
  automatically.
- If two people edit the *same* repair order at the same moment, the last save wins for
  that RO. Different ROs never conflict.

## Costs
- Supabase free plan: 500 MB database, 1 GB photo storage. That's plenty to start.
  Free projects pause after a week with **no** use. A shop using it daily won't hit that.
  Upgrade to **Pro ($25/mo)** once you depend on it, for daily backups and no pausing.
- Netlify: free for this.
- Texting uses the shop phone's own Messages app, so there's no texting bill. Automatic
  texts from a shop number (Twilio) can come later.

## Trying it without Supabase
In Settings → Cloud on this PC, enter `fake` as the Project URL. That turns on a pretend
cloud inside the browser (two browser tabs act like two devices). It's for testing only.

## Automatic scan import (Autel / Matco, no email)
Reports go into **Scan inbox** and are filed onto the vehicle's open RO by VIN.

**Shop PC drop folder (BayBoard Scan Bridge)**
1. Copy `scan-bridge.ps1` to the shop PC (for example `C:\BayBoard\`).
2. In BayBoard: Settings → Scan tools → copy the **shop scan key**.
3. Test it once (PowerShell):
   ```powershell
   powershell -ExecutionPolicy Bypass -File C:\BayBoard\scan-bridge.ps1 -SupabaseUrl https://xxxx.supabase.co -AnonKey eyJ... -InboxKey <scan key> -Folder C:\ScanReports
   ```
   Drop a report PDF into `C:\ScanReports`. Within a few seconds it moves to `C:\ScanReports\Sent`
   and shows up in the Scan inbox.
4. To run it automatically: press Win+R, type `shell:startup`, and create a shortcut there whose target is
   the same command (add `-WindowStyle Minimized` after `powershell`).
5. Point the scan tools at `C:\ScanReports`:
   - **Autel MaxiSys / MaxiCOM:** Autel's PC printer software receives reports when you tap *Print* on the
     tablet. Set it to save PDFs into `C:\ScanReports`.
   - **Matco Maximus:** save reports to `C:\ScanReports` shared on the shop network, or copy them over USB.

**Android scan tablets:** open the BayBoard site in Chrome on the tablet → menu → *Install app*.
A report's *Share* menu then lists BayBoard, which puts the report straight into the inbox.

If a report's VIN doesn't match any vehicle, it waits in the inbox under "Needs a vehicle". Pick the vehicle
once and it's filed. Save the VIN on vehicles (VIN decode does this) to keep everything automatic.
