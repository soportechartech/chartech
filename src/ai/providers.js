// Adaptadores de proveedores de IA. Todo el sistema habla un formato neutro y cada adaptador
// lo traduce a la API de su empresa (Google Gemini, OpenAI/ChatGPT, Anthropic/Claude, OpenRouter).
//
// Mensajes neutros:
//   { role: 'user', text, images: [{ mime, data(base64) }] }
//   { role: 'assistant', text, calls: [{ id, name, args }], raw }   (raw = contenido original del proveedor)
//   { role: 'tool', results: [{ id, name, result }] }
// Herramientas neutras: { name, description, parameters (JSON Schema tipo object) }
// Respuesta neutra: { text, calls, message (para reenviar en el historial), finish, usage: { in, out }, model }

const env = (k, d) => String(process.env[k] || d).replace(/\/+$/, '');
const BASES = {
  gemini: () => env('GEMINI_BASE_URL', 'https://generativelanguage.googleapis.com'),
  openai: () => env('OPENAI_BASE_URL', 'https://api.openai.com/v1'),
  anthropic: () => env('ANTHROPIC_BASE_URL', 'https://api.anthropic.com'),
  openrouter: () => env('OPENROUTER_BASE_URL', 'https://openrouter.ai/api/v1'),
};

let seq = 0;
const newId = () => `call_${Date.now().toString(36)}_${(seq++).toString(36)}`;
const hasProps = (p) => p && p.properties && Object.keys(p.properties).length > 0;
const safeJson = (s) => { if (s && typeof s === 'object') return s; try { return JSON.parse(s || '{}'); } catch { return {}; } };

// Cuánto "piensa" Gemini 3+ antes de responder. Menos razonamiento = respuestas mucho más rápidas.
const GEMINI_THINKING = { chat: 'low', mensaje: 'minimal', prueba: 'minimal', diagnostico: 'medium' };
function geminiThinkingFor(model, feature, pref) {
  const lvl = pref && pref !== 'default' ? pref : pref === 'default' ? null : GEMINI_THINKING[feature];
  if (!lvl || !/^gemini-([3-9]|\d{2})/.test(model)) return null;
  return { thinkingLevel: lvl };
}

// Lee un flujo SSE de Gemini y arma la respuesta completa, avisando cada trozo de texto.
export async function readGeminiStream(res, onText) {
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
  const tail = buf.trim();
  if (tail.startsWith('data:')) { try { handle(JSON.parse(tail.slice(5).trim())); } catch { /* ignorar */ } }
  return { candidates: parts.length || finish ? [{ content: { role: 'model', parts }, finishReason: finish }] : [], usageMetadata: usage, promptFeedback: blockReason ? { blockReason } : undefined, modelVersion };
}

// ---------------- Google Gemini ----------------
const gemini = {
  id: 'gemini', label: 'Google Gemini', short: 'Gemini',
  keyUrl: 'https://aistudio.google.com/apikey', keyHint: 'Empieza con AIza…',
  defaultModel: 'gemini-3.8-flash',
  prefer: [/^gemini-[\d.]+-flash$/, /flash(?!.*lite)/, /flash-lite/, /gemini/],
  async listModels(key, http) {
    const r = await http(`${BASES.gemini()}/v1beta/models?pageSize=1000`, { headers: { 'x-goog-api-key': key } });
    const skip = /(tts|image|live|embedding|transcribe|audio|aqa|robotics|computer-use|veo|imagen|banana|omni|genie|learnlm|gemma)/i;
    return (r.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => ({ id: String(m.name || '').replace(/^models\//, ''), label: m.displayName || m.name, created: null }))
      .filter((m) => /^gemini/i.test(m.id) && !skip.test(m.id))
      .map((m) => ({ ...m, vision: true, tools: true, version: parseFloat((m.id.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0) }));
  },
  build({ model, system, messages, tools, toolMode, json, stream = false, feature, thinking }) {
    const contents = [];
    for (const m of messages) {
      if (m.role === 'user') contents.push({ role: 'user', parts: [...(m.images || []).map((i) => ({ inlineData: { mimeType: i.mime, data: i.data } })), { text: m.text || ' ' }] });
      else if (m.role === 'assistant') {
        if (m.raw?.provider === 'gemini') contents.push(m.raw.data);
        else contents.push({ role: 'model', parts: [...(m.text ? [{ text: m.text }] : []), ...(m.calls || []).map((c) => ({ functionCall: { name: c.name, args: c.args || {} } }))] });
      } else if (m.role === 'tool') {
        contents.push({ role: 'user', parts: m.results.map((r) => ({ functionResponse: { name: r.name, ...(r.providerId ? { id: r.providerId } : {}), response: { result: r.result } } })) });
      }
    }
    const body = { contents, generationConfig: { maxOutputTokens: 8192 } };
    const think = thinking === false ? null : geminiThinkingFor(model, feature, thinking);
    if (think) body.generationConfig.thinkingConfig = think;
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    if (tools?.length) {
      // Gemini rechaza (o falla con error interno) cuando "parameters" es un objeto sin propiedades: se omite.
      body.tools = [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, ...(hasProps(t.parameters) ? { parameters: t.parameters } : {}) })) }];
      if (toolMode === 'none') body.toolConfig = { functionCallingConfig: { mode: 'NONE' } };
    }
    if (json) body.generationConfig.responseMimeType = 'application/json';
    return { url: `${BASES.gemini()}/v1beta/models/${encodeURIComponent(model)}:${stream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`, body };
  },
  headers: (key) => ({ 'x-goog-api-key': key }),
  readStream: readGeminiStream,
  parse(data, model) {
    const cand = data.candidates?.[0];
    if (!cand) {
      const reason = data.promptFeedback?.blockReason;
      return { blocked: reason ? `La IA no quiso responder esta consulta (${reason}). Probá reformularla.` : null, text: '', calls: [], usage: {} };
    }
    const parts = cand.content?.parts || [];
    const calls = parts.filter((p) => p.functionCall).map((p) => ({ id: newId(), providerId: p.functionCall.id, name: p.functionCall.name, args: p.functionCall.args || {} }));
    const text = parts.filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('').trim();
    const u = data.usageMetadata || {};
    return {
      text, calls, finish: cand.finishReason === 'SAFETY' ? 'safety' : cand.finishReason,
      message: { role: 'assistant', text, calls, raw: { provider: 'gemini', data: { role: 'model', parts } } },
      usage: { in: u.promptTokenCount || 0, out: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) }, model: data.modelVersion || model,
    };
  },
  errorMessage: (data) => data?.error?.message,
};

