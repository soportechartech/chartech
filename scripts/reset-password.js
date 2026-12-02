// Restablece la contraseña de un usuario: npm run reset-password -- usuario nuevaClave
import bcrypt from 'bcryptjs';
import { q } from '../src/db.js';
const [username, password] = process.argv.slice(2);
if (!username || !password) {
  console.log('Uso: npm run reset-password -- <usuario> <nueva contraseña>');
  console.log('Usuarios:', q.all('SELECT username, role, active FROM users').map((u) => `${u.username} (${u.role}${u.active ? '' : ', inactivo'})`).join(', ') || 'ninguno');
  process.exit(1);
}
if (password.length < 6) { console.log('La contraseña debe tener al menos 6 caracteres.'); process.exit(1); }
const u = q.get('SELECT id FROM users WHERE username=?', username);
if (!u) { console.log(`No existe el usuario "${username}".`); process.exit(1); }
q.run('UPDATE users SET password_hash=?, active=1 WHERE id=?', bcrypt.hashSync(password, 10), u.id);
q.run('DELETE FROM sessions WHERE user_id=?', u.id);
console.log(`Listo: la contraseña de "${username}" fue cambiada.`);
process.exit(0);
