const pool = require('../../../config/db');
const { TIPOS_REACCION } = require('../utils/reacciones');

async function listarDisciplinas() {
  const [filas] = await pool.execute(
    'SELECT id, codigo, nombre FROM disciplinas WHERE activo = 1 ORDER BY nombre',
  );
  return filas;
}

async function buscarDisciplina(disciplinaId) {
  const [filas] = await pool.execute(
    'SELECT id, codigo, nombre FROM disciplinas WHERE id = ? AND activo = 1',
    [disciplinaId],
  );
  return filas[0] ?? null;
}

// `comoModerador`: admin y superadmin ven el feed de cualquier grupo activo,
// sin ser integrantes.
async function listar({
  pagina,
  limite,
  disciplina,
  estado,
  usuarioId,
  grupoId,
  comoModerador = false,
}) {
  const condiciones = ['p.activo = ?'];
  const parametros = [estado === 'dadas_de_baja' ? 0 : 1];

  if (grupoId && comoModerador) {
    condiciones.push(`p.grupo_id = ? AND EXISTS (
      SELECT 1 FROM grupos g WHERE g.id = p.grupo_id AND g.activo = 1
    )`);
    parametros.push(grupoId);
  } else if (grupoId) {
    condiciones.push(`p.grupo_id = ? AND EXISTS (
      SELECT 1 FROM grupo_integrantes gi
       JOIN grupos g ON g.id = gi.grupo_id AND g.activo = 1
      WHERE gi.grupo_id = p.grupo_id AND gi.usuario_id = ?
    )`);
    parametros.push(grupoId, usuarioId);
  } else {
    condiciones.push('p.grupo_id IS NULL');
  }

  if (disciplina) {
    condiciones.push('d.codigo = ?');
    parametros.push(disciplina);
  }

  const where = condiciones.join(' AND ');
  const offset = (pagina - 1) * limite;

  const [publicaciones] = await pool.query(
    `SELECT p.id, p.usuario_id, p.grupo_id, p.texto, p.enlace_url, p.fecha_creacion,
            p.fecha_eliminacion, p.eliminado_por,
            (SELECT COUNT(*) FROM comentarios_publicacion c
              WHERE c.publicacion_id = p.id AND c.activo = 1) AS cantidad_comentarios,
            (SELECT r.tipo FROM reacciones_publicacion r
              WHERE r.publicacion_id = p.id AND r.usuario_id = ?) AS mi_reaccion,
            u.nombre AS autor_nombre, u.apellido AS autor_apellido,
            eliminador.nombre AS eliminador_nombre,
            eliminador.apellido AS eliminador_apellido,
            d.id AS disciplina_id, d.codigo AS disciplina_codigo,
            d.nombre AS disciplina_nombre
       FROM publicaciones p
       JOIN usuarios u ON u.id = p.usuario_id
       LEFT JOIN usuarios eliminador ON eliminador.id = p.eliminado_por
       JOIN disciplinas d ON d.id = p.disciplina_id
      WHERE ${where}
      ORDER BY p.fecha_creacion DESC, p.id DESC
      LIMIT ? OFFSET ?`,
    [usuarioId, ...parametros, limite, offset],
  );

  if (publicaciones.length === 0) {
    const [[{ total }]] = await pool.query(
      `SELECT COUNT(*) AS total
         FROM publicaciones p
         JOIN disciplinas d ON d.id = p.disciplina_id
        WHERE ${where}`,
      parametros,
    );
    return { publicaciones: [], total };
  }

  const ids = publicaciones.map((publicacion) => publicacion.id);
  const [imagenes] = await pool.query(
    `SELECT id, publicacion_id, nombre_archivo,
            CONCAT('/api/v1/publicaciones/imagenes/', nombre_archivo) AS url,
            tipo_mime, tamanio
       FROM publicacion_imagenes
      WHERE publicacion_id IN (?)`,
    [ids],
  );

  const [reacciones] = await pool.query(
    `SELECT publicacion_id, tipo, COUNT(*) AS cantidad
       FROM reacciones_publicacion
      WHERE publicacion_id IN (?)
      GROUP BY publicacion_id, tipo`,
    [ids],
  );

  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total
       FROM publicaciones p
       JOIN disciplinas d ON d.id = p.disciplina_id
      WHERE ${where}`,
    parametros,
  );

  const imagenesPorPublicacion = new Map();
  for (const imagen of imagenes) {
    if (!imagenesPorPublicacion.has(imagen.publicacion_id)) {
      imagenesPorPublicacion.set(imagen.publicacion_id, []);
    }
    imagenesPorPublicacion.get(imagen.publicacion_id).push(imagen);
  }

  const reaccionesPorPublicacion = new Map();
  for (const publicacionId of ids) {
    reaccionesPorPublicacion.set(
      publicacionId,
      Object.fromEntries(TIPOS_REACCION.map((tipo) => [tipo, 0])),
    );
  }
  for (const reaccion of reacciones) {
    reaccionesPorPublicacion.get(reaccion.publicacion_id)[reaccion.tipo] = Number(reaccion.cantidad);
  }

  return {
    publicaciones: publicaciones.map((publicacion) => ({
      ...publicacion,
      imagenes: imagenesPorPublicacion.get(publicacion.id) || [],
      reacciones: reaccionesPorPublicacion.get(publicacion.id),
    })),
    total,
  };
}

async function reaccionar({ publicacionId, usuarioId, tipo }) {
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const [[publicacion]] = await conexion.execute(
      `SELECT id FROM publicaciones
        WHERE id = ? AND activo = 1
        FOR UPDATE`,
      [publicacionId],
    );
    if (!publicacion) {
      await conexion.rollback();
      return null;
    }

    const [[reaccionActual]] = await conexion.execute(
      `SELECT id, tipo FROM reacciones_publicacion
        WHERE publicacion_id = ? AND usuario_id = ?
        FOR UPDATE`,
      [publicacionId, usuarioId],
    );

    let reaccion = { tipo };
    if (reaccionActual?.tipo === tipo) {
      await conexion.execute(
        'DELETE FROM reacciones_publicacion WHERE id = ?',
        [reaccionActual.id],
      );
      reaccion = null;
    } else if (reaccionActual) {
      await conexion.execute(
        'UPDATE reacciones_publicacion SET tipo = ?, fecha_creacion = CURRENT_TIMESTAMP WHERE id = ?',
        [tipo, reaccionActual.id],
      );
    } else {
      await conexion.execute(
        `INSERT INTO reacciones_publicacion (publicacion_id, usuario_id, tipo)
         VALUES (?, ?, ?)`,
        [publicacionId, usuarioId, tipo],
      );
    }

    await conexion.commit();
    return reaccion;
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

async function existePublicacionActiva(publicacionId) {
  const [filas] = await pool.execute(
    'SELECT id FROM publicaciones WHERE id = ? AND activo = 1',
    [publicacionId],
  );
  return filas.length > 0;
}

async function listarReaccionesPublicacion(publicacionId) {
  const [filas] = await pool.execute(
    `SELECT u.nombre, u.apellido, r.tipo
       FROM reacciones_publicacion r
       JOIN usuarios u ON u.id = r.usuario_id
      WHERE r.publicacion_id = ?
      ORDER BY r.fecha_creacion DESC, r.id DESC`,
    [publicacionId],
  );
  return filas;
}

async function verificarAccesoPublicacion(publicacionId, usuarioId) {
  const [filas] = await pool.execute(
    `SELECT p.id, p.grupo_id,
            (p.grupo_id IS NULL OR EXISTS (
              SELECT 1
                FROM grupo_integrantes gi
                JOIN grupos g ON g.id = gi.grupo_id AND g.activo = 1
               WHERE gi.grupo_id = p.grupo_id AND gi.usuario_id = ?
            )) AS puede_ver
       FROM publicaciones p
      WHERE p.id = ?`,
    [usuarioId, publicacionId],
  );
  return filas[0] ?? null;
}

async function puedeAccederGrupo(grupoId, usuarioId) {
  const [filas] = await pool.execute(
    `SELECT 1
       FROM grupos g
       JOIN grupo_integrantes gi ON gi.grupo_id = g.id
      WHERE g.id = ? AND g.activo = 1 AND gi.usuario_id = ?`,
    [grupoId, usuarioId],
  );
  return filas.length > 0;
}

async function existeGrupoActivo(grupoId) {
  const [filas] = await pool.execute(
    'SELECT 1 FROM grupos WHERE id = ? AND activo = 1',
    [grupoId],
  );
  return filas.length > 0;
}

async function buscarImagenPorNombre(nombreArchivo) {
  const [filas] = await pool.execute(
    `SELECT pi.nombre_archivo, p.id AS publicacion_id, p.activo
       FROM publicacion_imagenes pi
       JOIN publicaciones p ON p.id = pi.publicacion_id
      WHERE pi.nombre_archivo = ?`,
    [nombreArchivo],
  );
  return filas[0] ?? null;
}

async function listarComentarios(publicacionId, usuarioId, incluirEliminados) {
  const [comentarios] = await pool.execute(
    `SELECT c.id, c.publicacion_id, c.usuario_id, c.texto, c.fecha_creacion,
            c.fecha_edicion, c.activo, c.fecha_eliminacion, c.eliminado_por,
            (c.activo = 1 AND c.usuario_id = ?
              AND c.fecha_creacion >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 5 MINUTE))
              AS puede_editar,
            u.nombre AS autor_nombre, u.apellido AS autor_apellido,
            (SELECT r.tipo FROM reacciones_comentario r
              WHERE r.comentario_id = c.id AND r.usuario_id = ?) AS mi_reaccion
       FROM comentarios_publicacion c
       JOIN usuarios u ON u.id = c.usuario_id
      WHERE c.publicacion_id = ? AND (c.activo = 1 OR ? = 1)
      ORDER BY c.fecha_creacion, c.id`,
    [usuarioId, usuarioId, publicacionId, incluirEliminados ? 1 : 0],
  );

  if (comentarios.length === 0) return comentarios;
  const ids = comentarios.map((comentario) => comentario.id);
  const [reacciones] = await pool.query(
    `SELECT comentario_id, tipo, COUNT(*) AS cantidad
       FROM reacciones_comentario
      WHERE comentario_id IN (?)
      GROUP BY comentario_id, tipo`,
    [ids],
  );
  const reaccionesPorComentario = new Map(
    ids.map((comentarioId) => [
      comentarioId,
      Object.fromEntries(TIPOS_REACCION.map((tipo) => [tipo, 0])),
    ]),
  );
  for (const reaccion of reacciones) {
    reaccionesPorComentario.get(reaccion.comentario_id)[reaccion.tipo] = Number(reaccion.cantidad);
  }
  for (const comentario of comentarios) {
    comentario.reacciones = reaccionesPorComentario.get(comentario.id);
  }
  return comentarios;
}

async function listarReaccionesComentario(comentarioId) {
  const [filas] = await pool.execute(
    `SELECT u.nombre, u.apellido, r.tipo
       FROM reacciones_comentario r
       JOIN usuarios u ON u.id = r.usuario_id
      WHERE r.comentario_id = ?
      ORDER BY r.fecha_creacion DESC, r.id DESC`,
    [comentarioId],
  );
  return filas;
}

async function reaccionarComentario({ publicacionId, comentarioId, usuarioId, tipo }) {
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const [[comentario]] = await conexion.execute(
      `SELECT c.id
         FROM comentarios_publicacion c
         JOIN publicaciones p ON p.id = c.publicacion_id
        WHERE c.id = ? AND c.publicacion_id = ? AND c.activo = 1 AND p.activo = 1
        FOR UPDATE`,
      [comentarioId, publicacionId],
    );
    if (!comentario) {
      await conexion.rollback();
      return null;
    }

    const [[reaccionActual]] = await conexion.execute(
      `SELECT id, tipo FROM reacciones_comentario
        WHERE comentario_id = ? AND usuario_id = ?
        FOR UPDATE`,
      [comentarioId, usuarioId],
    );

    let reaccion = { tipo };
    if (reaccionActual?.tipo === tipo) {
      await conexion.execute(
        'DELETE FROM reacciones_comentario WHERE id = ?',
        [reaccionActual.id],
      );
      reaccion = null;
    } else if (reaccionActual) {
      await conexion.execute(
        'UPDATE reacciones_comentario SET tipo = ?, fecha_creacion = CURRENT_TIMESTAMP WHERE id = ?',
        [tipo, reaccionActual.id],
      );
    } else {
      await conexion.execute(
        `INSERT INTO reacciones_comentario (comentario_id, usuario_id, tipo)
         VALUES (?, ?, ?)`,
        [comentarioId, usuarioId, tipo],
      );
    }

    await conexion.commit();
    return reaccion;
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

async function existeComentarioActivo(publicacionId, comentarioId) {
  const [filas] = await pool.execute(
    `SELECT c.id
       FROM comentarios_publicacion c
       JOIN publicaciones p ON p.id = c.publicacion_id
      WHERE c.id = ? AND c.publicacion_id = ? AND c.activo = 1 AND p.activo = 1`,
    [comentarioId, publicacionId],
  );
  return filas.length > 0;
}

async function crearComentario({ publicacionId, usuarioId, texto }) {
  const [resultado] = await pool.execute(
    `INSERT INTO comentarios_publicacion (publicacion_id, usuario_id, texto)
     SELECT ?, ?, ?
       FROM publicaciones
      WHERE id = ? AND activo = 1`,
    [publicacionId, usuarioId, texto, publicacionId],
  );
  if (resultado.affectedRows === 0) return null;

  const [filas] = await pool.execute(
    `SELECT c.id, c.publicacion_id, c.usuario_id, c.texto, c.fecha_creacion,
            c.fecha_edicion, c.activo, c.fecha_eliminacion, c.eliminado_por,
            (c.fecha_creacion >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 5 MINUTE)) AS puede_editar,
            u.nombre AS autor_nombre, u.apellido AS autor_apellido
       FROM comentarios_publicacion c
       JOIN usuarios u ON u.id = c.usuario_id
      WHERE c.id = ?`,
    [resultado.insertId],
  );
  return filas[0];
}

async function editarComentario({ publicacionId, comentarioId, usuarioId, texto }) {
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const [[comentario]] = await conexion.execute(
      `SELECT c.id, c.usuario_id,
              (c.fecha_creacion >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 5 MINUTE)) AS puede_editar
         FROM comentarios_publicacion c
         JOIN publicaciones p ON p.id = c.publicacion_id
        WHERE c.id = ? AND c.publicacion_id = ? AND c.activo = 1 AND p.activo = 1
        FOR UPDATE`,
      [comentarioId, publicacionId],
    );
    if (!comentario) {
      await conexion.rollback();
      return { estado: 'no_encontrado' };
    }
    if (Number(comentario.usuario_id) !== Number(usuarioId)) {
      await conexion.rollback();
      return { estado: 'sin_permiso' };
    }
    if (!comentario.puede_editar) {
      await conexion.rollback();
      return { estado: 'ventana_expirada' };
    }

    await conexion.execute(
      `UPDATE comentarios_publicacion
          SET texto = ?, fecha_edicion = CURRENT_TIMESTAMP
        WHERE id = ?`,
      [texto, comentarioId],
    );
    const [filas] = await conexion.execute(
      `SELECT c.id, c.publicacion_id, c.usuario_id, c.texto, c.fecha_creacion,
              c.fecha_edicion, c.activo, c.fecha_eliminacion, c.eliminado_por,
              (c.fecha_creacion >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 5 MINUTE)) AS puede_editar,
              u.nombre AS autor_nombre, u.apellido AS autor_apellido
         FROM comentarios_publicacion c
         JOIN usuarios u ON u.id = c.usuario_id
        WHERE c.id = ?`,
      [comentarioId],
    );
    await conexion.commit();
    return { estado: 'editado', comentario: filas[0] };
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

async function darDeBajaComentario({ publicacionId, comentarioId, usuarioId }) {
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const [[comentario]] = await conexion.execute(
      `SELECT c.id, c.usuario_id
         FROM comentarios_publicacion c
         JOIN publicaciones p ON p.id = c.publicacion_id
        WHERE c.id = ? AND c.publicacion_id = ? AND c.activo = 1 AND p.activo = 1
        FOR UPDATE`,
      [comentarioId, publicacionId],
    );
    if (!comentario) {
      await conexion.rollback();
      return { estado: 'no_encontrado' };
    }
    if (Number(comentario.usuario_id) !== Number(usuarioId)) {
      await conexion.rollback();
      return { estado: 'sin_permiso' };
    }

    await conexion.execute(
      `UPDATE comentarios_publicacion
          SET activo = 0, fecha_eliminacion = CURRENT_TIMESTAMP, eliminado_por = ?
        WHERE id = ?`,
      [usuarioId, comentarioId],
    );
    await conexion.commit();
    return { estado: 'eliminado' };
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

async function borrarComentarioPermanentemente(publicacionId, comentarioId) {
  const [resultado] = await pool.execute(
    'DELETE FROM comentarios_publicacion WHERE id = ? AND publicacion_id = ?',
    [comentarioId, publicacionId],
  );
  return resultado.affectedRows > 0;
}

async function buscarParaGestionar(publicacionId) {
  const [[publicacion]] = await pool.execute(
    `SELECT id, usuario_id, grupo_id, disciplina_id, texto, enlace_url, activo
       FROM publicaciones
      WHERE id = ?`,
    [publicacionId],
  );
  if (!publicacion) return null;

  const [imagenes] = await pool.execute(
    `SELECT id, nombre_archivo,
            CONCAT('/api/v1/publicaciones/imagenes/', nombre_archivo) AS url,
            tipo_mime, tamanio
       FROM publicacion_imagenes
      WHERE publicacion_id = ?
      ORDER BY id`,
    [publicacionId],
  );
  return { ...publicacion, imagenes };
}

async function editar({
  publicacionId,
  usuarioId,
  disciplinaId,
  texto,
  enlaceUrl,
  imagenesEliminar,
  archivos,
}) {
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const [[publicacion]] = await conexion.execute(
      `SELECT id FROM publicaciones
        WHERE id = ? AND usuario_id = ? AND activo = 1
        FOR UPDATE`,
      [publicacionId, usuarioId],
    );
    if (!publicacion) {
      await conexion.rollback();
      return null;
    }

    await conexion.execute(
      `UPDATE publicaciones
          SET disciplina_id = ?, texto = ?, enlace_url = ?
        WHERE id = ?`,
      [disciplinaId, texto, enlaceUrl, publicacionId],
    );

    let imagenesQuitadas = [];
    if (imagenesEliminar.length > 0) {
      const [imagenes] = await conexion.query(
        `SELECT nombre_archivo FROM publicacion_imagenes
          WHERE publicacion_id = ? AND id IN (?)`,
        [publicacionId, imagenesEliminar],
      );
      imagenesQuitadas = imagenes;
      await conexion.query(
        `DELETE FROM publicacion_imagenes
          WHERE publicacion_id = ? AND id IN (?)`,
        [publicacionId, imagenesEliminar],
      );
    }

    if (archivos.length > 0) {
      await conexion.query(
        `INSERT INTO publicacion_imagenes
         (publicacion_id, nombre_archivo, url, tipo_mime, tamanio)
         VALUES ?`,
        [archivos.map((archivo) => [
          publicacionId,
          archivo.filename,
          `/api/v1/publicaciones/imagenes/${archivo.filename}`,
          archivo.mimetype,
          archivo.size,
        ])],
      );
    }

    await conexion.commit();
    return imagenesQuitadas;
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

async function darDeBaja(publicacionId, usuarioId) {
  const [resultado] = await pool.execute(
    `UPDATE publicaciones
        SET activo = 0, fecha_eliminacion = CURRENT_TIMESTAMP, eliminado_por = ?
      WHERE id = ? AND usuario_id = ? AND activo = 1`,
    [usuarioId, publicacionId, usuarioId],
  );
  return resultado.affectedRows > 0;
}

async function borrarPermanentemente(publicacionId) {
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const [[publicacion]] = await conexion.execute(
      `SELECT id FROM publicaciones
        WHERE id = ?
        FOR UPDATE`,
      [publicacionId],
    );
    if (!publicacion) {
      await conexion.rollback();
      return null;
    }

    const [imagenes] = await conexion.execute(
      `SELECT nombre_archivo
         FROM publicacion_imagenes
        WHERE publicacion_id = ?`,
      [publicacionId],
    );
    await conexion.execute(
      'DELETE FROM publicaciones WHERE id = ?',
      [publicacionId],
    );
    await conexion.commit();
    return imagenes.map((imagen) => imagen.nombre_archivo);
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

async function crear({ usuarioId, grupoId, disciplinaId, texto, enlaceUrl, archivos }) {
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const [resultado] = await conexion.execute(
      `INSERT INTO publicaciones (usuario_id, grupo_id, disciplina_id, texto, enlace_url)
       VALUES (?, ?, ?, ?, ?)`,
      [usuarioId, grupoId, disciplinaId, texto, enlaceUrl],
    );
    const publicacionId = resultado.insertId;

    if (archivos.length > 0) {
      await conexion.query(
        `INSERT INTO publicacion_imagenes
         (publicacion_id, nombre_archivo, url, tipo_mime, tamanio)
         VALUES ?`,
        [archivos.map((archivo) => [
          publicacionId,
          archivo.filename,
          `/api/v1/publicaciones/imagenes/${archivo.filename}`,
          archivo.mimetype,
          archivo.size,
        ])],
      );
    }

    await conexion.commit();
    return publicacionId;
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

async function buscarPorId(publicacionId) {
  const [[publicacion]] = await pool.query(
    `SELECT p.id, p.usuario_id, p.grupo_id, p.texto, p.enlace_url, p.fecha_creacion,
            d.id AS disciplina_id, d.codigo AS disciplina_codigo, d.nombre AS disciplina_nombre
       FROM publicaciones p
       JOIN disciplinas d ON d.id = p.disciplina_id
      WHERE p.id = ? AND p.activo = 1`,
    [publicacionId],
  );
  if (!publicacion) return null;

  const [imagenes] = await pool.execute(
    `SELECT id, nombre_archivo,
            CONCAT('/api/v1/publicaciones/imagenes/', nombre_archivo) AS url,
            tipo_mime, tamanio
       FROM publicacion_imagenes
      WHERE publicacion_id = ?
      ORDER BY id`,
    [publicacionId],
  );
  return { ...publicacion, imagenes };
}

module.exports = {
  listarDisciplinas,
  buscarDisciplina,
  listar,
  verificarAccesoPublicacion,
  puedeAccederGrupo,
  existeGrupoActivo,
  buscarImagenPorNombre,
  reaccionar,
  existePublicacionActiva,
  listarReaccionesPublicacion,
  listarComentarios,
  listarReaccionesComentario,
  reaccionarComentario,
  existeComentarioActivo,
  crearComentario,
  editarComentario,
  darDeBajaComentario,
  borrarComentarioPermanentemente,
  crear,
  buscarPorId,
  buscarParaGestionar,
  editar,
  darDeBaja,
  borrarPermanentemente,
};
