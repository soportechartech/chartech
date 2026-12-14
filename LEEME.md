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
| **Equipos en venta** | Celulares, tablets y notebooks nuevos o usados para vender: costo, precio, ficha pública, reservas y venta con caja. Los usados comprados a particulares quedan en la agenda **Vendedores de usados** (no se mezclan con los clientes). |
| **Marcas y modelos** | Lista de marcas y modelos Android más comunes de Latinoamérica (celulares, tablets, notebooks y PC) para elegir con dos o tres letras al recibir equipos, cargar repuestos o equipos en venta. Aprende los modelos que usás y los reconoce por el IMEI. |
| **Asistente con IA** | Funciona con **Google Gemini, ChatGPT (OpenAI), Claude (Anthropic) u OpenRouter**, con tu propia clave. Chat que consulta tus datos reales (órdenes, stock, precios, caja, finanzas), diagnóstico de órdenes con fotos, mejora de mensajes al cliente, análisis de reportes y “¿Qué compro?”. Ver sección 9. |
| **Configuración** | Datos del negocio, mensajes, estados de reparación, listas, email, usuarios y copias de seguridad. |

**Roles:** *Administrador* (todo), *Técnico* (órdenes, clientes, agenda, garantías; ve precios y stock pero no los modifica ni ve la caja) y *Mostrador* (lo del técnico + ventas, caja, cobros y cuentas corrientes).


### Recibir equipos rápido

- **Tipo de equipo:** al crear la orden elegís *Celular, Tablet, Notebook, PC u Otro*. Cada tipo tiene su propio **checklist de ingreso** (por ejemplo, la notebook pide teclado, touchpad, bisagras…) y sus fallas y accesorios típicos. Los checklists se cambian en *Configuración → Listas*.
- **Marca y modelo de una lista:** escribí *a15*, *g24* o *note 13* y elegí con el mouse o con ↑ ↓ Enter. También encuentra por código de modelo (por ejemplo *SM-A155M*). Si el modelo no está, aparece **Agregar a la lista** y queda guardado para la próxima.
- **IMEI:** cuando cargás un equipo con IMEI, CharTech aprende a qué modelo corresponde. La próxima vez que escanees un IMEI de ese mismo modelo, la marca y el modelo se completan solos.
- **Botones rápidos:** debajo de *Falla*, *Accesorios* y *Color* hay botones de un toque (por ejemplo *No carga*, *Pantalla rota*, *Chip*, *Funda*). Se editan en *Configuración → Listas*.
- **Repuestos y accesorios:** en *Compatible con* elegís uno o varios modelos de la lista; el nombre del producto se arma solo (por ejemplo *Módulo Samsung Galaxy A15 OLED*). Al agregar un repuesto a una orden, primero aparecen los **compatibles** con ese equipo.
- *Configuración → Marcas y modelos*: buscar, agregar, corregir, ocultar los que no uses o volver a mostrarlos.

---

## 2. Instalación en Windows 10 / 11

1. **Instalá Node.js** (el motor del sistema, gratis): entrá a <https://nodejs.org/es/download>, descargá la versión **LTS** para Windows (.msi) e instalala dejando todo como viene. Necesita la versión 22.13 o más nueva (funciona en Windows 10 y 11; no en Windows 7 u 8).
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

Mientras CharTech está solo en el equipo del local, el link de seguimiento funciona **dentro del WiFi del local**. Para que funcione desde cualquier lugar (y para que vos entres desde afuera) hay que publicarlo en internet. Hay dos caminos, sin abrir puertos del router ni tener IP fija:

| | Tailscale Funnel | Cloudflare Tunnel |
|---|---|---|
| Costo | **Gratis** | Gratis + dominio propio (`.com.ar` en NIC Argentina, pago anual) |
| Dirección | `https://chartech.tailXXXX.ts.net` (fija) | `https://app.tudominio.com.ar` |
| HTTPS | Automático | Automático |

