jest.mock('../../src/config/db', () => ({
  query: jest.fn(),
  execute: jest.fn(),
  getConnection: jest.fn(),
}));

const pool = require('../../src/config/db');
const grupoRepository = require('../../src/server/v1/repositories/grupo.repository');

describe('grupoRepository.importarGrupos', () => {
  let conexion;

  beforeEach(() => {
    conexion = {
      beginTransaction: jest.fn().mockResolvedValue(undefined),
      query: jest.fn(),
      execute: jest.fn(),
      commit: jest.fn().mockResolvedValue(undefined),
      rollback: jest.fn().mockResolvedValue(undefined),
      release: jest.fn(),
    };
    pool.getConnection.mockResolvedValue(conexion);
  });

  test('agrega integrantes a un grupo sin quitar a su responsable existente', async () => {
    conexion.query.mockImplementation(async (sql) => {
      if (sql.includes('FROM usuarios u')) {
        return [[{ id: 3, email: 'estudiante@tumo.uy', rol: 'estudiante', estado: 'activo' }]];
      }
      if (sql.includes('FROM grupos')) {
        return [[{ id: 10, nombre: 'Ciencias', tipo: 'personalizado', activo: 1 }]];
      }
      if (sql.includes('SELECT grupo_id, usuario_id, es_responsable')) return [[]];
      if (sql.includes('SELECT DISTINCT grupo_id')) return [[{ grupo_id: 10 }]];
      if (sql.includes('INSERT IGNORE')) return [{ affectedRows: 1 }];
      throw new Error(`Consulta inesperada: ${sql}`);
    });

    const resultado = await grupoRepository.importarGrupos({
      grupos: [{
        nombre: 'Ciencias',
        nombreClave: 'ciencias',
        descripcion: null,
        existenteId: 10,
      }],
      asignaciones: [{
        nombreGrupoClave: 'ciencias',
        email: 'estudiante@tumo.uy',
        tipo: 'integrante',
        usuarioId: 3,
      }],
      creadoPor: 1,
    });

    expect(resultado).toEqual({
      gruposNuevos: 0,
      gruposExistentes: 1,
      integrantesNuevos: 1,
      integrantesExistentes: 0,
      responsablesPromovidos: 0,
    });
    expect(conexion.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT IGNORE INTO grupo_integrantes'),
      [[[10, 3, 0]]],
    );
    expect(conexion.commit).toHaveBeenCalledTimes(1);
    expect(conexion.rollback).not.toHaveBeenCalled();
  });

  test('aborta la transacción si un usuario dejó de estar activo', async () => {
    conexion.query.mockImplementation(async (sql) => {
      if (sql.includes('FROM usuarios u')) {
        return [[{ id: 3, email: 'estudiante@tumo.uy', rol: 'estudiante', estado: 'dado_de_baja' }]];
      }
      throw new Error(`No debería continuar la importación: ${sql}`);
    });

    const resultado = await grupoRepository.importarGrupos({
      grupos: [{
        nombre: 'Ciencias',
        nombreClave: 'ciencias',
        descripcion: null,
        existenteId: null,
      }],
      asignaciones: [{
        nombreGrupoClave: 'ciencias',
        email: 'estudiante@tumo.uy',
        tipo: 'integrante',
        usuarioId: 3,
      }],
      creadoPor: 1,
    });

    expect(resultado.conflicto).toMatch('después de validar');
    expect(conexion.rollback).toHaveBeenCalledTimes(1);
    expect(conexion.commit).not.toHaveBeenCalled();
    expect(conexion.execute).not.toHaveBeenCalled();
  });
});

