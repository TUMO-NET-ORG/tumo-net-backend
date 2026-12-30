
const pool = require('../../../config/db');

/* Trae id + código de rol + código de estado de una lista de usuarios.*/
async function buscarUsuariosConRol(ids) {
  if (ids.length === 0) return [];
  // pool.query (y no pool.execute) porque query sí expande el array en "IN (?)"
  const [filas] = await pool.query(
    `SELECT u.id, r.codigo AS rol, e.codigo AS estado
       FROM usuarios u
       JOIN roles r ON r.id = u.id_rol
       JOIN estado_usuario e ON e.id = u.id_estado
      WHERE u.id IN (?)`,
    [ids]
  );
  return filas;
}

/* true si el usuario es responsable de ese grupo. */
async function esResponsable(grupoId, usuarioId) {
  const [filas] = await pool.execute(
    `SELECT 1
       FROM grupo_integrantes
      WHERE grupo_id = ? AND usuario_id = ? AND es_responsable = 1`,
    [grupoId, usuarioId]
  );
  return filas.length > 0;
}

/* true si el usuario está en el grupo (como responsable o como integrante). */
async function esIntegrante(grupoId, usuarioId) {
  const [filas] = await pool.execute(
    `SELECT 1 FROM grupo_integrantes WHERE grupo_id = ? AND usuario_id = ?`,
    [grupoId, usuarioId]
  );
  return filas.length > 0;
}

// LEER

/* Devuelve el grupo activo con ese id, o null si no existe o fue dado de baja. */
async function buscarPorId(grupoId) {
  const [filas] = await pool.execute(
    `SELECT id, nombre, descripcion, tipo, turno_id AS turnoId, fecha_creacion
       FROM grupos
      WHERE id = ? AND activo = 1`,
    [grupoId]
  );
  return filas[0] ?? null;
}

/* Las personas de un grupo, con sus datos básicos.*/
async function buscarIntegrantes(grupoId) {
  const [filas] = await pool.execute(
    `SELECT u.id, u.nombre, u.apellido, r.codigo AS rol, gi.es_responsable, gi.fecha_alta
       FROM grupo_integrantes gi
       JOIN usuarios u ON u.id = gi.usuario_id
       JOIN roles r    ON r.id = u.id_rol
      WHERE gi.grupo_id = ?
      ORDER BY u.nombre, u.apellido`,
    [grupoId]
  );
  return filas;
}

/* Personas de un grupo, paginadas, para la pantalla de detalle: primero los
 responsables y después los integrantes, por nombre. `buscar` filtra por
 nombre o apellido. Devuelve { personas, total }. */
