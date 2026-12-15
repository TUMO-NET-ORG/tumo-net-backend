jest.mock('../../src/server/v1/repositories/grupo.repository');

const grupoRepository = require('../../src/server/v1/repositories/grupo.repository');
const {
  listarGrupos,
  obtenerGrupo,
  crearGrupo,
  editarGrupo,
  borrarGrupo,
  editarResponsablesDeTurno,
  listarPersonasDelGrupo,
} = require('../../src/server/v1/services/grupo.service');

const USUARIOS = [
  { id: 1, rol: 'administrador', estado: 'activo' },
  { id: 2, rol: 'tutor', estado: 'activo' },
  { id: 3, rol: 'estudiante', estado: 'activo' },
  { id: 4, rol: 'estudiante', estado: 'dado_de_baja' },
  { id: 5, rol: 'staff', estado: 'dado_de_baja' },
];

function datosGrupo(cambios = {}) {
  return {
    nombre: 'Taller de robótica',
    descripcion: 'Turno mañana',
    responsables: [2],
    integrantes: [3],
    ...cambios,
  };
}

describe('crearGrupo', () => {
  beforeEach(() => {
    grupoRepository.buscarUsuariosConRol.mockImplementation(async (ids) =>
      USUARIOS.filter((u) => ids.includes(u.id)),
    );
    grupoRepository.crear.mockResolvedValue(10);
  });

  test('crea el grupo y lo devuelve', async () => {
    const grupo = await crearGrupo(datosGrupo(), 1);

    expect(grupoRepository.crear).toHaveBeenCalledWith({
      nombre: 'Taller de robótica',
      descripcion: 'Turno mañana',
      creadoPor: 1,
      responsables: [2],
      integrantes: [3],
    });
    expect(grupo).toEqual({
      id: 10,
      nombre: 'Taller de robótica',
      descripcion: 'Turno mañana',
      responsables: [2],
      integrantes: [3],
    });
  });

  test('el creador no tiene que ser responsable del grupo', async () => {
    await expect(crearGrupo(datosGrupo({ responsables: [2] }), 1)).resolves.toMatchObject({
      responsables: [2],
    });
  });

  test('acepta un grupo sin descripción', async () => {
    const grupo = await crearGrupo(datosGrupo({ descripcion: undefined }), 1);
    expect(grupo.descripcion).toBeNull();
  });

  test('si una persona viene en las dos listas, queda solo como responsable', async () => {
    const grupo = await crearGrupo(datosGrupo({ responsables: [2], integrantes: [2, 3] }), 1);

    expect(grupo).toMatchObject({ responsables: [2], integrantes: [3] });
    expect(grupoRepository.crear).toHaveBeenCalledWith(
      expect.objectContaining({ responsables: [2], integrantes: [3] }),
    );
  });

  test('si no mandan responsables, el responsable es quien crea el grupo', async () => {
    const grupo = await crearGrupo(datosGrupo({ responsables: undefined }), 1);
    expect(grupo.responsables).toEqual([1]);
  });

  test('rechaza usuarios inexistentes', async () => {
    await expect(
      crearGrupo(datosGrupo({ integrantes: [3, 99] }), 1),
    ).rejects.toMatchObject({ statusCode: 400, code: 'USUARIOS_INEXISTENTES' });
  });

  test('rechaza integrantes dados de baja', async () => {
    await expect(
      crearGrupo(datosGrupo({ integrantes: [3, 4] }), 1),
    ).rejects.toMatchObject({ statusCode: 400, code: 'USUARIOS_DADOS_DE_BAJA' });
    expect(grupoRepository.crear).not.toHaveBeenCalled();
  });

  test('rechaza responsables dados de baja', async () => {
    await expect(
      crearGrupo(datosGrupo({ responsables: [5] }), 1),
    ).rejects.toMatchObject({ statusCode: 400, code: 'USUARIOS_DADOS_DE_BAJA' });
  });

  test('rechaza responsables sin rol staff, tutor o administrador', async () => {
    await expect(
      crearGrupo(datosGrupo({ responsables: [3], integrantes: [] }), 1),
    ).rejects.toMatchObject({ statusCode: 400, code: 'RESPONSABLE_ROL_INVALIDO' });
  });

  test('responde 409 si ya existe un grupo con ese nombre', async () => {
    const error = new Error('Duplicate entry');
    error.code = 'ER_DUP_ENTRY';
    grupoRepository.crear.mockRejectedValue(error);

    await expect(crearGrupo(datosGrupo(), 1)).rejects.toMatchObject({
      statusCode: 409,
      code: 'GRUPO_YA_EXISTE',
    });
  });
});

