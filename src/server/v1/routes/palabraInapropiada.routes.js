const express = require('express');
const { autenticar } = require('../middleware/auth.middleware');
const { requerirRol } = require('../middleware/rol.middleware');
const palabraController = require('../controllers/palabraInapropiada.controller');
const { ROLES_ADMINISTRADORES } = require('../utils/roles');

// CU04: solo el administrador (o superadmin) gestiona la lista.
const soloAdministradores = [autenticar, requerirRol(...ROLES_ADMINISTRADORES)];

const router = express.Router();

// Cualquier usuario autenticado puede verificar su texto antes de publicar.
// Solo devuelve las palabras que aparecen en ese texto, no la lista completa.
router.post('/verificar', autenticar, palabraController.verificarTexto);

router.get('/', ...soloAdministradores, palabraController.listarPalabras);
router.get('/:id', ...soloAdministradores, palabraController.obtenerPalabra);
router.post('/', ...soloAdministradores, palabraController.crearPalabra);
router.put('/:id', ...soloAdministradores, palabraController.editarPalabra);
router.delete('/:id', ...soloAdministradores, palabraController.eliminarPalabra);

module.exports = router;
