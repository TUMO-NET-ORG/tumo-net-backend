jest.mock('../../src/server/v1/repositories/usuario.repository');
jest.mock('../../src/server/v1/repositories/auth.repository');
jest.mock('../../src/server/v1/repositories/grupo.repository');
jest.mock('../../src/server/v1/repositories/turno.repository');
jest.mock('../../src/server/v1/services/mail.service');

const argon2 = require('argon2');
const usuarioRepository = require('../../src/server/v1/repositories/usuario.repository');
const grupoRepository = require('../../src/server/v1/repositories/grupo.repository');
const mailService = require('../../src/server/v1/services/mail.service');
const {
  cambiarEstadoPorAdmin,
  crearUsuarioPorAdmin,
  editarUsuarioPorAdmin,
  generarPasswordTemporal,
  listarUsuarios,
  restablecerPasswordPorAdmin,
  solicitarCambioEmailPorAdmin,
  darDeAltaUsuario,
  obtenerUsuarioPorAdmin,
} = require('../../src/server/v1/services/usuario.service');

const authRepository = require('../../src/server/v1/repositories/auth.repository');


const turnoRepositoryMock = require('../../src/server/v1/repositories/turno.repository');
beforeEach(() => {
  turnoRepositoryMock.buscarIdsExistentes.mockImplementation(async (ids) => ids);
  turnoRepositoryMock.listarDeUsuario.mockResolvedValue([]);
  turnoRepositoryMock.referenciasPorUsuario.mockResolvedValue({});
  grupoRepository.buscarGruposDeTurnoDondeEsUnicoResponsable.mockResolvedValue([]);
});

// Quien hace el cambio (req.usuario), según su rol.
const ACTORES = {
  superadmin: { id: 100, rol: 'superadmin' },
  administrador: { id: 1, rol: 'administrador' },
  staff: { id: 2, rol: 'staff' },
  tutor: { id: 3, rol: 'tutor' },
  lider_taller: { id: 4, rol: 'lider_taller' },
};

function datosAlta(cambios = {}) {
  return {
    nombre: 'Lucía',
    apellido: 'Gómez',
    documento: '45678905',
    email: 'lucia@tumo.world',
    rol: 'tutor',
    ...cambios,
  };
}

function usuarioCreado(cambios = {}) {
  return {
    id: 15,
    nombre: 'Lucía',
    apellido: 'Gómez',
    documento: '45678905',
    email: 'lucia@tumo.world',
    rol: 'tutor',
    estado: 'pendiente_verificacion',
    ...cambios,
  };
}

function errorDuplicado(indice) {
  const error = new Error(`Duplicate entry 'x' for key 'usuarios.${indice}'`);
  error.code = 'ER_DUP_ENTRY';
  error.sqlMessage = error.message;
  return error;
}