async function listarPersonas({ grupoId, buscar, limite, offset }) {
  const condiciones = ['gi.grupo_id = ?'];
  const parametros = [grupoId];

  if (buscar) {
    const patron = `%${buscar.replace(/[\\%_]/g, '\\$&')}%`;
    condiciones.push(
      `(u.nombre LIKE ? OR u.apellido LIKE ? OR CONCAT(u.nombre, ' ', u.apellido) LIKE ?)`
    );
    parametros.push(patron, patron, patron);
  }

  const where = condiciones.join(' AND ');

  //se usa pool.query porque pool.execute da problemas con LIMIT ? en MySQL 8
  const [personas] = await pool.query(
    `SELECT u.id, u.nombre, u.apellido, u.email, r.codigo AS rol,
            gi.es_responsable AS esResponsable, gi.fecha_alta AS fechaAlta
       FROM grupo_integrantes gi
       JOIN usuarios u ON u.id = gi.usuario_id
       JOIN roles r    ON r.id = u.id_rol
      WHERE ${where}
      ORDER BY gi.es_responsable DESC, u.nombre, u.apellido, u.id
      LIMIT ? OFFSET ?`,
    [...parametros, limite, offset]
  );

  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total
       FROM grupo_integrantes gi
       JOIN usuarios u ON u.id = gi.usuario_id
      WHERE ${where}`,
    parametros
  );

  return {
    personas: personas.map((p) => ({ ...p, esResponsable: Boolean(p.esResponsable) })),
    total: Number(total),
  };
}

async function listarUsuariosDisponibles({ buscar = '' } = {}) {
  const condiciones = ["e.codigo = 'activo'"];
  const parametros = [];

  if (buscar) {
    condiciones.push(
      `(u.nombre LIKE ? OR u.apellido LIKE ? OR u.email LIKE ?)`,
    );
    const patron = `%${buscar.replace(/[\\%_]/g, '\\$&')}%`;
    parametros.push(patron, patron, patron);
  }

  const [filas] = await pool.query(
    `SELECT u.id, u.nombre, u.apellido, u.email, r.codigo AS rol
       FROM usuarios u
       JOIN roles r ON r.id = u.id_rol
       JOIN estado_usuario e ON e.id = u.id_estado
      WHERE ${condiciones.join(' AND ')}
      ORDER BY u.apellido, u.nombre, u.id`,
    parametros,
  );
  return filas;
}

async function buscarUsuariosPorEmails(emails) {
  if (emails.length === 0) return [];
  const [filas] = await pool.query(
    `SELECT u.id, LOWER(u.email) AS email, r.codigo AS rol, e.codigo AS estado
       FROM usuarios u
       JOIN roles r ON r.id = u.id_rol
       JOIN estado_usuario e ON e.id = u.id_estado
      WHERE LOWER(u.email) IN (?)`,
    [emails],
  );
  return filas;
}

async function buscarGruposPorNombres(nombres) {
  if (nombres.length === 0) return [];
  const [filas] = await pool.query(
    `SELECT id, nombre, tipo, activo
       FROM grupos
      WHERE nombre IN (?)`,
    [nombres],
  );
  return filas;
}

async function buscarMembresias(grupoIds, usuarioIds) {
  if (grupoIds.length === 0 || usuarioIds.length === 0) return [];
  const [filas] = await pool.query(
    `SELECT grupo_id, usuario_id, es_responsable
       FROM grupo_integrantes
      WHERE grupo_id IN (?) AND usuario_id IN (?)`,
    [grupoIds, usuarioIds],
  );
  return filas;
}

async function buscarGruposConResponsables(grupoIds) {
  if (grupoIds.length === 0) return [];
  const [filas] = await pool.query(
    `SELECT DISTINCT grupo_id
       FROM grupo_integrantes
      WHERE grupo_id IN (?) AND es_responsable = 1`,
    [grupoIds],
  );
  return filas;
}

async function buscarResponsablesPorGrupos(grupoIds) {
  if (grupoIds.length === 0) return [];
  const [filas] = await pool.query(
    `SELECT grupo_id, usuario_id
       FROM grupo_integrantes
      WHERE grupo_id IN (?) AND es_responsable = 1`,
    [grupoIds],
  );
  return filas;
}

async function importarGrupos({ grupos, asignaciones, creadoPor }) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const usuarioIds = [...new Set(asignaciones.map((asignacion) => asignacion.usuarioId))];
    const [usuarios] = await conn.query(
      `SELECT u.id, LOWER(u.email) AS email, r.codigo AS rol, e.codigo AS estado
         FROM usuarios u
         JOIN roles r ON r.id = u.id_rol
         JOIN estado_usuario e ON e.id = u.id_estado
        WHERE u.id IN (?)
        FOR UPDATE`,
      [usuarioIds],
    );
    const usuariosPorId = new Map(usuarios.map((usuario) => [usuario.id, usuario]));
    const usuarioCambio = asignaciones.some((asignacion) => {
      const usuario = usuariosPorId.get(asignacion.usuarioId);
      return !usuario
        || usuario.email !== asignacion.email
        || usuario.estado !== 'activo'
        || (asignacion.tipo === 'responsable' && usuario.rol === 'estudiante');
    });
    if (usuarioCambio) {
      await conn.rollback();
      return { conflicto: 'La información de algún usuario cambió después de validar el archivo' };
    }

    const nombres = grupos.map((grupo) => grupo.nombre);
    const [filasGrupo] = await conn.query(
      `SELECT id, nombre, tipo, activo
         FROM grupos
        WHERE nombre IN (?)
        FOR UPDATE`,
      [nombres],
    );
    const gruposEsperados = new Set(
      grupos.filter((grupo) => grupo.existenteId).map((grupo) => grupo.existenteId),
    );
    const gruposPorId = new Map(filasGrupo.map((grupo) => [grupo.id, grupo]));
    const grupoCambio = grupos.some((grupo) => {
      if (!grupo.existenteId) return false;
      const actual = gruposPorId.get(grupo.existenteId);
      return !actual || !actual.activo || actual.tipo !== 'personalizado';
    }) || filasGrupo.some((grupo) => !gruposEsperados.has(grupo.id));
    if (grupoCambio) {
      await conn.rollback();
      return { conflicto: 'La información de algún grupo cambió después de validar el archivo' };
    }

    const grupoIds = new Map();
    let gruposNuevos = 0;
    for (const grupo of grupos) {
      if (grupo.existenteId) {
        grupoIds.set(grupo.nombreClave, grupo.existenteId);
      } else {
        const [resultado] = await conn.execute(
          'INSERT INTO grupos (nombre, descripcion, creado_por) VALUES (?, ?, ?)',
          [grupo.nombre, grupo.descripcion, creadoPor],
        );
        grupoIds.set(grupo.nombreClave, resultado.insertId);
        gruposNuevos += 1;
      }
    }

    const miembros = asignaciones.map((asignacion) => ({
      grupoId: grupoIds.get(asignacion.nombreGrupoClave),
      usuarioId: asignacion.usuarioId,
      esResponsable: asignacion.tipo === 'responsable' ? 1 : 0,
    }));
    const grupoIdsUnicos = [...new Set(miembros.map((miembro) => miembro.grupoId))];
    const [membresiasActuales] = await conn.query(
      `SELECT grupo_id, usuario_id, es_responsable
         FROM grupo_integrantes
        WHERE grupo_id IN (?) AND usuario_id IN (?)
        FOR UPDATE`,
      [grupoIdsUnicos, usuarioIds],
    );
    const [responsablesActuales] = await conn.query(
      `SELECT DISTINCT grupo_id
         FROM grupo_integrantes
        WHERE grupo_id IN (?) AND es_responsable = 1
        FOR UPDATE`,
      [grupoIdsUnicos],
    );
    const gruposConResponsable = new Set(responsablesActuales.map((fila) => fila.grupo_id));
    const existentes = new Map(membresiasActuales.map((membresia) => [
      `${membresia.grupo_id}:${membresia.usuario_id}`,
      Boolean(membresia.es_responsable),
    ]));
    for (const grupo of grupos) {
      const grupoId = grupoIds.get(grupo.nombreClave);
      const tieneResponsableNuevo = miembros.some(
        (miembro) => miembro.grupoId === grupoId && miembro.esResponsable,
      );
      if (!gruposConResponsable.has(grupoId) && !tieneResponsableNuevo) {
        await conn.rollback();
        return {
          conflicto: `El grupo "${grupo.nombre}" necesita al menos un responsable`,
        };
      }
    }

    const nuevas = [];
    const promociones = [];
    let integrantesExistentes = 0;
    for (const miembro of miembros) {
      const clave = `${miembro.grupoId}:${miembro.usuarioId}`;
      if (!existentes.has(clave)) {
        nuevas.push([miembro.grupoId, miembro.usuarioId, miembro.esResponsable]);
      } else {
        integrantesExistentes += 1;
        if (miembro.esResponsable && !existentes.get(clave)) {
          promociones.push([miembro.grupoId, miembro.usuarioId]);
        }
      }
    }

    if (nuevas.length > 0) {
      await conn.query(
        'INSERT IGNORE INTO grupo_integrantes (grupo_id, usuario_id, es_responsable) VALUES ?',
        [nuevas],
      );
    }
    for (const [grupoId, usuarioId] of promociones) {
      await conn.execute(
        'UPDATE grupo_integrantes SET es_responsable = 1 WHERE grupo_id = ? AND usuario_id = ?',
        [grupoId, usuarioId],
      );
    }

    await conn.commit();
    return {
      gruposNuevos,
      gruposExistentes: grupos.length - gruposNuevos,
      integrantesNuevos: nuevas.length,
      integrantesExistentes,
      responsablesPromovidos: promociones.length,
    };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

function obtenerIdsMasivos(registros) {
  return {
    grupoIds: [...new Set(registros.flatMap((registro) => [
      registro.grupoId,
      registro.grupoOrigenId,
      registro.grupoDestinoId,
    ].filter(Boolean)))].sort((a, b) => a - b),
    usuarioIds: [...new Set(registros.map((registro) => registro.usuarioId))].sort((a, b) => a - b),
  };
}

async function bloquearEstadoMasivo(conn, registros) {
  const { grupoIds, usuarioIds } = obtenerIdsMasivos(registros);
  const [grupos] = await conn.query(
    `SELECT id, nombre, tipo, activo
       FROM grupos
      WHERE id IN (?)
      ORDER BY id
      FOR UPDATE`,
    [grupoIds],
  );
  const [usuarios] = await conn.query(
    `SELECT u.id, LOWER(u.email) AS email, r.codigo AS rol, e.codigo AS estado
       FROM usuarios u
       JOIN roles r ON r.id = u.id_rol
       JOIN estado_usuario e ON e.id = u.id_estado
      WHERE u.id IN (?)
      ORDER BY u.id
      FOR UPDATE`,
    [usuarioIds],
  );
  const [membresias] = await conn.query(
    `SELECT grupo_id, usuario_id, es_responsable
       FROM grupo_integrantes
      WHERE grupo_id IN (?)
      FOR UPDATE`,
    [grupoIds],
  );
  return { grupoIds, grupos, usuarios, membresias };
}

function validarGrupoBloqueado(gruposPorId, grupoId, nombreEsperado) {
  const grupo = gruposPorId.get(grupoId);
  if (!grupo || Number(grupo.activo) !== 1 || grupo.tipo !== 'personalizado') return false;
  return grupo.nombre === nombreEsperado;
}

async function desvincularIntegrantes({ registros }) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const { grupos, usuarios, membresias } = await bloquearEstadoMasivo(conn, registros);
    const gruposPorId = new Map(grupos.map((grupo) => [grupo.id, grupo]));
    const usuariosPorId = new Map(usuarios.map((usuario) => [usuario.id, usuario]));
    const membresiasPorClave = new Map(membresias.map((membresia) => [
      `${membresia.grupo_id}:${membresia.usuario_id}`,
      Boolean(membresia.es_responsable),
    ]));

    for (const registro of registros) {
      const usuario = usuariosPorId.get(registro.usuarioId);
      if (!validarGrupoBloqueado(gruposPorId, registro.grupoId, registro.nombreGrupo)
        || !usuario
        || usuario.email !== registro.email.toLowerCase()) {
        await conn.rollback();
        return { conflicto: 'La información de algún grupo o usuario cambió después de validar' };
      }
    }

    const responsablesPorGrupo = new Map();
    for (const membresia of membresias) {
      if (Number(membresia.es_responsable) === 1) {
        responsablesPorGrupo.set(
          membresia.grupo_id,
          (responsablesPorGrupo.get(membresia.grupo_id) || 0) + 1,
        );
      }
    }

    const responsablesAEliminar = new Map();
    let integrantesDesvinculados = 0;
    let integrantesYaDesvinculados = 0;
    for (const registro of registros) {
      const claveMembresia = `${registro.grupoId}:${registro.usuarioId}`;
      if (!membresiasPorClave.has(claveMembresia)) {
        integrantesYaDesvinculados += 1;
        continue;
      }
      integrantesDesvinculados += 1;
      if (membresiasPorClave.get(claveMembresia)) {
        responsablesAEliminar.set(
          registro.grupoId,
          (responsablesAEliminar.get(registro.grupoId) || 0) + 1,
        );
      }
    }

    for (const [grupoId, cantidad] of responsablesAEliminar) {
      if ((responsablesPorGrupo.get(grupoId) || 0) - cantidad < 1) {
        await conn.rollback();
        return {
          conflicto: `La operación dejaría al grupo "${gruposPorId.get(grupoId).nombre}" sin un responsable`,
        };
      }
    }

    for (const registro of registros) {
      if (!membresiasPorClave.has(`${registro.grupoId}:${registro.usuarioId}`)) continue;
      const [resultado] = await conn.execute(
        'DELETE FROM grupo_integrantes WHERE grupo_id = ? AND usuario_id = ?',
        [registro.grupoId, registro.usuarioId],
      );
      if (resultado.affectedRows !== 1) {
        await conn.rollback();
        return { conflicto: 'La pertenencia de algún usuario cambió después de validar' };
      }
    }

    await conn.commit();
    return { integrantesDesvinculados, integrantesYaDesvinculados };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

async function trasladarIntegrantes({ registros }) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const { grupoIds, grupos, usuarios, membresias } = await bloquearEstadoMasivo(conn, registros);
    const gruposPorId = new Map(grupos.map((grupo) => [grupo.id, grupo]));
    const usuariosPorId = new Map(usuarios.map((usuario) => [usuario.id, usuario]));
    const membresiasPorClave = new Map(membresias.map((membresia) => [
      `${membresia.grupo_id}:${membresia.usuario_id}`,
      Boolean(membresia.es_responsable),
    ]));

    for (const registro of registros) {
      const usuario = usuariosPorId.get(registro.usuarioId);
      if (!validarGrupoBloqueado(gruposPorId, registro.grupoOrigenId, registro.grupoOrigen)
        || !validarGrupoBloqueado(gruposPorId, registro.grupoDestinoId, registro.grupoDestino)
        || !usuario
        || usuario.email !== registro.email.toLowerCase()
        || usuario.estado !== 'activo'
        || (registro.tipoDestino === 'responsable' && usuario.rol === 'estudiante')) {
        await conn.rollback();
        return { conflicto: 'La información de algún grupo o usuario cambió después de validar' };
      }
      if (!membresiasPorClave.has(`${registro.grupoOrigenId}:${registro.usuarioId}`)) {
        await conn.rollback();
        return { conflicto: `El usuario "${registro.email}" ya no pertenece al grupo de origen` };
      }
    }

    const responsablesPorGrupo = new Map();
    for (const membresia of membresias) {
      if (Number(membresia.es_responsable) === 1) {
        responsablesPorGrupo.set(
          membresia.grupo_id,
          (responsablesPorGrupo.get(membresia.grupo_id) || 0) + 1,
        );
      }
    }
    const responsablesFinales = new Map(
      grupoIds.map((grupoId) => [grupoId, responsablesPorGrupo.get(grupoId) || 0]),
    );
    let integrantesAgregados = 0;
    let integrantesYaEnDestino = 0;
    let responsablesPromovidos = 0;

    for (const registro of registros) {
      const membresiaOrigen = membresiasPorClave.get(
        `${registro.grupoOrigenId}:${registro.usuarioId}`,
      );
      if (membresiaOrigen) {
        responsablesFinales.set(
          registro.grupoOrigenId,
          responsablesFinales.get(registro.grupoOrigenId) - 1,
        );
      }

      const claveDestino = `${registro.grupoDestinoId}:${registro.usuarioId}`;
      if (!membresiasPorClave.has(claveDestino)) {
        integrantesAgregados += 1;
        if (registro.tipoDestino === 'responsable') {
          responsablesFinales.set(
            registro.grupoDestinoId,
            responsablesFinales.get(registro.grupoDestinoId) + 1,
          );
        }
      } else {
        integrantesYaEnDestino += 1;
        if (registro.tipoDestino === 'responsable' && !membresiasPorClave.get(claveDestino)) {
          responsablesPromovidos += 1;
          responsablesFinales.set(
            registro.grupoDestinoId,
            responsablesFinales.get(registro.grupoDestinoId) + 1,
          );
        }
      }
    }

    for (const grupoId of grupoIds) {
      if ((responsablesFinales.get(grupoId) || 0) < 1) {
        await conn.rollback();
        return {
          conflicto: `La operación dejaría al grupo "${gruposPorId.get(grupoId).nombre}" sin un responsable`,
        };
      }
    }

    for (const registro of registros) {
      const claveDestino = `${registro.grupoDestinoId}:${registro.usuarioId}`;
      if (!membresiasPorClave.has(claveDestino)) {
        await conn.execute(
          `INSERT INTO grupo_integrantes (grupo_id, usuario_id, es_responsable)
           VALUES (?, ?, ?)`,
          [
            registro.grupoDestinoId,
            registro.usuarioId,
            registro.tipoDestino === 'responsable' ? 1 : 0,
          ],
        );
      } else if (registro.tipoDestino === 'responsable' && !membresiasPorClave.get(claveDestino)) {
        await conn.execute(
          `UPDATE grupo_integrantes SET es_responsable = 1
            WHERE grupo_id = ? AND usuario_id = ?`,
          [registro.grupoDestinoId, registro.usuarioId],
        );
      }

      const [resultado] = await conn.execute(
        'DELETE FROM grupo_integrantes WHERE grupo_id = ? AND usuario_id = ?',
        [registro.grupoOrigenId, registro.usuarioId],
      );
      if (resultado.affectedRows !== 1) {
        await conn.rollback();
        return { conflicto: 'La pertenencia de algún usuario cambió después de validar' };
      }
    }

    await conn.commit();
    return {
      integrantesTrasladados: registros.length,
      integrantesAgregados,
      integrantesYaEnDestino,
      responsablesPromovidos,
    };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

/**
 * Listado paginado de grupos activos.
 * @param soloDelUsuario  si viene un id, trae solo los grupos donde está esa persona
 * @param buscar          texto a buscar en el nombre 
 * @returns { grupos, total }  total = cuántos hay en total 
 */
async function listar({ soloDelUsuario, buscar, tipo, limite, offset }) {
  
  const condiciones = ['g.activo = 1'];
  const parametros = [];

  if (buscar) {
    condiciones.push('g.nombre LIKE ?');
    //para que si alguien busca "50%" no se tome como comodín
    parametros.push(`%${buscar.replace(/[\\%_]/g, '\\$&')}%`);
  }

  if (tipo) {
    condiciones.push('g.tipo = ?');
    parametros.push(tipo);
  }

  if (soloDelUsuario) {
    condiciones.push(
      'EXISTS (SELECT 1 FROM grupo_integrantes x WHERE x.grupo_id = g.id AND x.usuario_id = ?)'
    );
    parametros.push(soloDelUsuario);
  }

  const where = condiciones.join(' AND ');

  //se usa pool.query porque pool.execute da problemas con LIMIT ? en MySQL 8
  const [grupos] = await pool.query(
    `SELECT g.id, g.nombre, g.descripcion, g.tipo,
            COUNT(gi.usuario_id) AS cantidad_integrantes
       FROM grupos g
       LEFT JOIN grupo_integrantes gi ON gi.grupo_id = g.id
      WHERE ${where}
      GROUP BY g.id
      ORDER BY g.nombre
      LIMIT ? OFFSET ?`,
    [...parametros, limite, offset]
  );

  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total FROM grupos g WHERE ${where}`,
    parametros
  );

  return { grupos, total };
}

