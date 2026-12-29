'use strict';
// Checks of a press of Ctrl+D while the clipboard helper (scripts/clipwatch.ps1) holds the hotkey: D is released at once, then C is pressed once.
// The helper runs with made Windows calls: hotkey messages by time, and a list of the keys it sends. No key is read, no key is sent, no hotkey is
// registered. Run: node scripts/test-clip-press.js [another clipwatch.ps1] (about 7 seconds)
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (note !== undefined ? ' | ' + note : '')); };
if (process.platform !== 'win32') { console.log('pass | not on Windows: nothing to check'); process.exit(0); }

const D = 68, C = 67, AWAY = 3600, CTRL_UP = 2700;
// The hotkey messages in milliseconds. The second press is held: it repeats after 500 ms, then every 34 ms. The last one comes when Ctrl is up.
const PRESSES = [700, 1100, 2300], REPEATS = [1600, 1634, 1668, 1702], LATE = 3000;
const HOT = [...PRESSES, ...REPEATS, LATE].sort((a, b) => a - b);
const FIELDS = `
static readonly System.Diagnostics.Stopwatch Clock = System.Diagnostics.Stopwatch.StartNew();
static readonly int[] HotAt = new int[] { ${HOT.join(', ')} };
static int hotNext = 0;
static long T { get { return Clock.ElapsedMilliseconds; } }`;
const CALLS = {
  GetAsyncKeyState: '{ return (short)(vKey == 0x11 && T >= 300 && T < ' + CTRL_UP + ' ? -32768 : 0); }',
  GetForegroundWindow: '{ return new System.IntPtr(900); }',
  GetWindowText: '{ text.Append(T < ' + AWAY + ' ? "Path of Exile 2" : "Other"); return 1; }',
  RegisterHotKey: '{ return true; }',
  SystemParametersInfo: '{ pvParam = uiAction == 0x16 ? 1 : 31; return true; }',
  PeekMessage: '{ lpMsg = new MSG(); if (hotNext >= HotAt.Length || T < HotAt[hotNext]) return false; lpMsg.message = 0x0312; lpMsg.time = 5000u + (uint)HotAt[hotNext++]; return true; }',
  MsgWaitForMultipleObjectsEx: '{ long end = T + ms; while (T < end) { if (hotNext < HotAt.Length && T >= HotAt[hotNext]) return 0; System.Threading.Thread.SpinWait(500); } return 0x102; }',
  keybd_event: '{ Out.WriteLine("key " + bVk + (dwFlags == 2 ? " up " : " down ") + T); Out.Flush(); }'
};
const calls = require('./lib/helper-calls'), text = fs.readFileSync(process.argv[2] || path.join(__dirname, 'clipwatch.ps1'), 'utf8').replace(/\r\n/g, '\n');
const real = calls.block(text), made = calls.fakeCalls(real, CALLS);
check('each Windows call of the helper has a made one', !!real && !/DllImport/.test(text.replace(real, '')) && !made.real.length, made.real.join());
if (failed) process.exit(1);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xt-clip-press-')), file = path.join(dir, 'clipwatch-test.ps1');
fs.writeFileSync(file, text.replace(real, () => made.text + FIELDS).replace(/function Test-OtherTool \{.*\}/, 'function Test-OtherTool { return $false }'));

const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, '-CopyKey', String(D)], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
let out = '', err = '';
p.stdout.on('data', (d) => { out += d; if (/^front 0/m.test(out)) p.stdin.end(); });
p.stderr.on('data', (d) => { err += d; });
const late = setTimeout(() => { try { p.stdin.end(); p.kill(); } catch (_) { /* it has ended */ } }, 30000);
p.on('exit', (code) => {
  clearTimeout(late);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* held */ }
  const lines = out.split(/\r?\n/).filter(Boolean), keys = lines.filter((l) => /^key/.test(l)).map((l) => { const [, vk, way, at] = l.split(' '); return { vk: +vk, way, at: +at }; });
  const ups = keys.filter((k) => k.vk === D && k.way === 'up'), waits = HOT.map((at) => { const k = ups.find((u) => u.at >= at); return k ? k.at - at : 999; });
  check('D is released after each message', ups.length === HOT.length, ups.length + ' of ' + HOT.length);
  check('the release comes within 15 ms, in the middle within 4', Math.max(...waits) <= 15 && waits.slice().sort((a, b) => a - b)[HOT.length >> 1] <= 4, waits.join(' ') + ' ms');
  const copies = keys.filter((k) => k.vk === C && k.way === 'down'), ends = keys.filter((k) => k.vk === C && k.way === 'up');
  check('one press gives one copy, a repeat gives none', copies.length === PRESSES.length && copies.every((k, i) => k.at >= PRESSES[i] && k.at < PRESSES[i] + 40), copies.map((k) => k.at).join(' '));
  check('C comes after the release of D and is down for one frame of the game', copies.every((k, i) => keys[keys.indexOf(k) - 1].vk === D && ends[i] && ends[i].at - k.at >= 28 && ends[i].at - k.at <= 80), copies.map((k, i) => ends[i] && ends[i].at - k.at).join(' ') + ' ms');
  check('no other key is sent', keys.every((k) => k.vk === C || (k.vk === D && k.way === 'up')));
  check('the lines of the helper', lines.filter((l) => l === 'sent hot').length === PRESSES.length && lines.filter((l) => l === 'skip repeat').length === 1 && lines.filter((l) => l === 'miss ctrl').length === 1, lines.filter((l) => /^(?:sent|skip|miss)/.test(l)).join(', '));
  check('the helper ended by itself with no error', code === 0 && !err.trim(), code + ' ' + err.trim().slice(0, 300));
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
});
