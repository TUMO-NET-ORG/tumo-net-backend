// Verifica el SQL del repositorio de palabras inapropiadas sin una base real.
jest.mock('../../src/config/db', () => ({
  query: jest.fn(),
  execute: jest.fn(),
  getConnection: jest.fn(),
}));

const pool = require('../../src/config/db');
const palabraRepository = require('../../src/server/v1/repositories/palabraInapropiada.repository');

describe('buscarPorId', () => {
  test('devuelve la palabra', async () => {
    const palabra = { id: 7, palabra: 'tonto' };
    pool.execute.mockResolvedValue([[palabra]]);

    await expect(palabraRepository.buscarPorId(7)).resolves.toEqual(palabra);
    const [sql, params] = pool.execute.mock.calls[0];
    expect(sql).toContain('FROM palabras_inapropiadas WHERE id = ?');
    expect(params).toEqual([7]);
  });

  test('si no existe devuelve null', async () => {
    pool.execute.mockResolvedValue([[]]);
    await expect(palabraRepository.buscarPorId(99)).resolves.toBeNull();
  });
});

describe('listar', () => {
  test('sin búsqueda pagina y cuenta el total', async () => {
    pool.query.mockResolvedValueOnce([[{ id: 1, palabra: 'feo' }]]).mockResolvedValueOnce([[{ total: 1 }]]);

    const resultado = await palabraRepository.listar({ limite: 20, offset: 0 });

    expect(resultado).toEqual({ palabras: [{ id: 1, palabra: 'feo' }], total: 1 });
    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain('ORDER BY palabra');
    expect(sql).toContain('LIMIT ? OFFSET ?');
    expect(sql).not.toContain('LIKE');
    expect(params).toEqual([20, 0]);
  });

  test('con búsqueda filtra con LIKE y escapa los comodines', async () => {
    pool.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[{ total: 0 }]]);

    await palabraRepository.listar({ buscar: '50%_', limite: 10, offset: 10 });

    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain('palabra LIKE ?');
    expect(params).toEqual(['%50\\%\\_%', 10, 10]);
    expect(pool.query.mock.calls[1][1]).toEqual(['%50\\%\\_%']);
  });
});

describe('listarTodas', () => {
  test('devuelve solo el texto de cada palabra', async () => {
    pool.query.mockResolvedValue([[{ palabra: 'feo' }, { palabra: 'tonto' }]]);
    await expect(palabraRepository.listarTodas()).resolves.toEqual(['feo', 'tonto']);
  });
});

describe('crear', () => {
  test('inserta la palabra con quien la creó y devuelve el id', async () => {
    pool.execute.mockResolvedValue([{ insertId: 7 }]);

    await expect(palabraRepository.crear({ palabra: 'tonto', creadoPor: 1 })).resolves.toBe(7);
    const [sql, params] = pool.execute.mock.calls[0];
    expect(sql).toContain('INSERT INTO palabras_inapropiadas (palabra, creado_por)');
    expect(params).toEqual(['tonto', 1]);
  });
});

describe('actualizar', () => {
  test('devuelve true si la encontró', async () => {
    pool.execute.mockResolvedValue([{ affectedRows: 1 }]);

    await expect(palabraRepository.actualizar(7, { palabra: 'feo' })).resolves.toBe(true);
    const [sql, params] = pool.execute.mock.calls[0];
    expect(sql).toContain('UPDATE palabras_inapropiadas SET palabra = ? WHERE id = ?');
    expect(params).toEqual(['feo', 7]);
  });

  test('devuelve false si no existe', async () => {
    pool.execute.mockResolvedValue([{ affectedRows: 0 }]);
    await expect(palabraRepository.actualizar(99, { palabra: 'feo' })).resolves.toBe(false);
  });
});

describe('eliminar', () => {
  test('hace un borrado físico', async () => {
    pool.execute.mockResolvedValue([{ affectedRows: 1 }]);

    await expect(palabraRepository.eliminar(7)).resolves.toBe(true);
    const [sql, params] = pool.execute.mock.calls[0];
    expect(sql).toContain('DELETE FROM palabras_inapropiadas WHERE id = ?');
    expect(params).toEqual([7]);
  });

  test('devuelve false si no existía', async () => {
    pool.execute.mockResolvedValue([{ affectedRows: 0 }]);
    await expect(palabraRepository.eliminar(99)).resolves.toBe(false);
  });
});