async function listarMios(usuarioId) {
  const [grupos] = await pool.query(
    `SELECT g.id, g.nombre, g.descripcion, g.tipo,
            COUNT(otros.usuario_id) AS cantidad_integrantes
       FROM grupos g
       JOIN grupo_integrantes propio
         ON propio.grupo_id = g.id AND propio.usuario_id = ?
       LEFT JOIN grupo_integrantes otros ON otros.grupo_id = g.id
      WHERE g.activo = 1
      GROUP BY g.id
      ORDER BY g.nombre, g.id`,
    [usuarioId],
  );
  return grupos;
}

//CREAR

/* Arma las filas [grupo_id, usuario_id, es_responsable] para insertar. */
function armarFilasIntegrantes(grupoId, responsables, integrantes) {
  return [
    ...responsables.map((id) => [grupoId, id, 1]),
    ...integrantes.map((id) => [grupoId, id, 0]),
  ];
}

/* Crea el grupo y sus integrantes en UNA transacción: 
o se guarda todo, o no se guarda nada. */
async function crear({ nombre, descripcion, creadoPor, responsables, integrantes }) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [resultado] = await conn.execute(
      `INSERT INTO grupos (nombre, descripcion, creado_por) VALUES (?, ?, ?)`,
      [nombre, descripcion ?? null, creadoPor]
    );
    const grupoId = resultado.insertId;

    // "VALUES ?" con un array de arrays inserta todas las filas de una vez
    await conn.query(
      `INSERT INTO grupo_integrantes (grupo_id, usuario_id, es_responsable) VALUES ?`,
      [armarFilasIntegrantes(grupoId, responsables, integrantes)]
    );

    await conn.commit();
    return grupoId;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/* Deja el grupo EXACTAMENTE como viene: nombre, descripción, responsables e integrantes.
 Devuelve { agregados } con los IDs de las personas que NO estaban antes en el grupo, o null si el grupo ya no existe. */
