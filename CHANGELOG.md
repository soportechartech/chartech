# Cambios

## 1.3.0 — diciembre 2026
- **Arqueo y cierre diario de caja:** nuevo botón **Arqueo / Cerrar caja** en Caja con saldo inicial sugerido desde el último cierre, cálculo en vivo de efectivo esperado vs contado, diferencia (exacto / sobrante / faltante), desglose por otros medios de pago, historial de cierres y comprobante imprimible (`/imprimir/arqueo/:id`).
- **Historial completo de ventas de mostrador:** nueva pestaña **Historial de ventas** en Venta mostrador con filtro por rango de fechas, medio de pago, tipo (*Mostrador / accesorios* vs *Equipos*) y buscador, detalle de ítems, anulación controlada e impresión de ticket térmico (`/imprimir/venta/:id`).
- **Impresión térmica (58 / 80 mm) y etiquetas adhesivas (50×25 / 60×40 mm):**
  - Tickets térmicos para órdenes (ingreso, presupuesto, entrega), ventas de mostrador y arqueos de caja, con selector rápido de ancho (`80 mm` / `58 mm`) y valor por defecto configurable en *Configuración → Negocio*.
  - Etiquetas adhesivas con código de barras Code 128 (y QR en `60×40 mm`) para pegar en equipos ingresados (`/imprimir/etiqueta/orden/:id`) y equipos en venta (`/imprimir/etiqueta/equipo/:id`, con opción de mostrar u ocultar precio).
- **Respaldo completo (`.zip` base + fotos) y restauración en 1 clic:** desde *Configuración → Respaldos* ahora se puede crear un respaldo completo `.zip` (incluye `chartech.db` y `data/uploads/`) y restaurar cualquier copia `.db` o `.zip` (desde la lista o subiendo un archivo). Antes de restaurar valida integridad SQLite, guarda una copia protegida `prerestauracion` y aplica migraciones en vivo sin perder datos.
- **Paginación real y conteo total:** listados paginados con totales reales en Órdenes, Clientes, Repuestos/Accesorios (con búsqueda en servidor), Historial de ventas y Caja.
- **Configuración de Equipos y recargos:** nueva pestaña *Configuración → Equipos y recargos* para editar recargos/comisiones por medio de pago (`payment_fees`), garantías de nuevos/usados, días de reserva, alerta de equipos estancados y términos de garantía. En la ficha de Equipos se suman **Corregir compra**, **Etiqueta** y **Eliminar** borrador seguro.
- **Seguridad e integridad (estabilización):**
  - Contraseña SMTP (`smtp_pass`) cifrada con AES-256-GCM en SQLite (con cifrado automático de claves previas).
  - Protección ante cookies malformadas (`URIError` en `parseCookies`), validación de magic bytes + tope de 16 fotos en órdenes, allowlist y validación de tipos en `PUT /api/settings`, límite de frecuencia (rate limit) en rutas públicas (`/t/:token`, `/e/:token`, `/qr.svg`) y protección de `unit_cost` frente a roles sin permiso.
  - Notificaciones con estado de lectura individual por usuario (`notification_reads`).
  - Reportes separa **Ventas de mostrador** de **Ventas de equipos** y excluye equipos y recargos de *Accesorios más vendidos*.
  - Protección al borrar clientes con cuenta corriente, ventas, reservas o equipos; reutilización de códigos de barras tras dar de baja un producto o equipo; bloqueo de edición de ítems en órdenes cerradas; garantía de `0` días sin vencimiento falso; sincronización de pagos/cta. cte. al cambiar cliente de una orden; validación estricta en cuenta corriente; adición atómica de servicio + repuesto vinculado; corrección de fechas UTC en Equipos, tabla de Vendedores y normalización de WhatsApp en `/e/:token`.

