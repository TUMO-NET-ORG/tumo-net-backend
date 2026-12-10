const pool = require('../../../config/db');
const grupoRepository = require('./grupo.repository');

const COLUMNAS = 'id, referencia, nombre, fecha_creacion AS fechaCreacion';

// Incluye cuántos estudiantes tiene cada turno (sin contar a los dados de baja).
async function listar() {
  const [turnos] = await pool.execute(
    `SELECT t.id, t.referencia, t.nombre, t.fecha_creacion AS fechaCreacion,
            (SELECT COUNT(*)
               FROM usuario_turnos ut
               JOIN usuarios u ON u.id = ut.usuario_id
               JOIN roles r ON r.id = u.id_rol
               JOIN estado_usuario e ON e.id = u.id_estado
              WHERE ut.turno_id = t.id AND r.codigo = 'estudiante'
                AND e.codigo <> 'dado_de_baja') AS cantidadEstudiantes
       FROM turnos t
      ORDER BY t.referencia`,
  );
  return turnos.map((turno) => ({ ...turno, cantidadEstudiantes: Number(turno.cantidadEstudiantes) }));
}

async function buscarPorId(id) {
  const [filas] = await pool.execute(
    `SELECT ${COLUMNAS} FROM turnos WHERE id = ?`,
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

// De los ids indicados, devuelve los que existen.
async function buscarIdsExistentes(ids) {
  if (ids.length === 0) return [];
  // pool.query (y no execute) porque query expande el array en "IN (?)"
  const [filas] = await pool.query('SELECT id FROM turnos WHERE id IN (?)', [ids]);
  return filas.map((fila) => fila.id);
}

// Turnos de un usuario, ordenados por referencia.
async function listarDeUsuario(usuarioId) {
  const [turnos] = await pool.execute(
    `SELECT t.id, t.referencia, t.nombre
       FROM usuario_turnos ut
       JOIN turnos t ON t.id = ut.turno_id
      WHERE ut.usuario_id = ?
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
      WHERE ut.usuario_id IN (?)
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
  listar,
  buscarPorId,
  crear,
  buscarIdsExistentes,
  listarDeUsuario,
  referenciasPorUsuario,
  reemplazarDeUsuario,
};
