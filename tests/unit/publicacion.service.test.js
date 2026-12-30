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
const { reaccionSchema } = require('../../src/server/v1/validators/publicacion.validator');
const {
  crearPublicacion,
  editarPublicacion,
  listarPublicaciones,
  reaccionarPublicacion,
  listarReaccionesPublicacion,
  reaccionarComentarioPublicacion,
  listarComentariosPublicacion,
  listarReaccionesComentarioPublicacion,
  crearComentarioPublicacion,
  editarComentarioPublicacion,
  darDeBajaComentarioPublicacion,
  borrarComentarioPermanentementePublicacion,
  darDeBajaPublicacion,
  borrarPermanentementePublicacion,
  verificarSinPalabrasInapropiadas,
  obtenerImagenPublicacion,
} = require('../../src/server/v1/services/publicacion.service');

const DATOS = { texto: 'Hoy aprendimos robótica', enlace_url: '', disciplina_id: 1 };

beforeEach(() => {
  publicacionRepository.verificarAccesoPublicacion.mockResolvedValue({ puede_ver: 1 });
  publicacionRepository.puedeAccederGrupo.mockResolvedValue(true);
});

describe('listarReaccionesPublicacion', () => {
  test('comprueba el acceso y que la publicación esté activa antes de listar', async () => {
    const reacciones = [{ nombre: 'Ana', apellido: 'Pérez', tipo: 'celebrar' }];
    publicacionRepository.existePublicacionActiva.mockResolvedValue(true);
    publicacionRepository.listarReaccionesPublicacion.mockResolvedValue(reacciones);

    await expect(listarReaccionesPublicacion(12, { id: 5 })).resolves.toEqual(reacciones);

    expect(publicacionRepository.verificarAccesoPublicacion).toHaveBeenCalledWith(12, 5);
    expect(publicacionRepository.listarReaccionesPublicacion).toHaveBeenCalledWith(12);
  });

  test('rechaza a quien no puede ver la publicación', async () => {
    publicacionRepository.verificarAccesoPublicacion.mockResolvedValue({ puede_ver: 0 });

    await expect(listarReaccionesPublicacion(12, { id: 5 })).rejects.toMatchObject({
      statusCode: 403,
      code: 'SIN_PERMISO_GRUPO',
    });
    expect(publicacionRepository.listarReaccionesPublicacion).not.toHaveBeenCalled();
  });
});

describe('listarReaccionesComentarioPublicacion', () => {
  test('solo lista reacciones si la publicación y el comentario están activos', async () => {
    const reacciones = [{ nombre: 'Luis', apellido: 'Díaz', tipo: 'apoyar' }];
    publicacionRepository.existePublicacionActiva.mockResolvedValue(true);
    publicacionRepository.existeComentarioActivo.mockResolvedValue(true);
    publicacionRepository.listarReaccionesComentario.mockResolvedValue(reacciones);

    await expect(
      listarReaccionesComentarioPublicacion(12, 27, { id: 5 }),
    ).resolves.toEqual(reacciones);

    expect(publicacionRepository.existeComentarioActivo).toHaveBeenCalledWith(12, 27);
    expect(publicacionRepository.listarReaccionesComentario).toHaveBeenCalledWith(27);
  });

  test('no lista reacciones de un comentario inexistente o inactivo', async () => {
    publicacionRepository.existePublicacionActiva.mockResolvedValue(true);
    publicacionRepository.existeComentarioActivo.mockResolvedValue(false);

    await expect(
      listarReaccionesComentarioPublicacion(12, 27, { id: 5 }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'COMENTARIO_NO_ENCONTRADO' });
    expect(publicacionRepository.listarReaccionesComentario).not.toHaveBeenCalled();
  });
});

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

  test('no crea una publicación de grupo si el autor no es integrante', async () => {
    publicacionRepository.puedeAccederGrupo.mockResolvedValue(false);

    await expect(
      crearPublicacion({ ...DATOS, grupo_id: 12 }, 5, []),
    ).rejects.toMatchObject({ statusCode: 403, code: 'SIN_PERMISO_GRUPO' });
    expect(publicacionRepository.crear).not.toHaveBeenCalled();
  });
});

