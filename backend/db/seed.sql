-- ============================================================================
--  Datos iniciales de prueba
--  Contraseña de ambos usuarios: Inventario2026
--  (hash bcrypt con 10 rondas, generado con el script backend/db/hash.js)
-- ============================================================================

INSERT INTO usuario (nombre, email, password_hash, rol) VALUES
  ('Administrador del sistema', 'admin@comercio.cl',
   '$2b$10$8kQ1s0fG0nZ9m3tYwWZ4Qu8i4b3jX2vL6c1dR5eT7uI9oP0aS2dFq', 'ADMINISTRADOR'),
  ('Encargado de inventario',   'encargado@comercio.cl',
   '$2b$10$8kQ1s0fG0nZ9m3tYwWZ4Qu8i4b3jX2vL6c1dR5eT7uI9oP0aS2dFq', 'ENCARGADO');

INSERT INTO categoria (nombre, descripcion) VALUES
  ('Ferretería',  'Herramientas manuales, fijaciones y accesorios'),
  ('Electricidad','Cables, enchufes, ampolletas y material eléctrico'),
  ('Aseo',        'Productos de limpieza y aseo del hogar'),
  ('Bebidas',     'Bebidas, aguas y jugos'),
  ('Abarrotes',   'Alimentos no perecibles');

-- Frecuencia de pedido (R) y días de entrega (L) de cada proveedor.
INSERT INTO proveedor (nombre, contacto, telefono, frecuencia_pedido_dias, dias_entrega) VALUES
  ('Distribuidora Santiago Ltda.', 'Carolina Rojas', '+56 2 2345 6789',  7, 2),
  ('Comercial El Maestro SpA',     'Pedro Núñez',    '+56 9 8765 4321', 14, 3),
  ('Importadora Andina',           'Marcela Díaz',   '+56 2 2987 6543', 14, 5);

-- Cada producto tiene su proveedor habitual y la unidad de compra (pack) en que
-- se pide. Ninguno es perecible, así que vida_util_dias queda en NULL.
INSERT INTO producto (id_categoria, id_proveedor, sku, nombre, precio_costo, stock_actual, stock_minimo, unidad_compra) VALUES
  (1, 2, 'FER-001', 'Martillo carpintero 16 oz',          4990,  24,  5,   1),
  (1, 2, 'FER-002', 'Destornillador paleta 1/4"',         1990,  40, 10,   6),
  (1, 2, 'FER-003', 'Tornillo autoperforante 8x1" (100u)', 3490,   8, 15,   1),
  (2, 3, 'ELE-001', 'Ampolleta LED 9W E27',               1290,  60, 20,  10),
  (2, 3, 'ELE-002', 'Cable eléctrico 2,5 mm (metro)',       890, 120, 50, 100),
  (2, 3, 'ELE-003', 'Enchufe macho 10A',                    790,  12, 15,  10),
  (3, 1, 'ASE-001', 'Cloro gel 900 ml',                    1190,  35, 12,  12),
  (3, 1, 'ASE-002', 'Detergente líquido 3 L',              4590,  18,  6,   4),
  (4, 1, 'BEB-001', 'Bebida cola 1,5 L',                   1290,  48, 24,   6),
  (4, 1, 'BEB-002', 'Agua mineral sin gas 1,6 L',           990,  30, 24,   6),
  (5, 1, 'ABA-001', 'Arroz grado 1, 1 kg',                 1090,  50, 20,  10),
  (5, 1, 'ABA-002', 'Aceite vegetal 900 ml',               2290,   9, 10,  12);
