// Verifica el SQL que arma el listado de usuarios (CU01, flujo principal
// paso 2) sin una base real: se reemplaza el pool de mysql2.
jest.mock('../../src/config/db', () => ({
  query: jest.fn(),
  execute: jest.fn(),
  getConnection: jest.fn(),
}));

const fs = require('fs');
const path = require('path');
const pool = require('../../src/config/db');
const usuarioRepository = require('../../src/server/v1/repositories/usuario.repository');

function prepararRespuestas(total = 1, usuarios = [{ id: 1 }]) {
  pool.query
    .mockResolvedValueOnce([[{ total }]])
    .mockResolvedValueOnce([usuarios]);
}

function listar(filtros = {}) {
  return usuarioRepository.listar({ limite: 20, offset: 0, ...filtros });
}

const consultaConteo = () => pool.query.mock.calls[0];
const consultaListado = () => pool.query.mock.calls[1];

describe('usuarioRepository.listar', () => {
  test('no trae la cédula ni la fecha de nacimiento (datos personales)', async () => {
    prepararRespuestas();

    await listar();

    expect(consultaListado()[0]).not.toMatch(/documento|fecha_nacimiento/);
  });

  test('con turnos agrega la condición: al menos uno de esos turnos (CU18)', async () => {
    prepararRespuestas();

    await listar({ turnos: [1, 2] });

    const [sqlConteo, paramsConteo] = consultaConteo();
    const [sqlListado, paramsListado] = consultaListado();
    expect(sqlConteo).toContain('ut.turno_id IN (?)');
    expect(sqlListado).toContain('ut.turno_id IN (?)');
    expect(paramsConteo).toEqual([[1, 2]]);
    expect(paramsListado).toEqual([[1, 2], 20, 0]);
  });

  test('sin turnos no filtra por turno', async () => {
    prepararRespuestas();

    await listar({ turnos: [] });

    expect(consultaListado()[0]).not.toContain('usuario_turnos');
  });

  test('sin filtro de estado excluye a los dados de baja', async () => {
    prepararRespuestas();

    await listar();

    const [sqlConteo, paramsConteo] = consultaConteo();
    const [sqlListado, paramsListado] = consultaListado();
    expect(sqlConteo).toContain("e.codigo <> 'dado_de_baja'");
    expect(sqlListado).toContain("e.codigo <> 'dado_de_baja'");
    expect(paramsConteo).toEqual([]);
    expect(paramsListado).toEqual([20, 0]);
  });

  test('con estado dado_de_baja los incluye filtrando por ese estado', async () => {
    prepararRespuestas();

    await listar({ estado: 'dado_de_baja' });

    const [sql, params] = consultaListado();
    expect(sql).toContain('e.codigo = ?');
    expect(sql).not.toContain("<> 'dado_de_baja'");
    expect(params).toEqual(['dado_de_baja', 20, 0]);
  });

  test('filtra por rol y estado a la vez', async () => {
    prepararRespuestas();

    await listar({ rol: 'tutor', estado: 'activo' });

    const [sql, params] = consultaConteo();
    expect(sql).toContain('e.codigo = ?');
    expect(sql).toContain('r.codigo = ?');
    expect(params).toEqual(['activo', 'tutor']);
  });

  test('busca por nombre, apellido, nombre completo o email con parámetros', async () => {
    prepararRespuestas();

    await listar({ busqueda: 'Ana Pérez' });

    const [sql, params] = consultaListado();
    expect(sql).toContain('u.nombre LIKE ?');
    expect(sql).toContain('u.apellido LIKE ?');
    expect(sql).toContain("CONCAT(u.nombre, ' ', u.apellido) LIKE ?");
    expect(sql).toContain('u.email LIKE ?');
    expect(sql).not.toContain('Ana Pérez');
    expect(params).toEqual(['%Ana Pérez%', '%Ana Pérez%', '%Ana Pérez%', '%Ana Pérez%', 20, 0]);
  });

  test('escapa los comodines de LIKE en la búsqueda', async () => {
    prepararRespuestas();

    await listar({ busqueda: '50%_a\\b' });

    const [, params] = consultaConteo();
    expect(params[0]).toBe('%50\\%\\_a\\\\b%');
  });

  test('aplica LIMIT y OFFSET con orden estable', async () => {
    prepararRespuestas();

    await listar({ limite: 10, offset: 30 });

    const [sql, params] = consultaListado();
    expect(sql).toMatch(/ORDER BY u\.apellido, u\.nombre, u\.id\s+LIMIT \? OFFSET \?/);
    expect(params).toEqual([10, 30]);
  });

  test('nunca selecciona el hash de la contraseña', async () => {
    prepararRespuestas();

    await listar();

    expect(consultaListado()[0]).not.toMatch(/password/i);
  });

  test('devuelve los usuarios y el total como número', async () => {
    prepararRespuestas('42', [{ id: 1 }, { id: 2 }]);

    const resultado = await listar();

    expect(resultado).toEqual({ usuarios: [{ id: 1 }, { id: 2 }], total: 42 });
  });
});

