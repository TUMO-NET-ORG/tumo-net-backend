const turnoRepository = require('../repositories/turno.repository');
const AppError = require('../errors/AppError');

// CU18: listado de turnos (lo puede ver cualquier usuario con sesión).
async function listarTurnos() {
  return turnoRepository.listar();
}

// CU18: alta de un turno. La referencia es única (G1, G2, ...). Crea también su
// grupo de turno, con quien lo crea como responsable.
async function crearTurno({ referencia, nombre }, creadoPorId) {
  let turnoId;
  try {
    turnoId = await turnoRepository.crear({ referencia, nombre, creadoPor: creadoPorId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      // El turno crea su grupo: puede chocar la referencia o el nombre del grupo.
      if (String(err.sqlMessage || err.message).includes('uk_grupo_nombre')) {
        throw new AppError(
          409,
          `Ya existe un grupo llamado "${turnoRepository.nombreGrupoDeTurno({ referencia, nombre })}"`,
          'GRUPO_YA_EXISTE',
        );
      }
      throw new AppError(409, `Ya existe un turno con la referencia ${referencia}`, 'TURNO_YA_EXISTE');
    }
    throw err;
  }
  return turnoRepository.buscarPorId(turnoId);
}

module.exports = { listarTurnos, crearTurno };
