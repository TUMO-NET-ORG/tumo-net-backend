const Joi = require('joi');
const { TIPOS_REACCION } = require('../utils/reacciones');

const crearPublicacionSchema = Joi.object({
  texto: Joi.string().trim().min(1).max(5000).required(),
  enlace_url: Joi.string().trim().uri({ scheme: ['http', 'https'] }).max(500).allow('', null),
  disciplina_id: Joi.number().integer().positive().required(),
  grupo_id: Joi.number().integer().positive(),
});

const editarPublicacionSchema = Joi.object({
  texto: Joi.string().trim().min(1).max(5000).required(),
  enlace_url: Joi.string().trim().uri({ scheme: ['http', 'https'] }).max(500).allow('', null),
  disciplina_id: Joi.number().integer().positive().required(),
  imagenes_eliminar: Joi.array().items(Joi.number().integer().positive()).unique().default([]),
});

const idPublicacionSchema = Joi.object({
  id: Joi.number().integer().positive().required(),
});

const idsComentarioSchema = Joi.object({
  id: Joi.number().integer().positive().required(),
  comentarioId: Joi.number().integer().positive().required(),
});

const crearComentarioSchema = Joi.object({
  texto: Joi.string().trim().min(1).max(2000).required(),
});

const reaccionSchema = Joi.object({
  tipo: Joi.string().valid(...TIPOS_REACCION).required(),
});

const listarPublicacionesSchema = Joi.object({
  pagina: Joi.number().integer().min(1).default(1),
  limite: Joi.number().integer().min(1).max(100).default(20),
  disciplina: Joi.string().trim().max(30).allow('', null),
  estado: Joi.string().valid('activas', 'dadas_de_baja').default('activas'),
  grupo_id: Joi.number().integer().positive(),
});

module.exports = {
  crearPublicacionSchema,
  editarPublicacionSchema,
  idPublicacionSchema,
  idsComentarioSchema,
  crearComentarioSchema,
  reaccionSchema,
  listarPublicacionesSchema,
};
