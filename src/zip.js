// Utilidad mínima y estándar de archivos ZIP (PKZIP 2.0) sin dependencias externas.
// Usa zlib nativo de Node 22 (deflateRawSync, inflateRawSync, crc32).
import zlib from 'node:zlib';

const MAX_ENTRIES = 5000;
const MAX_TOTAL_BYTES = 250 * 1024 * 1024; // 250 MB máximo al descomprimir (anti zip-bomb)

function dosTimeDate(d = new Date()) {
  const time = ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((d.getSeconds() >> 1) & 0x1f);
  const year = Math.max(1980, d.getFullYear()) - 1980;
  const date = ((year & 0x7f) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f);
  return { time, date };
}

/**
 * Crea un buffer ZIP estándar a partir de una lista de entradas { name, data, compress }.
 */
export function createZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  const { time, date } = dosTimeDate();

  for (const e of entries) {
    const name = String(e.name || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!name || name.includes('..') || name.includes('\0')) throw new Error(`Nombre inválido en ZIP: ${name}`);
    const nameBuf = Buffer.from(name, 'utf8');
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data);
    const crc = zlib.crc32(raw) >>> 0;
    const useDeflate = e.compress !== false && raw.length > 64;
    const comp = useDeflate ? zlib.deflateRawSync(raw, { level: 6 }) : raw;
    const method = useDeflate && comp.length < raw.length ? 8 : 0;
    const payload = method === 8 ? comp : raw;

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0); // Local file header signature
    local.writeUInt16LE(20, 4); // Version needed (2.0)
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28); // Extra length
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0); // Central directory signature
    central.writeUInt16LE(20, 4); // Version made by
    central.writeUInt16LE(20, 6); // Version needed
    central.writeUInt16LE(0x0800, 8); // UTF-8 flag
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30); // Extra
    central.writeUInt16LE(0, 32); // Comment
    central.writeUInt16LE(0, 34); // Disk start
    central.writeUInt16LE(0, 36); // Internal attrs
    central.writeUInt32LE(0, 38); // External attrs
    central.writeUInt32LE(offset, 42); // Local header offset
    nameBuf.copy(central, 46);

    locals.push(local, payload);
    centrals.push(central);
    offset += local.length + payload.length;
  }

  const cdBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, cdBuf, eocd]);
}

/**
 * Extrae las entradas de un buffer ZIP validando firmas, CRC32, rutas seguras y límites de tamaño.
 */
export function extractZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error('Archivo ZIP inválido o truncado');
  // Buscar EOCD desde el final (máximo 65557 bytes hacia atrás por comentario ZIP)
  const minPos = Math.max(0, buf.length - 65557);
  let eocdPos = -1;
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocdPos = i; break; }
  }
  if (eocdPos < 0) throw new Error('El archivo no es un ZIP válido');

  const count = buf.readUInt16LE(eocdPos + 10);
  const cdSize = buf.readUInt32LE(eocdPos + 12);
  const cdOffset = buf.readUInt32LE(eocdPos + 16);
  if (count > MAX_ENTRIES) throw new Error('El archivo ZIP tiene demasiados archivos');
  if (cdOffset + cdSize > eocdPos) throw new Error('Directorio central del ZIP corrupto');

  const out = [];
  let pos = cdOffset;
  let totalBytes = 0;

  for (let i = 0; i < count; i++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) throw new Error('Entrada de directorio ZIP inválida');
    const method = buf.readUInt16LE(pos + 10);
    const expectedCrc = buf.readUInt32LE(pos + 16);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8').replace(/\\/g, '/');
    pos += 46 + nameLen + extraLen + commentLen;

    if (!name || name.endsWith('/')) continue; // carpetas vacías
    if (name.startsWith('/') || name.includes('..') || name.includes('\0')) throw new Error(`Ruta no permitida en el ZIP: ${name}`);

    totalBytes += uncompSize;
    if (totalBytes > MAX_TOTAL_BYTES) throw new Error('El archivo ZIP supera el tamaño máximo permitido');

    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('Encabezado local ZIP inválido');
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    if (dataStart + compSize > buf.length) throw new Error('Contenido ZIP truncado');

    const slice = buf.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === 0) data = Buffer.from(slice);
    else if (method === 8) data = zlib.inflateRawSync(slice, { maxOutputLength: MAX_TOTAL_BYTES });
    else throw new Error(`Método de compresión ZIP no soportado (${method})`);

    if (data.length !== uncompSize) throw new Error(`Tamaño inconsistente en ${name}`);
    if ((zlib.crc32(data) >>> 0) !== expectedCrc) throw new Error(`Archivo dañado en el ZIP (CRC): ${name}`);
    out.push({ name, data });
  }
  return out;
}
