# CharTech · Sistema de gestión para servicio técnico de celulares

Sistema propio para el local: órdenes de reparación, presupuestos, avisos por WhatsApp, stock de repuestos y accesorios, venta de mostrador, caja, cuentas corrientes, garantías, proveedores, agenda de turnos y reportes. Funciona en el navegador (PC, tablet o celular), con modo claro y oscuro.

---

## 1. Qué incluye

| Módulo | Qué hace |
|---|---|
| **Inicio** | Resumen del día: equipos en el taller, listos para retirar (con botón de aviso), atrasados, caja del día, turnos, stock bajo y presupuestos respondidos. |
| **Órdenes** | Ingreso del equipo con cliente, marca/modelo, IMEI, desbloqueo (PIN, contraseña o patrón dibujado), checklist de qué funciona, **diagrama del celular para marcar golpes y rayones**, fotos, técnico, prioridad, fecha prometida y seña. |
| **Tablero** | Vista tipo Trello: arrastrás la tarjeta al nuevo estado y te ofrece avisar al cliente. |
| **Avisos en 1 click** | Botón *Avisar estado* y *Presupuesto por WhatsApp*: abre WhatsApp con el mensaje armado y el link de seguimiento. También por email con tu logo. |
| **Seguimiento online** | Cada orden tiene un link y un QR: el cliente ve el estado, las fotos que marques como visibles y puede **aprobar o rechazar el presupuesto**. |
| **Impresión / PDF** | Orden de ingreso, presupuesto y comprobante de entrega en hoja A4, con QR. |
| **Cotizador rápido** | Elegís el modelo, tocás los arreglos y mandás el precio por WhatsApp en segundos. |
| **Lista de precios** | Precios por modelo y tipo de arreglo, con variantes (Original, OLED, Incell…), repuesto vinculado y **ajuste masivo por %**. |
| **Repuestos y accesorios** | Stock con mínimo, costo, precio, margen, ubicación, movimientos y alertas de stock bajo. Los repuestos se descuentan al usarlos en una orden. |
| **Venta mostrador** | Punto de venta para fundas, vidrios, cargadores… Descuenta stock y entra en caja. Permite fiado. |
| **Proveedores y compras** | Órdenes de compra, “agregar faltantes”, pedido por WhatsApp al proveedor y recepción que suma stock y actualiza costos. |
| **Caja** | Ingresos y egresos por medio de pago (efectivo, transferencia, Mercado Pago, tarjetas). |
| **Cuentas corrientes** | Saldos de clientes, cobros y recordatorio por WhatsApp. |
| **Garantías** | Vigentes, por vencer y vencidas; botón para ingresar un reclamo vinculado a la orden original. |
| **Agenda de turnos** | Semana con turnos, recordatorio por WhatsApp y “Recibir equipo” que crea la orden. |
| **Reportes** | Ingresos, egresos, ganancia bruta y neta, ticket promedio, arreglos más hechos, marcas, técnicos, etc. Exporta la caja a Excel (CSV). |
| **Configuración** | Datos del negocio, mensajes, estados de reparación, listas, email, usuarios y copias de seguridad. |

**Roles:** *Administrador* (todo), *Técnico* (órdenes, clientes, agenda, garantías; ve precios y stock pero no los modifica ni ve la caja) y *Mostrador* (lo del técnico + ventas, caja, cobros y cuentas corrientes).

---

## 2. Instalación en Windows 10 / 11

1. **Instalá Node.js** (el motor del sistema, gratis): entrá a <https://nodejs.org/es/download>, descargá la versión **LTS** para Windows (.msi) e instalala dejando todo como viene. Necesita la versión 22.13 o más nueva.
2. **Descomprimí** el ZIP de CharTech en una carpeta fija, por ejemplo `C:\CharTech` (no lo dejes en Descargas).
3. Hacé doble clic en **`INSTALAR.bat`**. Instala los componentes, crea el acceso directo **CharTech** en el Escritorio y te pregunta si querés que **arranque solo al prender la PC** (respondé **S**).
4. Se abre el navegador en `http://localhost:3000`: creá tu **usuario administrador**.

> Si Windows muestra un aviso del **Firewall** para “Node.js”, tocá **Permitir** (en redes privadas). Así podés entrar desde el celular.

### Uso diario

- **Abrir:** acceso directo *CharTech* del Escritorio (o `INICIAR CharTech.bat`). Si el sistema ya está funcionando, solo abre el navegador.
- **Arranque automático:** con el inicio automático activado, CharTech se inicia solo y **sin ventanas** cuando prendés la PC e iniciás sesión. Se activa o desactiva con `Inicio automatico - ACTIVAR.bat` / `DESACTIVAR.bat`.
- **Detener:** `DETENER CharTech.bat`.
- Si el sistema se cierra por un error, se vuelve a levantar solo a los 10 segundos.
- El registro de funcionamiento queda en `data\chartech.log`.

