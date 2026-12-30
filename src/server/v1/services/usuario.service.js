const argon2 = require('argon2');
const crypto = require('crypto');
const AppError = require('../errors/AppError');
const usuarioRepository = require('../repositories/usuario.repository');
const authRepository = require('../repositories/auth.repository');
const grupoRepository = require('../repositories/grupo.repository');
const turnoRepository = require('../repositories/turno.repository');
const { ROLES_RESPONSABLE } = require('./grupo.service');
const { enviarCodigoVerificacion, enviarEnlaceAccion } = require('./mail.service');
const { generarCsv } = require('../utils/csv');
const {
  ROLES,
  ROLES_ADMINISTRADORES,
  ROLES_GESTION_ESTUDIANTES,
  ROLES_RESPONSABLES_DE_TURNO,
  rolIgualOInferior,
} = require('../utils/roles');
const { vencimientoInvitacion } = require('../utils/invitacion');

const DURACION_CODIGO_MINUTOS = 15;

// Contraseña temporal (CU01, flujo 3.a). Sin caracteres que se confunden al
// dictarla (0/O, 1/l/I). Siempre incluye mayúscula, minúscula y número, así
// cumple la política de RNF07.
const LARGO_PASSWORD_TEMPORAL = 16;
const MAYUSCULAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MINUSCULAS = 'abcdefghijkmnopqrstuvwxyz';
const DIGITOS = '23456789';
const CARACTERES_TEMPORAL = MAYUSCULAS + MINUSCULAS + DIGITOS;

function caracterAleatorio(caracteres) {
  return caracteres[crypto.randomInt(caracteres.length)];
}

function generarPasswordTemporal() {
  const caracteres = [
    caracterAleatorio(MAYUSCULAS),
    caracterAleatorio(MINUSCULAS),
    caracterAleatorio(DIGITOS),
  ];

  while (caracteres.length < LARGO_PASSWORD_TEMPORAL) {
    caracteres.push(caracterAleatorio(CARACTERES_TEMPORAL));
  }

  // Mezcla (Fisher-Yates) para que los obligatorios no queden al principio.
  for (let i = caracteres.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [caracteres[i], caracteres[j]] = [caracteres[j], caracteres[i]];
  }

  return caracteres.join('');
}

function generarCodigoVerificacion() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashearCodigo(codigo) {
  return crypto.createHash('sha256').update(codigo).digest('hex');
}

async function darDeAltaUsuario({ turnoId, ...datos }) {
  // El autorregistro crea siempre un estudiante, con el turno que eligió.
  const turnos = [turnoId];
  await validarTurnos('estudiante', turnos);

  const ids = await usuarioRepository.buscarIdsPorCodigo('estudiante', 'pendiente_verificacion');

  if (!ids || ids.id_rol === null || ids.id_estado === null) {
    throw new AppError(
      500,
      'La configuración inicial de roles y estados está incompleta',
      'CONFIGURACION_USUARIO_INCOMPLETA',
    );
  }

  const passwordHash = await argon2.hash(datos.password);
  const codigoVerificacion = generarCodigoVerificacion();
  const codigoHash = hashearCodigo(codigoVerificacion);
  const fechaExpiracion = new Date(
    Date.now() + DURACION_CODIGO_MINUTOS * 60 * 1000,
  );

  try {
    const usuario = await usuarioRepository.crearConVerificacion(
      {
        ...datos,
        turnos,
        passwordHash,
        idRol: ids.id_rol,
        idEstado: ids.id_estado,
      },
      codigoHash,
      fechaExpiracion,
    );

    await enviarCodigoVerificacion(datos.email, codigoVerificacion);

    return { usuario, codigoVerificacion };
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      throw new AppError(
        409,
        'El email o documento ya está registrado',
        'USUARIO_DUPLICADO',
      );
    }

    throw error;
  }
}

