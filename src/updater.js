'use strict';
// Checks this repo's GitHub Releases for a newer version and installs it, on request or by itself (makeAuto).
// Two files of a release belong to the update:
//   app-update.zip         the content of the folder resources/app
//   app-update.zip.sha256  the checksum of that archive. The install compares it first
// The repository can be private: makeGh asks through GitHub's own command line program then.
// Any doubt about an archive (checksum, version, content) ends the install before a file is replaced.
// The file update-running.json is in the program folder while files are replaced. When the program finds it at a start, the update was stopped
// in the middle (power loss, the program was ended): repair() puts the old files back.

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');

const edition = require('./edition');
const REPO = edition.repo;
const ZIP = 'app-update.zip', SUM = ZIP + '.sha256';
const TAG = /^v\d+\.\d+\.\d+$/; // a tag of another form is not used: it goes into a command and is compared with the archive

// True when version a is higher than b. Both are like 1.5.4, a v before them is fine. A missing part counts as 0.
function newer(a, b) {
  const parts = (v) => String(v || '').replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0), mine = parts(a), other = parts(b);
  const at = [0, 1, 2].find((i) => (mine[i] || 0) !== (other[i] || 0));
  return at !== undefined && (mine[at] || 0) > (other[at] || 0);
}

// GitHub's command line program (gh). It has the sign-in of the user. This program asks it for no token, and reads, stores and logs none:
// the log and the pages get the exit code and the HTTP status, never its own text.
//   latest()             the newest release, as the API gives it
//   download(tag, dir)   the two files of a release
// An error with none: true: gh is not installed, not signed in, or its user has no access. o: { execFile, env } for tests.
const ASK_MS = 30000, LOAD_MS = 10 * 60000;
function makeGh(o) {
  const run = (o && o.execFile) || execFile, env = (o && o.env) || process.env, exe = process.platform === 'win32' ? 'gh.exe' : 'gh';
  // Full paths only. A bare name is looked up in the current folder first.
  function find() {
    const dirs = [env.ProgramFiles && path.join(env.ProgramFiles, 'GitHub CLI'), env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs', 'GitHub CLI')].concat(String(env.PATH || env.Path || '').split(path.delimiter).map((d) => d.replace(/"/g, '').trim()));
    for (const d of dirs) if (d && path.isAbsolute(d)) try { const f = path.join(d, exe); if (fs.statSync(f).isFile()) return f; } catch (_) { /* not in this folder */ }
    return '';
  }
  const none = (text) => Object.assign(new Error(text), { none: true });
  function reason(err, text, ms) {
    const http = (/\bHTTP (\d{3})\b/.exec(text) || [])[1];
    if (err.code === 'ENOENT') return none('gh is not installed');
    if (err.code === 4 || http === '401' || /gh auth login/.test(text)) return none('gh is not signed in');
    if (http === '404' || (http === '403' && !/rate limit/i.test(text))) return none('the user of gh has no access to the releases');
    if (err.killed) return new Error('gh gave no answer in ' + Math.round(ms / 1000) + ' seconds');
    return new Error('gh failed' + (http ? ', GitHub answered ' + http : err.code != null ? ' with code ' + err.code : ''));
  }
  const ask = (args, ms) => new Promise((resolve, reject) => {
    const file = find();
    if (!file) { reject(none('gh is not installed')); return; }
    const own = Object.assign({}, env, { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_HOST: 'github.com' });
    for (const k of ['GH_DEBUG', 'DEBUG', 'GH_FORCE_TTY', 'CLICOLOR_FORCE']) delete own[k]; // they add lines or colours to the answer
    run(file, args, { env: own, timeout: ms, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, out, said) => (err ? reject(reason(err, String(said || ''), ms)) : resolve(String(out || ''))));
  });
  return {
    async latest() {
      const text = await ask(['api', 'repos/' + REPO + '/releases/latest'], ASK_MS);
      try { return JSON.parse(text); } catch (_) { throw new Error('the answer of gh could not be read'); }
    },
    async download(tag, dir) {
      if (!TAG.test(tag)) throw new Error('the tag of the release is not a version');
      await ask(['release', 'download', tag, '-R', REPO, '-p', ZIP, '-p', SUM, '-D', dir], LOAD_MS);
    }
  };
}

// The newer release, null when there is none, or { none: true, why } when no release can be read. GitHub answers 404 for a private repository
// to everyone without sign-in: gh (makeGh) is asked then.
async function check(fetchFn, current, gh) {
  const res = await fetchFn('https://api.github.com/repos/' + REPO + '/releases/latest', {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': edition.agent }
  });
  const hidden = res.status === 404;
  let rel = null;
  if (hidden) {
    if (!gh) return { none: true, why: 'GitHub answered 404' };
    try { rel = await gh.latest(); } catch (e) { if (!e || !e.none) throw e; return { none: true, why: 'GitHub answered 404, ' + e.message }; }
  } else if (res.ok) rel = await res.json();
  else throw new Error('GitHub answered ' + res.status);
  const tag = String((rel && rel.tag_name) || '');
  if (!tag) return null;
  if (!TAG.test(tag)) throw new Error('the tag of the newest release is not a version');
  const version = tag.slice(1);
  if (!newer(version, current)) return null;
  const asset = (name) => ((rel.assets || []).find((a) => a.name === name) || {}).browser_download_url;
  const zip = asset(ZIP), sha = asset(SUM);
  return {
    version, tag, gh: hidden,
    notes: String(rel.body || '').split(/\r?\n/).find((l) => l.trim()) || '',
    page: rel.html_url,
    zipUrl: zip, shaUrl: sha
  };
}

// ---------- files ----------
// Errors of a file that another program holds.
const HELD = /^(?:EBUSY|EPERM|EACCES)$/;
const TRY_MS = 3000, UNPACK_MS = 2 * 60000;
const MARK = 'update-running.json';
// Copies one file under another name, then renames it: a stop leaves the old file or the new one.
function putNow(from, to) {
  const next = to + '.new';
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try { fs.copyFileSync(from, next); fs.renameSync(next, to); } catch (e) { try { fs.rmSync(next, { force: true }); } catch (_) { /* a rest */ } throw e; }
}
// Another program (a virus scan) can hold a file for a moment: the step is tried again for up to 3 seconds.
async function patient(step) {
  for (const end = Date.now() + TRY_MS; ;) {
    try { step(); return; } catch (e) { if (!HELD.test((e && e.code) || '') || Date.now() >= end) throw e; }
    await new Promise((r) => setTimeout(r, 100));
  }
}
const put = (from, to) => patient(() => putNow(from, to));
const textOf = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (_) { return ''; } }; // '' for a missing file
const versionOf = (dir) => { try { return String(JSON.parse(textOf(path.join(dir, 'package.json'))).version || ''); } catch (_) { return ''; } };
function filesOf(dir, rel) {
  return fs.readdirSync(path.join(dir, rel || ''), { withFileTypes: true }).flatMap((e) => { const r = rel ? path.join(rel, e.name) : e.name; return e.isDirectory() ? filesOf(dir, r) : [r]; });
}
// Puts the files of the folder next over appDir. back: a folder for the files that are replaced. When a file cannot be written, the
// replaced ones are put back. package.json comes last: it has the version, so a half written set is offered again.
async function replace(next, appDir, back) {
  const files = filesOf(next).sort((a, b) => (a === 'package.json') - (b === 'package.json')), done = [], mark = path.join(appDir, MARK);
  const drop = () => patient(() => fs.rmSync(mark, { force: true }));
  let at = '';
  try {
    const old = files.filter((f) => fs.existsSync(path.join(appDir, f)));
    for (const f of old) { at = f; await put(path.join(appDir, f), path.join(back, f)); }
    at = MARK;
    fs.writeFileSync(mark, JSON.stringify({ at: new Date().toISOString(), back, files: old, added: files.filter((f) => !old.includes(f)), package: textOf(path.join(appDir, 'package.json')) }), { flush: true });
    for (const f of files) { at = f; done.push(f); await put(path.join(next, f), path.join(appDir, f)); }
    at = MARK;
    await drop();
  } catch (e) {
    const left = [];
    for (const f of done.reverse()) {
      try { if (fs.existsSync(path.join(back, f))) await put(path.join(back, f), path.join(appDir, f)); else fs.rmSync(path.join(appDir, f), { force: true }); } catch (_) { if (f !== at) left.push(f); }
    }
    if (!left.length) try { await drop(); } catch (_) { /* the next start puts the same files back */ }
    throw new Error((HELD.test((e && e.code) || '') ? 'another program holds ' + at : String((e && e.message) || e)) + (left.length ? '. ' + left.length + ' files are new and the rest is old. Start the program again: it puts the old ones back' : '. The old version stays'));
  }
}
// For the start of the program, before its other files are loaded. Returns '' (nothing to do), 'back' (the old files are there again: start the
// program again) or a text for the user (they could not be put back).
function repair(appDir) {
  const mark = path.join(appDir, MARK);
  if (!fs.existsSync(mark)) return '';
  try {
    const j = JSON.parse(textOf(mark));
    // package.json is replaced last. Another text there: the update was at its end, or the program was installed again.
    if (textOf(path.join(appDir, 'package.json')) !== j.package) { fs.rmSync(mark, { force: true }); return ''; }
    const gone = j.files.filter((f) => !fs.existsSync(path.join(j.back, f)));
    if (gone.length) throw new Error(gone.length + ' old files are missing');
    for (const f of j.files) putNow(path.join(j.back, f), path.join(appDir, f));
    for (const f of j.added) fs.rmSync(path.join(appDir, f), { force: true });
    for (const f of j.files.concat(j.added)) fs.rmSync(path.join(appDir, f + '.new'), { force: true });
    fs.rmSync(mark, { force: true });
    return 'back';
  } catch (e) { return 'An update was stopped in the middle and the old files could not be put back: ' + ((e && e.message) || e) + '. Install the program again.'; }
}

