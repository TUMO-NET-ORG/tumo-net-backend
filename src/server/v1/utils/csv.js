// CSV pensado para abrirse en Excel en español: separado por punto y coma, con BOM
// para que se vean bien las tildes.
const SEPARADOR = ';';
const BOM = '﻿';

/* Los nombres los escribe cada persona al registrarse. Si un texto empieza con =, +, - o @,
 Excel lo ejecuta como fórmula: con un apóstrofo adelante lo trata como texto. */
function celda(valor) {
  const texto = String(valor ?? '');
  const seguro = /^\s*[=+\-@\t\r]/.test(texto) ? `'${texto}` : texto;
  return `"${seguro.replace(/"/g, '""')}"`;
}

// columnas: [{ titulo, valor: (fila) => dato }]
function generarCsv(columnas, filas) {
  const lineas = [
    columnas.map((columna) => celda(columna.titulo)),
    ...filas.map((fila) => columnas.map((columna) => celda(columna.valor(fila)))),
  ];
  return BOM + lineas.map((linea) => linea.join(SEPARADOR)).join('\r\n') + '\r\n';
}

module.exports = { generarCsv };
