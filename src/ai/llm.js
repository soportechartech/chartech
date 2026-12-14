// Conexión con la IA elegida (Gemini, ChatGPT, Claude u OpenRouter) usando la clave de API de cada taller.
// Sin dependencias extra: usa fetch de Node. Reintenta errores temporales con espera creciente y,
// si el modelo principal sigue fallando, prueba con el modelo de respaldo configurado.
import { q } from '../db.js';
import { getSettings, setSetting, HttpError } from '../util.js';
import { PROVIDERS, PROVIDER_LIST, detectProvider, sortModels } from './providers.js';
import { encrypt, decrypt, isEncrypted } from './secret.js';

export { PROVIDER_LIST, detectProvider };
export const MASK = '••••••••';
const TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS) || 90000;
const DELAYS = (process.env.AI_RETRY_DELAYS || '1500,4000').split(',').map(Number);
const RETRY_STATUS = new Set([408, 409, 500, 502, 503, 504, 520, 522, 524, 529]);

// ---------- Configuración ----------
function envKey(provider) {
  if (process.env.AI_API_KEY) return String(process.env.AI_API_KEY).trim();
  if (provider === 'gemini' && process.env.GEMINI_API_KEY) return String(process.env.GEMINI_API_KEY).trim();
  return '';
}
export function aiConfig() {
  const s = getSettings();
  const envProv = process.env.AI_PROVIDER && PROVIDERS[process.env.AI_PROVIDER] ? process.env.AI_PROVIDER : null;
  let provider = envProv || (PROVIDERS[s.ai_provider] ? s.ai_provider : null);
  let key = ''; let keyError = false; let keyFromEnv = false;
  const ek = envKey(envProv || provider || (process.env.GEMINI_API_KEY ? 'gemini' : ''));
  if (ek) { key = ek; keyFromEnv = true; provider = provider || detectProvider(ek) || 'gemini'; }
  else {
    const plain = decrypt(s.ai_api_key);
    if (plain === null) keyError = true;
    else {
      key = plain.trim();
      // Claves guardadas por versiones anteriores (texto plano): se cifran la primera vez que se leen
      if (key && !isEncrypted(s.ai_api_key)) { try { setSetting('ai_api_key', encrypt(key)); } catch { /* sigue */ } }
    }
    provider = provider || detectProvider(key) || 'gemini';
  }
  const p = PROVIDERS[provider];
  const envModel = process.env.AI_MODEL || (provider === 'gemini' ? process.env.GEMINI_MODEL : '');
  return {
    provider, providerLabel: p.short, key, keyFromEnv, keyError,
    enabled: s.ai_enabled !== false,
    model: String(envModel || s.ai_model || p.defaultModel || '').trim(),
    fallback: String(s.ai_fallback_model || '').trim(),
    roles: Array.isArray(s.ai_roles) ? s.ai_roles : ['tecnico', 'mostrador'],
    instructions: String(s.ai_instructions || '').trim(),
    photos: s.ai_photos !== false,
    // Capacidades del modelo elegido (se guardan al elegirlo de la lista); si no se conocen se asume que sí
    vision: !(s.ai_model_caps?.model === (envModel || s.ai_model) && s.ai_model_caps?.vision === false),
    tools: !(s.ai_model_caps?.model === (envModel || s.ai_model) && s.ai_model_caps?.tools === false),
    thinking: ['minimal', 'low', 'medium', 'high', 'default'].includes(s.ai_thinking) ? s.ai_thinking : null,
    dailyLimit: Number.isFinite(Number(s.ai_daily_limit)) && s.ai_daily_limit !== '' && s.ai_daily_limit != null ? Number(s.ai_daily_limit) : 300,
  };
}
export const aiReady = (cfg = aiConfig()) => cfg.enabled && !!cfg.key && !!cfg.model;
export const aiAllowed = (user, cfg = aiConfig()) => !!user && aiReady(cfg) && (user.role === 'admin' || cfg.roles.includes(user.role));

// ---------- HTTP con reintentos ----------
class ApiError extends Error {
  constructor(status, detail, kind) { super(detail || `HTTP ${status}`); this.status = status; this.detail = detail || ''; this.kind = kind; }
}
const sleep = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(new HttpError(499, 'Consulta cancelada'));
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new HttpError(499, 'Consulta cancelada')); }, { once: true });
});
const retryAfter = (res) => { const v = Number(res.headers.get('retry-after')); return Number.isFinite(v) && v > 0 ? v * 1000 : 0; };

