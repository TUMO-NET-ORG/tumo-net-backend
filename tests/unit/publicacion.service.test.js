// CU04 (RF43): una publicación con palabras inapropiadas no se crea.
jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  promises: { ...jest.requireActual('fs').promises, unlink: jest.fn().mockResolvedValue() },
}));
jest.mock('../../src/server/v1/repositories/publicacion.repository');
jest.mock('../../src/server/v1/repositories/palabraInapropiada.repository');

const fs = require('fs');
const publicacionRepository = require('../../src/server/v1/repositories/publicacion.repository');
const palabraRepository = require('../../src/server/v1/repositories/palabraInapropiada.repository');
const {
  crearPublicacion,
  listarPublicaciones,
  darDeBajaPublicacion,
  verificarSinPalabrasInapropiadas,
} = require('../../src/server/v1/services/publicacion.service');

const DATOS = { texto: 'Hoy aprendimos robótica', enlace_url: '', disciplina_id: 1 };

describe('crearPublicacion', () => {
  beforeEach(() => {
    publicacionRepository.buscarDisciplina.mockResolvedValue({ id: 1 });
    publicacionRepository.crear.mockResolvedValue(30);
    publicacionRepository.buscarPorId.mockResolvedValue({ id: 30, texto: DATOS.texto });
    palabraRepository.listarTodas.mockResolvedValue(['tonto', 'palabra fea']);
  });

  test('crea la publicación si el texto no tiene palabras inapropiadas', async () => {
    await expect(crearPublicacion(DATOS, 5, [])).resolves.toEqual({ id: 30, texto: DATOS.texto });
    expect(publicacionRepository.crear).toHaveBeenCalledWith(
      expect.objectContaining({ usuarioId: 5, disciplinaId: 1, texto: DATOS.texto, enlaceUrl: null }),
    );
  });

  test('si el texto tiene palabras inapropiadas responde 400 con las palabras y no la guarda', async () => {
    const promesa = crearPublicacion({ ...DATOS, texto: 'Qué TONTO, una palabra fea' }, 5, []);

    await expect(promesa).rejects.toMatchObject({
      statusCode: 400,
      code: 'CONTENIDO_INAPROPIADO',
      extra: { palabras: ['tonto', 'palabra fea'] },
    });
    expect(publicacionRepository.crear).not.toHaveBeenCalled();
  });

  test('si se rechaza antes de guardarse, borra las imágenes subidas', async () => {
    const archivos = [{ path: '/tmp/a.png' }, { path: '/tmp/b.png' }];
    await expect(crearPublicacion({ ...DATOS, texto: 'tonto' }, 5, archivos)).rejects.toMatchObject({
      code: 'CONTENIDO_INAPROPIADO',
    });
    expect(fs.promises.unlink).toHaveBeenCalledWith('/tmp/a.png');
    expect(fs.promises.unlink).toHaveBeenCalledWith('/tmp/b.png');
  });

  test('si falla después de guardarse, no borra las imágenes', async () => {
    publicacionRepository.buscarPorId.mockRejectedValue(new Error('se cayó la conexión'));
    const archivos = [{ path: '/tmp/a.png' }];
    await expect(crearPublicacion(DATOS, 5, archivos)).rejects.toThrow('se cayó la conexión');
    expect(publicacionRepository.crear).toHaveBeenCalled();
    expect(fs.promises.unlink).not.toHaveBeenCalled();
  });

  test('si la disciplina no existe responde 400', async () => {
    publicacionRepository.buscarDisciplina.mockResolvedValue(null);
    await expect(crearPublicacion(DATOS, 5, [])).rejects.toMatchObject({
      code: 'DISCIPLINA_NO_ENCONTRADA',
    });
  });
});

describe('verificarSinPalabrasInapropiadas', () => {
  test('no hace nada si la lista está vacía', async () => {
    palabraRepository.listarTodas.mockResolvedValue([]);
    await expect(verificarSinPalabrasInapropiadas('tonto')).resolves.toBeUndefined();
  });
});

describe('gestión de publicaciones', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('solo administrador o superadmin puede listar publicaciones dadas de baja', async () => {
    await expect(
      listarPublicaciones(
        { pagina: 1, limite: 20, estado: 'dadas_de_baja' },
        { rol: 'alumno' },
      ),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'SIN_PERMISO_PUBLICACIONES_ELIMINADAS',
    });
    expect(publicacionRepository.listar).not.toHaveBeenCalled();
  });

  test.each(['administrador', 'superadmin'])(
    '%s puede listar publicaciones dadas de baja',
    async (rol) => {
      publicacionRepository.listar.mockResolvedValue({ publicaciones: [], total: 0 });

      const resultado = await listarPublicaciones(
        { pagina: 1, limite: 20, estado: 'dadas_de_baja' },
        { rol },
      );

      expect(resultado.paginacion.total).toBe(0);
      expect(publicacionRepository.listar).toHaveBeenCalledWith(
        { pagina: 1, limite: 20, estado: 'dadas_de_baja' },
      );
    },
  );

  test('no permite dar de baja la publicación de otra persona', async () => {
    publicacionRepository.buscarParaGestionar.mockResolvedValue({
      usuario_id: 8,
      activo: 1,
    });

    await expect(
      darDeBajaPublicacion(42, 9),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'SIN_PERMISO_PUBLICACION',
    });
    expect(publicacionRepository.darDeBaja).not.toHaveBeenCalled();
  });
});