## 1.2.2 — diciembre 2026
- **Chat de IA más rápido y en vivo (streaming SSE):** en Gemini las respuestas van apareciendo a medida que se generan, con estado en vivo (*Consultando datos…*, *Redactando…*), herramientas en paralelo, límite diario de consultas configurable (`ai_daily_limit`, 300 por defecto) y cancelación real en el servidor al tocar **Detener** o cerrar la ventana. Al cerrar sesión se limpia el historial del chat en memoria.
- **Privacidad y aislamiento de `consulta_sql`:** nueva capa de sanitización (`src/ai/privacy.js`) que anonimiza teléfonos, emails, DNI/CUIT/CUIL e IMEI incluso en notas libres antes de enviar texto a la IA. Las consultas SQL del asistente corren en un proceso hijo aislado sobre una copia `:memory:` sin tablas ni columnas sensibles y con límite de tiempo (`AI_SQL_TIMEOUT_MS`, 3 s).
- **Seguridad reforzada:** protección CSRF (`Origin` vs host), cierre automático de otras sesiones al cambiar la contraseña, validación de `expense_kind`, estados de turnos, colores de estados y coordenadas del diagrama de daños (evitando XSS almacenado), neutralización de fórmulas en exportación CSV, `/uploads` restringido estrictamente a fotos de equipos publicados y activos, `TRUST_PROXY` configurable (`loopback` por defecto) y permiso `accounts` aplicado a los saldos en `GET /api/customers`.
- **Contabilidad e integridad de datos:**
  - En Reportes ya no se duplican las compras de equipos usados ni las devoluciones de señas como gasto operativo, y se excluyen órdenes canceladas de *Arreglos más hechos*.
  - Al anular una venta de mostrador que incluía un equipo en venta, el equipo vuelve automáticamente a *disponible* (o *reservado* si provenía de una reserva) y se impide borrar desde Caja movimientos atados a compras, equipos o cobros de cuenta corriente.
  - Al eliminar una orden se limpian movimientos de cuenta corriente y vínculos en turnos; se evita entregar dos veces la misma orden; pasar de *cancelada* a *entregada* calcula la garantía correctamente; recibir una compra con costo `0` ya no pisa el costo del producto.
- **Frontend e infraestructura:** corrección de `num()` con decimales, soporte del prefijo móvil argentino `15` en teléfonos/WhatsApp, ícono `info`, manejo de errores al borrar órdenes/clientes/compras, fechas de respaldos en hora local, limpieza de timers/listeners al cerrar sesión, apagado limpio (`SIGTERM`/`SIGINT`), `Dockerfile` con usuario no-root `node` y `HEALTHCHECK`, y CI automático en GitHub Actions.

## 1.2.1 — diciembre 2026
- **Arreglo del chat de IA que quedaba “pensando” y no respondía nunca:** la consulta completa ahora tiene un tope de 85 segundos (antes cada paso podía esperar 90 s más reintentos y respaldo, varios minutos en total). Si el modelo se cuelga después de consultar datos, responde con lo que ya consultó; si no responde nada, avisa que tardó demasiado. Se agregó el botón **Detener** mientras piensa y un aviso si se corta la conexión.
- **Cierre de sesión por inactividad:** después de **3 horas sin usar el sistema** hay que volver a ingresar (en la PC y en el celular). Lo controla el servidor y también la pantalla, que se cierra sola y muestra el motivo. Las actualizaciones automáticas (notificaciones) no cuentan como uso. Se puede cambiar con `SESSION_IDLE_MINUTES` en config.env.
- **Arreglo de las listas de marca y modelo que quedaban abiertas en el celular** (órdenes, equipos en venta, repuestos y buscadores de cliente): una búsqueda que terminaba tarde volvía a abrir la lista después de elegir. Ahora se descartan las búsquedas viejas, la lista solo aparece si el campo sigue activo y tocar afuera la cierra.
- **Arreglo del asistente de IA que respondía con `<tool_call>…`** (modelos de OpenRouter): se piden a OpenRouter solo servidores que soportan herramientas, las llamadas escritas como texto se recuperan o se descartan, se evita consultar todas las herramientas juntas (máximo 4 por paso y 8 por consulta) y la respuesta final siempre es texto limpio. Si el modelo no admite herramientas, responde igual sin consultar datos.
- **Inicio de sesión:** además del límite por IP, ahora hay un límite por usuario (10 intentos → 15 minutos) que no se puede saltear falseando la IP detrás de Tailscale Funnel o Cloudflare.
- **Precios en órdenes:** el técnico solo puede cargar precios de la lista, el precio del repuesto o $0 (a cotizar); no puede cambiar precios cargados ni quitar ítems de un presupuesto ya enviado. Mostrador y administración sí (nuevo permiso `orders.prices`).
- **Stock:** no se puede usar en una orden ni vender más stock del que hay.
- **Pagos:** no se puede cobrar más que el saldo de la orden (la seña antes de presupuestar sigue permitida).
- **Ventas:** sin precios negativos ni descuentos mayores al subtotal.
- **Claves de desbloqueo cifradas** en la base (las existentes se cifran solas al actualizar) y visibles solo en el detalle de la orden, no en listados ni búsquedas.
- **Primera cuenta:** el administrador inicial solo se puede crear desde la PC o la red del local, no desde internet (para casos especiales: `ALLOW_REMOTE_SETUP=1`).
- **Presupuestos vencidos:** pasados los días de validez, el cliente ya no puede aprobarlo desde el link; se le pide que escriba para actualizarlo.
- **Fotos internas protegidas:** sin iniciar sesión solo se ven las fotos públicas de las órdenes y las de equipos en venta.
- El generador de QR solo funciona para usuarios del sistema o para links del propio negocio.
- Encabezados de seguridad: Content-Security-Policy, Permissions-Policy y HSTS (con HTTPS).