// CU04 (RF43) + CU08: al editar se aplica el mismo filtro que al crear.
describe('editarPublicacion con palabras inapropiadas', () => {
  const PROPIA = { usuario_id: 5, activo: 1, imagenes: [] };

  beforeEach(() => {
    publicacionRepository.buscarParaGestionar.mockResolvedValue(PROPIA);
    publicacionRepository.buscarDisciplina.mockResolvedValue({ id: 1 });
    publicacionRepository.editar.mockResolvedValue([]);
    publicacionRepository.buscarPorId.mockResolvedValue({ id: 42, texto: DATOS.texto });
    palabraRepository.listarTodas.mockResolvedValue(['tonto', 'palabra fea']);
  });

  const datosEdicion = (cambios = {}) => ({ ...DATOS, imagenes_eliminar: [], ...cambios });

  test('si el texto nuevo tiene palabras inapropiadas responde 400 con las palabras y no la guarda', async () => {
    const promesa = editarPublicacion(42, datosEdicion({ texto: 'Ahora dice TONTO' }), 5, []);

    await expect(promesa).rejects.toMatchObject({
      statusCode: 400,
      code: 'CONTENIDO_INAPROPIADO',
      extra: { palabras: ['tonto'] },
    });
    expect(publicacionRepository.editar).not.toHaveBeenCalled();
  });

  test('si se rechaza, borra las imágenes nuevas que se subieron', async () => {
    const archivos = [{ path: '/tmp/nueva.png' }];
    await expect(
      editarPublicacion(42, datosEdicion({ texto: 'una palabra fea' }), 5, archivos),
    ).rejects.toMatchObject({ code: 'CONTENIDO_INAPROPIADO' });
    expect(fs.promises.unlink).toHaveBeenCalledWith('/tmp/nueva.png');
  });

  test('con un texto sin palabras inapropiadas la edita', async () => {
    await expect(editarPublicacion(42, datosEdicion(), 5, [])).resolves.toEqual({
      id: 42,
      texto: DATOS.texto,
    });
    expect(publicacionRepository.editar).toHaveBeenCalledWith(
      expect.objectContaining({ publicacionId: 42, usuarioId: 5, texto: DATOS.texto }),
    );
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
        { rol: 'estudiante' },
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
        { pagina: 1, limite: 20, estado: 'dadas_de_baja', usuarioId: undefined },
      );
    },
  );

  test('incluye al usuario autenticado al listar reacciones propias', async () => {
    publicacionRepository.listar.mockResolvedValue({ publicaciones: [], total: 0 });

    await listarPublicaciones(
      { pagina: 1, limite: 20, estado: 'activas' },
      { id: 17, rol: 'estudiante' },
    );

    expect(publicacionRepository.listar).toHaveBeenCalledWith({
      pagina: 1,
      limite: 20,
      estado: 'activas',
      usuarioId: 17,
    });
  });

  test('rechaza el feed si el usuario no pertenece al grupo', async () => {
    publicacionRepository.puedeAccederGrupo.mockResolvedValue(false);

    await expect(
      listarPublicaciones(
        { pagina: 1, limite: 20, estado: 'activas', grupo_id: 12 },
        { id: 17, rol: 'estudiante' },
      ),
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'SIN_PERMISO_GRUPO',
    });
    expect(publicacionRepository.listar).not.toHaveBeenCalled();
  });

  test.each(['administrador', 'superadmin'])(
    '%s ve el feed de un grupo sin ser integrante',
    async (rol) => {
      publicacionRepository.puedeAccederGrupo.mockResolvedValue(false);
      publicacionRepository.existeGrupoActivo.mockResolvedValue(true);
      publicacionRepository.listar.mockResolvedValue({ publicaciones: [], total: 0 });

      await listarPublicaciones(
        { pagina: 1, limite: 20, estado: 'dadas_de_baja', grupo_id: 12 },
        { id: 9, rol },
      );

      expect(publicacionRepository.puedeAccederGrupo).not.toHaveBeenCalled();
      expect(publicacionRepository.listar).toHaveBeenCalledWith(
        expect.objectContaining({ grupoId: 12, comoModerador: true, estado: 'dadas_de_baja' }),
      );
    },
  );

  test('un administrador recibe 404 si el grupo no existe o está inactivo', async () => {
    publicacionRepository.existeGrupoActivo.mockResolvedValue(false);
    publicacionRepository.listar.mockClear();

    await expect(
      listarPublicaciones(
        { pagina: 1, limite: 20, estado: 'activas', grupo_id: 99 },
        { id: 9, rol: 'administrador' },
      ),
    ).rejects.toMatchObject({ statusCode: 404, code: 'GRUPO_NO_ENCONTRADO' });
    expect(publicacionRepository.listar).not.toHaveBeenCalled();
  });

  test('guarda o quita la reacción elegida para esa publicación', async () => {
    publicacionRepository.reaccionar.mockResolvedValue({ tipo: 'celebrar' });

    await expect(reaccionarPublicacion(42, 'celebrar', 17)).resolves.toEqual({
      tipo: 'celebrar',
    });
    expect(publicacionRepository.reaccionar).toHaveBeenCalledWith({
      publicacionId: 42,
      usuarioId: 17,
      tipo: 'celebrar',
    });
  });

  test('impide reaccionar a una publicación de un grupo ajeno', async () => {
    publicacionRepository.verificarAccesoPublicacion.mockResolvedValue({ puede_ver: 0 });

    await expect(reaccionarPublicacion(42, 'celebrar', 17)).rejects.toMatchObject({
      statusCode: 403,
      code: 'SIN_PERMISO_GRUPO',
    });
    expect(publicacionRepository.reaccionar).not.toHaveBeenCalled();
  });

  test('quitar la reacción propia devuelve null si la publicación sigue activa', async () => {
    publicacionRepository.reaccionar.mockResolvedValue(null);
    publicacionRepository.existePublicacionActiva.mockResolvedValue(true);

    await expect(reaccionarPublicacion(42, 'celebrar', 17)).resolves.toBeNull();
  });

  test('rechaza reaccionar a una publicación que no está activa', async () => {
    publicacionRepository.reaccionar.mockResolvedValue(null);
    publicacionRepository.existePublicacionActiva.mockResolvedValue(false);

    await expect(reaccionarPublicacion(42, 'apoyar', 17)).rejects.toMatchObject({
      statusCode: 404,
      code: 'PUBLICACION_NO_ENCONTRADA',
    });
  });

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

  test('borra definitivamente la publicación y sus imágenes asociadas', async () => {
    publicacionRepository.borrarPermanentemente.mockResolvedValue(['imagen-1.jpg']);

    await expect(
      borrarPermanentementePublicacion(42, { id: 9, rol: 'administrador' }),
    ).resolves.toEqual({
      archivosNoEliminados: [],
    });

    expect(publicacionRepository.borrarPermanentemente).toHaveBeenCalledWith(42);
    expect(fs.promises.unlink).toHaveBeenCalledWith(
      expect.stringMatching(/[\\/]uploads[\\/]publicaciones[\\/]imagen-1\.jpg$/),
    );
  });

  test('detecta publicaciones inexistentes al intentar borrarlas permanentemente', async () => {
    publicacionRepository.borrarPermanentemente.mockResolvedValue(null);

    await expect(
      borrarPermanentementePublicacion(42, { id: 9, rol: 'superadmin' }),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'PUBLICACION_NO_ENCONTRADA',
    });
    expect(fs.promises.unlink).not.toHaveBeenCalled();
  });

  test('permite a un administrador borrar publicaciones de grupos ajenos', async () => {
    publicacionRepository.verificarAccesoPublicacion.mockResolvedValue({ puede_ver: 0 });
    publicacionRepository.borrarPermanentemente.mockResolvedValue([]);

    await expect(
      borrarPermanentementePublicacion(42, { id: 9, rol: 'administrador' }),
    ).resolves.toEqual({ archivosNoEliminados: [] });
    expect(publicacionRepository.verificarAccesoPublicacion).not.toHaveBeenCalled();
  });

  test('no permite a otros usuarios borrar publicaciones de grupos ajenos', async () => {
    publicacionRepository.verificarAccesoPublicacion.mockResolvedValue({ puede_ver: 0 });

    await expect(
      borrarPermanentementePublicacion(42, { id: 9, rol: 'estudiante' }),
    ).rejects.toMatchObject({ statusCode: 403, code: 'SIN_PERMISO_GRUPO' });
    expect(publicacionRepository.borrarPermanentemente).not.toHaveBeenCalled();
  });

  test('solo permite descargar imágenes a integrantes del grupo', async () => {
    publicacionRepository.buscarImagenPorNombre.mockResolvedValue({
      nombre_archivo: 'imagen.png',
      publicacion_id: 42,
      activo: 1,
    });
    publicacionRepository.verificarAccesoPublicacion.mockResolvedValue({ puede_ver: 0 });

    await expect(
      obtenerImagenPublicacion('imagen.png', { id: 17, rol: 'estudiante' }),
    ).rejects.toMatchObject({ statusCode: 403, code: 'SIN_PERMISO_GRUPO' });
  });

  test.each(['administrador', 'superadmin'])(
    '%s descarga imágenes de grupos de los que no es integrante',
    async (rol) => {
      publicacionRepository.buscarImagenPorNombre.mockResolvedValue({
        nombre_archivo: 'imagen.png',
        publicacion_id: 42,
        activo: 1,
      });
      publicacionRepository.verificarAccesoPublicacion.mockResolvedValue({ puede_ver: 0 });

      await expect(obtenerImagenPublicacion('imagen.png', { id: 9, rol })).resolves.toBe(
        'imagen.png',
      );
    },
  );
});

