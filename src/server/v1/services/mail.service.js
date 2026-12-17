const nodemailer = require('nodemailer');
const AppError = require('../errors/AppError');
const { DURACION_INVITACION_HORAS } = require('../utils/invitacion');
const { armarMail } = require('../utils/plantillaMail');

let transporter;

function obtenerTransporter() {
  if (transporter) {
    return transporter;
  }

  const requiredConfig = [
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_USER',
    'SMTP_PASSWORD',
    'SMTP_FROM',
  ];
  const missingConfig = requiredConfig.filter(
    (variable) => !process.env[variable],
  );

  if (missingConfig.length > 0) {
    throw new AppError(
      500,
      'La configuración SMTP está incompleta',
      'CONFIGURACION_SMTP_INCOMPLETA',
    );
  }

  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT),
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASSWORD,
    },
  });

  return transporter;
}

// Mismo valor que DURACION_CODIGO_MINUTOS en usuario.service.js (código de
// verificación y enlace de cambio de mail).
const DURACION_CODIGO_MINUTOS = 15;

function frontendUrl() {
  return process.env.FRONTEND_URL || 'http://localhost:5173';
}

async function enviar(email, asunto, contenido) {
  const { html, text } = armarMail(contenido);
  await obtenerTransporter().sendMail({
    from: process.env.SMTP_FROM,
    to: email,
    subject: asunto,
    text,
    html,
  });
}

async function enviarCodigoVerificacion(email, codigo) {
  try {
    await enviar(email, 'Tu código para activar tu cuenta de TUMO NET', {
      titulo: 'Activá tu cuenta',
      parrafos: [
        'Gracias por registrarte en TUMO NET, la red social de la comunidad de TUMO Uruguay.',
        'Para activar tu cuenta, ingresá este código en la pantalla de verificación:',
      ],
      codigo,
      notas: [
        `El código vence en ${DURACION_CODIGO_MINUTOS} minutos. Si venció, podés pedir uno nuevo desde esa misma pantalla.`,
        'Si no te registraste en TUMO NET, podés ignorar este mail.',
      ],
    });
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    console.error('Error enviando email de verificación:', error.message);
    throw new AppError(
      502,
      'No se pudo enviar el email de verificación',
      'EMAIL_VERIFICACION_NO_ENVIADO',
    );
  }
}

async function enviarEnlaceRecuperacion(email, token) {
  try {
    const duracionToken = process.env.RECOVERY_TOKEN_EXPIRES_MINUTES || 15;
    const enlace = `${frontendUrl()}/recuperar-contrasena#token=${encodeURIComponent(token)}`;

    await enviar(email, 'Restablecé tu contraseña de TUMO NET', {
      titulo: 'Restablecé tu contraseña',
      parrafos: [
        'Recibimos un pedido para restablecer la contraseña de tu cuenta de TUMO NET.',
        'Para elegir una nueva, usá el botón de abajo.',
      ],
      boton: { texto: 'Restablecer contraseña', enlace },
      notas: [
        `El enlace vence en ${duracionToken} minutos y se puede usar una sola vez.`,
        'Si no lo pediste, podés ignorar este mail: tu contraseña sigue siendo la misma.',
      ],
    });
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    console.error('Error enviando enlace de recuperación:', error.message);
    throw new AppError(
      502,
      'No se pudo enviar el enlace de recuperación',
      'ENLACE_RECUPERACION_NO_ENVIADO',
    );
  }
}

function contenidoInvitacion(enlace) {
  return {
    asunto: 'Te damos la bienvenida a TUMO NET: activá tu cuenta',
    titulo: 'Te damos la bienvenida a TUMO NET',
    parrafos: [
      'Se creó una cuenta para vos en TUMO NET, la red social de la comunidad de TUMO Uruguay.',
      'Para empezar a usarla, activala con el botón de abajo. Vas a poder aceptar los términos y condiciones y elegir tu contraseña.',
    ],
    boton: { texto: 'Activar mi cuenta', enlace },
    notas: [
      `El enlace vence en ${DURACION_INVITACION_HORAS} horas. Si venció, podés pedir uno nuevo desde «Olvidé mi contraseña» en la pantalla de ingreso.`,
      'Si no esperabas este mail, podés ignorarlo.',
    ],
  };
}

function contenidoCambioEmail(enlace) {
  return {
    asunto: 'Confirmá tu nuevo mail en TUMO NET',
    titulo: 'Confirmá tu nuevo mail',
    parrafos: [
      'Se pidió cambiar el mail de tu cuenta de TUMO NET por esta dirección.',
      'Para confirmarlo, usá el botón de abajo.',
    ],
    boton: { texto: 'Confirmar mi mail', enlace },
    notas: [
      `El enlace vence en ${DURACION_CODIGO_MINUTOS} minutos. Hasta que lo confirmes, tu cuenta sigue usando el mail anterior.`,
      'Si no esperabas este cambio, podés ignorar este mail.',
    ],
  };
}

async function enviarEnlaceAccion(email, token, tipo) {
  try {
    const esInvitacion = tipo === 'invitacion';
    const ruta = esInvitacion ? 'establecer-contrasena' : 'verificar-email';
    const enlace = `${frontendUrl()}/${ruta}#token=${encodeURIComponent(token)}`;
    const { asunto, ...contenido } = esInvitacion
      ? contenidoInvitacion(enlace)
      : contenidoCambioEmail(enlace);

    await enviar(email, asunto, contenido);
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    console.error('Error enviando enlace de acción:', error.message);
    throw new AppError(
      502,
      'No se pudo enviar el enlace por email',
      'ENLACE_EMAIL_NO_ENVIADO',
    );
  }
}

module.exports = {
  enviarCodigoVerificacion,
  enviarEnlaceRecuperacion,
  enviarEnlaceAccion,
};
