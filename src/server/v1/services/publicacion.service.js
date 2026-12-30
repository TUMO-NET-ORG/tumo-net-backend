const fs = require('fs');
const path = require('path');
const publicacionRepository = require('../repositories/publicacion.repository');
const AppError = require('../errors/AppError');
const { detectarPalabras } = require('./filtroPalabras.service');
const { ROLES_ADMINISTRADORES } = require('../utils/roles');

function esModerador(usuarioActual) {
  return ROLES_ADMINISTRADORES.includes(usuarioActual.rol);
}

/* CU04 (RF43): si el texto tiene palabras de la lista, se rechaza y se avisa cuáles.
 Usarla también al editar una publicación. */
async function verificarSinPalabrasInapropiadas(texto, tipoContenido = 'La publicación') {
  const palabras = await detectarPalabras(texto);
  if (palabras.length > 0) {
    throw new AppError(
      400,
      `${tipoContenido} contiene palabras inapropiadas: ${palabras.join(', ')}`,
      'CONTENIDO_INAPROPIADO',
      { palabras },
    );
  }
}

async function listarDisciplinas() {
  return publicacionRepository.listarDisciplinas();
}

async function listarPublicaciones(datos, usuarioActual) {
  if (
    datos.estado === 'dadas_de_baja'
    && !ROLES_ADMINISTRADORES.includes(usuarioActual.rol)
  ) {
    throw new AppError(
      403,
      'Solo un administrador o superadmin puede ver publicaciones dadas de baja',
      'SIN_PERMISO_PUBLICACIONES_ELIMINADAS',
    );
  }
  const filtros = {
    pagina: datos.pagina,
    limite: datos.limite,
    disciplina: datos.disciplina,
    estado: datos.estado,
    usuarioId: usuarioActual.id,
  };
  if (datos.grupo_id) {
    // Admin y superadmin ven y moderan el feed de cualquier grupo, aunque no sean
    // integrantes. Publicar, comentar y reaccionar sigue siendo solo para integrantes.
    if (esModerador(usuarioActual)) {
      if (!(await publicacionRepository.existeGrupoActivo(datos.grupo_id))) {
        throw new AppError(404, 'El grupo no existe', 'GRUPO_NO_ENCONTRADO');
      }
      filtros.comoModerador = true;
    } else if (
      !(await publicacionRepository.puedeAccederGrupo(datos.grupo_id, usuarioActual.id))
    ) {
      throw new AppError(403, 'No formás parte de este grupo', 'SIN_PERMISO_GRUPO');
    }
    filtros.grupoId = datos.grupo_id;
  }
  const { publicaciones, total } = await publicacionRepository.listar(filtros);
  return {
    publicaciones,
    paginacion: {
      pagina: datos.pagina,
      limite: datos.limite,
      total,
      totalPaginas: Math.ceil(total / datos.limite),
    },
  };
}

async function verificarAccesoPublicacion(publicacionId, usuarioId) {
  const acceso = await publicacionRepository.verificarAccesoPublicacion(publicacionId, usuarioId);
  if (!acceso) {
    throw new AppError(404, 'La publicación no existe', 'PUBLICACION_NO_ENCONTRADA');
  }
  if (!Number(acceso.puede_ver)) {
    throw new AppError(403, 'No formás parte de este grupo', 'SIN_PERMISO_GRUPO');
  }
}

// Para leer (comentarios, imágenes): admin y superadmin leen publicaciones de
// cualquier grupo para moderarlas; el resto, solo de sus grupos.
async function verificarLecturaPublicacion(publicacionId, usuarioActual) {
  if (!esModerador(usuarioActual)) {
    return verificarAccesoPublicacion(publicacionId, usuarioActual.id);
  }
  const acceso = await publicacionRepository.verificarAccesoPublicacion(
    publicacionId,
    usuarioActual.id,
  );
  if (!acceso) {
    throw new AppError(404, 'La publicación no existe', 'PUBLICACION_NO_ENCONTRADA');
  }
}

async function reaccionarPublicacion(publicacionId, tipo, usuarioId) {
  await verificarAccesoPublicacion(publicacionId, usuarioId);
  const reaccion = await publicacionRepository.reaccionar({
    publicacionId,
    usuarioId,
    tipo,
  });
  if (reaccion === null && !(await publicacionRepository.existePublicacionActiva(publicacionId))) {
    throw new AppError(404, 'La publicación no existe', 'PUBLICACION_NO_ENCONTRADA');
  }
  return reaccion;
}