describe('crearUsuarioPorAdmin (CU01 – alta individual, RF1)', () => {
  beforeEach(() => {
    usuarioRepository.buscarIdsPorCodigo.mockResolvedValue({ id_rol: 4, id_estado: 4 });
    usuarioRepository.crearPendientePorAdmin.mockResolvedValue(usuarioCreado());
  });

  test('crea el usuario pendiente con el rol indicado y lo devuelve', async () => {
    const usuario = await crearUsuarioPorAdmin(datosAlta(), ACTORES.administrador);

    expect(usuarioRepository.buscarIdsPorCodigo).toHaveBeenCalledWith('tutor', 'pendiente_verificacion');
    expect(usuarioRepository.crearPendientePorAdmin).toHaveBeenCalledWith(
      expect.objectContaining({
        nombre: 'Lucía',
        email: 'lucia@tumo.world',
        idRol: 4,
        idEstado: 4,
      }),
    );
    expect(usuario).toEqual(usuarioCreado());
  });

  test('guarda la contraseña con hash argon2, nunca en texto plano (RNF07)', async () => {
    await crearUsuarioPorAdmin(datosAlta(), ACTORES.administrador);

    const guardado = usuarioRepository.crearPendientePorAdmin.mock.calls[0][0];
    expect(guardado).not.toHaveProperty('password');
    expect(JSON.stringify(guardado)).not.toContain('Inicial12345');
    expect(guardado.passwordHash).toMatch(/^\$argon2/);
  });

  test('la invitación vence a las 48 horas', async () => {
    const antes = Date.now();
    await crearUsuarioPorAdmin(datosAlta(), ACTORES.administrador);

    const { invitacion } = usuarioRepository.crearPendientePorAdmin.mock.calls[0][0];
    expect(invitacion.fechaExpiracion.getTime()).toBeGreaterThanOrEqual(antes + 48 * 60 * 60 * 1000);
    expect(invitacion.fechaExpiracion.getTime()).toBeLessThanOrEqual(Date.now() + 48 * 60 * 60 * 1000);
  });

  test('guarda la invitación junto con el usuario (misma transacción) y solo su hash', async () => {
    await crearUsuarioPorAdmin(datosAlta(), ACTORES.administrador);

    const { invitacion } = usuarioRepository.crearPendientePorAdmin.mock.calls[0][0];
    const [, tokenEnviado] = mailService.enviarEnlaceAccion.mock.calls[0];
    expect(invitacion.tokenHash).toBe(
      require('crypto').createHash('sha256').update(tokenEnviado).digest('hex'),
    );
    expect(invitacion.tokenHash).not.toBe(tokenEnviado);
    // Ya no se crea en un paso aparte, después del usuario.
    expect(authRepository.crearTokenAccion).not.toHaveBeenCalled();
  });

  test('si falla el mail responde 502, pero la cuenta queda creada con su invitación', async () => {
    mailService.enviarEnlaceAccion.mockRejectedValueOnce(new Error('SMTP caído'));

    await expect(crearUsuarioPorAdmin(datosAlta(), ACTORES.administrador)).rejects.toMatchObject({
      statusCode: 502,
      code: 'INVITACION_NO_ENVIADA',
    });
    expect(usuarioRepository.crearPendientePorAdmin).toHaveBeenCalledWith(
      expect.objectContaining({ invitacion: expect.any(Object) }),
    );
  });

  test('envía una invitación por mail', async () => {
    await crearUsuarioPorAdmin(datosAlta(), ACTORES.administrador);

    expect(mailService.enviarEnlaceAccion).toHaveBeenCalledWith(
      'lucia@tumo.world',
      expect.any(String),
      'invitacion',
    );
  });

  test('con un email ya registrado responde 409 EMAIL_DUPLICADO', async () => {
    usuarioRepository.crearPendientePorAdmin.mockRejectedValue(errorDuplicado('uk_usuario_email'));

    await expect(crearUsuarioPorAdmin(datosAlta(), ACTORES.administrador)).rejects.toMatchObject({
      statusCode: 409,
      code: 'EMAIL_DUPLICADO',
    });
  });

  test('con un documento ya registrado responde 409 DOCUMENTO_DUPLICADO', async () => {
    usuarioRepository.crearPendientePorAdmin.mockRejectedValue(errorDuplicado('uk_usuario_documento'));

    await expect(crearUsuarioPorAdmin(datosAlta(), ACTORES.administrador)).rejects.toMatchObject({
      statusCode: 409,
      code: 'DOCUMENTO_DUPLICADO',
    });
  });

  test('si el rol no existe en la base responde 400 ROL_INVALIDO', async () => {
    usuarioRepository.buscarIdsPorCodigo.mockResolvedValue({ id_rol: null, id_estado: 1 });

    await expect(crearUsuarioPorAdmin(datosAlta(), ACTORES.administrador)).rejects.toMatchObject({
      statusCode: 400,
      code: 'ROL_INVALIDO',
    });
    expect(usuarioRepository.crearPendientePorAdmin).not.toHaveBeenCalled();
  });

  test('si falta el estado pendiente en la base responde 500 de configuración', async () => {
    usuarioRepository.buscarIdsPorCodigo.mockResolvedValue({ id_rol: 4, id_estado: null });

    await expect(crearUsuarioPorAdmin(datosAlta(), ACTORES.administrador)).rejects.toMatchObject({
      statusCode: 500,
      code: 'CONFIGURACION_USUARIO_INCOMPLETA',
    });
  });

  test('propaga los errores inesperados de la base', async () => {
    usuarioRepository.crearPendientePorAdmin.mockRejectedValue(new Error('conexión perdida'));

    await expect(crearUsuarioPorAdmin(datosAlta(), ACTORES.administrador)).rejects.toThrow('conexión perdida');
  });

  test.each([
    ['staff', 'staff'],
    // staff, tutor y líder de taller están en el mismo nivel
    ['staff', 'tutor'],
    ['tutor', 'lider_taller'],
    ['lider_taller', 'staff'],
    ['tutor', 'estudiante'],
    ['administrador', 'administrador'],
    ['superadmin', 'superadmin'],
  ])('%s puede crear un usuario %s (rol igual o inferior)', async (actor, rol) => {
    const turnos = rol === 'estudiante' ? [1] : [];
    await crearUsuarioPorAdmin(datosAlta({ rol, turnos }), ACTORES[actor]);

    expect(usuarioRepository.crearPendientePorAdmin).toHaveBeenCalled();
  });

  test('con un rol que no existe responde 400 ROL_INVALIDO (no 403)', async () => {
    await expect(
      crearUsuarioPorAdmin(datosAlta({ rol: 'xyz' }), ACTORES.superadmin),
    ).rejects.toMatchObject({ statusCode: 400, code: 'ROL_INVALIDO' });
    expect(usuarioRepository.crearPendientePorAdmin).not.toHaveBeenCalled();
  });

  test.each([
    ['tutor', 'administrador'],
    ['staff', 'administrador'],
    ['administrador', 'superadmin'],
  ])('%s no puede crear un usuario %s: 403 ROL_SUPERIOR', async (actor, rol) => {
    await expect(
      crearUsuarioPorAdmin(datosAlta({ rol }), ACTORES[actor]),
    ).rejects.toMatchObject({ statusCode: 403, code: 'ROL_SUPERIOR' });
    expect(usuarioRepository.crearPendientePorAdmin).not.toHaveBeenCalled();
  });

  test.each(['staff', 'lider_taller'])('%s no puede crear estudiantes: 403 SIN_PERMISO', async (actor) => {
    await expect(
      crearUsuarioPorAdmin(datosAlta({ rol: 'estudiante', turnos: [1] }), ACTORES[actor]),
    ).rejects.toMatchObject({ statusCode: 403, code: 'SIN_PERMISO' });
    expect(usuarioRepository.crearPendientePorAdmin).not.toHaveBeenCalled();
  });

  test.each([
    ['tutor', true],
    ['lider_taller', true],
    ['staff', false],
    ['administrador', false],
  ])('un %s nuevo es responsable de los grupos de turno: %s', async (rol, esperado) => {
    await crearUsuarioPorAdmin(datosAlta({ rol }), ACTORES.superadmin);

    expect(usuarioRepository.crearPendientePorAdmin).toHaveBeenCalledWith(
      expect.objectContaining({ responsableDeTurnos: esperado }),
    );
  });
});

