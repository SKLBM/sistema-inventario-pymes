'use strict';

/**
 * Casos de prueba del módulo de autenticación.
 * Verifican el punto de control PC1 (autenticación y sesión) y las evidencias
 * de bitácora comprometidas en la sección 5.1 del portafolio.
 */

const { app, pool, request, PASSWORD, reiniciarBaseDatos } = require('./helpers');

beforeAll(reiniciarBaseDatos);
afterAll(() => pool.end());

describe('CP-AUTH — Módulo de autenticación (PC1)', () => {
  test('CP-AUTH-01: credenciales válidas devuelven token y datos del usuario', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'encargado@comercio.cl', password: PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(typeof res.body.datos.token).toBe('string');
    expect(res.body.datos.usuario).toMatchObject({
      email: 'encargado@comercio.cl',
      rol: 'ENCARGADO',
    });
    expect(res.body.datos.usuario.password_hash).toBeUndefined();
  });

  test('CP-AUTH-02: contraseña incorrecta es rechazada con 401', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'encargado@comercio.cl', password: 'incorrecta' });

    expect(res.status).toBe(401);
    expect(res.body.error.codigo).toBe('PC1_CREDENCIALES');
  });

  test('CP-AUTH-03: correo no registrado devuelve el mismo mensaje genérico', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'inexistente@comercio.cl', password: PASSWORD });

    expect(res.status).toBe(401);
    expect(res.body.error.mensaje).toBe('Correo o contraseña incorrectos.');
  });

  test('CP-AUTH-04: el correo mal formado es rechazado por validación (PC3)', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'no-es-correo', password: 'x' });

    expect(res.status).toBe(422);
    expect(res.body.error.codigo).toBe('PC3_VALIDACION');
  });

  test('CP-AUTH-05: una ruta protegida sin token responde 401', async () => {
    const res = await request(app).get('/api/productos');

    expect(res.status).toBe(401);
    expect(res.body.error.codigo).toBe('PC1_SIN_TOKEN');
  });

  test('CP-AUTH-06: un token adulterado es rechazado', async () => {
    const res = await request(app)
      .get('/api/productos')
      .set('Authorization', 'Bearer token.falso.invalido');

    expect(res.status).toBe(401);
    expect(res.body.error.codigo).toBe('PC1_TOKEN_INVALIDO');
  });

  test('CP-AUTH-07: los accesos exitosos y fallidos quedan en la bitácora', async () => {
    const { rows } = await pool.query(
      `SELECT resultado, COUNT(*)::int AS total
         FROM auditoria WHERE evento = 'LOGIN' GROUP BY resultado`
    );
    const porResultado = Object.fromEntries(rows.map((f) => [f.resultado, f.total]));

    expect(porResultado.EXITOSO).toBeGreaterThanOrEqual(1);
    expect(porResultado.FALLIDO).toBeGreaterThanOrEqual(2);
  });

  test('CP-AUTH-08: superados los intentos permitidos la cuenta se bloquea temporalmente', async () => {
    const email = 'admin@comercio.cl';
    for (let intento = 0; intento < 5; intento += 1) {
      // eslint-disable-next-line no-await-in-loop
      await request(app).post('/api/auth/login').send({ email, password: 'clave-erronea' });
    }

    const res = await request(app).post('/api/auth/login').send({ email, password: PASSWORD });

    expect(res.status).toBe(429);
    expect(res.body.error.codigo).toBe('PC1_BLOQUEO_TEMPORAL');
  });
});
