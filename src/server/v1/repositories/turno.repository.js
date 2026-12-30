const pool = require('../../../config/db');
const grupoRepository = require('./grupo.repository');

// Turnos activos. Incluye cuántos estudiantes tiene cada uno (sin contar a los
// dados de baja) y el id de su grupo de turno.
async function listar() {
  const [turnos] = await pool.execute(
    `SELECT t.id, t.referencia, t.nombre, t.fecha_creacion AS fechaCreacion,
            (SELECT g.id FROM grupos g WHERE g.turno_id = t.id) AS grupoId,
            (SELECT COUNT(*)
               FROM usuario_turnos ut
               JOIN usuarios u ON u.id = ut.usuario_id
               JOIN roles r ON r.id = u.id_rol
               JOIN estado_usuario e ON e.id = u.id_estado
              WHERE ut.turno_id = t.id AND r.codigo = 'estudiante'
                AND e.codigo <> 'dado_de_baja') AS cantidadEstudiantes
       FROM turnos t
      WHERE t.activo = 1
      ORDER BY t.referencia`,
  );
  return turnos.map((turno) => ({ ...turno, cantidadEstudiantes: Number(turno.cantidadEstudiantes) }));
}

// Turno activo con el id de su grupo de turno, o undefined.
async function buscarPorId(id) {
  const [filas] = await pool.execute(
    `SELECT t.id, t.referencia, t.nombre, t.fecha_creacion AS fechaCreacion,
            (SELECT g.id FROM grupos g WHERE g.turno_id = t.id) AS grupoId
       FROM turnos t
      WHERE t.id = ? AND t.activo = 1`,
    [id],
  );
  return filas[0];
}

// Nombre del grupo de un turno: "Turno G1 - Martes y jueves de 17 a 19".
function nombreGrupoDeTurno({ referencia, nombre }) {
  return `Turno ${referencia} - ${nombre}`;
}

/* Crea el turno y su grupo (tipo turno, con quien lo crea como responsable) en UNA
 transacción. Devuelve el id del turno. Si la referencia o el nombre del grupo ya
 existen, MySQL tira ER_DUP_ENTRY (uk_turno_referencia / uk_grupo_nombre). */
