const ExcelJS = require('exceljs');
const Joi = require('joi');
const grupoRepository = require('../repositories/grupo.repository');
const { emailSchema } = require('../validators/email.validator');
const { ROLES_TRABAJADORES } = require('../utils/roles');
const AppError = require('../errors/AppError');

const MAX_FILAS = 10000;
const CABECERAS_GRUPOS = ['nombre', 'descripcion'];
const CABECERAS_INTEGRANTES = ['nombre_grupo', 'email', 'tipo'];
const CABECERAS_DESVINCULAR = ['nombre_grupo', 'email'];
const CABECERAS_TRASLADAR = ['grupo_origen', 'grupo_destino', 'email', 'tipo_destino'];
const emailImportacionSchema = emailSchema.messages({
  'any.required': 'El email es obligatorio',
  'string.base': 'El email debe ser texto',
  'string.empty': 'El email no puede estar vacío',
  'string.email': 'El email no tiene un formato válido',
  'string.max': 'El email puede tener hasta 255 caracteres',
});
const nombreGrupoImportacionSchema = Joi.string().trim().min(3).max(100).required().messages({
  'any.required': 'El nombre del grupo es obligatorio',
  'string.base': 'El nombre del grupo debe ser texto',
  'string.empty': 'El nombre del grupo no puede estar vacío',
  'string.min': 'El nombre del grupo debe tener al menos 3 caracteres',
  'string.max': 'El nombre del grupo puede tener hasta 100 caracteres',
});

const datosGrupoSchema = Joi.object({
  nombre: Joi.string().trim().min(3).max(100).required(),
  descripcion: Joi.string().trim().max(500).allow('', null),
});

function clave(texto) {
  return texto
    .trim()
    .toLocaleLowerCase('es')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function errorFormato(mensaje) {
  return new AppError(400, mensaje, 'ARCHIVO_XLSX_INVALIDO');
}

async function cargarWorkbook(buffer) {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    throw errorFormato('El archivo no es un XLSX válido');
  }
  return workbook;
}

function validarHoja(hoja, cabeceras) {
  if (!hoja) {
    throw errorFormato(`Falta la hoja "${cabeceras === CABECERAS_GRUPOS ? 'Grupos' : 'Integrantes'}"`);
  }
  const fila = hoja.getRow(1);
  const valores = cabeceras.map((_, indice) => fila.getCell(indice + 1).value);
  const columnasExtra = [];
  fila.eachCell({ includeEmpty: false }, (celda, columna) => {
    if (columna > cabeceras.length && celda.value != null && celda.value !== '') {
      columnasExtra.push(columna);
    }
  });
  const validas = valores.every((valor, indice) =>
    typeof valor === 'string' && clave(valor.replace(/^\uFEFF/, '')) === cabeceras[indice],
  );
  if (!validas || columnasExtra.length > 0) {
    throw errorFormato(
      `La hoja "${hoja.name}" debe comenzar con estos encabezados, en este orden: ${cabeceras.join(', ')}`,
    );
  }
}

function leerFila(hoja, fila, cantidadColumnas, errores) {
  let columnaExtra = false;
  fila.eachCell({ includeEmpty: false }, (_celda, columna) => {
    if (columna > cantidadColumnas) columnaExtra = true;
  });
  if (columnaExtra) {
    errores.push({
      hoja: hoja.name,
      fila: fila.number,
      mensaje: `La fila no puede tener más de ${cantidadColumnas} columnas`,
    });
  }

  const valores = [];
  for (let columna = 1; columna <= cantidadColumnas; columna += 1) {
    const valor = fila.getCell(columna).value;
    if (valor == null || valor === '') {
      valores.push('');
    } else if (typeof valor === 'string') {
      valores.push(valor.trim());
    } else {
      errores.push({
        hoja: hoja.name,
        fila: fila.number,
        mensaje: 'Las celdas deben contener texto, no fórmulas ni valores numéricos',
      });
      return null;
    }
  }

  return valores.every((valor) => valor === '') ? null : valores;
}

