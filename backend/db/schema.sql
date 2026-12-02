-- ============================================================================
--  Sistema Web de Gestión de Inventario para Pequeños Comercios Minoristas
--  Esquema de base de datos - PostgreSQL
--
--  Implementa el modelo entidad-relación definido en la sección 5.2 del
--  portafolio: USUARIO, CATEGORIA, PRODUCTO, PROVEEDOR y MOVIMIENTO.
--  Se agregan ALERTA y AUDITORIA para materializar los puntos de control
--  PC5 (umbral mínimo) y las evidencias descritas en la sección 5.1, y
--  PEDIDO_COMPRA y PEDIDO_COMPRA_DETALLE para el módulo de sugerencia de
--  compra (docs/modulo-sugerencia-compra.md).
-- ============================================================================

DROP TABLE IF EXISTS auditoria             CASCADE;
DROP TABLE IF EXISTS alerta                CASCADE;
DROP TABLE IF EXISTS movimiento            CASCADE;
DROP TABLE IF EXISTS pedido_compra_detalle CASCADE;
DROP TABLE IF EXISTS pedido_compra         CASCADE;
DROP TABLE IF EXISTS producto              CASCADE;
DROP TABLE IF EXISTS proveedor             CASCADE;
DROP TABLE IF EXISTS categoria             CASCADE;
DROP TABLE IF EXISTS usuario               CASCADE;

-- ---------------------------------------------------------------------------
-- USUARIO — personas que operan el sistema (administrador o encargado)
-- ---------------------------------------------------------------------------
CREATE TABLE usuario (
    id_usuario     SERIAL PRIMARY KEY,
    nombre         VARCHAR(120) NOT NULL,
    email          VARCHAR(160) NOT NULL UNIQUE,
    password_hash  VARCHAR(255) NOT NULL,
    rol            VARCHAR(20)  NOT NULL DEFAULT 'ENCARGADO',
    activo         BOOLEAN      NOT NULL DEFAULT TRUE,
    creado_en      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_usuario_rol CHECK (rol IN ('ADMINISTRADOR', 'ENCARGADO'))
);

-- ---------------------------------------------------------------------------
-- CATEGORIA — clasificación que agrupa los productos del catálogo
-- ---------------------------------------------------------------------------
CREATE TABLE categoria (
    id_categoria  SERIAL PRIMARY KEY,
    nombre        VARCHAR(80) NOT NULL UNIQUE,
    descripcion   TEXT
);

-- ---------------------------------------------------------------------------
-- PROVEEDOR — entidades que abastecen las entradas de mercadería
-- ---------------------------------------------------------------------------
CREATE TABLE proveedor (
    id_proveedor            SERIAL PRIMARY KEY,
    nombre                  VARCHAR(120) NOT NULL,
    contacto                VARCHAR(120),
    telefono                VARCHAR(40),
    -- Revisión periódica (sugerencia de compra): cada cuántos días se le hace
    -- pedido (R) y cuántos días demora en entregar (L; 0 si se compra en un
    -- mayorista). Los valores por defecto son los de src/config/reposicion.js.
    frecuencia_pedido_dias  INTEGER NOT NULL DEFAULT 7,
    dias_entrega            INTEGER NOT NULL DEFAULT 1,
    activo                  BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT chk_proveedor_frecuencia CHECK (frecuencia_pedido_dias >= 1),
    CONSTRAINT chk_proveedor_entrega    CHECK (dias_entrega >= 0)
);

