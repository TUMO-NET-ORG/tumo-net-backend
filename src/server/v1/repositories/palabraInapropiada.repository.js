const pool = require('../../../config/db');

const COLUMNAS = 'id, palabra, fecha_creacion, fecha_modificacion';

/* Devuelve la palabra con ese id, o null si no existe. */
async function buscarPorId(id) {
  const [filas] = await pool.execute(
    `SELECT ${COLUMNAS} FROM palabras_inapropiadas WHERE id = ?`,
    [id],
  );
  return filas[0] ?? null;
}

/**
 * Listado paginado, ordenado alfabéticamente.
 * @param buscar texto a buscar dentro de la palabra
 * @returns { palabras, total }
 */
async function listar({ buscar, limite, offset }) {
  const condiciones = ['1 = 1'];
  const parametros = [];

  if (buscar) {
    condiciones.push('palabra LIKE ?');
    // para que si alguien busca "50%" no se tome como comodín
    parametros.push(`%${buscar.replace(/[\\%_]/g, '\\$&')}%`);
  }

  const where = condiciones.join(' AND ');

  // pool.query porque pool.execute da problemas con LIMIT ? en MySQL 8
  const [palabras] = await pool.query(
    `SELECT ${COLUMNAS}
       FROM palabras_inapropiadas
      WHERE ${where}
      ORDER BY palabra, id
      LIMIT ? OFFSET ?`,
    [...parametros, limite, offset],
  );

  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total FROM palabras_inapropiadas WHERE ${where}`,
    parametros,
  );

  return { palabras, total };
}

/* Todas las palabras (solo el texto). La usa el filtro que revisa las publicaciones. */
async function listarTodas() {
  const [filas] = await pool.query('SELECT palabra FROM palabras_inapropiadas');
  return filas.map((fila) => fila.palabra);
}

/* Inserta la palabra y devuelve su id. Si ya existe, MySQL lanza ER_DUP_ENTRY. */
async function crear({ palabra, creadoPor }) {
  const [resultado] = await pool.execute(
    'INSERT INTO palabras_inapropiadas (palabra, creado_por) VALUES (?, ?)',
    [palabra, creadoPor],
  );
  return resultado.insertId;
}

/* Agrega palabras sin reemplazar las existentes; la clave única omite duplicados. */
async function crearMuchas({ palabras, creadoPor }) {
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const valores = palabras.flatMap((palabra) => [palabra, creadoPor]);
    const placeholders = palabras.map(() => '(?, ?)').join(', ');
    const [resultado] = await conexion.execute(
      `INSERT IGNORE INTO palabras_inapropiadas (palabra, creado_por) VALUES ${placeholders}`,
      valores,
    );
    await conexion.commit();
    return resultado.affectedRows;
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

/* true si encontró la palabra. Si la nueva ya existe, MySQL lanza ER_DUP_ENTRY. */
async function actualizar(id, { palabra }) {
  const [resultado] = await pool.execute(
    'UPDATE palabras_inapropiadas SET palabra = ? WHERE id = ?',
    [palabra, id],
  );
  return resultado.affectedRows > 0;
}

/* Borrado físico: true si la eliminó, false si no existía. */
async function eliminar(id) {
  const [resultado] = await pool.execute(
    'DELETE FROM palabras_inapropiadas WHERE id = ?',
    [id],
  );
  return resultado.affectedRows > 0;
}

module.exports = {
  buscarPorId,
  listar,
  listarTodas,
  crear,
  crearMuchas,
  actualizar,
  eliminar,
};
