const path = require('path');
const AppError = require('../errors/AppError');
const {
  crearPublicacionSchema,
  editarPublicacionSchema,
  idPublicacionSchema,
  idsComentarioSchema,
  crearComentarioSchema,
  reaccionSchema,
  listarPublicacionesSchema,
} = require('../validators/publicacion.validator');
const publicacionService = require('../services/publicacion.service');
const { responderDatosInvalidos } = require('../utils/respuesta');

async function listarDisciplinas(req, res) {
  const disciplinas = await publicacionService.listarDisciplinas();
  return res.status(200).json({ disciplinas });
}

async function obtenerImagen(req, res, next) {
  const nombreArchivo = await publicacionService.obtenerImagenPublicacion(
    req.params.nombreArchivo,
    req.usuario,
  );
  const rutaArchivo = path.join(process.cwd(), 'uploads', 'publicaciones', nombreArchivo);
  return res.sendFile(rutaArchivo, (error) => {
    if (!error || res.headersSent) {
      return;
    }
    // La imagen está registrada en la base pero el archivo no está en el disco.
    if (error.code === 'ENOENT' || error.status === 404) {
      console.error('Falta el archivo de una imagen registrada:', nombreArchivo);
      return next(new AppError(404, 'La imagen no existe', 'IMAGEN_NO_ENCONTRADA'));
    }
    return next(error);
  });
}

async function listarPublicaciones(req, res) {
  const validacion = listarPublicacionesSchema.validate(req.query, {
    abortEarly: false,
    stripUnknown: true,
  });
  if (validacion.error) {
    return responderDatosInvalidos(res, validacion.error);
  }
  const resultado = await publicacionService.listarPublicaciones(
    validacion.value,
    req.usuario,
  );
  return res.status(200).json(resultado);
}

async function listarComentarios(req, res) {
  const validacionId = idPublicacionSchema.validate(req.params);
  if (validacionId.error) {
    return responderDatosInvalidos(res, validacionId.error);
  }
  const comentarios = await publicacionService.listarComentariosPublicacion(
    validacionId.value.id,
    req.usuario,
  );
  return res.status(200).json({ comentarios });
}

async function listarReaccionesPublicacion(req, res) {
  const validacionId = idPublicacionSchema.validate(req.params);
  if (validacionId.error) {
    return responderDatosInvalidos(res, validacionId.error);
  }
  const reacciones = await publicacionService.listarReaccionesPublicacion(
    validacionId.value.id,
    req.usuario,
  );
  return res.status(200).json({ reacciones });
}

async function listarReaccionesComentario(req, res) {
  const validacionIds = idsComentarioSchema.validate(req.params);
  if (validacionIds.error) {
    return responderDatosInvalidos(res, validacionIds.error);
  }
  const reacciones = await publicacionService.listarReaccionesComentarioPublicacion(
    validacionIds.value.id,
    validacionIds.value.comentarioId,
    req.usuario,
  );
  return res.status(200).json({ reacciones });
}

async function reaccionarComentario(req, res) {
  const validacionIds = idsComentarioSchema.validate(req.params);
  if (validacionIds.error) {
    return responderDatosInvalidos(res, validacionIds.error);
  }
  const validacion = reaccionSchema.validate(req.body, {
    abortEarly: false,
    stripUnknown: true,
  });
  if (validacion.error) {
    return responderDatosInvalidos(res, validacion.error);
  }
  const reaccion = await publicacionService.reaccionarComentarioPublicacion(
    validacionIds.value.id,
    validacionIds.value.comentarioId,
    validacion.value.tipo,
    req.usuario.id,
  );
  return res.status(200).json({ reaccion });
}

async function reaccionarPublicacion(req, res) {
  const validacionId = idPublicacionSchema.validate(req.params);
  if (validacionId.error) {
    return responderDatosInvalidos(res, validacionId.error);
  }
  const validacion = reaccionSchema.validate(req.body, {
    abortEarly: false,
    stripUnknown: true,
  });
  if (validacion.error) {
    return responderDatosInvalidos(res, validacion.error);
  }
  const reaccion = await publicacionService.reaccionarPublicacion(
    validacionId.value.id,
    validacion.value.tipo,
    req.usuario.id,
  );
  return res.status(200).json({ reaccion });
}

async function crearComentario(req, res) {
  const validacionId = idPublicacionSchema.validate(req.params);
  if (validacionId.error) {
    return responderDatosInvalidos(res, validacionId.error);
  }
  const validacion = crearComentarioSchema.validate(req.body, {
    abortEarly: false,
    stripUnknown: true,
  });
  if (validacion.error) {
    return responderDatosInvalidos(res, validacion.error);
  }
  const comentario = await publicacionService.crearComentarioPublicacion(
    validacionId.value.id,
    validacion.value,
    req.usuario.id,
  );
  return res.status(201).json({ comentario });
}