describe('grupoRepository.desvincularIntegrantes', () => {
  let conexion;

  beforeEach(() => {
    conexion = {
      beginTransaction: jest.fn().mockResolvedValue(undefined),
      query: jest.fn(),
      execute: jest.fn().mockResolvedValue([{ affectedRows: 1 }]),
      commit: jest.fn().mockResolvedValue(undefined),
      rollback: jest.fn().mockResolvedValue(undefined),
      release: jest.fn(),
    };
    pool.getConnection.mockResolvedValue(conexion);
  });

  function prepararEstado(membresias) {
    conexion.query.mockImplementation(async (sql) => {
      if (sql.includes('FROM grupos')) {
        return [[{ id: 10, nombre: 'Ciencias', tipo: 'personalizado', activo: 1 }]];
      }
      if (sql.includes('FROM usuarios u')) {
        return [[{ id: 3, email: 'estudiante@tumo.uy', rol: 'estudiante', estado: 'dado_de_baja' }]];
      }
      if (sql.includes('FROM grupo_integrantes')) return [membresias];
      throw new Error(`Consulta inesperada: ${sql}`);
    });
  }

  const registros = [{
    grupoId: 10,
    nombreGrupo: 'Ciencias',
    usuarioId: 3,
    email: 'estudiante@tumo.uy',
  }];

  test('elimina solo la pertenencia y admite usuarios inactivos', async () => {
    prepararEstado([
      { grupo_id: 10, usuario_id: 2, es_responsable: 1 },
      { grupo_id: 10, usuario_id: 3, es_responsable: 0 },
    ]);

    const resultado = await grupoRepository.desvincularIntegrantes({ registros });

    expect(resultado).toEqual({ integrantesDesvinculados: 1, integrantesYaDesvinculados: 0 });
    expect(conexion.execute).toHaveBeenCalledWith(
      'DELETE FROM grupo_integrantes WHERE grupo_id = ? AND usuario_id = ?',
      [10, 3],
    );
    expect(conexion.commit).toHaveBeenCalledTimes(1);
    expect(conexion.rollback).not.toHaveBeenCalled();
  });

  test('revierte la operación si se intenta quitar al último responsable', async () => {
    prepararEstado([{ grupo_id: 10, usuario_id: 3, es_responsable: 1 }]);

    const resultado = await grupoRepository.desvincularIntegrantes({ registros });

    expect(resultado.conflicto).toContain('sin un responsable');
    expect(conexion.execute).not.toHaveBeenCalled();
    expect(conexion.rollback).toHaveBeenCalledTimes(1);
    expect(conexion.commit).not.toHaveBeenCalled();
  });
});

describe('grupoRepository.trasladarIntegrantes', () => {
  let conexion;

  beforeEach(() => {
    conexion = {
      beginTransaction: jest.fn().mockResolvedValue(undefined),
      query: jest.fn(),
      execute: jest.fn().mockImplementation(async (sql) => [
        { affectedRows: sql.startsWith('DELETE') ? 1 : 1 },
      ]),
      commit: jest.fn().mockResolvedValue(undefined),
      rollback: jest.fn().mockResolvedValue(undefined),
      release: jest.fn(),
    };
    pool.getConnection.mockResolvedValue(conexion);
  });

  test('agrega al destino y elimina del origen en la misma transacción', async () => {
    conexion.query.mockImplementation(async (sql) => {
      if (sql.includes('FROM grupos')) {
        return [[
          { id: 10, nombre: 'Ciencias', tipo: 'personalizado', activo: 1 },
          { id: 11, nombre: 'Robótica', tipo: 'personalizado', activo: 1 },
        ]];
      }
      if (sql.includes('FROM usuarios u')) {
        return [[{ id: 3, email: 'estudiante@tumo.uy', rol: 'estudiante', estado: 'activo' }]];
      }
      if (sql.includes('FROM grupo_integrantes')) {
        return [[
          { grupo_id: 10, usuario_id: 2, es_responsable: 1 },
          { grupo_id: 10, usuario_id: 3, es_responsable: 0 },
          { grupo_id: 11, usuario_id: 4, es_responsable: 1 },
        ]];
      }
      throw new Error(`Consulta inesperada: ${sql}`);
    });

    const resultado = await grupoRepository.trasladarIntegrantes({
      registros: [{
        grupoOrigenId: 10,
        grupoOrigen: 'Ciencias',
        grupoDestinoId: 11,
        grupoDestino: 'Robótica',
        usuarioId: 3,
        email: 'estudiante@tumo.uy',
        tipoDestino: 'integrante',
      }],
    });

    expect(resultado).toEqual({
      integrantesTrasladados: 1,
      integrantesAgregados: 1,
      integrantesYaEnDestino: 0,
      responsablesPromovidos: 0,
    });
    expect(conexion.execute).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('INSERT INTO grupo_integrantes'),
      [11, 3, 0],
    );
    expect(conexion.execute).toHaveBeenNthCalledWith(
      2,
      'DELETE FROM grupo_integrantes WHERE grupo_id = ? AND usuario_id = ?',
      [10, 3],
    );
    expect(conexion.commit).toHaveBeenCalledTimes(1);
    expect(conexion.rollback).not.toHaveBeenCalled();
  });
});
