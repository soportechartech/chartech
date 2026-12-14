// Servidor falso que imita las APIs de Gemini, OpenAI, Anthropic y OpenRouter (para pruebas sin internet ni claves reales).
import http from 'node:http';

export async function startFakeAi() {
  const log = { requests: [], emptyParams: 0 };
  const counters = {};
  const send = (res, status, body, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : {};
      const url = new URL(req.url, 'http://x');
      log.requests.push({ method: req.method, path: url.pathname, body, headers: req.headers });
      const p = url.pathname;
      // ---------- Gemini ----------
      if (p.startsWith('/gemini/')) {
        if (req.headers['x-goog-api-key'] !== 'AIzaGOOD') return send(res, 400, { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } });
        if (p === '/gemini/v1beta/models') return send(res, 200, { models: [
          { name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-3.8-flash-tts', displayName: 'TTS', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-embedding-2', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] },
        ] });
        const m = p.match(/models\/([^:]+):(generateContent|streamGenerateContent)$/);
        if (m) {
          const model = decodeURIComponent(m[1]);
          const isStream = m[2] === 'streamGenerateContent';
          for (const f of body.tools?.[0]?.functionDeclarations || []) if (f.parameters && !Object.keys(f.parameters.properties || {}).length) log.emptyParams++;
          counters[model] = (counters[model] || 0) + 1;
          if (model === 'gemini-down') return send(res, 503, { error: { code: 503, message: 'The model is overloaded. Please try again later.', status: 'UNAVAILABLE' } });
          if (model === 'gemini-flaky' && counters[model] <= 2) return send(res, 503, { error: { code: 503, message: 'The model is overloaded.', status: 'UNAVAILABLE' } });
          const last = body.contents[body.contents.length - 1];
          const hasResp = last.parts.some((x) => x.functionResponse);
          const wantsTool = body.tools && body.toolConfig?.functionCallingConfig?.mode !== 'NONE' && !hasResp && /resumen/i.test(JSON.stringify(last));
          const parts = wantsTool ? [{ functionCall: { name: 'resumen_taller', args: {} }, thoughtSignature: 'firma-123' }]
            : [{ text: hasResp ? `Listo (${model}): revisé el taller.` : body.generationConfig?.responseMimeType === 'application/json' ? '{"resumen":"Pin de carga","causas":[],"pruebas":[]}' : `OK, CharTech conectado (${model}).` }];
          if (isStream) {
            res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
            if (wantsTool) {
              res.end(`data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 }, modelVersion: model })}\n\n`);
              return;
            }
            const full = parts[0].text;
            const mid = Math.ceil(full.length / 2);
            res.write(`data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: full.slice(0, mid) }] } }] })}\n\n`);
            res.end(`data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: full.slice(mid) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 }, modelVersion: model })}\n\n`);
            return;
          }
          return send(res, 200, { candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 }, modelVersion: model });
        }
      }
      // ---------- OpenAI y OpenRouter ----------
      if (p.startsWith('/openai/') || p.startsWith('/openrouter/')) {
        const or = p.startsWith('/openrouter/');
        const good = or ? 'Bearer sk-or-GOOD' : 'Bearer sk-GOOD';
        if (req.headers.authorization !== good) return send(res, 401, { error: { message: 'Incorrect API key provided', type: 'invalid_request_error' } });
        if (p === '/openai/models') return send(res, 200, { data: [{ id: 'gpt-9-mini', created: 300 }, { id: 'gpt-9', created: 200 }, { id: 'text-embedding-3-small', created: 100 }, { id: 'gpt-9-realtime', created: 400 }, { id: 'whisper-1', created: 1 }] });
        if (p === '/openrouter/key') return send(res, 200, { data: { label: 'test' } });
        if (p === '/openrouter/models') return send(res, 200, { data: [
          { id: 'google/gemini-3.8-flash', name: 'Google: Gemini 3.8 Flash', created: 10, architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] }, supported_parameters: ['tools'], pricing: { prompt: '0.0000003', completion: '0.0000025' } },
          { id: 'some/free-model:free', name: 'Free model', created: 20, architecture: { input_modalities: ['text'], output_modalities: ['text'] }, supported_parameters: [], pricing: { prompt: '0', completion: '0' } },
          { id: 'some/image-gen', name: 'Image gen', created: 30, architecture: { input_modalities: ['text'], output_modalities: ['image'] }, pricing: { prompt: '0', completion: '0' } },
        ] });
        if (p.endsWith('/chat/completions')) {
          const msgs = body.messages; const last = msgs[msgs.length - 1];
          // Modelos que "escriben" las herramientas como texto en vez de usar la API (caso real con modelos de OpenRouter)
          const lastTxt = JSON.stringify(last.content);
          // Modelos lentos: "todo-lento" nunca responde a tiempo; "paso-lento" consulta una herramienta y después se cuelga
          if (/todo-lento|paso-lento/.test(JSON.stringify(msgs))) {
            const reply = (content, extra = {}, delay = 0) => setTimeout(() => { if (!res.writableEnded && !res.destroyed) send(res, 200, { model: body.model, choices: [{ message: { role: 'assistant', content, ...extra }, finish_reason: 'stop' }], usage: { prompt_tokens: 7, completion_tokens: 3 } }); }, delay);
            if (/todo-lento/.test(JSON.stringify(msgs))) return reply('tarde', {}, 30000);
            if (!body.tools) return reply(/DATOS DEL SISTEMA/.test(lastTxt) ? 'Respuesta final a tiempo con los datos.' : 'sin datos');
            if (last.role === 'user') return reply(null, { tool_calls: [{ id: 'c1', type: 'function', function: { name: 'resumen_taller', arguments: '{}' } }] });
            return reply('tarde', {}, 30000);
          }
          if (/texto-roto|texto-valido/.test(JSON.stringify(msgs))) {
            const reply = (content) => send(res, 200, { model: body.model, choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }], usage: { prompt_tokens: 7, completion_tokens: 3 } });
            if (!body.tools) return reply(/DATOS DEL SISTEMA/.test(lastTxt) ? 'Respuesta final con datos del taller.' : '1. Promociones por WhatsApp\n2. Reseñas en Google');
            if (/texto-roto/.test(lastTxt)) return reply('<tool_call>buscar_clientes_2</arg_value>\n</tool_call>\n<tool_call>estado_caja_1</arg_value></tool_call>');
            if (last.role === 'user') return reply('Voy a revisar. <tool_call>{"name": "resumen_taller", "arguments": {}}</tool_call>');
            return reply('Listo: revisé el taller con la herramienta.');
          }
          const wantsTool = body.tools && body.tool_choice !== 'none' && last.role === 'user' && /resumen/i.test(JSON.stringify(last.content));
          const message = wantsTool ? { role: 'assistant', content: null, tool_calls: [{ id: 'call_abc', type: 'function', function: { name: 'resumen_taller', arguments: '{}' } }] }
            : { role: 'assistant', content: last.role === 'tool' ? `Listo (${body.model}): revisé el taller.` : `OK, CharTech conectado (${body.model}).` };
          return send(res, 200, { model: body.model, choices: [{ message, finish_reason: wantsTool ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 7, completion_tokens: 3 } });
        }
      }
      // ---------- Anthropic ----------
      if (p.startsWith('/anthropic/')) {
        if (req.headers['x-api-key'] !== 'sk-ant-GOOD') return send(res, 401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
        if (!req.headers['anthropic-version']) return send(res, 400, { type: 'error', error: { message: 'falta anthropic-version' } });
        if (p === '/anthropic/v1/models') return send(res, 200, { data: [{ id: 'claude-haiku-9', display_name: 'Claude Haiku 9', created_at: '2026-10-01T00:00:00Z' }, { id: 'claude-sonnet-9', display_name: 'Claude Sonnet 9', created_at: '2026-11-01T00:00:00Z' }] });
        if (p === '/anthropic/v1/messages') {
          if (!body.max_tokens) return send(res, 400, { type: 'error', error: { message: 'max_tokens required' } });
          const last = body.messages[body.messages.length - 1];
          const isResult = Array.isArray(last.content) && last.content.some((c) => c.type === 'tool_result');
          const wantsTool = body.tools && body.tool_choice?.type !== 'none' && !isResult && /resumen/i.test(JSON.stringify(last.content));
          const content = wantsTool ? [{ type: 'tool_use', id: 'toolu_1', name: 'resumen_taller', input: {} }] : [{ type: 'text', text: isResult ? `Listo (${body.model}): revisé el taller.` : `OK, CharTech conectado (${body.model}).` }];
          return send(res, 200, { model: body.model, content, stop_reason: wantsTool ? 'tool_use' : 'end_turn', usage: { input_tokens: 8, output_tokens: 4 } });
        }
      }
      send(res, 404, { error: { message: `ruta falsa no encontrada: ${p}` } });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base, log, counters,
    env: { GEMINI_BASE_URL: `${base}/gemini`, OPENAI_BASE_URL: `${base}/openai`, ANTHROPIC_BASE_URL: `${base}/anthropic`, OPENROUTER_BASE_URL: `${base}/openrouter`, AI_RETRY_DELAYS: '30,30' },
    stop: () => new Promise((r) => server.close(r)),
  };
}
