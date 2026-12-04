# Sistema Web de Gestión de Inventario para Pequeños Comercios Minoristas

Proyecto de Título — Ingeniería en Computación e Informática, Universidad Andrés Bello.
Autor: Lucas Alejandro Bravo Martínez · Profesor guía: Gustavo Adolfo Soto Gómez.

Aplicación web que digitaliza el control de stock de pequeños comercios minoristas
chilenos (ferreterías, minimarkets, bazares). Implementa la arquitectura de tres capas
y los puntos de control definidos en el portafolio del proyecto.

---

## Arquitectura

| Capa | Tecnología | Responsabilidad |
|------|-----------|-----------------|
| Presentación | React 19 + Tailwind CSS 4 (Vite) | Interfaz, formularios, dashboard y reportes |
| Lógica de negocio | Node.js + Express 4 | API REST, reglas de negocio, autenticación JWT |
| Datos | PostgreSQL 16 | Productos, movimientos, usuarios, alertas y bitácora |

## Puntos de control implementados

Cada punto de control de la sección 5.1 del portafolio tiene una ubicación concreta
en el código y al menos un caso de prueba automatizado que lo verifica:

| Punto de control | Implementación | Casos de prueba |
|------------------|----------------|-----------------|
| PC1 — Autenticación y sesión | `src/middleware/auth.js` · `src/services/auth.service.js` | CP-AUTH-01 a CP-AUTH-08 |
| PC2 — Autorización por rol | `src/middleware/auth.js` (`autorizar`) | CP-PROD-07, CP-PROD-08, CP-PROD-09 |
| PC3 — Validación de entrada | `src/middleware/validate.js` · `src/schemas/index.js` | CP-PROD-05, CP-PROD-06, CP-MOV-06, CP-MOV-07 |
| PC4 — Verificación de stock | `src/services/movimiento.service.js` | CP-MOV-03, CP-MOV-04, CP-MOV-05 |
| PC5 — Evaluación de umbral mínimo | `src/services/movimiento.service.js` (`evaluarUmbral`) | CP-MOV-08 a CP-MOV-12 |
| PC6 — Integridad transaccional | `src/config/db.js` (`withTransaction`) | CP-MOV-13, CP-MOV-14, CP-MOV-15 |

El detalle de los 145 casos, incluidos los del módulo de sugerencia de compra, está en
[docs/casos-de-prueba.md](docs/casos-de-prueba.md).

---

## Módulo de sugerencia de compra

Evolución del módulo de alertas: además del stock mínimo que fija el encargado, el
sistema calcula **cuánto pedir de cada producto a cada proveedor** según la venta real
de las últimas semanas, sugiere un **mínimo** para las alertas y registra los
**pedidos de compra** para saber qué viene en camino.

- Revisión periódica por proveedor: cada pedido cubre la venta de R + L días (cada
  cuántos días se le pide y cuánto demora en entregar) más un stock de seguridad según
  el nivel de servicio elegido.
- La venta diaria se calcula en hora de Chile, contando solo las ventas, con los días
  sin ventas en 0 y excluyendo los días en que el producto estuvo sin stock.
- Redondea a la unidad de compra (packs), limita los perecibles según su vida útil y
  explica cada sugerencia en lenguaje simple.
- Al recibir un pedido se registran las entradas con el mismo servicio de movimientos,
  en una sola transacción: sube el stock, se cierran las alertas y queda en la bitácora.

El método, la API, las decisiones de diseño y el resumen de cambios para el portafolio
(modelo de datos, endpoints y eventos de auditoría) están en
[docs/modulo-sugerencia-compra.md](docs/modulo-sugerencia-compra.md).

---

## Puesta en marcha

### Requisitos

- Node.js 20 o superior
- PostgreSQL 16 (local o vía Docker)

### 1. Base de datos

Con Docker (recomendado):

```bash
docker compose up -d
```

O bien, con una instalación local de PostgreSQL, cree las bases de datos:

```sql
CREATE DATABASE inventario;
CREATE DATABASE inventario_test;
```

### 2. Backend

```bash
cd backend
npm install
cp .env.example .env      # ajuste las credenciales si es necesario
npm run db:setup          # aplica el esquema y carga los datos de prueba
npm run dev               # API en http://localhost:4000
```

Opcional — generar un historial de movimientos para las demostraciones:

```bash
npm run db:demo-reposicion   # 60 días de ventas para la sugerencia de compra (tras db:setup)
node db/demo.js 12           # o bien 12 días de movimientos aleatorios para el dashboard
```

`db:demo-reposicion` deja productos de venta estable, esporádica, con quiebres de stock,
sin rotación, perecibles, sin historial suficiente y sin proveedor habitual, además de un
pedido en camino. Siempre produce el mismo historial, relativo al día en que se ejecuta.

### 3. Frontend

```bash
cd frontend
npm install
npm run dev               # interfaz en http://localhost:5173
```

### Usuarios de prueba

| Correo | Contraseña | Rol |
|--------|-----------|-----|
| `admin@comercio.cl` | `Inventario2026` | Administrador |
| `encargado@comercio.cl` | `Inventario2026` | Encargado de inventario |

---

## Pruebas