async function listarReaccionesPublicacion(publicacionId, usuarioActual) {
  await verificarAccesoPublicacion(publicacionId, usuarioActual.id);
  const existe = await publicacionRepository.existePublicacionActiva(publicacionId);
  if (!existe) {
    throw new AppError(404, 'La publicación no existe', 'PUBLICACION_NO_ENCONTRADA');
  }
  return publicacionRepository.listarReaccionesPublicacion(publicacionId);
}

async function listarComentariosPublicacion(publicacionId, usuarioActual) {
  await verificarLecturaPublicacion(publicacionId, usuarioActual);
  const existe = await publicacionRepository.existePublicacionActiva(publicacionId);
  if (!existe) {
    throw new AppError(404, 'La publicación no existe', 'PUBLICACION_NO_ENCONTRADA');
  }
  return publicacionRepository.listarComentarios(
    publicacionId,
    usuarioActual.id,
    ROLES_ADMINISTRADORES.includes(usuarioActual.rol),
  );
}

async function listarReaccionesComentarioPublicacion(
  publicacionId,
  comentarioId,
  usuarioActual,
) {
  await verificarAccesoPublicacion(publicacionId, usuarioActual.id);
  const existePublicacion = await publicacionRepository.existePublicacionActiva(publicacionId);
  if (!existePublicacion) {
    throw new AppError(404, 'La publicación no existe', 'PUBLICACION_NO_ENCONTRADA');
  }
  const existeComentario = await publicacionRepository.existeComentarioActivo(
    publicacionId,
    comentarioId,
  );
  if (!existeComentario) {
    throw new AppError(404, 'El comentario no existe', 'COMENTARIO_NO_ENCONTRADO');
  }
  return publicacionRepository.listarReaccionesComentario(comentarioId);
}

async function reaccionarComentarioPublicacion(publicacionId, comentarioId, tipo, usuarioId) {
  await verificarAccesoPublicacion(publicacionId, usuarioId);
  const reaccion = await publicacionRepository.reaccionarComentario({
    publicacionId,
    comentarioId,
    usuarioId,
    tipo,
  });
  if (
    reaccion === null
    && !(await publicacionRepository.existeComentarioActivo(publicacionId, comentarioId))
  ) {
    throw new AppError(404, 'El comentario no existe', 'COMENTARIO_NO_ENCONTRADO');
  }
  return reaccion;
}

async function crearComentarioPublicacion(publicacionId, datos, usuarioId) {
  await verificarAccesoPublicacion(publicacionId, usuarioId);
  await verificarSinPalabrasInapropiadas(datos.texto, 'El comentario');
  const comentario = await publicacionRepository.crearComentario({
    publicacionId,
    usuarioId,
    texto: datos.texto,
  });
  if (!comentario) {
    throw new AppError(404, 'La publicación no existe', 'PUBLICACION_NO_ENCONTRADA');
  }
  return comentario;
}

async function editarComentarioPublicacion(publicacionId, comentarioId, datos, usuarioId) {
  await verificarAccesoPublicacion(publicacionId, usuarioId);
  await verificarSinPalabrasInapropiadas(datos.texto, 'El comentario');
  const resultado = await publicacionRepository.editarComentario({
    publicacionId,
    comentarioId,
    usuarioId,
    texto: datos.texto,
  });
  if (resultado.estado === 'no_encontrado') {
    throw new AppError(404, 'El comentario no existe', 'COMENTARIO_NO_ENCONTRADO');
  }
  if (resultado.estado === 'sin_permiso') {
    throw new AppError(
      403,
      'Solo podés editar tus propios comentarios',
      'SIN_PERMISO_COMENTARIO',
    );
  }
  if (resultado.estado === 'ventana_expirada') {
    throw new AppError(
      403,
      'Solo podés editar tu comentario durante los primeros 5 minutos',
      'PLAZO_EDICION_COMENTARIO_EXPIRADO',
    );
  }
  return resultado.comentario;
}

