'use strict';

const { query } = require('../config/db');

/**
 * Bitácora de eventos del sistema.
 *
 * Genera las evidencias descritas en la sección 5.1 del portafolio: registro de
 * accesos exitosos y fallidos, intentos de operación denegados por rol y
 * cambios sobre las cuentas de usuario (OWASP A09 - Logging and Alerting
 * Failures). Nunca interrumpe el flujo principal: si el registro falla, la
 * operación de negocio continúa.
 *
 * @param {object} evento
 * @param {number|null} evento.idUsuario
 * @param {string|null} evento.emailIntento
 * @param {string} evento.evento     Nombre del evento, p. ej. 'LOGIN'
 * @param {string} evento.resultado  EXITOSO | FALLIDO | DENEGADO
 * @param {string|null} evento.detalle
 * @param {string|null} evento.ip
 */
async function registrar({
  idUsuario = null,
  emailIntento = null,
  evento,
  resultado,
  detalle = null,
  ip = null,
}) {
  try {
    await query(
      `INSERT INTO auditoria (id_usuario, email_intento, evento, resultado, detalle, ip)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [idUsuario, emailIntento, evento, resultado, detalle, ip]
    );
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[auditoria] No se pudo registrar el evento:', error.message);
  }
}

/**
 * Resume los campos que cambiaron entre dos versiones de un registro, p. ej.
 * "stock mínimo 5 → 10; unidad de compra 1 → 6", para que la bitácora muestre
 * qué se editó y no solo que hubo una edición.
 *
 * @param {object} antes
 * @param {object} despues
 * @param {Array<[string, string, string?]>} campos  [campo que se compara, etiqueta,
 *   campo que se muestra]; el tercero sirve para comparar por id y mostrar el nombre.
 */
function describirCambios(antes, despues, campos) {
  const mostrar = (valor) => (valor === null || valor === undefined ? '—' : valor);
  const cambios = campos
    .filter(([campo]) => String(antes[campo]) !== String(despues[campo]))
    .map(
      ([campo, etiqueta, mostrado = campo]) =>
        `${etiqueta} ${mostrar(antes[mostrado])} → ${mostrar(despues[mostrado])}`
    );
  return cambios.length > 0 ? cambios.join('; ') : 'sin cambios';
}

/**
 * Cuenta los intentos fallidos de inicio de sesión de un correo dentro de una
 * ventana de tiempo. Sustenta el bloqueo temporal del punto de control PC1.
 */
async function contarLoginsFallidos(email, minutos) {
  const { rows } = await query(
    `SELECT COUNT(*)::int AS total
       FROM auditoria
      WHERE evento = 'LOGIN'
        AND resultado = 'FALLIDO'
        AND email_intento = $1
        AND fecha > NOW() - ($2 || ' minutes')::interval`,
    [email, String(minutos)]
  );
  return rows[0].total;
}

/**
 * Listado paginado de la bitácora, para la vista de administración.
 */
async function listar({ limite = 100, evento = null } = {}) {
  const { rows } = await query(
    `SELECT a.id_auditoria, a.evento, a.resultado, a.detalle, a.email_intento,
            a.ip, a.fecha, u.nombre AS usuario
       FROM auditoria a
       LEFT JOIN usuario u ON u.id_usuario = a.id_usuario
      WHERE ($1::text IS NULL OR a.evento = $1)
      ORDER BY a.fecha DESC
      LIMIT $2`,
    [evento, limite]
  );
  return rows;
}

module.exports = { registrar, describirCambios, contarLoginsFallidos, listar };
