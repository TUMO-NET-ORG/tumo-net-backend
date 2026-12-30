const { generarCsv } = require('../../src/server/v1/utils/csv');

const columnas = [{ titulo: 'Nombre', valor: (fila) => fila.nombre }];
const celdas = (nombre) => generarCsv(columnas, [{ nombre }]).split('\r\n')[1];

describe('generarCsv', () => {
  test('lleva BOM, separador para Excel en español y encabezados', () => {
    const csv = generarCsv([...columnas, { titulo: 'Rol', valor: (f) => f.rol }], [{ nombre: 'Lucía', rol: 'Tutor' }]);

    expect(csv).toBe('﻿"Nombre";"Rol"\r\n"Lucía";"Tutor"\r\n');
  });

  test.each(['=1+1', '+54', '-2', '@SUM(A1)', ' =1+1', '\t=1'])('%j no se ejecuta como fórmula', (texto) => {
    expect(celdas(texto)).toBe(`"'${texto}"`);
  });

  test('escapa comillas y separadores, y deja vacío lo que falta', () => {
    expect(celdas('Ana "Ani"; Pérez')).toBe('"Ana ""Ani""; Pérez"');
    expect(celdas(null)).toBe('""');
  });
});
