# Módulo de sugerencia de compra

Sistema Web de Gestión de Inventario para Pequeños Comercios Minoristas

El módulo es una evolución del de alertas de stock mínimo. La alerta avisa cuando
un producto llega a un mínimo que el encargado fijó a mano; la sugerencia de compra
calcula, a partir de lo que realmente se vendió, **cuánto pedir de cada producto a
cada proveedor** y **qué mínimo convendría usar**. Además registra los pedidos de
compra, para saber qué mercadería viene en camino.

Las alertas siguen funcionando igual (`evaluarUmbral`, PC5): el módulo no las
reemplaza, solo sugiere un mejor mínimo, que el encargado puede aplicar con un clic.

| Pieza | Ubicación |
|-------|-----------|
| Parámetros por defecto | `backend/src/config/reposicion.js` |
| Cálculo (funciones puras) | `backend/src/services/reposicion.calculo.js` |
| Serie diaria y armado de la respuesta | `backend/src/services/reposicion.service.js` |
| Pedidos de compra | `backend/src/services/pedido.service.js` |
| Endpoints | `backend/src/routes/reposicion.routes.js` · `backend/src/routes/pedidos.routes.js` |
| Interfaz | `frontend/src/pages/SugerenciaCompra.jsx` · `PedidosCompra.jsx` · `Proveedores.jsx` |
| Datos de demostración | `backend/db/demo-reposicion.js` |

---

## 1. Método

### 1.1 Revisión periódica por proveedor

A cada proveedor se le hace un pedido cada **R** días, y el pedido llega **L** días
después. Por eso cada pedido debe cubrir la venta de **R + L** días: lo que se vende
hasta el próximo pedido más lo que se vende mientras ese próximo pedido viaja. Sobre
esa venta esperada se agrega un stock de seguridad que absorbe la variación de la
demanda.

### 1.2 Variables

| Símbolo | Significado | Origen |
|---------|-------------|--------|
| d | Venta diaria promedio en la ventana | Serie diaria (sección 2) |
| σ | Desviación estándar muestral (n − 1) de la venta diaria | Serie diaria |
| R | Cada cuántos días se le hace pedido al proveedor | `proveedor.frecuencia_pedido_dias` |
| L | Días que demora en entregar (0 si se compra en un mayorista) | `proveedor.dias_entrega` |
| z | Factor del nivel de servicio | Tabla de la sección 1.3 |
| En camino | Suma de lo pedido en pedidos pendientes del producto | `pedido_compra_detalle` |

Los productos sin proveedor habitual (o cuyo proveedor está inactivo) se agrupan como
**"Sin proveedor"** y usan R = 7 y L = 1.

### 1.3 Cálculo

```
Stock de seguridad   SS = z × σ × √(R + L)
Nivel objetivo       S  = d × (R + L) + SS, redondeado hacia arriba
                         con tope d × vida_util_dias (hacia arriba) si el producto es perecible
Posición             P  = stock actual + en camino
Cantidad bruta       Qb = S − P
Cantidad sugerida    Q  = 0 si Qb ≤ 0; si no, Qb redondeado hacia arriba al múltiplo de unidad_compra
Mínimo sugerido      M  = d × L' + z × σ × √L', redondeado hacia arriba, con L' = máx(L, 1)
```

| Nivel de servicio | 0,90 | 0,95 (por defecto) | 0,97 | 0,98 | 0,99 |
|-------------------|------|--------------------|------|------|------|
| z | 1,282 | 1,645 | 1,881 | 2,054 | 2,326 |

El nivel de servicio es la probabilidad de no quedarse sin stock antes de que llegue
el pedido. El mínimo sugerido cubre lo que se vende mientras llega el pedido (L días,
al menos uno) con el mismo margen de seguridad.

Los redondeos hacia arriba descartan el error de punto flotante antes de redondear:
58 ventas en 14 días por 7 días da 29,000000000000004 en punto flotante, que debe
quedar en 29 y no en 30 (caso CP-CALC-14).

### 1.4 Caso de referencia

d = 3, σ = 1,5, R = 7, L = 2, nivel 0,95 (z = 1,645), stock 12, nada en camino y pack de 6:

