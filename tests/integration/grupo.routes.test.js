// Pruebas de integración de los grupos: listar, ver, crear, editar y borrar.
// Recorren ruta, middlewares, validador, controlador y servicio reales;
// solo se reemplazan los repositorios (base de datos).
jest.mock('../../src/server/v1/repositories/auth.repository');
jest.mock('../../src/server/v1/repositories/grupo.repository');

const request = require('supertest');
const jwt = require('jsonwebtoken');
const ExcelJS = require('exceljs');
const app = require('../../src/app');
const authRepository = require('../../src/server/v1/repositories/auth.repository');
const grupoRepository = require('../../src/server/v1/repositories/grupo.repository');

const URL = '/api/v1/grupos';

const USUARIOS = [
  { id: 2, rol: 'tutor', estado: 'activo' },
  { id: 3, rol: 'estudiante', estado: 'activo' },
  { id: 4, rol: 'estudiante', estado: 'dado_de_baja' },
];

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

function cuerpo(cambios = {}) {
  return {
    nombre: 'Taller de robótica',
    descripcion: 'Turno mañana',
    responsables: [2],
    integrantes: [3],
    ...cambios,
  };
}

function crearGrupoComo(rol, datos = cuerpo()) {
  return request(app).post(URL).set('Authorization', `Bearer ${sesion(rol)}`).send(datos);
}

