// Verifica el SQL de turnos sin una base real: se reemplaza el pool de mysql2.
jest.mock('../../src/config/db', () => ({
  query: jest.fn(),
  execute: jest.fn(),
  getConnection: jest.fn(),
}));

const pool = require('../../src/config/db');
const turnoRepository = require('../../src/server/v1/repositories/turno.repository');

describe('turnoRepository.referenciasPorUsuario (listado de usuarios)', () => {
  test('agrupa las referencias por usuario en una sola consulta', async () => {
    pool.query.mockResolvedValue([[
      { usuarioId: 15, referencia: 'G1' },
      { usuarioId: 15, referencia: 'G2' },
      { usuarioId: 16, referencia: 'G1' },
    ]]);

    const resultado = await turnoRepository.referenciasPorUsuario([15, 16, 17]);

    expect(pool.query).toHaveBeenCalledTimes(1);
    expect(pool.query.mock.calls[0][1]).toEqual([[15, 16, 17]]);
    expect(resultado).toEqual({ 15: ['G1', 'G2'], 16: ['G1'] });
  });

  test('sin usuarios no consulta la base', async () => {
    await expect(turnoRepository.referenciasPorUsuario([])).resolves.toEqual({});
    expect(pool.query).not.toHaveBeenCalled();
  });
});

describe('turnoRepository.crear (con su grupo de turno)', () => {
  function conexionFalsa() {
    const conexion = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      release: jest.fn(),
      execute: jest.fn(),
    };
    pool.getConnection.mockResolvedValue(conexion);
    return conexion;
  }

  test('crea el turno y su grupo "Turno G1 - nombre" en la misma transacción', async () => {
    const conexion = conexionFalsa();
    conexion.execute
      .mockResolvedValueOnce([{ insertId: 7 }]) // turno
      .mockResolvedValueOnce([{ insertId: 20 }]) // grupo
      .mockResolvedValueOnce([{ affectedRows: 1 }]); // responsable

    const id = await turnoRepository.crear({ referencia: 'G1', nombre: 'Martes y jueves de 17 a 19', creadoPor: 9 });

    expect(id).toBe(7);
    expect(conexion.execute.mock.calls[1][1]).toEqual(['Turno G1 - Martes y jueves de 17 a 19', 9, 7]);
    expect(conexion.commit).toHaveBeenCalled();
  });

  test('si falla el grupo (nombre repetido) no queda el turno', async () => {
    const conexion = conexionFalsa();
    const error = new Error("Duplicate entry for key 'grupos.uk_grupo_nombre'");
    error.code = 'ER_DUP_ENTRY';
    conexion.execute.mockResolvedValueOnce([{ insertId: 7 }]).mockRejectedValueOnce(error);

    await expect(turnoRepository.crear({ referencia: 'G1', nombre: 'X', creadoPor: 9 })).rejects.toBe(error);
    expect(conexion.rollback).toHaveBeenCalled();
    expect(conexion.commit).not.toHaveBeenCalled();
    expect(conexion.release).toHaveBeenCalled();
  });
});

describe('turnoRepository.listar', () => {
  test('incluye la cantidad de estudiantes de cada turno (sin dados de baja)', async () => {
    pool.execute.mockResolvedValue([[{ id: 1, referencia: 'G1', nombre: 'Martes', cantidadEstudiantes: '12' }]]);

    const turnos = await turnoRepository.listar();

    const [sql] = pool.execute.mock.calls[0];
    expect(sql).toContain("r.codigo = 'estudiante'");
    expect(sql).toContain("e.codigo <> 'dado_de_baja'");
    expect(turnos).toEqual([{ id: 1, referencia: 'G1', nombre: 'Martes', cantidadEstudiantes: 12 }]);
  });
});

describe('turnoRepository.actualizar y darDeBaja (CU18)', () => {
  function conexionFalsa() {
    const conexion = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      release: jest.fn(),
      execute: jest.fn().mockResolvedValue([{ affectedRows: 1 }]),
    };
    pool.getConnection.mockResolvedValue(conexion);
    return conexion;
  }

  test('actualizar cambia el turno y renombra su grupo en la misma transacción', async () => {
    const conexion = conexionFalsa();

    await turnoRepository.actualizar(7, { referencia: 'G9', nombre: 'Lunes' });

    expect(conexion.execute.mock.calls[0][1]).toEqual(['G9', 'Lunes', 7]);
    expect(conexion.execute.mock.calls[1][1]).toEqual(['Turno G9 - Lunes', 7]);
    expect(conexion.commit).toHaveBeenCalled();
  });

  test('darDeBaja sin integrantes da de baja el turno y su grupo', async () => {
    const conexion = conexionFalsa();
    conexion.execute
      .mockResolvedValueOnce([[{ id: 7 }]]) // bloqueo del turno
      .mockResolvedValueOnce([[{ integrantes: 0 }]]);

    await expect(turnoRepository.darDeBaja(7)).resolves.toEqual({ ok: true });
    expect(conexion.execute.mock.calls[2][0]).toContain('UPDATE turnos SET activo = 0');
    expect(conexion.execute.mock.calls[3][0]).toContain('UPDATE grupos SET activo = 0');
    expect(conexion.commit).toHaveBeenCalled();
  });

  test('darDeBaja con integrantes no cambia nada', async () => {
    const conexion = conexionFalsa();
    conexion.execute.mockResolvedValueOnce([[{ id: 7 }]]).mockResolvedValueOnce([[{ integrantes: '2' }]]);

    await expect(turnoRepository.darDeBaja(7)).resolves.toEqual({ integrantes: 2 });
    expect(conexion.rollback).toHaveBeenCalled();
    expect(conexion.commit).not.toHaveBeenCalled();
  });

  test('darDeBaja de un turno inexistente devuelve null', async () => {
    const conexion = conexionFalsa();
    conexion.execute.mockResolvedValueOnce([[]]);

    await expect(turnoRepository.darDeBaja(7)).resolves.toBeNull();
  });

  test('el listado solo trae turnos activos, con el id de su grupo (para ver los integrantes)', async () => {
    pool.execute.mockResolvedValue([[]]);

    await turnoRepository.listar();

    expect(pool.execute.mock.calls[0][0]).toContain('t.activo = 1');
    expect(pool.execute.mock.calls[0][0]).toContain('AS grupoId');
  });
});
