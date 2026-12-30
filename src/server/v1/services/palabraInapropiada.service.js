const ExcelJS = require('exceljs');
const palabraRepository = require('../repositories/palabraInapropiada.repository');
const AppError = require('../errors/AppError');
const { crearPalabraSchema } = require('../validators/palabraInapropiada.validator');

const MAX_FILAS_ARCHIVO = 10000;

function errorArchivo(mensaje, fila) {
  return new AppError(400, mensaje, 'ARCHIVO_XLSX_INVALIDO', fila ? { fila } : {});
}

async function importarArchivo(buffer, usuarioId) {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    throw errorArchivo('El archivo no es un XLSX válido');
  }

  if (workbook.worksheets.length !== 1) {
    throw errorArchivo('El archivo debe tener una sola hoja');
  }

  const palabras = [];
  const hoja = workbook.worksheets[0];
  hoja.eachRow({ includeEmpty: false }, (row, numeroFila) => {
    if (numeroFila > MAX_FILAS_ARCHIVO) {
      throw errorArchivo(`El archivo no puede superar ${MAX_FILAS_ARCHIVO} filas`, numeroFila);
    }

    let tieneOtrasColumnas = false;
    row.eachCell({ includeEmpty: false }, (_cell, numeroColumna) => {
      if (numeroColumna > 1) tieneOtrasColumnas = true;
    });
    if (tieneOtrasColumnas) {
      throw errorArchivo('El archivo debe contener una sola columna', numeroFila);
    }

    const valor = row.getCell(1).value;
    if (valor == null || (typeof valor === 'string' && !valor.trim())) return;
    if (typeof valor !== 'string') {
      throw errorArchivo('Cada celda debe contener una palabra como texto', numeroFila);
    }

    const validacion = crearPalabraSchema.validate({ palabra: valor });
    if (validacion.error) {
      throw errorArchivo(validacion.error.details[0].message, numeroFila);
    }
    palabras.push(validacion.value.palabra);
  });

  if (palabras.length === 0) {
    throw errorArchivo('El archivo no contiene palabras para importar');
  }

  const agregadas = await palabraRepository.crearMuchas({ palabras, creadoPor: usuarioId });
  return {
    recibidas: palabras.length,
    agregadas,
    existentes: palabras.length - agregadas,
  };
}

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
  importarArchivo,
};