### Opción recomendada – Tailscale Funnel (gratis, dirección fija)

**1) Crear la cuenta:** entrá a <https://login.tailscale.com/start>, registrate (por ejemplo con el Google del local) y elegí el plan gratis **Personal**.

**2) Instalar Tailscale en la netbook** (Debian; en la consola o por SSH):
```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
```
`tailscale up` muestra un link `https://login.tailscale.com/a/...`: abrilo en la PC o el celular, iniciá sesión con la misma cuenta y aprobá el equipo.

**Importante – que no se desconecte a los 6 meses:** en <https://login.tailscale.com/admin/machines>, en la fila de la netbook tocá **⋯ → Disable key expiry**. Si no lo hacés, Tailscale pide volver a iniciar sesión cada 180 días y mientras tanto el link deja de funcionar.

**3) Elegir el nombre (antes de publicar):** en <https://login.tailscale.com/admin/dns> → *Tailnet name* podés cambiar el nombre al azar (`tailXXXX`) por otro más fácil. Hacelo **ahora**: si lo cambiás después, los links ya enviados dejan de funcionar.

**4) Publicar CharTech:**
```bash
sudo tailscale funnel --bg 3000
```
La primera vez muestra otro link para **habilitar Funnel**: abrilo, aprobá y volvé a ejecutar el mismo comando. Al final aparece la dirección: `Available on the internet: https://chartech.tailXXXX.ts.net`. Con `--bg` queda activo para siempre, también después de reiniciar. Para revisarlo: `tailscale funnel status`.

**5) Cargarla en CharTech:** *Configuración → Negocio → Dirección pública* → `https://chartech.tailXXXX.ts.net` (sin barra al final) → Guardar. Desde ahí los links de WhatsApp, los QR impresos y los emails usan esa dirección.

**6) Probar:** con el celular **sin WiFi** (datos móviles) abrí la dirección: tiene que aparecer el login de CharTech (la primera vez puede tardar hasta 10 minutos). Mandate un *Avisar estado* por WhatsApp y abrí el link de seguimiento.

> - El tráfico por Funnel tiene un límite de velocidad: alcanza de sobra para el seguimiento y el uso diario; subir muchas fotos desde afuera puede ir más lento.
> - Bonus: instalando la app **Tailscale** en tu celular con la misma cuenta podés entrar por SSH a la netbook desde cualquier lugar.
> - Para dejar de publicar: `sudo tailscale funnel --https=443 off` (o `sudo tailscale funnel reset`).
> - En Windows también funciona: instalá Tailscale desde <https://tailscale.com/download/windows> y ejecutá `tailscale funnel --bg 3000` en una consola **como administrador**.

### Alternativa – Prueba rápida con Cloudflare (gratis, sin cuenta; la dirección cambia en cada reinicio)
1. Abrí *PowerShell* y ejecutá: `winget install --id Cloudflare.cloudflared`
2. Ejecutá: `cloudflared tunnel --url http://localhost:3000`
3. Te muestra una dirección tipo `https://algo-al-azar.trycloudflare.com`. Sirve para probar, pero **cambia cada vez** que lo reiniciás.

### Alternativa – Cloudflare Tunnel con dominio propio
Necesitás un dominio (por ejemplo `chartech.com.ar` en NIC Argentina o cualquier `.com`) agregado a una cuenta gratuita de Cloudflare.
1. En <https://one.dash.cloudflare.com> → *Networks* → *Tunnels* → **Create a tunnel** → *Cloudflared* → nombre `chartech`.
2. Elegí tu sistema (**Debian 64-bit** en la netbook, o **Windows**) y copiá el comando que muestra (termina en `service install …`). Ejecutalo (en Windows, en PowerShell **como administrador**): queda instalado como servicio y arranca solo.
3. En *Public Hostname*: subdominio `seguimiento` (o el que quieras), tu dominio, tipo **HTTP**, URL `localhost:3000`.
4. En CharTech → *Configuración → Negocio* → **Dirección pública**: `https://seguimiento.tudominio.com.ar`. Desde ese momento los links y QR usan esa dirección.