| Paso | Cálculo | Resultado |
|------|---------|-----------|
| Cobertura | R + L = 7 + 2 | 9 días |
| Stock de seguridad | 1,645 × 1,5 × √9 | 7,4025 |
| Nivel objetivo | ⌈3 × 9 + 7,4025⌉ = ⌈34,4025⌉ | 35 |
| Posición | 12 + 0 | 12 |
| Cantidad bruta | 35 − 12 | 23 |
| Cantidad sugerida | ⌈23 / 6⌉ × 6 | 24 (4 packs) |
| Mínimo sugerido | ⌈3 × 2 + 1,645 × 1,5 × √2⌉ = ⌈9,49⌉ | 10 |

El caso CP-CALC-01 verifica estos valores y la explicación completa (sección 3).

### 1.5 Estados y avisos

Cada producto recibe un estado, que se evalúa en este orden:

| Estado | Condición | Cantidad sugerida |
|--------|-----------|-------------------|
| `SIN_HISTORIAL` | Menos de 14 días válidos | No se calcula (null): el usuario decide a mano. Tampoco se calculan SS, S, Qb ni M |
| `SIN_ROTACION` | d = 0 | 0 |
| `PEDIR` | Q > 0 | Q |
| `SUFICIENTE` | Q = 0 | 0 |

Y puede llevar avisos, que conviven con el estado:

| Aviso | Condición |
|-------|-----------|
| `VENTA_ESPORADICA` | Días válidos / días con venta > 2. Se calcula igual, pero se marca para revisión. Solo se evalúa si hay historial suficiente |
| `LIMITADO_POR_VENCIMIENTO` | El tope por vida útil redujo el nivel objetivo |
| `DIAS_EXCLUIDOS` | Hubo días excluidos por estar sin stock todo el día (se informa cuántos) |

---

## 2. Serie diaria de ventas

La venta diaria es la parte delicada del método, porque de ella dependen d y σ.

- **Ventana:** los N días completos anteriores a hoy (por defecto 28; se admite de
  14 a 90). Hoy no cuenta porque está incompleto.
- **Hora de Chile:** los días se cortan en `America/Santiago` con `AT TIME ZONE`
  explícito, sin depender de la zona horaria del servidor de base de datos. Una venta
  de las 23:30 del lunes cuenta el lunes aunque en UTC ya sea martes.
- **Productos nuevos:** si el primer movimiento del producto es posterior al inicio de
  la ventana, la ventana parte ese día; no se cuentan días en que el producto no
  existía.
- **Solo las ventas son demanda:** salidas con motivo `VENTA`. Las mermas, vencimientos,
  devoluciones a proveedor y ajustes mueven el stock, pero no cuentan como demanda.
- **Días sin ventas:** el calendario se genera completo con `generate_series`, de modo
  que un día con stock y sin ventas cuenta como 0. Promediar solo los días con filas
  sobrestimaría la venta (caso CP-CALC-09).
- **Demanda censurada:** un día se excluye si el producto estuvo sin stock todo el
  día, es decir, si empezó en 0 o menos, terminó en 0 o menos **y no tuvo ventas**.
  La última condición evita excluir un día en que llegó mercadería y se vendió completa
  antes del cierre: ese día empieza y termina en 0, pero sí hubo venta, y excluirlo
  subestimaría la demanda justo en los productos de más rotación. Los días con quiebre
  parcial se mantienen.
- **Reconstrucción del stock:** el stock al inicio y al cierre de cada día se obtiene
  hacia atrás: se parte del stock actual, se descuenta lo movido de hoy en adelante y
  se retrocede día a día restando el neto de cada uno, con movimientos de cualquier
  motivo.
- **d y σ** se calculan solo con los días válidos (los no excluidos).

Toda la serie de todos los productos sale de **una sola consulta**. La sugerencia
completa usa a lo más cuatro consultas por petición (proveedor del filtro, fecha de
hoy, productos con lo que tienen en camino y serie diaria), sin importar cuántos
productos haya; el caso CP-SUG-12 lo verifica contando las consultas.

---

## 3. Explicación de cada producto

Cada producto trae una explicación para el administrador, en español de Chile y con
coma decimal. Evita los términos técnicos (el stock de seguridad se llama «reserva» y
el nivel objetivo es «lo que necesitas») y va una idea por línea, separadas por `\n`,
en el orden en que se razona:

1. Cuánto se vende al día y en qué período, sin contar los días agotados.
2. Cada cuánto se le pide al proveedor y cuánto demora, y por lo tanto para cuántos
   días hay que tener mercadería (R + L).
3. Cuánto se espera vender en esos días, la reserva y lo que se necesita en total;
   en un perecible, el tope por vencimiento.
