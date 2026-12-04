# Informe de Casos de Prueba

Sistema Web de Gestión de Inventario para Pequeños Comercios Minoristas
Ejecución automatizada con Jest y Supertest sobre la base `inventario_test`.

| | |
|---|---|
| Total de casos ejecutados | 147 |
| Casos aprobados | 147 |
| Tasa de aprobación | 100% |
| Cobertura de la capa de lógica de negocio | 98,90% |
| Cobertura global del backend | 98,60% |
| Cobertura del módulo de sugerencia de compra | 99,63% (97,16% de ramas) |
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
| CP-PROD-12 | Edición que envía solo el stock mínimo | 200; el precio de costo y los demás datos se conservan | Aprobado |
| CP-PROD-13 | Edición con la categoría en null | 200, el producto queda sin categoría | Aprobado |
| CP-PROD-14 | Alta con proveedor habitual, unidad de compra y vida útil | 201 con los datos de compra y el nombre del proveedor | Aprobado |
| CP-PROD-15 | Alta sin datos de compra | Unidad de compra 1, sin proveedor habitual y no perecible | Aprobado |
| CP-PROD-16 | Unidad de compra 0 o vida útil negativa | 422 indicando el campo `unidadCompra` o `vidaUtilDias` | Aprobado |
| CP-PROD-17 | Proveedor habitual inexistente, en el alta y en la edición | 404 con código `PROVEEDOR_NO_ENCONTRADO` | Aprobado |
| CP-PROD-18 | Edición que quita el proveedor y la vida útil con null | 200; ambos quedan vacíos y la unidad de compra se conserva | Aprobado |
| CP-PROD-19 | Registro de la edición en la bitácora | Evento `PRODUCTO_MODIFICACION` con el detalle "ASE-001: stock mínimo 12 → 15" y el usuario | Aprobado |
| CP-PROD-20 | Registro de la baja en la bitácora | Evento `PRODUCTO_BAJA` con el SKU y el nombre del producto, y el administrador que la hizo | Aprobado |
| CP-PROD-21 | Baja de un producto que está en un pedido pendiente | 409 con código `PRODUCTO_EN_PEDIDO_PENDIENTE` y el número del pedido; el producto sigue activo. Con el pedido cancelado, la baja procede | Aprobado |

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
| CP-MOV-17 | Salida sin motivo | 201, se registra con motivo VENTA | Aprobado |
| CP-MOV-18 | Salida por vencimiento | 201 con motivo VENCIMIENTO y el stock descontado | Aprobado |
| CP-MOV-19 | Motivo que no corresponde al tipo (entrada por venta, salida por compra) | 422 indicando el campo `motivo`; el stock no cambia | Aprobado |
| CP-MOV-20 | Registro dentro de una transacción externa | Si la transacción externa se revierte no queda ni el movimiento ni el cambio de stock; si se confirma, ambos quedan | Aprobado |
| CP-MOV-21 | Salida sin motivo o salida asociada a un pedido, insertadas directamente en la base | Rechazadas por las restricciones `chk_movimiento_motivo` y `chk_movimiento_pedido` | Aprobado |
| CP-MOV-22 | Entrada por compra sin proveedor | 422 indicando el campo `idProveedor`; el stock no cambia | Aprobado |
| CP-MOV-23 | Proveedor en un ajuste, una devolución de cliente o una salida | 422 indicando el campo `idProveedor`: solo las compras llevan proveedor | Aprobado |
| CP-MOV-24 | Entrada por ajuste o por devolución de cliente sin proveedor | 201, se registran sin proveedor y el stock sube | Aprobado |
| CP-MOV-25 | Compra a un proveedor inexistente o desactivado | 404 con código `PROVEEDOR_NO_ENCONTRADO`; el stock no cambia | Aprobado |

## 4. Módulo de alertas de stock mínimo (PC5)