// Downloads, verifies and unpacks the update over appDir. Gives true: the caller restarts the app afterwards.
//   opt.gh   makeGh, for a release that was read through it (info.gh)
//   opt.go   asked when the archive is checked, before a file is replaced. false: nothing is replaced and install gives false
async function install(fetchFn, info, appDir, opt) {
  const o = opt || {};
  if (!info.zipUrl || !info.shaUrl) throw new Error('this release has no app-update files');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'exile-toolkit-update-'));
  const sumOf = (text) => { const m = /\b[0-9a-f]{64}\b/i.exec(text); if (!m) throw new Error('no checksum in the release'); return m[0].toLowerCase(); };
  try {
    let want = '', buf = null;
    if (info.gh) {
      const at = path.join(work, 'download');
      fs.mkdirSync(at);
      await o.gh.download(info.tag, at);
      want = sumOf(textOf(path.join(at, SUM)));
      if (!fs.existsSync(path.join(at, ZIP))) throw new Error('the download has no ' + ZIP);
      buf = fs.readFileSync(path.join(at, ZIP));
    } else {
      want = sumOf(await (await fetchFn(info.shaUrl)).text());
      const res = await fetchFn(info.zipUrl);
      if (!res.ok) throw new Error('download failed (' + res.status + ')');
      buf = Buffer.from(await res.arrayBuffer());
    }
    if (crypto.createHash('sha256').update(buf).digest('hex') !== want) throw new Error('checksum did not match, update skipped');
    return await unpack(buf, work, appDir, info.version, o.go);
  } finally { try { fs.rmSync(work, { recursive: true, force: true }); } catch (_) { /* a held file stays in the temporary folder */ } }
}
// Unpacks the checked archive into the folder work and puts its files over appDir.
async function unpack(buf, work, appDir, version, go) {
  const zipPath = path.join(work, ZIP);
  const out = path.join(work, 'app');
  fs.writeFileSync(zipPath, buf);
  fs.mkdirSync(out);
  // tar.exe is part of Windows since version 10 and reads zip archives.
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  await new Promise((resolve, reject) => execFile(tar, ['-xf', zipPath, '-C', out], { windowsHide: true, timeout: UNPACK_MS }, (err) => (err ? reject(new Error('the archive could not be unpacked, nothing replaced')) : resolve())));
  if (!['main.js', 'package.json'].every((f) => fs.existsSync(path.join(out, f)))) throw new Error('update archive looks wrong, nothing replaced');
  // The same version in the archive and in the release: else the new start finds the release again and installs without end.
  const holds = versionOf(out), has = versionOf(appDir);
  if (holds !== version) throw new Error('the archive holds version ' + (holds || 'unknown') + ' and the release is ' + version + ', nothing replaced');
  if (!newer(holds, has)) throw new Error('version ' + has + ' is in the program folder already, nothing replaced');
  if (go && !go()) return false;
  await replace(out, appDir, path.join(work, 'backup'));
  return true;
}

