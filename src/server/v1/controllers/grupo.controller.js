
const {
  crearGrupoSchema,
  editarGrupoSchema,
  idGrupoSchema,
  listarGruposSchema,
  responsablesSchema,
  listarPersonasSchema,
} = require('../validators/grupo.validator');
const {
  listarGrupos: listarGruposService,
  listarMisGrupos: listarMisGruposService,
  obtenerGrupo: obtenerGrupoService,
  listarUsuariosDisponibles: listarUsuariosDisponiblesService,
  crearGrupo: crearGrupoService,
  editarGrupo: editarGrupoService,
  borrarGrupo: borrarGrupoService,
  editarResponsablesDeTurno: editarResponsablesDeTurnoService,
  listarPersonasDelGrupo: listarPersonasDelGrupoService,
} = require('../services/grupo.service');
const { responderDatosInvalidos } = require('../utils/respuesta');
const grupoImportacionService = require('../services/grupoImportacion.service');
const AppError = require('../errors/AppError');

function obtenerOperacionImportacion(req) {
  return req.query?.operacion || req.body?.operacion || 'agregar';
}

// GET /api/v1/grupos?pagina=1&limite=20&buscar=texto
async function listarGrupos(req, res) {
  const validacion = listarGruposSchema.validate(req.query, {
    abortEarly: false,
    stripUnknown: true,
  });
  if (validacion.error) {
    return responderDatosInvalidos(res, validacion.error);
  }

  const resultado = await listarGruposService(validacion.value, req.usuario);
  return res.status(200).json(resultado); // { grupos, paginacion }
}

async function listarMisGrupos(req, res) {
  const grupos = await listarMisGruposService(req.usuario.id);
  return res.status(200).json({ grupos });
}

// GET /api/v1/grupos/:id
async function obtenerGrupo(req, res) {
  const validacionId = idGrupoSchema.validate(req.params);
  if (validacionId.error) {
    return responderDatosInvalidos(res, validacionId.error);
  }

  const grupo = await obtenerGrupoService(validacionId.value.id, req.usuario);
  return res.status(200).json({ grupo });
}

async function listarUsuariosDisponibles(req, res) {
  const buscar = typeof req.query.buscar === 'string' ? req.query.buscar.trim() : '';
  const usuarios = await listarUsuariosDisponiblesService(buscar);
  return res.status(200).json({ usuarios });
}

// POST /api/v1/grupos
async function crearGrupo(req, res) {
  const validacion = crearGrupoSchema.validate(req.body, {
    abortEarly: false,
    stripUnknown: true,
  });
  if (validacion.error) {
    return responderDatosInvalidos(res, validacion.error);
  }

  const grupo = await crearGrupoService(validacion.value, req.usuario.id);
  return res.status(201).json({ grupo });
}

// PUT /api/v1/grupos/:id
async function editarGrupo(req, res) {
  const validacionId = idGrupoSchema.validate(req.params);
  if (validacionId.error) {
    return responderDatosInvalidos(res, validacionId.error);
  }

  const validacion = editarGrupoSchema.validate(req.body, {
    abortEarly: false,
    stripUnknown: true,
  });
  if (validacion.error) {
    return responderDatosInvalidos(res, validacion.error);
  }

  const grupo = await editarGrupoService(validacionId.value.id, validacion.value, req.usuario);
  return res.status(200).json({ grupo });
}

// PUT /api/v1/grupos/:id/responsables (solo grupos de turno, CU18)
async function editarResponsables(req, res) {
  const validacionId = idGrupoSchema.validate(req.params);
  if (validacionId.error) {
    return responderDatosInvalidos(res, validacionId.error);
  }

  const validacion = responsablesSchema.validate(req.body ?? {}, {
    abortEarly: false,
    stripUnknown: true,
  });
  if (validacion.error) {
    return responderDatosInvalidos(res, validacion.error);
  }

  const grupo = await editarResponsablesDeTurnoService(
    validacionId.value.id,
    validacion.value.responsables,
    req.usuario,
  );
  return res.status(200).json({ grupo });
}

// GET /api/v1/grupos/:id/personas?pagina=1&limite=20&buscar=texto
async function listarPersonas(req, res) {
  const validacionId = idGrupoSchema.validate(req.params);
  if (validacionId.error) {
    return responderDatosInvalidos(res, validacionId.error);
  }

  const validacion = listarPersonasSchema.validate(req.query, {
    abortEarly: false,
    stripUnknown: true,
  });
  if (validacion.error) {
    return responderDatosInvalidos(res, validacion.error);
  }

  const resultado = await listarPersonasDelGrupoService(
    validacionId.value.id,
    validacion.value,
    req.usuario,
  );
  return res.status(200).json(resultado); // { grupo, personas, paginacion }
}

// DELETE /api/v1/grupos/:id
async function borrarGrupo(req, res) {
  const validacionId = idGrupoSchema.validate(req.params);
  if (validacionId.error) {
    return responderDatosInvalidos(res, validacionId.error);
  }

  await borrarGrupoService(validacionId.value.id, req.usuario);
  return res.status(204).send(); 
}

async function previsualizarImportacion(req, res) {
  if (!req.file) {
    throw new AppError(400, 'Tenés que seleccionar un archivo XLSX', 'ARCHIVO_REQUERIDO');
  }
  const operacion = obtenerOperacionImportacion(req);
  const preview = await grupoImportacionService.previsualizarArchivo(req.file.buffer, operacion);
  return res.status(200).json({ preview });
}

async function importarGrupos(req, res) {
  if (!req.file) {
    throw new AppError(400, 'Tenés que seleccionar un archivo XLSX', 'ARCHIVO_REQUERIDO');
  }
  const operacion = obtenerOperacionImportacion(req);
  const importacion = await grupoImportacionService.importarArchivo(
    req.file.buffer,
    req.usuario.id,
    operacion,
  );
  return res.status(200).json({ importacion });
}

module.exports = {
  listarGrupos,
  listarMisGrupos,
  obtenerGrupo,
  listarUsuariosDisponibles,
  crearGrupo,
  editarGrupo,
  editarResponsables,
  listarPersonas,
  borrarGrupo,
  previsualizarImportacion,
  importarGrupos,
};