---

## 3. Primeros pasos recomendados

1. **Configuración → Negocio:** nombre, dirección, horario, WhatsApp y condiciones que salen impresas en la orden.
2. **Configuración → Usuarios:** creá un usuario para cada empleado con su rol.
3. **Lista de precios:** ya vienen cargados los tipos de arreglo más comunes y varios modelos. Elegí marca y modelo y escribí los precios (se guardan solos). Podés cargar *precios generales* que valen para todos los modelos.
4. **Repuestos y Accesorios:** cargá tu stock con costo, precio y stock mínimo.
5. **Configuración → Estados de reparación y Mensajes:** ajustá los textos de WhatsApp a tu estilo.
6. **Configuración → Email** (opcional): para mandar avisos y presupuestos por mail (ver sección 7).

---

## 4. Usarlo desde el celular o desde otra PC del local

Con la PC y el celular conectados **al mismo WiFi**:

1. Al iniciar, CharTech muestra la dirección de red (también la ves ejecutando `Permitir acceso desde celulares (como administrador).bat`). Es algo como `http://192.168.0.15:3000`.
2. Abrila en el navegador del celular. Podés agregarla a la pantalla de inicio (*Compartir → Agregar a pantalla de inicio*) y queda como una app.
3. Si no abre: hacé clic derecho en `Permitir acceso desde celulares (como administrador).bat` → **Ejecutar como administrador**, y fijate que la red WiFi de Windows esté marcada como **Privada**.

> Consejo: en el router, reservale una **IP fija** a la PC (opción “DHCP reservation” / “IP estática”) para que la dirección no cambie.

---

## 5. Avisos por WhatsApp (gratis)

Los botones de WhatsApp abren **WhatsApp Web o WhatsApp de escritorio** con el mensaje ya escrito y el número del cliente: solo tocás **Enviar**. No usa servicios pagos ni la API de Meta, así que no hay costo ni riesgo de bloqueo.

- Instalá **WhatsApp para Windows** (Microsoft Store) o dejá abierta la sesión de WhatsApp Web en la PC.
- Los números se guardan como los dicta el cliente (`11 2345 6789`, `011 15 2345-6789`…): el sistema los convierte solo al formato internacional de Argentina (`549…`).
- Los textos se editan en *Configuración → Mensajes* y *Estados de reparación*. Variables disponibles: `{cliente} {equipo} {codigo} {estado} {total} {saldo} {items} {link} {negocio} {direccion} {horario} {garantia}`.
- Los repuestos cargados con **precio $0** (incluidos en un servicio) no se muestran al cliente.

---

## 6. Impresión y PDF

Los botones **Imprimir** abren la hoja A4 en una pestaña nueva. Ahí podés **imprimirla** o, en la impresora, elegir **“Guardar como PDF”** para mandarla por WhatsApp o mail. El PDF lo genera el navegador (Chrome/Edge), por eso sale idéntico en cualquier PC.

---

## 7. Email con tu logo (Gmail gratis)

1. En tu cuenta de Google: *Seguridad* → activá la **Verificación en 2 pasos**.
2. Buscá **“Contraseñas de aplicaciones”** y creá una llamada *CharTech*. Google te da una clave de 16 letras.
3. En *Configuración → Email*: servidor `smtp.gmail.com`, puerto `587`, usuario = tu Gmail, contraseña = la clave de 16 letras. Guardá y tocá **Probar**.

---

## 8. Que el cliente vea el seguimiento desde su casa (link y QR)

Mientras CharTech está solo en la PC del local, el link de seguimiento funciona **dentro del WiFi del local**. Para que funcione desde cualquier lugar hay que publicarlo en internet de forma segura. La forma recomendada y **gratuita** es **Cloudflare Tunnel** (no hace falta abrir puertos del router ni tener IP fija).

### Opción A – Prueba rápida (gratis, sin cuenta)
1. Abrí *PowerShell* y ejecutá: `winget install --id Cloudflare.cloudflared`
2. Ejecutá: `cloudflared tunnel --url http://localhost:3000`
3. Te muestra una dirección tipo `https://algo-al-azar.trycloudflare.com`. Sirve para probar, pero **cambia cada vez** que lo reiniciás.