async function darDeBajaComentarioPublicacion(publicacionId, comentarioId, usuarioActual) {
  await verificarAccesoPublicacion(publicacionId, usuarioActual.id);
  if (ROLES_ADMINISTRADORES.includes(usuarioActual.rol)) {
    throw new AppError(
      403,
      'Los administradores solo pueden borrar comentarios permanentemente',
      'BAJA_LOGICA_COMENTARIO_NO_PERMITIDA',
    );
  }
  const resultado = await publicacionRepository.darDeBajaComentario({
    publicacionId,
    comentarioId,
    usuarioId: usuarioActual.id,
  });
  if (resultado.estado === 'no_encontrado') {
    throw new AppError(404, 'El comentario no existe', 'COMENTARIO_NO_ENCONTRADO');
  }
  if (resultado.estado === 'sin_permiso') {
    throw new AppError(
      403,
      'Solo podés eliminar tus propios comentarios',
      'SIN_PERMISO_COMENTARIO',
    );
  }
}

async function borrarComentarioPermanentementePublicacion(
  publicacionId,
  comentarioId,
  usuarioActual,
) {
  if (!ROLES_ADMINISTRADORES.includes(usuarioActual.rol)) {
    await verificarAccesoPublicacion(publicacionId, usuarioActual.id);
  }
  const eliminado = await publicacionRepository.borrarComentarioPermanentemente(
    publicacionId,
    comentarioId,
  );
  if (!eliminado) {
    throw new AppError(404, 'El comentario no existe', 'COMENTARIO_NO_ENCONTRADO');
  }
}

/* Multer guarda las imágenes antes de validar. Si la publicación no se llega a
 guardar, se borran para no dejar archivos huérfanos. */
async function borrarArchivosSubidos(archivos = []) {
  await Promise.all(
    archivos.map((archivo) => fs.promises.unlink(archivo.path).catch(() => {})),
  );
}

async function crearPublicacion(datos, usuarioId, archivos) {
  let publicacionId;
  try {
    if (
      datos.grupo_id
      && !(await publicacionRepository.puedeAccederGrupo(datos.grupo_id, usuarioId))
    ) {
      throw new AppError(403, 'No formás parte de este grupo', 'SIN_PERMISO_GRUPO');
    }
    const disciplina = await publicacionRepository.buscarDisciplina(datos.disciplina_id);
    if (!disciplina) {
      throw new AppError(
        400,
        'La disciplina seleccionada no existe',
        'DISCIPLINA_NO_ENCONTRADA',
      );
    }

    await verificarSinPalabrasInapropiadas(datos.texto);

    publicacionId = await publicacionRepository.crear({
      usuarioId,
      grupoId: datos.grupo_id || null,
      disciplinaId: disciplina.id,
      texto: datos.texto,
      enlaceUrl: datos.enlace_url || null,
      archivos,
    });
  } catch (err) {
    // Solo si no se guardó: una vez guardada, las imágenes ya le pertenecen.
    await borrarArchivosSubidos(archivos);
    throw err;
  }
  return publicacionRepository.buscarPorId(publicacionId);
}

async function editarPublicacion(publicacionId, datos, usuarioId, archivos) {
  let imagenesQuitadas;
  try {
    await verificarAccesoPublicacion(publicacionId, usuarioId);
    const publicacion = await publicacionRepository.buscarParaGestionar(publicacionId);
    if (!publicacion || !publicacion.activo) {
      throw new AppError(404, 'La publicación no existe', 'PUBLICACION_NO_ENCONTRADA');
    }
    if (publicacion.usuario_id !== usuarioId) {
      throw new AppError(
        403,
        'Solo podés editar tus propias publicaciones',
        'SIN_PERMISO_PUBLICACION',
      );
    }

    const disciplina = await publicacionRepository.buscarDisciplina(datos.disciplina_id);
    if (!disciplina) {
      throw new AppError(
        400,
        'La disciplina seleccionada no existe',
        'DISCIPLINA_NO_ENCONTRADA',
      );
    }

    await verificarSinPalabrasInapropiadas(datos.texto);

    const idsImagenesPropias = new Set(publicacion.imagenes.map((imagen) => imagen.id));
    const idsEliminar = datos.imagenes_eliminar.filter((id) => idsImagenesPropias.has(id));
    const cantidadRestante = publicacion.imagenes.length - idsEliminar.length + archivos.length;
    if (cantidadRestante > 10) {
      throw new AppError(
        400,
        'Se permiten hasta 10 imágenes por publicación',
        'DEMASIADAS_IMAGENES',
      );
    }

    imagenesQuitadas = await publicacionRepository.editar({
      publicacionId,
      usuarioId,
      disciplinaId: disciplina.id,
      texto: datos.texto,
      enlaceUrl: datos.enlace_url || null,
      imagenesEliminar: idsEliminar,
      archivos,
    });
    if (imagenesQuitadas === null) {
      throw new AppError(404, 'La publicación ya no está disponible', 'PUBLICACION_NO_ENCONTRADA');
    }
  } catch (error) {
    await borrarArchivosSubidos(archivos);
    throw error;
  }

  for (const imagen of imagenesQuitadas) {
    const archivo = path.join(
      process.cwd(),
      'uploads',
      'publicaciones',
      path.basename(imagen.nombre_archivo),
    );
    try {
      await fs.promises.unlink(archivo);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.error('No se pudo borrar una imagen quitada de la publicación:', error.message);
      }
    }
  }

  return publicacionRepository.buscarPorId(publicacionId);
}

