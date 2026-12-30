 

require('dotenv').config({ quiet: true });
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const usuarioRoutes = require('./server/v1/routes/usuario.routes');
const authRoutes = require('./server/v1/routes/auth.routes');
const grupoRoutes = require('./server/v1/routes/grupo.routes');
const publicacionRoutes = require('./server/v1/routes/publicacion.routes');
const palabraInapropiadaRoutes = require('./server/v1/routes/palabraInapropiada.routes');
const turnoRoutes = require('./server/v1/routes/turno.routes');
const AppError = require('./server/v1/errors/AppError');

const app = express();


const origenesPermitidos = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((origen) => origen.trim());

app.use(cors({
  origin: origenesPermitidos,
}));


app.use(helmet({
  referrerPolicy: { policy: 'no-referrer' },
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(express.json());
app.get('/api/health', (req, res) => res.json({ estado: 'ok' }));
app.use('/api/v1/usuarios', usuarioRoutes);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/grupos', grupoRoutes);
app.use('/api/v1/publicaciones', publicacionRoutes);
app.use('/api/v1/palabras-inapropiadas', palabraInapropiadaRoutes);
app.use('/api/v1/turnos', turnoRoutes);




app.use((req, res) => {
  res.status(404).json({ error: 'RUTA_NO_ENCONTRADA' });
});

app.use((error, req, res, next) => {
  const esImportacionPalabras = req.originalUrl.split('?')[0]
    === '/api/v1/palabras-inapropiadas/importar';
  const esImportacionGrupos = req.originalUrl.split('?')[0]
    .startsWith('/api/v1/grupos/importar');
  // Cuerpo que no es un JSON válido (lo detecta express.json antes de llegar a la ruta).
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: 'JSON_INVALIDO',
      mensaje: 'El cuerpo de la solicitud no es un JSON válido',
    });
  }
  if (error.code === 'LIMIT_FILE_SIZE') {
    if (esImportacionPalabras) {
      return res.status(400).json({
        error: 'ARCHIVO_DEMASIADO_GRANDE',
        mensaje: 'El archivo XLSX debe pesar menos de 5 MB',
      });
    }
    if (esImportacionGrupos) {
      return res.status(400).json({
        error: 'ARCHIVO_DEMASIADO_GRANDE',
        mensaje: 'El archivo XLSX debe pesar menos de 5 MB',
      });
    }
    return res.status(400).json({
      error: 'IMAGEN_DEMASIADO_GRANDE',
      mensaje: 'Cada imagen debe pesar menos de 5 MB',
    });
  }
  if (esImportacionPalabras && ['LIMIT_FILE_COUNT', 'LIMIT_UNEXPECTED_FILE'].includes(error.code)) {
    return res.status(400).json({
      error: 'ARCHIVO_INVALIDO',
      mensaje: 'Solo se permite subir un archivo usando el campo archivo',
    });
  }
  if (esImportacionGrupos && ['LIMIT_FILE_COUNT', 'LIMIT_UNEXPECTED_FILE'].includes(error.code)) {
    return res.status(400).json({
      error: 'ARCHIVO_INVALIDO',
      mensaje: 'Solo se permite subir un archivo usando el campo archivo',
    });
  }
  if (error.code === 'LIMIT_FILE_COUNT') {
    return res.status(400).json({
      error: 'DEMASIADAS_IMAGENES',
      mensaje: 'Se permiten hasta 10 imágenes por publicación',
    });
  }
  if (error.message === 'SOLO_IMAGENES') {
    return res.status(400).json({
      error: 'SOLO_IMAGENES',
      mensaje: 'Solo se permiten archivos JPG, PNG, WebP o GIF',
    });
  }
  if (error.message === 'SOLO_XLSX') {
    return res.status(400).json({
      error: 'SOLO_XLSX',
      mensaje: 'Solo se permiten archivos con extensión .xlsx',
    });
  }
  if (error instanceof AppError) {
    return res.status(error.statusCode).json({
      ...error.extra,
      error: error.code,
      mensaje: error.message,
    });
  }

  console.error('Error no controlado:', error);
  return res.status(500).json({ error: 'ERROR_INTERNO' });
});


module.exports = app;