function leerFilas(hoja, cantidadColumnas, errores) {
  const filas = [];
  hoja.eachRow({ includeEmpty: false }, (fila) => {
    if (fila.number === 1) return;
    if (fila.number > MAX_FILAS + 1) {
      errores.push({
        hoja: hoja.name,
        fila: fila.number,
        mensaje: `El archivo no puede superar ${MAX_FILAS} filas de datos`,
      });
      return;
    }
    const valores = leerFila(hoja, fila, cantidadColumnas, errores);
    if (valores) filas.push({ fila: fila.number, valores });
  });
  return filas;
}

async function analizarArchivo(buffer) {
  const workbook = await cargarWorkbook(buffer);

  if (workbook.worksheets.length !== 2) {
    throw errorFormato('El archivo debe contener exactamente las hojas "Grupos" e "Integrantes"');
  }
  const hojas = new Map(workbook.worksheets.map((hoja) => [hoja.name.toLocaleLowerCase('es'), hoja]));
  const hojaGrupos = hojas.get('grupos');
  const hojaIntegrantes = hojas.get('integrantes');
  validarHoja(hojaGrupos, CABECERAS_GRUPOS);
  validarHoja(hojaIntegrantes, CABECERAS_INTEGRANTES);

  const errores = [];
  const grupos = [];
  const gruposPorClave = new Map();
  for (const { fila, valores } of leerFilas(hojaGrupos, CABECERAS_GRUPOS.length, errores)) {
    const [nombre, descripcion] = valores;
    const validacion = datosGrupoSchema.validate({ nombre, descripcion: descripcion || null });
    if (validacion.error) {
      errores.push({ hoja: hojaGrupos.name, fila, mensaje: validacion.error.details[0].message });
      continue;
    }

    const nombreClave = clave(validacion.value.nombre);
    if (gruposPorClave.has(nombreClave)) {
      errores.push({ hoja: hojaGrupos.name, fila, mensaje: 'El nombre del grupo está repetido en el archivo' });
      continue;
    }
    const grupo = {
      nombre: validacion.value.nombre,
      descripcion: validacion.value.descripcion || null,
      nombreClave,
      fila,
    };
    grupos.push(grupo);
    gruposPorClave.set(nombreClave, grupo);
  }

  if (grupos.length === 0) {
    errores.push({ hoja: hojaGrupos.name, fila: 2, mensaje: 'No hay grupos válidos para importar' });
  }

  const asignacionesPorClave = new Map();
  let asignacionesDuplicadas = 0;
  for (const { fila, valores } of leerFilas(hojaIntegrantes, CABECERAS_INTEGRANTES.length, errores)) {
    const [nombreGrupo, emailOriginal, tipoOriginal] = valores;
    let filaValida = true;
    const nombreGrupoClave = clave(nombreGrupo);
    const grupo = gruposPorClave.get(nombreGrupoClave);
    if (!grupo) {
      errores.push({
        hoja: hojaIntegrantes.name,
        fila,
        mensaje: `El grupo "${nombreGrupo}" no está definido en la hoja Grupos`,
      });
      filaValida = false;
    }

    const validacionEmail = emailImportacionSchema.validate(emailOriginal);
    if (validacionEmail.error) {
      errores.push({
        hoja: hojaIntegrantes.name,
        fila,
        mensaje: validacionEmail.error.details[0].message,
      });
      filaValida = false;
    }

    const tipo = tipoOriginal.toLocaleLowerCase('es');
    if (!['responsable', 'integrante'].includes(tipo)) {
      errores.push({
        hoja: hojaIntegrantes.name,
        fila,
        mensaje: 'El tipo debe ser "responsable" o "integrante"',
      });
      filaValida = false;
    }
    if (!filaValida) continue;

    const email = validacionEmail.value;
    const asignacionClave = `${nombreGrupoClave}:${email}`;
    const existente = asignacionesPorClave.get(asignacionClave);
    if (existente) {
      asignacionesDuplicadas += 1;
      if (tipo === 'responsable') existente.tipo = 'responsable';
      continue;
    }
    asignacionesPorClave.set(asignacionClave, {
      nombreGrupo: grupo.nombre,
      nombreGrupoClave,
      email,
      tipo,
      fila,
    });
  }

  const asignaciones = [...asignacionesPorClave.values()];
  if (asignaciones.length === 0) {
    errores.push({ hoja: hojaIntegrantes.name, fila: 2, mensaje: 'No hay integrantes para asignar' });
  }

  const emails = [...new Set(asignaciones.map((asignacion) => asignacion.email))];
  const [usuarios, gruposExistentes] = await Promise.all([
    grupoRepository.buscarUsuariosPorEmails(emails),
    grupoRepository.buscarGruposPorNombres(grupos.map((grupo) => grupo.nombre)),
  ]);
  const usuariosPorEmail = new Map(usuarios.map((usuario) => [usuario.email.toLowerCase(), usuario]));
  const gruposExistentesPorClave = new Map(
    gruposExistentes.map((grupo) => [clave(grupo.nombre), grupo]),
  );

  for (const asignacion of asignaciones) {
    const usuario = usuariosPorEmail.get(asignacion.email);
    if (!usuario) {
      errores.push({
        hoja: hojaIntegrantes.name,
        fila: asignacion.fila,
        mensaje: `El email "${asignacion.email}" no existe en la base de datos`,
      });
      continue;
    }
    if (usuario.estado !== 'activo') {
      errores.push({
        hoja: hojaIntegrantes.name,
        fila: asignacion.fila,
        mensaje: `El usuario "${asignacion.email}" no está activo`,
      });
      continue;
    }
    if (asignacion.tipo === 'responsable' && !ROLES_TRABAJADORES.includes(usuario.rol)) {
      errores.push({
        hoja: hojaIntegrantes.name,
        fila: asignacion.fila,
        mensaje: `El usuario "${asignacion.email}" no puede ser responsable porque es estudiante`,
      });
      continue;
    }
    asignacion.usuarioId = usuario.id;
  }

  for (const grupo of grupos) {
    const existente = gruposExistentesPorClave.get(grupo.nombreClave);
    if (!existente) {
      grupo.existenteId = null;
      continue;
    }
    grupo.existenteId = existente.id;
    if (!existente.activo) {
      errores.push({
        hoja: hojaGrupos.name,
        fila: grupo.fila,
        mensaje: `El grupo "${grupo.nombre}" existe, pero está dado de baja`,
      });
    } else if (existente.tipo !== 'personalizado') {
      errores.push({
        hoja: hojaGrupos.name,
        fila: grupo.fila,
        mensaje: `El grupo "${grupo.nombre}" es un grupo de turno y no se puede importar`,
      });
    }
  }

  const gruposNuevos = grupos.filter((grupo) => !grupo.existenteId);
  for (const grupo of gruposNuevos) {
    const tieneResponsable = asignaciones.some(
      (asignacion) => asignacion.nombreGrupoClave === grupo.nombreClave
        && asignacion.tipo === 'responsable'
        && asignacion.usuarioId,
    );
    if (!tieneResponsable) {
      errores.push({
        hoja: hojaGrupos.name,
        fila: grupo.fila,
        mensaje: `El grupo nuevo "${grupo.nombre}" necesita al menos un responsable activo`,
      });
    }
  }

  const gruposActivosExistentes = grupos.filter(
    (grupo) => grupo.existenteId && !errores.some((error) => error.hoja === hojaGrupos.name && error.fila === grupo.fila),
  );
  const responsablesActuales = await grupoRepository.buscarGruposConResponsables(
    gruposActivosExistentes.map((grupo) => grupo.existenteId),
  );
  const gruposConResponsables = new Set(responsablesActuales.map((fila) => fila.grupo_id));
  for (const grupo of gruposActivosExistentes) {
    const responsableEnArchivo = asignaciones.some(
      (asignacion) => asignacion.nombreGrupoClave === grupo.nombreClave
        && asignacion.tipo === 'responsable'
        && asignacion.usuarioId,
    );
    if (!gruposConResponsables.has(grupo.existenteId) && !responsableEnArchivo) {
      errores.push({
        hoja: hojaGrupos.name,
        fila: grupo.fila,
        mensaje: `El grupo "${grupo.nombre}" necesita mantener al menos un responsable`,
      });
    }
  }

  const asignacionesValidas = asignaciones.filter((asignacion) => asignacion.usuarioId);
  const membresias = await grupoRepository.buscarMembresias(
    gruposActivosExistentes.map((grupo) => grupo.existenteId),
    [...new Set(asignacionesValidas.map((asignacion) => asignacion.usuarioId))],
  );
  const membresiasActuales = new Map(membresias.map((membresia) => [
    `${membresia.grupo_id}:${membresia.usuario_id}`,
    Boolean(membresia.es_responsable),
  ]));
  const gruposNuevosValidos = new Set(
    gruposNuevos.filter((grupo) => !errores.some((error) => error.hoja === hojaGrupos.name && error.fila === grupo.fila))
      .map((grupo) => grupo.nombreClave),
  );
  const resumen = {
    gruposNuevos: gruposNuevosValidos.size,
    gruposExistentes: gruposActivosExistentes.length,
    integrantesNuevos: 0,
    integrantesExistentes: 0,
    responsablesPromovidos: 0,
    asignacionesDuplicadas,
  };
  for (const asignacion of asignacionesValidas) {
    const grupo = gruposPorClave.get(asignacion.nombreGrupoClave);
    if (!grupo || (grupo.existenteId && !gruposActivosExistentes.includes(grupo))) continue;
    const claveMembresia = `${grupo.existenteId}:${asignacion.usuarioId}`;
    if (!grupo.existenteId || !membresiasActuales.has(claveMembresia)) {
      resumen.integrantesNuevos += 1;
    } else {
      resumen.integrantesExistentes += 1;
      if (asignacion.tipo === 'responsable' && !membresiasActuales.get(claveMembresia)) {
        resumen.responsablesPromovidos += 1;
      }
    }
  }

  return {
    valido: errores.length === 0,
    errores,
    resumen,
    grupos,
    asignaciones: asignacionesValidas,
  };
}