async function darDeBajaPublicacion(publicacionId, usuarioId) {
  await verificarAccesoPublicacion(publicacionId, usuarioId);
  const publicacion = await publicacionRepository.buscarParaGestionar(publicacionId);
  if (!publicacion || !publicacion.activo) {
    throw new AppError(404, 'La publicación no existe', 'PUBLICACION_NO_ENCONTRADA');
  }
  if (publicacion.usuario_id !== usuarioId) {
    throw new AppError(
      403,
      'Solo podés eliminar tus propias publicaciones',
      'SIN_PERMISO_PUBLICACION',
    );
  }

  const eliminada = await publicacionRepository.darDeBaja(publicacionId, usuarioId);
  if (!eliminada) {
    throw new AppError(404, 'La publicación ya no está disponible', 'PUBLICACION_NO_ENCONTRADA');
  }
}

async function borrarPermanentementePublicacion(publicacionId, usuarioActual) {
  if (!ROLES_ADMINISTRADORES.includes(usuarioActual.rol)) {
    await verificarAccesoPublicacion(publicacionId, usuarioActual.id);
  }
  const nombresImagenes = await publicacionRepository.borrarPermanentemente(publicacionId);
  if (nombresImagenes === null) {
    throw new AppError(
      404,
      'La publicación no existe',
      'PUBLICACION_NO_ENCONTRADA',
    );
  }

  const archivosNoEliminados = [];
  for (const nombreArchivo of nombresImagenes) {
    const rutaArchivo = path.join(
      process.cwd(),
      'uploads',
      'publicaciones',
      path.basename(nombreArchivo),
    );
    try {
      await fs.promises.unlink(rutaArchivo);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.error('No se pudo borrar un archivo de publicación:', error.message);
        archivosNoEliminados.push(nombreArchivo);
      }
    }
  }
  return { archivosNoEliminados };
}

async function obtenerImagenPublicacion(nombreArchivo, usuarioActual) {
  const imagen = await publicacionRepository.buscarImagenPorNombre(nombreArchivo);
  if (!imagen) {
    throw new AppError(404, 'La imagen no existe', 'IMAGEN_NO_ENCONTRADA');
  }
  if (!imagen.activo && !ROLES_ADMINISTRADORES.includes(usuarioActual.rol)) {
    throw new AppError(404, 'La imagen no existe', 'IMAGEN_NO_ENCONTRADA');
  }
  await verificarLecturaPublicacion(imagen.publicacion_id, usuarioActual);
  return imagen.nombre_archivo;
}

module.exports = {
  listarDisciplinas,
  listarPublicaciones,
  verificarAccesoPublicacion,
  reaccionarPublicacion,
  listarReaccionesPublicacion,
  listarComentariosPublicacion,
  listarReaccionesComentarioPublicacion,
  reaccionarComentarioPublicacion,
  crearComentarioPublicacion,
  editarComentarioPublicacion,
  darDeBajaComentarioPublicacion,
  borrarComentarioPermanentementePublicacion,
  crearPublicacion,
  editarPublicacion,
  darDeBajaPublicacion,
  borrarPermanentementePublicacion,
  obtenerImagenPublicacion,
  verificarSinPalabrasInapropiadas,
  borrarArchivosSubidos,
};