async function archivoGrupos({ grupos, integrantes }) {
  const workbook = new ExcelJS.Workbook();
  const hojaGrupos = workbook.addWorksheet('Grupos');
  hojaGrupos.addRow(['nombre', 'descripcion']);
  grupos.forEach((grupo) => hojaGrupos.addRow(grupo));
  const hojaIntegrantes = workbook.addWorksheet('Integrantes');
  hojaIntegrantes.addRow(['nombre_grupo', 'email', 'tipo']);
  integrantes.forEach((integrante) => hojaIntegrantes.addRow(integrante));
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

async function archivoDesvincular(integrantes) {
  const workbook = new ExcelJS.Workbook();
  const hoja = workbook.addWorksheet('Integrantes');
  hoja.addRow(['nombre_grupo', 'email']);
  integrantes.forEach((integrante) => hoja.addRow(integrante));
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

async function archivoTraslados(traslados) {
  const workbook = new ExcelJS.Workbook();
  const hoja = workbook.addWorksheet('Traslados');
  hoja.addRow(['grupo_origen', 'grupo_destino', 'email', 'tipo_destino']);
  traslados.forEach((traslado) => hoja.addRow(traslado));
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

describe('POST /api/v1/grupos', () => {
  beforeEach(() => {
    grupoRepository.buscarUsuariosConRol.mockImplementation(async (ids) =>
      USUARIOS.filter((u) => ids.includes(u.id)),
    );
    grupoRepository.crear.mockResolvedValue(10);
  });

  test('sin token responde 401', async () => {
    const res = await request(app).post(URL).send(cuerpo());

    expect(res.status).toBe(401);
    expect(grupoRepository.crear).not.toHaveBeenCalled();
  });

  test('con rol estudiante responde 403', async () => {
    const res = await crearGrupoComo('estudiante');

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('SIN_PERMISO');
    expect(grupoRepository.crear).not.toHaveBeenCalled();
  });

  test.each(['administrador', 'staff', 'tutor'])('con rol %s crea el grupo y responde 201', async (rol) => {
    const res = await crearGrupoComo(rol);

    expect(res.status).toBe(201);
    expect(res.body.grupo).toEqual({
      id: 10,
      nombre: 'Taller de robótica',
      descripcion: 'Turno mañana',
      responsables: [2],
      integrantes: [3],
    });
    // El creador queda registrado aunque no sea responsable del grupo
    expect(grupoRepository.crear).toHaveBeenCalledWith(
      expect.objectContaining({ creadoPor: 1, responsables: [2] }),
    );
  });

  test('sin descripción ni integrantes crea el grupo igual', async () => {
    const res = await crearGrupoComo('administrador', {
      nombre: 'Grupo nuevo',
      responsables: [2],
    });

    expect(res.status).toBe(201);
    expect(res.body.grupo).toMatchObject({ descripcion: null, integrantes: [] });
  });

  test('ignora campos que no están en el esquema', async () => {
    const res = await crearGrupoComo('administrador', cuerpo({ creadoPor: 99, id: 500 }));

    expect(res.status).toBe(201);
    expect(grupoRepository.crear).toHaveBeenCalledWith(expect.objectContaining({ creadoPor: 1 }));
  });

  test('con datos faltantes o inválidos responde 400 con el detalle', async () => {
    const res = await crearGrupoComo('administrador', { nombre: 'ab', integrantes: [3, 3] });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('DATOS_INVALIDOS');
    const campos = res.body.detalles.map((d) => d.campo);
    // Al crear, responsables es opcional: si no viene, el responsable es quien crea el grupo.
    expect(campos).toContain('nombre');
    expect(campos).not.toContain('responsables');
    expect(campos.some((c) => c.startsWith('integrantes'))).toBe(true);
    expect(grupoRepository.crear).not.toHaveBeenCalled();
  });

  test('sin la lista de responsables, el responsable es quien crea el grupo', async () => {
    grupoRepository.buscarUsuariosConRol.mockImplementation(async (ids) =>
      [{ id: 1, rol: 'administrador', estado: 'activo' }, ...USUARIOS].filter((u) => ids.includes(u.id)),
    );

    const res = await crearGrupoComo('administrador', cuerpo({ responsables: undefined }));

    expect(res.status).toBe(201);
    expect(grupoRepository.crear).toHaveBeenCalledWith(
      expect.objectContaining({ responsables: [1], creadoPor: 1 }),
    );
  });

  test('sin responsables responde 400', async () => {
    const res = await crearGrupoComo('administrador', cuerpo({ responsables: [] }));

    expect(res.status).toBe(400);
    expect(res.body.detalles[0].mensaje).toBe('El grupo necesita al menos un responsable');
  });

  test('con un usuario dado de baja responde 400', async () => {
    const res = await crearGrupoComo('administrador', cuerpo({ integrantes: [3, 4] }));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('USUARIOS_DADOS_DE_BAJA');
    expect(grupoRepository.crear).not.toHaveBeenCalled();
  });

  test('con un usuario inexistente responde 400', async () => {
    const res = await crearGrupoComo('administrador', cuerpo({ integrantes: [99] }));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('USUARIOS_INEXISTENTES');
  });

  test('con un estudiante como responsable responde 400', async () => {
    const res = await crearGrupoComo('administrador', cuerpo({ responsables: [3], integrantes: [] }));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('RESPONSABLE_ROL_INVALIDO');
  });

  test('con un usuario en las dos listas lo deja solo como responsable', async () => {
    const res = await crearGrupoComo('administrador', cuerpo({ integrantes: [2, 3] }));

    expect(res.status).toBe(201);
    expect(grupoRepository.crear).toHaveBeenCalledWith(
      expect.objectContaining({ responsables: [2], integrantes: [3] }),
    );
  });

  test('con un nombre ya usado responde 409', async () => {
    const duplicado = new Error("Duplicate entry for key 'grupos.uk_grupo_nombre'");
    duplicado.code = 'ER_DUP_ENTRY';
    grupoRepository.crear.mockRejectedValue(duplicado);

    const res = await crearGrupoComo('administrador');

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('GRUPO_YA_EXISTE');
  });
});

describe('POST /api/v1/grupos/importar', () => {
  const archivoValido = () => archivoGrupos({
    grupos: [['Taller de robótica', 'Turno mañana']],
    integrantes: [
      ['Taller de robótica', 'tutor@tumo.uy', 'responsable'],
      ['Taller de robótica', 'estudiante@tumo.uy', 'integrante'],
    ],
  });

  beforeEach(() => {
    grupoRepository.buscarUsuariosPorEmails.mockResolvedValue([
      { id: 2, email: 'tutor@tumo.uy', rol: 'tutor', estado: 'activo' },
      { id: 3, email: 'estudiante@tumo.uy', rol: 'estudiante', estado: 'activo' },
    ]);
    grupoRepository.buscarGruposPorNombres.mockResolvedValue([]);
    grupoRepository.buscarGruposConResponsables.mockResolvedValue([]);
    grupoRepository.buscarMembresias.mockResolvedValue([]);
    grupoRepository.importarGrupos.mockResolvedValue({
      gruposNuevos: 1,
      gruposExistentes: 0,
      integrantesNuevos: 2,
      integrantesExistentes: 0,
      responsablesPromovidos: 0,
    });
  });

  test.each(['staff', 'tutor', 'estudiante'])('con rol %s responde 403', async (rol) => {
    const res = await request(app)
      .post(`${URL}/importar/previsualizar`)
      .set(como(rol))
      .attach('archivo', await archivoValido(), 'grupos.xlsx');

    expect(res.status).toBe(403);
    expect(grupoRepository.buscarUsuariosPorEmails).not.toHaveBeenCalled();
  });

  test('valida emails activos en la vista previa sin guardar cambios', async () => {
    const res = await request(app)
      .post(`${URL}/importar/previsualizar`)
      .set(como('administrador'))
      .attach('archivo', await archivoValido(), 'grupos.xlsx');

    expect(res.status).toBe(200);
    expect(res.body.preview).toEqual({
      valido: true,
      errores: [],
      resumen: {
        gruposNuevos: 1,
        gruposExistentes: 0,
        integrantesNuevos: 2,
        integrantesExistentes: 0,
        responsablesPromovidos: 0,
        asignacionesDuplicadas: 0,
      },
    });
    expect(grupoRepository.importarGrupos).not.toHaveBeenCalled();
  });

  test('informa por fila los emails inexistentes o inactivos y no permite confirmar', async () => {
    grupoRepository.buscarUsuariosPorEmails.mockResolvedValue([
      { id: 2, email: 'tutor@tumo.uy', rol: 'tutor', estado: 'activo' },
      { id: 4, email: 'baja@tumo.uy', rol: 'estudiante', estado: 'dado_de_baja' },
    ]);
    const archivo = await archivoGrupos({
      grupos: [['Taller de robótica', '']],
      integrantes: [
        ['Taller de robótica', 'tutor@tumo.uy', 'responsable'],
        ['Taller de robótica', 'desconocido@tumo.uy', 'integrante'],
        ['Taller de robótica', 'baja@tumo.uy', 'integrante'],
      ],
    });

    const res = await request(app)
      .post(`${URL}/importar/previsualizar`)
      .set(como('superadmin'))
      .attach('archivo', archivo, 'grupos.xlsx');

    expect(res.status).toBe(200);
    expect(res.body.preview.valido).toBe(false);
    expect(res.body.preview.errores).toEqual(expect.arrayContaining([
      expect.objectContaining({
        hoja: 'Integrantes',
        fila: 3,
        mensaje: expect.stringContaining('no existe'),
      }),
      expect.objectContaining({
        hoja: 'Integrantes',
        fila: 4,
        mensaje: expect.stringContaining('no está activo'),
      }),
    ]));
    expect(grupoRepository.importarGrupos).not.toHaveBeenCalled();
  });

  test('informa en español cuando una fila no tiene email', async () => {
    const archivo = await archivoGrupos({
      grupos: [['Taller de robótica', '']],
      integrantes: [
        ['Taller de robótica', 'tutor@tumo.uy', 'responsable'],
        ['Taller de robótica', '', 'integrante'],
      ],
    });

    const res = await request(app)
      .post(`${URL}/importar/previsualizar`)
      .set(como('administrador'))
      .attach('archivo', archivo, 'grupos.xlsx');

    expect(res.status).toBe(200);
    expect(res.body.preview.errores).toEqual(expect.arrayContaining([
      expect.objectContaining({
        hoja: 'Integrantes',
        fila: 3,
        mensaje: 'El email no puede estar vacío',
      }),
    ]));
    expect(grupoRepository.importarGrupos).not.toHaveBeenCalled();
  });

  test('vuelve a validar los emails al confirmar y no escribe si el usuario no está activo', async () => {
    grupoRepository.buscarUsuariosPorEmails.mockResolvedValue([
      { id: 2, email: 'tutor@tumo.uy', rol: 'tutor', estado: 'activo' },
      { id: 4, email: 'baja@tumo.uy', rol: 'estudiante', estado: 'dado_de_baja' },
    ]);
    const archivo = await archivoGrupos({
      grupos: [['Taller de robótica', '']],
      integrantes: [
        ['Taller de robótica', 'tutor@tumo.uy', 'responsable'],
        ['Taller de robótica', 'baja@tumo.uy', 'integrante'],
      ],
    });

    const res = await request(app)
      .post(`${URL}/importar`)
      .set(como('administrador'))
      .attach('archivo', archivo, 'grupos.xlsx');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('IMPORTACION_INVALIDA');
    expect(res.body.errores).toEqual(expect.arrayContaining([
      expect.objectContaining({
        hoja: 'Integrantes',
        fila: 3,
        mensaje: expect.stringContaining('no está activo'),
      }),
    ]));
    expect(grupoRepository.importarGrupos).not.toHaveBeenCalled();
  });

  test('confirma una importación previamente válida', async () => {
    const res = await request(app)
      .post(`${URL}/importar`)
      .set(como('superadmin', 9))
      .attach('archivo', await archivoValido(), 'grupos.xlsx');

    expect(res.status).toBe(200);
    expect(res.body.importacion).toEqual({
      gruposNuevos: 1,
      gruposExistentes: 0,
      integrantesNuevos: 2,
      integrantesExistentes: 0,
      responsablesPromovidos: 0,
    });
    expect(grupoRepository.importarGrupos).toHaveBeenCalledWith(expect.objectContaining({
      creadoPor: 9,
      grupos: [expect.objectContaining({ nombre: 'Taller de robótica', existenteId: null })],
      asignaciones: expect.arrayContaining([
        expect.objectContaining({ email: 'tutor@tumo.uy', usuarioId: 2, tipo: 'responsable' }),
        expect.objectContaining({ email: 'estudiante@tumo.uy', usuarioId: 3, tipo: 'integrante' }),
      ]),
    }));
  });

  test('rechaza un archivo que no sea xlsx', async () => {
    const res = await request(app)
      .post(`${URL}/importar/previsualizar`)
      .set(como('administrador'))
      .attach('archivo', Buffer.from('contenido'), 'grupos.csv');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('SOLO_XLSX');
    expect(grupoRepository.buscarUsuariosPorEmails).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/grupos/importar con operaciones de membresía', () => {
  beforeEach(() => {
    grupoRepository.buscarGruposPorNombres.mockResolvedValue([
      { id: 10, nombre: 'Ciencias', tipo: 'personalizado', activo: 1 },
      { id: 11, nombre: 'Robótica', tipo: 'personalizado', activo: 1 },
    ]);
  });

  test('previsualiza desvincular usuarios existentes aunque estén inactivos', async () => {
    grupoRepository.buscarUsuariosPorEmails.mockResolvedValue([
      { id: 3, email: 'estudiante@tumo.uy', rol: 'estudiante', estado: 'dado_de_baja' },
    ]);
    grupoRepository.buscarMembresias.mockResolvedValue([
      { grupo_id: 10, usuario_id: 3, es_responsable: 0 },
    ]);
    grupoRepository.buscarResponsablesPorGrupos.mockResolvedValue([
      { grupo_id: 10, usuario_id: 2 },
    ]);

    const res = await request(app)
      .post(`${URL}/importar/previsualizar`)
      .set(como('administrador'))
      .query({ operacion: 'desvincular' })
      .attach('archivo', await archivoDesvincular([
        ['Ciencias', 'estudiante@tumo.uy'],
      ]), 'desvincular.xlsx');

    expect(res.status).toBe(200);
    expect(res.body.preview).toEqual({
      valido: true,
      errores: [],
      resumen: {
        integrantesDesvinculados: 1,
        integrantesYaDesvinculados: 0,
        filasDuplicadas: 0,
      },
    });
    expect(grupoRepository.desvincularIntegrantes).not.toHaveBeenCalled();
  });

  test('no permite desvincular al último responsable de un grupo', async () => {
    grupoRepository.buscarUsuariosPorEmails.mockResolvedValue([
      { id: 2, email: 'tutor@tumo.uy', rol: 'tutor', estado: 'activo' },
    ]);
    grupoRepository.buscarMembresias.mockResolvedValue([
      { grupo_id: 10, usuario_id: 2, es_responsable: 1 },
    ]);
    grupoRepository.buscarResponsablesPorGrupos.mockResolvedValue([
      { grupo_id: 10, usuario_id: 2 },
    ]);

    const res = await request(app)
      .post(`${URL}/importar/previsualizar`)
      .set(como('superadmin'))
      .query({ operacion: 'desvincular' })
      .attach('archivo', await archivoDesvincular([
        ['Ciencias', 'tutor@tumo.uy'],
      ]), 'desvincular.xlsx');

    expect(res.status).toBe(200);
    expect(res.body.preview.valido).toBe(false);
    expect(res.body.preview.errores[0].mensaje).toContain('sin un responsable');
  });

  test('previsualiza y confirma un traslado con la operación elegida', async () => {
    grupoRepository.buscarUsuariosPorEmails.mockResolvedValue([
      { id: 3, email: 'estudiante@tumo.uy', rol: 'estudiante', estado: 'activo' },
    ]);
    grupoRepository.buscarMembresias.mockResolvedValue([
      { grupo_id: 10, usuario_id: 3, es_responsable: 0 },
    ]);
    grupoRepository.buscarResponsablesPorGrupos.mockResolvedValue([
      { grupo_id: 10, usuario_id: 2 },
      { grupo_id: 11, usuario_id: 4 },
    ]);
    grupoRepository.trasladarIntegrantes.mockResolvedValue({
      integrantesTrasladados: 1,
      integrantesAgregados: 1,
      integrantesYaEnDestino: 0,
      responsablesPromovidos: 0,
    });
    const archivo = await archivoTraslados([
      ['Ciencias', 'Robótica', 'estudiante@tumo.uy', 'integrante'],
    ]);

    const preview = await request(app)
      .post(`${URL}/importar/previsualizar`)
      .set(como('administrador'))
      .query({ operacion: 'trasladar' })
      .attach('archivo', archivo, 'trasladar.xlsx');

    expect(preview.status).toBe(200);
    expect(preview.body.preview).toEqual({
      valido: true,
      errores: [],
      resumen: {
        integrantesTrasladados: 1,
        integrantesAgregados: 1,
        integrantesYaEnDestino: 0,
        responsablesPromovidos: 0,
      },
    });

    const confirmado = await request(app)
      .post(`${URL}/importar`)
      .set(como('superadmin'))
      .query({ operacion: 'trasladar' })
      .attach('archivo', archivo, 'trasladar.xlsx');

    expect(confirmado.status).toBe(200);
    expect(confirmado.body.importacion.integrantesTrasladados).toBe(1);
    expect(grupoRepository.trasladarIntegrantes).toHaveBeenCalledWith({
      registros: [expect.objectContaining({
        grupoOrigenId: 10,
        grupoDestinoId: 11,
        usuarioId: 3,
        tipoDestino: 'integrante',
      })],
    });
  });

  test('rechaza a un estudiante como responsable en el destino', async () => {
    grupoRepository.buscarUsuariosPorEmails.mockResolvedValue([
      { id: 3, email: 'estudiante@tumo.uy', rol: 'estudiante', estado: 'activo' },
    ]);

    const res = await request(app)
      .post(`${URL}/importar/previsualizar`)
      .set(como('administrador'))
      .query({ operacion: 'trasladar' })
      .attach('archivo', await archivoTraslados([
        ['Ciencias', 'Robótica', 'estudiante@tumo.uy', 'responsable'],
      ]), 'trasladar.xlsx');

    expect(res.status).toBe(200);
    expect(res.body.preview.valido).toBe(false);
    expect(res.body.preview.errores[0].mensaje).toContain('no puede ser responsable');
  });
});

const GRUPO = { id: 10, nombre: 'Taller de robótica', descripcion: 'Turno mañana' };

function como(rol, id = 1) {
  return { Authorization: `Bearer ${sesion(rol, id)}` };
}

describe('GET /api/v1/grupos', () => {
  beforeEach(() => {
    grupoRepository.listar.mockResolvedValue({ grupos: [GRUPO], total: 1 });
    grupoRepository.buscarGruposDondeEsResponsable.mockResolvedValue([]);
  });

  test('sin token responde 401', async () => {
    const res = await request(app).get(URL);

    expect(res.status).toBe(401);
    expect(grupoRepository.listar).not.toHaveBeenCalled();
  });

  test('un administrador lista todos los grupos con la paginación por defecto', async () => {
    const res = await request(app).get(URL).set(como('administrador'));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      grupos: [{ ...GRUPO, puedeGestionar: true }],
      paginacion: { pagina: 1, limite: 20, total: 1, totalPaginas: 1 },
    });
    expect(grupoRepository.listar).toHaveBeenCalledWith({
      soloDelUsuario: null,
      buscar: undefined,
      limite: 20,
      offset: 0,
    });
  });

  test('un estudiante puede listar, pero solo ve sus grupos', async () => {
    const res = await request(app).get(URL).set(como('estudiante', 3));

    expect(res.status).toBe(200);
    expect(grupoRepository.listar).toHaveBeenCalledWith(
      expect.objectContaining({ soloDelUsuario: 3 }),
    );
  });

  test('convierte los parámetros de la query y calcula el offset', async () => {
    const res = await request(app)
      .get(`${URL}?pagina=3&limite=5&buscar=%20robo%20`)
      .set(como('administrador'));

    expect(res.status).toBe(200);
    expect(grupoRepository.listar).toHaveBeenCalledWith({
      soloDelUsuario: null,
      buscar: 'robo',
      limite: 5,
      offset: 10,
    });
  });

  test('con parámetros inválidos responde 400', async () => {
    const res = await request(app).get(`${URL}?pagina=0&limite=500`).set(como('administrador'));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('DATOS_INVALIDOS');
    expect(res.body.detalles.map((d) => d.campo)).toEqual(
      expect.arrayContaining(['pagina', 'limite']),
    );
    expect(grupoRepository.listar).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/grupos/:id', () => {
  beforeEach(() => {
    grupoRepository.buscarPorId.mockResolvedValue(GRUPO);
    grupoRepository.esIntegrante.mockResolvedValue(true);
    grupoRepository.buscarIntegrantes.mockResolvedValue([
      { id: 2, nombre: 'Ana', apellido: 'Tutor', rol: 'tutor', es_responsable: 1 },
      { id: 3, nombre: 'Beto', apellido: 'Estudiante', rol: 'estudiante', es_responsable: 0 },
    ]);
  });

  test('sin token responde 401', async () => {
    const res = await request(app).get(`${URL}/10`);

    expect(res.status).toBe(401);
  });

  test('un integrante ve el detalle con responsables e integrantes', async () => {
    const res = await request(app).get(`${URL}/10`).set(como('estudiante', 3));

    expect(res.status).toBe(200);
    expect(res.body.grupo).toEqual({
      ...GRUPO,
      responsables: [{ id: 2, nombre: 'Ana', apellido: 'Tutor', rol: 'tutor' }],
      integrantes: [{ id: 3, nombre: 'Beto', apellido: 'Estudiante', rol: 'estudiante' }],
    });
    expect(grupoRepository.esIntegrante).toHaveBeenCalledWith(10, 3);
  });

  test('alguien que no está en el grupo recibe 403', async () => {
    grupoRepository.esIntegrante.mockResolvedValue(false);

    const res = await request(app).get(`${URL}/10`).set(como('estudiante', 7));

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('SIN_PERMISO_GRUPO');
  });

  test('un grupo inexistente responde 404', async () => {
    grupoRepository.buscarPorId.mockResolvedValue(null);

    const res = await request(app).get(`${URL}/999`).set(como('administrador'));

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('GRUPO_NO_ENCONTRADO');
  });

  test('un id que no es número responde 400', async () => {
    const res = await request(app).get(`${URL}/abc`).set(como('administrador'));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('DATOS_INVALIDOS');
    expect(grupoRepository.buscarPorId).not.toHaveBeenCalled();
  });
});

describe('PUT /api/v1/grupos/:id', () => {
  beforeEach(() => {
    grupoRepository.buscarUsuariosConRol.mockImplementation(async (ids) =>
      USUARIOS.filter((u) => ids.includes(u.id)),
    );
    grupoRepository.buscarPorId.mockResolvedValue(GRUPO);
    grupoRepository.esResponsable.mockResolvedValue(true);
    grupoRepository.actualizar.mockResolvedValue({ agregados: [] });
  });

  function editarComo(rol, id, datos = cuerpo({ nombre: 'Robótica avanzada' }), grupoId = 10) {
    return request(app).put(`${URL}/${grupoId}`).set(como(rol, id)).send(datos);
  }

  test('sin token responde 401', async () => {
    const res = await request(app).put(`${URL}/10`).send(cuerpo());

    expect(res.status).toBe(401);
    expect(grupoRepository.actualizar).not.toHaveBeenCalled();
  });

  test('un estudiante responde 403', async () => {
    const res = await editarComo('estudiante', 3);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('SIN_PERMISO');
  });

  test('un tutor responsable edita el grupo y responde 200', async () => {
    const res = await editarComo('tutor', 2);

    expect(res.status).toBe(200);
    expect(res.body.grupo).toEqual({
      id: 10,
      nombre: 'Robótica avanzada',
      descripcion: 'Turno mañana',
      responsables: [2],
      integrantes: [3],
    });
    expect(grupoRepository.esResponsable).toHaveBeenCalledWith(10, 2);
  });

  test('un tutor que no es responsable recibe 403', async () => {
    grupoRepository.esResponsable.mockResolvedValue(false);

    const res = await editarComo('tutor', 8);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('SIN_PERMISO_GRUPO');
    expect(grupoRepository.actualizar).not.toHaveBeenCalled();
  });

  test('un administrador edita cualquier grupo', async () => {
    const res = await editarComo('administrador', 1);

    expect(res.status).toBe(200);
    expect(grupoRepository.esResponsable).not.toHaveBeenCalled();
  });

  test('con datos inválidos responde 400', async () => {
    const res = await editarComo('administrador', 1, { nombre: 'ab' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('DATOS_INVALIDOS');
    expect(grupoRepository.buscarPorId).not.toHaveBeenCalled();
  });

  test('con un usuario dado de baja lo saca del grupo y guarda', async () => {
    const res = await editarComo('administrador', 1, cuerpo({ integrantes: [3, 4] }));

    expect(res.status).toBe(200);
    expect(grupoRepository.actualizar).toHaveBeenCalledWith(
      10,
      expect.objectContaining({ responsables: [2], integrantes: [3] }),
    );
  });

  test('un grupo inexistente responde 404', async () => {
    grupoRepository.buscarPorId.mockResolvedValue(null);

    const res = await editarComo('administrador', 1, cuerpo(), 999);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('GRUPO_NO_ENCONTRADO');
  });

  test('con un nombre que usa otro grupo responde 409', async () => {
    const duplicado = new Error("Duplicate entry for key 'grupos.uk_grupo_nombre'");
    duplicado.code = 'ER_DUP_ENTRY';
    grupoRepository.actualizar.mockRejectedValue(duplicado);

    const res = await editarComo('administrador', 1);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('GRUPO_YA_EXISTE');
  });
});

describe('DELETE /api/v1/grupos/:id', () => {
  beforeEach(() => {
    grupoRepository.buscarPorId.mockResolvedValue(GRUPO);
    grupoRepository.esResponsable.mockResolvedValue(true);
    grupoRepository.darDeBaja.mockResolvedValue(true);
  });

  test('sin token responde 401', async () => {
    const res = await request(app).delete(`${URL}/10`);

    expect(res.status).toBe(401);
    expect(grupoRepository.darDeBaja).not.toHaveBeenCalled();
  });

  test('un estudiante responde 403', async () => {
    const res = await request(app).delete(`${URL}/10`).set(como('estudiante', 3));

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('SIN_PERMISO');
  });

  test('un responsable da de baja el grupo y responde 204 sin cuerpo', async () => {
    const res = await request(app).delete(`${URL}/10`).set(como('staff', 2));

    expect(res.status).toBe(204);
    expect(res.body).toEqual({});
    expect(grupoRepository.darDeBaja).toHaveBeenCalledWith(10);
  });

  test('un staff que no es responsable recibe 403', async () => {
    grupoRepository.esResponsable.mockResolvedValue(false);

    const res = await request(app).delete(`${URL}/10`).set(como('staff', 8));

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('SIN_PERMISO_GRUPO');
    expect(grupoRepository.darDeBaja).not.toHaveBeenCalled();
  });

  test('un grupo inexistente o ya borrado responde 404', async () => {
    grupoRepository.buscarPorId.mockResolvedValue(null);

    const res = await request(app).delete(`${URL}/10`).set(como('administrador'));

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('GRUPO_NO_ENCONTRADO');
  });
});

describe('grupos de turno (CU18)', () => {
  const GRUPO_TURNO = { id: 20, nombre: 'Turno G1 - Martes', tipo: 'turno', turnoId: 7 };

  beforeEach(() => {
    grupoRepository.buscarPorId.mockResolvedValue(GRUPO_TURNO);
    grupoRepository.buscarIntegrantes.mockResolvedValue([
      { id: 1, nombre: 'Admin', apellido: 'TUMO', rol: 'administrador', es_responsable: 1 },
      { id: 6, nombre: 'Sol', apellido: 'Staff', rol: 'staff', es_responsable: 0 },
    ]);
    grupoRepository.actualizarResponsablesDeTurno.mockResolvedValue(true);
    grupoRepository.buscarUsuariosConRol.mockResolvedValue([
      { id: 2, rol: 'tutor', estado: 'activo' },
      { id: 6, rol: 'staff', estado: 'activo' },
    ]);
  });

  test('PUT /:id/responsables: el superadmin suma responsables extra y devuelve el grupo', async () => {
    const res = await request(app)
      .put(`${URL}/20/responsables`)
      .set('Authorization', `Bearer ${sesion('superadmin')}`)
      .send({ responsables: [2, 6] });

    expect(res.status).toBe(200);
    expect(res.body.grupo.tipo).toBe('turno');
    // El tutor es automático: solo se guarda el staff como extra.
    expect(grupoRepository.actualizarResponsablesDeTurno).toHaveBeenCalledWith(20, [6]);
  });

  test('PUT /:id/responsables: un administrador no puede cambiarlos (403)', async () => {
    const res = await request(app)
      .put(`${URL}/20/responsables`)
      .set('Authorization', `Bearer ${sesion('administrador')}`)
      .send({ responsables: [2, 6] });

    expect(res.status).toBe(403);
    expect(grupoRepository.actualizarResponsablesDeTurno).not.toHaveBeenCalled();
  });

  test('PUT /:id/responsables: un tutor no puede cambiarlos (403)', async () => {
    const res = await request(app)
      .put(`${URL}/20/responsables`)
      .set('Authorization', `Bearer ${sesion('tutor')}`)
      .send({ responsables: [2, 6] });

    expect(res.status).toBe(403);
    expect(grupoRepository.actualizarResponsablesDeTurno).not.toHaveBeenCalled();
  });

  test('PUT /:id/responsables sin responsables responde 400', async () => {
    const res = await request(app)
      .put(`${URL}/20/responsables`)
      .set('Authorization', `Bearer ${sesion('administrador')}`)
      .send({ responsables: [] });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('DATOS_INVALIDOS');
  });

  test('DELETE de un grupo de turno responde 400 GRUPO_DE_TURNO', async () => {
    const res = await request(app)
      .delete(`${URL}/20`)
      .set('Authorization', `Bearer ${sesion('administrador')}`);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('GRUPO_DE_TURNO');
    expect(grupoRepository.darDeBaja).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/grupos?tipo (CU18)', () => {
  beforeEach(() => {
    grupoRepository.listar.mockResolvedValue({ grupos: [], total: 0 });
  });

  test.each(['turno', 'personalizado'])('con tipo=%s pasa el filtro al repositorio', async (tipo) => {
    const res = await request(app)
      .get(URL)
      .query({ tipo })
      .set('Authorization', `Bearer ${sesion('administrador')}`);

    expect(res.status).toBe(200);
    expect(grupoRepository.listar).toHaveBeenCalledWith(expect.objectContaining({ tipo }));
  });

  test('con un tipo inválido responde 400', async () => {
    const res = await request(app)
      .get(URL)
      .query({ tipo: 'otro' })
      .set('Authorization', `Bearer ${sesion('administrador')}`);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('DATOS_INVALIDOS');
    expect(grupoRepository.listar).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/grupos/:id/personas (detalle paginado)', () => {
  beforeEach(() => {
    grupoRepository.buscarPorId.mockResolvedValue({ id: 10, nombre: 'Robótica', tipo: 'personalizado' });
    grupoRepository.listarPersonas.mockResolvedValue({
      personas: [{ id: 2, nombre: 'Ana', apellido: 'Gómez', rol: 'tutor', esResponsable: true }],
      total: 1,
    });
  });

  test('devuelve las personas con su paginación', async () => {
    const res = await request(app)
      .get(`${URL}/10/personas`)
      .query({ pagina: '1', limite: '20', buscar: ' ana ' })
      .set('Authorization', `Bearer ${sesion('administrador')}`);

    expect(res.status).toBe(200);
    expect(res.body.grupo).toEqual({ id: 10, nombre: 'Robótica', tipo: 'personalizado', puedeGestionar: true });
    expect(res.body.personas[0]).toMatchObject({ id: 2, esResponsable: true });
    expect(res.body.paginacion).toEqual({ pagina: 1, limite: 20, total: 1, totalPaginas: 1 });
    expect(grupoRepository.listarPersonas).toHaveBeenCalledWith({ grupoId: 10, buscar: 'ana', limite: 20, offset: 0 });
  });

  test('con un límite mayor a 100 responde 400', async () => {
    const res = await request(app)
      .get(`${URL}/10/personas`)
      .query({ limite: '500' })
      .set('Authorization', `Bearer ${sesion('administrador')}`);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('DATOS_INVALIDOS');
  });

  test('sin token responde 401', async () => {
    const res = await request(app).get(`${URL}/10/personas`);

    expect(res.status).toBe(401);
  });
});

describe('estudiantes en grupos', () => {
  beforeEach(() => {
    grupoRepository.listar.mockResolvedValue({ grupos: [{ id: 10, nombre: 'Robótica', tipo: 'personalizado' }], total: 1 });
    grupoRepository.buscarGruposDondeEsResponsable.mockResolvedValue([]);
  });

  test('un estudiante lista solo sus grupos y no puede gestionarlos', async () => {
    const res = await request(app).get(URL).set('Authorization', `Bearer ${sesion('estudiante', 3)}`);

    expect(res.status).toBe(200);
    expect(grupoRepository.listar).toHaveBeenCalledWith(expect.objectContaining({ soloDelUsuario: 3 }));
    expect(res.body.grupos[0].puedeGestionar).toBe(false);
  });

  test('un estudiante ve el detalle de su grupo', async () => {
    grupoRepository.buscarPorId.mockResolvedValue({ id: 10, nombre: 'Robótica', tipo: 'personalizado' });
    grupoRepository.esIntegrante.mockResolvedValue(true);
    grupoRepository.esResponsable.mockResolvedValue(false);
    grupoRepository.listarPersonas.mockResolvedValue({
      personas: [{ id: 2, nombre: 'Ana', email: 'ana@tumo.world', rol: 'tutor', esResponsable: true }],
      total: 1,
    });

    const res = await request(app).get(`${URL}/10/personas`).set('Authorization', `Bearer ${sesion('estudiante', 3)}`);

    expect(res.status).toBe(200);
    expect(res.body.personas[0]).not.toHaveProperty('email');
  });

  test('un estudiante no ve el detalle de un grupo donde no está (403)', async () => {
    grupoRepository.buscarPorId.mockResolvedValue({ id: 11, nombre: 'Otro', tipo: 'personalizado' });
    grupoRepository.esIntegrante.mockResolvedValue(false);

    const res = await request(app).get(`${URL}/11/personas`).set('Authorization', `Bearer ${sesion('estudiante', 3)}`);

    expect(res.status).toBe(403);
  });
});
