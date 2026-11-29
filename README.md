# I-Net

A private tool for running an insurance network and a senior job search: contacts, opportunities, firms, warm paths and a network map. It runs in the browser on a Mac and an iPhone, connects to Claude through your own API key, and keeps its data on your devices and in your own Google Drive.

This folder holds only the app's code. It contains no contacts, no notes and no keys.

## Setup, in order

Allow about 30 minutes. Steps 1 and 2 get the app running. Steps 3 and 4 switch on Claude and sync. Step 5 adds the iPhone.

### 1. Put the app on GitHub Pages (free)

1. Create an account at github.com.
2. Click **New repository**. Name it `inet`. Choose **Public** (free Pages needs a public repository; only this code is visible, never your data). Click **Create repository**.
3. On the new repository page, click **uploading an existing file**. Drag everything inside this folder (the files and the `css`, `js`, `icons` and `vendor` folders) into the page. Click **Commit changes**.
4. Go to **Settings**, then **Pages**. Under **Build and deployment**, set **Source** to "Deploy from a branch", **Branch** to `main` and folder to `/ (root)`. Click **Save**.
5. Wait a minute or two, then open `https://YOUR-USERNAME.github.io/REPOSITORY-NAME/` in Chrome.

The address is case-sensitive and must match the repository name exactly. A repository named `iNet` lives at `.../iNet/`, and `.../inet/` gives a 404.

**Updates.** Once Claude is connected to the repository, it pushes new versions directly. GitHub republishes within a minute or two, and the app picks up the new version the next time it opens or comes back to the front. Nothing to reinstall. Your data is never in the repository, so updates do not touch it.

### 2. Load your data

In the app, open **Settings**, then **Backup and import**, then **Restore from a backup file**, and choose `inet-starter-data.json`. Import spreadsheet is for CSV files, though it also recognizes a backup file and offers to restore it.

Never upload `inet-starter-data.json` or any backup file to the repository. Anything there is public.

### 3. Connect Claude

1. Go to platform.claude.com and sign in. This is the Claude Console, a separate account from the Claude app, with its own billing.
2. In **Settings**, then **Billing**, buy a small amount of credit. Set a monthly spend limit.
3. Create an API key. When asked where your code runs, choose **Somewhere else** (the other options work without a key, but not from a browser). Copy the key straight away; it is shown once. An expiry of about a year is a sensible middle ground.
4. In the app: **Settings**, **Claude connection**, paste the key, click **Test connection**.

Drafts, briefs and web scans now work. Each one is billed to the key.

### 4. Turn on Google Drive sync

This is a one-time registration so Google knows the app is allowed to ask for your Drive. Menu names in Google Cloud change from time to time; look for the nearest match.

1. Open console.cloud.google.com and create a project named "I-Net".
2. **APIs and services**, **Library**: find **Google Drive API** and click **Enable**.
3. **Google Auth Platform** (also called the OAuth consent screen): click **Get started**. App name "I-Net", your email for support and contact, audience **External**.
   - On **Branding**, fill in only the app name and the two email addresses. Leave the logo, home page, privacy policy and domains blank: a logo triggers a Google review this app cannot pass, and would not be shown anyway.
4. **Audience**: add your own Google address under **Test users**.
5. **Clients**: **Create client**, type **Web application**.
   - In the app, open **Settings**, **Where your data lives**, **Google Drive**. It shows the exact address to give Google, with a Copy button.
   - **Authorized redirect URIs**: paste that address exactly, including the final slash and the same capital letters. Example: `https://YOUR-USERNAME.github.io/REPOSITORY-NAME/`
   - **Authorized JavaScript origins**: the same address up to the domain only. Example: `https://YOUR-USERNAME.github.io`
6. Copy the **Client ID** Google shows. It is not a secret.
7. Back in the app, paste the Client ID and click **Connect Google Drive**. Approve the request. Google warns that it has not verified the app; that is expected for an app you registered yourself. Click **Advanced**, then **Go to I-Net**.

The app creates a folder named "I-Net" in your Drive with one file, `inet-data.json`. Move the folder wherever you like. The app can see only that file, nothing else in your Drive.

While the Google project is in "Testing", Google asks you to approve access again every 7 days. To stop that, go to **Audience** and click **Publish app**. No review is needed for this permission.

### 5. Put it on your iPhone

The iPhone keeps a home screen app's data separate from Safari's, so install first and set up inside the installed app.

1. Open the app's address in Safari on the iPhone. Tap **Share**, then **Add to Home Screen**.
2. Open I-Net from the home screen icon. In **Settings**, choose **Google Drive**, paste the Client ID (shown on the Mac under **Settings**, **Set up your phone**, with a Copy button) and tap **Connect Google Drive**. Your data arrives.
3. Paste your Claude API key under **Claude connection**. Or, on the Mac, tick **Share this key with my other devices** and click **Save** first; the key then travels in your data file as plain text, so keep the I-Net Drive folder and any backup files private.