function errorDuplicado(error) {
  // El índice único que falló viene en el mensaje de MySQL.
  if (String(error.sqlMessage || error.message).includes('uk_usuario_email')) {
    return new AppError(
      409,
      'Ya existe un usuario con ese email',
      'EMAIL_DUPLICADO',
    );
  }

  return new AppError(
    409,
    'Ya existe un usuario con ese documento',
    'DOCUMENTO_DUPLICADO',
  );
}

/* ---------- Jerarquía de roles (RNF12) ----------
 superadmin > administrador > staff = tutor = líder de taller > estudiante.
 A los estudiantes los crean y gestionan solo superadmin, administrador y tutor;
 staff y líder de taller solo los ven.
 `actor` es quien hace el cambio (req.usuario) y `objetivo` el usuario afectado. */

function errorSoloGestoresDeEstudiantes() {
  return new AppError(
    403,
    'Solo un superadmin, administrador o tutor puede gestionar estudiantes',
    'SIN_PERMISO',
  );
}

// Solo se opera sobre usuarios con un rol de igual o menor nivel que el propio.
function verificarPuedeGestionar(actor, objetivo) {
  if (!rolIgualOInferior(objetivo.rol, actor.rol)) {
    throw new AppError(
      403,
      'No podés gestionar a un usuario con un rol superior al tuyo',
      'ROL_SUPERIOR',
    );
  }
  if (objetivo.rol === 'estudiante' && !ROLES_GESTION_ESTUDIANTES.includes(actor.rol)) {
    throw errorSoloGestoresDeEstudiantes();
  }
}

// Solo se asignan roles de igual o menor nivel que el propio. El rol estudiante,
// solo quien gestiona estudiantes.
function verificarPuedeAsignarRol(actor, rol) {
  if (!ROLES.includes(rol)) {
    throw new AppError(400, 'El rol indicado no existe', 'ROL_INVALIDO');
  }
  if (!rolIgualOInferior(rol, actor.rol)) {
    throw new AppError(
      403,
      'No podés asignar un rol superior al tuyo',
      'ROL_SUPERIOR',
    );
  }
  if (rol === 'estudiante' && !ROLES_GESTION_ESTUDIANTES.includes(actor.rol)) {
    throw errorSoloGestoresDeEstudiantes();
  }
}

// Datos personales, email y contraseña: los de un estudiante, quien gestiona
// estudiantes; los de un trabajador, solo un administrador o superadmin.
function verificarPuedeEditarDatos(actor, objetivo) {
  verificarPuedeGestionar(actor, objetivo);
  if (objetivo.rol !== 'estudiante' && !ROLES_ADMINISTRADORES.includes(actor.rol)) {
    throw new AppError(
      403,
      'Solo un administrador puede modificar los datos o la contraseña de otro trabajador',
      'SIN_PERMISO',
    );
  }
}

// Siempre tiene que quedar al menos un superadmin activo: si el objetivo es el
// único, no se le puede quitar el rol ni dejar de estar activo.
async function verificarNoEsUltimoSuperadmin(objetivo) {
  if (objetivo.rol !== 'superadmin') return;
  const otrosActivos = await usuarioRepository.contarSuperadminsActivos(objetivo.id);
  if (otrosActivos === 0) {
    throw new AppError(
      400,
      'Es el único superadmin activo: no se le puede quitar el rol ni cambiar el estado',
      'ULTIMO_SUPERADMIN',
    );
  }
}

/* ---------- Turnos (CU18) ----------
 Estudiante: exactamente un turno. Los trabajadores no tienen turno.
 El turno de un estudiante lo eligen y lo cambian quienes gestionan estudiantes. */

async function validarTurnos(rol, turnos) {
  if (rol !== 'estudiante' && turnos.length > 0) {
    throw new AppError(400, 'Los trabajadores no tienen turno', 'TRABAJADOR_SIN_TURNO');
  }
  if (rol === 'estudiante' && turnos.length === 0) {
    throw new AppError(400, 'El estudiante tiene que tener un turno', 'TURNO_REQUERIDO');
  }
  if (rol === 'estudiante' && turnos.length > 1) {
    throw new AppError(400, 'Un estudiante puede tener un solo turno', 'UN_SOLO_TURNO');
  }

  const existentes = await turnoRepository.buscarIdsExistentes(turnos);
  const inexistentes = turnos.filter((id) => !existentes.includes(id));
  if (inexistentes.length > 0) {
    throw new AppError(
      400,
      `Estos turnos no existen: ${inexistentes.join(', ')}`,
      'TURNOS_INEXISTENTES',
    );
  }
}

