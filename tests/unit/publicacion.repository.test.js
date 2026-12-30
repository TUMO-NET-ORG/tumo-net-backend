jest.mock('../../src/config/db', () => ({
  query: jest.fn(),
  execute: jest.fn(),
  getConnection: jest.fn(),
}));

const pool = require('../../src/config/db');
const publicacionRepository = require('../../src/server/v1/repositories/publicacion.repository');

beforeEach(() => {
  jest.clearAllMocks();
});

describe('publicacionRepository disciplinas activas', () => {
  test('lista solo las disciplinas activas', async () => {
    const disciplinas = [{ id: 1, codigo: 'programacion', nombre: 'Programación' }];
    pool.execute.mockResolvedValue([disciplinas]);

    await expect(publicacionRepository.listarDisciplinas()).resolves.toEqual(disciplinas);

    expect(pool.execute).toHaveBeenCalledWith(
      'SELECT id, codigo, nombre FROM disciplinas WHERE activo = 1 ORDER BY nombre',
    );
  });

  test('no acepta disciplinas inactivas al crear o editar publicaciones', async () => {
    pool.execute.mockResolvedValue([[]]);

    await expect(publicacionRepository.buscarDisciplina(9)).resolves.toBeNull();

    expect(pool.execute).toHaveBeenCalledWith(
      'SELECT id, codigo, nombre FROM disciplinas WHERE id = ? AND activo = 1',
      [9],
    );
  });
});

describe('publicacionRepository lista de reacciones', () => {
  test('devuelve el nombre, apellido y tipo de reacción de una publicación', async () => {
    const reacciones = [{ nombre: 'Ana', apellido: 'Pérez', tipo: 'celebrar' }];
    pool.execute.mockResolvedValue([reacciones]);

    await expect(publicacionRepository.listarReaccionesPublicacion(12)).resolves.toEqual(
      reacciones,
    );

    const [sql, parametros] = pool.execute.mock.calls[0];
    expect(sql).toContain('JOIN usuarios u ON u.id = r.usuario_id');
    expect(sql).toContain('WHERE r.publicacion_id = ?');
    expect(parametros).toEqual([12]);
  });

  test('devuelve el nombre, apellido y tipo de reacción de un comentario', async () => {
    const reacciones = [{ nombre: 'Luis', apellido: 'Díaz', tipo: 'apoyar' }];
    pool.execute.mockResolvedValue([reacciones]);

    await expect(publicacionRepository.listarReaccionesComentario(27)).resolves.toEqual(
      reacciones,
    );

    const [sql, parametros] = pool.execute.mock.calls[0];
    expect(sql).toContain('JOIN usuarios u ON u.id = r.usuario_id');
    expect(sql).toContain('WHERE r.comentario_id = ?');
    expect(parametros).toEqual([27]);
  });
});

describe('publicacionRepository feeds de grupo', () => {
  test('el feed general solo lista publicaciones sin grupo', async () => {
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ total: 0 }]]);

    await publicacionRepository.listar({
      pagina: 1,
      limite: 20,
      estado: 'activas',
      usuarioId: 7,
    });

    const [sql, parametros] = pool.query.mock.calls[0];
    expect(sql).toContain('p.grupo_id IS NULL');
    expect(parametros).toEqual([7, 1, 20, 0]);
  });

  test('un feed de grupo solo lista publicaciones de ese grupo', async () => {
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ total: 0 }]]);

    await publicacionRepository.listar({
      pagina: 1,
      limite: 20,
      estado: 'activas',
      usuarioId: 7,
      grupoId: 12,
    });

    const [sql, parametros] = pool.query.mock.calls[0];
    expect(sql).toContain('p.grupo_id = ?');
    expect(sql).toContain('gi.usuario_id = ?');
    expect(parametros).toEqual([7, 1, 12, 7, 20, 0]);
  });

  test('como moderador lista el feed de un grupo activo sin exigir pertenencia', async () => {
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ total: 0 }]]);

    await publicacionRepository.listar({
      pagina: 1,
      limite: 20,
      estado: 'activas',
      usuarioId: 7,
      grupoId: 12,
      comoModerador: true,
    });

    const [sql, parametros] = pool.query.mock.calls[0];
    expect(sql).toContain('p.grupo_id = ?');
    expect(sql).toContain('g.activo = 1');
    expect(sql).not.toContain('gi.usuario_id');
    expect(parametros).toEqual([7, 1, 12, 20, 0]);
  });

  test('verifica pertenencia al grupo y excluye grupos inactivos', async () => {
    pool.execute.mockResolvedValue([[]]);

    await expect(publicacionRepository.puedeAccederGrupo(12, 7)).resolves.toBe(false);

    const [sql, parametros] = pool.execute.mock.calls[0];
    expect(sql).toContain('g.activo = 1');
    expect(parametros).toEqual([12, 7]);
  });
});
