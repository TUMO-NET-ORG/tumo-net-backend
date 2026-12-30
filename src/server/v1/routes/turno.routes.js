const express = require('express');
const { autenticar } = require('../middleware/auth.middleware');
const { requerirRol } = require('../middleware/rol.middleware');
const turnoController = require('../controllers/turno.controller');

const router = express.Router();

// CU18: la gestión de turnos (alta, edición y baja) es solo del superadmin.
const soloSuperadmin = requerirRol('superadmin');

// Público: el formulario de registro (sin sesión) muestra los turnos para elegir uno.
router.get('/', turnoController.listarTurnos);
router.get('/:id', autenticar, soloSuperadmin, turnoController.obtenerTurno);
router.post('/', autenticar, soloSuperadmin, turnoController.crearTurno);
router.patch('/:id', autenticar, soloSuperadmin, turnoController.editarTurno);
router.delete('/:id', autenticar, soloSuperadmin, turnoController.eliminarTurno);

module.exports = router;
