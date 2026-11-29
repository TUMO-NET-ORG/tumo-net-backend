const palabraRepository = require('../repositories/palabraInapropiada.repository');

/* CU04 (RF43): compara un texto con la lista de palabras inapropiadas.
 Se usa al crear publicaciones y queda listo para usarse al editarlas. */

/* Minúsculas y sin tildes, para que "TONTO", "Tontó" y "tonto" sean lo mismo.
 La ñ se conserva: "año" y "ano" son palabras distintas.
 También se quitan los caracteres invisibles (espacio de ancho cero, guion suave, etc.)
 para que "ton" + espacio invisible + "to" no esquive el filtro. */
function normalizar(texto) {
  return String(texto)
    .toLowerCase()
    .normalize('NFD')
    .replace(/n\u0303/g, 'ñ') // vuelve a juntar la ñ antes de quitar las tildes
    .replace(/[\p{M}\p{Cf}]/gu, '');
}

function escaparRegex(texto) {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/* Busca por palabra completa: "tonto" se detecta en "¡qué tonto!" pero no en "tontería".
 Admite frases ("palabra fea"): cada espacio de la frase acepta uno o más espacios del texto.
 Devuelve las palabras de la lista que aparecen, sin repetir y tal como están en la lista. */
function buscarCoincidencias(texto, lista) {
  if (!texto || !Array.isArray(lista) || lista.length === 0) return [];
  const textoNormalizado = normalizar(texto);

  const encontradas = [];
  for (const palabra of lista) {
    const normalizada = normalizar(palabra).trim();
    if (!normalizada || encontradas.includes(palabra)) continue;

    const patron = escaparRegex(normalizada).replace(/\s+/g, '\\s+');
    const regex = new RegExp(`(?<![\\p{L}\\p{N}])${patron}(?![\\p{L}\\p{N}])`, 'u');
    if (regex.test(textoNormalizado)) encontradas.push(palabra);
  }
  return encontradas;
}

/* Trae la lista de la base y devuelve las palabras inapropiadas que tiene el texto. */
async function detectarPalabras(texto) {
  if (!texto) return [];
  const lista = await palabraRepository.listarTodas();
  return buscarCoincidencias(texto, lista);
}

module.exports = { normalizar, buscarCoincidencias, detectarPalabras };