| Código | Caso de prueba | Resultado esperado | Estado |
|--------|----------------|--------------------|--------|
| CP-ALE-01 | Listado de productos críticos | Los tres productos bajo el mínimo del catálogo inicial | Aprobado |
| CP-ALE-02 | Alerta generada por un movimiento | Aparece en el listado con estado activa | Aprobado |
| CP-ALE-03 | Se baja el mínimo por debajo del stock | La alerta activa queda resuelta, con fecha de resolución | Aprobado |
| CP-ALE-04 | Se sube el mínimo hasta el stock | Se abre una alerta activa sin movimiento asociado, con el mínimo nuevo | Aprobado |
| CP-ALE-05 | Se cambia el mínimo con la alerta abierta | La misma alerta toma el mínimo nuevo y conserva su fecha; no se duplica | Aprobado |
| CP-ALE-06 | Baja de un producto con alerta activa | La alerta queda resuelta y sale del listado de activas | Aprobado |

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
| CP-CAT-05 | Listado de proveedores | Cada proveedor trae su frecuencia de pedido (R) y días de entrega (L) | Aprobado |
| CP-CAT-06 | Alta de proveedor sin R ni L | Se usan los valores por defecto: pedido cada 7 días y entrega en 1 | Aprobado |
| CP-CAT-07 | Edición de R y L (L = 0, mayorista) y del contacto en null | 200 con los valores nuevos y evento `PROVEEDOR_MODIFICACION` con el detalle de los cambios | Aprobado |
| CP-CAT-08 | Frecuencia menor a 1 día o días de entrega negativos | 422 indicando `frecuenciaPedidoDias` y `diasEntrega` | Aprobado |
| CP-CAT-09 | Edición de un proveedor inexistente | 404 con código `PROVEEDOR_NO_ENCONTRADO` | Aprobado |
| CP-CAT-10 | El encargado intenta dar de baja un proveedor | 403 con código `PC2_ROL_INSUFICIENTE` y el proveedor sigue activo | Aprobado |
| CP-CAT-11 | Baja de un proveedor con un pedido pendiente | 409 con código `PROVEEDOR_CON_PEDIDOS_PENDIENTES`, el número del pedido en el mensaje y el proveedor sigue activo | Aprobado |
| CP-CAT-12 | Baja de un proveedor sin pedidos pendientes | 200; sus productos quedan sin proveedor habitual, sale del listado y queda el evento `PROVEEDOR_BAJA` con los SKU afectados | Aprobado |
| CP-CAT-13 | Pedido, compra o nueva baja sobre un proveedor dado de baja | 404 con código `PROVEEDOR_NO_ENCONTRADO` en los tres casos | Aprobado |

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
| CP-USU-10 | Quitar el rol al único administrador activo | 409 con código `ULTIMO_ADMINISTRADOR` y el rol no cambia | Aprobado |
| CP-USU-11 | Quitar el rol a un administrador cuando hay otro activo | 200 y el cambio se aplica | Aprobado |
| CP-USU-12 | Una sesión abierta antes de perder el rol intenta desactivar al último administrador | 409 con código `ULTIMO_ADMINISTRADOR`: la regla se revisa contra la base de datos, no contra el token | Aprobado |
| CP-USU-13 | El administrador se desactiva editando su propia cuenta | 409 con código `AUTO_DESACTIVACION` | Aprobado |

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

## 9. Cálculo de la sugerencia de compra

Pruebas unitarias de las funciones puras de `reposicion.calculo.js`, sin base de datos.
El método está descrito en [modulo-sugerencia-compra.md](modulo-sugerencia-compra.md).

