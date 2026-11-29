// CU04 (RF43): detección de palabras inapropiadas en un texto.
jest.mock('../../src/server/v1/repositories/palabraInapropiada.repository');

const palabraRepository = require('../../src/server/v1/repositories/palabraInapropiada.repository');
const {
  normalizar,
  buscarCoincidencias,
  detectarPalabras,
} = require('../../src/server/v1/services/filtroPalabras.service');

describe('normalizar', () => {
  test('pasa a minúsculas y quita tildes, pero conserva la ñ', () => {
    expect(normalizar('ÁRBOL Pingüino Ñandú')).toBe('arbol pinguino ñandu');
  });

  test('conserva la ñ aunque venga descompuesta (n + tilde combinable)', () => {
    expect(normalizar('an\u0303o')).toBe('año');
  });

  test('quita caracteres invisibles', () => {
    expect(normalizar('ton\u200Bto ton\u00ADto')).toBe('tonto tonto');
  });
});

describe('buscarCoincidencias', () => {
  const LISTA = ['tonto', 'feo', 'palabra fea', 'idiota'];

  test('detecta una palabra de la lista', () => {
    expect(buscarCoincidencias('Sos un tonto', LISTA)).toEqual(['tonto']);
  });

  test('no distingue mayúsculas ni tildes', () => {
    expect(buscarCoincidencias('¡QUÉ TONTÓ!', LISTA)).toEqual(['tonto']);
    expect(buscarCoincidencias('Un idiota', ['idióta'])).toEqual(['idióta']);
  });

  test('solo detecta palabras completas, no partes de otras', () => {
    expect(buscarCoincidencias('Qué tontería, me gusta el feofóbico', LISTA)).toEqual([]);
  });

  test('detecta junto a signos de puntuación', () => {
    expect(buscarCoincidencias('feo, tonto.', LISTA)).toEqual(['tonto', 'feo']);
  });

  test('detecta frases aunque tengan varios espacios', () => {
    expect(buscarCoincidencias('Esa es una PALABRA   fea', LISTA)).toEqual(['palabra fea']);
  });

  test('devuelve cada palabra una sola vez', () => {
    expect(buscarCoincidencias('tonto tonto tonto', LISTA)).toEqual(['tonto']);
  });

  test('un texto limpio no devuelve nada', () => {
    expect(buscarCoincidencias('Hoy aprendimos robótica', LISTA)).toEqual([]);
  });

  test('trata los caracteres especiales de la lista como texto', () => {
    expect(buscarCoincidencias('esto no es t.nto', ['t.nto'])).toEqual(['t.nto']);
    expect(buscarCoincidencias('esto no es tanto', ['t.nto'])).toEqual([]);
  });

  test('distingue la ñ: "año" no coincide con "ano" ni al revés', () => {
    expect(buscarCoincidencias('Feliz año nuevo', ['ano'])).toEqual([]);
    expect(buscarCoincidencias('Un ano', ['año'])).toEqual([]);
    expect(buscarCoincidencias('Feliz AÑO', ['año'])).toEqual(['año']);
  });

  test('no se esquiva con caracteres invisibles dentro de la palabra', () => {
    expect(buscarCoincidencias('sos un ton\u200Bto', LISTA)).toEqual(['tonto']);
  });

  test('con texto o lista vacíos devuelve una lista vacía', () => {
    expect(buscarCoincidencias('', LISTA)).toEqual([]);
    expect(buscarCoincidencias('tonto', [])).toEqual([]);
  });
});

describe('detectarPalabras', () => {
  test('compara el texto con la lista guardada en la base', async () => {
    palabraRepository.listarTodas.mockResolvedValue(['tonto']);
    await expect(detectarPalabras('qué tonto')).resolves.toEqual(['tonto']);
  });

  test('con texto vacío no consulta la base', async () => {
    await expect(detectarPalabras('')).resolves.toEqual([]);
    expect(palabraRepository.listarTodas).not.toHaveBeenCalled();
  });
});