async function actualizar(grupoId, { nombre, descripcion, responsables, integrantes }) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // 1. Bloquear la fila del grupo: si otra persona lo edita al mismo tiempo, espera a que esta transacción termine (no se pisan los cambios).
    const [grupo] = await conn.execute(
      `SELECT id FROM grupos WHERE id = ? AND activo = 1 FOR UPDATE`,
      [grupoId]
    );
    if (grupo.length === 0) {
      await conn.rollback();
      return null;
    }

    const [actuales] = await conn.execute(
      `SELECT usuario_id FROM grupo_integrantes WHERE grupo_id = ?`,
      [grupoId]
    );
    const idsActuales = new Set(actuales.map((fila) => fila.usuario_id));

    // 2. Datos del grupo
    await conn.execute(
      `UPDATE grupos SET nombre = ?, descripcion = ? WHERE id = ?`,
      [nombre, descripcion ?? null, grupoId]
    );

    // 3. Sacar a los que ya no están en ninguna de las dos listas
    const todosLosIds = [...responsables, ...integrantes]; // nunca vacía: hay mínimo 1 responsable
    await conn.query(
      `DELETE FROM grupo_integrantes WHERE grupo_id = ? AND usuario_id NOT IN (?)`,
      [grupoId, todosLosIds]
    );

    /* 4. Agregar a los nuevos y actualizar si es responsable o no a los que ya estaban.
    ON DUPLICATE KEY UPDATE: si la fila (grupo_id, usuario_id) ya existe,
    en vez de dar error solo cambia es_responsable. Así no se pierde su fecha_alta.*/
    await conn.query(
      `INSERT INTO grupo_integrantes (grupo_id, usuario_id, es_responsable)
       VALUES ?
       ON DUPLICATE KEY UPDATE es_responsable = VALUES(es_responsable)`,
      [armarFilasIntegrantes(grupoId, responsables, integrantes)]
    );

    await conn.commit();

    // Los que están ahora y no estaban antes
    const agregados = todosLosIds.filter((id) => !idsActuales.has(id));
    return { agregados };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// GRUPOS DE TURNO (CU18)
