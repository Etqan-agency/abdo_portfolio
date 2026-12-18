// Portfolio dashboard API. Plain Node (18+), no dependencies.
//
// Holds a git checkout of the site repo and is the only thing that writes to it:
// the dashboard (dashboard.html) logs in with a username and password, then reads
// and saves content.json and media through these endpoints. Each save is a commit
// pushed with the server's deploy key, which triggers the normal deploy workflow.
//
// Config comes from the environment (see install.sh, /etc/portfolio-dashboard.env):
//   PORT, REPO_DIR, BRANCH, ADMIN_USER, ADMIN_PASSWORD_HASH (scrypt$salt$hash),
//   SESSION_SECRET, GIT_SSH_COMMAND
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';

const E = process.env;
const PORT = Number(E.PORT || 8787);
const REPO = E.REPO_DIR || '/var/lib/portfolio-dashboard/repo';
const BRANCH = E.BRANCH || 'main';
const SECRET = E.SESSION_SECRET || '';
const SESSION_DAYS = 30;
const MAX_UPLOAD = 45 * 1024 * 1024;
const COOKIE = 'ab_session';

/* ---------------- helpers ---------------- */
const send = (res, code, body, headers = {}) => {
  const data = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(code, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers});
  res.end(data);
};
const fail = (res, code, message) => send(res, code, {error: message});