async function crear({ referencia, nombre, creadoPor }) {
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const [resultado] = await conexion.execute(
      'INSERT INTO turnos (referencia, nombre, creado_por) VALUES (?, ?, ?)',
      [referencia, nombre, creadoPor],
    );
    await grupoRepository.crearDeTurno(conexion, {
      turnoId: resultado.insertId,
      nombre: nombreGrupoDeTurno({ referencia, nombre }),
      creadoPor,
    });
    await conexion.commit();
    return resultado.insertId;
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

/* Cambia la referencia y el nombre del turno y renombra su grupo ("Turno G1 - nombre")
 en UNA transacción. Si la referencia o el nombre del grupo ya existen, MySQL tira
 ER_DUP_ENTRY (uk_turno_referencia / uk_grupo_nombre). */
async function actualizar(id, { referencia, nombre }) {
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    await conexion.execute(
      'UPDATE turnos SET referencia = ?, nombre = ? WHERE id = ? AND activo = 1',
      [referencia, nombre, id],
    );
    await conexion.execute(
      "UPDATE grupos SET nombre = ? WHERE turno_id = ? AND tipo = 'turno'",
      [nombreGrupoDeTurno({ referencia, nombre }), id],
    );
    await conexion.commit();
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

/* Baja lógica del turno y de su grupo, solo si el grupo no tiene integrantes
 (estudiantes). Devuelve { ok: true }, { integrantes: n } si tiene, o null si el
 turno no existe o ya estaba dado de baja. */
async function darDeBaja(id) {
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();

    // Bloquea el turno: si al mismo tiempo se le asigna a alguien, espera.
    const [turnos] = await conexion.execute(
      'SELECT id FROM turnos WHERE id = ? AND activo = 1 FOR UPDATE',
      [id],
    );
    if (turnos.length === 0) {
      await conexion.rollback();
      return null;
    }

    const [[{ integrantes }]] = await conexion.execute(
      `SELECT COUNT(*) AS integrantes
         FROM grupo_integrantes gi
         JOIN grupos g ON g.id = gi.grupo_id
        WHERE g.turno_id = ? AND gi.es_responsable = 0`,
      [id],
    );
    if (Number(integrantes) > 0) {
      await conexion.rollback();
      return { integrantes: Number(integrantes) };
    }

    await conexion.execute('UPDATE turnos SET activo = 0 WHERE id = ?', [id]);
    await conexion.execute("UPDATE grupos SET activo = 0 WHERE turno_id = ? AND tipo = 'turno'", [id]);
    await conexion.commit();
    return { ok: true };
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

// De los ids indicados, devuelve los que existen (y están activos).
async function buscarIdsExistentes(ids) {
  if (ids.length === 0) return [];
  // pool.query (y no execute) porque query expande el array en "IN (?)"
  const [filas] = await pool.query('SELECT id FROM turnos WHERE id IN (?) AND activo = 1', [ids]);
  return filas.map((fila) => fila.id);
}

// Turnos de un usuario, ordenados por referencia.
async function listarDeUsuario(usuarioId) {
  const [turnos] = await pool.execute(
    `SELECT t.id, t.referencia, t.nombre
       FROM usuario_turnos ut
       JOIN turnos t ON t.id = ut.turno_id
      WHERE ut.usuario_id = ? AND t.activo = 1
      ORDER BY t.referencia`,
    [usuarioId],
  );
  return turnos;
}

// Referencias de los turnos de varios usuarios, en una sola consulta (para el
// listado). Devuelve { [usuarioId]: ['G1', 'G2'] }; quien no tiene turnos no aparece.
async function referenciasPorUsuario(usuarioIds) {
  if (usuarioIds.length === 0) return {};
  // pool.query (y no execute) porque query expande el array en "IN (?)"
  const [filas] = await pool.query(
    `SELECT ut.usuario_id AS usuarioId, t.referencia
       FROM usuario_turnos ut
       JOIN turnos t ON t.id = ut.turno_id
      WHERE ut.usuario_id IN (?) AND t.activo = 1
      ORDER BY t.referencia`,
    [usuarioIds],
  );
  return filas.reduce((porUsuario, { usuarioId, referencia }) => {
    (porUsuario[usuarioId] ??= []).push(referencia);
    return porUsuario;
  }, {});
}

/* Deja al usuario EXACTAMENTE con estos turnos y lo pasa de grupo: sale de los
 grupos de los turnos que pierde y entra (como integrante) a los de los turnos nuevos.
 Recibe la conexión de una transacción abierta (el alta o la edición del usuario). */
async function reemplazarDeUsuario(conexion, usuarioId, turnoIds) {
  const [anteriores] = await conexion.execute(
    'SELECT turno_id FROM usuario_turnos WHERE usuario_id = ?',
    [usuarioId],
  );
  const idsAnteriores = anteriores.map((fila) => fila.turno_id);

  await conexion.execute('DELETE FROM usuario_turnos WHERE usuario_id = ?', [usuarioId]);
  if (turnoIds.length > 0) {
    // "VALUES ?" con un array de arrays inserta todas las filas de una vez
    await conexion.query('INSERT INTO usuario_turnos (usuario_id, turno_id) VALUES ?', [
      turnoIds.map((turnoId) => [usuarioId, turnoId]),
    ]);
  }

  const quitados = idsAnteriores.filter((id) => !turnoIds.includes(id));
  const agregados = turnoIds.filter((id) => !idsAnteriores.includes(id));
  await grupoRepository.quitarDeGruposDeTurnos(conexion, usuarioId, quitados);
  await grupoRepository.agregarAGruposDeTurnos(conexion, usuarioId, agregados);
}

module.exports = {
  nombreGrupoDeTurno,
  actualizar,
  darDeBaja,
  listar,
  buscarPorId,
  crear,
  buscarIdsExistentes,
  listarDeUsuario,
  referenciasPorUsuario,
  reemplazarDeUsuario,
};