// Responsables automáticos: todos los tutores y líderes de taller (no dados de baja).
// Un administrador puede sumar responsables extra. Integrantes: los estudiantes del turno.

const ROLES_AUTOMATICOS_SQL = "'tutor', 'lider_taller'";

/* Crea el grupo de un turno con todos los tutores y líderes de taller como
 responsables. Va dentro de la transacción del alta del turno (recibe la conexión). */
async function crearDeTurno(conexion, { turnoId, nombre, creadoPor }) {
  const [resultado] = await conexion.execute(
    `INSERT INTO grupos (nombre, creado_por, tipo, turno_id) VALUES (?, ?, 'turno', ?)`,
    [nombre, creadoPor, turnoId]
  );
  await conexion.execute(
    `INSERT INTO grupo_integrantes (grupo_id, usuario_id, es_responsable)
     SELECT ?, u.id, 1
       FROM usuarios u
       JOIN roles r ON r.id = u.id_rol
       JOIN estado_usuario e ON e.id = u.id_estado
      WHERE r.codigo IN (${ROLES_AUTOMATICOS_SQL}) AND e.codigo <> 'dado_de_baja'`,
    [resultado.insertId]
  );
  return resultado.insertId;
}

/* Agrega al usuario como integrante de los grupos de esos turnos. Si ya estaba
 (por ejemplo, como responsable) no lo toca. Recibe la conexión de una
 transacción, o null para usar el pool. */