const ADMIN = { id: 1, rol: 'administrador' };
const TUTOR = { id: 2, rol: 'tutor' };
const ESTUDIANTE = { id: 3, rol: 'estudiante' };
const GRUPO = { id: 10, nombre: 'Taller de robótica', descripcion: 'Turno mañana' };

function mockUsuarios() {
  grupoRepository.buscarUsuariosConRol.mockImplementation(async (ids) =>
    USUARIOS.filter((u) => ids.includes(u.id)),
  );
}

describe('listarGrupos', () => {
  beforeEach(() => {
    grupoRepository.listar.mockResolvedValue({ grupos: [GRUPO], total: 45 });
    grupoRepository.buscarGruposDondeEsResponsable.mockResolvedValue([]);
  });

  test('un administrador puede gestionar todos los grupos que ve', async () => {
    const { grupos } = await listarGrupos({ pagina: 1, limite: 20 }, ADMIN);

    expect(grupos[0].puedeGestionar).toBe(true);
    expect(grupoRepository.buscarGruposDondeEsResponsable).not.toHaveBeenCalled();
  });

  test('un tutor solo puede gestionar los grupos donde es responsable', async () => {
    grupoRepository.listar.mockResolvedValue({ grupos: [GRUPO, { ...GRUPO, id: 11 }], total: 2 });
    grupoRepository.buscarGruposDondeEsResponsable.mockResolvedValue([{ id: 11, nombre: 'Otro' }]);

    const { grupos } = await listarGrupos({ pagina: 1, limite: 20 }, TUTOR);

    expect(grupoRepository.buscarGruposDondeEsResponsable).toHaveBeenCalledWith(TUTOR.id);
    expect(grupos.map((g) => [g.id, g.puedeGestionar])).toEqual([[10, false], [11, true]]);
  });

  test.each([ADMIN, { id: 100, rol: 'superadmin' }])('un $rol ve todos los grupos', async (usuario) => {
    await listarGrupos({ pagina: 1, limite: 20 }, usuario);

    expect(grupoRepository.listar).toHaveBeenCalledWith(
      expect.objectContaining({ soloDelUsuario: null }),
    );
  });

  test.each([TUTOR, { id: 5, rol: 'staff' }, { id: 6, rol: 'lider_taller' }])(
    'un $rol (trabajador) ve todos los grupos',
    async (usuario) => {
      await listarGrupos({ pagina: 1, limite: 20 }, usuario);

      expect(grupoRepository.listar).toHaveBeenCalledWith(
        expect.objectContaining({ soloDelUsuario: null }),
      );
    },
  );

  test('un estudiante solo ve los grupos donde está', async () => {
    await listarGrupos({ pagina: 1, limite: 20 }, ESTUDIANTE);

    expect(grupoRepository.listar).toHaveBeenCalledWith(
      expect.objectContaining({ soloDelUsuario: ESTUDIANTE.id }),
    );
  });

  test('un tutor responsable de un grupo de turno no lo puede gestionar (solo un admin)', async () => {
    grupoRepository.listar.mockResolvedValue({ grupos: [{ ...GRUPO, tipo: 'turno' }], total: 1 });
    grupoRepository.buscarGruposDondeEsResponsable.mockResolvedValue([{ id: 10 }]);

    const { grupos } = await listarGrupos({ pagina: 1, limite: 20 }, TUTOR);

    expect(grupos[0].puedeGestionar).toBe(false);
  });

  test('calcula el offset y la paginación', async () => {
    const resultado = await listarGrupos({ pagina: 3, limite: 20, buscar: 'robo' }, ADMIN);

    expect(grupoRepository.listar).toHaveBeenCalledWith({
      soloDelUsuario: null,
      buscar: 'robo',
      limite: 20,
      offset: 40,
    });
    expect(resultado).toEqual({
      grupos: [{ ...GRUPO, puedeGestionar: true }],
      paginacion: { pagina: 3, limite: 20, total: 45, totalPaginas: 3 },
    });
  });

  test('sin grupos devuelve 0 páginas', async () => {
    grupoRepository.listar.mockResolvedValue({ grupos: [], total: 0 });

    const resultado = await listarGrupos({ pagina: 1, limite: 20 }, ADMIN);

    expect(resultado.paginacion).toMatchObject({ total: 0, totalPaginas: 0 });
  });
});

