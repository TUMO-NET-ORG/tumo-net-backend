// CU04: alta, listado, edición y baja de palabras inapropiadas.
jest.mock('../../src/server/v1/repositories/palabraInapropiada.repository');

const palabraRepository = require('../../src/server/v1/repositories/palabraInapropiada.repository');
const {
  listarPalabras,
  obtenerPalabra,
  crearPalabra,
  editarPalabra,
  eliminarPalabra,
} = require('../../src/server/v1/services/palabraInapropiada.service');

const PALABRA = { id: 7, palabra: 'tonto', fecha_creacion: '2026-11-26', fecha_modificacion: null };

function errorDuplicado() {
  const err = new Error("Duplicate entry 'tonto'");
  err.code = 'ER_DUP_ENTRY';
  return err;
}

describe('listarPalabras', () => {
  test('pagina el resultado y pasa la búsqueda', async () => {
    palabraRepository.listar.mockResolvedValue({ palabras: [PALABRA], total: 41 });

    const resultado = await listarPalabras({ pagina: 3, limite: 20, buscar: 'ton' });

    expect(palabraRepository.listar).toHaveBeenCalledWith({ buscar: 'ton', limite: 20, offset: 40 });
    expect(resultado).toEqual({
      palabras: [PALABRA],
      paginacion: { pagina: 3, limite: 20, total: 41, totalPaginas: 3 },
    });
  });
});

describe('obtenerPalabra', () => {
  test('devuelve la palabra', async () => {
    palabraRepository.buscarPorId.mockResolvedValue(PALABRA);
    await expect(obtenerPalabra(7)).resolves.toEqual(PALABRA);
  });

  test('si no existe responde 404', async () => {
    palabraRepository.buscarPorId.mockResolvedValue(null);
    await expect(obtenerPalabra(99)).rejects.toMatchObject({
      statusCode: 404,
      code: 'PALABRA_NO_ENCONTRADA',
    });
  });
});

describe('crearPalabra', () => {
  test('la guarda con quien la creó y la devuelve', async () => {
    palabraRepository.crear.mockResolvedValue(7);
    palabraRepository.buscarPorId.mockResolvedValue(PALABRA);

    await expect(crearPalabra({ palabra: 'tonto' }, 1)).resolves.toEqual(PALABRA);
    expect(palabraRepository.crear).toHaveBeenCalledWith({ palabra: 'tonto', creadoPor: 1 });
  });

  test('una palabra repetida responde 409', async () => {
    palabraRepository.crear.mockRejectedValue(errorDuplicado());
    await expect(crearPalabra({ palabra: 'tonto' }, 1)).rejects.toMatchObject({
      statusCode: 409,
      code: 'PALABRA_YA_EXISTE',
    });
  });

  test('otros errores de la base no se traducen', async () => {
    palabraRepository.crear.mockRejectedValue(new Error('se cayó la base'));
    await expect(crearPalabra({ palabra: 'tonto' }, 1)).rejects.toThrow('se cayó la base');
  });
});

describe('editarPalabra', () => {
  test('la modifica y devuelve la versión nueva', async () => {
    const editada = { ...PALABRA, palabra: 'tontos' };
    palabraRepository.buscarPorId.mockResolvedValueOnce(PALABRA).mockResolvedValueOnce(editada);
    palabraRepository.actualizar.mockResolvedValue(true);

    await expect(editarPalabra(7, { palabra: 'tontos' })).resolves.toEqual(editada);
    expect(palabraRepository.actualizar).toHaveBeenCalledWith(7, { palabra: 'tontos' });
  });

  test('si no existe responde 404 y no actualiza', async () => {
    palabraRepository.buscarPorId.mockResolvedValue(null);
    await expect(editarPalabra(99, { palabra: 'x' })).rejects.toMatchObject({
      statusCode: 404,
      code: 'PALABRA_NO_ENCONTRADA',
    });
    expect(palabraRepository.actualizar).not.toHaveBeenCalled();
  });

  test('si queda igual a otra de la lista responde 409', async () => {
    palabraRepository.buscarPorId.mockResolvedValue(PALABRA);
    palabraRepository.actualizar.mockRejectedValue(errorDuplicado());
    await expect(editarPalabra(7, { palabra: 'feo' })).rejects.toMatchObject({
      statusCode: 409,
      code: 'PALABRA_YA_EXISTE',
    });
  });

  test('si la eliminaron mientras se editaba responde 404', async () => {
    palabraRepository.buscarPorId.mockResolvedValue(PALABRA);
    palabraRepository.actualizar.mockResolvedValue(false);
    await expect(editarPalabra(7, { palabra: 'feo' })).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('eliminarPalabra', () => {
  test('la elimina', async () => {
    palabraRepository.eliminar.mockResolvedValue(true);
    await expect(eliminarPalabra(7)).resolves.toBeUndefined();
    expect(palabraRepository.eliminar).toHaveBeenCalledWith(7);
  });

  test('si no existe responde 404', async () => {
    palabraRepository.eliminar.mockResolvedValue(false);
    await expect(eliminarPalabra(99)).rejects.toMatchObject({
      statusCode: 404,
      code: 'PALABRA_NO_ENCONTRADA',
    });
  });
});
