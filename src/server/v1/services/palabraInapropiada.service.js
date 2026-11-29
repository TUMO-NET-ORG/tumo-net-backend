const palabraRepository = require('../repositories/palabraInapropiada.repository');
const AppError = require('../errors/AppError');

/* Traduce el error de MySQL por palabra repetida a un 409. */
function traducirErrorPalabraRepetida(err) {
  if (err.code === 'ER_DUP_ENTRY') {
    return new AppError(409, 'La palabra ya está en la lista', 'PALABRA_YA_EXISTE');
  }
  return err; // cualquier otro error: 500 en el manejador global
}

function errorNoEncontrada() {
  return new AppError(404, 'La palabra no existe', 'PALABRA_NO_ENCONTRADA');
}

async function obtenerPalabraOFallar(id) {
  const palabra = await palabraRepository.buscarPorId(id);
  if (!palabra) throw errorNoEncontrada();
  return palabra;
}

// LISTAR

async function listarPalabras({ pagina, limite, buscar }) {
  const { palabras, total } = await palabraRepository.listar({
    buscar,
    limite,
    offset: (pagina - 1) * limite,
  });

  return {
    palabras,
    paginacion: {
      pagina,
      limite,
      total,
      totalPaginas: Math.ceil(total / limite),
    },
  };
}

async function obtenerPalabra(id) {
  return obtenerPalabraOFallar(id);
}

// CREAR

async function crearPalabra({ palabra }, usuarioId) {
  let id;
  try {
    id = await palabraRepository.crear({ palabra, creadoPor: usuarioId });
  } catch (err) {
    throw traducirErrorPalabraRepetida(err);
  }
  return palabraRepository.buscarPorId(id);
}

// EDITAR

async function editarPalabra(id, { palabra }) {
  await obtenerPalabraOFallar(id);

  let actualizada;
  try {
    actualizada = await palabraRepository.actualizar(id, { palabra });
  } catch (err) {
    throw traducirErrorPalabraRepetida(err);
  }
  // Se pudo haber eliminado entre la búsqueda y el UPDATE
  if (!actualizada) throw errorNoEncontrada();
  return palabraRepository.buscarPorId(id);
}

// ELIMINAR

async function eliminarPalabra(id) {
  const eliminada = await palabraRepository.eliminar(id);
  if (!eliminada) throw errorNoEncontrada();
}

module.exports = {
  listarPalabras,
  obtenerPalabra,
  crearPalabra,
  editarPalabra,
  eliminarPalabra,
};
