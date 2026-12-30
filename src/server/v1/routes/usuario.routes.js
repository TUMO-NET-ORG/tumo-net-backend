const express = require('express');
const rateLimit = require('express-rate-limit');
const {
  crearUsuario,
  crearUsuarioAdmin,
  obtenerUsuarioAdmin,
  editarUsuarioAdmin,
  solicitarCambioEmailAdmin,
  listarUsuariosAdmin,
  exportarUsuariosAdmin,
  cambiarEstadoAdmin,
  restablecerPasswordAdmin,
  listarCatalogosAdmin,
} = require('../controllers/usuario.controller');
const { autenticar } = require('../middleware/auth.middleware');
const { requerirRol } = require('../middleware/rol.middleware');
const { ROLES_TRABAJADORES, ROLES_ADMINISTRADORES } = require('../utils/roles');

const router = express.Router();

// Cada exportación saca datos personales del sistema: hasta 10 por hora por usuario.
const exportacionLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) => String(req.usuario.id),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    error: 'DEMASIADAS_SOLICITUDES',
    mensaje: 'Llegaste al máximo de exportaciones por hora. Intentá nuevamente más tarde.',
  },
});

// Autorregistro público (CU19). Siempre crea estudiantes.
router.post('/alta', crearUsuario);

/* Todas las rutas de gestión están abiertas a los trabajadores (RNF12). El servicio
 controla la jerarquía: solo se opera sobre usuarios con un rol igual o inferior
 al propio, y los datos y la contraseña de un trabajador solo los cambia un
 administrador o superadmin.*/

// CU01 (flujo principal, paso 2): listado para el administrador (RNF12).
router.get('/', autenticar, requerirRol(...ROLES_TRABAJADORES), listarUsuariosAdmin);

// Exportación a CSV (solo administradores). Va antes de /:id.
router.get(
  '/exportar',
  autenticar,
  requerirRol(...ROLES_ADMINISTRADORES),
  exportacionLimiter,
  exportarUsuariosAdmin,
);

router.get('/catalogos', autenticar, requerirRol(...ROLES_TRABAJADORES), listarCatalogosAdmin);

// CU01 (RF1): alta individual por el administrador (RNF12).
router.post('/', autenticar, requerirRol(...ROLES_TRABAJADORES), crearUsuarioAdmin);

// Consulta individual para la pantalla de edición del administrador.
router.get('/:id', autenticar, requerirRol(...ROLES_TRABAJADORES), obtenerUsuarioAdmin);

// CU01 (RF1): edición de datos por el administrador (RNF12).
router.patch(
  '/:id',
  autenticar,
  requerirRol(...ROLES_TRABAJADORES),
  editarUsuarioAdmin,
);

router.post(
  '/:id/cambio-email',
  autenticar,
  requerirRol(...ROLES_TRABAJADORES),
  solicitarCambioEmailAdmin,
);

// CU01 (flujo 3.b, RF2): cambio de estado y baja lógica (RNF12).
router.patch(
  '/:id/estado',
  autenticar,
  requerirRol(...ROLES_TRABAJADORES),
  cambiarEstadoAdmin,
);

// CU01 (flujo 3.a, RF4): contraseña temporal generada por el sistema (RNF12).
router.post(
  '/:id/restablecer-password',
  autenticar,
  requerirRol(...ROLES_TRABAJADORES),
  restablecerPasswordAdmin,
);

module.exports = router;
