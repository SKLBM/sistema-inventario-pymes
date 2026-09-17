# Informe de Casos de Prueba

Sistema Web de Gestión de Inventario para Pequeños Comercios Minoristas
Ejecución automatizada con Jest y Supertest sobre la base `inventario_test`.

| | |
|---|---|
| Total de casos ejecutados | 65 |
| Casos aprobados | 65 |
| Tasa de aprobación | 100% |
| Cobertura de la capa de lógica de negocio | 96,77% |
| Cobertura global del backend | 97,39% |
| Criterio de aceptación (sección 8.8) | ≥80% de casos aprobados y ≥70% de cobertura |
| Resultado | Cumple |

Reproducción: `cd backend && npm test`

---

## 1. Módulo de autenticación (PC1)

| Código | Caso de prueba | Resultado esperado | Estado |
|--------|----------------|--------------------|--------|
| CP-AUTH-01 | Inicio de sesión con credenciales válidas | 200, devuelve token JWT y datos del usuario sin el hash | Aprobado |
| CP-AUTH-02 | Contraseña incorrecta | 401 con código `PC1_CREDENCIALES` | Aprobado |
| CP-AUTH-03 | Correo no registrado | 401 con el mismo mensaje genérico, sin revelar si el correo existe | Aprobado |
| CP-AUTH-04 | Correo con formato inválido | 422, rechazado por validación antes de consultar la base | Aprobado |
| CP-AUTH-05 | Acceso a ruta protegida sin token | 401 con código `PC1_SIN_TOKEN` | Aprobado |
| CP-AUTH-06 | Token adulterado | 401 con código `PC1_TOKEN_INVALIDO` | Aprobado |
| CP-AUTH-07 | Registro en bitácora de accesos exitosos y fallidos | Ambos resultados quedan registrados con usuario, fecha y resultado | Aprobado |
| CP-AUTH-08 | Cinco intentos fallidos consecutivos | 429, bloqueo temporal de la cuenta por 15 minutos | Aprobado |

## 2. Módulo de catálogo de productos (PC2, PC3)

| Código | Caso de prueba | Resultado esperado | Estado |
|--------|----------------|--------------------|--------|
| CP-PROD-01 | Listado del catálogo | 200 con los 12 productos sembrados y su indicador de alerta | Aprobado |
| CP-PROD-02 | Búsqueda por nombre o SKU | Solo los productos coincidentes | Aprobado |
| CP-PROD-03 | Alta de producto | 201 con el producto creado | Aprobado |
| CP-PROD-04 | Alta con SKU duplicado | 409 con código `SKU_DUPLICADO` | Aprobado |
| CP-PROD-05 | Alta con stock mínimo negativo | 422 indicando el campo `stockMinimo` | Aprobado |
| CP-PROD-06 | Alta sin el nombre obligatorio | 422 y el total de productos no cambia | Aprobado |
| CP-PROD-07 | El encargado intenta eliminar un producto | 403 con código `PC2_ROL_INSUFICIENTE` | Aprobado |
| CP-PROD-08 | El administrador da de baja un producto | 200, baja lógica aplicada | Aprobado |
| CP-PROD-09 | Registro del intento denegado | El evento queda en la bitácora con usuario y operación | Aprobado |
| CP-PROD-10 | Consulta de un producto inexistente | 404 con código `PRODUCTO_NO_ENCONTRADO` | Aprobado |
| CP-PROD-11 | Indicadores del dashboard | 200 con total de productos, críticos y alertas activas | Aprobado |

## 3. Módulo de movimientos de inventario (PC3, PC4, PC5, PC6)

Módulo de mayor riesgo técnico del proyecto (sección 5.6 del portafolio).

