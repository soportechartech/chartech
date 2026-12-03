// Conexión con Google Gemini (API REST generateContent). Sin dependencias extra: usa fetch de Node.
import { q } from '../db.js';
import { getSettings, HttpError } from '../util.js';

const BASE = (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
export const DEFAULT_MODEL = 'gemini-3.8-flash';
export const MODELS = [
  ['gemini-3.8-flash', 'Gemini 3.8 Flash · recomendado (rápido y con plan gratis)'],
  ['gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite · el más rápido y económico'],
  ['gemini-4-hydrogen', 'Gemini 4 Hydrogen · más inteligente, un poco más lento'],
  ['gemini-flash-latest', 'Último Flash disponible (alias automático de Google)'],
];
export const MASK = '••••••••';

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
  };
}
export const aiReady = (cfg = aiConfig()) => cfg.enabled && !!cfg.key;
export const aiAllowed = (user, cfg = aiConfig()) => !!user && aiReady(cfg) && (user.role === 'admin' || cfg.roles.includes(user.role));

function friendlyError(status, msg, model) {
  const m = String(msg || '');
  if (/api key|API_KEY_INVALID|api_key/i.test(m) && status < 500) return new HttpError(400, 'La clave de Gemini no es válida. Revisala en Configuración → Inteligencia artificial.');
  if (status === 403) return new HttpError(400, `Google rechazó la clave de Gemini (sin permiso). Generá una nueva en aistudio.google.com/apikey. Detalle: ${m.slice(0, 160)}`);
  if (status === 404) return new HttpError(400, `El modelo "${model}" no está disponible para tu clave. Elegí otro en Configuración → Inteligencia artificial.`);
  if (status === 429) return new HttpError(429, 'Se alcanzó el límite de uso de Gemini (el plan gratis tiene un tope por minuto y por día). Esperá un momento y probá de nuevo.');
  if (status >= 500) return new HttpError(424, 'Gemini está saturado o no responde en este momento. Probá de nuevo en unos segundos.');
  return new HttpError(424, `Gemini respondió con un error (${status}): ${m.slice(0, 300)}`);
}

// Llama a Gemini. contents: historial en formato Gemini. tools: declaraciones de funciones.
export async function gemini({ system, contents, tools, json = false, toolMode, feature = 'chat', user }) {
  const cfg = aiConfig();
  if (!cfg.key) throw new HttpError(400, 'Falta configurar la clave de Gemini (Configuración → Inteligencia artificial).');
  if (!cfg.enabled) throw new HttpError(400, 'La inteligencia artificial está desactivada en Configuración.');
  const body = { contents, generationConfig: {} };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  if (tools?.length) {
    body.tools = [{ functionDeclarations: tools }];
    if (toolMode) body.toolConfig = { functionCallingConfig: { mode: toolMode } };
  }
  if (json) body.generationConfig.responseMimeType = 'application/json';
  const url = `${BASE}/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`;
  let data; let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.key }, body: JSON.stringify(body), signal: AbortSignal.timeout(120000) });
    } catch (e) {
      lastErr = new HttpError(424, e.name === 'TimeoutError' ? 'Gemini tardó demasiado en responder. Probá de nuevo.' : 'No se pudo conectar con Gemini. Revisá la conexión a internet de la PC.');
      continue;
    }
    data = await res.json().catch(() => ({}));
    if (res.ok) { lastErr = null; break; }
    lastErr = friendlyError(res.status, data?.error?.message, cfg.model);
    if (res.status < 500) break; // solo reintenta errores temporales del servidor
    await new Promise((r) => setTimeout(r, 1500));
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