-- ---------------------------------------------------------------------------
-- PRODUCTO — artículos del inventario con su stock actual y mínimo
-- ---------------------------------------------------------------------------
CREATE TABLE producto (
    id_producto     SERIAL PRIMARY KEY,
    id_categoria    INTEGER REFERENCES categoria (id_categoria) ON DELETE SET NULL,
    -- Proveedor habitual: agrupa la sugerencia de compra y aporta R y L.
    id_proveedor    INTEGER REFERENCES proveedor (id_proveedor) ON DELETE SET NULL,
    sku             VARCHAR(40)  NOT NULL UNIQUE,
    nombre          VARCHAR(160) NOT NULL,
    precio_costo    NUMERIC(12, 2) NOT NULL DEFAULT 0,
    stock_actual    INTEGER      NOT NULL DEFAULT 0,
    stock_minimo    INTEGER      NOT NULL DEFAULT 0,
    -- Tamaño del pack en que se compra: la cantidad sugerida se redondea
    -- hacia arriba a un múltiplo de este valor.
    unidad_compra   INTEGER      NOT NULL DEFAULT 1,
    -- Días que dura antes de vencer (NULL = no perecible). Pone un tope al
    -- nivel objetivo para no comprar más de lo que se alcanza a vender.
    vida_util_dias  INTEGER,
    activo          BOOLEAN      NOT NULL DEFAULT TRUE,
    creado_en       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    -- PC4: el stock nunca puede quedar en valores negativos. La restricción
    -- se declara también en la base de datos como última línea de defensa.
    CONSTRAINT chk_producto_stock_actual  CHECK (stock_actual >= 0),
    CONSTRAINT chk_producto_stock_minimo  CHECK (stock_minimo >= 0),
    CONSTRAINT chk_producto_precio        CHECK (precio_costo >= 0),
    CONSTRAINT chk_producto_unidad_compra CHECK (unidad_compra > 0),
    CONSTRAINT chk_producto_vida_util     CHECK (vida_util_dias IS NULL OR vida_util_dias > 0)
);

CREATE INDEX idx_producto_categoria ON producto (id_categoria);
CREATE INDEX idx_producto_proveedor ON producto (id_proveedor);
CREATE INDEX idx_producto_nombre    ON producto (LOWER(nombre));

-- ---------------------------------------------------------------------------
-- PEDIDO_COMPRA — pedidos hechos a un proveedor; los pendientes son lo que
-- viene en camino para la sugerencia de compra. Se cancelan, nunca se borran.
-- ---------------------------------------------------------------------------
CREATE TABLE pedido_compra (
    id_pedido     SERIAL PRIMARY KEY,
    id_proveedor  INTEGER NOT NULL REFERENCES proveedor (id_proveedor) ON DELETE RESTRICT,
    id_usuario    INTEGER NOT NULL REFERENCES usuario (id_usuario)     ON DELETE RESTRICT,
    estado        VARCHAR(15) NOT NULL DEFAULT 'PENDIENTE',
    observacion   TEXT,
    creado_en     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    recibido_en   TIMESTAMPTZ,
    CONSTRAINT chk_pedido_compra_estado    CHECK (estado IN ('PENDIENTE', 'RECIBIDO', 'CANCELADO')),
    -- Solo un pedido recibido tiene fecha de recepción.
    CONSTRAINT chk_pedido_compra_recepcion CHECK ((estado = 'RECIBIDO') = (recibido_en IS NOT NULL))
);

CREATE INDEX idx_pedido_compra_estado ON pedido_compra (estado);

-- ---------------------------------------------------------------------------
-- PEDIDO_COMPRA_DETALLE — productos de cada pedido. Guarda lo que sugirió el
-- sistema junto a lo que confirmó el usuario, para medir cuánto se corrige.
-- ---------------------------------------------------------------------------
CREATE TABLE pedido_compra_detalle (
    id_detalle         SERIAL PRIMARY KEY,
    id_pedido          INTEGER NOT NULL REFERENCES pedido_compra (id_pedido) ON DELETE CASCADE,
    id_producto        INTEGER NOT NULL REFERENCES producto (id_producto)    ON DELETE RESTRICT,
    cantidad_sugerida  INTEGER,            -- NULL si el sistema no tenía sugerencia
    cantidad_pedida    INTEGER NOT NULL,
    cantidad_recibida  INTEGER,            -- se completa al recibir el pedido
    CONSTRAINT uq_pedido_detalle_producto  UNIQUE (id_pedido, id_producto),
    CONSTRAINT chk_pedido_detalle_sugerida CHECK (cantidad_sugerida IS NULL OR cantidad_sugerida >= 0),
    CONSTRAINT chk_pedido_detalle_pedida   CHECK (cantidad_pedida > 0),
    CONSTRAINT chk_pedido_detalle_recibida CHECK (cantidad_recibida IS NULL OR cantidad_recibida >= 0)
);

CREATE INDEX idx_pedido_detalle_producto ON pedido_compra_detalle (id_producto);