async function once(url, init, providerObj, deadline, { signal, onText } = {}) {
  if (signal?.aborted) throw new HttpError(499, 'Consulta cancelada');
  // Con deadline, cada llamada solo puede usar el tiempo que le queda a la consulta completa
  const left = deadline ? deadline - Date.now() : TIMEOUT_MS;
  if (left < 3000) throw new ApiError(0, 'timeout', 'timeout');
  const sigs = [AbortSignal.timeout(Math.min(TIMEOUT_MS, left))];
  if (signal) sigs.push(signal);
  let res;
  try { res = await fetch(url, { ...init, signal: sigs.length > 1 ? AbortSignal.any(sigs) : sigs[0] }); }
  catch (e) {
    if (signal?.aborted) throw new HttpError(499, 'Consulta cancelada');
    throw new ApiError(0, e.name === 'TimeoutError' ? 'timeout' : (e.cause?.code || e.message), e.name === 'TimeoutError' ? 'timeout' : 'network');
  }
  if (res.ok && onText && providerObj?.readStream) {
    let sent = false;
    try { return await providerObj.readStream(res, (t) => { sent = true; onText(t); }); }
    catch (e) {
      if (signal?.aborted) throw new HttpError(499, 'Consulta cancelada');
      const err = new ApiError(0, e.message || 'stream interrupted', sent ? 'stream_partial' : 'network');
      throw err;
    }
  }
  const data = await res.json().catch(() => ({}));
  // OpenRouter a veces responde 200 con un error adentro
  if (res.ok && !data?.error) return data;
  const status = res.ok ? Number(data.error?.code) || 502 : res.status;
  const err = new ApiError(status, providerObj?.errorMessage?.(data) || data?.error?.message || res.statusText);
  err.retryAfter = retryAfter(res);
  throw err;
}
// Reintenta errores temporales (servidor saturado, caído o red) con espera creciente.
async function withRetry(fn, deadline, { signal, onRetry, providerName } = {}) {
  let last;
  for (let i = 0; i <= DELAYS.length; i++) {
    if (signal?.aborted) throw new HttpError(499, 'Consulta cancelada');
    try { return await fn(); } catch (e) {
      if (e instanceof HttpError && e.status === 499) throw e;
      last = e;
      const temporary = RETRY_STATUS.has(e.status) || e.kind === 'network' || (e.status === 429 && (!e.retryAfter || e.retryAfter <= 8000));
      if (!temporary || e.kind === 'timeout' || e.kind === 'stream_partial' || i === DELAYS.length) break;
      const wait = Math.min(Math.max(DELAYS[i], e.retryAfter || 0), 10000);
      if (deadline && Date.now() + wait + 5000 > deadline) break; // no queda tiempo para otro intento
      onRetry?.(e.status === 429 ? `${providerName || 'La IA'} está ocupada, reintentando…` : `Reintentando la conexión con ${providerName || 'la IA'}…`);
      await sleep(wait, signal);
    }
  }
  throw last;
}

// Traduce el error a un mensaje claro, conservando el detalle técnico real para poder diagnosticar
function friendly(e, cfg, model) {
  const name = PROVIDERS[cfg.provider].short;
  const d = String(e.detail || '').replace(/\s+/g, ' ').slice(0, 220);
  const det = d ? ` (Detalle: ${e.status ? `${e.status} · ` : ''}${d})` : '';
  if (e.kind === 'timeout') return Object.assign(new HttpError(424, `${name} tardó demasiado en responder. Probá de nuevo, hacé una pregunta más concreta o elegí un modelo más rápido en Configuración → Inteligencia artificial.`), { timeout: true });
  if (e.kind === 'network' || e.kind === 'stream_partial') return new HttpError(424, `No se pudo conectar con ${name}. Revisá la conexión a internet.${det}`);
  if (e.status === 401 || /api key|api_key|invalid.*key|incorrect.*key|authentication/i.test(d)) return new HttpError(400, `La clave de ${name} no es válida o fue revocada. Revisala en Configuración → Inteligencia artificial.${det}`);
  if (e.status === 402 || /credit|billing|insufficient|quota exceeded/i.test(d)) return new HttpError(402, `La cuenta de ${name} no tiene saldo o crédito disponible.${det}`);
  if (e.status === 403) return new HttpError(400, `${name} rechazó la clave (sin permiso). Generá una nueva clave.${det}`);
  if (e.status === 404) return new HttpError(400, `El modelo "${model}" no está disponible para tu clave. Elegí otro en Configuración → Inteligencia artificial.${det}`);
  if (e.status === 429) return new HttpError(429, `Se alcanzó el límite de uso de ${name} (por minuto o por día). Esperá un momento y probá de nuevo.${det}`);
  if (e.status >= 500) return new HttpError(424, `${name} está saturado o con fallas en este momento (se reintentó varias veces). Probá de nuevo en unos segundos o configurá un modelo de respaldo.${det}`);
  return new HttpError(424, `${name} respondió con un error.${det}`);
}

