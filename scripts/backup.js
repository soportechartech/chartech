// Crea una copia de seguridad manual: npm run backup
import { backupNow, listBackups } from '../src/backup.js';
import { BACKUP_DIR } from '../src/db.js';
const name = backupNow();
console.log(`Copia creada: ${name}`);
console.log(`Carpeta: ${BACKUP_DIR} (${listBackups().length} copias guardadas)`);
process.exit(0);
