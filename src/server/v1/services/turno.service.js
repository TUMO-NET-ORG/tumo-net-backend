const turnoRepository = require('../repositories/turno.repository');
const grupoRepository = require('../repositories/grupo.repository');
const { validarResponsablesDeTurno } = require('./grupo.service');
const { ROLES_RESPONSABLES_DE_TURNO } = require('../utils/roles');
const AppError = require('../errors/AppError');

// Traduce el error de MySQL por referencia o nombre de grupo repetidos a un 409.
function traducirDuplicado(err, { referencia, nombre }) {
  if (err.code !== 'ER_DUP_ENTRY') return err;
  // El turno tiene su grupo: puede chocar la referencia o el nombre del grupo.
  if (String(err.sqlMessage || err.message).includes('uk_grupo_nombre')) {
    return new AppError(
      409,
      `Ya existe un grupo llamado "${turnoRepository.nombreGrupoDeTurno({ referencia, nombre })}"`,
      'GRUPO_YA_EXISTE',
    );
  }
  return new AppError(409, `Ya existe un turno con la referencia ${referencia}`, 'TURNO_YA_EXISTE');
}

async function buscarTurnoOFallar(id) {
  const turno = await turnoRepository.buscarPorId(id);
  if (!turno) {
    throw new AppError(404, 'El turno no existe', 'TURNO_NO_ENCONTRADO');
  }
  return turno;
}

// CU18: listado de turnos activos (público: lo usa el registro).
async function listarTurnos() {
  return turnoRepository.listar();
}

/* CU18: un turno con los responsables de su grupo. `automatico` marca a los tutores
 y líderes de taller (no se pueden sacar); el resto son los extras. */
async function obtenerTurno(id) {
  const turno = await buscarTurnoOFallar(id);
  const personas = turno.grupoId ? await grupoRepository.buscarIntegrantes(turno.grupoId) : [];
  const responsables = personas
    .filter((persona) => persona.es_responsable)
    .map(({ es_responsable, fecha_alta, ...persona }) => ({
      ...persona,
      automatico: ROLES_RESPONSABLES_DE_TURNO.includes(persona.rol),
    }));
  return { ...turno, responsables };
}

// CU18: alta de un turno (solo superadmin). La referencia es única (G1, G2, ...).
// Crea también su grupo de turno, con los tutores y líderes como responsables.
async function crearTurno({ referencia, nombre }, creadoPorId) {
  let turnoId;
  try {
    turnoId = await turnoRepository.crear({ referencia, nombre, creadoPor: creadoPorId });
  } catch (err) {
    throw traducirDuplicado(err, { referencia, nombre });
  }
  return turnoRepository.buscarPorId(turnoId);
}

/* CU18: edición de un turno (solo superadmin). Se puede cambiar la referencia y/o el
 nombre (también se renombra su grupo) y los responsables extra de su grupo. */
async function editarTurno(id, cambios) {
  const turno = await buscarTurnoOFallar(id);
  const referencia = cambios.referencia ?? turno.referencia;
  const nombre = cambios.nombre ?? turno.nombre;

  // Se valida todo antes de guardar nada.
  const extras = cambios.responsables !== undefined
    ? await validarResponsablesDeTurno(cambios.responsables)
    : undefined;

  if (referencia !== turno.referencia || nombre !== turno.nombre) {
    try {
      await turnoRepository.actualizar(id, { referencia, nombre });
    } catch (err) {
      throw traducirDuplicado(err, { referencia, nombre });
    }
  }

  if (extras !== undefined && turno.grupoId) {
    await grupoRepository.actualizarResponsablesDeTurno(turno.grupoId, extras);
  }

  return obtenerTurno(id);
}

/* CU18: baja lógica de un turno y de su grupo (solo superadmin). Solo si el grupo no
 tiene integrantes: hay que cambiar de turno a sus estudiantes primero. */
async function eliminarTurno(id) {
  const resultado = await turnoRepository.darDeBaja(id);
  if (!resultado) {
    throw new AppError(404, 'El turno no existe', 'TURNO_NO_ENCONTRADO');
  }
  if (resultado.integrantes) {
    throw new AppError(
      409,
      `No se puede eliminar: el turno tiene ${resultado.integrantes} estudiante(s). Cambialos de turno primero.`,
      'TURNO_CON_ESTUDIANTES',
      { integrantes: resultado.integrantes },
    );
  }
}

module.exports = { listarTurnos, obtenerTurno, crearTurno, editarTurno, eliminarTurno };
