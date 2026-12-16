// NVIDIA client (OpenAI-compatible chat API at integrate.api.nvidia.com).
// Used on explicit choice "NVIDIA", and in Auto only after Gemini, the backup model and OpenRouter all fail.
// Streams only the final answer text; the model's reasoning tokens (reasoning_content) are ignored.
// z-ai/glm-5.3-flash stopped responding (timeouts), so qwen/qwen4-35b-a3b is first, with the Nemotron nano model as backup.
const API_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const DEFAULT_MODELS = [
  'qwen/qwen4-35b-a3b',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
];
const MODELS = (process.env.NVIDIA_MODELS
  ? process.env.NVIDIA_MODELS.split(',').map((m) => m.trim()).filter(Boolean)
  : DEFAULT_MODELS);
const FIRST_CONTENT_MS = 30_000; // reasoning models think before the first answer token
const IDLE_MS = 30_000;
const MAX_TOKENS = 3500; // reasoning tokens count against this, so keep it generous

export function nvidiaConfigured() {
  return Boolean(process.env.NVIDIA_API_KEY);
}

function httpError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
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

// Opens one model and waits for its first answer text. Returns an async iterable of { text } or throws.
async function tryModel(model, messages) {
  const ctrl = new AbortController();
  let timer = setTimeout(() => ctrl.abort(httpError('nvidia-timeout', 'TIMEOUT')), FIRST_CONTENT_MS);
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        Authorization: 'Bearer ' + process.env.NVIDIA_API_KEY,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({ model, messages, stream: true, temperature: 0.7, max_tokens: MAX_TOKENS }),
    });
    if (!res.ok) {
      const body = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160);
      console.error('NVIDIA http', res.status, model, JSON.stringify(body));
      throw httpError('nvidia-http-' + res.status, res.status);
    }
    const decoder = new TextDecoder();
    const reader = res.body.getReader();
    let buf = '';
    const pending = [];
    let finished = false;
    // Returns next text piece, or null at end of stream.
    async function next() {
      for (;;) {
        if (pending.length) return pending.shift();
        if (finished) return null;
        const { done, value } = await reader.read();
        if (done) { finished = true; continue; }
        buf += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (payload === '[DONE]') { finished = true; break; }
          let json;
          try { json = JSON.parse(payload); } catch { continue; }
          if (json?.error) {
            throw httpError('nvidia-stream-' + (json.error.code || 'error'), Number(json.error.code) || 502);
          }
          const text = json?.choices?.[0]?.delta?.content;
          if (typeof text === 'string' && text) pending.push(text);
        }
      }
    }
    let first = await next();
    // Skip leading whitespace-only pieces; an empty answer counts as a failure.
    while (first !== null && !first.trim()) first = await next();
    if (first === null) throw httpError('nvidia-empty', 502);
    clearTimeout(timer);
    timer = null;
    return (async function* body() {
      yield { text: first };
      try {
        for (;;) {
          const piece = await Promise.race([
            next(),
            new Promise((_, rej) => setTimeout(() => rej(httpError('nvidia-idle-timeout', 'TIMEOUT')), IDLE_MS).unref?.()),
          ]);
          if (piece === null) return;
          yield { text: piece };
        }
      } finally {
        try { await reader.cancel(); } catch { /* ignore */ }
      }
    })();
  } catch (error) {
    ctrl.abort();
    throw error?.status ? error : httpError(error?.name === 'AbortError' ? 'nvidia-timeout' : (error?.message || 'nvidia-network'), 'NETWORK');
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Returns { stream, model } like the other clients; model is a neutral label.
export async function openNvidiaStream(contents, systemInstruction) {
  if (!nvidiaConfigured()) throw httpError('nvidia-not-configured', 503);
  const messages = toMessages(contents, systemInstruction);
  let lastErr = null;
  for (const model of MODELS) {
    try {
      const stream = await tryModel(model, messages);
      console.log('NVIDIA model answered:', model);
      return { stream, model: 'k5-nvidia' };
    } catch (error) {
      lastErr = error;
      console.error('NVIDIA model failed (' + model + '):', error?.status || error?.message || 'unknown');
      if (Number(error?.status) === 401 || Number(error?.status) === 403) break; // key problem: other models will not help
    }
  }
  throw lastErr || httpError('nvidia-unavailable', 502);
}
