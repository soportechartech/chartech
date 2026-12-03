// Servidor SMTP de prueba (solo para tests). Soporta EHLO, STARTTLS, AUTH PLAIN/LOGIN, MAIL, RCPT y DATA.
// Registra todo para que los tests verifiquen qué recibió realmente, incluso si la autenticación viajó cifrada.
import net from 'node:net';
import tls from 'node:tls';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// Certificado autofirmado para 127.0.0.1 (se genera una vez por ejecución)
export function makeCert() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-cert-'));
  const key = path.join(dir, 'key.pem'); const cert = path.join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert), certPath: cert };
}

export function startFakeSmtp({ starttls = null, authFail = false, implicitTls = null } = {}) {
  const mails = []; const auths = []; const sessions = [];
  const handler = (raw) => {
    let sock = raw; let secure = !!implicitTls; let buf = ''; let mode = 'cmd'; let cur = { from: null, rcpt: [], data: '' };
    const sess = { commands: [] }; sessions.push(sess);
    const send = (l) => sock.write(l + '\r\n');
    const onData = (d) => {
      buf += d.toString('latin1');
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (mode === 'data') {
          if (line === '.') { mode = 'cmd'; mails.push({ ...cur, secure }); cur = { from: null, rcpt: [], data: '' }; send('250 2.0.0 OK queued'); } else cur.data += (line.startsWith('..') ? line.slice(1) : line) + '\r\n';
          continue;
        }
        if (mode === 'authlogin-user') { mode = 'authlogin-pass'; sess.user = Buffer.from(line, 'base64').toString(); send('334 UGFzc3dvcmQ6'); continue; }
        if (mode === 'authlogin-pass') { mode = 'cmd'; auths.push({ user: sess.user, pass: Buffer.from(line, 'base64').toString(), secure }); send(authFail ? '535 5.7.8 Credenciales malas secreto-del-servidor-xyz' : '235 2.7.0 OK'); continue; }
        sess.commands.push(line.split(' ')[0].toUpperCase());
        const [cmd, ...rest] = line.split(' '); const arg = rest.join(' ');
        switch (cmd.toUpperCase()) {
          case 'EHLO': case 'HELO':
            sock.write(`250-fake.local\r\n${starttls && !secure ? '250-STARTTLS\r\n' : ''}250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n`); break;
          case 'STARTTLS': {
            if (!starttls) { send('502 no'); break; }
            send('220 2.0.0 Ready');
            raw.removeListener('data', onData);
            const t = new tls.TLSSocket(raw, { isServer: true, key: starttls.key, cert: starttls.cert });
            t.on('data', onData); t.on('error', () => {}); sock = t; secure = true; break;
          }
          case 'AUTH': {
            const [mech, init] = arg.split(' ');
            if (mech.toUpperCase() === 'PLAIN') {
              const parts = Buffer.from(init || '', 'base64').toString().split('\u0000');
              auths.push({ user: parts[1], pass: parts[2], secure }); send(authFail ? '535 5.7.8 Credenciales malas secreto-del-servidor-xyz' : '235 2.7.0 OK');
            } else { mode = 'authlogin-user'; send('334 VXNlcm5hbWU6'); }
            break;
          }
          case 'MAIL': cur.from = arg; send('250 OK'); break;
          case 'RCPT': cur.rcpt.push(arg); send('250 OK'); break;
          case 'DATA': mode = 'data'; send('354 Go'); break;
          case 'RSET': cur = { from: null, rcpt: [], data: '' }; send('250 OK'); break;
          case 'QUIT': send('221 Bye'); sock.end(); break;
          default: send('250 OK');
        }
      }
    };
    raw.on('data', onData); raw.on('error', () => {});
    send('220 fake.local ESMTP');
  };
  const server = implicitTls ? tls.createServer({ key: implicitTls.key, cert: implicitTls.cert }, handler) : net.createServer(handler);
  return new Promise((res) => server.listen(0, '127.0.0.1', () => res({
    port: server.address().port, mails, auths, sessions,
    reset() { mails.length = 0; auths.length = 0; sessions.length = 0; },
    close: () => new Promise((r) => { server.close(() => r()); setTimeout(r, 200); }),
  })));
}
