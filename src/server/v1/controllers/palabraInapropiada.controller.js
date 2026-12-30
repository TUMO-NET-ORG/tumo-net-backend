const {
  crearPalabraSchema,
  editarPalabraSchema,
  idPalabraSchema,
  listarPalabrasSchema,
  verificarTextoSchema,
} = require('../validators/palabraInapropiada.validator');
const palabraService = require('../services/palabraInapropiada.service');
const { detectarPalabras } = require('../services/filtroPalabras.service');
const { responderDatosInvalidos } = require('../utils/respuesta');
const AppError = require('../errors/AppError');

const OPCIONES = { abortEarly: false, stripUnknown: true };

// GET /api/v1/palabras-inapropiadas?pagina=1&limite=20&buscar=texto
async function listarPalabras(req, res) {
  const validacion = listarPalabrasSchema.validate(req.query, OPCIONES);
  if (validacion.error) return responderDatosInvalidos(res, validacion.error);

  const resultado = await palabraService.listarPalabras(validacion.value);
  return res.status(200).json(resultado); // { palabras, paginacion }
}

// GET /api/v1/palabras-inapropiadas/:id
async function obtenerPalabra(req, res) {
  const validacionId = idPalabraSchema.validate(req.params);
  if (validacionId.error) return responderDatosInvalidos(res, validacionId.error);

  const palabra = await palabraService.obtenerPalabra(validacionId.value.id);
  return res.status(200).json({ palabra });
}

// POST /api/v1/palabras-inapropiadas
async function crearPalabra(req, res) {
  const validacion = crearPalabraSchema.validate(req.body, OPCIONES);
  if (validacion.error) return responderDatosInvalidos(res, validacion.error);

  const palabra = await palabraService.crearPalabra(validacion.value, req.usuario.id);
  return res.status(201).json({ palabra });
}

// POST /api/v1/palabras-inapropiadas/importar
async function importarPalabras(req, res) {
  if (!req.file) {
    throw new AppError(400, 'Tenés que seleccionar un archivo XLSX', 'ARCHIVO_REQUERIDO');
  }
  const importacion = await palabraService.importarArchivo(req.file.buffer, req.usuario.id);
  return res.status(200).json({ importacion });
}

// PUT /api/v1/palabras-inapropiadas/:id
async function editarPalabra(req, res) {
  const validacionId = idPalabraSchema.validate(req.params);
  if (validacionId.error) return responderDatosInvalidos(res, validacionId.error);

  const validacion = editarPalabraSchema.validate(req.body, OPCIONES);
  if (validacion.error) return responderDatosInvalidos(res, validacion.error);

  const palabra = await palabraService.editarPalabra(validacionId.value.id, validacion.value);
  return res.status(200).json({ palabra });
}

// DELETE /api/v1/palabras-inapropiadas/:id
async function eliminarPalabra(req, res) {
  const validacionId = idPalabraSchema.validate(req.params);
  if (validacionId.error) return responderDatosInvalidos(res, validacionId.error);

  await palabraService.eliminarPalabra(validacionId.value.id);
  return res.status(204).send();
}

// POST /api/v1/palabras-inapropiadas/verificar  { texto }
// Lo usa el formulario de publicación para avisar antes de enviar (RF43).
async function verificarTexto(req, res) {
  const validacion = verificarTextoSchema.validate(req.body, OPCIONES);
  if (validacion.error) return responderDatosInvalidos(res, validacion.error);

  const palabrasDetectadas = await detectarPalabras(validacion.value.texto);
  return res.status(200).json({ palabrasDetectadas });
}

module.exports = {
  listarPalabras,
  obtenerPalabra,
  crearPalabra,
  importarPalabras,
  editarPalabra,
  eliminarPalabra,
  verificarTexto,
};
