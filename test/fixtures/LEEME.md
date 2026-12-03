# Datos de prueba

`chartech-1.1.0.db` es una base creada con el **código original de CharTech 1.1.0** (sin modificar), con datos
ficticios: 3 usuarios (admin/admin123, tecnico/tecnico123, mostrador/mostrador123), un cliente, una orden con
repuesto de stock y seña, una venta de mostrador, un egreso de caja y configuración SMTP ficticia.

La usa `test/03-migraciones.test.js` para comprobar que la actualización conserva todos los registros.
No contiene datos reales ni credenciales reales.