function validarNombreGrupo(valor, hoja, fila, errores) {
  const validacion = nombreGrupoImportacionSchema.validate(valor);
  if (validacion.error) {
    errores.push({ hoja, fila, mensaje: validacion.error.details[0].message });
    return null;
  }
  return validacion.value;
}

function validarEmail(valor, hoja, fila, errores) {
  const validacion = emailImportacionSchema.validate(valor);
  if (validacion.error) {
    errores.push({ hoja, fila, mensaje: validacion.error.details[0].message });
    return null;
  }
  return validacion.value;
}

async function analizarArchivoDesvincular(buffer) {
  const workbook = await cargarWorkbook(buffer);
  if (workbook.worksheets.length !== 1) {
    throw errorFormato('El archivo debe contener exactamente la hoja "Integrantes"');
  }
  const hoja = workbook.worksheets[0];
  if (clave(hoja.name) !== 'integrantes') {
    throw errorFormato('El archivo debe contener la hoja "Integrantes"');
  }
  validarHoja(hoja, CABECERAS_DESVINCULAR);

  const errores = [];
  const porClave = new Map();
  let filasDuplicadas = 0;
  for (const { fila, valores } of leerFilas(hoja, CABECERAS_DESVINCULAR.length, errores)) {
    const [nombreOriginal, emailOriginal] = valores;
    const nombreGrupo = validarNombreGrupo(nombreOriginal, hoja.name, fila, errores);
    const email = validarEmail(emailOriginal, hoja.name, fila, errores);
    if (!nombreGrupo || !email) continue;

    const registroClave = `${clave(nombreGrupo)}:${email.toLowerCase()}`;
    if (porClave.has(registroClave)) {
      filasDuplicadas += 1;
      continue;
    }
    porClave.set(registroClave, {
      nombreGrupo,
      nombreGrupoClave: clave(nombreGrupo),
      email,
      fila,
    });
  }

  const registros = [...porClave.values()];
  if (registros.length === 0) {
    errores.push({ hoja: hoja.name, fila: 2, mensaje: 'No hay integrantes para desvincular' });
  }

  const [usuarios, grupos] = await Promise.all([
    grupoRepository.buscarUsuariosPorEmails([...new Set(registros.map((registro) => registro.email))]),
    grupoRepository.buscarGruposPorNombres([...new Set(registros.map((registro) => registro.nombreGrupo))]),
  ]);
  const usuariosPorEmail = new Map(usuarios.map((usuario) => [usuario.email.toLowerCase(), usuario]));
  const gruposPorClave = new Map(grupos.map((grupo) => [clave(grupo.nombre), grupo]));

  for (const registro of registros) {
    const grupo = gruposPorClave.get(registro.nombreGrupoClave);
    if (!grupo) {
      errores.push({
        hoja: hoja.name,
        fila: registro.fila,
        mensaje: `El grupo "${registro.nombreGrupo}" no existe`,
      });
      continue;
    }
    if (!grupo.activo) {
      errores.push({
        hoja: hoja.name,
        fila: registro.fila,
        mensaje: `El grupo "${grupo.nombre}" está dado de baja`,
      });
      continue;
    }
    if (grupo.tipo !== 'personalizado') {
      errores.push({
        hoja: hoja.name,
        fila: registro.fila,
        mensaje: `El grupo "${grupo.nombre}" es un grupo de turno y no se puede modificar con esta operación`,
      });
      continue;
    }

    const usuario = usuariosPorEmail.get(registro.email.toLowerCase());
    if (!usuario) {
      errores.push({
        hoja: hoja.name,
        fila: registro.fila,
        mensaje: `El email "${registro.email}" no existe en la base de datos`,
      });
      continue;
    }
    registro.grupoId = grupo.id;
    registro.nombreGrupo = grupo.nombre;
    registro.usuarioId = usuario.id;
  }

  const registrosValidos = registros.filter((registro) => registro.grupoId && registro.usuarioId);
  const grupoIds = [...new Set(registrosValidos.map((registro) => registro.grupoId))];
  const usuarioIds = [...new Set(registrosValidos.map((registro) => registro.usuarioId))];
  const [membresias, responsables] = await Promise.all([
    grupoRepository.buscarMembresias(grupoIds, usuarioIds),
    grupoRepository.buscarResponsablesPorGrupos(grupoIds),
  ]);
  const membresiasPorClave = new Map(membresias.map((membresia) => [
    `${membresia.grupo_id}:${membresia.usuario_id}`,
    Boolean(membresia.es_responsable),
  ]));
  const responsablesPorGrupo = new Map();
  for (const responsable of responsables) {
    responsablesPorGrupo.set(
      responsable.grupo_id,
      (responsablesPorGrupo.get(responsable.grupo_id) || 0) + 1,
    );
  }

  const responsablesAEliminar = new Map();
  let integrantesDesvinculados = 0;
  let integrantesYaDesvinculados = 0;
  for (const registro of registrosValidos) {
    const membresiaClave = `${registro.grupoId}:${registro.usuarioId}`;
    if (!membresiasPorClave.has(membresiaClave)) {
      integrantesYaDesvinculados += 1;
      continue;
    }
    integrantesDesvinculados += 1;
    if (membresiasPorClave.get(membresiaClave)) {
      responsablesAEliminar.set(
        registro.grupoId,
        (responsablesAEliminar.get(registro.grupoId) || 0) + 1,
      );
    }
  }

  for (const [grupoId, cantidad] of responsablesAEliminar) {
    if ((responsablesPorGrupo.get(grupoId) || 0) - cantidad < 1) {
      const registro = registrosValidos.find((item) => item.grupoId === grupoId);
      errores.push({
        hoja: hoja.name,
        fila: registro.fila,
        mensaje: `No se puede dejar al grupo "${registro.nombreGrupo}" sin un responsable`,
      });
    }
  }

  return {
    valido: errores.length === 0,
    errores,
    resumen: { integrantesDesvinculados, integrantesYaDesvinculados, filasDuplicadas },
    registros: registrosValidos,
  };
}

