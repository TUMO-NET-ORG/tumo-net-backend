// Exportación de usuarios a CSV. Va en un archivo aparte para que el contador del
// límite por hora empiece en cero.
jest.mock('../../src/server/v1/repositories/auth.repository');
jest.mock('../../src/server/v1/repositories/usuario.repository');
jest.mock('../../src/server/v1/repositories/turno.repository');

const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../../src/app');
const authRepository = require('../../src/server/v1/repositories/auth.repository');
const usuarioRepository = require('../../src/server/v1/repositories/usuario.repository');
const turnoRepository = require('../../src/server/v1/repositories/turno.repository');

const URL = '/api/v1/usuarios/exportar';

function exportar(rol, id, query = {}) {
  authRepository.buscarActivoPorId.mockResolvedValue({ id, passwordVersion: 0, rol, estado: 'activo' });
  const token = jwt.sign({ sub: String(id), rol, passwordVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
  return request(app).get(URL).query(query).set('Authorization', `Bearer ${token}`);
}

beforeEach(() => {
  usuarioRepository.listarParaExportar.mockResolvedValue([
    { id: 15, nombre: 'Lucía', apellido: 'Gómez', email: 'lucia@tumo.world', rol: 'Estudiante', estado: 'Activo', fechaAlta: '01/12/2026' },
  ]);
  turnoRepository.referenciasPorUsuario.mockResolvedValue({ 15: ['G1'] });
});

describe('GET /api/v1/usuarios/exportar', () => {
  test('sin token responde 401', async () => {
    expect((await request(app).get(URL)).status).toBe(401);
  });

  test.each(['staff', 'tutor', 'lider_taller', 'estudiante'])('con rol %s responde 403', async (rol) => {
    expect((await exportar(rol, 1)).status).toBe(403);
    expect(usuarioRepository.listarParaExportar).not.toHaveBeenCalled();
  });

  test.each(['administrador', 'superadmin'])('con rol %s descarga el CSV, sin caché', async (rol) => {
    const res = await exportar(rol, 2);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toContain('attachment');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.text.replace('﻿', '')).toBe(
      '"Nombre";"Apellido";"Email";"Rol";"Turno";"Estado";"Fecha de alta"\r\n'
      + '"Lucía";"Gómez";"lucia@tumo.world";"Estudiante";"G1";"Activo";"01/12/2026"\r\n',
    );
  });

  test('aplica los filtros del listado', async () => {
    await exportar('administrador', 3, { busqueda: 'lucia', rol: 'estudiante', estado: 'activo', turnos: '1,2' });

    expect(usuarioRepository.listarParaExportar).toHaveBeenCalledWith({
      busqueda: 'lucia', rol: 'estudiante', estado: 'activo', turnos: [1, 2],
    });
  });

  test('con un filtro inválido responde 400', async () => {
    expect((await exportar('administrador', 4, { turnos: 'abc' })).status).toBe(400);
  });

  test('permite 10 exportaciones por hora por usuario', async () => {
    for (let i = 0; i < 10; i += 1) {
      expect((await exportar('administrador', 5)).status).toBe(200);
    }
    const res = await exportar('administrador', 5);
    expect(res.status).toBe(429);
    expect(res.body.error).toBe('DEMASIADAS_SOLICITUDES');
    // El límite es por usuario: otro administrador puede seguir exportando.
    expect((await exportar('administrador', 6)).status).toBe(200);
  });
});