describe('usuarioRepository.actualizarEstado (baja lógica)', () => {
  test('actualiza id_estado con un UPDATE parametrizado y devuelve el usuario', async () => {
    pool.execute
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValueOnce([[{ id: 15, estado: 'dado_de_baja' }]]);

    const usuario = await usuarioRepository.actualizarEstado(15, 5);

    const [sql, params] = pool.execute.mock.calls[0];
    expect(sql).toMatch(/^UPDATE usuarios SET id_estado = \? WHERE id = \?$/);
    expect(params).toEqual([5, 15]);
    expect(usuario).toEqual({ id: 15, estado: 'dado_de_baja' });
  });

  test('el repositorio de usuarios nunca borra registros físicamente', () => {
    const fuente = fs.readFileSync(
      path.join(__dirname, '../../src/server/v1/repositories/usuario.repository.js'),
      'utf8',
    );

    expect(fuente).not.toMatch(/\bDELETE\b/i);
  });
});

describe('usuarioRepository.buscarIdEstadoPorCodigo', () => {
  test('devuelve el id del estado', async () => {
    pool.execute.mockResolvedValueOnce([[{ id: 5 }]]);

    await expect(usuarioRepository.buscarIdEstadoPorCodigo('dado_de_baja')).resolves.toBe(5);
    expect(pool.execute.mock.calls[0][1]).toEqual(['dado_de_baja']);
  });

  test('devuelve null si el estado no existe', async () => {
    pool.execute.mockResolvedValueOnce([[]]);

    await expect(usuarioRepository.buscarIdEstadoPorCodigo('dado_de_baja')).resolves.toBeNull();
  });
});

describe('usuarioRepository.restablecerPasswordTemporal (CU01 – flujo 3.a)', () => {
  function conexionFalsa() {
    const conexion = {
      beginTransaction: jest.fn().mockResolvedValue(),
      commit: jest.fn().mockResolvedValue(),
      rollback: jest.fn().mockResolvedValue(),
      release: jest.fn(),
      execute: jest.fn(),
    };
    pool.getConnection.mockResolvedValue(conexion);
    return conexion;
  }

  test('reemplaza el hash, cierra sesiones, fuerza el cambio y desbloquea la cuenta', async () => {
    const conexion = conexionFalsa();
    conexion.execute
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValueOnce([{ affectedRows: 0 }])
      .mockResolvedValueOnce([[{ id: 15, estado: 'activo' }]]);

    const usuario = await usuarioRepository.restablecerPasswordTemporal(15, '$argon2id$hash');

    const [sql, params] = conexion.execute.mock.calls[0];
    expect(sql).toContain('password_hash = ?');
    expect(sql).toContain('password_version = password_version + 1');
    expect(sql).toContain('debe_cambiar_password = 1');
    expect(sql).toContain('intentos_fallidos = 0');
    expect(sql).toContain('bloqueado_hasta = NULL');
    expect(params).toEqual(['$argon2id$hash', 15]);
    expect(conexion.commit).toHaveBeenCalled();
    expect(conexion.release).toHaveBeenCalled();
    expect(usuario).toEqual({ id: 15, estado: 'activo' });
  });

  test('invalida los enlaces de recuperación pendientes', async () => {
    const conexion = conexionFalsa();
    conexion.execute
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValueOnce([{ affectedRows: 2 }])
      .mockResolvedValueOnce([[{ id: 15 }]]);

    await usuarioRepository.restablecerPasswordTemporal(15, 'hash');

    const [sql, params] = conexion.execute.mock.calls[1];
    expect(sql).toMatch(/UPDATE token_recuperacion\s+SET usado = 1/);
    expect(params).toEqual([15]);
  });

  test('si algo falla hace rollback y libera la conexión', async () => {
    const conexion = conexionFalsa();
    conexion.execute.mockRejectedValueOnce(new Error('falla de base'));

    await expect(usuarioRepository.restablecerPasswordTemporal(15, 'hash')).rejects.toThrow(
      'falla de base',
    );
    expect(conexion.rollback).toHaveBeenCalled();
    expect(conexion.commit).not.toHaveBeenCalled();
    expect(conexion.release).toHaveBeenCalled();
  });
});