describe('editarUsuarioPorAdmin (CU01 – edición por el administrador, RF1)', () => {
  const admin = { id: 1, rol: 'administrador' };

  beforeEach(() => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado());
    usuarioRepository.buscarIdsPorCodigo.mockResolvedValue({ id_rol: 2, id_estado: 1 });
    usuarioRepository.actualizar.mockResolvedValue(usuarioCreado({ nombre: 'Lucía María' }));
  });

  test('actualiza los datos indicados y devuelve el usuario', async () => {
    const usuario = await editarUsuarioPorAdmin(15, { nombre: 'Lucía María' }, admin);

    expect(usuarioRepository.actualizar).toHaveBeenCalledWith(15, { nombre: 'Lucía María' }, undefined, undefined);
    expect(usuarioRepository.buscarIdsPorCodigo).not.toHaveBeenCalled();
    expect(usuario.nombre).toBe('Lucía María');
  });

  test('traduce el rol a su id; un tutor que pasa a estudiante sale de los grupos de turno', async () => {
    grupoRepository.buscarGruposDondeEsResponsable.mockResolvedValue([]);

    await editarUsuarioPorAdmin(15, { rol: 'estudiante', turnos: [1], email: 'otra@tumo.world' }, admin);

    expect(usuarioRepository.buscarIdsPorCodigo).toHaveBeenCalledWith('estudiante', 'activo');
    expect(usuarioRepository.actualizar).toHaveBeenCalledWith(15, {
      email: 'otra@tumo.world',
      idRol: 2,
    }, [1], 'quitar');
  });

  test('no deja pasar a estudiante a quien es responsable de algún grupo personalizado', async () => {
    const grupos = [{ id: 7, nombre: 'Robótica' }];
    grupoRepository.buscarGruposDondeEsResponsable.mockResolvedValue(grupos);

    await expect(editarUsuarioPorAdmin(15, { rol: 'estudiante', turnos: [1] }, admin)).rejects.toMatchObject({
      statusCode: 409,
      code: 'RESPONSABLE_DE_GRUPOS',
      extra: { grupos },
    });
    expect(grupoRepository.buscarGruposDondeEsResponsable).toHaveBeenCalledWith(15, { soloPersonalizados: true });
    expect(usuarioRepository.actualizar).not.toHaveBeenCalled();
  });

  test.each(['staff', 'tutor', 'administrador'])(
    'pasar a %s no mira los grupos: sigue pudiendo ser responsable',
    async (rol) => {
      await editarUsuarioPorAdmin(15, { rol }, admin);

      expect(grupoRepository.buscarGruposDondeEsResponsable).not.toHaveBeenCalled();
      expect(usuarioRepository.actualizar).toHaveBeenCalled();
    },
  );

  test('si el usuario no existe responde 404 y no actualiza', async () => {
    usuarioRepository.buscarPorId.mockResolvedValue(undefined);

    await expect(editarUsuarioPorAdmin(99, { nombre: 'X' }, admin)).rejects.toMatchObject({
      statusCode: 404,
      code: 'USUARIO_NO_ENCONTRADO',
    });
    expect(usuarioRepository.actualizar).not.toHaveBeenCalled();
  });

  test('con un email de otro usuario responde 409 EMAIL_DUPLICADO', async () => {
    usuarioRepository.actualizar.mockRejectedValue(errorDuplicado('uk_usuario_email'));

    await expect(
      editarUsuarioPorAdmin(15, { email: 'ana@tumo.world' }, admin),
    ).rejects.toMatchObject({ statusCode: 409, code: 'EMAIL_DUPLICADO' });
  });

  test('con un documento de otro usuario responde 409 DOCUMENTO_DUPLICADO', async () => {
    usuarioRepository.actualizar.mockRejectedValue(errorDuplicado('uk_usuario_documento'));

    await expect(
      editarUsuarioPorAdmin(15, { documento: '12345672' }, admin),
    ).rejects.toMatchObject({ statusCode: 409, code: 'DOCUMENTO_DUPLICADO' });
  });

  test('si el rol no existe en la base responde 400 ROL_INVALIDO', async () => {
    usuarioRepository.buscarIdsPorCodigo.mockResolvedValue({ id_rol: null, id_estado: 1 });

    await expect(editarUsuarioPorAdmin(15, { rol: 'staff' }, admin)).rejects.toMatchObject({
      statusCode: 400,
      code: 'ROL_INVALIDO',
    });
    expect(usuarioRepository.actualizar).not.toHaveBeenCalled();
  });

  test('el administrador no puede quitarse a sí mismo el rol (AUTO_CAMBIO_ROL)', async () => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ id: 1, rol: 'administrador' }));

    await expect(editarUsuarioPorAdmin(1, { rol: 'staff' }, admin)).rejects.toMatchObject({
      statusCode: 400,
      code: 'AUTO_CAMBIO_ROL',
    });
    expect(usuarioRepository.actualizar).not.toHaveBeenCalled();
  });

  test('el administrador sí puede editar sus otros datos', async () => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ id: 1, rol: 'administrador' }));

    await editarUsuarioPorAdmin(1, { nombre: 'Admin', rol: 'administrador' }, admin);

    expect(usuarioRepository.actualizar).toHaveBeenCalled();
  });

  describe('jerarquía de roles', () => {
    test('un tutor puede pasar a un estudiante a tutor: pierde el turno y es responsable de los grupos de turno', async () => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'estudiante' }));

      await editarUsuarioPorAdmin(15, { rol: 'tutor' }, ACTORES.tutor);

      expect(usuarioRepository.actualizar).toHaveBeenCalledWith(15, { idRol: 2 }, [], 'agregar');
    });

    test('un tutor no puede asignar un rol superior al suyo: 403 ROL_SUPERIOR', async () => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'estudiante' }));

      await expect(
        editarUsuarioPorAdmin(15, { rol: 'administrador' }, ACTORES.tutor),
      ).rejects.toMatchObject({ statusCode: 403, code: 'ROL_SUPERIOR' });
      expect(usuarioRepository.actualizar).not.toHaveBeenCalled();
    });

    test('nadie puede editar a un usuario con rol superior: 403 ROL_SUPERIOR', async () => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'superadmin' }));

      await expect(
        editarUsuarioPorAdmin(15, { nombre: 'X' }, admin),
      ).rejects.toMatchObject({ statusCode: 403, code: 'ROL_SUPERIOR' });
      expect(usuarioRepository.actualizar).not.toHaveBeenCalled();
    });

    test('un administrador puede editar los datos de otro administrador', async () => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'administrador' }));

      await editarUsuarioPorAdmin(15, { nombre: 'Otro' }, admin);

      expect(usuarioRepository.actualizar).toHaveBeenCalledWith(15, { nombre: 'Otro' }, undefined, undefined);
    });

    test('un tutor puede editar los datos de un estudiante', async () => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'estudiante' }));

      await editarUsuarioPorAdmin(15, { nombre: 'Otro' }, ACTORES.tutor);

      expect(usuarioRepository.actualizar).toHaveBeenCalledWith(15, { nombre: 'Otro' }, undefined, undefined);
    });

    test.each(['staff', 'lider_taller'])('%s no puede editar nada de un estudiante: 403 SIN_PERMISO', async (actor) => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'estudiante' }));

      await expect(
        editarUsuarioPorAdmin(15, { nombre: 'Otro' }, ACTORES[actor]),
      ).rejects.toMatchObject({ statusCode: 403, code: 'SIN_PERMISO' });
      await expect(
        editarUsuarioPorAdmin(15, { turnos: [2] }, ACTORES[actor]),
      ).rejects.toMatchObject({ statusCode: 403, code: 'SIN_PERMISO' });
      expect(usuarioRepository.actualizar).not.toHaveBeenCalled();
    });

    test('staff no puede editar los datos de un trabajador: 403 SIN_PERMISO', async () => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'tutor' }));

      await expect(
        editarUsuarioPorAdmin(15, { nombre: 'Otro' }, ACTORES.staff),
      ).rejects.toMatchObject({ statusCode: 403, code: 'SIN_PERMISO' });
      expect(usuarioRepository.actualizar).not.toHaveBeenCalled();
    });

    test('staff puede cambiar el rol de un tutor (mismo nivel): deja de ser responsable de los grupos de turno', async () => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'tutor' }));

      await editarUsuarioPorAdmin(15, { rol: 'staff' }, ACTORES.staff);

      expect(grupoRepository.buscarGruposDeTurnoDondeEsUnicoResponsable).toHaveBeenCalledWith(15);
      expect(usuarioRepository.actualizar).toHaveBeenCalledWith(15, { idRol: 2 }, undefined, 'quitar');
    });

    test('un tutor que es el único responsable de un grupo de turno no puede dejar de ser tutor: 409', async () => {
      const grupos = [{ id: 20, nombre: 'Turno G1 - Martes' }];
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'tutor' }));
      grupoRepository.buscarGruposDeTurnoDondeEsUnicoResponsable.mockResolvedValue(grupos);

      await expect(
        editarUsuarioPorAdmin(15, { rol: 'staff' }, ACTORES.administrador),
      ).rejects.toMatchObject({ statusCode: 409, code: 'UNICO_RESPONSABLE_DE_GRUPOS', extra: { grupos } });
      expect(usuarioRepository.actualizar).not.toHaveBeenCalled();
    });

    test('pasar de tutor a líder de taller no cambia los grupos de turno', async () => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'tutor' }));

      await editarUsuarioPorAdmin(15, { rol: 'lider_taller' }, ACTORES.administrador);

      expect(usuarioRepository.actualizar).toHaveBeenCalledWith(15, { idRol: 2 }, undefined, undefined);
    });

    test('no se le puede quitar el rol al único superadmin activo: 400 ULTIMO_SUPERADMIN', async () => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'superadmin' }));
      usuarioRepository.contarSuperadminsActivos.mockResolvedValue(0);

      await expect(
        editarUsuarioPorAdmin(15, { rol: 'administrador' }, ACTORES.superadmin),
      ).rejects.toMatchObject({ statusCode: 400, code: 'ULTIMO_SUPERADMIN' });
      expect(usuarioRepository.contarSuperadminsActivos).toHaveBeenCalledWith(15);
      expect(usuarioRepository.actualizar).not.toHaveBeenCalled();
    });

    test('si hay otro superadmin activo sí se le puede quitar el rol', async () => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'superadmin' }));
      usuarioRepository.contarSuperadminsActivos.mockResolvedValue(1);

      await editarUsuarioPorAdmin(15, { rol: 'administrador' }, ACTORES.superadmin);

      expect(usuarioRepository.actualizar).toHaveBeenCalled();
    });
  });
});