> Todo el sistema queda protegido por usuario y contraseña; el cliente solo ve su orden con un link secreto. Usá contraseñas fuertes para los usuarios.

---

## 9. Asistente con inteligencia artificial

CharTech se puede conectar con la IA que prefieras: **Google Gemini**, **ChatGPT (OpenAI)**, **Claude (Anthropic)** u **OpenRouter** (una sola clave para cientos de modelos). Cada taller usa **su propia clave**. Es opcional: si no cargás una clave, el sistema funciona igual que siempre.

### Activarlo (5 minutos)

1. Sacá una clave de API en la empresa que elijas:
   - Google Gemini (tiene plan gratis): **https://aistudio.google.com/apikey** → *Create API key* (empieza con `AIza…`).
   - ChatGPT / OpenAI: **https://platform.openai.com/api-keys** (empieza con `sk-…`; requiere saldo cargado).
   - Claude / Anthropic: **https://console.anthropic.com/settings/keys** (empieza con `sk-ant-…`; requiere saldo cargado).
   - OpenRouter: **https://openrouter.ai/keys** (empieza con `sk-or-…`; tiene algunos modelos gratis).
2. En CharTech: *Configuración → Inteligencia artificial* → pegá la clave. La empresa se reconoce sola por el formato de la clave.
3. Tocá **Ver modelos disponibles**: aparece la lista real de modelos que tu clave puede usar. Elegí el **modelo principal** y, si querés, un **modelo de respaldo** (se usa solo cuando el principal está saturado o falla).
4. **Guardar** y **Probar conexión**. Si dice *Conectado*, arriba aparece el botón **Asistente IA** (también se abre con **Ctrl + J**).

> La clave se guarda **cifrada** en la base de datos. Si restaurás una copia de seguridad en otra PC, tenés que volver a pegar la clave.
>
> Alternativa: en lugar de cargarla en pantalla, podés poner `AI_API_KEY=tu_clave` (y opcionalmente `AI_PROVIDER=` y `AI_MODEL=`) en `config.env` (tiene prioridad). `GEMINI_API_KEY` de la versión anterior sigue funcionando.

### Qué hace

| Dónde | Qué te ayuda a hacer |
|---|---|
| **Asistente IA** (botón de arriba) | Preguntale lo que quieras del negocio en castellano: *“¿qué tengo atrasado?”*, *“¿cómo viene el mes contra el anterior?”*, *“¿cuánto cobro un módulo de A32?”*, *“¿quién me debe plata?”*, *“¿cuántos vidrios templados me quedan?”*. Responde con los **datos reales** del sistema y con links a las órdenes. Podés adjuntar una foto (por ejemplo, de una placa) y pedirle que arme un WhatsApp para un cliente: te deja el botón listo y vos lo enviás. |
| **Orden → Diagnóstico IA** | Lee la falla, el checklist, los daños marcados, las fotos y reparaciones parecidas que ya hiciste, y propone causas probables, qué revisar primero, el arreglo con **precio de tu lista** (lo agregás a la orden con un click), el texto para el cliente y una nota interna. |
| **Orden → Preguntar** | Abre el asistente con esa orden como contexto. |
| **Mensaje al cliente → Mejorar con IA** | Reescribe el WhatsApp/email: más amable, más corto, formal, corregir ortografía u ofrecer un accesorio. Con *Deshacer* volvés al original. |
| **Inicio → Resumen con IA** | Qué tenés pendiente hoy y qué conviene priorizar. |
| **Reportes → Analizar con IA** | Cómo viene el período comparado con el anterior y recomendaciones concretas. |
| **Repuestos / Accesorios → ¿Qué compro?** | Lista de compras según stock mínimo y lo que más se vende, agrupada por proveedor. |

