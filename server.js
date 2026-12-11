const http = require('http'), fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 3000;
const KEY = process.env.ANTHROPIC_API_KEY;
const MODEL = process.env.MODEL || 'claude-sonnet-5-5';
const OLLAMA = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || '';
const PUB = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };

const GEN = `You are a YouTube packaging editor for music and film releases. Reply with ONLY a JSON object with exactly these five keys, no markdown fences:
{"logline": string, "titles": [exactly 3 strings, max 70 chars, each a different angle], "description": string, "hashtags": [exactly 8 strings, no # symbol], "thumbnail": string (one-sentence visual concept)}
The description is two short paragraphs and its final line starts with "Credits:". Do not add any other keys. Match the requested tone. Be specific to the topic. No clickbait lies.`;
const REFINE = `Rewrite the given text so it is punchier and tighter while keeping its meaning. Reply with ONLY JSON: {"value": <same type as the input>}.`;

// Ollama can constrain decoding to this schema, which keeps tiny models on-structure
const GEN_SCHEMA = {
  type: 'object',
  properties: {
    logline: { type: 'string' },
    titles: { type: 'array', items: { type: 'string' }, minItems: 3, maxItems: 3 },
    description: { type: 'string' },
    hashtags: { type: 'array', items: { type: 'string' }, minItems: 8, maxItems: 8 },
    thumbnail: { type: 'string' }
  },
  required: ['logline', 'titles', 'description', 'hashtags', 'thumbnail'],
  additionalProperties: false
};

// naive per-IP limiter: 12 requests/minute
const hits = new Map();
const limited = ip => {
  const now = Date.now(), a = (hits.get(ip) || []).filter(t => now - t < 60000);
  a.push(now); hits.set(ip, a); return a.length > 12;
};

// preview mode: fixed sample output so the UI works with no model at all
async function mock(system, user) {
  await new Promise(r => setTimeout(r, 600));
  if (system === REFINE) {
    const v = JSON.parse(user.split('Input: ')[1]);
    return { value: Array.isArray(v) ? v.slice(0, 5) : String(v).split(/[.,;]/)[0].trim() + '.' };
  }
  return {
    logline: 'Preview: a lighthouse keeper learns the sea has stopped coming back.',
    titles: ['The Night the Sea Left Town', 'Tidewater (Official Short Film)', 'What Happens When the Ocean Walks Away?'],
    description: 'This is preview output, so it ignores your topic.\n\nSwitch to the local model or add your own API key for real results written for your idea.\n\nCredits: [add credits]',
    hashtags: ['shortfilm', 'aifilm', 'indiefilm', 'scifi', 'cinematic', 'filmmaking', 'newrelease', 'tidewater'],
    thumbnail: 'A tiny figure on a dry seabed, a huge orange sun sitting on the horizon.'
  };
}

function parseJSON(text) {
  const s = String(text).replace(/```json|```/gi, '').trim();
  try { return JSON.parse(s); } catch {}
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) return JSON.parse(s.slice(a, b + 1));
  throw new SyntaxError('No JSON object in model output.');
}

// small models first when several are installed
const SMALL = ['llama3.2:1b', 'qwen2.5:1.5b', 'gemma3:1b', 'llama3.2:3b', 'phi3:mini', 'gemma2:2b', 'tinyllama'];
const pickModel = models => (OLLAMA_MODEL && models.includes(OLLAMA_MODEL))
  ? OLLAMA_MODEL
  : SMALL.find(m => models.includes(m)) || models[0] || OLLAMA_MODEL || 'llama3.2:1b';

let modelCache = { at: 0, models: [] };
async function localModels(fresh) {
  if (!fresh && Date.now() - modelCache.at < 8000) return modelCache.models;
  let models = [];
  try {
    const r = await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(1500) });
    if (r.ok) {
      const d = await r.json();
      models = (d.models || [])
        .map(m => m.name)
        .filter(n => n && !/embed|bge|minilm/i.test(n))
        .sort();
    }
  } catch { /* Ollama not running */ }
  modelCache = { at: Date.now(), models };
  return models;
}

async function anthropic(system, user, apiKey, model) {
  const key = apiKey || KEY;
  if (!key) throw new Error('No Anthropic API key. Add one in API key mode, or switch to the local model.');
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: model || MODEL, max_tokens: 1000, system, messages: [{ role: 'user', content: user }] }),
    signal: AbortSignal.timeout(60000)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error?.message || `Anthropic API error (${r.status}).`);
  const text = (d.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  return parseJSON(text);
}