| Código | Caso de prueba | Resultado esperado | Estado |
|--------|----------------|--------------------|--------|
| CP-CALC-01 | Caso de referencia: d = 3, σ = 1,5, R = 7, L = 2, nivel 0,95, stock 12, pack de 6 | SS 7,40; S 35; Qb 23; Q 24 (4 packs); M 10 y la explicación esperada | Aprobado |
| CP-CALC-02 | Posición que cubre el nivel objetivo | Q = 0 y estado SUFICIENTE | Aprobado |
| CP-CALC-03 | Redondeo al pack | Qb 23 se pide como 23 (sin pack), 30 (packs de 10) o 23 (pack de 23) | Aprobado |
| CP-CALC-04 | Perecible con vida útil de 5 días | Nivel objetivo limitado a 15, aviso LIMITADO_POR_VENCIMIENTO y advertencia del pack sobre el tope | Aprobado |
| CP-CALC-05 | Menos de 14 días válidos | Estado SIN_HISTORIAL sin cantidad sugerida; con 14 días sí se calcula | Aprobado |
| CP-CALC-06 | Sin ventas en la ventana | Estado SIN_ROTACION, Q = 0 y mínimo sugerido 0 | Aprobado |
| CP-CALC-07 | Venta en menos de la mitad de los días | Aviso VENTA_ESPORADICA con la cantidad calculada igual; en el límite (28 / 14 = 2) no se marca | Aprobado |
| CP-CALC-08 | Exclusión de días sin stock | Se excluyen solo los días que empiezan y terminan sin stock y sin ventas; se mantienen los quiebres parciales y el día con reposición vendida completa | Aprobado |
| CP-CALC-09 | Días con stock y sin venta | Cuentan como 0: d = 3 y σ = 3,11, y no d = 6 y σ = 0 | Aprobado |
| CP-CALC-10 | Mercadería en camino | Reduce lo que hay que pedir: con 12 en camino se sugieren 12; con 23, nada | Aprobado |
| CP-CALC-11 | Compra en mayorista (L = 0) | Mínimo sugerido con al menos un día (M = 6) y pedido que cubre solo R días | Aprobado |
| CP-CALC-12 | Sugerencia completa desde la serie, sin proveedor habitual | Días excluidos informados (DIAS_EXCLUIDOS) y explicación con R y L por defecto | Aprobado |
| CP-CALC-13 | Factores z por nivel de servicio | 1,282, 1,645, 1,881, 2,054 y 2,326; un nivel fuera de la tabla se rechaza | Aprobado |
| CP-CALC-14 | Redondeo con error de punto flotante | 58 ventas en 14 días por 7 días da nivel objetivo 29 y no 30 | Aprobado |
| CP-CALC-15 | Serie con uno o ningún día válido | σ no se calcula, estado SIN_HISTORIAL y explicación acorde | Aprobado |
| CP-CALC-16 | Textos en singular | "Pides todos los días", "1 día", "1 unidad", "falta 1: se sugiere 1" | Aprobado |

## 10. Serie diaria de ventas

Se ejecutan con la sesión de PostgreSQL en UTC, para comprobar que el corte de los días
en hora de Chile no depende de la zona horaria del servidor.

| Código | Caso de prueba | Resultado esperado | Estado |
|--------|----------------|--------------------|--------|
| CP-SER-01 | Calendario de la ventana | Un día por fecha desde el primer movimiento hasta ayer, con 0 en los días sin movimientos | Aprobado |
| CP-SER-02 | Ventas a las 21:30 y 23:30 de Chile | Se asignan al día de Chile aunque en UTC ya sea el siguiente | Aprobado |
| CP-SER-03 | Salidas por merma, vencimiento y ajuste | Mueven el neto del día, pero no cuentan como venta | Aprobado |
| CP-SER-04 | Límite de la ventana y movimientos desde hoy | La ventana toma los 28 días anteriores a hoy; lo de hoy en adelante queda aparte para reconstruir el stock | Aprobado |
| CP-SER-05 | Productos inactivos, sin movimientos o con el primer movimiento hoy | No aparecen en la serie; el filtro por producto funciona | Aprobado |
| CP-SER-06 | Fecha de hoy con la sesión en UTC | Coincide con la fecha de Chile | Aprobado |

## 11. Sugerencias de compra (PC1, PC2, PC3)