// ---------------- OpenAI (y compatibles: OpenRouter) ----------------
function openaiBuild(base, { model, system, messages, tools, toolMode, json }, extra = {}) {
  const msgs = [];
  if (system) msgs.push({ role: 'system', content: system });
  for (const m of messages) {
    if (m.role === 'user') {
      msgs.push(m.images?.length
        ? { role: 'user', content: [...m.images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mime};base64,${i.data}` } })), { type: 'text', text: m.text || ' ' }] }
        : { role: 'user', content: m.text || ' ' });
    } else if (m.role === 'assistant') {
      const calls = m.calls || [];
      msgs.push({ role: 'assistant', content: m.text || (calls.length ? null : ' '), ...(calls.length ? { tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args || {}) } })) } : {}) });
    } else if (m.role === 'tool') {
      for (const r of m.results) msgs.push({ role: 'tool', tool_call_id: r.id, content: JSON.stringify(r.result ?? null) });
    }
  }
  const body = { model, messages: msgs, ...extra };
  if (tools?.length) {
    body.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: hasProps(t.parameters) ? t.parameters : { type: 'object', properties: {} } } }));
    if (toolMode === 'none') body.tool_choice = 'none';
  }
  if (json) body.response_format = { type: 'json_object' };
  return { url: `${base}/chat/completions`, body };
}
function openaiParse(data, model) {
  const ch = data.choices?.[0];
  if (!ch) return { text: '', calls: [], usage: {} };
  const msg = ch.message || {};
  let text = msg.content;
  if (Array.isArray(text)) text = text.map((p) => p.text || '').join('');
  text = String(text || '').trim();
  const calls = (msg.tool_calls || []).filter((c) => c.function).map((c) => ({ id: c.id || newId(), name: c.function.name, args: safeJson(c.function.arguments) }));
  const u = data.usage || {};
  return {
    text, calls, finish: ch.finish_reason === 'content_filter' ? 'safety' : ch.finish_reason,
    message: { role: 'assistant', text, calls },
    usage: { in: u.prompt_tokens || 0, out: u.completion_tokens || 0 }, model: data.model || model,
  };
}
const openai = {
  id: 'openai', label: 'ChatGPT (OpenAI)', short: 'ChatGPT',
  keyUrl: 'https://platform.openai.com/api-keys', keyHint: 'Empieza con sk-…',
  defaultModel: '',
  prefer: [/^gpt-[\d.]+-mini$/, /^gpt-[\d.]+$/, /mini/, /^gpt/],
  async listModels(key, http) {
    const r = await http(`${BASES.openai()}/models`, { headers: { Authorization: `Bearer ${key}` } });
    const skip = /(audio|realtime|tts|transcribe|image|embedding|whisper|dall-e|moderation|search|instruct|codex|babbage|davinci|computer-use|sora|deep-research)/i;
    return (r.data || []).map((m) => ({ id: m.id, label: m.id, created: m.created || null }))
      .filter((m) => /^(gpt-|o\d|chatgpt)/i.test(m.id) && !skip.test(m.id))
      .map((m) => ({ ...m, vision: !/^gpt-3\.5/.test(m.id), tools: !/^chatgpt/.test(m.id) }));
  },
  build: (a) => openaiBuild(BASES.openai(), a),
  headers: (key) => ({ Authorization: `Bearer ${key}` }),
  parse: openaiParse,
  errorMessage: (data) => data?.error?.message,
};

const openrouter = {
  id: 'openrouter', label: 'OpenRouter (cientos de modelos)', short: 'OpenRouter',
  keyUrl: 'https://openrouter.ai/keys', keyHint: 'Empieza con sk-or-…',
  defaultModel: 'openrouter/auto',
  prefer: [/gemini.*flash/, /claude.*(sonnet|haiku)/, /gpt.*mini/, /auto/],
  async listModels(key, http) {
    // Verifica la clave (la lista de modelos es pública y no la valida)
    await http(`${BASES.openrouter()}/key`, { headers: { Authorization: `Bearer ${key}` } });
    const r = await http(`${BASES.openrouter()}/models`, { headers: { Authorization: `Bearer ${key}` } });
    return (r.data || [])
      .filter((m) => { const out = m.architecture?.output_modalities; return !out || out.includes('text'); })
      .map((m) => {
        const ins = m.architecture?.input_modalities || [];
        const free = Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0;
        return { id: m.id, label: `${m.name || m.id}${free ? ' · GRATIS' : ''}`, created: m.created || null, vision: ins.includes('image'), tools: (m.supported_parameters || []).includes('tools'), free };
      });
  },
  // require_parameters: OpenRouter solo enruta a servidores que soportan de verdad las herramientas.
  // Sin esto, algunos servidores ignoran las herramientas y el modelo las "escribe" como texto (<tool_call>…).
  build: (a) => openaiBuild(BASES.openrouter(), a, a.tools?.length ? { provider: { require_parameters: true } } : {}),
  headers: (key) => ({ Authorization: `Bearer ${key}`, 'HTTP-Referer': 'https://github.com/soportechartech/chartech', 'X-Title': 'CharTech' }),
  parse: openaiParse,
  errorMessage: (data) => data?.error?.metadata?.raw || data?.error?.message,
};

// ---------------- Anthropic (Claude) ----------------
const anthropic = {
  id: 'anthropic', label: 'Claude (Anthropic)', short: 'Claude',
  keyUrl: 'https://console.anthropic.com/settings/keys', keyHint: 'Empieza con sk-ant-…',
  defaultModel: '',
  prefer: [/sonnet/, /haiku/, /opus/, /claude/],
  async listModels(key, http) {
    const r = await http(`${BASES.anthropic()}/v1/models?limit=1000`, { headers: this.headers(key) });
    return (r.data || []).map((m) => ({ id: m.id, label: m.display_name || m.id, created: m.created_at ? Date.parse(m.created_at) / 1000 : null, vision: true, tools: true }));
  },
  build({ model, system, messages, tools, toolMode }) {
    const msgs = [];
    for (const m of messages) {
      if (m.role === 'user') msgs.push({ role: 'user', content: [...(m.images || []).map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: i.data } })), { type: 'text', text: m.text || ' ' }] });
      else if (m.role === 'assistant') {
        if (m.raw?.provider === 'anthropic') msgs.push({ role: 'assistant', content: m.raw.data });
        else msgs.push({ role: 'assistant', content: [...(m.text ? [{ type: 'text', text: m.text }] : []), ...(m.calls || []).map((c) => ({ type: 'tool_use', id: c.id, name: c.name, input: c.args || {} }))] });
      } else if (m.role === 'tool') msgs.push({ role: 'user', content: m.results.map((r) => ({ type: 'tool_result', tool_use_id: r.id, content: JSON.stringify(r.result ?? null) })) });
    }
    const body = { model, max_tokens: 8192, messages: msgs };
    if (system) body.system = system;
    if (tools?.length) {
      body.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: hasProps(t.parameters) ? t.parameters : { type: 'object', properties: {} } }));
      if (toolMode === 'none') body.tool_choice = { type: 'none' };
    }
    return { url: `${BASES.anthropic()}/v1/messages`, body };
  },
  headers: (key) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
  parse(data, model) {
    const blocks = data.content || [];
    const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
    const calls = blocks.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, args: b.input || {} }));
    const u = data.usage || {};
    return {
      text, calls, finish: data.stop_reason === 'refusal' ? 'safety' : data.stop_reason,
      message: { role: 'assistant', text, calls, raw: { provider: 'anthropic', data: blocks } },
      usage: { in: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0), out: u.output_tokens || 0 }, model: data.model || model,
    };
  },
  errorMessage: (data) => data?.error?.message,
};

export const PROVIDERS = { gemini, openai, anthropic, openrouter };
export const PROVIDER_LIST = Object.values(PROVIDERS).map((p) => ({ id: p.id, label: p.label, short: p.short, keyUrl: p.keyUrl, keyHint: p.keyHint }));

// Detecta la empresa por el formato de la clave
export function detectProvider(key) {
  const k = String(key || '').trim();
  if (/^AIza/.test(k)) return 'gemini';
  if (/^sk-ant-/.test(k)) return 'anthropic';
  if (/^sk-or-/.test(k)) return 'openrouter';
  if (/^sk-/.test(k)) return 'openai';
  return null;
}

// Ordena: recomendados primero (según preferencia del proveedor), luego más nuevos
export function sortModels(provider, models) {
  const p = PROVIDERS[provider];
  const rank = (m) => { const i = (p.prefer || []).findIndex((re) => re.test(m.id)); return i < 0 ? 99 : i; };
  const seen = new Set();
  return models.filter((m) => m.id && !seen.has(m.id) && seen.add(m.id))
    .sort((a, b) => (b.created || 0) - (a.created || 0) || (b.version || 0) - (a.version || 0) || a.id.localeCompare(b.id))
    .map((m, i) => ({ ...m, _i: i }))
    .sort((a, b) => (provider === 'openrouter' ? 0 : rank(a) - rank(b)) || a._i - b._i)
    .map(({ _i, version, ...m }) => m);
}

// ---------- Llamadas a herramientas escritas como texto ----------
// Algunos modelos (sobre todo gratuitos u open source vía OpenRouter) no usan la API de herramientas
// y escriben la llamada dentro del texto: <tool_call>{...}</tool_call>, <function=x>{...}</function>,
// [TOOL_CALLS][...], <|tool_call_begin|>… Esto las detecta, recupera las válidas y limpia el texto.
const TOOL_MARKUP = /<\/?(tool_call|tool_calls|function_call|function|arg_key|arg_value|tool_response|invoke|parameter)\b[^>]*>|<\|[a-z_]*tool[a-z_]*\|>|\[\/?TOOL_CALLS\]|<function=[^>]*>/i;
export const hasToolMarkup = (text) => TOOL_MARKUP.test(String(text || ''));
function tryJson(s) { try { return JSON.parse(s); } catch { return undefined; } }
export function extractTextCalls(text, toolNames = []) {
  const t = String(text || '');
  if (!hasToolMarkup(t)) return { text: t, calls: [], garbled: false };
  const names = new Set(toolNames);
  const calls = [];
  const push = (name, args) => {
    name = String(name || '').trim();
    if (!names.has(name)) return;
    if (typeof args === 'string') args = tryJson(args) ?? {};
    calls.push({ id: newId(), name, args: args && typeof args === 'object' && !Array.isArray(args) ? args : {} });
  };
  // <tool_call>{"name": "...", "arguments": {...}}</tool_call>  (Hermes / Qwen / DeepSeek)
  for (const m of t.matchAll(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi)) {
    const j = tryJson(m[1].replace(/<\/?arg_(?:key|value)>/g, ''));
    if (j && typeof j === 'object') push(j.name || j.function?.name, j.arguments ?? j.parameters ?? j.function?.arguments ?? {});
    else { const nm = m[1].match(/^\s*([a-z_][a-z0-9_]*)/i); if (nm) push(nm[1], {}); }
  }
  // <function=nombre>{...}</function>  (Llama)
  for (const m of t.matchAll(/<function=([a-z0-9_]+)>\s*([\s\S]*?)\s*<\/function>/gi)) push(m[1], m[2]);
  // [TOOL_CALLS][{"name":...,"arguments":...}]  (Mistral)
  for (const m of t.matchAll(/\[TOOL_CALLS\]\s*(\[[\s\S]*?\])(?=\s*(?:\[\/TOOL_CALLS\]|$))/g)) {
    const arr = tryJson(m[1]); if (Array.isArray(arr)) for (const c of arr) push(c?.name, c?.arguments ?? {});
  }
  const clean = t
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, '')
    .replace(/<function=[^>]*>[\s\S]*?<\/function>/gi, '')
    .replace(/\[TOOL_CALLS\][\s\S]*?(\[\/TOOL_CALLS\]|$)/g, '')
    .replace(/<\|[a-z_]*tool[a-z_]*\|>[\s\S]*?(<\|[a-z_]*tool[a-z_]*_end\|>|$)/gi, '')
    .replace(/<\/?(tool_call|tool_calls|function_call|function|arg_key|arg_value|tool_response|invoke|parameter)\b[^>]*>/gi, '')
    .replace(/\n{3,}/g, '\n\n').trim();
  return { text: clean, calls, garbled: !calls.length };
}