En *Configuración → Inteligencia artificial* también podés: cambiar de empresa o de modelo, apagar la IA, elegir qué roles la usan (el administrador siempre puede), si se mandan las fotos en el diagnóstico, escribir **instrucciones para el asistente** (tus proveedores, garantías, horarios, qué no reparás…) ver cuántas consultas se usaron en el mes y los **últimos errores** con el detalle que devolvió la empresa de IA.

### Seguridad y privacidad

- El asistente **solo lee** datos. No modifica órdenes, stock ni caja: los cambios los hacés vos tocando un botón.
- Cada usuario solo puede consultar lo que su rol permite: un **técnico no puede preguntar por la caja ni las ganancias**.
- A la empresa de IA **nunca** se le envían teléfonos, emails, DNI, direcciones, IMEI, claves o patrones de desbloqueo, ni contraseñas. Sí se envían nombres de clientes, equipos, fallas, precios y montos para poder responder.
- En los **planes gratis** (por ejemplo el de Gemini o los modelos gratis de OpenRouter) la empresa puede usar las consultas para mejorar sus productos. En los planes pagos, en general, no. Revisá las condiciones de la empresa que elijas.
- La IA puede equivocarse: revisá precios y montos importantes antes de usarlos.

### Límites y costo

- Cada empresa cobra por uso según el modelo; el costo lo paga el taller con su clave. El plan gratis de Gemini alcanza de sobra para un local, pero tiene un límite por minuto y por día.
- Si el modelo está **saturado**, CharTech reintenta solo dos veces y, si configuraste un modelo de respaldo, lo usa. Si igual falla, el mensaje muestra el motivo real (por ejemplo *503 · The model is overloaded* o *límite de consultas*), y queda registrado en *Configuración → Inteligencia artificial → Últimos errores*.
- La IA necesita **internet**; el resto de CharTech sigue funcionando sin conexión.

---

## 10. Copias de seguridad

- CharTech hace **una copia automática por día** y guarda las últimas 30 en `data\backups`. También podés crear una al instante en *Configuración → Respaldos* y descargarla.
- **Recomendado:** guardar las copias fuera de la PC. Instalá **Google Drive para escritorio** (o usá OneDrive), copiá `config.env.ejemplo` como **`config.env`** y poné, por ejemplo:
  ```
  BACKUP_DIR=G:\Mi unidad\CharTech-respaldos
  ```
  Reiniciá CharTech (`DETENER` y `INICIAR`).
- Las fotos de las órdenes están en `data\uploads`.
- **Restaurar:** detené CharTech, renombrá la copia elegida a `chartech.db`, reemplazá `data\chartech.db` (borrá también `chartech.db-wal` y `chartech.db-shm` si existen) e iniciá de nuevo.

---

## 11. Mudanza a la netbook-servidor o a una VPS

Todo lo importante está en la carpeta **`data`** (base de datos + fotos). Para mudarte: **detené CharTech**, copiá la carpeta `data` al equipo nuevo, instalá ahí y listo.

> **Windows 7 / 8 / 8.1 no sirven:** CharTech necesita Node.js 22.13 o más nuevo, que solo funciona en Windows 10 o 11. En equipos viejos usá Debian (abajo).

### Netbook con Windows 10 / 11
Igual que en la sección 2. Dejala siempre prendida, con el inicio automático activado, con **inicio de sesión automático** de Windows (`netplwiz`) y con la suspensión desactivada (*Configuración → Sistema → Energía → Nunca*). Desde las PCs y celulares del local entrás con `http://IP-de-la-netbook:3000`.

### Netbook vieja con Debian (recomendado: Conectar Igualdad G4, Intel Atom, 2 GB de RAM)

**Debian 13 sin escritorio** es lo más liviano y estable para estos equipos: el sistema usa unos 150 MB de RAM y CharTech menos de 100 MB. Sin entorno gráfico se evitan además los problemas de video del Atom (GMA 3600). Bonus: la batería de la netbook funciona como UPS si se corta la luz.