async function openai(system, user, apiKey, model, baseUrl) {
  if (!apiKey) throw new Error('Add an API key for this provider.');
  const base = (baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) throw new Error('Base URL must start with http:// or https://.');
  const r = await fetch(base + '/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: model || 'gpt-4o-mini', temperature: .7,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }]
    }),
    signal: AbortSignal.timeout(60000)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error?.message || `API error (${r.status}).`);
  return parseJSON(d.choices?.[0]?.message?.content || '');
}

async function local(system, user, model) {
  const models = await localModels();
  const m = model || pickModel(models);
  if (!models.length) throw new Error(`No local model found at ${OLLAMA}. Start Ollama, or switch to API key mode.`);
  if (!models.includes(m)) throw new Error(`Model "${m}" is not installed. Run: ollama pull ${m}`);
  let r;
  try {
    r = await fetch(`${OLLAMA}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: m, stream: false,
        format: system === REFINE ? 'json' : GEN_SCHEMA,
        options: { temperature: .7, num_predict: 1100 },
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }]
      }),
      signal: AbortSignal.timeout(120000)
    });
  } catch {
    throw new Error(`Local model not reachable at ${OLLAMA}. Start Ollama (ollama serve), or switch to API key mode.`);
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Ollama error (${r.status}).`);
  return parseJSON(d.message?.content || '');
}

async function ask(system, user, opts = {}) {
  switch (opts.engine) {
    case 'local': return local(system, user, opts.model);
    case 'openai': return openai(system, user, opts.apiKey, opts.model, opts.baseUrl);
    case 'anthropic': return anthropic(system, user, opts.apiKey, opts.model);
    case 'preview': return mock(system, user);
    default: return KEY ? anthropic(system, user) : mock(system, user);
  }
}

const send = (res, code, obj) => {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(obj));
};

const str = (v, n) => String(v ?? '').slice(0, n);
const ENGINES = ['local', 'anthropic', 'openai', 'preview'];

async function api(req, res) {
  if (limited(req.socket.remoteAddress)) return send(res, 429, { error: 'Too many requests. Wait a minute and try again.' });
  let raw = '';
  for await (const c of req) { raw += c; if (raw.length > 10000) return send(res, 413, { error: 'Request too large.' }); }
  let b; try { b = JSON.parse(raw); } catch { return send(res, 400, { error: 'Invalid JSON.' }); }
  const opts = {
    engine: ENGINES.includes(b.engine) ? b.engine : undefined,
    model: str(b.model, 80).trim() || undefined,
    apiKey: str(b.apiKey, 250).trim() || undefined,
    baseUrl: str(b.baseUrl, 300).trim() || undefined
  };
  try {
    if (b.refine) {
      const out = await ask(REFINE, `Field: ${str(b.refine.label, 40)}\nInput: ${JSON.stringify(b.refine.value).slice(0, 3000)}`, opts);
      return send(res, 200, out);
    }
    const topic = str(b.topic, 500).trim();
    if (topic.length < 3) return send(res, 400, { error: 'Describe your song or film in a sentence or more.' });
    const kind = b.kind === 'song' ? 'song' : 'short film';
    const tone = str(b.tone || 'Epic trailer voice', 40);
    send(res, 200, await ask(GEN, `Release type: ${kind}\nTone: ${tone}\nTopic: ${topic}`, opts));
  } catch (e) {
    send(res, 502, { error: e instanceof SyntaxError ? 'The model returned malformed output. Try again, or pick a larger local model.' : e.message });
  }
}

http.createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/api/generate') return api(req, res);
  if (req.method === 'GET' && req.url === '/api/config') {
    const models = await localModels();
    return send(res, 200, {
      demo: !KEY,
      serverKey: !!KEY,
      local: { available: models.length > 0, url: OLLAMA, models, defaultModel: pickModel(models) },
      defaultModel: MODEL
    });
  }
  if (req.method === 'GET' && req.url === '/api/models') {
    const models = await localModels(true);
    return send(res, 200, { models, defaultModel: pickModel(models) });
  }
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html'; else if (p === '/studio') p = '/studio.html';
  const file = path.normalize(path.join(PUB, p));
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(PORT, () => console.log(`Tidewater Studio running at http://localhost:${PORT}`));