describe('listarUsuarios (CU01 – listado, flujo principal paso 2)', () => {
  test('calcula offset y totalPaginas y pasa los filtros al repositorio', async () => {
    usuarioRepository.listar.mockResolvedValue({ usuarios: [usuarioCreado()], total: 45 });

    const resultado = await listarUsuarios({
      busqueda: 'lucia',
      rol: 'tutor',
      estado: 'activo',
      pagina: 3,
      tamanioPagina: 20,
    });

    expect(usuarioRepository.listar).toHaveBeenCalledWith({
      busqueda: 'lucia',
      rol: 'tutor',
      estado: 'activo',
      limite: 20,
      offset: 40,
    });
    expect(resultado).toEqual({
      usuarios: [usuarioCreado({ turnos: [] })],
      paginacion: { pagina: 3, tamanioPagina: 20, total: 45, totalPaginas: 3 },
    });
  });

  test('agrega las referencias de los turnos de cada usuario (CU18)', async () => {
    usuarioRepository.listar.mockResolvedValue({
      usuarios: [usuarioCreado({ id: 15 }), usuarioCreado({ id: 16 })],
      total: 2,
    });
    turnoRepositoryMock.referenciasPorUsuario.mockResolvedValue({ 15: ['G1', 'G2'] });

    const { usuarios } = await listarUsuarios({ pagina: 1, tamanioPagina: 20 });

    expect(turnoRepositoryMock.referenciasPorUsuario).toHaveBeenCalledWith([15, 16]);
    expect(usuarios[0].turnos).toEqual(['G1', 'G2']);
    expect(usuarios[1].turnos).toEqual([]);
  });

  test('una página fuera de rango devuelve lista vacía con el total real', async () => {
    usuarioRepository.listar.mockResolvedValue({ usuarios: [], total: 5 });

    const resultado = await listarUsuarios({ pagina: 4, tamanioPagina: 5 });

    expect(usuarioRepository.listar).toHaveBeenCalledWith(
      expect.objectContaining({ limite: 5, offset: 15 }),
    );
    expect(resultado.usuarios).toEqual([]);
    expect(resultado.paginacion).toEqual({ pagina: 4, tamanioPagina: 5, total: 5, totalPaginas: 1 });
  });

  test('sin resultados informa 0 páginas', async () => {
    usuarioRepository.listar.mockResolvedValue({ usuarios: [], total: 0 });

    const resultado = await listarUsuarios({ pagina: 1, tamanioPagina: 20 });

    expect(resultado.paginacion).toMatchObject({ total: 0, totalPaginas: 0 });
  });
});