> Antes de empezar: si la netbook tiene el **bloqueo de Conectar Igualdad** (pide certificado al arrancar), primero hay que liberarla.

#### 1) Instalar Debian
1. En otra PC, descargá **Debian 13 netinst amd64** desde <https://www.debian.org/download> y grabalo en un pendrive con **Rufus** (<https://rufus.ie>).
2. Conectá la netbook al **cable de red** y arrancá desde el pendrive (menú de arranque: suele ser **F11** o **F12**).
3. Elegí **Install** (el instalador de texto, no "Graphical install").
4. Idioma español, Argentina. Nombre del equipo: `chartech`.
5. **Contraseña de root: dejala vacía** → así tu usuario puede usar `sudo`. Creá tu usuario y contraseña.
6. Particionado: *Guiado – utilizar todo el disco*, todos los archivos en una partición.
7. En **Selección de programas** destildá *Entorno de escritorio Debian* y *GNOME*, y tildá solo **servidor SSH** y **utilidades estándar del sistema**.
8. Si al arrancar el instalador la pantalla queda negra: en el menú presioná `e`, agregá ` nomodeset` al final de la línea que empieza con `linux` y presioná F10.

#### 2) Instalar CharTech
Iniciá sesión en la netbook y escribí (cuando GitHub pida usuario y contraseña: tu usuario de GitHub y, como contraseña, un **token** con permiso `repo`):
```bash
sudo apt update && sudo apt install -y curl git
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
sudo git clone https://github.com/soportechartech/chartech.git /opt/chartech
sudo git config --system --add safe.directory /opt/chartech
cd /opt/chartech && sudo npm install --omit=dev
sudo useradd --system --home /opt/chartech --shell /usr/sbin/nologin chartech
sudo chown -R chartech:chartech /opt/chartech
sudo cp deploy/chartech.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now chartech
```
> Si no querés usar GitHub en la netbook: copiá la carpeta CharTech con un pendrive a `/opt/chartech` y seguí desde `sudo git config…` (podés saltear esa línea).

Desde ahora CharTech **arranca solo al prender la netbook** (sin iniciar sesión) y si se cierra por un error se vuelve a levantar.

#### 3) Dejarla como servidor (tapa cerrada, sin suspensión)
```bash
sudo mkdir -p /etc/systemd/logind.conf.d
echo "[Login]" | sudo tee /etc/systemd/logind.conf.d/chartech.conf
echo "HandleLidSwitch=ignore" | sudo tee -a /etc/systemd/logind.conf.d/chartech.conf
echo "HandleLidSwitchExternalPower=ignore" | sudo tee -a /etc/systemd/logind.conf.d/chartech.conf
echo "HandleLidSwitchDocked=ignore" | sudo tee -a /etc/systemd/logind.conf.d/chartech.conf
cat /etc/systemd/logind.conf.d/chartech.conf
sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target
sudo systemctl restart systemd-logind
hostname -I
```
El último comando muestra la IP (por ejemplo `192.168.0.20`). Entrá desde la PC o el celular a `http://192.168.0.20:3000` y creá el usuario administrador. **Reservale esa IP en el router** para que no cambie. Podés usar WiFi (`sudo nmtui` si instalaste `network-manager`), pero el cable es más estable.

#### 4) Pasar tus datos desde la PC con Windows
1. En la PC: `DETENER CharTech.bat` y copiá la carpeta `data` a un pendrive.
2. En la netbook (con el pendrive conectado; `lsblk` muestra su nombre, por ejemplo `sdb1`):
```bash
sudo systemctl stop chartech
sudo mount /dev/sdb1 /mnt
sudo rm -rf /opt/chartech/data
sudo cp -r /mnt/data /opt/chartech/
sudo umount /mnt
sudo chown -R chartech:chartech /opt/chartech/data
sudo systemctl start chartech
```