/* Un tutor o líder de taller que deja de serlo sale de todos los grupos de turno.
 Si es el único responsable de alguno, ese grupo quedaría sin responsable. */
async function verificarNoDejaGruposDeTurnoSinResponsable(usuarioId) {
  const grupos = await grupoRepository.buscarGruposDeTurnoDondeEsUnicoResponsable(usuarioId);
  if (grupos.length > 0) {
    throw new AppError(
      409,
      `No se puede cambiar el rol: es el único responsable de ${listarNombres(grupos)}. Asigná otro responsable primero.`,
      'UNICO_RESPONSABLE_DE_GRUPOS',
      { grupos },
    );
  }
}

async function buscarUsuarioOFallar(id) {
  const usuario = await usuarioRepository.buscarPorId(id);
  if (!usuario) {
    throw new AppError(404, 'El usuario no existe', 'USUARIO_NO_ENCONTRADO');
  }
  return usuario;
}

// CU01 (RF1): un trabajador crea un usuario individualmente con el rol
// indicado, que tiene que ser igual o inferior al suyo. La cuenta queda
// pendiente y se envía una invitación por mail para que defina su contraseña.
async function crearUsuarioPorAdmin(datos, actor) {
  const turnos = datos.turnos ?? [];
  verificarPuedeAsignarRol(actor, datos.rol);
  await validarTurnos(datos.rol, turnos);

  const ids = await usuarioRepository.buscarIdsPorCodigo(
    datos.rol,
    'pendiente_verificacion',
  );

  if (!ids || ids.id_estado === null) {
    throw new AppError(
      500,
      'La configuración inicial de roles y estados está incompleta',
      'CONFIGURACION_USUARIO_INCOMPLETA',
    );
  }

  if (ids.id_rol === null) {
    throw new AppError(400, 'El rol indicado no existe', 'ROL_INVALIDO');
  }

  const passwordHash = await argon2.hash(crypto.randomBytes(32).toString('hex'));

  // El usuario y su invitación se guardan juntos (o no se guarda nada). El mail
  // va después: si falla, la cuenta queda pendiente con una invitación válida y
  // la persona puede pedir otra desde "Olvidé mi contraseña".
  const token = crypto.randomBytes(32).toString('hex');

  try {
    const usuario = await usuarioRepository.crearPendientePorAdmin({
      ...datos,
      turnos,
      responsableDeTurnos: ROLES_RESPONSABLES_DE_TURNO.includes(datos.rol),
      passwordHash,
      idRol: ids.id_rol,
      idEstado: ids.id_estado,
      invitacion: { tokenHash: hashearCodigo(token), fechaExpiracion: vencimientoInvitacion() },
    });
    try {
      await enviarEnlaceAccion(datos.email, token, 'invitacion');
    } catch (error) {
      throw new AppError(
        502,
        'La cuenta quedó pendiente, pero no se pudo enviar el enlace',
        'INVITACION_NO_ENVIADA',
      );
    }
    return usuario;
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      throw errorDuplicado(error);
    }
    throw error;
  }
}

// Todos los trabajadores pueden ver cualquier usuario (el listado no se filtra por jerarquía).
async function obtenerUsuarioPorAdmin(id) {
  const usuario = await buscarUsuarioOFallar(id);
  const turnos = await turnoRepository.listarDeUsuario(id);
  return { ...usuario, turnos };
}

