# Quiz!t — free live quizzes & polls from any file

A free, ad-supported website where anyone can run live quizzes and polls.

- **Any file → quiz in seconds**: drop in MCQs as a PDF (text or scanned), a phone photo, a screenshot (Ctrl+V), Word (.docx/.odt), PowerPoint (.pptx/.odp), Excel/CSV (.xlsx/.ods/.csv), HTML, RTF, JSON or plain text — several files at once. Questions, options, answers and explanations become editable question tabs instantly. Images and scanned pages are read with OCR (English and Hindi). Everything is read in the browser; files are never uploaded.
- **Leaderboards everywhere**: after each question, a live host-only panel during questions, a "See leaderboard" button on participants' phones, a final podium, and every session's final leaderboard saved permanently under **Past results** on the dashboard (with CSV download).
- **Build your own**: 6 question types — single choice, multiple correct, true/false, poll, type-the-answer, word cloud. Timers, points, speed bonus, shuffling, images, explanations, colour themes.
- **Google sign-in for hosts only**. Participants join with a link/code/QR and just their name.
- **One link per session**: each live session gets its own code; it stops working when the session ends.
- **Host controls everything**: questions appear on every screen only when the host starts them; reveal, leaderboard, next, kick players, lock joining, end session, download results as CSV.
- **Presentation mode** for projectors: shows only the question and its options (no answer counts, no answer key until you reveal it, no controls). Present on the same screen, or open a separate projector window for a second display. Works with presentation clickers (→, PageDown, Space).
- **Public quiz library**: hosts can make a quiz public. Public quizzes appear on the home page and the **Explore** page (search, subjects, most played / newest). Anyone can practise one on their own with instant feedback, or copy it into their account to edit and host live. Visitors can report quizzes; reported ones are hidden for review.
- **Feedback straight to the owner**: a feedback form on the home page, in every footer and on the final quiz screen. Messages land in a private inbox (`/admin/feedback`) and, optionally, in your email.
- **Small ads only in the side rail and page bottom** (300×250 and 468×60 / 320×50), never between or over questions and never on the projector. On participant phones the bottom ad hides while a question is open, to prevent accidental clicks.

The site is called **Quiz!t** (the "!" is an upside-down "i"; the loader flips it back and forth). Change `APP_NAME` in `.env` to rename it.

## Run it on your computer

Needs [Node.js](https://nodejs.org) 20 or newer.

```powershell
npm install
npm start
```

Open http://localhost:3000. Without a Google Client ID, the home page shows a **test sign-in** so you can try everything. To be a participant, open the join link in another browser or on your phone (same Wi-Fi: use your computer's IP instead of `localhost`, and set `PUBLIC_URL` accordingly).

Run the question-reader tests: `npm run test:parser`

Sample files of every type are in `samples/`. Recreate them with `python scripts/make-samples.py` (needs `pip install python-docx python-pptx openpyxl pillow reportlab`).

Old binary Office files (.doc, .ppt, .xls) can't be read in the browser — users are asked to save them as .docx/.pptx/.xlsx or PDF. OCR works best on sharp, straight, well-lit photos; recognised text may contain small typos, so the editor marks imported questions that need a check.

## Set up Google sign-in

1. Go to https://console.cloud.google.com → create a project.
2. **APIs & Services → OAuth consent screen**: choose *External*, fill in app name, support email, and add links to `/privacy` and `/terms` on your site. Publish the app.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID → Web application**.
4. Under **Authorized JavaScript origins** add your site, e.g. `https://yourdomain.com` (and `http://localhost:3000` for testing).
5. Copy the Client ID into `.env` as `GOOGLE_CLIENT_ID`.

## Set up Google AdSense

1. Put the site online on your own domain first (AdSense needs a real site with content, privacy policy and terms — included).
2. Apply at https://adsense.google.com and add your site.
3. Turn **Auto ads off**, then create two **Display ad units** with **Fixed** size: 300×250 (side) and 468×60 (bottom; phones automatically get 320×50).
4. Fill `ADSENSE_CLIENT` (ca-pub-…), `ADSENSE_SLOT_SIDE`, `ADSENSE_SLOT_BOTTOM`, `ADSENSE_SLOT_CONTENT` in `.env`. The server automatically serves `/ads.txt`.
5. In AdSense, turn on the Google-certified consent message (Privacy & messaging) for EU/UK visitors.
6. Edit the contact email in `public/privacy.html` and `public/terms.html`.

## Put it online

**Step-by-step guide for your own server and domain, ad setup and a revenue estimate: [DEPLOY.md](DEPLOY.md).** Ready-made server files are in `deploy/`.

It's a normal Node.js app (`npm start`) that needs WebSockets. Set these environment variables on the host: `NODE_ENV=production`, `PUBLIC_URL`, `SESSION_SECRET`, `GOOGLE_CLIENT_ID`, and the AdSense ones.

**Important:** quizzes are saved in `data/db.json`. Your host must keep that folder between restarts (a "persistent disk/volume"), or quizzes will disappear. Set `DATA_DIR` to the disk's path.

Recommended: a small Ubuntu VPS with `deploy/setup-ubuntu.sh` (Nginx + HTTPS + systemd + nightly backups). Render also works, including its free plan: `render.yaml` holds the settings, and `DATABASE_URL` points to a Postgres database (for example Neon's free plan), because Render wipes local files. Neither takes any share of ad revenue.

## Lecture mode

`Start lecture.cmd` (Windows) runs the site from a laptop and gives students a temporary link. It needs [cloudflared](https://github.com/cloudflare/cloudflared) for a full class. Students' link reaches only the join and play pages.

## How big can it get?

Live sessions run in one server's memory. A small server comfortably handles dozens of simultaneous sessions with a few hundred players each. For much larger scale you'd move quizzes to a real database and add a Socket.IO Redis adapter for multiple servers.

## Project layout

```
server/index.js      routes, pages, config
server/auth.js       Google sign-in + signed cookies
server/live.js       live sessions (Socket.IO): phases, timers, scoring, CSV export
server/store.js      JSON-file storage for users & quizzes
server/validate.js   cleans quiz data
public/js/mcq-parser.js   text/tables → questions (the import's brain)
public/js/file-readers.js reads PDF, images (OCR), Word, PowerPoint, Excel, CSV, HTML, RTF…
public/js/import-dialog.js the "Import questions from any file" dialog
public/js/editor.js       quiz editor with question tabs
public/js/host.js         host control screen + presentation/projector view
public/css/style.css      the whole design (Inter font, tokens, components, motion)
deploy/                   server setup, service, Nginx, backup and update scripts
public/js/play.js         participant screen
scripts/test-parser.mjs   parser tests
```

## License

Copyright (c) 2026. All rights reserved. The code is public for viewing only; see [LICENSE](LICENSE).
