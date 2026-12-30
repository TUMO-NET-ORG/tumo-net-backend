const { crearTurnoSchema, editarTurnoSchema, idTurnoSchema } = require('../validators/turno.validator');
const turnoService = require('../services/turno.service');
const { responderDatosInvalidos } = require('../utils/respuesta');

// GET /api/v1/turnos
async function listarTurnos(req, res) {
  const turnos = await turnoService.listarTurnos();
  return res.status(200).json({ turnos });
}

// GET /api/v1/turnos/:id
async function obtenerTurno(req, res) {
  const validacionId = idTurnoSchema.validate(req.params);
  if (validacionId.error) {
    return responderDatosInvalidos(res, validacionId.error);
  }

  const turno = await turnoService.obtenerTurno(validacionId.value.id);
  return res.status(200).json({ turno });
}

// POST /api/v1/turnos
async function crearTurno(req, res) {
  const validacion = crearTurnoSchema.validate(req.body ?? {}, {
    abortEarly: false,
    stripUnknown: true,
  });
  if (validacion.error) {
    return responderDatosInvalidos(res, validacion.error);
  }

  const turno = await turnoService.crearTurno(validacion.value, req.usuario.id);
  return res.status(201).json({ turno });
}

// PATCH /api/v1/turnos/:id
async function editarTurno(req, res) {
  const validacionId = idTurnoSchema.validate(req.params);
  if (validacionId.error) {
    return responderDatosInvalidos(res, validacionId.error);
  }

  const validacion = editarTurnoSchema.validate(req.body ?? {}, {
    abortEarly: false,
    stripUnknown: true,
  });
  if (validacion.error) {
    return responderDatosInvalidos(res, validacion.error);
  }

  const turno = await turnoService.editarTurno(validacionId.value.id, validacion.value);
  return res.status(200).json({ turno });
}

// DELETE /api/v1/turnos/:id
async function eliminarTurno(req, res) {
  const validacionId = idTurnoSchema.validate(req.params);
  if (validacionId.error) {
    return responderDatosInvalidos(res, validacionId.error);
  }

  await turnoService.eliminarTurno(validacionId.value.id);
  return res.status(204).send();
}

module.exports = { listarTurnos, obtenerTurno, crearTurno, editarTurno, eliminarTurno };