describe('obtenerGrupo', () => {
  beforeEach(() => {
    grupoRepository.buscarPorId.mockResolvedValue(GRUPO);
    grupoRepository.esIntegrante.mockResolvedValue(true);
    grupoRepository.buscarIntegrantes.mockResolvedValue([
      { id: 2, nombre: 'Ana', apellido: 'Tutor', rol: 'tutor', es_responsable: 1 },
      { id: 3, nombre: 'Beto', apellido: 'Estudiante', rol: 'estudiante', es_responsable: 0 },
    ]);
  });

  test('separa responsables e integrantes y saca la marca es_responsable', async () => {
    const grupo = await obtenerGrupo(10, ESTUDIANTE);

    expect(grupo).toEqual({
      ...GRUPO,
      responsables: [{ id: 2, nombre: 'Ana', apellido: 'Tutor', rol: 'tutor' }],
      integrantes: [{ id: 3, nombre: 'Beto', apellido: 'Estudiante', rol: 'estudiante' }],
    });
  });

  test.each([ADMIN, TUTOR, { id: 5, rol: 'staff' }])('un $rol ve cualquier grupo sin ser integrante', async (usuario) => {
    await obtenerGrupo(10, usuario);

    expect(grupoRepository.esIntegrante).not.toHaveBeenCalled();
  });

  test('responde 403 si el usuario no está en el grupo', async () => {
    grupoRepository.esIntegrante.mockResolvedValue(false);

    await expect(obtenerGrupo(10, ESTUDIANTE)).rejects.toMatchObject({
      statusCode: 403,
      code: 'SIN_PERMISO_GRUPO',
    });
    expect(grupoRepository.buscarIntegrantes).not.toHaveBeenCalled();
  });

  test('responde 404 si el grupo no existe o fue dado de baja', async () => {
    grupoRepository.buscarPorId.mockResolvedValue(null);

    await expect(obtenerGrupo(10, ADMIN)).rejects.toMatchObject({
      statusCode: 404,
      code: 'GRUPO_NO_ENCONTRADO',
    });
  });
});

