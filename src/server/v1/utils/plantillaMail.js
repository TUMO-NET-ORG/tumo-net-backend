// Plantilla común de los mails automáticos de TUMO NET: arma la versión HTML
// (con los colores de TUMO y estilos en línea, como piden los clientes de correo)
// y la versión en texto plano, para clientes que no muestran HTML.

const COLORES = {
  violeta: '#702572',
  naranja: '#faa61a',
  texto: '#2f343b',
  textoSuave: '#6b7078',
  fondo: '#f5f5f6',
  blanco: '#ffffff',
};

const PIE =
  'Este es un mensaje automático de TUMO NET. Por favor, no respondas este mail.';

function parrafoHtml(texto) {
  return `<p style="margin:0 0 16px">${texto}</p>`;
}

function botonHtml({ texto, enlace }) {
  return `
    <p style="margin:24px 0">
      <a href="${enlace}"
        style="display:inline-block;padding:14px 28px;background:${COLORES.violeta};color:${COLORES.blanco};text-decoration:none;border-radius:8px;font-weight:bold">
        ${texto}
      </a>
    </p>`;
}

function codigoHtml(codigo) {
  return `
    <p style="margin:24px 0;text-align:center">
      <span style="display:inline-block;padding:16px 32px;background:${COLORES.fondo};border-radius:8px;font-size:32px;font-weight:bold;letter-spacing:8px;color:${COLORES.violeta}">
        ${codigo}
      </span>
    </p>`;
}

/* Arma un mail con: título, saludo, párrafos, un botón o un código (opcional)
   y notas finales. Devuelve { html, text }. */
function armarMail({ titulo, parrafos = [], boton, codigo, notas = [] }) {
  const cuerpo = [
    parrafoHtml('¡Hola!'),
    ...parrafos.map(parrafoHtml),
    boton ? botonHtml(boton) : '',
    codigo ? codigoHtml(codigo) : '',
    ...notas.map(
      (nota) =>
        `<p style="margin:0 0 12px;font-size:14px;color:${COLORES.textoSuave}">${nota}</p>`,
    ),
  ].join('');

  const html = `
<div style="background:${COLORES.fondo};padding:32px 16px;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:560px;margin:0 auto;background:${COLORES.blanco};border-radius:12px;overflow:hidden;border-top:6px solid ${COLORES.naranja}">
    <div style="background:${COLORES.violeta};padding:20px 32px">
      <span style="color:${COLORES.blanco};font-size:22px;font-weight:bold;letter-spacing:1px">TUMO NET</span>
    </div>
    <div style="padding:32px;color:${COLORES.texto};font-size:16px;line-height:1.5">
      <h1 style="margin:0 0 20px;font-size:22px;color:${COLORES.violeta}">${titulo}</h1>
      ${cuerpo}
    </div>
  </div>
  <p style="max-width:560px;margin:16px auto 0;font-size:12px;color:${COLORES.textoSuave};text-align:center">${PIE}</p>
</div>`;

  const text = [
    titulo,
    '',
    '¡Hola!',
    '',
    ...parrafos.flatMap((p) => [p, '']),
    ...(boton ? [`${boton.texto}: ${boton.enlace}`, ''] : []),
    ...(codigo ? [codigo, ''] : []),
    ...notas.flatMap((n) => [n, '']),
    '--',
    PIE,
  ].join('\n');

  return { html, text };
}

module.exports = { armarMail };