async function agregarAGruposDeTurnos(conexion, usuarioId, turnoIds) {
  if (turnoIds.length === 0) return;
  await (conexion ?? pool).query(
    `INSERT IGNORE INTO grupo_integrantes (grupo_id, usuario_id, es_responsable)
     SELECT g.id, ?, 0 FROM grupos g WHERE g.turno_id IN (?) AND g.activo = 1`,
    [usuarioId, turnoIds]
  );
}

/* Saca al usuario de los grupos de esos turnos (aunque fuera responsable).
 Va dentro de una transacción. */
async function quitarDeGruposDeTurnos(conexion, usuarioId, turnoIds) {
  if (turnoIds.length === 0) return;
  await conexion.query(
    `DELETE gi FROM grupo_integrantes gi
       JOIN grupos g ON g.id = gi.grupo_id
      WHERE gi.usuario_id = ? AND g.turno_id IN (?)`,
    [usuarioId, turnoIds]
  );
}

/* Hace al usuario responsable de todos los grupos de turno (pasa a ser tutor o
 líder de taller, o se lo reactiva). Recibe la conexión de una transacción, o
 null para usar el pool. */
async function agregarComoResponsableDeTurnos(conexion, usuarioId) {
  await (conexion ?? pool).execute(
    `INSERT INTO grupo_integrantes (grupo_id, usuario_id, es_responsable)
     SELECT g.id, ?, 1 FROM grupos g WHERE g.tipo = 'turno' AND g.activo = 1
     ON DUPLICATE KEY UPDATE es_responsable = 1`,
    [usuarioId]
  );
}