describe('editarGrupo', () => {
  beforeEach(() => {
    mockUsuarios();
    grupoRepository.buscarPorId.mockResolvedValue(GRUPO);
    grupoRepository.esResponsable.mockResolvedValue(true);
    grupoRepository.actualizar.mockResolvedValue({ agregados: [3] });
  });

  test('un responsable edita el grupo y lo devuelve como quedó', async () => {
    const grupo = await editarGrupo(10, datosGrupo({ nombre: 'Nuevo nombre' }), TUTOR);

    expect(grupoRepository.esResponsable).toHaveBeenCalledWith(10, 2);
    expect(grupoRepository.actualizar).toHaveBeenCalledWith(10, {
      nombre: 'Nuevo nombre',
      descripcion: 'Turno mañana',
      responsables: [2],
      integrantes: [3],
    });
    expect(grupo).toEqual({
      id: 10,
      nombre: 'Nuevo nombre',
      descripcion: 'Turno mañana',
      responsables: [2],
      integrantes: [3],
    });
  });

  test.each([ADMIN, { id: 100, rol: 'superadmin' }])('un $rol edita cualquier grupo sin ser responsable', async (usuario) => {
    await editarGrupo(10, datosGrupo(), usuario);

    expect(grupoRepository.esResponsable).not.toHaveBeenCalled();
    expect(grupoRepository.actualizar).toHaveBeenCalled();
  });

  test('responde 403 si no es responsable del grupo', async () => {
    grupoRepository.esResponsable.mockResolvedValue(false);

    await expect(editarGrupo(10, datosGrupo(), TUTOR)).rejects.toMatchObject({
      statusCode: 403,
      code: 'SIN_PERMISO_GRUPO',
    });
    expect(grupoRepository.actualizar).not.toHaveBeenCalled();
  });

  test('responde 404 si el grupo no existe', async () => {
    grupoRepository.buscarPorId.mockResolvedValue(null);

    await expect(editarGrupo(10, datosGrupo(), ADMIN)).rejects.toMatchObject({
      statusCode: 404,
      code: 'GRUPO_NO_ENCONTRADO',
    });
    expect(grupoRepository.actualizar).not.toHaveBeenCalled();
  });

  test('responde 404 si lo dieron de baja mientras se editaba', async () => {
    grupoRepository.actualizar.mockResolvedValue(null);

    await expect(editarGrupo(10, datosGrupo(), ADMIN)).rejects.toMatchObject({
      statusCode: 404,
      code: 'GRUPO_NO_ENCONTRADO',
    });
  });

  test.each([
    ['un usuario inexistente', { integrantes: [99] }, 'USUARIOS_INEXISTENTES'],
    ['un estudiante como responsable', { responsables: [3], integrantes: [] }, 'RESPONSABLE_ROL_INVALIDO'],
  ])('aplica las mismas reglas que al crear: rechaza %s', async (_caso, cambios, codigo) => {
    await expect(editarGrupo(10, datosGrupo(cambios), ADMIN)).rejects.toMatchObject({
      statusCode: 400,
      code: codigo,
    });
    expect(grupoRepository.actualizar).not.toHaveBeenCalled();
  });

  test('saca a los dados de baja sin dar error', async () => {
    const grupo = await editarGrupo(
      10,
      datosGrupo({ responsables: [2, 5], integrantes: [3, 4] }),
      ADMIN,
    );

    expect(grupoRepository.actualizar).toHaveBeenCalledWith(
      10,
      expect.objectContaining({ responsables: [2], integrantes: [3] }),
    );
    expect(grupo).toMatchObject({ responsables: [2], integrantes: [3] });
  });

  test('si todos los responsables están dados de baja responde 400', async () => {
    await expect(
      editarGrupo(10, datosGrupo({ responsables: [5] }), ADMIN),
    ).rejects.toMatchObject({ statusCode: 400, code: 'GRUPO_SIN_RESPONSABLES' });
    expect(grupoRepository.actualizar).not.toHaveBeenCalled();
  });

  test('si una persona viene en las dos listas, queda solo como responsable', async () => {
    await editarGrupo(10, datosGrupo({ integrantes: [2, 3] }), ADMIN);

    expect(grupoRepository.actualizar).toHaveBeenCalledWith(
      10,
      expect.objectContaining({ responsables: [2], integrantes: [3] }),
    );
  });

  test('responde 409 si el nuevo nombre ya lo usa otro grupo', async () => {
    const error = new Error('Duplicate entry');
    error.code = 'ER_DUP_ENTRY';
    grupoRepository.actualizar.mockRejectedValue(error);

    await expect(editarGrupo(10, datosGrupo(), ADMIN)).rejects.toMatchObject({
      statusCode: 409,
      code: 'GRUPO_YA_EXISTE',
    });
  });

  test('cualquier otro error de la base se propaga sin cambios', async () => {
    const error = new Error('Conexión perdida');
    grupoRepository.actualizar.mockRejectedValue(error);

    await expect(editarGrupo(10, datosGrupo(), ADMIN)).rejects.toBe(error);
  });
});

describe('borrarGrupo', () => {
  beforeEach(() => {
    grupoRepository.buscarPorId.mockResolvedValue(GRUPO);
    grupoRepository.esResponsable.mockResolvedValue(true);
    grupoRepository.darDeBaja.mockResolvedValue(true);
  });

  test('un responsable da de baja el grupo', async () => {
    await expect(borrarGrupo(10, TUTOR)).resolves.toBeUndefined();

    expect(grupoRepository.esResponsable).toHaveBeenCalledWith(10, 2);
    expect(grupoRepository.darDeBaja).toHaveBeenCalledWith(10);
  });

  test('un administrador borra cualquier grupo sin ser responsable', async () => {
    await borrarGrupo(10, ADMIN);

    expect(grupoRepository.esResponsable).not.toHaveBeenCalled();
    expect(grupoRepository.darDeBaja).toHaveBeenCalledWith(10);
  });

  test('responde 403 si no es responsable del grupo', async () => {
    grupoRepository.esResponsable.mockResolvedValue(false);

    await expect(borrarGrupo(10, TUTOR)).rejects.toMatchObject({
      statusCode: 403,
      code: 'SIN_PERMISO_GRUPO',
    });
    expect(grupoRepository.darDeBaja).not.toHaveBeenCalled();
  });

  test('responde 404 si el grupo no existe', async () => {
    grupoRepository.buscarPorId.mockResolvedValue(null);

    await expect(borrarGrupo(10, ADMIN)).rejects.toMatchObject({
      statusCode: 404,
      code: 'GRUPO_NO_ENCONTRADO',
    });
  });

  test('responde 404 si alguien lo borró justo antes', async () => {
    grupoRepository.darDeBaja.mockResolvedValue(false);

    await expect(borrarGrupo(10, ADMIN)).rejects.toMatchObject({
      statusCode: 404,
      code: 'GRUPO_NO_ENCONTRADO',
    });
  });
});