### Opción B – Permanente con dominio propio (recomendada)
Necesitás un dominio (por ejemplo `chartech.com.ar` en NIC Argentina o cualquier `.com`) agregado a una cuenta gratuita de Cloudflare.
1. En <https://one.dash.cloudflare.com> → *Networks* → *Tunnels* → **Create a tunnel** → *Cloudflared* → nombre `chartech`.
2. Elegí **Windows** y copiá el comando que muestra (`cloudflared.exe service install …`). Ejecutalo en PowerShell **como administrador**: queda instalado como servicio y arranca solo con la PC.
3. En *Public Hostname*: subdominio `seguimiento` (o el que quieras), tu dominio, tipo **HTTP**, URL `localhost:3000`.
4. En CharTech → *Configuración → Negocio* → **Dirección pública**: `https://seguimiento.tudominio.com.ar`. Desde ese momento los links y QR usan esa dirección.

> Todo el sistema queda protegido por usuario y contraseña; el cliente solo ve su orden con un link secreto. Usá contraseñas fuertes para los usuarios.

---

## 9. Copias de seguridad

- CharTech hace **una copia automática por día** y guarda las últimas 30 en `data\backups`. También podés crear una al instante en *Configuración → Respaldos* y descargarla.
- **Recomendado:** guardar las copias fuera de la PC. Instalá **Google Drive para escritorio** (o usá OneDrive), copiá `config.env.ejemplo` como **`config.env`** y poné, por ejemplo:
  ```
  BACKUP_DIR=G:\Mi unidad\CharTech-respaldos
  ```
  Reiniciá CharTech (`DETENER` y `INICIAR`).
- Las fotos de las órdenes están en `data\uploads`.
- **Restaurar:** detené CharTech, renombrá la copia elegida a `chartech.db`, reemplazá `data\chartech.db` (borrá también `chartech.db-wal` y `chartech.db-shm` si existen) e iniciá de nuevo.

---

## 10. Mudanza a la netbook-servidor o a una VPS

Todo lo importante está en la carpeta **`data`** (base de datos + fotos). Para mudarte: **detené CharTech**, copiá la carpeta `data` al equipo nuevo, instalá ahí y listo.

### Netbook con Windows
Igual que en la sección 2. Dejala siempre prendida, con el inicio automático activado, con **inicio de sesión automático** de Windows (`netplwiz`) y con la suspensión desactivada (*Configuración → Sistema → Energía → Nunca*). Desde las PCs y celulares del local entrás con `http://IP-de-la-netbook:3000`.

### Netbook o VPS con Linux (Ubuntu/Debian)
**Con Docker (lo más simple):**
```bash
# copiá la carpeta CharTech y tu carpeta data al servidor
docker compose up -d
```
**Sin Docker:** instalá Node.js 22.13+ (LTS), copiá CharTech a `/opt/chartech`, ejecutá `npm install --omit=dev` y usá el servicio de ejemplo `deploy/chartech.service`.

**Dominio y HTTPS en la VPS:** apuntá tu dominio a la IP de la VPS y usá **Caddy** con `deploy/Caddyfile.ejemplo` (HTTPS gratis y automático), o seguí usando Cloudflare Tunnel. Después cargá la *Dirección pública* en Configuración.

---

## 11. Problemas comunes

| Problema | Solución |
|---|---|
| Me olvidé la contraseña | En la carpeta de CharTech, abrí una terminal y ejecutá `npm run reset-password -- usuario nuevaClave` |
| “El puerto 3000 ya está en uso” | CharTech ya está abierto: entrá a `http://localhost:3000`. Para usar otro puerto poné `PORT=3001` en `config.env`. |
| No abre desde el celular | Mismo WiFi, red “Privada” y ejecutar `Permitir acceso desde celulares` como administrador. |
| WhatsApp no abre el chat | Instalá WhatsApp para Windows o iniciá sesión en web.whatsapp.com. Revisá que el número del cliente esté bien. |
| El email da error | Revisá la contraseña de aplicación de Gmail (sección 7) y tocá *Probar*. |
| Algo no funciona | Mirá `data\chartech.log`. |

---

## 12. Archivos

```
CharTech\
├─ INSTALAR.bat · INICIAR CharTech.bat · DETENER CharTech.bat
├─ Inicio automatico - ACTIVAR.bat / DESACTIVAR.bat
├─ Permitir acceso desde celulares (como administrador).bat
├─ config.env.ejemplo       ← configuración opcional (puerto, carpetas)
├─ data\                    ← TUS DATOS (se crea solo): chartech.db, uploads\, backups\
├─ public\                  ← pantallas del sistema
├─ src\ · server.js         ← servidor
├─ scripts\                 ← respaldo manual, cambio de contraseña
├─ windows\                 ← arranque sin ventanas
├─ Dockerfile · docker-compose.yml · deploy\   ← para netbook Linux / VPS
```

Tecnología: Node.js + SQLite integrado (sin instalar bases de datos), Express y una interfaz web sin dependencias externas: funciona sin internet dentro del local.
