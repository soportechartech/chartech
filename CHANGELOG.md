# Cambios

## Sin publicar
- **Chat de IA más rápido:** respuesta por streaming (el texto aparece mientras se escribe), avisos de progreso ("Consultando stock…"), botón para detener, razonamiento reducido en el modelo, reintentos con espera ante errores 429/5xx, tiempo máximo total de 75 s y herramientas en paralelo (máx. 5 rondas).
- **Chat de IA más confiable:** historial siempre válido para Gemini, aviso si la respuesta se corta, límite diario de uso por usuario (`ai_daily_limit`, 300 por defecto) y la conversación pertenece al usuario que la inició.
- **Privacidad IA:** se ocultan teléfonos, emails, DNI e IMEI escritos dentro de notas y fallas antes de enviarlos a Google. La consulta SQL corre en un proceso aparte con tope de 3 s.
- **Seguridad:** el bloqueo de login ya no se evade falseando la IP; se confía en el proxy solo si está en el mismo equipo (`TRUST_PROXY`); código de instalación para configurar desde otro equipo o internet; control de origen (CSRF); las fotos privadas ya no se ven sin sesión.
- **Tests:** `npm test` (Node test runner) con un Gemini simulado, y CI en GitHub Actions.

## 1.1.0 — diciembre 2026
- **Asistente con IA (Google Gemini):** chat que consulta los datos del sistema según los permisos de cada rol, con fotos adjuntas y WhatsApp listo para enviar.
- **Diagnóstico IA** en cada orden: causas probables, pasos, arreglo con precio de la lista (se agrega con un click), texto para el cliente y nota interna.
- **Mejorar con IA** en los mensajes al cliente (amable, corto, formal, corregir, ofrecer accesorio).
- **Resumen con IA** en Inicio, **Analizar con IA** en Reportes y **¿Qué compro?** en Repuestos y Accesorios.
- Nueva pestaña *Configuración → Inteligencia artificial*: clave, modelo, roles, fotos, instrucciones propias, prueba de conexión y uso del mes.
- Privacidad: nunca se envían a Google teléfonos, emails, DNI, direcciones, IMEI ni claves de desbloqueo.

## 1.0.0
- Primera versión.