```bash
cd backend
npm test                  # suite completa (Jest + Supertest)
npm run test:coverage     # con reporte de cobertura
```

Las pruebas se ejecutan contra la base `inventario_test`, que se reinicia antes de
cada caso. La suite (145 casos) cubre los seis puntos de control, incluyendo dos casos
de concurrencia: CP-MOV-15 lanza diez salidas simultáneas sobre el mismo producto y
CP-PED-14 cinco recepciones simultáneas del mismo pedido. Las pruebas de la sugerencia
de compra corren con la sesión de PostgreSQL en UTC, para verificar que el corte de los
días en hora de Chile no depende del servidor.

---

## Estructura del proyecto

```
inventario-pymes/
├── docker-compose.yml          PostgreSQL local (desarrollo y pruebas)
├── backend/
│   ├── db/
│   │   ├── schema.sql          Modelo entidad-relación (sección 5.2)
│   │   ├── seed.sql            Datos iniciales
│   │   ├── setup.js            Aplica esquema y datos
│   │   ├── demo.js             Historial de movimientos para demostraciones
│   │   └── demo-reposicion.js  60 días de ventas para la sugerencia de compra
│   ├── src/
│   │   ├── config/             Configuración, pool de conexiones y parámetros
│   │   │                       de la sugerencia de compra (reposicion.js)
│   │   ├── middleware/         PC1, PC2, PC3 y manejo central de errores
│   │   ├── schemas/            Esquemas de validación (Zod)
│   │   ├── services/           Lógica de negocio: PC4, PC5, PC6, cálculo de la
│   │   │                       sugerencia (reposicion.calculo.js) y pedidos
│   │   ├── routes/             Endpoints de la API REST
│   │   ├── app.js              Aplicación Express
│   │   └── server.js           Punto de entrada
│   └── tests/                  Casos de prueba por módulo
├── docs/                       Casos de prueba, capturas y módulo de sugerencia de compra
└── frontend/
    └── src/
        ├── api/                Cliente HTTP con manejo de sesión
        ├── context/            Estado de autenticación
        ├── components/         Componentes de interfaz reutilizables
        └── pages/              Vistas: Login, Dashboard, Productos, Proveedores,
                                Movimiento, Alertas, Sugerencia de compra,
                                Pedidos en camino, Reportes, Usuarios
```

---

## Endpoints principales

| Método | Ruta | Descripción | Rol |
|--------|------|-------------|-----|
| `POST` | `/api/auth/login` | Inicio de sesión, devuelve el token JWT | público |
| `GET` | `/api/productos` | Catálogo con búsqueda y filtros | autenticado |
| `POST` | `/api/productos` | Alta de producto | ambos |
| `DELETE` | `/api/productos/:id` | Baja lógica del producto | administrador |
| `GET` | `/api/movimientos` | Historial de movimientos | autenticado |
| `POST` | `/api/movimientos` | Registra entrada o salida (PC3–PC6) | ambos |
| `GET` | `/api/alertas` | Alertas de stock mínimo | autenticado |
| `PUT` | `/api/proveedores/:id` | Edición del proveedor, incluida su frecuencia de pedido y días de entrega | ambos |
| `DELETE` | `/api/proveedores/:id` | Baja lógica del proveedor; sus productos quedan sin proveedor habitual | administrador |
| `GET` | `/api/reposicion/sugerencias` | Sugerencia de compra por proveedor | ambos |
| `GET` | `/api/pedidos-compra` | Pedidos de compra por estado | ambos |
| `POST` | `/api/pedidos-compra` | Crea un pedido pendiente | ambos |
| `POST` | `/api/pedidos-compra/:id/recibir` | Recibe el pedido y registra las entradas (PC3–PC6) | ambos |
| `POST` | `/api/pedidos-compra/:id/cancelar` | Cancela un pedido pendiente | ambos |
| `GET` | `/api/reportes/movimientos` | Reporte por período | autenticado |
| `GET` | `/api/usuarios` | Gestión de usuarios y bitácora | administrador |

---

## Seguridad

Medidas incorporadas según el OWASP Top 10 (sección 6.5 del portafolio):

- Contraseñas cifradas con bcrypt; tokens JWT con expiración configurable.
- Autorización por rol verificada en cada endpoint, no solo en la interfaz.
- Consultas parametrizadas en todas las operaciones sobre la base de datos.
- Límite de intentos de inicio de sesión por correo y por dirección IP.
- Cabeceras de seguridad con Helmet y CORS restringido al origen del frontend.
- Variables sensibles fuera del repositorio (`.env` no versionado).
- Manejo centralizado de errores, sin exponer trazas al cliente.
- Bitácora de accesos, intentos denegados, cambios sobre las cuentas, ediciones de
  productos y proveedores, bajas de productos y proveedores, y alta, recepción y
  cancelación de pedidos de compra.

## Respaldos

El plan de respaldos de la sección 9.3 del portafolio se ejecuta con `pg_dump`:

```bash
pg_dump -h localhost -U postgres -d inventario -F c -f respaldo_$(date +%F).dump
pg_restore -h localhost -U postgres -d inventario --clean respaldo_2026-09-17.dump
```

Objetivos de recuperación comprometidos: RPO de 24 horas y RTO de 4 horas, con
prueba de restauración mensual documentada.
