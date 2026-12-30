const Joi = require('joi');

// CU04: una palabra (o frase corta) de la lista de palabras inapropiadas.
// Se guarda recortada, con un solo espacio entre palabras y en minúsculas,
// para que "palabra fea" y "palabra   fea" no queden como dos entradas.
const palabraSchema = Joi.object({
  palabra: Joi.string().trim().replace(/\s+/g, ' ').lowercase().min(1).max(100).required().messages({
    'string.base': 'La palabra tiene que ser un texto',
    'string.empty': 'La palabra no puede estar vacía',
    'string.min': 'La palabra no puede estar vacía',
    'string.max': 'La palabra puede tener hasta 100 caracteres',
    'any.required': 'La palabra es obligatoria',
  }),
});

const idPalabraSchema = Joi.object({
  id: Joi.number().integer().positive().required(),
});

const listarPalabrasSchema = Joi.object({
  pagina: Joi.number().integer().min(1).default(1),
  limite: Joi.number().integer().min(1).max(100).default(20),
  buscar: Joi.string().trim().max(100).allow(''),
});

const verificarTextoSchema = Joi.object({
  texto: Joi.string().allow('').max(5000).required(),
});

module.exports = {
  crearPalabraSchema: palabraSchema,
  editarPalabraSchema: palabraSchema,
  idPalabraSchema,
  listarPalabrasSchema,
  verificarTextoSchema,
};
