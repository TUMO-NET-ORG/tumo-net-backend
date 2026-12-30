// Pruebas de integración de turnos (CU18): alta y listado.
// Recorren ruta, middlewares, validador, controlador y servicio reales;
// solo se reemplazan los repositorios (base de datos).
jest.mock('../../src/server/v1/repositories/auth.repository');
jest.mock('../../src/server/v1/repositories/turno.repository');
jest.mock('../../src/server/v1/repositories/grupo.repository');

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

  test.each(['estudiante', 'tutor', 'lider_taller', 'staff', 'administrador'])('con rol %s responde 403', async (rol) => {
    const res = await request(app)
      .post(URL)
      .set('Authorization', `Bearer ${sesion(rol)}`)
      .send({ referencia: 'G1', nombre: 'Martes y jueves de 17 a 19' });

    expect(res.status).toBe(403);
    expect(turnoRepository.crear).not.toHaveBeenCalled();
  });

  test.each(['superadmin'])('con rol %s crea el turno y responde 201', async (rol) => {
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
      .set('Authorization', `Bearer ${sesion('superadmin')}`)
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
      .set('Authorization', `Bearer ${sesion('superadmin')}`)
      .send({ referencia: 'G1', nombre: 'Martes y jueves de 17 a 19' });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('TURNO_YA_EXISTE');
  });
});

describe('edición y baja de turnos (solo superadmin)', () => {
  const grupoRepository = require('../../src/server/v1/repositories/grupo.repository');
  const TURNO_CON_GRUPO = { ...TURNO, grupoId: 20 };

  beforeEach(() => {
    turnoRepository.buscarPorId.mockResolvedValue(TURNO_CON_GRUPO);
    turnoRepository.nombreGrupoDeTurno.mockImplementation(({ referencia, nombre }) => `Turno ${referencia} - ${nombre}`);
    grupoRepository.buscarIntegrantes.mockResolvedValue([
      { id: 2, nombre: 'Ana', apellido: 'Tutor', rol: 'tutor', es_responsable: 1 },
      { id: 6, nombre: 'Sol', apellido: 'Staff', rol: 'staff', es_responsable: 1 },
      { id: 3, nombre: 'Beto', apellido: 'Est', rol: 'estudiante', es_responsable: 0 },
    ]);
    grupoRepository.buscarUsuariosConRol.mockResolvedValue([
      { id: 2, rol: 'tutor', estado: 'activo' },
      { id: 6, rol: 'staff', estado: 'activo' },
    ]);
    grupoRepository.actualizarResponsablesDeTurno.mockResolvedValue(true);
  });

  test.each(['administrador', 'tutor'])('con rol %s no puede ver, editar ni eliminar: 403', async (rol) => {
    const token = `Bearer ${sesion(rol)}`;
    expect((await request(app).get(`${URL}/1`).set('Authorization', token)).status).toBe(403);
    expect((await request(app).patch(`${URL}/1`).set('Authorization', token).send({ nombre: 'Otro nombre' })).status).toBe(403);
    expect((await request(app).delete(`${URL}/1`).set('Authorization', token)).status).toBe(403);
    expect(turnoRepository.actualizar).not.toHaveBeenCalled();
    expect(turnoRepository.darDeBaja).not.toHaveBeenCalled();
  });

  test('GET /:id devuelve el turno con sus responsables (automáticos marcados)', async () => {
    const res = await request(app).get(`${URL}/1`).set('Authorization', `Bearer ${sesion('superadmin')}`);

    expect(res.status).toBe(200);
    expect(res.body.turno.responsables).toEqual([
      { id: 2, nombre: 'Ana', apellido: 'Tutor', rol: 'tutor', automatico: true },
      { id: 6, nombre: 'Sol', apellido: 'Staff', rol: 'staff', automatico: false },
    ]);
  });

  test('PATCH /:id cambia referencia, nombre y responsables extra', async () => {
    const res = await request(app)
      .patch(`${URL}/1`)
      .set('Authorization', `Bearer ${sesion('superadmin')}`)
      .send({ referencia: ' G9 ', nombre: 'Lunes de 9 a 11', responsables: [2, 6] });

    expect(res.status).toBe(200);
    expect(turnoRepository.actualizar).toHaveBeenCalledWith(1, { referencia: 'G9', nombre: 'Lunes de 9 a 11' });
    expect(grupoRepository.actualizarResponsablesDeTurno).toHaveBeenCalledWith(20, [6]);
  });

  test('PATCH /:id sin datos responde 400', async () => {
    const res = await request(app).patch(`${URL}/1`).set('Authorization', `Bearer ${sesion('superadmin')}`).send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('DATOS_INVALIDOS');
  });

  test('PATCH /:id con una referencia de otro turno responde 409 TURNO_YA_EXISTE', async () => {
    const error = new Error("Duplicate entry 'G2' for key 'turnos.uk_turno_referencia'");
    error.code = 'ER_DUP_ENTRY';
    turnoRepository.actualizar.mockRejectedValue(error);

    const res = await request(app).patch(`${URL}/1`).set('Authorization', `Bearer ${sesion('superadmin')}`).send({ referencia: 'G2' });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('TURNO_YA_EXISTE');
  });

  test('DELETE /:id sin estudiantes da de baja el turno y responde 204', async () => {
    turnoRepository.darDeBaja.mockResolvedValue({ ok: true });

    const res = await request(app).delete(`${URL}/1`).set('Authorization', `Bearer ${sesion('superadmin')}`);

    expect(res.status).toBe(204);
    expect(turnoRepository.darDeBaja).toHaveBeenCalledWith(1);
  });

  test('DELETE /:id con estudiantes responde 409 TURNO_CON_ESTUDIANTES', async () => {
    turnoRepository.darDeBaja.mockResolvedValue({ integrantes: 3 });

    const res = await request(app).delete(`${URL}/1`).set('Authorization', `Bearer ${sesion('superadmin')}`);

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: 'TURNO_CON_ESTUDIANTES', integrantes: 3 });
  });

  test('DELETE /:id de un turno que no existe responde 404', async () => {
    turnoRepository.darDeBaja.mockResolvedValue(null);

    const res = await request(app).delete(`${URL}/99`).set('Authorization', `Bearer ${sesion('superadmin')}`);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('TURNO_NO_ENCONTRADO');
  });
});