4. Lo que hay en stock y en camino, lo que falta y lo que se sugiere pedir.
5. Si la venta es esporádica, una línea que empieza con «Atención:».

La interfaz la muestra con `white-space: pre-line` para respetar los saltos de línea.
Ejemplos tomados de los datos de demostración:

> **Caso de referencia.** \
> En los últimos 28 días vendiste en promedio 3,0 unidades al día. \
> Le pides a este proveedor cada 7 días y demora 2 días en entregar, así que necesitas mercadería para 9 días. \
> En esos 9 días esperas vender 27 unidades; sumando 7,4 de reserva por si vendes más de lo normal, necesitas 35 (redondeado hacia arriba). \
> Tienes 12 en stock, así que te faltan 23 para llegar a 35: se sugiere pedir 24 (4 packs de 6).

> **Perecible.** \
> En los últimos 28 días vendiste en promedio 10,6 unidades al día. \
> Le pides a este proveedor cada 7 días y demora 2 días en entregar, así que necesitas mercadería para 9 días. \
> En esos 9 días esperas vender 95,8 unidades; sumando 7,4 de reserva por si vendes más de lo normal, necesitas 104 (redondeado hacia arriba). Como el producto dura 6 días, se limita a 64, que es lo que alcanzas a vender antes de que venza. \
> Tienes 43 en stock, así que te faltan 21 para llegar a 64: se sugiere pedir 30 (3 packs de 10). Al pedir packs completos quedarías con 9 unidades más de lo que alcanzas a vender antes de que venza.

> **Quiebre de stock.** \
> En los últimos 28 días vendiste en promedio 4,8 unidades al día, sin contar 6 días en que estuvo agotado. \
> Le pides a este proveedor cada 14 días y demora 5 días en entregar, así que necesitas mercadería para 19 días. \
> En esos 19 días esperas vender 91,5 unidades; sumando 7,2 de reserva por si vendes más de lo normal, necesitas 99 (redondeado hacia arriba). \
> Tienes 29 en stock, así que te faltan 70 para llegar a 99: se sugiere pedir 70 (7 packs de 10).

> **Venta esporádica.** \
> En los últimos 28 días vendiste en promedio 0,3 unidades al día. \
> Le pides a este proveedor cada 14 días y demora 3 días en entregar, así que necesitas mercadería para 17 días. \
> En esos 17 días esperas vender 4,3 unidades; sumando 4,0 de reserva por si vendes más de lo normal, necesitas 9 (redondeado hacia arriba). \
> Tienes 9 en stock, suficiente para cubrir las 9 que necesitas, así que no hace falta pedir. \
> Atención: solo hubo ventas en 5 de los 28 días, así que esta sugerencia es menos confiable.

> **En camino** (caso de referencia con 23 en camino). … Tienes 12 en stock y 23 en camino, suficiente para cubrir las 35 que necesitas, así que no hace falta pedir.

> **Sin rotación.** No se vendió nada en los últimos 28 días, así que no se sugiere pedir.

> **Sin historial.** \
> Solo hay 9 días con stock para calcular la venta promedio y se necesitan al menos 14: decide la cantidad a mano. \
> Como referencia, en esos 9 días vendiste en promedio 2,7 unidades al día.

---

## 4. Pedidos de compra

Un pedido registra lo que se pidió a un proveedor. Mientras está **pendiente**, la
sugerencia de compra lo cuenta como en camino.

```
PENDIENTE ──recibir──▶ RECIBIDO
    │
    └──cancelar──────▶ CANCELADO
```

- **Alta:** el pedido se crea desde la sugerencia con las cantidades que confirmó el
  usuario y guarda también la que sugirió el sistema (`cantidad_sugerida`), para medir
  cuánto se corrige la sugerencia. El proveedor y los productos deben existir y estar
  activos, y un producto no puede repetirse. El pedido y sus productos se graban en una
  sola transacción.
- **Recepción:** se indican las cantidades que llegaron de **todos** los productos del
  pedido (un producto que no llegó va en 0; si no llegó nada, corresponde cancelar). Se
  admite recibir más de lo pedido, por ejemplo por bonificaciones. En una sola
  transacción (PC6):
  1. se bloquea el pedido (`SELECT … FOR UPDATE`) para que dos recepciones
     simultáneas no lo registren dos veces;
  2. se registra una entrada por producto con el **servicio de movimientos**, en orden
     de producto para bloquear las filas siempre en el mismo orden. Así sube el stock,
     se evalúa el umbral mínimo y se cierran las alertas (PC5);
  3. se guarda lo recibido y el pedido queda `RECIBIDO`.

  Si cualquier entrada falla (por ejemplo, un producto se dio de baja después de
  pedirlo), no queda nada registrado. Las entradas llevan motivo `COMPRA`, el proveedor
  del pedido y la referencia al pedido (`movimiento.id_pedido`). Al recibir, el pedido
  se cierra: lo que no llegó deja de contar como en camino.