-- ---------------------------------------------------------------------------
-- MOVIMIENTO — registro de cada entrada o salida que modifica el stock
-- ---------------------------------------------------------------------------
CREATE TABLE movimiento (
    id_movimiento  SERIAL PRIMARY KEY,
    id_producto    INTEGER NOT NULL REFERENCES producto (id_producto)  ON DELETE RESTRICT,
    id_usuario     INTEGER NOT NULL REFERENCES usuario (id_usuario)    ON DELETE RESTRICT,
    id_proveedor   INTEGER          REFERENCES proveedor (id_proveedor) ON DELETE SET NULL,
    -- Pedido de compra cuya recepción generó esta entrada, si corresponde.
    id_pedido      INTEGER          REFERENCES pedido_compra (id_pedido) ON DELETE RESTRICT,
    tipo           VARCHAR(10)  NOT NULL,
    motivo         VARCHAR(20),
    cantidad       INTEGER      NOT NULL,
    stock_resultante INTEGER    NOT NULL,
    observacion    TEXT,
    fecha          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_movimiento_tipo     CHECK (tipo IN ('ENTRADA', 'SALIDA')),
    -- PC3: la cantidad registrada siempre debe ser mayor que cero.
    CONSTRAINT chk_movimiento_cantidad CHECK (cantidad > 0),
    -- El motivo debe corresponder al tipo, y toda salida lo lleva: solo las
    -- ventas cuentan como demanda en la sugerencia de compra. El IS NOT NULL
    -- es necesario porque un CHECK que evalúa a NULL se considera cumplido.
    CONSTRAINT chk_movimiento_motivo   CHECK (
           (tipo = 'SALIDA'  AND motivo IS NOT NULL
                             AND motivo IN ('VENTA', 'MERMA', 'VENCIMIENTO', 'DEVOLUCION', 'AJUSTE'))
        OR (tipo = 'ENTRADA' AND (motivo IS NULL OR motivo IN ('COMPRA', 'DEVOLUCION', 'AJUSTE')))
    ),
    CONSTRAINT chk_movimiento_pedido   CHECK (id_pedido IS NULL OR tipo = 'ENTRADA')
);

CREATE INDEX idx_movimiento_producto ON movimiento (id_producto);
CREATE INDEX idx_movimiento_fecha    ON movimiento (fecha DESC);
CREATE INDEX idx_movimiento_tipo     ON movimiento (tipo);

-- ---------------------------------------------------------------------------
-- ALERTA — evidencia del punto de control PC5 (evaluación de umbral mínimo)
-- ---------------------------------------------------------------------------
CREATE TABLE alerta (
    id_alerta        SERIAL PRIMARY KEY,
    id_producto      INTEGER NOT NULL REFERENCES producto (id_producto) ON DELETE CASCADE,
    id_movimiento    INTEGER          REFERENCES movimiento (id_movimiento) ON DELETE SET NULL,
    stock_resultante INTEGER NOT NULL,
    stock_minimo     INTEGER NOT NULL,
    estado           VARCHAR(15) NOT NULL DEFAULT 'ACTIVA',
    generada_en      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resuelta_en      TIMESTAMPTZ,
    CONSTRAINT chk_alerta_estado CHECK (estado IN ('ACTIVA', 'RESUELTA'))
);

CREATE INDEX idx_alerta_estado ON alerta (estado);

-- ---------------------------------------------------------------------------
-- AUDITORIA — bitácora de accesos y operaciones críticas (sección 5.1)
-- ---------------------------------------------------------------------------
CREATE TABLE auditoria (
    id_auditoria  SERIAL PRIMARY KEY,
    id_usuario    INTEGER REFERENCES usuario (id_usuario) ON DELETE SET NULL,
    email_intento VARCHAR(160),
    evento        VARCHAR(60) NOT NULL,
    resultado     VARCHAR(20) NOT NULL,
    detalle       TEXT,
    ip            VARCHAR(60),
    fecha         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_auditoria_resultado CHECK (resultado IN ('EXITOSO', 'FALLIDO', 'DENEGADO'))
);

CREATE INDEX idx_auditoria_fecha  ON auditoria (fecha DESC);
CREATE INDEX idx_auditoria_evento ON auditoria (evento);

-- ---------------------------------------------------------------------------
-- Vista de apoyo: productos que se encuentran en o bajo su stock mínimo
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_productos_criticos AS
SELECT p.id_producto,
       p.sku,
       p.nombre,
       p.stock_actual,
       p.stock_minimo,
       c.nombre AS categoria,
       (p.stock_minimo - p.stock_actual) AS faltante
FROM producto p
LEFT JOIN categoria c ON c.id_categoria = p.id_categoria
WHERE p.activo = TRUE
  AND p.stock_actual <= p.stock_minimo;
