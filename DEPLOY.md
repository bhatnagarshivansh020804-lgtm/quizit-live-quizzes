# Putting Quiz!t online on your own server

This guide puts the site on a server **you** control, on **your own domain**, with ads paid straight into **your** Google AdSense account.

> **Where the ad money goes.** AdSense always pays the account whose publisher ID (`ca-pub-…`) is in the page, whoever hosts the files. Hosting companies (Render, Railway, a VPS provider, …) only charge for the server; none of them take a share of your ad revenue. Running your own server is still worth it: it costs little, you keep full control of the data, and nothing sleeps or gets wiped.
>
> You cannot avoid every outside company. You need a **domain** (from a registrar) and a **computer that is always on with a public address** (a rented VPS, or your own PC). The steps below use a rented VPS, which is the reliable choice.

---

## What you need (about ₹600–1,200 a month in total)

| Item | Typical cost | Notes |
|---|---|---|
| Domain name, e.g. `quizloop.in` | ₹700–1,200 / year | Any registrar. Pick a short name you own outright. |
| VPS with Ubuntu 24.04, 1–2 GB RAM, 1 vCPU | about US$5–12 / month | Any provider (Hetzner, DigitalOcean, Vultr, Linode, AWS Lightsail, Oracle Cloud's free tier, …). Choose a region near your users (Mumbai or Singapore for India). |
| HTTPS certificate | free | Let's Encrypt, set up automatically by the script. |
| Google sign-in and AdSense | free | |

A 2 GB server comfortably handles dozens of simultaneous sessions with a few hundred participants each.

Running it from your own PC at home is possible but not recommended: it must stay on 24/7, many Indian home connections sit behind carrier-grade NAT (no reachable public IP), and power or Wi-Fi cuts take the site down mid-quiz.

---

## Step 1. Buy the domain and the server

1. Buy the domain.
2. Create the VPS: **Ubuntu 24.04 LTS**, 2 GB RAM, add your SSH key (or note the root password). Copy its **public IPv4 address**.
3. In the registrar's DNS settings add:
   - `A` record, name `@`, value = the server IP
   - `A` record, name `www`, value = the server IP
   DNS changes usually take a few minutes, sometimes up to a few hours.

## Step 2. Set up Google sign-in for your domain

1. https://console.cloud.google.com → create a project.
2. **APIs & Services → OAuth consent screen**: External; app name; support email; app home page `https://yourdomain`; privacy policy `https://yourdomain/privacy`; terms `https://yourdomain/terms`. Scopes: only the defaults (email, profile, openid). Click **Publish app**.
3. **Credentials → Create credentials → OAuth client ID → Web application**. Authorized JavaScript origins: `https://yourdomain` (and `http://localhost:3000` for testing on your PC).
4. Copy the **Client ID**.

## Step 3. Log in to the server

```powershell
ssh root@YOUR_SERVER_IP
```

## Step 4. Download the code and run the setup script (on the server)

```bash
apt-get update && apt-get install -y git
git clone https://github.com/bhatnagarshivansh020804-lgtm/quizit-live-quizzes.git /root/quizit
sudo bash /root/quizit/deploy/setup-ubuntu.sh yourdomain.com you@example.com
```

It installs Node.js 22, Nginx, Certbot and a firewall, creates a locked-down `quizloop` user, starts the app as a service that restarts by itself, gets the HTTPS certificate and schedules a nightly backup. It also generates `SESSION_SECRET` and sets `PUBLIC_URL` for you.

Now add your Google Client ID:

```bash
nano /opt/quizloop/app/.env      # set GOOGLE_CLIENT_ID=... and ADMIN_EMAILS=your@gmail.com
systemctl restart quizloop
```

Open `https://yourdomain.com`. You should see the home page with the Google button. Sign in, make a quiz, go live, and join from your phone to check everything.

### Feedback: where messages go

Messages from the feedback form (bottom of the home page, the **Feedback** link in every footer, and the final screen of a live quiz) are saved on your server. Sign in with the Google account listed in `ADMIN_EMAILS` and open **Inbox** in the top bar (`/admin/feedback`) to read, mark and delete them.

To also get each message in your Gmail, create a Gmail **App Password** (Google Account → Security → 2-Step Verification → App passwords; 2-Step Verification must be on), then add to `/opt/quizloop/app/.env` and restart:

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=your-gmail-address@gmail.com
SMTP_PASS=the-16-letter-app-password
FEEDBACK_TO=your-gmail-address@gmail.com
```

Replying to the email replies to the sender if they left their address. The app password only lets the server send mail; never put your normal Gmail password here.

Useful commands:

```bash
journalctl -u quizloop -f            # live logs
systemctl status quizloop            # is it running?
ls /opt/quizloop/backups             # nightly backups
```

## Step 5. Before you apply for AdSense

- Read `public/privacy.html` and `public/terms.html` once (the contact email is already filled in). They describe what the app stores; adjust them to your situation.
- Make sure the site has been online and working for a few days. AdSense reviews sites with too little public content as "low value". The home page has real content; adding a few public help pages (for example "How to turn a PDF into a quiz", "Running a quiz on a projector") improves your chances.

## Step 6. Set up AdSense

1. Sign up at https://adsense.google.com with the Google account that should receive the money. Add your site and paste the verification snippet if asked. (The site already serves `/ads.txt` once `ADSENSE_CLIENT` is set.)
2. Wait for approval (days to a few weeks).
3. **Turn Auto ads OFF** for your site (Ads → By site → edit). Auto ads would insert anchor and full-screen "vignette" ads anywhere, including between questions. This app places ads only in its own slots.
4. Create three **Display ads** (choose **Responsive**; the app sets the exact size itself from the space available):
   - **Side**: 300 × 600 on taller screens, else 300 × 250. Only on wide screens, never on phones.
   - **Bottom**: 728 × 90 on wide screens, 468 × 60 on tablets, 320 × 100 on phones.
   - **Content**: 336 × 280 (300 × 250 on small phones). Placed between sections of browsing pages: the home page, Explore (between quiz cards), the dashboard, and the score screens after a quiz ends. Never inside a question, next to answer buttons, or on the projector.
5. Put the IDs in `/opt/quizloop/app/.env`, then `systemctl restart quizloop`:
   ```
   ADSENSE_CLIENT=ca-pub-1234567890123456
   ADSENSE_SLOT_SIDE=1111111111
   ADSENSE_SLOT_BOTTOM=2222222222
   ADSENSE_SLOT_CONTENT=3333333333
   ```
6. **Privacy & messaging → European regulations message**: create and publish Google's consent message. It is required for visitors from the EEA, UK and Switzerland.
7. **Payments**: add your bank account and tax details. Google mails a PIN to your address once you reach the verification threshold. Payment is sent monthly once your balance passes the payment threshold (about US$100 or the local-currency equivalent; check the current figure for your country in AdSense).

### Keep ads clean: no adult, betting or misleading ads

In AdSense go to **Brand safety → Content → Blocking controls → All sites**:

- **Sexually explicit ads are never shown by AdSense** (they are banned by Google's ad policies), so there is nothing to switch off for that.
- Under **Sensitive categories** (and **Restricted categories**, if your account shows that tab), block:
  - Gambling & betting
  - Dating
  - Sexual & reproductive health
  - Get rich quick
  - Weight loss
  - Drugs & supplements
  - Cosmetic procedures & body modification
  - Astrology & esoteric
  - Category names can change slightly over time; block anything close to these.
- Use **Ad review center** to look at ads that actually appeared on your site and block single ads or whole advertisers you don't like.
- Leave all other categories on. Every blocked category means fewer advertisers bidding, which lowers earnings a little.

If many of your users are school children under 13, tell AdSense your content is child-directed (Settings → Privacy) so only non-personalised ads are shown. These earn less, but it is the legally safe choice.

### How the app keeps ads from getting in the way

- Ads appear only in two small slots: the side strip on wide screens, and a short banner at the page bottom.
- Nothing is ever placed over, between or inside questions.
- On participant phones the bottom banner hides while a question is open, so nobody taps an ad by accident. Accidental clicks are also an AdSense policy problem.
- The projector and presentation views never show ads.

---

## Publishing updates later

Make your changes on the PC, test them with `npm start`, then push them to GitHub:

```powershell
git add -A; git commit -m "Describe what changed"; git push
```

Then log in to the server and run the update script. It downloads the new code from GitHub:

```bash
sudo bash /root/quizit/deploy/update.sh
```

`update.sh` backs up the data first, keeps your `.env` and data, and restarts the app. A restart ends sessions that are live at that moment, so update between events.

## Backups

Quizzes, accounts and saved results live in `/opt/quizloop/data`. The server keeps 14 nightly copies in `/opt/quizloop/backups`, but a server can fail as a whole, so download one now and then:

```powershell
scp root@YOUR_SERVER_IP:/opt/quizloop/backups/* .\backups\
```

## Security checklist

- Log in with an SSH key and disable password login (`PasswordAuthentication no` in `/etc/ssh/sshd_config`), or at least use a long password.
- Run `apt update && apt upgrade` monthly (or enable `unattended-upgrades`).
- Never share `.env`. It holds the secret that signs logins.
- The firewall allows only SSH, HTTP and HTTPS. The app itself listens only on the server's own address behind Nginx.

---

# How much could the ads earn?

These are rough estimates, not promises. AdSense income depends on where your visitors are, the time of year, how many use ad blockers, and which advertisers bid.

## How this site earns

AdSense pays mostly per **page view** (impressions) and a little per **click**. The usual measure is **page RPM**: earnings per 1,000 page views.

This app is a single live page. A participant who stays 40 minutes in a quiz counts as **one page view**, because the screen updates over a live connection instead of loading new pages. So:

- **Each participant ≈ 1 page view per session** (the join page).
- **Each host ≈ 4–6 page views per session** (dashboard, editor, host screen).
- A session with 30 participants ≈ **35 page views**.

Typical page RPM ranges (rough industry figures for education sites, for comparison only):

| Audience | Page RPM |
|---|---|
| Mostly India | about ₹15–80 (US$0.20–1) |
| Mixed / international | about US$1–3 |
| Mostly US, UK, Canada, Australia | about US$2–8 |

Your setup earns at the lower end of these ranges:

- The big units (300 × 600, 336 × 280) earn the most, but the side unit only shows on wide screens and the content unit only on browsing and score pages.
- The bottom ad is hidden on phones while a question is open, which is most of the time.
- Students often use ad blockers on laptops.

## Estimates for a mostly Indian audience

Assuming 30 participants per session, about 35 page views each, and a page RPM of ₹20–60:

| Usage | Page views / month | Estimated earnings / month | Server cost / month |
|---|---|---|---|
| 10 sessions a day (a few schools or coaching centres) | ~10,000 | ₹200–600 | ₹500–1,000 |
| 100 sessions a day | ~100,000 | ₹2,000–6,000 | ₹500–1,000 |
| 1,000 sessions a day | ~1,000,000 | ₹20,000–60,000 | ₹2,000–4,000 (bigger server) |

With a larger share of visitors from the US, UK and similar countries, multiply by roughly 3 to 8.

**What this means:** at small scale the ads roughly cover the server bill. Real income starts at hundreds of sessions a day, so growth (teachers telling other teachers) matters far more than ad placement.

## What raises earnings without making ads intrusive

1. **More hosts.** Each new teacher or trainer brings 20–100 participants per session. Share it in teacher groups, coaching institutes and college clubs.
2. **Public help pages and quiz templates.** Search traffic to useful pages, such as "Class 10 science MCQ quiz", earns more per visit and helps AdSense approval.
3. **Public quizzes.** Every public quiz page is a page search engines can find. Good public quizzes bring visitors who were not invited to a session, and each practice run is a page view.
4. **Fewer blocked categories.** Blocking too many shrinks the advertiser pool.

Things to avoid: ads between questions, pop-ups, or asking people to click ads. These break AdSense rules and can get the account closed, along with any unpaid balance.

## Money and tax (India)

Google pays AdSense earnings by bank transfer to the account in your payment profile. AdSense income is taxable. Keep the monthly payment reports and check with a chartered accountant about income tax and whether GST applies to you.