function readBody(req, limit){
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if(size > limit){ reject(Object.assign(new Error('too large'), {status: 413})); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJSON(req, limit = 4 * 1024 * 1024){
  const b = await readBody(req, limit);
  try{ return JSON.parse(b.toString('utf8') || '{}'); }catch{ throw Object.assign(new Error('bad json'), {status: 400}); }
}

function git(args, opts = {}){
  return new Promise((resolve, reject) => {
    execFile('git', args, {cwd: REPO, env: process.env, maxBuffer: 64 * 1024 * 1024, ...opts}, (err, stdout, stderr) => {
      if(err){ err.message = `git ${args[0]}: ${(stderr || err.message).trim()}`; reject(err); } else resolve(stdout);
    });
  });
}

/* every repo operation runs one at a time */
let queue = Promise.resolve();
const serial = fn => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };

async function sync(){
  await git(['fetch', '--quiet', 'origin', BRANCH]);
  await git(['reset', '--quiet', '--hard', `origin/${BRANCH}`]);
}
async function commitAndPush(paths, message){
  await git(['add', '-A', '--', ...paths]);
  const staged = (await git(['diff', '--cached', '--name-only'])).trim();
  if(!staged) return false;
  await git(['commit', '--quiet', '-m', message]);
  try{ await git(['push', '--quiet', 'origin', `HEAD:${BRANCH}`]); }
  catch(e){ await sync().catch(() => {}); throw Object.assign(new Error('push rejected, try again'), {status: 409}); }
  return true;
}
const blobVersion = async p => (await git(['rev-parse', `HEAD:${p}`])).trim();

/* only media under assets/ may be written or deleted through the API */
function safeAsset(p){
  if(typeof p !== 'string') return null;
  const n = path.posix.normalize(p.replace(/^\/+/, ''));
  if(!/^assets\/[A-Za-z0-9._\/-]+$/.test(n) || n.includes('..') || n.endsWith('/')) return null;
  if(!/\.(png|jpe?g|webp|gif|svg|avif|mp4|webm|mov|pdf)$/i.test(n)) return null;
  return n;
}

/* ---------------- auth ---------------- */
function sign(value){ return crypto.createHmac('sha256', SECRET).update(value).digest('base64url'); }
function makeSession(user){
  const exp = Date.now() + SESSION_DAYS * 864e5;
  const v = `${Buffer.from(user).toString('base64url')}.${exp}`;
  return `${v}.${sign(v)}`;
}
function readSession(req){
  const m = (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if(!m || !SECRET) return null;
  const [u, exp, sig] = m[1].split('.');
  if(!u || !exp || !sig) return null;
  const good = sign(`${u}.${exp}`);
  if(sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  if(Number(exp) < Date.now()) return null;
  return Buffer.from(u, 'base64url').toString();
}
const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

function checkPassword(pw){
  const [kind, salt, hash] = (E.ADMIN_PASSWORD_HASH || '').split('$');
  if(kind !== 'scrypt' || !salt || !hash) return false;
  const got = crypto.scryptSync(String(pw), Buffer.from(salt, 'base64'), 64);
  const want = Buffer.from(hash, 'base64');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
function safeEqual(a, b){ const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }

/* brute-force guard: 8 failed logins per IP per 15 minutes */
const attempts = new Map();
const clientIp = req => (req.headers['cf-connecting-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '').trim();
function limited(ip){ const a = attempts.get(ip); return a && a.n >= 8 && Date.now() - a.t < 15 * 60e3; }
function noteFail(ip){ const a = attempts.get(ip); if(!a || Date.now() - a.t > 15 * 60e3) attempts.set(ip, {n: 1, t: Date.now()}); else a.n++; }

/* ---------------- routes ---------------- */
async function route(req, res){
  const url = new URL(req.url, 'http://x');
  const p = url.pathname, m = req.method;

  // reject cross-site writes (cookie is SameSite=Strict too)
  if(m !== 'GET' && req.headers.origin && req.headers.host && new URL(req.headers.origin).host !== req.headers.host) return fail(res, 403, 'bad origin');

  if(p === '/api/login' && m === 'POST'){
    if(!SECRET || !E.ADMIN_PASSWORD_HASH) return fail(res, 503, 'not configured');
    const ip = clientIp(req);
    if(limited(ip)) return fail(res, 429, 'too many attempts');
    const {username, password} = await readJSON(req, 8192);
    if(!safeEqual(String(username || '').trim().toLowerCase(), String(E.ADMIN_USER || '').toLowerCase()) || !checkPassword(password || '')){
      noteFail(ip); await new Promise(r => setTimeout(r, 600));
      return fail(res, 401, 'wrong username or password');
    }
    attempts.delete(ip);
    return send(res, 200, {user: E.ADMIN_USER}, {'Set-Cookie': cookie(makeSession(E.ADMIN_USER), SESSION_DAYS * 86400)});
  }
  if(p === '/api/logout' && m === 'POST') return send(res, 200, {ok: true}, {'Set-Cookie': cookie('', 0)});

  const user = readSession(req);
  if(!user) return fail(res, 401, 'login required');
  if(p === '/api/session' && m === 'GET') return send(res, 200, {user, branch: BRANCH});

  if(p === '/api/content' && m === 'GET') return serial(async () => {
    await sync();
    const text = await fs.readFile(path.join(REPO, 'content.json'), 'utf8');
    send(res, 200, {content: JSON.parse(text), version: await blobVersion('content.json')});
  });

  if(p === '/api/content' && m === 'PUT'){
    const {content, version, message} = await readJSON(req);
    if(!content || !content.DATA || !content.T || !content.SERVICES) return fail(res, 400, 'invalid content');
    return serial(async () => {
      await sync();
      if(version !== await blobVersion('content.json')) return fail(res, 409, 'content changed since you loaded it');
      await fs.writeFile(path.join(REPO, 'content.json'), JSON.stringify(content, null, 2) + '\n');
      await commitAndPush(['content.json'], String(message || 'Update site content from dashboard').slice(0, 200));
      send(res, 200, {version: await blobVersion('content.json')});
    });
  }

  if(p === '/api/files' && m === 'GET') return serial(async () => {
    await sync();
    const dir = path.join(REPO, 'assets/uploads');
    let names = []; try{ names = await fs.readdir(dir); }catch{}
    const files = [];
    for(const n of names){ const st = await fs.stat(path.join(dir, n)).catch(() => null); if(st?.isFile()) files.push({path: `assets/uploads/${n}`, size: st.size, mtime: st.mtimeMs}); }
    files.sort((a, b) => b.mtime - a.mtime);
    send(res, 200, {files});
  });

  if(p === '/api/files' && m === 'PUT'){
    const target = safeAsset(url.searchParams.get('path'));
    if(!target) return fail(res, 400, 'path not allowed');
    const data = await readBody(req, MAX_UPLOAD);
    if(!data.length) return fail(res, 400, 'empty file');
    return serial(async () => {
      await sync();
      const full = path.join(REPO, target);
      await fs.mkdir(path.dirname(full), {recursive: true});
      await fs.writeFile(full, data);
      await commitAndPush([target], `Upload ${target} from dashboard`);
      send(res, 200, {path: target, size: data.length});
    });
  }

  if(p === '/api/files' && m === 'DELETE'){
    const target = safeAsset(url.searchParams.get('path'));
    if(!target || !target.startsWith('assets/uploads/')) return fail(res, 400, 'only uploaded files can be deleted');
    return serial(async () => {
      await sync();
      await fs.rm(path.join(REPO, target), {force: true});
      await commitAndPush([target], `Delete ${target} from dashboard`);
      send(res, 200, {ok: true});
    });
  }

  if(p === '/api/history' && m === 'GET') return serial(async () => {
    const out = await git(['log', '-n', '8', '--format=%s%x1f%cI', '--', 'content.json']);
    send(res, 200, {commits: out.trim().split('\n').filter(Boolean).map(l => { const [message, date] = l.split('\x1f'); return {message, date}; })});
  });

  return fail(res, 404, 'not found');
}

http.createServer(async (req, res) => {
  try{ await route(req, res); }
  catch(e){
    if(!res.headersSent) fail(res, e.status || 500, e.status ? e.message : 'server error');
    if(!e.status) console.error(e);
  }
}).listen(PORT, '127.0.0.1', () => console.log(`dashboard api on 127.0.0.1:${PORT}, branch ${BRANCH}`));