describe('cambiarEstadoPorAdmin (CU01 – flujo 3.b, RF2)', () => {
  const admin = { id: 1, rol: 'administrador' };

  beforeEach(() => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado());
    usuarioRepository.buscarIdEstadoPorCodigo.mockResolvedValue(3);
  });

  test.each(['activo', 'inactivo', 'suspendido'])(
    'cambia el estado a %s con un UPDATE y devuelve el usuario',
    async (estado) => {
      usuarioRepository.actualizarEstado.mockResolvedValue(usuarioCreado({ estado }));

      const usuario = await cambiarEstadoPorAdmin(15, estado, admin);

      expect(usuarioRepository.buscarIdEstadoPorCodigo).toHaveBeenCalledWith(estado);
      expect(usuarioRepository.actualizarEstado).toHaveBeenCalledWith(15, 3);
      expect(usuario.estado).toBe(estado);
    },
  );

  test('al dar de baja usa la transacción que también lo saca de sus grupos', async () => {
    usuarioRepository.darDeBajaYQuitarDeGrupos.mockResolvedValue({
      usuario: usuarioCreado({ estado: 'dado_de_baja' }),
    });

    const usuario = await cambiarEstadoPorAdmin(15, 'dado_de_baja', admin);

    expect(usuarioRepository.darDeBajaYQuitarDeGrupos).toHaveBeenCalledWith(15, 3);
    expect(usuarioRepository.actualizarEstado).not.toHaveBeenCalled();
    expect(usuario.estado).toBe('dado_de_baja');
  });

  test('si es el único responsable de algún grupo responde 409 con esos grupos', async () => {
    const grupos = [{ id: 7, nombre: 'Robótica' }, { id: 9, nombre: 'Diseño 3D' }];
    usuarioRepository.darDeBajaYQuitarDeGrupos.mockResolvedValue({
      gruposSinOtroResponsable: grupos,
    });

    await expect(cambiarEstadoPorAdmin(15, 'dado_de_baja', admin)).rejects.toMatchObject({
      statusCode: 409,
      code: 'UNICO_RESPONSABLE_DE_GRUPOS',
      message: expect.stringContaining('Robótica, Diseño 3D'),
      extra: { grupos },
    });
  });

  test.each(['activo', 'inactivo', 'suspendido'])(
    'al pasar a %s no lo saca de sus grupos',
    async (estado) => {
      usuarioRepository.actualizarEstado.mockResolvedValue(usuarioCreado({ estado }));

      await cambiarEstadoPorAdmin(15, estado, admin);

      expect(usuarioRepository.darDeBajaYQuitarDeGrupos).not.toHaveBeenCalled();
    },
  );

  test('staff puede suspender a un tutor', async () => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'tutor' }));
    usuarioRepository.actualizarEstado.mockResolvedValue(usuarioCreado({ estado: 'suspendido' }));

    await cambiarEstadoPorAdmin(15, 'suspendido', ACTORES.staff);

    expect(usuarioRepository.actualizarEstado).toHaveBeenCalledWith(15, 3);
  });

  test('un tutor puede suspender a un staff (mismo nivel)', async () => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'staff' }));
    usuarioRepository.actualizarEstado.mockResolvedValue(usuarioCreado({ estado: 'suspendido' }));

    await cambiarEstadoPorAdmin(15, 'suspendido', ACTORES.tutor);

    expect(usuarioRepository.actualizarEstado).toHaveBeenCalledWith(15, 3);
  });

  test('un tutor no puede cambiar el estado de un administrador: 403 ROL_SUPERIOR', async () => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'administrador' }));

    await expect(cambiarEstadoPorAdmin(15, 'suspendido', ACTORES.tutor)).rejects.toMatchObject({
      statusCode: 403,
      code: 'ROL_SUPERIOR',
    });
    expect(usuarioRepository.actualizarEstado).not.toHaveBeenCalled();
  });

  test.each(['staff', 'lider_taller'])('%s no puede cambiar el estado de un estudiante: 403 SIN_PERMISO', async (actor) => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'estudiante' }));

    await expect(cambiarEstadoPorAdmin(15, 'suspendido', ACTORES[actor])).rejects.toMatchObject({
      statusCode: 403,
      code: 'SIN_PERMISO',
    });
  });

  test.each([
    ['un tutor', 'tutor', 'agregarComoResponsableDeTurnos'],
    ['un estudiante', 'estudiante', 'agregarAGruposDeTurnos'],
  ])('al reactivar a %s dado de baja vuelve a sus grupos de turno', async (_caso, rol, funcion) => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol, estado: 'dado_de_baja' }));
    usuarioRepository.actualizarEstado.mockResolvedValue(usuarioCreado({ rol, estado: 'activo' }));
    turnoRepositoryMock.listarDeUsuario.mockResolvedValue([{ id: 7, referencia: 'G1', nombre: 'Martes' }]);

    await cambiarEstadoPorAdmin(15, 'activo', ACTORES.administrador);

    expect(grupoRepository[funcion]).toHaveBeenCalled();
    if (rol === 'estudiante') {
      expect(grupoRepository.agregarAGruposDeTurnos).toHaveBeenCalledWith(null, 15, [7]);
    } else {
      expect(grupoRepository.agregarComoResponsableDeTurnos).toHaveBeenCalledWith(null, 15);
    }
  });

  test('al reactivar a alguien que estaba suspendido no se tocan los grupos', async () => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'tutor', estado: 'suspendido' }));
    usuarioRepository.actualizarEstado.mockResolvedValue(usuarioCreado({ estado: 'activo' }));

    await cambiarEstadoPorAdmin(15, 'activo', ACTORES.administrador);

    expect(grupoRepository.agregarComoResponsableDeTurnos).not.toHaveBeenCalled();
  });

  test.each(['suspendido', 'inactivo', 'dado_de_baja'])(
    'el único superadmin activo no puede pasar a %s: 400 ULTIMO_SUPERADMIN',
    async (estado) => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'superadmin' }));
      usuarioRepository.contarSuperadminsActivos.mockResolvedValue(0);

      await expect(cambiarEstadoPorAdmin(15, estado, ACTORES.superadmin)).rejects.toMatchObject({
        statusCode: 400,
        code: 'ULTIMO_SUPERADMIN',
      });
      expect(usuarioRepository.actualizarEstado).not.toHaveBeenCalled();
      expect(usuarioRepository.darDeBajaYQuitarDeGrupos).not.toHaveBeenCalled();
    },
  );

  test('reactivar a un superadmin no consulta cuántos quedan', async () => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'superadmin', estado: 'suspendido' }));
    usuarioRepository.actualizarEstado.mockResolvedValue(usuarioCreado({ rol: 'superadmin' }));

    await cambiarEstadoPorAdmin(15, 'activo', ACTORES.superadmin);

    expect(usuarioRepository.contarSuperadminsActivos).not.toHaveBeenCalled();
    expect(usuarioRepository.actualizarEstado).toHaveBeenCalled();
  });

  test('el administrador no puede cambiar su propio estado', async () => {
    await expect(cambiarEstadoPorAdmin(1, 'inactivo', admin)).rejects.toMatchObject({
      statusCode: 400,
      code: 'AUTO_CAMBIO_ESTADO',
    });
    expect(usuarioRepository.actualizarEstado).not.toHaveBeenCalled();
  });

  test('si el usuario no existe responde 404', async () => {
    usuarioRepository.buscarPorId.mockResolvedValue(undefined);

    await expect(cambiarEstadoPorAdmin(99, 'suspendido', admin)).rejects.toMatchObject({
      statusCode: 404,
      code: 'USUARIO_NO_ENCONTRADO',
    });
    expect(usuarioRepository.actualizarEstado).not.toHaveBeenCalled();
  });

  test('si el estado no existe en la base responde 400 ESTADO_INVALIDO', async () => {
    usuarioRepository.buscarIdEstadoPorCodigo.mockResolvedValue(null);

    await expect(cambiarEstadoPorAdmin(15, 'dado_de_baja', admin)).rejects.toMatchObject({
      statusCode: 400,
      code: 'ESTADO_INVALIDO',
    });
    expect(usuarioRepository.actualizarEstado).not.toHaveBeenCalled();
  });
});