- **Cancelación:** solo de pedidos pendientes. Lo pedido deja de contar como en camino.
- Los pedidos nunca se eliminan (bajas lógicas por estado).

---

## 5. API

Todas las rutas exigen sesión (PC1) y pasan por `autorizar` (PC2). Hoy ambos roles
tienen acceso a todo el módulo; la lista se declara en cada ruta para que un cambio de
permisos sea explícito.

| Método | Ruta | Descripción | Roles |
|--------|------|-------------|-------|
| `GET` | `/api/reposicion/sugerencias` | Sugerencia por proveedor. Query opcional: `idProveedor`, `ventana` (14 a 90), `nivelServicio` (0.90, 0.95, 0.97, 0.98 o 0.99) | ambos |
| `GET` | `/api/pedidos-compra?estado=` | Pedidos con sus productos. `PENDIENTE` por defecto; también `RECIBIDO`, `CANCELADO` o `TODOS`, en mayúsculas o minúsculas | ambos |
| `POST` | `/api/pedidos-compra` | Crea un pedido pendiente | los que registran movimientos |
| `POST` | `/api/pedidos-compra/:id/recibir` | Recibe el pedido y registra las entradas | los que registran movimientos |
| `POST` | `/api/pedidos-compra/:id/cancelar` | Cancela un pedido pendiente | los que registran movimientos |
| `PUT` | `/api/proveedores/:id` | Edita el proveedor, incluidos R y L | los que editan proveedores |

**Sugerencias** (respuesta abreviada, con los datos de demostración):

```json
{
  "parametros": { "hoy": "2026-11-10", "ventanaDias": 28, "ventanaDesde": "2026-10-13",
                  "ventanaHasta": "2026-11-09", "nivelServicio": 0.95, "z": 1.645,
                  "minDiasValidos": 14, "zonaHoraria": "America/Santiago", "idProveedor": null,
                  "sinProveedor": { "frecuenciaPedidoDias": 7, "diasEntrega": 1 } },
  "proveedores": [
    { "idProveedor": 1, "nombre": "Distribuidora Santiago Ltda.", "sinProveedor": false,
      "frecuenciaPedidoDias": 7, "diasEntrega": 2,
      "totalUnidades": 82, "costoEstimado": 134580, "productosSinPrecio": 0,
      "productos": [ { "idProducto": 9, "sku": "BEB-001", "nombre": "Bebida cola 1,5 L",
                       "stockActual": 56, "enCamino": 0, "posicion": 56,
                       "diasValidos": 28, "diasExcluidos": 0, "diasConVenta": 28,
                       "ventaDiaria": 8, "desviacion": 1.3878, "frecuenciaPedidoDias": 7,
                       "diasEntrega": 2, "diasCobertura": 9, "z": 1.645, "stockSeguridad": 6.8487,
                       "nivelObjetivoSinTope": 79, "topeVencimiento": null, "nivelObjetivo": 79,
                       "cantidadBruta": 23, "unidadCompra": 6, "cantidadSugerida": 24, "packs": 4,
                       "vidaUtilDias": null, "minimoActual": 24, "minimoSugerido": 20,
                       "precioCosto": 1290, "costoEstimado": 30960,
                       "estado": "PEDIR", "avisos": [], "explicacion": "Vendes 8,0 al día …" },
                     … ] },
    …
  ]
}
```

d, σ y SS se calculan con todos sus decimales y se entregan con cuatro. El costo se
estima solo para productos con precio de costo; `productosSinPrecio` cuenta los que
piden algo y no lo tienen, para advertir que el total es parcial.

**Crear pedido:**

```json
{ "idProveedor": 2, "observacion": "Pedido quincenal",
  "detalles": [ { "idProducto": 1, "cantidadPedida": 10, "cantidadSugerida": 8 },
                { "idProducto": 3, "cantidadPedida": 12, "cantidadSugerida": 12 } ] }
```

**Recibir pedido:**

```json
{ "detalles": [ { "idProducto": 1, "cantidadRecibida": 10 },
                { "idProducto": 3, "cantidadRecibida": 0 } ] }
```