// Installs a found version by itself at a time when the user does not play and does not work on a page.
//   hold()      what stands against it now: 'play', 'use', what runs, or ''. It is asked every LOOK
//   install()   a promise: 'done' (the program starts again), 'held' (the user is back, no file was replaced) or 'failed'
//   waits(why)  what it waits for, for the pages. '' when it does not wait
// set(version): this version is to be installed, '' for none. failed(version): not again by itself until the program starts again.
// Each reason of a wait has one log line for a version.
const LOOK = 5000;
const HOLDS = { play: 'the user plays', use: 'the user works on a page' };
function makeAuto({ hold, install, waits, log, clock }) {
  const c = clock || { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h) };
  const said = new Set(); // the reasons that have their log line
  let timer = null, version = '', bad = '', runs = false;
  const later = () => { timer = c.setTimeout(look, LOOK); };
  async function look() {
    timer = null;
    let why = '';
    try { why = hold() || ''; } catch (e) { why = 'the check of what runs, it failed: ' + ((e && e.message) || e); }
    if (why && !said.has(why)) { said.add(why); log('update: ' + version + ' waits: ' + (HOLDS[why] || why)); }
    waits(why);
    if (why) { later(); return; }
    const now = version;
    let end = 'failed';
    runs = true;
    try { end = await install(); } catch (e) { log('update: the install of ' + now + ' ended: ' + ((e && e.message) || e)); }
    runs = false;
    if (end !== 'held') failed(now);
    if (version && !timer) later();
  }
  function set(v) {
    const next = v && v !== bad ? v : '';
    if (next !== version) { version = next; said.clear(); }
    if (!version) { c.clearTimeout(timer); timer = null; waits(''); } else if (!timer && !runs) look();
  }
  function failed(v) { bad = v; if (version === v) set(''); }
  return { set, failed };
}

module.exports = { check, install, replace, repair, newer, makeGh, makeAuto, LOOK, MARK, REPO };