async function solicitarCambioEmailPorAdmin(id, email, actor) {
  const usuario = await buscarUsuarioOFallar(id);
  verificarPuedeEditarDatos(actor, usuario);

  const existente = await authRepository.buscarPorEmail(email);
  if (existente && existente.id !== id) {
    throw new AppError(409, 'Ya existe un usuario con ese email', 'EMAIL_DUPLICADO');
  }

  const token = crypto.randomBytes(32).toString('hex');
  await authRepository.crearTokenAccion(
    id,
    hashearCodigo(token),
    new Date(Date.now() + DURACION_CODIGO_MINUTOS * 60 * 1000),
    'cambio_email',
    email,
  );
  await enviarEnlaceAccion(email, token, 'cambio_email');
  return { mensaje: 'Se envió un enlace de confirmación al nuevo email' };
}

// CU01 (RF1): edición de un usuario, incluido el rol. El cambio de rol aplica
// en la próxima petición del usuario, porque el middleware lee el rol desde la
// base y no desde el token.
//  - Rol: cualquier trabajador, sobre usuarios con rol igual o inferior al suyo
//    y asignando como tope su propio rol.
//  - Resto de los datos: ver verificarPuedeEditarDatos.
async function editarUsuarioPorAdmin(id, cambios, actor) {
  const usuario = await buscarUsuarioOFallar(id);
  const { rol, turnos, ...datos } = cambios;
  const cambiaRol = rol !== undefined && rol !== usuario.rol;
  const rolFinal = rol ?? usuario.rol;

  verificarPuedeGestionar(actor, usuario);
  if (Object.keys(datos).length > 0) {
    verificarPuedeEditarDatos(actor, usuario);
  }

  if (cambiaRol) {
    if (id === actor.id) {
      throw new AppError(
        400,
        'No podés cambiar tu propio rol',
        'AUTO_CAMBIO_ROL',
      );
    }
    verificarPuedeAsignarRol(actor, rol);
    await verificarNoEsUltimoSuperadmin(usuario);
  }

  // Turnos (CU18): solo los estudiantes tienen, exactamente uno. Al pasar a
  // estudiante hay que indicar su turno; al pasar a trabajador lo pierde.
  let turnosFinales = turnos;
  if (cambiaRol && usuario.rol === 'estudiante' && rolFinal !== 'estudiante') {
    turnosFinales = turnos ?? [];
  }
  if (cambiaRol && rolFinal === 'estudiante' && turnos === undefined) {
    throw new AppError(400, 'Indicá el turno del estudiante', 'TURNO_REQUERIDO');
  }
  if (turnosFinales !== undefined) {
    await validarTurnos(rolFinal, turnosFinales);
  }

  // Grupos de turno: tutores y líderes de taller son responsables de todos.
  const eraResponsableDeTurnos = ROLES_RESPONSABLES_DE_TURNO.includes(usuario.rol);
  const esResponsableDeTurnos = ROLES_RESPONSABLES_DE_TURNO.includes(rolFinal);
  let gruposDeTurno;
  if (cambiaRol && esResponsableDeTurnos && !eraResponsableDeTurnos) {
    gruposDeTurno = 'agregar';
  } else if (cambiaRol && ((eraResponsableDeTurnos && !esResponsableDeTurnos) || rolFinal === 'estudiante')) {
    // Deja de ser responsable automático (o pasa a estudiante, que no puede ser
    // responsable): sale de todos los grupos de turno.
    await verificarNoDejaGruposDeTurnoSinResponsable(id);
    gruposDeTurno = 'quitar';
  }

  if (rol !== undefined) {
    const ids = await usuarioRepository.buscarIdsPorCodigo(rol, 'activo');

    if (!ids || ids.id_rol === null) {
      throw new AppError(400, 'El rol indicado no existe', 'ROL_INVALIDO');
    }

    datos.idRol = ids.id_rol;

    // Un estudiante no puede ser responsable: no se le puede dar ese rol a quien
    // es responsable de algún grupo personalizado (los de turno se resuelven arriba).
    if (!ROLES_RESPONSABLE.includes(rol)) {
      const grupos = await grupoRepository.buscarGruposDondeEsResponsable(id, { soloPersonalizados: true });
      if (grupos.length > 0) {
        throw new AppError(
          409,
          `No se puede cambiar el rol: es responsable de ${listarNombres(grupos)}. Asigná otro responsable primero.`,
          'RESPONSABLE_DE_GRUPOS',
          { grupos },
        );
      }
    }
  }

  try {
    const actualizado = await usuarioRepository.actualizar(id, datos, turnosFinales, gruposDeTurno);
    return { ...actualizado, turnos: await turnoRepository.listarDeUsuario(id) };
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      throw errorDuplicado(error);
    }

    throw error;
  }
}