Códigos de error del módulo: `PROVEEDOR_NO_ENCONTRADO` (404), `PRODUCTO_NO_ENCONTRADO`
(404), `PRODUCTO_INACTIVO` (409), `PEDIDO_NO_ENCONTRADO` (404), `PEDIDO_NO_PENDIENTE`
(409), `PEDIDO_DETALLE_INVALIDO` (422), `PEDIDO_SIN_RECEPCION` (422) y `PC3_VALIDACION`
(422) para los datos de entrada.

---

## 6. Configuración

Los valores por defecto están en `backend/src/config/reposicion.js`:

| Parámetro | Valor | Uso |
|-----------|-------|-----|
| `zonaHoraria` | `America/Santiago` | Corte de los días de venta |
| `ventanaDias` | 28 | Ventana por defecto |
| `ventanaMinima` / `ventanaMaxima` | 14 / 90 | Rango admitido en la query |
| `minDiasValidos` | 14 | Bajo este número el estado es `SIN_HISTORIAL` |
| `nivelServicio` | 0,95 | Nivel por defecto |
| `factoresZ` | tabla de la sección 1.3 | Niveles admitidos y su z |
| `frecuenciaPedidoDias` / `diasEntrega` | 7 / 1 | R y L de un proveedor nuevo y del grupo "Sin proveedor" |

---

## 7. Interfaz

- **Sugerencia de compra:** filtros de proveedor, historial y nivel de servicio; una
  sección por proveedor con stock, en camino, venta diaria, cantidad a pedir editable,
  estado y avisos, mínimo actual y mínimo sugerido con el botón **Aplicar**, y la
  explicación desplegable de cada producto ("Ver cálculo"). El total y el costo
  estimado se recalculan con las cantidades editadas y **Crear pedido** envía esas
  cantidades. En la sección "Sin proveedor" el botón se reemplaza por la indicación de
  asignar un proveedor habitual.
- **Pedidos en camino:** pedidos por estado, con **Recibir** (cantidades editables) y
  **Cancelar** (con confirmación).