| Código | Caso de prueba | Resultado esperado | Estado |
|--------|----------------|--------------------|--------|
| CP-MOV-01 | Entrada de mercadería | 201, el stock pasa de 24 a 34 unidades | Aprobado |
| CP-MOV-02 | Salida por venta | 201, el stock pasa de 24 a 20 unidades | Aprobado |
| CP-MOV-03 | Salida mayor al stock disponible | 409 con código `PC4_STOCK_INSUFICIENTE` y el detalle del faltante | Aprobado |
| CP-MOV-04 | Estado tras una salida rechazada | El stock permanece sin cambios | Aprobado |
| CP-MOV-05 | Salida que retira exactamente todo el stock | 201, el stock queda en 0 (caso límite permitido) | Aprobado |
| CP-MOV-06 | Cantidad igual a cero | 422, rechazado por validación | Aprobado |
| CP-MOV-07 | Tipo de movimiento desconocido | 422 indicando el campo `tipo` | Aprobado |
| CP-MOV-08 | Salida que deja el stock bajo el mínimo | Se genera una alerta activa con el stock resultante | Aprobado |
| CP-MOV-09 | Stock que queda exactamente en el mínimo | También genera alerta (caso límite) | Aprobado |
| CP-MOV-10 | Movimiento que deja el stock sobre el mínimo | No se genera alerta | Aprobado |
| CP-MOV-11 | Dos salidas consecutivas bajo el mínimo | La alerta se actualiza, no se duplica | Aprobado |
| CP-MOV-12 | Entrada que repone sobre el mínimo | La alerta activa se cierra automáticamente | Aprobado |
| CP-MOV-13 | Movimiento sobre un producto inexistente | 404 y la transacción se revierte por completo | Aprobado |
| CP-MOV-14 | Consistencia entre stock y suma de movimientos | El stock coincide con el neto del historial | Aprobado |
| CP-MOV-15 | Diez salidas simultáneas sobre el mismo producto | Las diez se aplican sin pérdidas ni duplicaciones; stock final correcto | Aprobado |
| CP-MOV-16 | Trazabilidad del movimiento | El historial registra usuario, motivo, observación y stock resultante | Aprobado |

## 4. Módulo de alertas de stock mínimo (PC5)

| Código | Caso de prueba | Resultado esperado | Estado |
|--------|----------------|--------------------|--------|
| CP-ALE-01 | Listado de productos críticos | Los tres productos bajo el mínimo del catálogo inicial | Aprobado |
| CP-ALE-02 | Alerta generada por un movimiento | Aparece en el listado con estado activa | Aprobado |
| CP-ALE-03 | Cierre manual de una alerta | 200, estado resuelta con fecha de resolución | Aprobado |
| CP-ALE-04 | Cierre de una alerta ya resuelta | 404 con código `ALERTA_NO_ENCONTRADA` | Aprobado |

## 5. Módulo de reportes

| Código | Caso de prueba | Resultado esperado | Estado |
|--------|----------------|--------------------|--------|
| CP-REP-01 | Reporte de movimientos con totales | 200 con detalle, totales y valorización | Aprobado |
| CP-REP-02 | Filtro por tipo de movimiento | Solo movimientos del tipo solicitado | Aprobado |
| CP-REP-03 | Fecha con formato inválido | 422, rechazado por validación | Aprobado |
| CP-REP-04 | Período sin movimientos | 200 con reporte vacío, sin error | Aprobado |
| CP-REP-05 | Inventario valorizado por categoría | Agrupación con unidades, valorizado y críticos | Aprobado |
| CP-REP-06 | Serie diaria de movimientos | Un punto por cada día solicitado | Aprobado |

## 6. Categorías y proveedores

| Código | Caso de prueba | Resultado esperado | Estado |
|--------|----------------|--------------------|--------|
| CP-CAT-01 | Listado de categorías con conteo | 200 con las cinco categorías y su total de productos | Aprobado |
| CP-CAT-02 | El encargado intenta crear una categoría | 403 con código `PC2_ROL_INSUFICIENTE` | Aprobado |
| CP-CAT-03 | El administrador crea una categoría | 201 con la categoría creada | Aprobado |
| CP-CAT-04 | Alta y listado de proveedores | 201 y el proveedor aparece en el listado | Aprobado |