async function editarComentario(req, res) {
  const validacionIds = idsComentarioSchema.validate(req.params);
  if (validacionIds.error) {
    return responderDatosInvalidos(res, validacionIds.error);
  }
  const validacion = crearComentarioSchema.validate(req.body, {
    abortEarly: false,
    stripUnknown: true,
  });
  if (validacion.error) {
    return responderDatosInvalidos(res, validacion.error);
  }
  const comentario = await publicacionService.editarComentarioPublicacion(
    validacionIds.value.id,
    validacionIds.value.comentarioId,
    validacion.value,
    req.usuario.id,
  );
  return res.status(200).json({ comentario });
}

async function darDeBajaComentario(req, res) {
  const validacionIds = idsComentarioSchema.validate(req.params);
  if (validacionIds.error) {
    return responderDatosInvalidos(res, validacionIds.error);
  }
  await publicacionService.darDeBajaComentarioPublicacion(
    validacionIds.value.id,
    validacionIds.value.comentarioId,
    req.usuario,
  );
  return res.status(204).send();
}

async function borrarComentarioPermanentemente(req, res) {
  const validacionIds = idsComentarioSchema.validate(req.params);
  if (validacionIds.error) {
    return responderDatosInvalidos(res, validacionIds.error);
  }
  await publicacionService.borrarComentarioPermanentementePublicacion(
    validacionIds.value.id,
    validacionIds.value.comentarioId,
    req.usuario,
  );
  return res.status(204).send();
}

async function crearPublicacion(req, res) {
  const validacion = crearPublicacionSchema.validate(req.body, {
    abortEarly: false,
    stripUnknown: true,
  });
  if (validacion.error) {
    // Multer ya guardó las imágenes: se borran porque la publicación no se crea.
    await publicacionService.borrarArchivosSubidos(req.files);
    return responderDatosInvalidos(res, validacion.error);
  }

  // Si falla antes de guardarse, el servicio borra las imágenes subidas.
  const publicacion = await publicacionService.crearPublicacion(
    validacion.value,
    req.usuario.id,
    req.files || [],
  );
  return res.status(201).json({ publicacion });
}

async function editarPublicacion(req, res) {
  const validacionId = idPublicacionSchema.validate(req.params);
  if (validacionId.error) {
    await publicacionService.borrarArchivosSubidos(req.files);
    return responderDatosInvalidos(res, validacionId.error);
  }

  let imagenesEliminar = req.body.imagenes_eliminar || [];
  if (typeof imagenesEliminar === 'string') {
    try {
      imagenesEliminar = JSON.parse(imagenesEliminar);
    } catch {
      imagenesEliminar = req.body.imagenes_eliminar;
    }
  }

  const validacion = editarPublicacionSchema.validate({
    ...req.body,
    imagenes_eliminar: imagenesEliminar,
  }, {
    abortEarly: false,
    stripUnknown: true,
  });
  if (validacion.error) {
    await publicacionService.borrarArchivosSubidos(req.files);
    return responderDatosInvalidos(res, validacion.error);
  }

  const publicacion = await publicacionService.editarPublicacion(
    validacionId.value.id,
    validacion.value,
    req.usuario.id,
    req.files || [],
  );
  return res.status(200).json({ publicacion });
}

async function darDeBajaPublicacion(req, res) {
  const validacionId = idPublicacionSchema.validate(req.params);
  if (validacionId.error) {
    return responderDatosInvalidos(res, validacionId.error);
  }
  await publicacionService.darDeBajaPublicacion(
    validacionId.value.id,
    req.usuario.id,
  );
  return res.status(204).send();
}

async function borrarPermanentementePublicacion(req, res) {
  const validacionId = idPublicacionSchema.validate(req.params);
  if (validacionId.error) {
    return responderDatosInvalidos(res, validacionId.error);
  }
  const resultado = await publicacionService.borrarPermanentementePublicacion(
    validacionId.value.id,
    req.usuario,
  );
  return res.status(200).json(resultado);
}

module.exports = {
  listarDisciplinas,
  obtenerImagen,
  listarPublicaciones,
  listarComentarios,
  listarReaccionesPublicacion,
  listarReaccionesComentario,
  reaccionarComentario,
  reaccionarPublicacion,
  crearComentario,
  editarComentario,
  darDeBajaComentario,
  borrarComentarioPermanentemente,
  crearPublicacion,
  editarPublicacion,
  darDeBajaPublicacion,
  borrarPermanentementePublicacion,
};
