// Pruebas de integración de CU04: palabras inapropiadas.
// Recorren ruta, middlewares, validador, controlador y servicio reales;
// solo se reemplazan los repositorios (base de datos).
jest.mock('../../src/server/v1/repositories/auth.repository');
jest.mock('../../src/server/v1/repositories/palabraInapropiada.repository');
jest.mock('../../src/server/v1/repositories/publicacion.repository');

const request = require('supertest');
const jwt = require('jsonwebtoken');
const ExcelJS = require('exceljs');
const app = require('../../src/app');
const authRepository = require('../../src/server/v1/repositories/auth.repository');
const palabraRepository = require('../../src/server/v1/repositories/palabraInapropiada.repository');
const publicacionRepository = require('../../src/server/v1/repositories/publicacion.repository');

const URL = '/api/v1/palabras-inapropiadas';
const PALABRA = { id: 7, palabra: 'tonto', fecha_creacion: '2026-11-26T10:00:00.000Z', fecha_modificacion: null };
const ROLES_SIN_PERMISO = ['staff', 'tutor', 'estudiante'];

async function archivoXlsx(filas) {
  const workbook = new ExcelJS.Workbook();
  const hoja = workbook.addWorksheet('Palabras');
  filas.forEach((fila, indice) => {
    if (Array.isArray(fila)) {
      fila.forEach((valor, columna) => {
        hoja.getCell(indice + 1, columna + 1).value = valor;
      });
    } else {
      hoja.getCell(indice + 1, 1).value = fila;
    }
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

function sesion(rol, id = 1) {
  authRepository.buscarActivoPorId.mockResolvedValue({
    id,
    nombre: 'Admin',
    apellido: 'TUMO',
    email: 'admin@tumo.world',
    passwordVersion: 0,
    rol,
    estado: 'activo',
  });
  return jwt.sign({ sub: String(id), rol, passwordVersion: 0 }, process.env.JWT_SECRET, {
    expiresIn: '1h',
  });
}

function auth(rol) {
  return { Authorization: `Bearer ${sesion(rol)}` };
}

function errorDuplicado() {
  const err = new Error('Duplicate entry');
  err.code = 'ER_DUP_ENTRY';
  return err;
}

describe('POST /api/v1/palabras-inapropiadas/importar', () => {
  beforeEach(() => {
    palabraRepository.crearMuchas.mockResolvedValue(1);
  });

  test.each(ROLES_SIN_PERMISO)('con rol %s responde 403', async (rol) => {
    const res = await request(app)
      .post(`${URL}/importar`)
      .set(auth(rol))
      .attach('archivo', await archivoXlsx(['TONTO']), 'palabras.xlsx');
    expect(res.status).toBe(403);
    expect(palabraRepository.crearMuchas).not.toHaveBeenCalled();
  });

  test.each(['administrador', 'superadmin'])('el %s importa y normaliza las palabras', async (rol) => {
    const res = await request(app)
      .post(`${URL}/importar`)
      .set(auth(rol))
      .attach('archivo', await archivoXlsx([' TONTO ', '   ', 'Palabra Fea']), 'palabras.xlsx');
    expect(res.status).toBe(200);
    expect(res.body.importacion).toEqual({ recibidas: 2, agregadas: 1, existentes: 1 });
    expect(palabraRepository.crearMuchas).toHaveBeenCalledWith({
      palabras: ['tonto', 'palabra fea'],
      creadoPor: 1,
    });
  });

  test('rechaza archivos que no tienen extensión xlsx', async () => {
    const res = await request(app)
      .post(`${URL}/importar`)
      .set(auth('administrador'))
      .attach('archivo', Buffer.from('contenido'), 'palabras.csv');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('SOLO_XLSX');
    expect(palabraRepository.crearMuchas).not.toHaveBeenCalled();
  });

  test('rechaza un archivo con extensión xlsx que no contiene un libro válido', async () => {
    const res = await request(app)
      .post(`${URL}/importar`)
      .set(auth('administrador'))
      .attach('archivo', Buffer.from('no es un libro'), 'palabras.xlsx');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('ARCHIVO_XLSX_INVALIDO');
    expect(palabraRepository.crearMuchas).not.toHaveBeenCalled();
  });

  test('rechaza filas con más de una columna antes de guardar', async () => {
    const res = await request(app)
      .post(`${URL}/importar`)
      .set(auth('administrador'))
      .attach('archivo', await archivoXlsx([['tonto', 'otra']]), 'palabras.xlsx');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('ARCHIVO_XLSX_INVALIDO');
    expect(palabraRepository.crearMuchas).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/palabras-inapropiadas (agregar)', () => {
  beforeEach(() => {
    palabraRepository.crear.mockResolvedValue(7);
    palabraRepository.buscarPorId.mockResolvedValue(PALABRA);
  });

  test('sin token responde 401', async () => {
    const res = await request(app).post(URL).send({ palabra: 'tonto' });
    expect(res.status).toBe(401);
  });

  test.each(ROLES_SIN_PERMISO)('con rol %s responde 403', async (rol) => {
    const res = await request(app).post(URL).set(auth(rol)).send({ palabra: 'tonto' });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('SIN_PERMISO');
    expect(palabraRepository.crear).not.toHaveBeenCalled();
  });

  test.each(['administrador', 'superadmin'])('el %s la agrega (201)', async (rol) => {
    const res = await request(app).post(URL).set(auth(rol)).send({ palabra: '  TONTO ' });
    expect(res.status).toBe(201);
    expect(res.body.palabra).toEqual(PALABRA);
    // se guarda recortada y en minúsculas
    expect(palabraRepository.crear).toHaveBeenCalledWith({ palabra: 'tonto', creadoPor: 1 });
  });

  test.each([[''], ['   '], [undefined]])('una palabra vacía (%p) responde 400', async (palabra) => {
    const res = await request(app).post(URL).set(auth('administrador')).send({ palabra });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('DATOS_INVALIDOS');
    expect(res.body.detalles[0].campo).toBe('palabra');
    expect(palabraRepository.crear).not.toHaveBeenCalled();
  });

  test('deja un solo espacio entre las palabras de una frase', async () => {
    const res = await request(app).post(URL).set(auth('administrador')).send({ palabra: ' Palabra \t  Fea ' });
    expect(res.status).toBe(201);
    expect(palabraRepository.crear).toHaveBeenCalledWith({ palabra: 'palabra fea', creadoPor: 1 });
  });

  test('una palabra de más de 100 caracteres responde 400', async () => {
    const res = await request(app).post(URL).set(auth('administrador')).send({ palabra: 'a'.repeat(101) });
    expect(res.status).toBe(400);
  });

  test('una palabra repetida responde 409', async () => {
    palabraRepository.crear.mockRejectedValue(errorDuplicado());
    const res = await request(app).post(URL).set(auth('administrador')).send({ palabra: 'tonto' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('PALABRA_YA_EXISTE');
    expect(res.body.mensaje).toBe('La palabra ya está en la lista');
  });
});

describe('GET /api/v1/palabras-inapropiadas (listar)', () => {
  beforeEach(() => {
    palabraRepository.listar.mockResolvedValue({ palabras: [PALABRA], total: 1 });
  });

  test('sin token responde 401', async () => {
    const res = await request(app).get(URL);
    expect(res.status).toBe(401);
  });

  test.each(ROLES_SIN_PERMISO)('con rol %s responde 403', async (rol) => {
    const res = await request(app).get(URL).set(auth(rol));
    expect(res.status).toBe(403);
  });

  test('el administrador ve la lista paginada', async () => {
    const res = await request(app).get(URL).set(auth('administrador'));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      palabras: [PALABRA],
      paginacion: { pagina: 1, limite: 20, total: 1, totalPaginas: 1 },
    });
  });

  test('puede buscar una palabra', async () => {
    const res = await request(app).get(`${URL}?buscar=ton&pagina=2&limite=5`).set(auth('administrador'));
    expect(res.status).toBe(200);
    expect(palabraRepository.listar).toHaveBeenCalledWith({ buscar: 'ton', limite: 5, offset: 5 });
  });

  test('una página inválida responde 400', async () => {
    const res = await request(app).get(`${URL}?pagina=0`).set(auth('administrador'));
    expect(res.status).toBe(400);
  });
});

describe('GET /api/v1/palabras-inapropiadas/:id', () => {
  test('devuelve la palabra', async () => {
    palabraRepository.buscarPorId.mockResolvedValue(PALABRA);
    const res = await request(app).get(`${URL}/7`).set(auth('administrador'));
    expect(res.status).toBe(200);
    expect(res.body.palabra).toEqual(PALABRA);
  });

  test('si no existe responde 404', async () => {
    palabraRepository.buscarPorId.mockResolvedValue(null);
    const res = await request(app).get(`${URL}/99`).set(auth('administrador'));
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('PALABRA_NO_ENCONTRADA');
  });
});

describe('PUT /api/v1/palabras-inapropiadas/:id (editar)', () => {
  beforeEach(() => {
    palabraRepository.buscarPorId.mockResolvedValue(PALABRA);
    palabraRepository.actualizar.mockResolvedValue(true);
  });

  test.each(ROLES_SIN_PERMISO)('con rol %s responde 403', async (rol) => {
    const res = await request(app).put(`${URL}/7`).set(auth(rol)).send({ palabra: 'tontos' });
    expect(res.status).toBe(403);
    expect(palabraRepository.actualizar).not.toHaveBeenCalled();
  });

  test('el administrador la modifica (200)', async () => {
    const res = await request(app).put(`${URL}/7`).set(auth('administrador')).send({ palabra: 'Tontos' });
    expect(res.status).toBe(200);
    expect(palabraRepository.actualizar).toHaveBeenCalledWith(7, { palabra: 'tontos' });
  });

  test('no se puede dejar vacía', async () => {
    const res = await request(app).put(`${URL}/7`).set(auth('administrador')).send({ palabra: '' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('DATOS_INVALIDOS');
  });

  test('no se puede dejar repetida', async () => {
    palabraRepository.actualizar.mockRejectedValue(errorDuplicado());
    const res = await request(app).put(`${URL}/7`).set(auth('administrador')).send({ palabra: 'feo' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('PALABRA_YA_EXISTE');
  });

  test('si no existe responde 404', async () => {
    palabraRepository.buscarPorId.mockResolvedValue(null);
    const res = await request(app).put(`${URL}/99`).set(auth('administrador')).send({ palabra: 'feo' });
    expect(res.status).toBe(404);
  });

  test('un id inválido responde 400', async () => {
    const res = await request(app).put(`${URL}/abc`).set(auth('administrador')).send({ palabra: 'feo' });
    expect(res.status).toBe(400);
  });
});

describe('DELETE /api/v1/palabras-inapropiadas/:id (eliminar)', () => {
  test.each(ROLES_SIN_PERMISO)('con rol %s responde 403', async (rol) => {
    const res = await request(app).delete(`${URL}/7`).set(auth(rol));
    expect(res.status).toBe(403);
    expect(palabraRepository.eliminar).not.toHaveBeenCalled();
  });

  test('el administrador la elimina (204)', async () => {
    palabraRepository.eliminar.mockResolvedValue(true);
    const res = await request(app).delete(`${URL}/7`).set(auth('administrador'));
    expect(res.status).toBe(204);
    expect(palabraRepository.eliminar).toHaveBeenCalledWith(7);
  });

  test('si no existe responde 404', async () => {
    palabraRepository.eliminar.mockResolvedValue(false);
    const res = await request(app).delete(`${URL}/99`).set(auth('administrador'));
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('PALABRA_NO_ENCONTRADA');
  });
});

describe('POST /api/v1/palabras-inapropiadas/verificar', () => {
  beforeEach(() => {
    palabraRepository.listarTodas.mockResolvedValue(['tonto', 'feo']);
  });

  test('sin token responde 401', async () => {
    const res = await request(app).post(`${URL}/verificar`).send({ texto: 'tonto' });
    expect(res.status).toBe(401);
  });

  test('cualquier usuario autenticado puede verificar su texto', async () => {
    const res = await request(app).post(`${URL}/verificar`).set(auth('estudiante')).send({ texto: 'Qué Tonto' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ palabrasDetectadas: ['tonto'] });
  });

  test('un texto limpio no devuelve palabras', async () => {
    const res = await request(app).post(`${URL}/verificar`).set(auth('estudiante')).send({ texto: 'Hola' });
    expect(res.body).toEqual({ palabrasDetectadas: [] });
  });

  test('sin texto responde 400', async () => {
    const res = await request(app).post(`${URL}/verificar`).set(auth('estudiante')).send({});
    expect(res.status).toBe(400);
  });
});

describe('POST /api/v1/publicaciones con palabras inapropiadas', () => {
  beforeEach(() => {
    palabraRepository.listarTodas.mockResolvedValue(['tonto']);
    publicacionRepository.buscarDisciplina.mockResolvedValue({ id: 1 });
    publicacionRepository.crear.mockResolvedValue(30);
    publicacionRepository.buscarPorId.mockResolvedValue({ id: 30 });
  });

  test('se rechaza con 400 y la lista de palabras encontradas', async () => {
    const res = await request(app)
      .post('/api/v1/publicaciones')
      .set(auth('estudiante'))
      .field('texto', 'Sos un TONTO')
      .field('disciplina_id', '1');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('CONTENIDO_INAPROPIADO');
    expect(res.body.palabras).toEqual(['tonto']);
    expect(publicacionRepository.crear).not.toHaveBeenCalled();
  });

  test('al editar una publicación propia agregando una palabra inapropiada responde 400', async () => {
    // auth() inicia sesión con el usuario 1, que es el dueño de la publicación
    publicacionRepository.verificarAccesoPublicacion.mockResolvedValue({ puede_ver: 1 });
    publicacionRepository.buscarParaGestionar.mockResolvedValue({
      usuario_id: 1,
      activo: 1,
      imagenes: [],
    });

    const res = await request(app)
      .put('/api/v1/publicaciones/42')
      .set(auth('estudiante'))
      .field('texto', 'Ahora dice tonto')
      .field('disciplina_id', '1');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('CONTENIDO_INAPROPIADO');
    expect(res.body.palabras).toEqual(['tonto']);
    expect(publicacionRepository.editar).not.toHaveBeenCalled();
  });

  test('sin palabras inapropiadas se crea (201)', async () => {
    const res = await request(app)
      .post('/api/v1/publicaciones')
      .set(auth('estudiante'))
      .field('texto', 'Hoy aprendimos robótica')
      .field('disciplina_id', '1');

    expect(res.status).toBe(201);
    expect(publicacionRepository.crear).toHaveBeenCalled();
  });
});