- **Proveedores:** listado, alta y edición, con ayuda en R ("Cada cuántos días le haces
  pedido") y L ("Días que demora en entregar").
- **Formularios existentes:** el de producto suma proveedor habitual, unidad de compra
  y vida útil; el de salida suma el motivo Vencimiento (por defecto sigue Venta).

---

## 8. Datos de demostración

`backend/db/demo-reposicion.js` simula 60 días de ventas con los servicios reales y deja
el sistema listo para mostrar todos los casos. Parte de los datos iniciales:

```bash
cd backend
npm run db:setup
npm run db:demo-reposicion
```

Las cantidades salen de un generador pseudoaleatorio con semilla fija, así que cada
ejecución produce el mismo historial (relativo al día en que se corre). Resultado con
los parámetros por defecto:

| Producto | Escenario | Estado | Aviso |
|----------|-----------|--------|-------|
| BEB-001 Bebida cola 1,5 L | Venta estable | PEDIR | |
| ABA-001 Arroz grado 1, 1 kg | Venta estable con un pedido en camino | SUFICIENTE | |
| ELE-001 Ampolleta LED 9W E27 | Quiebre: el proveedor entregó con 8 días de atraso | PEDIR | DIAS_EXCLUIDOS |
| FER-001 Martillo carpintero 16 oz | Venta esporádica | SUFICIENTE | VENTA_ESPORADICA |
| ELE-002 Cable eléctrico 2,5 mm | Sin ventas en dos meses | SIN_ROTACION | |
| ABA-003 Pan de molde blanco 750 g | Perecible (6 días), con vencimientos semanales | PEDIR | LIMITADO_POR_VENCIMIENTO |
| ABA-004 Yogur batido frutilla 1 L | Producto nuevo (9 días a la venta) | SIN_HISTORIAL | |
| ELE-004 Pilas AA alcalinas | Sin proveedor habitual ni precio de costo | PEDIR | |

El script agrega los tres productos que el catálogo inicial no tiene (ABA-003, ABA-004
y ELE-004) y se niega a correr si la base ya tiene movimientos. El historial de
`node db/demo.js` sigue disponible para el dashboard, pero es aleatorio y no muestra
estos casos.

---

## 9. Pruebas

| Grupo | Casos | Tipo |
|-------|-------|------|
| Cálculo de la sugerencia | CP-CALC-01 a 16 | Unitarias, sin base de datos |
| Serie diaria de ventas | CP-SER-01 a 06 | Integración (servicio) |
| Endpoint de sugerencias | CP-SUG-01 a 12 | Integración (Supertest) |
| Pedidos de compra | CP-PED-01 a 14 | Integración (Supertest) |
| Catálogo, movimientos y proveedores | CP-PROD-12 a 19, CP-MOV-17 a 21, CP-CAT-05 a 09 | Integración (Supertest) |

El detalle está en [casos-de-prueba.md](casos-de-prueba.md). Tres verificaciones
merecen mención:

- **Corte de día:** las pruebas de la serie y del endpoint corren con la sesión de
  PostgreSQL en UTC. Las bases locales están en hora de Chile, así que un corte ingenuo
  (`fecha::date`) pasaría igual; con la sesión en UTC, CP-SER-02 y CP-SUG-07 fallan si
  se reemplaza `AT TIME ZONE` por el corte ingenuo (se comprobó).
- **Recepción concurrente:** CP-PED-14 lanza cinco recepciones simultáneas del mismo
  pedido y verifica que solo una registre entradas. Sin el `FOR UPDATE` del pedido la
  prueba falla (las cinco recepciones devuelven 200); con él, pasa.
- **Sin N+1:** CP-SUG-12 cuenta las consultas de una petición: 3 sin filtro y 4 con
  filtro de proveedor, para todos los productos.

---

## 10. Decisiones de diseño y limitaciones

- **Exclusión de días:** se exige además que el día no tenga ventas (sección 2), para
  no excluir días con reposición y venta completa.
- **SIN_HISTORIAL:** además de Q, quedan sin calcular SS, S, Qb y M; un mínimo estimado
  con pocos días sería engañoso.
- **Pack y vencimiento:** redondear al pack puede dejar el nivel sobre el tope por
  vencimiento en menos de un pack. Se respeta el método (Q hacia arriba) y la
  explicación lo advierte.
- **Devoluciones de clientes:** son entradas y no descuentan demanda; solo las salidas
  por venta cuentan.
- **Mínimo aplicado:** "Aplicar" actualiza `stock_minimo` con la edición de productos
  (y queda en la bitácora). La edición vuelve a evaluar el umbral en la misma
  transacción, así que la alerta se abre o se cierra en ese momento, sin esperar al
  próximo movimiento.
- **Recepción:** cierra el pedido; las entregas parciales en varias fechas no se
  modelan.
- **Pedido sin proveedor:** no se permite (`id_proveedor` obligatorio). Los productos
  sin proveedor habitual muestran su sugerencia, pero para pedirlos hay que asignarles
  un proveedor.
- **Vista en teléfonos:** las tablas de la sugerencia se desplazan horizontalmente,
  como el resto del sistema; la cantidad a pedir queda a la derecha.

---

## 11. Cambios para el portafolio

Resumen de lo que debe actualizarse en el portafolio para que coincida con el código.

### 11.1 Modelo entidad-relación (DER)

Se agregan dos entidades y tres relaciones nuevas; el diagrama `docs/der.png` debe
actualizarse. Solo se muestran las entidades afectadas, con sus atributos nuevos:

```mermaid
erDiagram
    PROVEEDOR |o--o{ PRODUCTO : "es proveedor habitual de"
    PROVEEDOR ||--o{ PEDIDO_COMPRA : "recibe"
    USUARIO ||--o{ PEDIDO_COMPRA : "crea"
    PEDIDO_COMPRA ||--|{ PEDIDO_COMPRA_DETALLE : "contiene"
    PRODUCTO ||--o{ PEDIDO_COMPRA_DETALLE : "se pide en"
    PEDIDO_COMPRA |o--o{ MOVIMIENTO : "genera al recibirse"

    PROVEEDOR {
        serial id_proveedor PK
        integer frecuencia_pedido_dias "nuevo: R"
        integer dias_entrega "nuevo: L"
    }
    PRODUCTO {
        serial id_producto PK
        integer id_proveedor FK "nuevo: proveedor habitual"
        integer unidad_compra "nuevo"
        integer vida_util_dias "nuevo"
    }
    PEDIDO_COMPRA {
        serial id_pedido PK
        integer id_proveedor FK
        integer id_usuario FK
        varchar estado
        text observacion
        timestamptz creado_en
        timestamptz recibido_en
    }
    PEDIDO_COMPRA_DETALLE {
        serial id_detalle PK
        integer id_pedido FK
        integer id_producto FK
        integer cantidad_sugerida
        integer cantidad_pedida
        integer cantidad_recibida
    }
    MOVIMIENTO {
        serial id_movimiento PK
        integer id_pedido FK "nuevo"
        varchar motivo "admite VENCIMIENTO"
    }
```

Relaciones nuevas:

| Relación | Cardinalidad | Clave foránea |
|----------|--------------|---------------|
| PROVEEDOR es proveedor habitual de PRODUCTO | 0..1 a N | `producto.id_proveedor` (opcional, `ON DELETE SET NULL`) |
| PROVEEDOR recibe PEDIDO_COMPRA | 1 a N | `pedido_compra.id_proveedor` (`RESTRICT`) |
| USUARIO crea PEDIDO_COMPRA | 1 a N | `pedido_compra.id_usuario` (`RESTRICT`) |
| PEDIDO_COMPRA contiene PEDIDO_COMPRA_DETALLE | 1 a 1..N | `pedido_compra_detalle.id_pedido` (`CASCADE`) |
| PRODUCTO se pide en PEDIDO_COMPRA_DETALLE | 1 a N | `pedido_compra_detalle.id_producto` (`RESTRICT`) |
| PEDIDO_COMPRA genera MOVIMIENTO al recibirse | 0..1 a N | `movimiento.id_pedido` (opcional, `RESTRICT`) |

### 11.2 Tabla de entidades

**PROVEEDOR** (atributos nuevos)

| Atributo | Tipo | Restricciones | Descripción |
|----------|------|---------------|-------------|
| frecuencia_pedido_dias | INTEGER | NOT NULL, DEFAULT 7, ≥ 1 | Cada cuántos días se le hace pedido (R) |
| dias_entrega | INTEGER | NOT NULL, DEFAULT 1, ≥ 0 | Días que demora en entregar (L); 0 si es un mayorista |

**PRODUCTO** (atributos nuevos)

| Atributo | Tipo | Restricciones | Descripción |
|----------|------|---------------|-------------|
| id_proveedor | INTEGER | FK a PROVEEDOR, NULL permitido | Proveedor habitual |
| unidad_compra | INTEGER | NOT NULL, DEFAULT 1, > 0 | Tamaño del pack; la cantidad sugerida es múltiplo de este valor |
| vida_util_dias | INTEGER | NULL permitido, > 0 | Días que dura antes de vencer; NULL si no es perecible |

**MOVIMIENTO** (cambios)

| Atributo | Tipo | Restricciones | Descripción |
|----------|------|---------------|-------------|
| id_pedido | INTEGER | FK a PEDIDO_COMPRA, NULL permitido, solo en entradas | Pedido cuya recepción generó la entrada |
| motivo | VARCHAR(20) | Salidas: VENTA, MERMA, VENCIMIENTO, DEVOLUCION o AJUSTE (obligatorio, VENTA por defecto). Entradas: COMPRA, DEVOLUCION, AJUSTE o NULL | Solo las salidas por VENTA cuentan como demanda |

**PEDIDO_COMPRA** (nueva)

| Atributo | Tipo | Restricciones | Descripción |
|----------|------|---------------|-------------|
| id_pedido | SERIAL | PK | Identificador |
| id_proveedor | INTEGER | FK a PROVEEDOR, NOT NULL | Proveedor al que se pide |
| id_usuario | INTEGER | FK a USUARIO, NOT NULL | Usuario que creó el pedido |
| estado | VARCHAR(15) | NOT NULL, PENDIENTE, RECIBIDO o CANCELADO | Los pendientes cuentan como en camino |
| observacion | TEXT | | Nota libre |
| creado_en | TIMESTAMPTZ | NOT NULL, DEFAULT NOW() | Fecha de creación |
| recibido_en | TIMESTAMPTZ | Solo si el estado es RECIBIDO | Fecha de recepción |

**PEDIDO_COMPRA_DETALLE** (nueva)

| Atributo | Tipo | Restricciones | Descripción |
|----------|------|---------------|-------------|
| id_detalle | SERIAL | PK | Identificador |
| id_pedido | INTEGER | FK a PEDIDO_COMPRA, NOT NULL | Pedido al que pertenece |
| id_producto | INTEGER | FK a PRODUCTO, NOT NULL; único por pedido | Producto pedido |
| cantidad_sugerida | INTEGER | ≥ 0, NULL si no había sugerencia | Lo que propuso el sistema |
| cantidad_pedida | INTEGER | NOT NULL, > 0 | Lo que confirmó el usuario |
| cantidad_recibida | INTEGER | ≥ 0, NULL mientras no se recibe | Lo que llegó |

### 11.3 Endpoints nuevos y modificados

| Método | Ruta | Cambio |
|--------|------|--------|
| `GET` | `/api/reposicion/sugerencias` | Nuevo |
| `GET` | `/api/pedidos-compra` | Nuevo |
| `POST` | `/api/pedidos-compra` | Nuevo |
| `POST` | `/api/pedidos-compra/:id/recibir` | Nuevo |
| `POST` | `/api/pedidos-compra/:id/cancelar` | Nuevo |
| `PUT` | `/api/proveedores/:id` | Nuevo |
| `GET` / `POST` | `/api/proveedores` | Incluyen `frecuenciaPedidoDias` y `diasEntrega` |
| `GET` / `POST` / `PUT` | `/api/productos` | Incluyen `idProveedor`, `unidadCompra` y `vidaUtilDias`. El `PUT` conserva los campos omitidos, permite vaciar los opcionales con `null` y queda en la bitácora |
| `POST` | `/api/movimientos` | El motivo se valida según el tipo; una salida sin motivo se registra como VENTA; admite VENCIMIENTO |
| `GET` | `/api/movimientos` | Incluye `id_pedido` |

### 11.4 Eventos de auditoría nuevos

| Evento | Cuándo | Ejemplo de detalle |
|--------|--------|--------------------|
| `PEDIDO_ALTA` | Se crea un pedido | Pedido #3 a Comercial El Maestro SpA: 2 productos, 22 unidades |
| `PEDIDO_RECEPCION` | Se recibe un pedido | Pedido #3 de Comercial El Maestro SpA: recibidas 20 de 22 unidades (2 ingresos) |
| `PEDIDO_CANCELACION` | Se cancela un pedido | Pedido #4 a Distribuidora Santiago Ltda.: cancelado con 12 unidades pendientes |
| `PROVEEDOR_MODIFICACION` | Se edita un proveedor | Distribuidora Santiago Ltda.: frecuencia de pedido (días) 7 → 10; días de entrega 2 → 0 |
| `PRODUCTO_MODIFICACION` | Se edita un producto, incluido "Aplicar" el mínimo sugerido | ASE-001: stock mínimo 12 → 15 |

Todos se registran con resultado `EXITOSO` y el usuario que ejecutó la acción, después
de confirmar la operación, de modo que nunca se audita algo que se revirtió.

### 11.5 Puntos de control en el módulo

| Punto de control | Aplicación en el módulo | Casos |
|------------------|-------------------------|-------|
| PC1 — Autenticación | Todas las rutas nuevas exigen token | CP-SUG-01, CP-PED-01 |
| PC2 — Autorización por rol | `autorizar` declarado en cada ruta nueva | CP-SUG-02, CP-PED-01 |
| PC3 — Validación de entrada | Query de sugerencias, alta y recepción de pedidos, proveedores, datos de compra del producto y motivo de los movimientos | CP-SUG-03, CP-PED-03, CP-PED-10, CP-CAT-08, CP-PROD-16, CP-MOV-19 |
| PC4 — Verificación de stock | No aplica de forma directa: la recepción solo registra entradas, que no requieren stock disponible. Igual pasan por el servicio de movimientos, que bloquea la fila del producto | — |
| PC5 — Umbral mínimo | La recepción cierra las alertas del producto repuesto | CP-PED-07 |
| PC6 — Integridad transaccional | Recepción en una transacción con bloqueo del pedido; el servicio de movimientos acepta la transacción de quien lo llama | CP-MOV-20, CP-PED-08, CP-PED-14 |

### 11.6 Otros cambios

- **Corrección en la edición de productos:** con Zod 4, el esquema de edición aplicaba
  los valores por defecto del alta y un `PUT` parcial dejaba en 0 el precio de costo y
  el stock mínimo; además, la categoría no se podía quitar. Se corrigió en un commit
  propio, con los casos CP-PROD-12 y CP-PROD-13.
- **Integridad en la base:** toda salida debe tener un motivo de salida y solo las
  entradas pueden referirse a un pedido (restricciones `chk_movimiento_motivo` y
  `chk_movimiento_pedido`, caso CP-MOV-21).
- **Datos iniciales:** los tres proveedores tienen R y L, y los doce productos su
  proveedor habitual y su unidad de compra; las cantidades del catálogo inicial no
  cambian.