describe('generarPasswordTemporal (CU01 – flujo 3.a)', () => {
  const { passwordSchema } = require('../../src/server/v1/validators/password.validator');

  test('genera 16 caracteres sin caracteres ambiguos y cumple la política (RNF07)', () => {
    for (let i = 0; i < 200; i += 1) {
      const password = generarPasswordTemporal();

      expect(password).toHaveLength(16);
      expect(password).toMatch(/^[A-HJ-NP-Za-km-z2-9]+$/);
      expect(password).toMatch(/[A-Z]/);
      expect(password).toMatch(/[a-z]/);
      expect(password).toMatch(/\d/);
      expect(passwordSchema.validate(password).error).toBeUndefined();
    }
  });

  test('es aleatoria: no se repite', () => {
    const generadas = new Set(Array.from({ length: 500 }, () => generarPasswordTemporal()));

    expect(generadas.size).toBe(500);
  });
});

describe('restablecerPasswordPorAdmin (CU01 – flujo 3.a, RF4)', () => {
  const admin = { id: 1, rol: 'administrador' };

  beforeEach(() => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado());
    usuarioRepository.restablecerPasswordTemporal.mockResolvedValue(usuarioCreado());
  });

  test('devuelve la temporal y guarda solo su hash argon2 (RNF07)', async () => {
    const { usuario, passwordTemporal } = await restablecerPasswordPorAdmin(15, admin);

    const [id, hash] = usuarioRepository.restablecerPasswordTemporal.mock.calls[0];
    expect(id).toBe(15);
    expect(hash).toMatch(/^\$argon2/);
    expect(hash).not.toContain(passwordTemporal);
    await expect(argon2.verify(hash, passwordTemporal)).resolves.toBe(true);
    expect(usuario).toEqual(usuarioCreado());
  });

  test('cada restablecimiento genera una temporal distinta', async () => {
    const primera = await restablecerPasswordPorAdmin(15, admin);
    const segunda = await restablecerPasswordPorAdmin(15, admin);

    expect(primera.passwordTemporal).not.toBe(segunda.passwordTemporal);
  });

  test('un tutor puede restablecer la contraseña de un estudiante', async () => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'estudiante' }));

    await restablecerPasswordPorAdmin(15, ACTORES.tutor);

    expect(usuarioRepository.restablecerPasswordTemporal).toHaveBeenCalled();
  });

  test.each(['staff', 'lider_taller'])('%s no puede restablecer la de un estudiante: 403 SIN_PERMISO', async (actor) => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'estudiante' }));

    await expect(restablecerPasswordPorAdmin(15, ACTORES[actor])).rejects.toMatchObject({
      statusCode: 403,
      code: 'SIN_PERMISO',
    });
    expect(usuarioRepository.restablecerPasswordTemporal).not.toHaveBeenCalled();
  });

  test('staff no puede restablecer la contraseña de un trabajador: 403 SIN_PERMISO', async () => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'tutor' }));

    await expect(restablecerPasswordPorAdmin(15, ACTORES.staff)).rejects.toMatchObject({
      statusCode: 403,
      code: 'SIN_PERMISO',
    });
    expect(usuarioRepository.restablecerPasswordTemporal).not.toHaveBeenCalled();
  });

  test('un administrador no puede restablecer la de un superadmin: 403 ROL_SUPERIOR', async () => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'superadmin' }));

    await expect(restablecerPasswordPorAdmin(15, admin)).rejects.toMatchObject({
      statusCode: 403,
      code: 'ROL_SUPERIOR',
    });
    expect(usuarioRepository.restablecerPasswordTemporal).not.toHaveBeenCalled();
  });

  test('el administrador no puede restablecer su propia contraseña', async () => {
    await expect(restablecerPasswordPorAdmin(1, admin)).rejects.toMatchObject({
      statusCode: 400,
      code: 'AUTO_RESTABLECER_PASSWORD',
    });
    expect(usuarioRepository.restablecerPasswordTemporal).not.toHaveBeenCalled();
  });

  test('si el usuario no existe responde 404', async () => {
    usuarioRepository.buscarPorId.mockResolvedValue(undefined);

    await expect(restablecerPasswordPorAdmin(99, admin)).rejects.toMatchObject({
      statusCode: 404,
      code: 'USUARIO_NO_ENCONTRADO',
    });
    expect(usuarioRepository.restablecerPasswordTemporal).not.toHaveBeenCalled();
  });
});