describe('grupos de turno (CU18)', () => {
  const GRUPO_TURNO = { id: 20, nombre: 'Turno G1 - Martes y jueves de 17 a 19', tipo: 'turno', turnoId: 7 };
  // Responsables automáticos (tutor y líder), un staff y un estudiante.
  const USUARIOS_TURNO = [
    { id: 2, rol: 'tutor', estado: 'activo' },
    { id: 4, rol: 'lider_taller', estado: 'activo' },
    { id: 6, rol: 'staff', estado: 'activo' },
    { id: 3, rol: 'estudiante', estado: 'activo' },
    { id: 9, rol: 'staff', estado: 'dado_de_baja' },
  ];

  const SUPERADMIN = { id: 100, rol: 'superadmin' };

  beforeEach(() => {
    grupoRepository.buscarPorId.mockResolvedValue(GRUPO_TURNO);
    grupoRepository.buscarIntegrantes.mockResolvedValue([]);
    grupoRepository.actualizarResponsablesDeTurno.mockResolvedValue(true);
    grupoRepository.buscarUsuariosConRol.mockImplementation(async (ids) =>
      USUARIOS_TURNO.filter((u) => ids.includes(u.id)),
    );
  });

  test('no se pueden borrar: 400 GRUPO_DE_TURNO', async () => {
    await expect(borrarGrupo(20, ADMIN)).rejects.toMatchObject({
      statusCode: 400,
      code: 'GRUPO_DE_TURNO',
    });
    expect(grupoRepository.darDeBaja).not.toHaveBeenCalled();
  });

  test('no se editan con la edición completa: 400 GRUPO_DE_TURNO', async () => {
    await expect(editarGrupo(20, datosGrupo(), ADMIN)).rejects.toMatchObject({
      statusCode: 400,
      code: 'GRUPO_DE_TURNO',
    });
    expect(grupoRepository.actualizar).not.toHaveBeenCalled();
  });

  test('el superadmin suma un staff como responsable extra (tutores y líderes son automáticos)', async () => {
    const grupo = await editarResponsablesDeTurno(20, [2, 4, 6], SUPERADMIN);

    // Solo se guardan los extras: tutores y líderes los maneja el sistema.
    expect(grupoRepository.actualizarResponsablesDeTurno).toHaveBeenCalledWith(20, [6]);
    expect(grupo.tipo).toBe('turno');
  });

  test('sin extras deja solo a los automáticos', async () => {
    await editarResponsablesDeTurno(20, [2, 4], { id: 100, rol: 'superadmin' });

    expect(grupoRepository.actualizarResponsablesDeTurno).toHaveBeenCalledWith(20, []);
  });

  test.each([
    ['un estudiante', 3],
    ['alguien dado de baja', 9],
    ['alguien que no existe', 99],
  ])('%s no puede ser responsable: 400 RESPONSABLE_INVALIDO', async (_caso, id) => {
    await expect(editarResponsablesDeTurno(20, [2, id], SUPERADMIN)).rejects.toMatchObject({
      statusCode: 400,
      code: 'RESPONSABLE_INVALIDO',
    });
    expect(grupoRepository.actualizarResponsablesDeTurno).not.toHaveBeenCalled();
  });

  test.each([ADMIN, TUTOR, { id: 5, rol: 'staff' }])('un $rol no puede cambiar responsables de un grupo de turno: 403', async (usuario) => {
    grupoRepository.esResponsable.mockResolvedValue(true);

    await expect(editarResponsablesDeTurno(20, [2, 6], usuario)).rejects.toMatchObject({
      statusCode: 403,
      code: 'SIN_PERMISO_GRUPO',
    });
    expect(grupoRepository.actualizarResponsablesDeTurno).not.toHaveBeenCalled();
  });

  test('en un grupo personalizado no se usa esta edición: 400 NO_ES_GRUPO_DE_TURNO', async () => {
    grupoRepository.buscarPorId.mockResolvedValue({ ...GRUPO, tipo: 'personalizado' });

    await expect(editarResponsablesDeTurno(10, [2], ADMIN)).rejects.toMatchObject({
      statusCode: 400,
      code: 'NO_ES_GRUPO_DE_TURNO',
    });
  });

  test('si el grupo desapareció mientras se editaba: 404', async () => {
    grupoRepository.actualizarResponsablesDeTurno.mockResolvedValue(false);

    await expect(editarResponsablesDeTurno(20, [2, 6], SUPERADMIN)).rejects.toMatchObject({
      statusCode: 404,
      code: 'GRUPO_NO_ENCONTRADO',
    });
  });
});


