// Backup model client (GigaChat). Used only when the primary model fails.
// TLS: the API certificate is issued by the Russian Trusted CA, which Node does not trust by default.
// We add that CA for these requests only (custom https agent); verification is never disabled.
import https from 'node:https';
import tls from 'node:tls';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AUTH_KEY = process.env.GIGACHAT_AUTH_KEY || '';
const SCOPE = process.env.GIGACHAT_SCOPE || 'GIGACHAT_API_PERS';
// API base includes the version prefix: https://api.giga.chat/v1 (legacy host: https://gigachat.devices.sberbank.ru/api/v1).
const API_BASE = (process.env.GIGACHAT_API_BASE || 'https://api.giga.chat/v1').replace(/\/$/, '');
const OAUTH_URLS = (process.env.GIGACHAT_OAUTH_URL
  ? [process.env.GIGACHAT_OAUTH_URL]
  : ['https://ngw.devices.sberbank.ru:9443/api/v2/oauth', 'https://api.giga.chat/api/v2/oauth']);
const MODELS = [process.env.GIGACHAT_MODEL || 'GigaChat-2', 'GigaChat'].filter((m, i, a) => a.indexOf(m) === i);
const CONNECT_TIMEOUT_MS = 12_000;
const STREAM_IDLE_MS = 30_000;

let agent = null;
function getAgent() {
  if (agent) return agent;
  let extra = '';
  try {
    extra = readFileSync(path.join(__dirname, 'certs', 'russian_trusted_ca.pem'), 'utf8');
  } catch {
    console.error('Backup: CA bundle missing');
  }
  agent = new https.Agent({ ca: [...tls.rootCertificates, extra].filter(Boolean), keepAlive: true });
  return agent;
}

export function backupConfigured() {
  return Boolean(AUTH_KEY);
}

function httpError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// Minimal request helper. Returns the raw IncomingMessage so callers can stream.
function request(url, { method = 'GET', headers = {}, body = null, timeout = CONNECT_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method, headers, agent: getAgent() }, resolve);
    req.setTimeout(timeout, () => req.destroy(httpError('backup-timeout', 'TIMEOUT')));
    req.on('error', (e) => reject(e.status ? e : httpError(e.code || e.message || 'backup-network', 'NETWORK')));
    if (body) req.write(body);
    req.end();
  });
}

async function readAll(res, max = 200_000) {
  let data = '';
  for await (const chunk of res) {
    data += chunk;
    if (data.length > max) break;
  }
  return data;
}

let token = null; // { value, expiresAt }
let tokenPromise = null;
let oauthUrlIndex = 0;
let scope = SCOPE;

