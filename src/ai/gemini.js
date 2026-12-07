// Conexión con Google Gemini (API REST generateContent). Sin dependencias extra: usa fetch de Node.
import { q } from '../db.js';
import { getSettings, HttpError } from '../util.js';

const BASE = (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
export const DEFAULT_MODEL = 'gemini-3.8-flash';
export const MODELS = [
  ['gemini-3.8-flash', 'Gemini 3.8 Flash · recomendado (rápido y con plan gratis)'],
  ['gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite · el más rápido y económico'],
  ['gemini-4-hydrogen', 'Gemini 4 Hydrogen · más inteligente, un poco más lento'],
];
export const MASK = '••••••••';

// Tiempos: cada intento tiene su tope y toda la consulta tiene un tope total (antes podía pasar de 4 minutos).
const ATTEMPT_MS = Number(process.env.GEMINI_ATTEMPT_MS) || 45000;
const TOTAL_MS = Number(process.env.GEMINI_TOTAL_MS) || 75000;
const BACKOFF_MS = process.env.GEMINI_BACKOFF_MS ? process.env.GEMINI_BACKOFF_MS.split(',').map(Number) : [1000, 3000];

// Cuánto "piensa" el modelo antes de responder. Menos razonamiento = respuestas mucho más rápidas.
const THINKING = { chat: 'low', mensaje: 'minimal', prueba: 'minimal', diagnostico: 'medium' };

export function aiConfig() {
  const s = getSettings();
  const key = String(process.env.GEMINI_API_KEY || s.ai_api_key || '').trim();
  return {
    key,
    keyFromEnv: !!process.env.GEMINI_API_KEY,
    enabled: s.ai_enabled !== false,
    model: String(s.ai_model || process.env.GEMINI_MODEL || DEFAULT_MODEL).trim(),
    roles: Array.isArray(s.ai_roles) ? s.ai_roles : ['tecnico', 'mostrador'],
    instructions: String(s.ai_instructions || '').trim(),
    photos: s.ai_photos !== false,
    thinking: ['minimal', 'low', 'medium', 'high', 'default'].includes(s.ai_thinking) ? s.ai_thinking : null,
    dailyLimit: Number.isFinite(Number(s.ai_daily_limit)) && s.ai_daily_limit !== '' && s.ai_daily_limit != null ? Number(s.ai_daily_limit) : 300,
  };
}
export const aiReady = (cfg = aiConfig()) => cfg.enabled && !!cfg.key;
export const aiAllowed = (user, cfg = aiConfig()) => !!user && aiReady(cfg) && (user.role === 'admin' || cfg.roles.includes(user.role));

function friendlyError(status, msg, model) {
  const m = String(msg || '');
  if (/api key|API_KEY_INVALID|api_key/i.test(m) && status < 500) return new HttpError(400, 'La clave de Gemini no es válida. Revisala en Configuración → Inteligencia artificial.');
  if (status === 403) { console.error('[ia] 403 de Gemini:', m.slice(0, 300)); return new HttpError(400, 'Google rechazó la clave de Gemini (sin permiso). Generá una nueva en aistudio.google.com/apikey.'); }
  if (status === 404) return new HttpError(400, `El modelo "${model}" no está disponible para tu clave. Elegí otro en Configuración → Inteligencia artificial.`);
  if (status === 429) return new HttpError(429, 'Se alcanzó el límite de uso de Gemini (el plan gratis tiene un tope por minuto y por día). Esperá un momento y probá de nuevo.');
  if (status >= 500) return new HttpError(424, 'Gemini está saturado o no responde en este momento. Probá de nuevo en unos segundos.');
  console.error(`[ia] error ${status} de Gemini:`, m.slice(0, 400));
  return new HttpError(424, 'Gemini no pudo procesar la consulta. Probá de nuevo o reformulala.');
}

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new HttpError(499, 'Consulta cancelada')); }, { once: true });
});

function thinkingFor(feature, cfg) {
  const lvl = cfg.thinking && cfg.thinking !== 'default' ? cfg.thinking : cfg.thinking === 'default' ? null : THINKING[feature];
  // Solo los modelos Gemini 3 en adelante aceptan "thinkingLevel"
  if (!lvl || !/^gemini-([3-9]|\d{2})/.test(cfg.model)) return null;
  return { thinkingLevel: lvl };
}

// Lee un flujo SSE de Gemini y arma la respuesta completa, avisando cada trozo de texto.
async function readStream(res, onText) {
  const parts = []; let finish; let usage = {}; let blockReason; let modelVersion;
  const dec = new TextDecoder(); let buf = '';
  const handle = (json) => {
    if (json.usageMetadata) usage = json.usageMetadata;
    if (json.modelVersion) modelVersion = json.modelVersion;
    if (json.promptFeedback?.blockReason) blockReason = json.promptFeedback.blockReason;
    const cand = json.candidates?.[0]; if (!cand) return;
    if (cand.finishReason) finish = cand.finishReason;
    for (const p of cand.content?.parts || []) {
      const last = parts[parts.length - 1];
      if (typeof p.text === 'string' && !p.functionCall && last && typeof last.text === 'string' && !last.functionCall && !!last.thought === !!p.thought) {
        last.text += p.text; if (p.thoughtSignature) last.thoughtSignature = p.thoughtSignature;
      } else parts.push({ ...p });
      if (typeof p.text === 'string' && !p.thought && p.text) onText?.(p.text);
    }
  };
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (line.startsWith('data:')) { try { handle(JSON.parse(line.slice(5).trim())); } catch { /* línea incompleta */ } }
    }
  }
  const tail = buf.trim(); if (tail.startsWith('data:')) { try { handle(JSON.parse(tail.slice(5).trim())); } catch { /* ignorar */ } }
  return { candidates: parts.length || finish ? [{ content: { role: 'model', parts }, finishReason: finish }] : [], usageMetadata: usage, promptFeedback: blockReason ? { blockReason } : undefined, modelVersion };
}