### 6. Install on the Mac (optional)

In Chrome, open the app, click the three dots, then **Cast, save and share**, then **Install page as app**.

## Gmail (optional)

Logs email with your contacts on their timelines automatically, finds addresses for contacts who have none, and can have Claude summarize new threads for review in Updates. It needs Google Drive sync (same sign-in).

1. In Google Cloud, same project: **APIs and services**, **Library**, **Gmail API**, **Enable**.
2. **Google Auth Platform**, **Data access**, **Add or remove scopes**: tick `.../auth/gmail.readonly`, **Update**, **Save**. Do not submit for verification; a personal-use app does not need it.
3. In the app: **Settings**, **Gmail**, **Connect Gmail**. Approve, choosing **Advanced**, then **Go to I-Net** on the unverified app screen.

It checks when the app opens or returns to the front, at most every 3 hours, from either device. The first check looks back 120 days. Only threads with your contacts are ever read, and only those go to Claude, and only when summaries are on.

## Getting around

- **Back works everywhere.** On the phone, swipe right on a card, or from the left edge of any screen, to go back. On the Mac, use the browser's back (two-finger swipe, Cmd+[ ) or the back arrow on a card.
- **Cards stack.** Open someone, then someone in their Connections, and each card slides in on top. Back peels them off in order; the X closes them all.
- **The map.** Tap or click a person to open their card. On a wide screen it opens beside the map, which stays live; on the phone it slides over it. Press and hold (phone) or double-click (Mac) to focus the map on someone. Filters and the Key are behind buttons on the phone.
- **Find.** Cmd+K or / on the Mac, the round search button on the phone. Shows the people you opened recently.
- **Phone extras.** Tap the tab you are on to close cards or jump to the top. Pull down at the top of a screen to sync (and check Gmail).

## Known and Prospects

Every contact is either **Known** (they would recognize you) or a **Prospect** (not in touch yet). Contacts opens on Known. Use **Select** and drag down the check boxes to mark several at once. A reply, meeting or call turns a prospect into known automatically.

## Exec Moves Radar

Turn it on in **Settings** or **Prospects**. Every Monday from 6am, the first time either device opens, Claude scans the trade press for executive moves that match your targeting rules (editable in Settings) and lines them up in **Prospects** with a brief and a draft note. Drag down the check boxes to select, then **Add** or **Dismiss**; tap a person to read the brief or review and edit before adding. People already in I-Net come in as an update on their record instead. Uses the "Weekly radar" model (Opus by default) and about 15 web searches a run.

## Spend

**Settings**, **Spend**: estimated Claude cost this month across both devices, by feature, model, device and day, with a month picker and a projection to month end. Set a monthly budget to get a banner when you pass it. Estimates use list prices (in `js/core/config.js`); the Claude Console has the real bill and the hard spend limit.

## Change log

**Settings**, **Change log**: every change on this device, field by field, with who made it (you, Gmail, the radar, a web scan, or your other device through sync). Searchable and exportable.

## Adding people from LinkedIn

- **One person.** Add contact, paste the profile link, click Open profile, select the whole page and copy it (Cmd+A, then Cmd+C), and paste it into the box. The form fills in for you to check. No Claude needed. LinkedIn does not let any outside tool read a profile from the link alone, so the copy is the one manual step.
- **All your connections.** On LinkedIn: Settings, Data privacy, Get a copy of your data, Connections. LinkedIn emails you `Connections.csv`. In the app: Import spreadsheet, choose that file, and narrow it with the "Only bring in rows that mention" box.

## Where things are stored

| What | Where | Synced |
|---|---|---|
| Contacts, opportunities, firm profiles, notes, links, updates, your profile, voice rules and scoring weights | In the browser on each device, plus your chosen home | Yes |
| Claude API key | In the browser on each device | Only if you switch on key sharing |
| Google sign-in, screen lock | In the browser on each device | No |

Three choices for the home: this device only, Google Drive, or a file on the computer (Chrome or Edge on a Mac or PC). Two devices can edit at the same time: each record keeps the newer change.

## For whoever edits the code

Release rule: bump `NW.VERSION` in `js/main.js` and `version` in `version.json` together, and bump `CACHE` in `sw.js`. The app compares itself with `version.json` to notice a new version.

- `js/core/config.js`: every tunable list (segments, stages, tiers, seniority rules, known organizations)
- `js/core/store.js`: data, saving and merge. `js/core/homes.js`: Google Drive and local file
- `js/core/ai.js`: the Claude API calls. `js/core/device.js`: per-device settings
- `js/logic/`: seniority, relationship health, graph and paths, firms, opportunity scoring, import, LinkedIn text reader
- `js/features/`: drafts, logging, web scan, forms, profile drawer, screen lock
- `js/views/`: one file per screen (This week, Opportunities, Contacts, Firms, Map, Warm paths, Updates, Settings)
- `vendor/d3.min.js`: D3 7.9.0 (ISC license, see `vendor/d3-LICENSE.txt`)