`GET /api/reposicion/sugerencias`, también con la sesión de PostgreSQL en UTC.

| Código | Caso de prueba | Resultado esperado | Estado |
|--------|----------------|--------------------|--------|
| CP-SUG-01 | Consulta sin token | 401 con código `PC1_SIN_TOKEN` | Aprobado |
| CP-SUG-02 | Consulta con cada rol y con un rol fuera de la lista | 200 para administrador y encargado; 403 con código `PC2_ROL_INSUFICIENTE` para el otro rol | Aprobado |
| CP-SUG-03 | Query inválida: ventana 13, 91 o decimal; nivel 0,93 o texto; proveedor 0 | 422 indicando el campo | Aprobado |
| CP-SUG-04 | Parámetros por defecto y personalizados | La respuesta informa ventana, nivel de servicio, z, fecha de hoy y rango usado | Aprobado |
| CP-SUG-05 | Agrupación por proveedor | Un grupo por proveedor y "Sin proveedor" al final con R = 7 y L = 1, con total de unidades y costo estimado | Aprobado |
| CP-SUG-06 | Valores de un producto con historial | Todos los valores intermedios del cálculo y la explicación | Aprobado |
| CP-SUG-07 | Corte de día en hora de Chile | 15 días válidos y venta diaria 1, y no 14 días y 13 / 14 como daría el corte en UTC | Aprobado |
| CP-SUG-08 | Producto que pasó 4 días sin stock | Los días se excluyen: venta diaria 2 y no 1,6; aviso DIAS_EXCLUIDOS | Aprobado |
| CP-SUG-09 | Productos sin historial e inactivos | Estado SIN_HISTORIAL sin cantidad sugerida; los inactivos no aparecen | Aprobado |
| CP-SUG-10 | Filtro por proveedor | Solo su grupo; proveedor inexistente 404; proveedor sin productos activos, lista vacía | Aprobado |
| CP-SUG-11 | Pedidos pendientes, recibidos y cancelados | Solo lo pendiente cuenta como en camino y reduce la cantidad sugerida | Aprobado |
| CP-SUG-12 | Consultas a la base por petición | 3 sin filtro y 4 con filtro de proveedor, para todos los productos (sin N+1) | Aprobado |

## 12. Pedidos de compra (PC1 a PC6)

| Código | Caso de prueba | Resultado esperado | Estado |
|--------|----------------|--------------------|--------|
| CP-PED-01 | Acceso al módulo | Sin token 401; ambos roles operan; un rol fuera de la lista recibe 403 al listar, crear, recibir y cancelar | Aprobado |
| CP-PED-02 | Alta de pedido | 201, pedido pendiente con la cantidad sugerida y la pedida; cuenta como en camino y no mueve el stock | Aprobado |
| CP-PED-03 | Pedido sin productos, con cantidad 0, con un producto repetido o sin proveedor | 422 indicando el campo; no se crea el pedido | Aprobado |
| CP-PED-04 | Proveedor o producto inexistente, o producto dado de baja | 404 o 409; la transacción se revierte y no queda pedido | Aprobado |
| CP-PED-05 | Listado por estado | Pendientes por defecto; filtro en mayúsculas, minúsculas o TODOS; estado inválido 422 | Aprobado |
| CP-PED-06 | Recepción completa | Una entrada por producto con el servicio de movimientos (motivo COMPRA, proveedor y referencia al pedido); el stock sube y el pedido queda RECIBIDO | Aprobado |
| CP-PED-07 | Recepción de un producto con alerta activa | La alerta se cierra (PC5) | Aprobado |
| CP-PED-08 | Recepción con un producto que quedó inactivo después de pedirlo (estado forzado en la base: la API ya no permite esa baja, ver CP-PROD-21) | 409 y nada queda registrado: ni la entrada del otro producto ni el cambio de estado | Aprobado |
| CP-PED-09 | Recepción parcial y con un producto en 0 | Solo hay entradas por lo recibido; se guardan las cantidades recibidas | Aprobado |
| CP-PED-10 | Recepción incompleta, con productos ajenos, todo en 0 o con cantidades negativas | 422 con el detalle; el pedido sigue pendiente y el stock no cambia | Aprobado |
| CP-PED-11 | Recibir o cancelar un pedido ya recibido o cancelado, o inexistente | 409 con código `PEDIDO_NO_PENDIENTE`, o 404; el stock sube una sola vez | Aprobado |
| CP-PED-12 | Cancelación | El pedido queda CANCELADO, el stock no cambia y deja de contar como en camino | Aprobado |
| CP-PED-13 | Registro en la bitácora | Eventos `PEDIDO_ALTA`, `PEDIDO_RECEPCION` y `PEDIDO_CANCELACION` con el detalle y el usuario | Aprobado |
| CP-PED-14 | Cinco recepciones simultáneas del mismo pedido | Una se aplica y las demás reciben 409; las entradas y el stock se registran una sola vez | Aprobado |

