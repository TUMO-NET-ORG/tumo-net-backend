jest.mock('../../src/server/v1/repositories/turno.repository');

const turnoRepository = require('../../src/server/v1/repositories/turno.repository');
const { listarTurnos, crearTurno } = require('../../src/server/v1/services/turno.service');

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
