const fs = require('fs');
const path = require('path');
const publicacionRepository = require('../repositories/publicacion.repository');
const AppError = require('../errors/AppError');
const { detectarPalabras } = require('./filtroPalabras.service');
const { ROLES_ADMINISTRADORES } = require('../utils/roles');

/* CU04 (RF43): si el texto tiene palabras de la lista, se rechaza y se avisa cuáles.
 Usarla también al editar una publicación. */
async function verificarSinPalabrasInapropiadas(texto) {
  const palabras = await detectarPalabras(texto);
  if (palabras.length > 0) {
    throw new AppError(
      400,
      `La publicación contiene palabras inapropiadas: ${palabras.join(', ')}`,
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
  const { publicaciones, total } = await publicacionRepository.listar(datos);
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

async function borrarPermanentementePublicacion(publicacionId) {
  const nombresImagenes = await publicacionRepository.borrarPermanentemente(publicacionId);
  if (nombresImagenes === null) {
    throw new AppError(
      404,
      'La publicación no existe o no está dada de baja',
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

module.exports = {
  listarDisciplinas,
  listarPublicaciones,
  crearPublicacion,
  editarPublicacion,
  darDeBajaPublicacion,
  borrarPermanentementePublicacion,
  verificarSinPalabrasInapropiadas,
  borrarArchivosSubidos,
};
