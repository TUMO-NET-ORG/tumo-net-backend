const { crearTurnoSchema } = require('../validators/turno.validator');
const { listarTurnos: listarTurnosService, crearTurno: crearTurnoService } = require('../services/turno.service');
const { responderDatosInvalidos } = require('../utils/respuesta');

// GET /api/v1/turnos
async function listarTurnos(req, res) {
  const turnos = await listarTurnosService();
  return res.status(200).json({ turnos });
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

  const turno = await crearTurnoService(validacion.value, req.usuario.id);
  return res.status(201).json({ turno });
}

module.exports = { listarTurnos, crearTurno };