// CU01 (flujo 3.b, RF2): un trabajador cambia el estado de un usuario con rol
// igual o inferior al suyo. Al dejar de estar activo no puede iniciar sesión,
// y el token que ya tenía deja de servir en su próxima petición (el middleware
// lee el estado de la base).
async function cambiarEstadoPorAdmin(id, estado, actor) {
  if (id === actor.id) {
    throw new AppError(
      400,
      'No podés cambiar tu propio estado',
      'AUTO_CAMBIO_ESTADO',
    );
  }

  if (estado === 'pendiente_verificacion') {
    throw new AppError(
      400,
      'El estado pendiente de verificación no se puede asignar manualmente',
      'ESTADO_NO_ADMINISTRABLE',
    );
  }

  const usuario = await buscarUsuarioOFallar(id);
  verificarPuedeGestionar(actor, usuario);
  if (estado !== 'activo') {
    await verificarNoEsUltimoSuperadmin(usuario);
  }

  const idEstado = await usuarioRepository.buscarIdEstadoPorCodigo(estado);

  if (idEstado === null) {
    throw new AppError(
      400,
      'El estado indicado no existe',
      'ESTADO_INVALIDO',
    );
  }

  if (estado !== 'dado_de_baja') {
    const actualizado = await usuarioRepository.actualizarEstado(id, idEstado);
    // Al darse de baja salió de todos sus grupos: al reactivarlo vuelve a los de turno.
    if (estado === 'activo' && usuario.estado === 'dado_de_baja') {
      await reincorporarAGruposDeTurno(usuario);
    }
    return actualizado;
  }

  // Un usuario dado de baja deja de estar en todos sus grupos, pero ningún
  // grupo puede quedar sin responsable: si es el único de alguno, no se da de baja.
  const resultado = await usuarioRepository.darDeBajaYQuitarDeGrupos(id, idEstado);
  if (resultado.gruposSinOtroResponsable) {
    const grupos = resultado.gruposSinOtroResponsable;
    throw new AppError(
      409,
      `No se puede dar de baja: es el único responsable de ${listarNombres(grupos)}. Asigná otro responsable primero.`,
      'UNICO_RESPONSABLE_DE_GRUPOS',
      { grupos },
    );
  }

  return resultado.usuario;
}

async function reincorporarAGruposDeTurno(usuario) {
  if (ROLES_RESPONSABLES_DE_TURNO.includes(usuario.rol)) {
    await grupoRepository.agregarComoResponsableDeTurnos(null, usuario.id);
  } else if (usuario.rol === 'estudiante') {
    const turnos = await turnoRepository.listarDeUsuario(usuario.id);
    await grupoRepository.agregarAGruposDeTurnos(null, usuario.id, turnos.map((t) => t.id));
  }
}

function listarNombres(grupos) {
  return grupos.map((grupo) => grupo.nombre).join(', ');
}

// CU01 (flujo 3.a, RF4): restablece la contraseña de un usuario (permisos en
// verificarPuedeEditarDatos). La temporal se devuelve una sola vez para que se
// la comuniquen al usuario; solo se guarda su hash (RNF07).
async function restablecerPasswordPorAdmin(id, actor) {
  if (id === actor.id) {
    throw new AppError(
      400,
      'Para cambiar tu propia contraseña usá la opción de cambio de contraseña',
      'AUTO_RESTABLECER_PASSWORD',
    );
  }

  const usuario = await buscarUsuarioOFallar(id);
  verificarPuedeEditarDatos(actor, usuario);

  const passwordTemporal = generarPasswordTemporal();
  const passwordHash = await argon2.hash(passwordTemporal);
  const usuarioActualizado = await usuarioRepository.restablecerPasswordTemporal(
    id,
    passwordHash,
  );

  return { usuario: usuarioActualizado, passwordTemporal };
}