function logUsage(user, feature, cfg, model, usage, error) {
  try {
    q.run('INSERT INTO ai_usage(user_id,feature,model,tokens_in,tokens_out,provider,error) VALUES(?,?,?,?,?,?,?)',
      user?.id ?? null, feature, model, usage?.in || 0, usage?.out || 0, cfg.provider, error ? String(error).slice(0, 500) : null);
  } catch { /* el registro de uso nunca debe romper la respuesta */ }
}

// ---------- Llamada principal ----------
// messages: formato neutro (ver providers.js). tools: [{ name, description, parameters }]. toolMode: 'none' para forzar texto.
export async function ai({ system, messages, tools, json = false, toolMode, feature = 'chat', user, cfg = aiConfig(), deadline, signal, onText, onRetry }) {
  if (cfg.keyError) throw new HttpError(400, 'No se pudo leer la clave de IA guardada (¿restauraste una copia de otra PC?). Volvé a pegarla en Configuración → Inteligencia artificial.');
  if (!cfg.key) throw new HttpError(400, 'Falta configurar la clave de IA (Configuración → Inteligencia artificial).');
  if (!cfg.enabled) throw new HttpError(400, 'La inteligencia artificial está desactivada en Configuración.');
  if (!cfg.model) throw new HttpError(400, 'Falta elegir el modelo de IA (Configuración → Inteligencia artificial).');
  const p = PROVIDERS[cfg.provider];
  // Los proveedores esperan que la conversación empiece con el usuario
  const msgs = [...messages]; while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  const canStream = typeof onText === 'function' && !!p.readStream;
  const run = async (model) => {
    const call = (thinking) => {
      const { url, body } = p.build({ model, system, messages: msgs, tools, toolMode, json, stream: canStream, feature, thinking });
      return withRetry(() => once(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...p.headers(cfg.key) }, body: JSON.stringify(body) }, p, deadline, { signal, onText: canStream ? onText : null }), deadline, { signal, onRetry, providerName: p.short });
    };
    let data;
    try { data = await call(cfg.thinking); }
    catch (e) {
      // Si el modelo no acepta thinkingConfig, se reintenta una vez sin esa opción
      if (e instanceof ApiError && e.status === 400 && /thinking/i.test(e.detail)) data = await call(false);
      else throw e;
    }
    return p.parse(data, model);
  };
  let out; let usedModel = cfg.model;
  try { out = await run(cfg.model); }
  catch (e) {
    if (e instanceof HttpError && e.status === 499) throw e;
    if (!(e instanceof ApiError)) throw e;
    const canFallback = cfg.fallback && cfg.fallback !== cfg.model && (e.status >= 500 || e.status === 404 || e.status === 429 || e.kind)
      && e.kind !== 'stream_partial' && (!deadline || deadline - Date.now() > 10000);
    console.error(`[ia] ${cfg.provider}/${cfg.model} falló: ${e.status || e.kind} ${e.detail}`);
    if (!canFallback) { logUsage(user, feature, cfg, cfg.model, null, `${e.status || e.kind} ${e.detail}`); throw friendly(e, cfg, cfg.model); }
    usedModel = cfg.fallback;
    try { out = await run(cfg.fallback); }
    catch (e2) {
      if (e2 instanceof HttpError && e2.status === 499) throw e2;
      if (!(e2 instanceof ApiError)) throw e2;
      console.error(`[ia] respaldo ${cfg.provider}/${cfg.fallback} falló: ${e2.status || e2.kind} ${e2.detail}`);
      logUsage(user, feature, cfg, cfg.fallback, null, `${e2.status || e2.kind} ${e2.detail}`);
      throw friendly(e2, cfg, cfg.fallback);
    }
  }
  if (out.blocked) { logUsage(user, feature, cfg, usedModel, out.usage, 'bloqueado'); throw new HttpError(424, out.blocked); }
  logUsage(user, feature, cfg, out.model || usedModel, out.usage, null);
  return { ...out, fallbackUsed: usedModel !== cfg.model, model: out.model || usedModel };
}

// ---------- Modelos disponibles para una clave ----------
export async function listModels(provider, key) {
  const p = PROVIDERS[provider];
  if (!p) throw new HttpError(400, 'Proveedor de IA desconocido');
  if (!key) throw new HttpError(400, 'Pegá la clave de API para ver los modelos');
  const http = (url, init = {}) => withRetry(() => once(url, { method: 'GET', ...init }, p));
  try {
    const models = await p.listModels(key, http);
    return sortModels(provider, models);
  } catch (e) {
    if (e instanceof ApiError) throw friendly(e, { provider }, '');
    throw e;
  }
}

// Intenta leer JSON aunque el modelo lo envuelva en ```json ... ```
export function parseJson(text) {
  const t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch { /* sigue */ }
  const a = t.indexOf('{'); const b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* sigue */ } }
  throw new HttpError(424, 'La respuesta de la IA vino incompleta. Probá de nuevo.');
}
