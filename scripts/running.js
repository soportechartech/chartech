// Sale con código 0 si CharTech ya está funcionando en este equipo (lo usan los .bat de Windows)
const port = Number(process.env.PORT) || 3000;
try {
  const r = await fetch(`http://127.0.0.1:${port}/api/auth/status`, { signal: AbortSignal.timeout(2000) });
  process.exit(r.ok ? 0 : 1);
} catch { process.exit(1); }