/* Saca al usuario de todos los grupos de turno (deja de ser tutor o líder de
 taller, o pasa a estudiante). Va dentro de una transacción. */
async function quitarDeTodosLosGruposDeTurno(conexion, usuarioId) {
  await conexion.execute(
    `DELETE gi FROM grupo_integrantes gi
       JOIN grupos g ON g.id = gi.grupo_id
      WHERE gi.usuario_id = ? AND g.tipo = 'turno'`,
    [usuarioId]
  );
}

/* Grupos de turno donde el usuario es el ÚNICO responsable: [{ id, nombre }].
 Si sale de esos grupos, quedarían sin responsable. */
async function buscarGruposDeTurnoDondeEsUnicoResponsable(usuarioId) {
  const [filas] = await pool.execute(
    `SELECT g.id, g.nombre
       FROM grupos g
       JOIN grupo_integrantes gi
         ON gi.grupo_id = g.id AND gi.usuario_id = ? AND gi.es_responsable = 1
      WHERE g.tipo = 'turno' AND g.activo = 1
        AND NOT EXISTS (SELECT 1 FROM grupo_integrantes otro
                         WHERE otro.grupo_id = g.id AND otro.es_responsable = 1
                           AND otro.usuario_id <> ?)
      ORDER BY g.nombre, g.id`,
    [usuarioId, usuarioId]
  );
  return filas;
}

/* Responsables extra de un grupo de turno: quedan exactamente estos, además de los
 automáticos (tutores y líderes, que no se tocan). Los extras que se sacan salen
 del grupo (no están en el turno: son trabajadores). Devuelve false si el grupo
 ya no existe. */
