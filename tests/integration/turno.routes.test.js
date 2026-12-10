// Pruebas de integración de turnos (CU18): alta y listado.
// Recorren ruta, middlewares, validador, controlador y servicio reales;
// solo se reemplazan los repositorios (base de datos).
jest.mock('../../src/server/v1/repositories/auth.repository');
jest.mock('../../src/server/v1/repositories/turno.repository');

const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../../src/app');
const authRepository = require('../../src/server/v1/repositories/auth.repository');
const turnoRepository = require('../../src/server/v1/repositories/turno.repository');

const URL = '/api/v1/turnos';
const TURNO = { id: 1, referencia: 'G1', nombre: 'Martes y jueves de 17 a 19' };

function sesion(rol, id = 1) {
  authRepository.buscarActivoPorId.mockResolvedValue({
    id,
    nombre: 'Prueba',
    apellido: 'TUMO',
    email: 'prueba@tumo.world',
    passwordVersion: 0,
    rol,
    estado: 'activo',
  });

  return jwt.sign({ sub: String(id), rol, passwordVersion: 0 }, process.env.JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('GET /api/v1/turnos', () => {
  beforeEach(() => {
    turnoRepository.listar.mockResolvedValue([TURNO]);
  });

  test('es público: sin token también devuelve los turnos (los usa el registro)', async () => {
    const res = await request(app).get(URL);

    expect(res.status).toBe(200);
    expect(res.body.turnos).toEqual([TURNO]);
  });

  test.each(['estudiante', 'tutor', 'administrador'])('con rol %s devuelve los turnos', async (rol) => {
    const res = await request(app).get(URL).set('Authorization', `Bearer ${sesion(rol)}`);

    expect(res.status).toBe(200);
    expect(res.body.turnos).toEqual([TURNO]);
  });
});

describe('POST /api/v1/turnos', () => {
  beforeEach(() => {
    turnoRepository.crear.mockResolvedValue(1);
    turnoRepository.buscarPorId.mockResolvedValue(TURNO);
  });

  test('sin token responde 401', async () => {
    const res = await request(app).post(URL).send({ referencia: 'G1', nombre: 'Martes y jueves de 17 a 19' });

    expect(res.status).toBe(401);
    expect(turnoRepository.crear).not.toHaveBeenCalled();
  });

  test.each(['estudiante', 'tutor', 'lider_taller', 'staff'])('con rol %s responde 403', async (rol) => {
    const res = await request(app)
      .post(URL)
      .set('Authorization', `Bearer ${sesion(rol)}`)
      .send({ referencia: 'G1', nombre: 'Martes y jueves de 17 a 19' });

    expect(res.status).toBe(403);
    expect(turnoRepository.crear).not.toHaveBeenCalled();
  });

  test.each(['superadmin', 'administrador'])('con rol %s crea el turno y responde 201', async (rol) => {
    const res = await request(app)
      .post(URL)
      .set('Authorization', `Bearer ${sesion(rol, 9)}`)
      .send({ referencia: '  G1 ', nombre: 'Martes y jueves de 17 a 19' });

    expect(res.status).toBe(201);
    expect(res.body.turno).toEqual(TURNO);
    expect(turnoRepository.crear).toHaveBeenCalledWith({
      referencia: 'G1',
      nombre: 'Martes y jueves de 17 a 19',
      creadoPor: 9,
    });
  });

  test('con datos faltantes o inválidos responde 400 con el detalle', async () => {
    const res = await request(app)
      .post(URL)
      .set('Authorization', `Bearer ${sesion('administrador')}`)
      .send({ referencia: '', nombre: 'ab' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('DATOS_INVALIDOS');
    expect(res.body.detalles.map((d) => d.campo)).toEqual(
      expect.arrayContaining(['referencia', 'nombre']),
    );
    expect(turnoRepository.crear).not.toHaveBeenCalled();
  });

  test('con una referencia repetida responde 409 TURNO_YA_EXISTE', async () => {
    const error = new Error('Duplicate entry');
    error.code = 'ER_DUP_ENTRY';
    turnoRepository.crear.mockRejectedValue(error);

    const res = await request(app)
      .post(URL)
      .set('Authorization', `Bearer ${sesion('administrador')}`)
      .send({ referencia: 'G1', nombre: 'Martes y jueves de 17 a 19' });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('TURNO_YA_EXISTE');
  });
});
