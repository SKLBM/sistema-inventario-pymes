-- ============================================================================
--  Sistema Web de Gestión de Inventario para Pequeños Comercios Minoristas
--  Esquema de base de datos - PostgreSQL
--
--  Implementa el modelo entidad-relación definido en la sección 5.2 del
--  portafolio: USUARIO, CATEGORIA, PRODUCTO, PROVEEDOR y MOVIMIENTO.
--  Se agregan ALERTA y AUDITORIA para materializar los puntos de control
--  PC5 (umbral mínimo) y las evidencias descritas en la sección 5.1.
-- ============================================================================

DROP TABLE IF EXISTS auditoria    CASCADE;
DROP TABLE IF EXISTS alerta       CASCADE;
DROP TABLE IF EXISTS movimiento   CASCADE;
DROP TABLE IF EXISTS producto     CASCADE;
DROP TABLE IF EXISTS proveedor    CASCADE;
DROP TABLE IF EXISTS categoria    CASCADE;
DROP TABLE IF EXISTS usuario      CASCADE;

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
    id_proveedor  SERIAL PRIMARY KEY,
    nombre        VARCHAR(120) NOT NULL,
    contacto      VARCHAR(120),
    telefono      VARCHAR(40),
    activo        BOOLEAN NOT NULL DEFAULT TRUE
);

-- ---------------------------------------------------------------------------
-- PRODUCTO — artículos del inventario con su stock actual y mínimo
-- ---------------------------------------------------------------------------
CREATE TABLE producto (
    id_producto   SERIAL PRIMARY KEY,
    id_categoria  INTEGER REFERENCES categoria (id_categoria) ON DELETE SET NULL,
    sku           VARCHAR(40)  NOT NULL UNIQUE,
    nombre        VARCHAR(160) NOT NULL,
    precio_costo  NUMERIC(12, 2) NOT NULL DEFAULT 0,
    stock_actual  INTEGER      NOT NULL DEFAULT 0,
    stock_minimo  INTEGER      NOT NULL DEFAULT 0,
    activo        BOOLEAN      NOT NULL DEFAULT TRUE,
    creado_en     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    -- PC4: el stock nunca puede quedar en valores negativos. La restricción
    -- se declara también en la base de datos como última línea de defensa.
    CONSTRAINT chk_producto_stock_actual  CHECK (stock_actual >= 0),
    CONSTRAINT chk_producto_stock_minimo  CHECK (stock_minimo >= 0),
    CONSTRAINT chk_producto_precio        CHECK (precio_costo >= 0)
);

CREATE INDEX idx_producto_categoria ON producto (id_categoria);
CREATE INDEX idx_producto_nombre    ON producto (LOWER(nombre));

-- ---------------------------------------------------------------------------
-- MOVIMIENTO — registro de cada entrada o salida que modifica el stock
-- ---------------------------------------------------------------------------
CREATE TABLE movimiento (
    id_movimiento  SERIAL PRIMARY KEY,
    id_producto    INTEGER NOT NULL REFERENCES producto (id_producto)  ON DELETE RESTRICT,
    id_usuario     INTEGER NOT NULL REFERENCES usuario (id_usuario)    ON DELETE RESTRICT,
    id_proveedor   INTEGER          REFERENCES proveedor (id_proveedor) ON DELETE SET NULL,
    tipo           VARCHAR(10)  NOT NULL,
    motivo         VARCHAR(20),
    cantidad       INTEGER      NOT NULL,
    stock_resultante INTEGER    NOT NULL,
    observacion    TEXT,
    fecha          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_movimiento_tipo     CHECK (tipo IN ('ENTRADA', 'SALIDA')),
    -- PC3: la cantidad registrada siempre debe ser mayor que cero.
    CONSTRAINT chk_movimiento_cantidad CHECK (cantidad > 0),
    CONSTRAINT chk_movimiento_motivo   CHECK (
        motivo IS NULL OR motivo IN ('VENTA', 'MERMA', 'DEVOLUCION', 'COMPRA', 'AJUSTE')
    )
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
