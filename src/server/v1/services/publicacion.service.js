const fs = require('fs');
const publicacionRepository = require('../repositories/publicacion.repository');
const AppError = require('../errors/AppError');
const { detectarPalabras } = require('./filtroPalabras.service');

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

async function listarPublicaciones(datos) {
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

module.exports = {
  listarDisciplinas,
  listarPublicaciones,
  crearPublicacion,
  verificarSinPalabrasInapropiadas,
  borrarArchivosSubidos,
};