describe('listarPersonasDelGrupo (pantalla de detalle)', () => {
  beforeEach(() => {
    grupoRepository.buscarPorId.mockResolvedValue(GRUPO);
    grupoRepository.listarPersonas.mockResolvedValue({ personas: [{ id: 2 }], total: 45 });
  });

  test('calcula el offset y la paginación', async () => {
    const resultado = await listarPersonasDelGrupo(10, { pagina: 3, limite: 20, buscar: 'ana' }, ADMIN);

    expect(grupoRepository.listarPersonas).toHaveBeenCalledWith({
      grupoId: 10, buscar: 'ana', limite: 20, offset: 40,
    });
    expect(resultado.paginacion).toEqual({ pagina: 3, limite: 20, total: 45, totalPaginas: 3 });
  });

  test('un integrante (no responsable) ve el detalle pero no puede gestionarlo', async () => {
    grupoRepository.esIntegrante.mockResolvedValue(true);
    grupoRepository.esResponsable.mockResolvedValue(false);

    const { grupo } = await listarPersonasDelGrupo(10, { pagina: 1, limite: 20 }, TUTOR);

    expect(grupo.puedeGestionar).toBe(false);
  });

  test('un estudiante del grupo ve a las personas, pero sin sus emails', async () => {
    grupoRepository.esIntegrante.mockResolvedValue(true);
    grupoRepository.listarPersonas.mockResolvedValue({
      personas: [{ id: 2, nombre: 'Ana', email: 'ana@tumo.world', esResponsable: true }],
      total: 1,
    });

    const { personas, grupo } = await listarPersonasDelGrupo(10, { pagina: 1, limite: 20 }, ESTUDIANTE);

    expect(personas).toEqual([{ id: 2, nombre: 'Ana', esResponsable: true }]);
    expect(grupo.puedeGestionar).toBe(false);
  });

  test('un trabajador sí ve los emails', async () => {
    grupoRepository.listarPersonas.mockResolvedValue({
      personas: [{ id: 2, nombre: 'Ana', email: 'ana@tumo.world', esResponsable: true }],
      total: 1,
    });

    const { personas } = await listarPersonasDelGrupo(10, { pagina: 1, limite: 20 }, TUTOR);

    expect(personas[0].email).toBe('ana@tumo.world');
  });

  test('un estudiante que no está en el grupo no lo puede ver: 403', async () => {
    grupoRepository.esIntegrante.mockResolvedValue(false);

    await expect(listarPersonasDelGrupo(10, { pagina: 1, limite: 20 }, ESTUDIANTE)).rejects.toMatchObject({
      statusCode: 403,
      code: 'SIN_PERMISO_GRUPO',
    });
    expect(grupoRepository.listarPersonas).not.toHaveBeenCalled();
  });

  test('si el grupo no existe: 404', async () => {
    grupoRepository.buscarPorId.mockResolvedValue(null);

    await expect(listarPersonasDelGrupo(99, { pagina: 1, limite: 20 }, ADMIN)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});