// CU01 (flujo principal, paso 2): listado paginado para el administrador.
async function listarUsuarios({ busqueda, rol, estado, turnos, pagina, tamanioPagina }) {
  const { usuarios, total } = await usuarioRepository.listar({
    busqueda,
    rol,
    estado,
    turnos,
    limite: tamanioPagina,
    offset: (pagina - 1) * tamanioPagina,
  });

  // CU18: referencias de los turnos de cada usuario de la página (ej. ['G1', 'G2']).
  const referencias = await turnoRepository.referenciasPorUsuario(usuarios.map((u) => u.id));

  return {
    usuarios: usuarios.map((usuario) => ({ ...usuario, turnos: referencias[usuario.id] ?? [] })),
    paginacion: {
      pagina,
      tamanioPagina,
      total,
      totalPaginas: Math.ceil(total / tamanioPagina),
    },
  };
}

async function listarCatalogosUsuario() {
  return usuarioRepository.listarCatalogosUsuario();
}

// Genera un código nuevo para un usuario que quedó pendiente de verificación
// (por ejemplo, si el mail del registro no llegó o el código venció).
// Responde igual exista o no la cuenta, para no revelar emails registrados.
async function reenviarCodigoVerificacion(email) {
  const usuario = await authRepository.buscarPorEmail(email);

  if (!usuario || usuario.estado !== 'pendiente_verificacion') {
    return;
  }

  const codigoVerificacion = generarCodigoVerificacion();
  const fechaExpiracion = new Date(
    Date.now() + DURACION_CODIGO_MINUTOS * 60 * 1000,
  );

  const creado = await authRepository.crearNuevaVerificacion(
    usuario.id,
    hashearCodigo(codigoVerificacion),
    fechaExpiracion,
  );

  if (!creado) {
    return;
  }

  try {
    await enviarCodigoVerificacion(usuario.email, codigoVerificacion);
  } catch (error) {
    console.error('No se pudo reenviar el código de verificación:', error.message);
  }
}

// Columnas de la exportación: los datos mínimos, sin cédula ni fecha de nacimiento.
const COLUMNAS_EXPORTACION = [
  { titulo: 'Nombre', valor: (u) => u.nombre },
  { titulo: 'Apellido', valor: (u) => u.apellido },
  { titulo: 'Email', valor: (u) => u.email },
  { titulo: 'Rol', valor: (u) => u.rol },
  { titulo: 'Turno', valor: (u) => u.turnos.join(', ') },
  { titulo: 'Estado', valor: (u) => u.estado },
  { titulo: 'Fecha de alta', valor: (u) => u.fechaAlta },
];

// CSV con todos los usuarios que cumplen los filtros del listado.
async function exportarUsuarios(filtros) {
  const usuarios = await usuarioRepository.listarParaExportar(filtros);
  const referencias = await turnoRepository.referenciasPorUsuario(usuarios.map((u) => u.id));
  return generarCsv(
    COLUMNAS_EXPORTACION,
    usuarios.map((usuario) => ({ ...usuario, turnos: referencias[usuario.id] ?? [] })),
  );
}

module.exports = {
  cambiarEstadoPorAdmin,
  crearUsuarioPorAdmin,
  darDeAltaUsuario,
  editarUsuarioPorAdmin,
  obtenerUsuarioPorAdmin,
  generarPasswordTemporal,
  listarUsuarios,
  exportarUsuarios,
  listarCatalogosUsuario,
  solicitarCambioEmailPorAdmin,
  reenviarCodigoVerificacion,
  restablecerPasswordPorAdmin,
};
