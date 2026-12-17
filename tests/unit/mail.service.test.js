const mockSendMail = jest.fn();

jest.mock('nodemailer', () => ({
  createTransport: jest.fn(() => ({ sendMail: mockSendMail })),
}));

const {
  enviarCodigoVerificacion,
  enviarEnlaceRecuperacion,
  enviarEnlaceAccion,
} = require('../../src/server/v1/services/mail.service');

const ENV_ORIGINAL = { ...process.env };

beforeEach(() => {
  mockSendMail.mockReset().mockResolvedValue({});
  process.env.SMTP_HOST = 'smtp.test';
  process.env.SMTP_PORT = '1025';
  process.env.SMTP_USER = 'usuario';
  process.env.SMTP_PASSWORD = 'clave';
  process.env.SMTP_FROM = 'TUMO NET <no-responder@test.local>';
  process.env.FRONTEND_URL = 'http://front.test';
});

afterAll(() => {
  process.env = ENV_ORIGINAL;
});

function mailEnviado() {
  expect(mockSendMail).toHaveBeenCalledTimes(1);
  return mockSendMail.mock.calls[0][0];
}

describe('mail.service', () => {
  test('código de verificación: asunto, código y versión en texto plano', async () => {
    await enviarCodigoVerificacion('ana@gmail.com', '123456');

    const mail = mailEnviado();
    expect(mail.to).toBe('ana@gmail.com');
    expect(mail.subject).toBe('Tu código para activar tu cuenta de TUMO NET');
    expect(mail.html).toContain('123456');
    expect(mail.html).toContain('#702572');
    expect(mail.text).toContain('123456');
    expect(mail.text).toContain('vence en 15 minutos');
  });

  test('recuperación: botón con el enlace y aviso de que se usa una sola vez', async () => {
    await enviarEnlaceRecuperacion('ana@gmail.com', 'abc123');

    const mail = mailEnviado();
    const enlace = 'http://front.test/recuperar-contrasena#token=abc123';
    expect(mail.subject).toBe('Restablecé tu contraseña de TUMO NET');
    expect(mail.html).toContain(`href="${enlace}"`);
    expect(mail.html).toContain('Restablecer contraseña');
    expect(mail.text).toContain(enlace);
    expect(mail.text).toContain('se puede usar una sola vez');
  });

  test('invitación: bienvenida, botón para activar y vencimiento', async () => {
    await enviarEnlaceAccion('ana@gmail.com', 'tok', 'invitacion');

    const mail = mailEnviado();
    const enlace = 'http://front.test/establecer-contrasena#token=tok';
    expect(mail.subject).toBe(
      'Te damos la bienvenida a TUMO NET: activá tu cuenta',
    );
    expect(mail.html).toContain('Activar mi cuenta');
    expect(mail.html).toContain(`href="${enlace}"`);
    expect(mail.text).toContain(enlace);
    expect(mail.text).toContain('vence en 48 horas');
  });

  test('cambio de mail: botón para confirmar la nueva dirección', async () => {
    await enviarEnlaceAccion('nuevo@gmail.com', 'tok', 'cambio_email');

    const mail = mailEnviado();
    expect(mail.to).toBe('nuevo@gmail.com');
    expect(mail.subject).toBe('Confirmá tu nuevo mail en TUMO NET');
    expect(mail.html).toContain(
      'href="http://front.test/verificar-email#token=tok"',
    );
    expect(mail.text).toContain('sigue usando el mail anterior');
  });

  test('si el envío falla, devuelve un error 502 con su código', async () => {
    mockSendMail.mockRejectedValue(new Error('SMTP caído'));
    jest.spyOn(console, 'error').mockImplementation(() => {});

    await expect(
      enviarEnlaceAccion('ana@gmail.com', 'tok', 'invitacion'),
    ).rejects.toMatchObject({
      statusCode: 502,
      code: 'ENLACE_EMAIL_NO_ENVIADO',
    });
  });
});