describe('usuarioRepository.darDeBajaYQuitarDeGrupos', () => {
  function conexionFalsa() {
    const conexion = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      release: jest.fn(),
      execute: jest.fn(),
      query: jest.fn(),
    };
    pool.getConnection.mockResolvedValue(conexion);
    return conexion;
  }

  test('si no es responsable de ningún grupo, cambia el estado y lo saca de los grupos', async () => {
    const conexion = conexionFalsa();
    conexion.execute
      .mockResolvedValueOnce([[]]) // grupos donde es responsable
      .mockResolvedValueOnce([{ affectedRows: 1 }]) // UPDATE usuarios
      .mockResolvedValueOnce([{ affectedRows: 2 }]) // DELETE grupo_integrantes
      .mockResolvedValueOnce([[{ id: 15, estado: 'dado_de_baja' }]]);

    const resultado = await usuarioRepository.darDeBajaYQuitarDeGrupos(15, 5);

    expect(conexion.execute.mock.calls[1]).toEqual([
      'UPDATE usuarios SET id_estado = ? WHERE id = ?',
      [5, 15],
    ]);
    expect(conexion.execute.mock.calls[2][0]).toMatch(/DELETE FROM grupo_integrantes WHERE usuario_id = \?/);
    expect(conexion.execute.mock.calls[2][1]).toEqual([15]);
    expect(conexion.commit).toHaveBeenCalled();
    expect(conexion.release).toHaveBeenCalled();
    expect(resultado).toEqual({ usuario: { id: 15, estado: 'dado_de_baja' } });
  });

  test('si es responsable junto con otros, se da de baja igual', async () => {
    const conexion = conexionFalsa();
    conexion.execute
      .mockResolvedValueOnce([[{ grupo_id: 7 }]])
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValueOnce([[{ id: 15, estado: 'dado_de_baja' }]]);
    conexion.query
      .mockResolvedValueOnce([[{ id: 7, nombre: 'Robótica' }]]) // grupos bloqueados
      .mockResolvedValueOnce([[{ grupo_id: 7 }]]); // otro responsable en el grupo 7

    const resultado = await usuarioRepository.darDeBajaYQuitarDeGrupos(15, 5);

    const [sqlGrupos, paramsGrupos] = conexion.query.mock.calls[0];
    expect(sqlGrupos).toMatch(/FOR UPDATE/);
    expect(paramsGrupos).toEqual([[7]]);
    expect(conexion.query.mock.calls[1][0]).toMatch(/usuario_id <> \?[\s\S]*FOR UPDATE/);
    expect(conexion.commit).toHaveBeenCalled();
    expect(resultado.usuario).toEqual({ id: 15, estado: 'dado_de_baja' });
  });

  test('si es el único responsable de un grupo activo, no cambia nada y devuelve los grupos', async () => {
    const conexion = conexionFalsa();
    conexion.execute.mockResolvedValueOnce([[{ grupo_id: 7 }, { grupo_id: 9 }]]);
    conexion.query
      .mockResolvedValueOnce([[{ id: 7, nombre: 'Robótica' }, { id: 9, nombre: 'Diseño 3D' }]])
      .mockResolvedValueOnce([[{ grupo_id: 9 }]]); // el 9 tiene otro responsable, el 7 no

    const resultado = await usuarioRepository.darDeBajaYQuitarDeGrupos(15, 5);

    expect(resultado).toEqual({ gruposSinOtroResponsable: [{ id: 7, nombre: 'Robótica' }] });
    expect(conexion.execute).toHaveBeenCalledTimes(1); // ni UPDATE ni DELETE
    expect(conexion.rollback).toHaveBeenCalled();
    expect(conexion.commit).not.toHaveBeenCalled();
    expect(conexion.release).toHaveBeenCalled();
  });

  test('si falla algo deshace todo', async () => {
    const conexion = conexionFalsa();
    conexion.execute
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockRejectedValueOnce(new Error('se cortó la base'));

    await expect(usuarioRepository.darDeBajaYQuitarDeGrupos(15, 5)).rejects.toThrow('se cortó la base');
    expect(conexion.rollback).toHaveBeenCalled();
    expect(conexion.commit).not.toHaveBeenCalled();
    expect(conexion.release).toHaveBeenCalled();
  });
});

