const Joi = require('joi');

// Ejemplo: { referencia: 'G1', nombre: 'Martes y jueves de 17 a 19' }
const crearTurnoSchema = Joi.object({
  referencia: Joi.string().trim().min(1).max(20).required()
    .messages({ 'any.required': 'Indicá la referencia del turno' }),
  nombre: Joi.string().trim().min(3).max(100).required()
    .messages({ 'any.required': 'Indicá el nombre del turno' }),
});

module.exports = { crearTurnoSchema };