## 1.2.0 — diciembre 2026
- **IA con cualquier empresa:** Google Gemini, ChatGPT (OpenAI), Claude (Anthropic) u OpenRouter, con la clave de cada taller. Al pegar la clave se reconoce la empresa y **Ver modelos disponibles** trae la lista real de modelos de esa clave. Modelo principal y de respaldo.
- **Arreglo de “Gemini está saturado o no responde”:** ahora reintenta con espera creciente, usa el modelo de respaldo, hace menos llamadas por consulta y muestra el motivo real del error (también en *Últimos errores*). Antes cualquier error 5xx mostraba ese mensaje y se perdía el detalle.
- La clave de IA se guarda **cifrada** (AES-256-GCM).
- **Equipos en venta:** venta de equipos nuevos y usados con costo, ficha pública, reservas y venta con caja; códigos de barras.
- **Vendedores de usados:** al comprar un usado a un particular ya no hace falta cargarlo como cliente; queda en una agenda propia (solo el nombre es obligatorio). La permuta sigue usando un cliente. Los clientes “particular” viejos se copian a Vendedores.
- Arreglado **“Crear cliente”** desde los buscadores de cliente (equipos en venta, reservas, ventas, mostrador): ahora abre una ventana rápida y crea el cliente de verdad.
- **Marcas y modelos:** lista de unos 860 modelos Android (sin Apple) de celulares, tablets, notebooks y PC comunes en Latinoamérica, con códigos de modelo. Se elige escribiendo dos o tres letras en órdenes, equipos en venta, repuestos, lista de precios y turnos. Aprende los modelos que se usan y los reconoce por IMEI. Pestaña *Configuración → Marcas y modelos*.
- **Tipo de equipo en las órdenes** (celular, tablet, notebook, PC u otro) con **checklist propio por tipo** y botones rápidos de fallas, accesorios y colores.
- Repuestos: *Compatible con* elige varios modelos, nombre sugerido y calidad con un toque; al agregar un repuesto a una orden aparecen primero los compatibles. La búsqueda ignora acentos y busca por palabras.
- Checklist de celular: *Face ID / Huella* pasa a *Huella / desbloqueo facial*.

## 1.1.0 — diciembre 2026
- **Asistente con IA (Google Gemini):** chat que consulta los datos del sistema según los permisos de cada rol, con fotos adjuntas y WhatsApp listo para enviar.
- **Diagnóstico IA** en cada orden: causas probables, pasos, arreglo con precio de la lista (se agrega con un click), texto para el cliente y nota interna.
- **Mejorar con IA** en los mensajes al cliente (amable, corto, formal, corregir, ofrecer accesorio).
- **Resumen con IA** en Inicio, **Analizar con IA** en Reportes y **¿Qué compro?** en Repuestos y Accesorios.
- Nueva pestaña *Configuración → Inteligencia artificial*: clave, modelo, roles, fotos, instrucciones propias, prueba de conexión y uso del mes.
- Privacidad: nunca se envían a Google teléfonos, emails, DNI, direcciones, IMEI ni claves de desbloqueo.

## 1.0.0
- Primera versión.