describe('usuarioRepository.contarSuperadminsActivos', () => {
  test('cuenta los superadmin activos sin incluir al usuario indicado', async () => {
    pool.execute.mockResolvedValue([[{ cantidad: 2 }]]);

    const cantidad = await usuarioRepository.contarSuperadminsActivos(15);

    const [sql, params] = pool.execute.mock.calls[0];
    expect(sql).toContain("r.codigo = 'superadmin'");
    expect(sql).toContain("e.codigo = 'activo'");
    expect(sql).toContain('u.id <> ?');
    expect(params).toEqual([15]);
    expect(cantidad).toBe(2);
  });
});

describe('usuarioRepository.actualizar con turnos (CU18)', () => {
  function conexionFalsa() {
    const conexion = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      release: jest.fn(),
      execute: jest.fn(),
      query: jest.fn(),
    };
    pool.getConnection.mockResolvedValue(conexion);
    return conexion;
  }

  test('sin turnos no abre transacción', async () => {
    pool.execute
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValueOnce([[{ id: 15 }]]);

    await usuarioRepository.actualizar(15, { nombre: 'Ana' });

    expect(pool.getConnection).not.toHaveBeenCalled();
  });

  test('con turnos los reemplaza y lo pasa de grupo de turno, en la misma transacción', async () => {
    const conexion = conexionFalsa();
    conexion.execute
      .mockResolvedValueOnce([{ affectedRows: 1 }]) // UPDATE usuarios
      .mockResolvedValueOnce([[{ turno_id: 1 }, { turno_id: 3 }]]) // turnos anteriores
      .mockResolvedValueOnce([{ affectedRows: 2 }]) // DELETE usuario_turnos
      .mockResolvedValueOnce([[{ id: 15 }]]); // usuario actualizado
    conexion.query.mockResolvedValue([{ affectedRows: 1 }]);

    await usuarioRepository.actualizar(15, { nombre: 'Ana' }, [1, 2]);

    expect(conexion.execute.mock.calls[2][0]).toMatch(/DELETE FROM usuario_turnos WHERE usuario_id = \?/);
    const [insertTurnos, quitarGrupos, agregarGrupos] = conexion.query.mock.calls;
    expect(insertTurnos[1]).toEqual([[[15, 1], [15, 2]]]);
    // Pierde el turno 3: sale de su grupo. Gana el 2: entra a su grupo. El 1 no cambia.
    expect(quitarGrupos[0]).toMatch(/DELETE gi FROM grupo_integrantes/);
    expect(quitarGrupos[1]).toEqual([15, [3]]);
    expect(agregarGrupos[0]).toMatch(/INSERT IGNORE INTO grupo_integrantes/);
    expect(agregarGrupos[1]).toEqual([15, [2]]);
    expect(conexion.commit).toHaveBeenCalled();
    expect(conexion.release).toHaveBeenCalled();
  });

  test('con una lista vacía le saca todos los turnos y sus grupos', async () => {
    const conexion = conexionFalsa();
    conexion.execute
      .mockResolvedValueOnce([[{ turno_id: 4 }]]) // turnos anteriores
      .mockResolvedValueOnce([{ affectedRows: 1 }]) // DELETE usuario_turnos
      .mockResolvedValueOnce([[{ id: 15 }]]);
    conexion.query.mockResolvedValue([{ affectedRows: 1 }]);

    await usuarioRepository.actualizar(15, {}, []);

    expect(conexion.execute.mock.calls[1][0]).toMatch(/DELETE FROM usuario_turnos/);
    // No inserta turnos; solo lo saca del grupo del turno 4.
    expect(conexion.query).toHaveBeenCalledTimes(1);
    expect(conexion.query.mock.calls[0][1]).toEqual([15, [4]]);
    expect(conexion.commit).toHaveBeenCalled();
  });
});

