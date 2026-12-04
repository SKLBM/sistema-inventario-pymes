'use strict';

const { query, withTransaction } = require('../config/db');
const AppError = require('../utils/AppError');
const { hashearPassword } = require('./auth.service');
const auditoria = require('./auditoria.service');

/**
 * Gestión de usuarios. Todas las operaciones quedan restringidas al rol
 * ADMINISTRADOR (PC2) y se registran en la bitácora, conforme a la evidencia
 * comprometida en la sección 5.1 del portafolio.
 */
async function listar() {
  const { rows } = await query(
    `SELECT id_usuario, nombre, email, rol, activo, creado_en
       FROM usuario ORDER BY nombre`
  );
  return rows;
}

async function crear({ nombre, email, password, rol }, ejecutor) {
  const existente = await query('SELECT 1 FROM usuario WHERE LOWER(email) = LOWER($1)', [email]);
  if (existente.rowCount > 0) {
    throw new AppError('Ya existe un usuario con ese correo.', 409, 'EMAIL_DUPLICADO');
  }

  const passwordHash = await hashearPassword(password);
  const { rows } = await query(
    `INSERT INTO usuario (nombre, email, password_hash, rol)
     VALUES ($1, $2, $3, $4)
     RETURNING id_usuario, nombre, email, rol, activo, creado_en`,
    [nombre, email, passwordHash, rol]
  );

  await auditoria.registrar({
    idUsuario: ejecutor.id,
    evento: 'USUARIO_ALTA',
    resultado: 'EXITOSO',
    detalle: `Creó al usuario ${email} con rol ${rol}`,
  });

  return rows[0];
}

/**
 * Debe quedar al menos un administrador activo. Se llama dentro de la
 * transacción del cambio, antes de quitarle el rol o desactivar a `idUsuario`.
 * El FOR UPDATE bloquea a los administradores activos: si dos cambios llegan a
 * la vez, el segundo espera y vuelve a contar con el resultado del primero.
 */
async function verificarQuedaAdministrador(client, idUsuario) {
  const { rows } = await client.query(
    "SELECT id_usuario FROM usuario WHERE rol = 'ADMINISTRADOR' AND activo FOR UPDATE"
  );
  const esAdministrador = rows.some((r) => r.id_usuario === Number(idUsuario));
  if (esAdministrador && rows.length === 1) {
    throw new AppError(
      'Debe quedar al menos un administrador activo. Asigne el rol a otro usuario antes.',
      409,
      'ULTIMO_ADMINISTRADOR'
    );
  }
}

async function actualizar(idUsuario, datos, ejecutor) {
  const { rows: existentes } = await query('SELECT id_usuario FROM usuario WHERE id_usuario = $1', [
    idUsuario,
  ]);
  if (!existentes[0]) {
    throw new AppError('El usuario indicado no existe.', 404, 'USUARIO_NO_ENCONTRADO');
  }
  if (datos.activo === false && Number(idUsuario) === Number(ejecutor.id)) {
    throw new AppError('No puede desactivar su propia cuenta.', 409, 'AUTO_DESACTIVACION');
  }

  const passwordHash = datos.password ? await hashearPassword(datos.password) : null;

  const rows = await withTransaction(async (client) => {
    if (datos.rol === 'ENCARGADO' || datos.activo === false) {
      await verificarQuedaAdministrador(client, idUsuario);
    }
    const resultado = await client.query(
      `UPDATE usuario
          SET nombre        = COALESCE($2, nombre),
              rol           = COALESCE($3, rol),
              activo        = COALESCE($4, activo),
              password_hash = COALESCE($5, password_hash)
        WHERE id_usuario = $1
        RETURNING id_usuario, nombre, email, rol, activo, creado_en`,
      [idUsuario, datos.nombre ?? null, datos.rol ?? null, datos.activo ?? null, passwordHash]
    );
    return resultado.rows;
  });

  await auditoria.registrar({
    idUsuario: ejecutor.id,
    evento: 'USUARIO_MODIFICACION',
    resultado: 'EXITOSO',
    detalle: `Modificó al usuario ${rows[0].email}${datos.rol ? ` (rol → ${datos.rol})` : ''}`,
  });

  return rows[0];
}

/** Baja lógica: se desactiva la cuenta y se conserva su historial. */
async function desactivar(idUsuario, ejecutor) {
  if (Number(idUsuario) === Number(ejecutor.id)) {
    throw new AppError('No puede desactivar su propia cuenta.', 409, 'AUTO_DESACTIVACION');
  }

  const rows = await withTransaction(async (client) => {
    await verificarQuedaAdministrador(client, idUsuario);
    const resultado = await client.query(
      `UPDATE usuario SET activo = FALSE WHERE id_usuario = $1
       RETURNING id_usuario, nombre, email, rol, activo`,
      [idUsuario]
    );
    return resultado.rows;
  });
  if (!rows[0]) {
    throw new AppError('El usuario indicado no existe.', 404, 'USUARIO_NO_ENCONTRADO');
  }

  await auditoria.registrar({
    idUsuario: ejecutor.id,
    evento: 'USUARIO_BAJA',
    resultado: 'EXITOSO',
    detalle: `Desactivó al usuario ${rows[0].email}`,
  });

  return rows[0];
}

module.exports = { listar, crear, actualizar, desactivar };