describe('solicitarCambioEmailPorAdmin (jerarquía de roles)', () => {
  test('staff no puede cambiar el email de un trabajador: 403 SIN_PERMISO', async () => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'tutor' }));

    await expect(
      solicitarCambioEmailPorAdmin(15, 'nuevo@tumo.world', ACTORES.staff),
    ).rejects.toMatchObject({ statusCode: 403, code: 'SIN_PERMISO' });
    expect(authRepository.crearTokenAccion).not.toHaveBeenCalled();
  });

  test('un tutor puede cambiar el email de un estudiante', async () => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'estudiante' }));
    authRepository.buscarPorEmail.mockResolvedValue(undefined);

    await solicitarCambioEmailPorAdmin(15, 'nuevo@tumo.world', ACTORES.tutor);

    expect(authRepository.crearTokenAccion).toHaveBeenCalled();
    expect(mailService.enviarEnlaceAccion).toHaveBeenCalledWith('nuevo@tumo.world', expect.any(String), 'cambio_email');
  });
});

describe('turnos de los usuarios (CU18)', () => {
  const TURNO_G1 = { id: 1, referencia: 'G1', nombre: 'Martes y jueves de 17 a 19' };

  beforeEach(() => {
    usuarioRepository.buscarIdsPorCodigo.mockResolvedValue({ id_rol: 2, id_estado: 4 });
    usuarioRepository.crearPendientePorAdmin.mockResolvedValue(usuarioCreado());
    usuarioRepository.actualizar.mockResolvedValue(usuarioCreado());
  });

  describe('autorregistro', () => {
    const registro = {
      nombre: 'Ana', apellido: 'Pérez', documento: '12345672', email: 'ana@tumo.world',
      password: 'Contrasena123', aceptaTerminos: true, versionTerminos: '1.0', turnoId: 1,
    };

    test('guarda el estudiante con el turno elegido', async () => {
      usuarioRepository.crearConVerificacion.mockResolvedValue(usuarioCreado({ rol: 'estudiante' }));

      await darDeAltaUsuario(registro);

      const [guardado] = usuarioRepository.crearConVerificacion.mock.calls[0];
      expect(guardado.turnos).toEqual([1]);
      expect(guardado).not.toHaveProperty('turnoId');
    });

    test('con un turno que no existe responde 400 TURNOS_INEXISTENTES', async () => {
      turnoRepositoryMock.buscarIdsExistentes.mockResolvedValue([]);

      await expect(darDeAltaUsuario(registro)).rejects.toMatchObject({
        statusCode: 400,
        code: 'TURNOS_INEXISTENTES',
      });
      expect(usuarioRepository.crearConVerificacion).not.toHaveBeenCalled();
    });
  });

  describe('alta por un trabajador', () => {
    test('un estudiante sin turno: 400 TURNO_REQUERIDO', async () => {
      await expect(
        crearUsuarioPorAdmin(datosAlta({ rol: 'estudiante', turnos: [] }), ACTORES.administrador),
      ).rejects.toMatchObject({ statusCode: 400, code: 'TURNO_REQUERIDO' });
      expect(usuarioRepository.crearPendientePorAdmin).not.toHaveBeenCalled();
    });

    test('un estudiante con dos turnos: 400 UN_SOLO_TURNO', async () => {
      await expect(
        crearUsuarioPorAdmin(datosAlta({ rol: 'estudiante', turnos: [1, 2] }), ACTORES.administrador),
      ).rejects.toMatchObject({ statusCode: 400, code: 'UN_SOLO_TURNO' });
    });

    test.each(['tutor', 'administrador', 'superadmin'])('un %s elige el turno de un estudiante nuevo', async (actor) => {
      await crearUsuarioPorAdmin(datosAlta({ rol: 'estudiante', turnos: [1] }), ACTORES[actor]);

      expect(usuarioRepository.crearPendientePorAdmin).toHaveBeenCalledWith(
        expect.objectContaining({ turnos: [1] }),
      );
    });

    test('un trabajador no tiene turno: 400 TRABAJADOR_SIN_TURNO', async () => {
      await expect(
        crearUsuarioPorAdmin(datosAlta({ rol: 'staff', turnos: [1] }), ACTORES.administrador),
      ).rejects.toMatchObject({ statusCode: 400, code: 'TRABAJADOR_SIN_TURNO' });
      expect(usuarioRepository.crearPendientePorAdmin).not.toHaveBeenCalled();
    });

    test('un trabajador se crea sin turnos', async () => {
      await crearUsuarioPorAdmin(datosAlta({ rol: 'tutor', turnos: [] }), ACTORES.administrador);

      expect(usuarioRepository.crearPendientePorAdmin).toHaveBeenCalledWith(
        expect.objectContaining({ turnos: [] }),
      );
    });

    test('con un turno que no existe: 400 TURNOS_INEXISTENTES', async () => {
      turnoRepositoryMock.buscarIdsExistentes.mockResolvedValue([]);

      await expect(
        crearUsuarioPorAdmin(datosAlta({ rol: 'estudiante', turnos: [99] }), ACTORES.administrador),
      ).rejects.toMatchObject({ statusCode: 400, code: 'TURNOS_INEXISTENTES' });
    });
  });

  test('el detalle de un usuario incluye sus turnos', async () => {
    usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'estudiante' }));
    turnoRepositoryMock.listarDeUsuario.mockResolvedValue([TURNO_G1]);

    const usuario = await obtenerUsuarioPorAdmin(15);

    expect(usuario.turnos).toEqual([TURNO_G1]);
  });

  describe('edición', () => {
    test.each(['tutor', 'administrador'])('un %s cambia el turno de un estudiante', async (actor) => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'estudiante' }));

      await editarUsuarioPorAdmin(15, { turnos: [2] }, ACTORES[actor]);

      expect(usuarioRepository.actualizar).toHaveBeenCalledWith(15, {}, [2], undefined);
    });

    test.each(['staff', 'lider_taller'])('un %s no puede cambiar el turno de un estudiante: 403', async (actor) => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'estudiante' }));

      await expect(
        editarUsuarioPorAdmin(15, { turnos: [2] }, ACTORES[actor]),
      ).rejects.toMatchObject({ statusCode: 403, code: 'SIN_PERMISO' });
      expect(usuarioRepository.actualizar).not.toHaveBeenCalled();
    });

    test('a un estudiante no se le pueden dejar dos turnos: 400 UN_SOLO_TURNO', async () => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'estudiante' }));

      await expect(
        editarUsuarioPorAdmin(15, { turnos: [1, 2] }, ACTORES.superadmin),
      ).rejects.toMatchObject({ statusCode: 400, code: 'UN_SOLO_TURNO' });
    });

    test('a un trabajador no se le asignan turnos: 400 TRABAJADOR_SIN_TURNO', async () => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'staff' }));

      await expect(
        editarUsuarioPorAdmin(15, { turnos: [1] }, ACTORES.administrador),
      ).rejects.toMatchObject({ statusCode: 400, code: 'TRABAJADOR_SIN_TURNO' });
      expect(usuarioRepository.actualizar).not.toHaveBeenCalled();
    });

    test('pasar a estudiante sin indicar el turno: 400 TURNO_REQUERIDO', async () => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'staff' }));

      await expect(
        editarUsuarioPorAdmin(15, { rol: 'estudiante' }, ACTORES.administrador),
      ).rejects.toMatchObject({ statusCode: 400, code: 'TURNO_REQUERIDO' });
      expect(usuarioRepository.actualizar).not.toHaveBeenCalled();
    });

    test('pasar un staff a estudiante indicando su turno', async () => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'staff' }));
      grupoRepository.buscarGruposDondeEsResponsable.mockResolvedValue([]);

      await editarUsuarioPorAdmin(15, { rol: 'estudiante', turnos: [1] }, ACTORES.administrador);

      // Sale de los grupos de turno (por si era responsable extra) y entra al de su turno.
      expect(usuarioRepository.actualizar).toHaveBeenCalledWith(15, { idRol: 2 }, [1], 'quitar');
    });

    test('pasar un estudiante a staff: pierde su turno', async () => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'estudiante' }));

      await editarUsuarioPorAdmin(15, { rol: 'staff' }, ACTORES.administrador);

      expect(usuarioRepository.actualizar).toHaveBeenCalledWith(15, { idRol: 2 }, [], undefined);
    });

    test('la respuesta incluye los turnos actualizados', async () => {
      usuarioRepository.buscarPorId.mockResolvedValue(usuarioCreado({ rol: 'estudiante' }));
      turnoRepositoryMock.listarDeUsuario.mockResolvedValue([TURNO_G1]);

      const usuario = await editarUsuarioPorAdmin(15, { turnos: [1] }, ACTORES.administrador);

      expect(usuario.turnos).toEqual([TURNO_G1]);
    });
  });
});