describe('usuarioRepository.crearPendientePorAdmin (alta con invitación)', () => {
  function conexionFalsa() {
    const conexion = {
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      release: jest.fn(),
      execute: jest.fn(),
      query: jest.fn().mockResolvedValue([{}]),
    };
    pool.getConnection.mockResolvedValue(conexion);
    return conexion;
  }

  const usuario = {
    nombre: 'Lucía', apellido: 'Gómez', documento: '45678905', email: 'lucia@tumo.world',
    passwordHash: 'hash', idRol: 3, idEstado: 4, turnos: [],
    invitacion: { tokenHash: 'a'.repeat(64), fechaExpiracion: new Date('2026-12-01T00:00:00Z') },
  };

  test('guarda el usuario y su invitación en la misma transacción', async () => {
    const conexion = conexionFalsa();
    conexion.execute
      .mockResolvedValueOnce([{ insertId: 15 }]) // INSERT usuarios
      .mockResolvedValueOnce([[]]) // turnos anteriores (ninguno)
      .mockResolvedValueOnce([{ affectedRows: 0 }]) // DELETE usuario_turnos
      .mockResolvedValueOnce([{ affectedRows: 1 }]) // INSERT invitación
      .mockResolvedValueOnce([[{ id: 15 }]]); // usuario creado

    await usuarioRepository.crearPendientePorAdmin(usuario);

    const [sqlInvitacion, params] = conexion.execute.mock.calls[3];
    expect(sqlInvitacion).toMatch(/INSERT INTO token_recuperacion/);
    expect(sqlInvitacion).toContain("'invitacion'");
    expect(params).toEqual([15, 'a'.repeat(64), usuario.invitacion.fechaExpiracion]);
    expect(conexion.commit).toHaveBeenCalled();
  });

  test('si falla la invitación no queda el usuario (rollback)', async () => {
    const conexion = conexionFalsa();
    const error = new Error("Unknown column 'tipo' in 'field list'");
    conexion.execute
      .mockResolvedValueOnce([{ insertId: 15 }])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ affectedRows: 0 }])
      .mockRejectedValueOnce(error);

    await expect(usuarioRepository.crearPendientePorAdmin(usuario)).rejects.toBe(error);
    expect(conexion.rollback).toHaveBeenCalled();
    expect(conexion.commit).not.toHaveBeenCalled();
    expect(conexion.release).toHaveBeenCalled();
  });
});

describe('usuarioRepository.listarParaExportar', () => {
  test('usa los filtros del listado, sin paginar y sin datos de más', async () => {
    pool.query.mockResolvedValueOnce([[{ id: 1 }]]);

    const usuarios = await usuarioRepository.listarParaExportar({ rol: 'tutor', turnos: [2] });

    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).not.toMatch(/documento|fecha_nacimiento|LIMIT/);
    expect(sql).toContain("e.codigo <> 'dado_de_baja'");
    expect(params).toEqual(['tutor', [2]]);
    expect(usuarios).toEqual([{ id: 1 }]);
  });
});