#### 5) Uso diario por consola (o por SSH desde la PC: `ssh tuusuario@192.168.0.20`)
| Para | Comando |
|---|---|
| Ver si está funcionando | `sudo systemctl status chartech` |
| Ver el registro en vivo | `sudo journalctl -u chartech -f` |
| Reiniciar / detener | `sudo systemctl restart chartech` · `sudo systemctl stop chartech` |
| Actualizar desde GitHub | `cd /opt/chartech && sudo git pull && sudo npm install --omit=dev && sudo chown -R chartech:chartech /opt/chartech && sudo systemctl restart chartech` |
| Respaldo manual | `cd /opt/chartech && sudo -u chartech npm run backup` |
| Cambiar contraseña de un usuario | `cd /opt/chartech && sudo -u chartech npm run reset-password -- usuario nuevaClave` |
| Actualizaciones de seguridad | `sudo apt update && sudo apt upgrade -y` |
| Apagar la netbook | `sudo poweroff` |

Las copias diarias quedan en `/opt/chartech/data/backups`. Bajalas de vez en cuando desde *Configuración → Respaldos* en la PC para tener una copia fuera de la netbook.

### VPS (o netbook) con Docker
```bash
# copiá la carpeta CharTech y tu carpeta data al servidor
docker compose up -d
```
**Dominio y HTTPS en la VPS:** apuntá tu dominio a la IP de la VPS y usá **Caddy** con `deploy/Caddyfile.ejemplo` (HTTPS gratis y automático), o usá Cloudflare Tunnel. Después cargá la *Dirección pública* en Configuración. Sin Docker, en la VPS sirven los mismos pasos 2 a 5 de Debian.

---

## 12. Problemas comunes

| Problema | Solución |
|---|---|
| Me olvidé la contraseña | En la carpeta de CharTech, abrí una terminal y ejecutá `npm run reset-password -- usuario nuevaClave` |
| “El puerto 3000 ya está en uso” | CharTech ya está abierto: entrá a `http://localhost:3000`. Para usar otro puerto poné `PORT=3001` en `config.env`. |
| No abre desde el celular | Mismo WiFi, red “Privada” y ejecutar `Permitir acceso desde celulares` como administrador. |
| WhatsApp no abre el chat | Instalá WhatsApp para Windows o iniciá sesión en web.whatsapp.com. Revisá que el número del cliente esté bien. |
| El email da error | Revisá la contraseña de aplicación de Gmail (sección 7) y tocá *Probar*. |
| La IA dice “clave inválida” | Volvé a copiar la clave desde la página de tu empresa de IA (sección 9), pegala en *Configuración → Inteligencia artificial*, Guardar y Probar conexión. Si restauraste una copia en otra PC, la clave hay que pegarla de nuevo. |
| La IA dice “saturado” o “no responde” | Esperá un minuto o elegí un **modelo de respaldo** de otra familia (por ejemplo uno *Flash* o *mini*). En *Últimos errores* ves el motivo exacto. |
| La IA dice “modelo no disponible” | En la misma pantalla tocá **Ver modelos disponibles** y elegí otro de la lista. |
| Algo no funciona | Mirá `data\chartech.log`. |

---

## 13. Archivos

```
CharTech\
├─ INSTALAR.bat · INICIAR CharTech.bat · DETENER CharTech.bat
├─ Inicio automatico - ACTIVAR.bat / DESACTIVAR.bat
├─ Permitir acceso desde celulares (como administrador).bat
├─ config.env.ejemplo       ← configuración opcional (puerto, carpetas, clave de IA)
├─ data\                    ← TUS DATOS (se crea solo): chartech.db, uploads\, backups\
├─ public\                  ← pantallas del sistema
├─ src\ · server.js         ← servidor
├─ scripts\                 ← respaldo manual, cambio de contraseña
├─ windows\                 ← arranque sin ventanas
├─ Dockerfile · docker-compose.yml · deploy\   ← para netbook Linux / VPS
```

Tecnología: Node.js + SQLite integrado (sin instalar bases de datos), Express y una interfaz web sin dependencias externas: funciona sin internet dentro del local.
