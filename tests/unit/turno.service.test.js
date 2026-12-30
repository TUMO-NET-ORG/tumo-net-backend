jest.mock('../../src/server/v1/repositories/turno.repository');
jest.mock('../../src/server/v1/repositories/grupo.repository');

const turnoRepository = require('../../src/server/v1/repositories/turno.repository');
const grupoRepository = require('../../src/server/v1/repositories/grupo.repository');
const {
  listarTurnos,
  crearTurno,
  editarTurno,
  eliminarTurno,
} = require('../../src/server/v1/services/turno.service');

const TURNO = { id: 1, referencia: 'G1', nombre: 'Martes y jueves de 17 a 19' };

describe('listarTurnos (CU18)', () => {
  test('devuelve los turnos del repositorio', async () => {
    turnoRepository.listar.mockResolvedValue([TURNO]);

    await expect(listarTurnos()).resolves.toEqual([TURNO]);
  });
});

describe('crearTurno (CU18)', () => {
  test('crea el turno guardando quién lo creó y lo devuelve', async () => {
    turnoRepository.crear.mockResolvedValue(1);
    turnoRepository.buscarPorId.mockResolvedValue(TURNO);

    const turno = await crearTurno({ referencia: 'G1', nombre: 'Martes y jueves de 17 a 19' }, 7);

    expect(turnoRepository.crear).toHaveBeenCalledWith({
      referencia: 'G1',
      nombre: 'Martes y jueves de 17 a 19',
      creadoPor: 7,
    });
    expect(turnoRepository.buscarPorId).toHaveBeenCalledWith(1);
    expect(turno).toEqual(TURNO);
  });

  test('con una referencia repetida responde 409 TURNO_YA_EXISTE', async () => {
    const error = new Error("Duplicate entry 'G1' for key 'turnos.uk_turno_referencia'");
    error.code = 'ER_DUP_ENTRY';
    turnoRepository.crear.mockRejectedValue(error);

    await expect(crearTurno({ referencia: 'G1', nombre: 'Otro' }, 7)).rejects.toMatchObject({
      statusCode: 409,
      code: 'TURNO_YA_EXISTE',
    });
  });

  test('si ya hay un grupo con el nombre del grupo del turno responde 409 GRUPO_YA_EXISTE', async () => {
    const error = new Error("Duplicate entry 'Turno G1 - Otro' for key 'grupos.uk_grupo_nombre'");
    error.code = 'ER_DUP_ENTRY';
    turnoRepository.crear.mockRejectedValue(error);
    turnoRepository.nombreGrupoDeTurno.mockReturnValue('Turno G1 - Otro');

    await expect(crearTurno({ referencia: 'G1', nombre: 'Otro' }, 7)).rejects.toMatchObject({
      statusCode: 409,
      code: 'GRUPO_YA_EXISTE',
    });
  });

  test('propaga los errores inesperados de la base', async () => {
    turnoRepository.crear.mockRejectedValue(new Error('conexión perdida'));

    await expect(crearTurno({ referencia: 'G1', nombre: 'Otro' }, 7)).rejects.toThrow('conexión perdida');
  });
});

describe('editarTurno (CU18, solo superadmin)', () => {
  beforeEach(() => {
    turnoRepository.buscarPorId.mockResolvedValue({ ...TURNO, grupoId: 20 });
    turnoRepository.nombreGrupoDeTurno.mockImplementation(({ referencia, nombre }) => `Turno ${referencia} - ${nombre}`);
    grupoRepository.buscarIntegrantes.mockResolvedValue([]);
    grupoRepository.buscarUsuariosConRol.mockResolvedValue([
      { id: 2, rol: 'tutor', estado: 'activo' },
      { id: 6, rol: 'staff', estado: 'activo' },
      { id: 3, rol: 'estudiante', estado: 'activo' },
    ]);
  });

  test('cambiando solo el nombre mantiene la referencia', async () => {
    await editarTurno(1, { nombre: 'Lunes de 9 a 11' });

    expect(turnoRepository.actualizar).toHaveBeenCalledWith(1, { referencia: 'G1', nombre: 'Lunes de 9 a 11' });
    expect(grupoRepository.actualizarResponsablesDeTurno).not.toHaveBeenCalled();
  });

  test('sin cambios de referencia ni nombre no actualiza el turno', async () => {
    await editarTurno(1, { referencia: 'G1', responsables: [2, 6] });

    expect(turnoRepository.actualizar).not.toHaveBeenCalled();
    expect(grupoRepository.actualizarResponsablesDeTurno).toHaveBeenCalledWith(20, [6]);
  });

  test('con un responsable inválido no guarda nada (ni el nombre)', async () => {
    await expect(editarTurno(1, { nombre: 'Otro nombre', responsables: [3] })).rejects.toMatchObject({
      statusCode: 400,
      code: 'RESPONSABLE_INVALIDO',
    });
    expect(turnoRepository.actualizar).not.toHaveBeenCalled();
    expect(grupoRepository.actualizarResponsablesDeTurno).not.toHaveBeenCalled();
  });

  test('si el nombre del grupo ya existe responde 409 GRUPO_YA_EXISTE', async () => {
    const error = new Error("Duplicate entry for key 'grupos.uk_grupo_nombre'");
    error.code = 'ER_DUP_ENTRY';
    turnoRepository.actualizar.mockRejectedValue(error);

    await expect(editarTurno(1, { nombre: 'Otro nombre' })).rejects.toMatchObject({
      statusCode: 409,
      code: 'GRUPO_YA_EXISTE',
    });
  });

  test('si el turno no existe responde 404', async () => {
    turnoRepository.buscarPorId.mockResolvedValue(undefined);

    await expect(editarTurno(99, { nombre: 'Otro nombre' })).rejects.toMatchObject({
      statusCode: 404,
      code: 'TURNO_NO_ENCONTRADO',
    });
  });
});

describe('eliminarTurno (CU18, solo superadmin)', () => {
  test('sin estudiantes lo da de baja', async () => {
    turnoRepository.darDeBaja.mockResolvedValue({ ok: true });

    await expect(eliminarTurno(1)).resolves.toBeUndefined();
  });

  test('con estudiantes responde 409 TURNO_CON_ESTUDIANTES', async () => {
    turnoRepository.darDeBaja.mockResolvedValue({ integrantes: 2 });

    await expect(eliminarTurno(1)).rejects.toMatchObject({
      statusCode: 409,
      code: 'TURNO_CON_ESTUDIANTES',
      extra: { integrantes: 2 },
    });
  });
});