async function analizarArchivoTrasladar(buffer) {
  const workbook = await cargarWorkbook(buffer);
  if (workbook.worksheets.length !== 1) {
    throw errorFormato('El archivo debe contener exactamente la hoja "Traslados"');
  }
  const hoja = workbook.worksheets[0];
  if (clave(hoja.name) !== 'traslados') {
    throw errorFormato('El archivo debe contener la hoja "Traslados"');
  }
  validarHoja(hoja, CABECERAS_TRASLADAR);

  const errores = [];
  const registros = [];
  const personasVistas = new Map();
  for (const { fila, valores } of leerFilas(hoja, CABECERAS_TRASLADAR.length, errores)) {
    const [origenOriginal, destinoOriginal, emailOriginal, tipoOriginal] = valores;
    const grupoOrigen = validarNombreGrupo(origenOriginal, hoja.name, fila, errores);
    const grupoDestino = validarNombreGrupo(destinoOriginal, hoja.name, fila, errores);
    const email = validarEmail(emailOriginal, hoja.name, fila, errores);
    if (!grupoOrigen || !grupoDestino || !email) continue;

    const origenClave = clave(grupoOrigen);
    const destinoClave = clave(grupoDestino);
    if (origenClave === destinoClave) {
      errores.push({
        hoja: hoja.name,
        fila,
        mensaje: 'El grupo de origen y el grupo de destino deben ser distintos',
      });
      continue;
    }

    const tipoDestino = tipoOriginal.toLocaleLowerCase('es');
    if (!['responsable', 'integrante'].includes(tipoDestino)) {
      errores.push({
        hoja: hoja.name,
        fila,
        mensaje: 'El tipo_destino debe ser "responsable" o "integrante"',
      });
      continue;
    }

    const emailClave = email.toLowerCase();
    if (personasVistas.has(emailClave)) {
      errores.push({
        hoja: hoja.name,
        fila,
        mensaje: `El email "${email}" aparece más de una vez; cada persona solo puede trasladarse una vez por archivo`,
      });
      continue;
    }
    personasVistas.set(emailClave, fila);
    registros.push({
      grupoOrigen,
      grupoOrigenClave: origenClave,
      grupoDestino,
      grupoDestinoClave: destinoClave,
      email,
      tipoDestino,
      fila,
    });
  }

  if (registros.length === 0) {
    errores.push({ hoja: hoja.name, fila: 2, mensaje: 'No hay integrantes para trasladar' });
  }

  const nombresGrupos = [...new Set(registros.flatMap((registro) => [
    registro.grupoOrigen,
    registro.grupoDestino,
  ]))];
  const [usuarios, grupos] = await Promise.all([
    grupoRepository.buscarUsuariosPorEmails([...new Set(registros.map((registro) => registro.email))]),
    grupoRepository.buscarGruposPorNombres(nombresGrupos),
  ]);
  const usuariosPorEmail = new Map(usuarios.map((usuario) => [usuario.email.toLowerCase(), usuario]));
  const gruposPorClave = new Map(grupos.map((grupo) => [clave(grupo.nombre), grupo]));

  for (const registro of registros) {
    const grupoOrigen = gruposPorClave.get(registro.grupoOrigenClave);
    const grupoDestino = gruposPorClave.get(registro.grupoDestinoClave);
    for (const [grupo, nombreSolicitado] of [
      [grupoOrigen, registro.grupoOrigen],
      [grupoDestino, registro.grupoDestino],
    ]) {
      if (!grupo) {
        errores.push({
          hoja: hoja.name,
          fila: registro.fila,
          mensaje: `El grupo "${nombreSolicitado}" no existe`,
        });
      } else if (!grupo.activo) {
        errores.push({
          hoja: hoja.name,
          fila: registro.fila,
          mensaje: `El grupo "${grupo.nombre}" está dado de baja`,
        });
      } else if (grupo.tipo !== 'personalizado') {
        errores.push({
          hoja: hoja.name,
          fila: registro.fila,
          mensaje: `El grupo "${grupo.nombre}" es un grupo de turno y no se puede modificar con esta operación`,
        });
      }
    }

    const usuario = usuariosPorEmail.get(registro.email.toLowerCase());
    if (!usuario) {
      errores.push({
        hoja: hoja.name,
        fila: registro.fila,
        mensaje: `El email "${registro.email}" no existe en la base de datos`,
      });
    } else if (usuario.estado !== 'activo') {
      errores.push({
        hoja: hoja.name,
        fila: registro.fila,
        mensaje: `El usuario "${registro.email}" no está activo`,
      });
    } else if (registro.tipoDestino === 'responsable' && !ROLES_TRABAJADORES.includes(usuario.rol)) {
      errores.push({
        hoja: hoja.name,
        fila: registro.fila,
        mensaje: `El usuario "${registro.email}" no puede ser responsable porque es estudiante`,
      });
    } else {
      registro.usuarioId = usuario.id;
    }

    if (grupoOrigen?.activo && grupoOrigen.tipo === 'personalizado') {
      registro.grupoOrigenId = grupoOrigen.id;
      registro.grupoOrigen = grupoOrigen.nombre;
    }
    if (grupoDestino?.activo && grupoDestino.tipo === 'personalizado') {
      registro.grupoDestinoId = grupoDestino.id;
      registro.grupoDestino = grupoDestino.nombre;
    }
  }

  const registrosValidos = registros.filter((registro) =>
    registro.grupoOrigenId && registro.grupoDestinoId && registro.usuarioId,
  );
  const grupoIds = [...new Set(registrosValidos.flatMap((registro) => [
    registro.grupoOrigenId,
    registro.grupoDestinoId,
  ]))];
  const usuarioIds = [...new Set(registrosValidos.map((registro) => registro.usuarioId))];
  const [membresias, responsables] = await Promise.all([
    grupoRepository.buscarMembresias(grupoIds, usuarioIds),
    grupoRepository.buscarResponsablesPorGrupos(grupoIds),
  ]);
  const membresiasPorClave = new Map(membresias.map((membresia) => [
    `${membresia.grupo_id}:${membresia.usuario_id}`,
    Boolean(membresia.es_responsable),
  ]));
  const responsablesPorGrupo = new Map();
  for (const responsable of responsables) {
    responsablesPorGrupo.set(
      responsable.grupo_id,
      (responsablesPorGrupo.get(responsable.grupo_id) || 0) + 1,
    );
  }

  const responsablesFinales = new Map(
    [...responsablesPorGrupo].map(([grupoId, cantidad]) => [grupoId, cantidad]),
  );
  let integrantesAgregados = 0;
  let integrantesYaEnDestino = 0;
  let responsablesPromovidos = 0;
  for (const registro of registrosValidos) {
    const membresiaOrigen = membresiasPorClave.get(`${registro.grupoOrigenId}:${registro.usuarioId}`);
    if (membresiaOrigen === undefined) {
      errores.push({
        hoja: hoja.name,
        fila: registro.fila,
        mensaje: `El usuario "${registro.email}" no pertenece al grupo de origen "${registro.grupoOrigen}"`,
      });
      continue;
    }
    if (membresiaOrigen) {
      responsablesFinales.set(
        registro.grupoOrigenId,
        (responsablesFinales.get(registro.grupoOrigenId) || 0) - 1,
      );
    }

    const destinoClave = `${registro.grupoDestinoId}:${registro.usuarioId}`;
    if (!membresiasPorClave.has(destinoClave)) {
      integrantesAgregados += 1;
      if (registro.tipoDestino === 'responsable') {
        responsablesFinales.set(
          registro.grupoDestinoId,
          (responsablesFinales.get(registro.grupoDestinoId) || 0) + 1,
        );
      }
    } else {
      integrantesYaEnDestino += 1;
      if (registro.tipoDestino === 'responsable' && !membresiasPorClave.get(destinoClave)) {
        responsablesPromovidos += 1;
        responsablesFinales.set(
          registro.grupoDestinoId,
          (responsablesFinales.get(registro.grupoDestinoId) || 0) + 1,
        );
      }
    }
  }

  for (const grupoId of grupoIds) {
    if ((responsablesFinales.get(grupoId) || 0) < 1) {
      const registro = registrosValidos.find(
        (item) => item.grupoOrigenId === grupoId || item.grupoDestinoId === grupoId,
      );
      if (registro) {
        errores.push({
          hoja: hoja.name,
          fila: registro.fila,
          mensaje: `La operación dejaría al grupo "${registro.grupoOrigenId === grupoId ? registro.grupoOrigen : registro.grupoDestino}" sin un responsable`,
        });
      }
    }
  }

  return {
    valido: errores.length === 0,
    errores,
    resumen: {
      integrantesTrasladados: registrosValidos.filter((registro) =>
        membresiasPorClave.has(`${registro.grupoOrigenId}:${registro.usuarioId}`),
      ).length,
      integrantesAgregados,
      integrantesYaEnDestino,
      responsablesPromovidos,
    },
    registros: registrosValidos,
  };
}

