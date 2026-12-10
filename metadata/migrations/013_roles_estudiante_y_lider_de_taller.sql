-- RNF12 / CU18: cambios de roles.
--  - "alumno" pasa a llamarse "estudiante" (código y nombre).
--  - Nuevo rol "lider_taller" (Líder de taller), en el mismo nivel que staff y tutor.
--  - "Tutor o líder de taller" pasa a llamarse "Tutor".
--  - Los trabajadores no tienen turno: solo los estudiantes (exactamente uno).
--  - Grupos de turno: responsables = todos los tutores y líderes de taller;
--    integrantes = los estudiantes del turno. Un admin puede sumar responsables extra.
-- Requiere 011_grupos_de_turno.sql. Verificar con: SELECT codigo, nombre FROM roles;

UPDATE roles SET codigo = 'estudiante', nombre = 'Estudiante' WHERE codigo = 'alumno';
UPDATE roles SET nombre = 'Tutor' WHERE codigo = 'tutor';
INSERT IGNORE INTO roles (codigo, nombre) VALUES ('lider_taller', 'Líder de taller');

-- Los trabajadores dejan de tener turno.
DELETE ut
  FROM usuario_turnos ut
  JOIN usuarios u ON u.id = ut.usuario_id
  JOIN roles r ON r.id = u.id_rol
 WHERE r.codigo <> 'estudiante';

-- Se rearman las personas de los grupos de turno con la regla nueva
-- (quien creó el turno deja de ser responsable salvo que sea tutor o líder).
DELETE gi
  FROM grupo_integrantes gi
  JOIN grupos g ON g.id = gi.grupo_id
 WHERE g.tipo = 'turno';

-- Responsables: todos los tutores y líderes de taller (salvo los dados de baja).
INSERT INTO grupo_integrantes (grupo_id, usuario_id, es_responsable)
SELECT g.id, u.id, 1
  FROM grupos g
  JOIN usuarios u
  JOIN roles r ON r.id = u.id_rol
  JOIN estado_usuario e ON e.id = u.id_estado
 WHERE g.tipo = 'turno' AND g.activo = 1
   AND r.codigo IN ('tutor', 'lider_taller')
   AND e.codigo <> 'dado_de_baja';

-- Integrantes: los estudiantes de cada turno (salvo los dados de baja).
INSERT INTO grupo_integrantes (grupo_id, usuario_id, es_responsable)
SELECT g.id, ut.usuario_id, 0
  FROM grupos g
  JOIN usuario_turnos ut ON ut.turno_id = g.turno_id
  JOIN usuarios u ON u.id = ut.usuario_id
  JOIN estado_usuario e ON e.id = u.id_estado
 WHERE g.tipo = 'turno' AND g.activo = 1
   AND e.codigo <> 'dado_de_baja';
