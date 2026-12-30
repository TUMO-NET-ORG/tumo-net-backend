
const express = require('express');
const path = require('path');
const multer = require('multer');
const { autenticar } = require('../middleware/auth.middleware');
const { requerirRol } = require('../middleware/rol.middleware');
const grupoController = require('../controllers/grupo.controller');
const { ROLES_ADMINISTRADORES, ROLES_TRABAJADORES } = require('../utils/roles');

const router = express.Router();
const importarXlsx = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, next) => {
    if (path.extname(file.originalname).toLowerCase() !== '.xlsx') {
      const error = new Error('SOLO_XLSX');
      error.statusCode = 400;
      return next(error);
    }
    return next(null, true);
  },
}).single('archivo');

router.get('/', autenticar, grupoController.listarGrupos);
router.get('/mis-grupos', autenticar, grupoController.listarMisGrupos);
router.post(
  '/importar/previsualizar',
  autenticar,
  requerirRol(...ROLES_ADMINISTRADORES),
  importarXlsx,
  grupoController.previsualizarImportacion,
);
router.post(
  '/importar',
  autenticar,
  requerirRol(...ROLES_ADMINISTRADORES),
  importarXlsx,
  grupoController.importarGrupos,
);
router.get(
  '/usuarios-disponibles',
  autenticar,
  requerirRol(...ROLES_TRABAJADORES),
  grupoController.listarUsuariosDisponibles,
);
router.get('/:id', autenticar, grupoController.obtenerGrupo);
// Pantalla de detalle: responsables e integrantes paginados, con buscador.
router.get('/:id/personas', autenticar, grupoController.listarPersonas);
router.post('/', autenticar, requerirRol(...ROLES_TRABAJADORES), grupoController.crearGrupo);
router.put('/:id', autenticar, requerirRol(...ROLES_TRABAJADORES), grupoController.editarGrupo);
// CU18: en los grupos de turno solo se editan los responsables.
router.put('/:id/responsables', autenticar, requerirRol(...ROLES_TRABAJADORES), grupoController.editarResponsables);
router.delete('/:id', autenticar, requerirRol(...ROLES_TRABAJADORES), grupoController.borrarGrupo);

module.exports = router;

