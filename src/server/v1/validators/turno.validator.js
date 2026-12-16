const Joi = require('joi');

const referencia = Joi.string().trim().min(1).max(20)
  .messages({ 'any.required': 'Indicá la referencia del turno' });
const nombre = Joi.string().trim().min(3).max(100)
  .messages({ 'any.required': 'Indicá el nombre del turno' });

// Ejemplo: { referencia: 'G1', nombre: 'Martes y jueves de 17 a 19' }
const crearTurnoSchema = Joi.object({
  referencia: referencia.required(),
  nombre: nombre.required(),
});

// Edición (solo superadmin): referencia y/o nombre, y/o los responsables de su grupo
// (ids de trabajadores; tutores y líderes son automáticos y se mantienen igual).
const editarTurnoSchema = Joi.object({
  referencia,
  nombre,
  responsables: Joi.array()
    .items(Joi.number().integer().positive())
    .unique()
    .messages({ 'array.unique': 'Hay un responsable repetido' }),
})
  .min(1)
  .messages({ 'object.min': 'Indicá al menos un dato para modificar' });

const idTurnoSchema = Joi.object({
  id: Joi.number().integer().positive().required(),
});

module.exports = { crearTurnoSchema, editarTurnoSchema, idTurnoSchema };
