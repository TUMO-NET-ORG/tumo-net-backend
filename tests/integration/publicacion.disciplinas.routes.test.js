jest.mock('../../src/server/v1/repositories/publicacion.repository');

const request = require('supertest');
const app = require('../../src/app');
const publicacionRepository = require('../../src/server/v1/repositories/publicacion.repository');

describe('GET /api/v1/publicaciones/disciplinas', () => {
  test('devuelve las disciplinas configuradas sin requerir autenticación', async () => {
    const disciplinas = [
      { id: 1, codigo: 'programacion', nombre: 'Programación' },
      { id: 2, codigo: 'musica', nombre: 'Música' },
    ];
    publicacionRepository.listarDisciplinas.mockResolvedValue(disciplinas);

    const respuesta = await request(app).get('/api/v1/publicaciones/disciplinas');

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.disciplinas).toEqual(disciplinas);
    expect(publicacionRepository.listarDisciplinas).toHaveBeenCalledTimes(1);
  });
});
