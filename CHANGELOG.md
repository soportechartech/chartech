# Cambios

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
