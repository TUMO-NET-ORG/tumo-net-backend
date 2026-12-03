const {
  crearPublicacionSchema,
  editarPublicacionSchema,
  idPublicacionSchema,
  listarPublicacionesSchema,
} = require('../validators/publicacion.validator');
const publicacionService = require('../services/publicacion.service');
const { responderDatosInvalidos } = require('../utils/respuesta');

async function listarDisciplinas(req, res) {
  const disciplinas = await publicacionService.listarDisciplinas();
  return res.status(200).json({ disciplinas });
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
  );
  return res.status(200).json(resultado);
}

module.exports = {
  listarDisciplinas,
  listarPublicaciones,
  crearPublicacion,
  editarPublicacion,
  darDeBajaPublicacion,
  borrarPermanentementePublicacion,
};