function obtenerAnalizador(operacion) {
  if (operacion === 'agregar') return analizarArchivo;
  if (operacion === 'desvincular') return analizarArchivoDesvincular;
  if (operacion === 'trasladar') return analizarArchivoTrasladar;
  throw new AppError(400, 'La operación seleccionada no es válida', 'OPERACION_INVALIDA');
}

async function previsualizarArchivo(buffer, operacion = 'agregar') {
  const analisis = await obtenerAnalizador(operacion)(buffer);
  return { valido: analisis.valido, errores: analisis.errores, resumen: analisis.resumen };
}

async function importarArchivo(buffer, creadoPor, operacion = 'agregar') {
  const analisis = await obtenerAnalizador(operacion)(buffer);
  if (!analisis.valido) {
    throw new AppError(
      400,
      'El archivo contiene errores. Corregilos y volvé a validarlo antes de continuar.',
      'IMPORTACION_INVALIDA',
      { errores: analisis.errores },
    );
  }

  let resultado;
  try {
    if (operacion === 'agregar') {
      resultado = await grupoRepository.importarGrupos({
        grupos: analisis.grupos,
        asignaciones: analisis.asignaciones,
        creadoPor,
      });
    } else if (operacion === 'desvincular') {
      resultado = await grupoRepository.desvincularIntegrantes({
        registros: analisis.registros,
      });
    } else {
      resultado = await grupoRepository.trasladarIntegrantes({
        registros: analisis.registros,
      });
    }
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      if (operacion !== 'agregar') {
        throw new AppError(
          409,
          'La pertenencia de alguna persona cambió durante la operación. Volvé a validar el archivo.',
          'DATOS_CAMBIARON',
        );
      }
      throw new AppError(
        409,
        'Un grupo con el mismo nombre se creó durante la validación. Volvé a validar el archivo.',
        'DATOS_CAMBIARON',
      );
    }
    throw error;
  }
  if (resultado.conflicto) {
    throw new AppError(409, `${resultado.conflicto}. Volvé a validar el archivo.`, 'DATOS_CAMBIARON');
  }
  return resultado;
}

module.exports = { previsualizarArchivo, importarArchivo };
