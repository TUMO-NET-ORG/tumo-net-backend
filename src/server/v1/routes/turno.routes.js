const express = require('express');
const { autenticar } = require('../middleware/auth.middleware');
const { requerirRol } = require('../middleware/rol.middleware');
const turnoController = require('../controllers/turno.controller');
// Dan de alta turnos: superadmin, administrador y staff.
const ROLES_ALTA_TURNOS = ['superadmin', 'administrador', 'staff'];

const router = express.Router();

// CU18: por ahora los turnos solo se listan y se dan de alta.
// Público: el formulario de registro (sin sesión) muestra los turnos para elegir uno.
router.get('/', turnoController.listarTurnos);
router.post('/', autenticar, requerirRol(...ROLES_ALTA_TURNOS), turnoController.crearTurno);

module.exports = router;