async function fetchToken() {
  let lastErr = null;
  for (let i = 0; i < OAUTH_URLS.length; i += 1) {
    const url = OAUTH_URLS[(oauthUrlIndex + i) % OAUTH_URLS.length];
    const host = new URL(url).host;
    try {
      const res = await request(url, {
        method: 'POST',
        headers: {
          Authorization: 'Basic ' + AUTH_KEY,
          RqUID: randomUUID(),
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: 'scope=' + encodeURIComponent(scope),
      });
      const text = await readAll(res);
      console.log('Backup oauth', host, 'status', res.statusCode);
      if (res.statusCode === 200) {
        const json = JSON.parse(text);
        if (!json.access_token) throw httpError('no-token', 502);
        oauthUrlIndex = (oauthUrlIndex + i) % OAUTH_URLS.length;
        const exp = Number(json.expires_at) || Date.now() + 25 * 60_000;
        return { value: json.access_token, expiresAt: exp };
      }
      lastErr = httpError('oauth-' + res.statusCode, res.statusCode);
      if ((res.statusCode === 400 || res.statusCode === 401) && scope === 'GIGACHAT_API_PERS') {
        // Possibly a business account: try the other scopes once.
        for (const alt of ['GIGACHAT_API_B2B', 'GIGACHAT_API_CORP']) {
          const r2 = await request(url, {
            method: 'POST',
            headers: {
              Authorization: 'Basic ' + AUTH_KEY,
              RqUID: randomUUID(),
              'Content-Type': 'application/x-www-form-urlencoded',
              Accept: 'application/json',
            },
            body: 'scope=' + alt,
          });
          const t2 = await readAll(r2);
          console.log('Backup oauth', host, alt, 'status', r2.statusCode);
          if (r2.statusCode === 200) {
            scope = alt;
            const j2 = JSON.parse(t2);
            return { value: j2.access_token, expiresAt: Number(j2.expires_at) || Date.now() + 25 * 60_000 };
          }
        }
      }
    } catch (error) {
      console.log('Backup oauth', host, 'failed:', error?.status || error?.message || 'unknown');
      lastErr = error;
    }
  }
  throw lastErr || httpError('oauth-failed', 502);
}

async function getToken(force = false) {
  if (!AUTH_KEY) throw httpError('backup-not-configured', 503);
  if (!force && token && token.expiresAt - Date.now() > 60_000) return token.value;
  if (!tokenPromise) {
    tokenPromise = fetchToken()
      .then((t) => { token = t; return t.value; })
      .finally(() => { tokenPromise = null; });
  }
  return tokenPromise;
}

// Startup / health check: only gets a token, calls nothing else.
export async function checkBackup() {
  await getToken(true);
  return true;
}

function toMessages(contents, systemInstruction) {
  const messages = [{ role: 'system', content: systemInstruction }];
  for (const item of contents) {
    const role = item.role === 'model' ? 'assistant' : 'user';
    let text = '';
    let hadImage = false;
    for (const part of item.parts || []) {
      if (typeof part.text === 'string') text += part.text;
      else if (part.inlineData) hadImage = true;
    }
    if (hadImage) {
      text = '(Водитель приложил фото, но ты его сейчас не видишь. Скажи об этом по-человечески и попроси описать, что на фото или что горит на панели.)\n\n' + text;
    }
    if (text.trim()) messages.push({ role, content: text });
  }
  return messages;
}

async function openChatResponse(messages, model, retryAuth = true) {
  const tk = await getToken();
  const res = await request(API_BASE + '/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + tk,
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({ model, messages, stream: true, temperature: 0.75, max_tokens: 1800 }),
  });
  if (res.statusCode === 401 && retryAuth) {
    res.resume();
    await getToken(true);
    return openChatResponse(messages, model, false);
  }
  if (res.statusCode !== 200) {
    const body = await readAll(res, 2000);
    // Log only the error shape (status, content type, short body); never credentials.
    console.error('Backup http', res.statusCode, res.headers['content-type'] || '-', JSON.stringify(body.replace(/\s+/g, ' ').slice(0, 200)));
    throw httpError('backup-http-' + res.statusCode, res.statusCode);
  }
  return res;
}

async function* parseStream(res) {
  let buf = '';
  res.setTimeout(STREAM_IDLE_MS, () => res.destroy(httpError('backup-idle-timeout', 'TIMEOUT')));
  res.setEncoding('utf8');
  for await (const piece of res) {
    buf += piece;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') return;
      try {
        const json = JSON.parse(payload);
        const text = json?.choices?.[0]?.delta?.content;
        if (text) yield { text };
      } catch {
        // ignore malformed keep-alive lines
      }
    }
  }
}

// Returns { stream, model } where stream is an async iterable of { text } chunks.
export async function openBackupStream(contents, systemInstruction) {
  const messages = toMessages(contents, systemInstruction);
  let lastErr = null;
  for (const model of MODELS) {
    try {
      const res = await openChatResponse(messages, model);
      return { stream: parseStream(res), model: 'k5-backup' };
    } catch (error) {
      lastErr = error;
      console.error('Backup stream failed (' + model + '):', error?.status || error?.message || 'unknown');
      if (![400, 404, 422].includes(Number(error?.status))) break;
    }
  }
  throw lastErr || httpError('backup-unavailable', 502);
}
