// Lecture mode: run Quiz!t from this laptop and give students a temporary link.
// Start it with "Start lecture.cmd". Closing that window ends everything.
// Students' link reaches only the join and play pages; hosting works only on this laptop.
const { spawn, exec } = require('child_process');
const path = require('path');
const fs = require('fs');
const net = require('net');

const PORT = Number(process.env.PORT) || 3000;
const JOIN_PORT = Number(process.env.JOIN_PORT) || PORT + 1;
const OPEN = process.env.NO_OPEN !== '1';
const HOME = `http://localhost:${PORT}`;
const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });
const linkFile = path.join(dataDir, 'lecture-link.txt');

const say = (msg) => console.log(`[${new Date().toLocaleTimeString()}] ${msg}`);
const openBrowser = () => { if (OPEN) exec(`start "" "${HOME}/dashboard"`); };

const probe = net.connect(PORT, '127.0.0.1');
probe.on('connect', () => {
  probe.destroy();
  say('Quiz!t is already running on this laptop. Close its other window first if the student link is not working.');
  openBrowser();
  setTimeout(() => process.exit(0), 8000);
});
probe.on('error', start);

const SSH_EXE = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe');
const SSH = ['-T', '-o', 'StrictHostKeyChecking=accept-new', '-o', `UserKnownHostsFile="${path.join(dataDir, 'tunnel-known-hosts')}"`,
  '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3', '-o', 'ExitOnForwardFailure=yes', '-o', 'ConnectTimeout=10', '-o', 'BatchMode=yes'];
// Cloudflare is the one that carries a full class (tested with 100). The two SSH services need no
// download but failed that test, so they are only a last resort for a handful of people.
const CLOUDFLARED = ['C:\\Program Files (x86)\\cloudflared\\cloudflared.exe', 'C:\\Program Files\\cloudflared\\cloudflared.exe'].find((f) => fs.existsSync(f));
const TUNNELS = [
  ...(CLOUDFLARED ? [{ name: 'Cloudflare', exe: CLOUDFLARED, args: ['tunnel', '--no-autoupdate', '--protocol', 'http2', '--url', `http://127.0.0.1:${JOIN_PORT}`], url: /https:\/\/[a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com/g }] : []),
  { name: 'localhost.run', args: [...SSH, '-R', `80:127.0.0.1:${JOIN_PORT}`, 'nokey@localhost.run'], url: /https:\/\/[a-z0-9.-]+\.lhr\.(?:life|rocks)/g },
  { name: 'pinggy.io (backup)', args: [...SSH, '-p', '443', '-R', `0:127.0.0.1:${JOIN_PORT}`, 'free@a.pinggy.io'], url: /https:\/\/[a-z0-9.-]+\.(?:pinggy\.link|pinggy-free\.link|pinggy\.net)/g },
];

let app;
let current = '';
let pending = '';
let child;
let which = Number(process.env.TUNNEL) || 0;
let stopping = false;

function start() {
  process.env.PORT = String(PORT);
  process.env.JOIN_PORT = String(JOIN_PORT);
  app = require('../server/index.js');
  keepAwake();
  connect();
  setInterval(check, 20_000);
}

function connect() {
  const t = TUNNELS[which % TUNNELS.length];
  say(`Getting a student link from ${t.name}...`);
  let gotUrl = false;
  const me = spawn(t.exe || SSH_EXE, t.args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  child = me;
  const giveUp = setTimeout(() => { if (!gotUrl) me.kill(); }, 25_000);
  let text = '';
  const read = async (buf) => {
    text = (text + buf).slice(-100_000);
    const found = text.match(t.url);
    const url = found && found[found.length - 1];
    if (!url || url === current || url === pending) { if (url) gotUrl = true; return; }
    gotUrl = true;
    pending = url;
    say('Got a link. Waiting until it works everywhere (usually under a minute)...');
    await waitForAddress(new URL(url).hostname);
    if (pending !== url || me.exitCode !== null) return; // replaced while waiting
    pending = '';
    const changed = !!current;
    current = url;
    app.setPublicUrl(url);
    fs.writeFileSync(linkFile, url + '\n');
    say(changed ? 'THE STUDENT LINK CHANGED. Ask students to scan the QR code again.' : 'Ready. Keep this window open during the lecture.');
    console.log(`\n    You (host):  ${HOME}\n    Students:    ${url}/join   (or scan the QR code on your host screen)\n`);
    if (!changed) openBrowser();
  };
  me.stdout.on('data', read);
  me.stderr.on('data', read);
  me.on('error', () => {});
  me.on('close', () => {
    clearTimeout(giveUp);
    pending = '';
    if (stopping) return;
    if (!gotUrl) which++;
    say('Student link disconnected. Reconnecting...');
    setTimeout(connect, 2000);
  });
}

// A new address takes a moment to exist in the internet's address book (DNS). Opening it too early makes
// networks remember "does not exist" for a while, so ask Cloudflare's resolver directly first.
async function waitForAddress(host) {
  await new Promise((r) => setTimeout(r, 4000));
  for (let i = 0; i < 20; i++) {
    try {
      const r = await fetch(`https://cloudflare-dns.com/dns-query?type=A&name=${host}`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(5000) });
      if ((await r.json()).Answer?.length) break;
    } catch { /* try again */ }
    await new Promise((r) => setTimeout(r, 2000));
  }
  await new Promise((r) => setTimeout(r, 1500));
}

let misses = 0;
async function check() {
  if (!current) return;
  try {
    const r = await fetch(current + '/api/config', { signal: AbortSignal.timeout(10_000) });
    if (!r.ok || !(await r.text()).includes('appName')) throw new Error('bad');
    if (misses) say('Student link is working again.');
    misses = 0;
  } catch {
    misses++;
    say('Student link did not respond. Check your internet.');
    if (misses >= 3) { misses = 0; child?.kill(); }
  }
}

// Stops the laptop from sleeping while this window is open. Changes no settings.
function keepAwake() {
  const ps = `$k = Add-Type -PassThru -Name Awake -Namespace Q -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
while (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue) { [void]$k::SetThreadExecutionState([uint32]3); Start-Sleep 30 }`;
  spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { stdio: 'ignore', windowsHide: true }).on('error', () => {});
}

// closing the window: let the server save its data, then take the public link down
for (const sig of ['SIGHUP', 'SIGBREAK']) process.on(sig, () => { if (!process.emit('SIGTERM')) process.exit(0); });
process.on('exit', () => { stopping = true; child?.kill(); fs.rmSync(linkFile, { force: true }); });