## 7. Gestión de usuarios (PC2, PC3)

| Código | Caso de prueba | Resultado esperado | Estado |
|--------|----------------|--------------------|--------|
| CP-USU-01 | El encargado accede al módulo de usuarios | 403 con código `PC2_ROL_INSUFICIENTE` | Aprobado |
| CP-USU-02 | El administrador lista los usuarios | 200 sin exponer el hash de las contraseñas | Aprobado |
| CP-USU-03 | Alta de usuario e inicio de sesión posterior | 201 y el nuevo usuario puede autenticarse | Aprobado |
| CP-USU-04 | Contraseña de menos de 8 caracteres | 422 indicando el campo `password` | Aprobado |
| CP-USU-05 | Correo duplicado | 409 con código `EMAIL_DUPLICADO` | Aprobado |
| CP-USU-06 | Cambio de rol | 200 y el cambio queda registrado en la bitácora | Aprobado |
| CP-USU-07 | El administrador desactiva su propia cuenta | 409 con código `AUTO_DESACTIVACION` | Aprobado |
| CP-USU-08 | Inicio de sesión con cuenta desactivada | 403 con código `PC1_CUENTA_INACTIVA` | Aprobado |
| CP-USU-09 | Modificación de un usuario inexistente | 404 con código `USUARIO_NO_ENCONTRADO` | Aprobado |

## 8. Comportamiento general de la API

| Código | Caso de prueba | Resultado esperado | Estado |
|--------|----------------|--------------------|--------|
| CP-GEN-01 | Endpoint de salud sin autenticación | 200 con el estado del servicio | Aprobado |
| CP-GEN-02 | Ruta inexistente | 404 con el formato de error uniforme | Aprobado |
| CP-GEN-03 | Filtro del catálogo por categoría | Solo productos de la categoría solicitada | Aprobado |
| CP-GEN-04 | Filtro de productos bajo el mínimo | Solo productos en estado de alerta | Aprobado |
| CP-GEN-05 | Edición de producto con stock manipulado | El stock actual no se altera desde la edición | Aprobado |
| CP-GEN-06 | Movimiento sobre un producto dado de baja | 409 con código `PRODUCTO_INACTIVO` | Aprobado |
| CP-GEN-07 | Credenciales documentadas del seed | 200, la contraseña inicial funciona | Aprobado |

---

## Resumen por punto de control

| Punto de control | Casos que lo verifican | Aprobados |
|------------------|------------------------|-----------|
| PC1 — Autenticación y sesión | 8 | 8 |
| PC2 — Autorización por rol | 6 | 6 |
| PC3 — Validación de datos de entrada | 8 | 8 |
| PC4 — Verificación de stock disponible | 3 | 3 |
| PC5 — Evaluación de umbral mínimo | 9 | 9 |
| PC6 — Integridad transaccional | 3 | 3 |

## Observaciones

El caso CP-MOV-15 merece mención aparte: lanza diez salidas simultáneas sobre el
mismo producto y verifica que los stocks resultantes formen una secuencia sin
huecos ni repeticiones. Es la evidencia de que el bloqueo de fila
(`SELECT ... FOR UPDATE`) previene la condición de carrera que, de otro modo,
haría que dos movimientos concurrentes leyeran el mismo stock y uno sobrescribiera
al otro. Sin este control, el sistema podría reportar existencias inexistentes,
que es precisamente el problema que el proyecto busca resolver.

Los casos límite CP-MOV-05 (retirar exactamente todo el stock) y CP-MOV-09 (quedar
exactamente en el stock mínimo) documentan decisiones de diseño que conviene
validar con el comercio piloto: el sistema permite dejar el stock en cero y
considera que alcanzar el mínimo —no solo bajar de él— ya amerita una alerta.