// Llama a Gemini. contents: historial en formato Gemini. tools: declaraciones de funciones.
// onText: si se pasa, la respuesta llega por streaming. signal: para cancelar. onRetry: avisa cuando reintenta.
export async function gemini({ system, contents, tools, json = false, toolMode, feature = 'chat', user, onText, signal, onRetry, maxOutputTokens = 8192 }) {
  const cfg = aiConfig();
  if (!cfg.key) throw new HttpError(400, 'Falta configurar la clave de Gemini (Configuración → Inteligencia artificial).');
  if (!cfg.enabled) throw new HttpError(400, 'La inteligencia artificial está desactivada en Configuración.');
  const body = { contents, generationConfig: { maxOutputTokens, temperature: json ? 0.4 : 0.5 } };
  let think = thinkingFor(feature, cfg);
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  if (tools?.length) {
    body.tools = [{ functionDeclarations: tools }];
    if (toolMode) body.toolConfig = { functionCallingConfig: { mode: toolMode } };
  }
  if (json) body.generationConfig.responseMimeType = 'application/json';
  const stream = typeof onText === 'function';
  const url = `${BASE}/v1beta/models/${encodeURIComponent(cfg.model)}:${stream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`;
  const deadline = AbortSignal.timeout(TOTAL_MS);
  let data; let lastErr; let sent = false; let tried = 0;
  for (let attempt = 0; attempt <= BACKOFF_MS.length; attempt++) {
    if (signal?.aborted) throw new HttpError(499, 'Consulta cancelada');
    if (think) body.generationConfig.thinkingConfig = think; else delete body.generationConfig.thinkingConfig;
    const sigs = [deadline, AbortSignal.timeout(ATTEMPT_MS)]; if (signal) sigs.push(signal);
    let res; tried++;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.key }, body: JSON.stringify(body), signal: AbortSignal.any(sigs) });
    } catch (e) {
      if (signal?.aborted) throw new HttpError(499, 'Consulta cancelada');
      lastErr = new HttpError(424, e.name === 'TimeoutError' ? 'Gemini tardó demasiado en responder. Probá de nuevo.' : 'No se pudo conectar con Gemini. Revisá la conexión a internet.');
      if (deadline.aborted) break;
      if (attempt < BACKOFF_MS.length) { onRetry?.('Reintentando la conexión con Gemini…'); await sleep(BACKOFF_MS[attempt], signal); }
      continue;
    }
    if (res.ok) {
      try {
        data = stream ? await readStream(res, (t) => { sent = true; onText(t); }) : await res.json().catch(() => ({}));
        lastErr = null; break;
      } catch (e) {
        if (signal?.aborted) throw new HttpError(499, 'Consulta cancelada');
        lastErr = new HttpError(424, 'Se cortó la conexión con Gemini. Probá de nuevo.');
        if (sent || deadline.aborted) break; // ya se mostró texto: no repetir
        continue;
      }
    }
    const err = await res.json().catch(() => ({}));
    const msg = err?.error?.message;
    // Si el modelo no acepta la configuración de razonamiento, se reintenta una vez sin ella
    if (res.status === 400 && think && /thinking/i.test(String(msg))) { think = null; attempt--; continue; }
    lastErr = friendlyError(res.status, msg, cfg.model);
    if (res.status !== 429 && res.status < 500) break;
    if (deadline.aborted || attempt >= BACKOFF_MS.length) break;
    const ra = Number(res.headers.get('retry-after'));
    const wait = Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 8000) : BACKOFF_MS[attempt];
    onRetry?.(res.status === 429 ? 'Gemini está ocupado, reintentando…' : 'Gemini no responde, reintentando…');
    await sleep(wait, signal);
  }
  if (lastErr) throw lastErr;

  const u = data.usageMetadata || {};
  try {
    q.run('INSERT INTO ai_usage(user_id,feature,model,tokens_in,tokens_out) VALUES(?,?,?,?,?)', user?.id ?? null, feature, data.modelVersion || cfg.model,
      u.promptTokenCount || 0, (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0));
  } catch { /* el registro de uso nunca debe romper la respuesta */ }

  const cand = data.candidates?.[0];
  if (!cand) {
    const reason = data.promptFeedback?.blockReason;
    throw new HttpError(424, reason ? `Gemini no quiso responder esta consulta (${reason}). Probá reformularla.` : 'Gemini no devolvió respuesta. Probá de nuevo.');
  }
  const parts = cand.content?.parts || [];
  return {
    content: { role: 'model', parts },
    text: parts.filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('').trim(),
    calls: parts.filter((p) => p.functionCall).map((p) => p.functionCall),
    finish: cand.finishReason,
    usage: u,
  };
}

// Intenta leer JSON aunque el modelo lo envuelva en ```json ... ```
export function parseJson(text) {
  const t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch { /* sigue */ }
  const a = t.indexOf('{'); const b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* sigue */ } }
  throw new HttpError(424, 'La respuesta de Gemini vino incompleta. Probá de nuevo.');
}