async function actualizarResponsablesDeTurno(grupoId, extras) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [grupo] = await conn.execute(
      `SELECT id FROM grupos WHERE id = ? AND activo = 1 FOR UPDATE`,
      [grupoId]
    );
    if (grupo.length === 0) {
      await conn.rollback();
      return false;
    }

    await conn.execute(
      `DELETE gi FROM grupo_integrantes gi
         JOIN usuarios u ON u.id = gi.usuario_id
         JOIN roles r ON r.id = u.id_rol
        WHERE gi.grupo_id = ? AND gi.es_responsable = 1
          AND r.codigo NOT IN (${ROLES_AUTOMATICOS_SQL})`,
      [grupoId]
    );
    if (extras.length > 0) {
      await conn.query(
        `INSERT INTO grupo_integrantes (grupo_id, usuario_id, es_responsable) VALUES ?
         ON DUPLICATE KEY UPDATE es_responsable = 1`,
        [extras.map((usuarioId) => [grupoId, usuarioId, 1])]
      );
    }

    await conn.commit();
    return true;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// BORRAR

/*
 Baja lógica: el grupo deja de aparecer, pero sigue en la base.
 Devuelve true si lo dio de baja, false si no existía o ya estaba dado de baja.
 */
async function darDeBaja(grupoId) {
  const [resultado] = await pool.execute(
    `UPDATE grupos SET activo = 0 WHERE id = ? AND activo = 1`,
    [grupoId]
  );
  return resultado.affectedRows > 0;
}

/* Grupos activos donde el usuario es responsable: [{ id, nombre }]. */
async function buscarGruposDondeEsResponsable(usuarioId, { soloPersonalizados = false } = {}) {
  const [filas] = await pool.execute(
    `SELECT g.id, g.nombre, g.tipo
       FROM grupos g
       JOIN grupo_integrantes gi ON gi.grupo_id = g.id
      WHERE gi.usuario_id = ? AND gi.es_responsable = 1 AND g.activo = 1
        ${soloPersonalizados ? "AND g.tipo = 'personalizado'" : ''}
      ORDER BY g.nombre, g.id`,
    [usuarioId]
  );
  return filas;
}

/* Grupos activos donde el usuario es el ÚNICO responsable: [{ id, nombre }].
 Va dentro de la transacción de la baja (recibe la conexión) y bloquea esos grupos,
 en el mismo orden que actualizar(): primero la fila del grupo. Así, si dan de baja
 al mismo tiempo a los dos responsables de un grupo, el segundo espera, ve que ya no
 queda otro y se rechaza. */
async function bloquearGruposDondeEsUnicoResponsable(conexion, usuarioId) {
  const [propios] = await conexion.execute(
    `SELECT grupo_id FROM grupo_integrantes WHERE usuario_id = ? AND es_responsable = 1`,
    [usuarioId]
  );
  if (propios.length === 0) return [];
  const idsGrupos = propios.map((fila) => fila.grupo_id);

  const [grupos] = await conexion.query(
    `SELECT id, nombre FROM grupos WHERE id IN (?) AND activo = 1 ORDER BY id FOR UPDATE`,
    [idsGrupos]
  );
  if (grupos.length === 0) return [];

  // Lectura con bloqueo: ve lo último confirmado por otras transacciones
  const [otros] = await conexion.query(
    `SELECT grupo_id FROM grupo_integrantes
      WHERE grupo_id IN (?) AND es_responsable = 1 AND usuario_id <> ?
      FOR UPDATE`,
    [grupos.map((g) => g.id), usuarioId]
  );
  const conOtroResponsable = new Set(otros.map((fila) => fila.grupo_id));
  return grupos.filter((g) => !conOtroResponsable.has(g.id));
}

/* Saca a un usuario de todos los grupos donde está (como responsable o integrante).
 Se usa cuando el usuario se da de baja, dentro de su transacción. */
async function quitarUsuarioDeTodosLosGrupos(conexion, usuarioId) {
  const [resultado] = await conexion.execute(
    `DELETE FROM grupo_integrantes WHERE usuario_id = ?`,
    [usuarioId]
  );
  return resultado.affectedRows;
}

module.exports = {
  buscarUsuariosConRol,
  esResponsable,
  esIntegrante,
  buscarPorId,
  buscarIntegrantes,
  listarPersonas,
  listarUsuariosDisponibles,
  buscarUsuariosPorEmails,
  buscarGruposPorNombres,
  buscarMembresias,
  buscarGruposConResponsables,
  buscarResponsablesPorGrupos,
  importarGrupos,
  desvincularIntegrantes,
  trasladarIntegrantes,
  listar,
  listarMios,
  crear,
  actualizar,
  darDeBaja,
  buscarGruposDondeEsResponsable,
  bloquearGruposDondeEsUnicoResponsable,
  quitarUsuarioDeTodosLosGrupos,
  crearDeTurno,
  agregarAGruposDeTurnos,
  quitarDeGruposDeTurnos,
  actualizarResponsablesDeTurno,
  agregarComoResponsableDeTurnos,
  quitarDeTodosLosGruposDeTurno,
  buscarGruposDeTurnoDondeEsUnicoResponsable,
};