describe('comentarios de publicaciones', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    palabraRepository.listarTodas.mockResolvedValue([]);
  });

  describe('validación de reacciones', () => {
    test.each(['recomendar', 'celebrar', 'apoyar', 'encantar', 'interesar'])(
      'acepta la reacción %s',
      (tipo) => {
        expect(reaccionSchema.validate({ tipo }).error).toBeUndefined();
      },
    );

    test('rechaza tipos de reacción no permitidos', () => {
      expect(reaccionSchema.validate({ tipo: 'disgustar' }).error).toBeDefined();
    });
  });

  test('lista comentarios de publicaciones activas', async () => {
    const comentarios = [{ id: 1, publicacion_id: 42, texto: '¡Buen trabajo!' }];
    publicacionRepository.existePublicacionActiva.mockResolvedValue(true);
    publicacionRepository.listarComentarios.mockResolvedValue(comentarios);

    await expect(
      listarComentariosPublicacion(42, { id: 17, rol: 'estudiante' }),
    ).resolves.toEqual(comentarios);
    expect(publicacionRepository.listarComentarios).toHaveBeenCalledWith(42, 17, false);
  });

  test('no permite leer comentarios de una publicación de otro grupo', async () => {
    publicacionRepository.verificarAccesoPublicacion.mockResolvedValue({ puede_ver: 0 });

    await expect(
      listarComentariosPublicacion(42, { id: 17, rol: 'estudiante' }),
    ).rejects.toMatchObject({ statusCode: 403, code: 'SIN_PERMISO_GRUPO' });
    expect(publicacionRepository.listarComentarios).not.toHaveBeenCalled();
  });

  test.each(['administrador', 'superadmin'])(
    '%s lee comentarios de grupos de los que no es integrante',
    async (rol) => {
      publicacionRepository.verificarAccesoPublicacion.mockResolvedValue({ puede_ver: 0 });
      publicacionRepository.existePublicacionActiva.mockResolvedValue(true);
      publicacionRepository.listarComentarios.mockResolvedValue([]);

      await expect(listarComentariosPublicacion(42, { id: 9, rol })).resolves.toEqual([]);
      expect(publicacionRepository.listarComentarios).toHaveBeenCalledWith(42, 9, true);
    },
  );

  test('un administrador que no es integrante no puede comentar en el grupo', async () => {
    publicacionRepository.verificarAccesoPublicacion.mockResolvedValue({ puede_ver: 0 });

    await expect(
      crearComentarioPublicacion(42, { texto: 'Hola' }, 9),
    ).rejects.toMatchObject({ statusCode: 403, code: 'SIN_PERMISO_GRUPO' });
    expect(publicacionRepository.crearComentario).not.toHaveBeenCalled();
  });

  test.each(['administrador', 'superadmin'])(
    '%s puede incluir en la lista los comentarios borrados lógicamente',
    async (rol) => {
      publicacionRepository.existePublicacionActiva.mockResolvedValue(true);
      publicacionRepository.listarComentarios.mockResolvedValue([]);

      await listarComentariosPublicacion(42, { id: 17, rol });

      expect(publicacionRepository.listarComentarios).toHaveBeenCalledWith(42, 17, true);
    },
  );

  test('un usuario normal no puede solicitar comentarios borrados', async () => {
    publicacionRepository.existePublicacionActiva.mockResolvedValue(true);
    publicacionRepository.listarComentarios.mockResolvedValue([]);

    await listarComentariosPublicacion(42, { id: 17, rol: 'estudiante' });

    expect(publicacionRepository.listarComentarios).toHaveBeenCalledWith(42, 17, false);
  });

  test('guarda o quita una reacción a un comentario con el usuario autenticado', async () => {
    publicacionRepository.reaccionarComentario.mockResolvedValue({ tipo: 'apoyar' });

    await expect(
      reaccionarComentarioPublicacion(42, 9, 'apoyar', 17),
    ).resolves.toEqual({ tipo: 'apoyar' });
    expect(publicacionRepository.reaccionarComentario).toHaveBeenCalledWith({
      publicacionId: 42,
      comentarioId: 9,
      usuarioId: 17,
      tipo: 'apoyar',
    });
  });

  test('no permite reaccionar comentarios que no pertenecen a la publicación activa', async () => {
    publicacionRepository.reaccionarComentario.mockResolvedValue(null);
    publicacionRepository.existeComentarioActivo.mockResolvedValue(false);

    await expect(
      reaccionarComentarioPublicacion(42, 9, 'apoyar', 17),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'COMENTARIO_NO_ENCONTRADO',
    });
  });

  test('quitar una reacción del comentario no se considera un error', async () => {
    publicacionRepository.reaccionarComentario.mockResolvedValue(null);
    publicacionRepository.existeComentarioActivo.mockResolvedValue(true);

    await expect(
      reaccionarComentarioPublicacion(42, 9, 'apoyar', 17),
    ).resolves.toBeNull();
  });

  test('guarda el comentario asociado a la publicación y al usuario autenticado', async () => {
    const comentario = { id: 7, publicacion_id: 42, usuario_id: 5, texto: '¡Buen trabajo!' };
    publicacionRepository.crearComentario.mockResolvedValue(comentario);

    await expect(
      crearComentarioPublicacion(42, { texto: '¡Buen trabajo!' }, 5),
    ).resolves.toEqual(comentario);
    expect(publicacionRepository.crearComentario).toHaveBeenCalledWith({
      publicacionId: 42,
      usuarioId: 5,
      texto: '¡Buen trabajo!',
    });
  });

  test('no permite comentar publicaciones dadas de baja', async () => {
    publicacionRepository.crearComentario.mockResolvedValue(null);

    await expect(
      crearComentarioPublicacion(42, { texto: 'Comentario' }, 5),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: 'PUBLICACION_NO_ENCONTRADA',
    });
  });

  test('rechaza comentarios con palabras inapropiadas sin guardarlos', async () => {
    palabraRepository.listarTodas.mockResolvedValue(['insulto']);

    await expect(
      crearComentarioPublicacion(42, { texto: 'Un insulto' }, 5),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'CONTENIDO_INAPROPIADO',
      extra: { palabras: ['insulto'] },
    });
    expect(publicacionRepository.crearComentario).not.toHaveBeenCalled();
  });

  test('edita un comentario propio y devuelve el comentario actualizado', async () => {
    const comentario = { id: 9, texto: 'Texto corregido', fecha_edicion: '2026-12-10 12:00:00' };
    publicacionRepository.editarComentario.mockResolvedValue({
      estado: 'editado',
      comentario,
    });

    await expect(
      editarComentarioPublicacion(42, 9, { texto: 'Texto corregido' }, 17),
    ).resolves.toEqual(comentario);
    expect(publicacionRepository.editarComentario).toHaveBeenCalledWith({
      publicacionId: 42,
      comentarioId: 9,
      usuarioId: 17,
      texto: 'Texto corregido',
    });
  });

  test.each([
    ['sin_permiso', 'SIN_PERMISO_COMENTARIO'],
    ['ventana_expirada', 'PLAZO_EDICION_COMENTARIO_EXPIRADO'],
    ['no_encontrado', 'COMENTARIO_NO_ENCONTRADO'],
  ])('rechaza la edición si el repositorio informa %s', async (estado, code) => {
    publicacionRepository.editarComentario.mockResolvedValue({ estado });

    await expect(
      editarComentarioPublicacion(42, 9, { texto: 'Texto nuevo' }, 17),
    ).rejects.toMatchObject({ code });
  });

  test('da de baja lógicamente solo un comentario propio', async () => {
    publicacionRepository.darDeBajaComentario.mockResolvedValue({ estado: 'eliminado' });

    await expect(
      darDeBajaComentarioPublicacion(42, 9, { id: 17, rol: 'estudiante' }),
    ).resolves.toBeUndefined();
    expect(publicacionRepository.darDeBajaComentario).toHaveBeenCalledWith({
      publicacionId: 42,
      comentarioId: 9,
      usuarioId: 17,
    });
  });

  test.each(['administrador', 'superadmin'])(
    '%s no puede dar de baja lógicamente comentarios',
    async (rol) => {
      await expect(
        darDeBajaComentarioPublicacion(42, 9, { id: 17, rol }),
      ).rejects.toMatchObject({
        statusCode: 403,
        code: 'BAJA_LOGICA_COMENTARIO_NO_PERMITIDA',
      });
      expect(publicacionRepository.darDeBajaComentario).not.toHaveBeenCalled();
    },
  );

  test.each([
    ['sin_permiso', 'SIN_PERMISO_COMENTARIO'],
    ['no_encontrado', 'COMENTARIO_NO_ENCONTRADO'],
  ])('rechaza la baja lógica si el repositorio informa %s', async (estado, code) => {
    publicacionRepository.darDeBajaComentario.mockResolvedValue({ estado });

    await expect(
      darDeBajaComentarioPublicacion(42, 9, { id: 17, rol: 'estudiante' }),
    ).rejects.toMatchObject({
      code,
    });
  });

  test('permite borrar permanentemente un comentario y detecta si no existe', async () => {
    publicacionRepository.borrarComentarioPermanentemente.mockResolvedValue(true);
    await expect(
      borrarComentarioPermanentementePublicacion(42, 9, { id: 17, rol: 'administrador' }),
    ).resolves.toBeUndefined();

    publicacionRepository.borrarComentarioPermanentemente.mockResolvedValue(false);
    await expect(
      borrarComentarioPermanentementePublicacion(42, 9, { id: 17, rol: 'superadmin' }),
    ).rejects.toMatchObject({ code: 'COMENTARIO_NO_ENCONTRADO' });
  });

  test('permite a un administrador borrar comentarios de grupos ajenos', async () => {
    publicacionRepository.verificarAccesoPublicacion.mockResolvedValue({ puede_ver: 0 });
    publicacionRepository.borrarComentarioPermanentemente.mockResolvedValue(true);

    await expect(
      borrarComentarioPermanentementePublicacion(
        42,
        9,
        { id: 17, rol: 'administrador' },
      ),
    ).resolves.toBeUndefined();
    expect(publicacionRepository.verificarAccesoPublicacion).not.toHaveBeenCalled();
  });
});