---

## Resumen por punto de control

| Punto de control | Casos que lo verifican | Aprobados |
|------------------|------------------------|-----------|
| PC1 — Autenticación y sesión | 10 | 10 |
| PC2 — Autorización por rol | 9 | 9 |
| PC3 — Validación de datos de entrada | 16 | 16 |
| PC4 — Verificación de stock disponible | 3 | 3 |
| PC5 — Evaluación de umbral mínimo | 12 | 12 |
| PC6 — Integridad transaccional | 6 | 6 |

Los casos nuevos del módulo de sugerencia de compra suman a PC1 (CP-SUG-01, CP-PED-01),
PC2 (CP-SUG-02, CP-PED-01), PC3 (CP-PROD-16, CP-MOV-19, CP-CAT-08, CP-SUG-03,
CP-PED-03, CP-PED-10), PC5 (CP-PED-07) y PC6 (CP-MOV-20, CP-PED-08, CP-PED-14).
El proveedor obligatorio en las compras suma a PC3 los casos CP-MOV-22 y CP-MOV-23, y la
baja de proveedores suma a PC2 el caso CP-CAT-10. En PC5, el cierre manual de alertas
(antes CP-ALE-03 y CP-ALE-04) se eliminó: una alerta solo se resuelve cuando el stock
supera el mínimo o el producto se da de baja, y se reevalúa al cambiar el mínimo
(CP-ALE-03 a CP-ALE-06).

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

El caso CP-PED-14 aplica la misma idea a la recepción de pedidos: cinco recepciones
simultáneas del mismo pedido deben registrar sus entradas una sola vez. Para que las
cinco corran realmente en paralelo, la prueba abre antes las conexiones a la base; sin
eso, la primera recepción terminaba antes de que las demás empezaran y la prueba pasaba
aunque no hubiera bloqueo. Se comprobó que, sin el bloqueo del pedido
(`SELECT ... FOR UPDATE`), las cinco recepciones se aplican, y que CP-MOV-15 también
falla si se quita el bloqueo de fila del producto: ambas pruebas detectan la condición
de carrera que dicen prevenir.

Los casos CP-SER-02 y CP-SUG-07 corren con la sesión de PostgreSQL en UTC. Las bases
locales están en hora de Chile, de modo que un corte de día ingenuo pasaría igual; con
la sesión en UTC, ambos casos fallan si se reemplaza el corte en hora de Chile por el
del servidor (se comprobó). El caso CP-SUG-12 cuenta las consultas a la base para
verificar que la sugerencia no hace una consulta por producto.

Los casos CP-PROD-12 y CP-PROD-13 corresponden a un error encontrado durante el
desarrollo del módulo: con Zod 4, la edición de un producto aplicaba los valores por
defecto del alta, de modo que un cambio parcial dejaba en 0 el precio de costo y el
stock mínimo, y la categoría no se podía quitar. Ambos casos fallaban con el código
anterior a la corrección.
