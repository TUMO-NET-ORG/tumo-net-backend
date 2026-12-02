-- CU18: grupos de tipo turno. Cada turno tiene un grupo ("Turno G1 - Martes y jueves de 17 a 19")
-- que se crea con el turno, no se puede borrar y cuyos integrantes son los usuarios del turno.
-- En esos grupos solo se editan los responsables. Los grupos que ya existían son "personalizado".
-- Requiere 009_turnos.sql y 010_usuario_turnos.sql. Verificar con: SHOW COLUMNS FROM grupos LIKE 'tipo';

alter table grupos
  modify nombre varchar(150) not null, -- "Turno " + referencia (20) + " - " + nombre (100)
  add column tipo varchar(20) not null default 'personalizado',
  add column turno_id int unsigned null,
  add unique key uk_grupo_turno (turno_id),
  add constraint fk_grupo_turno foreign key (turno_id) references turnos (id);

-- Un grupo por cada turno que ya existe. Si ya hay un grupo con ese mismo nombre,
-- este insert falla por uk_grupo_nombre: renombrar ese grupo y volver a ejecutar.
insert into grupos (nombre, creado_por, tipo, turno_id)
select concat('Turno ', t.referencia, ' - ', t.nombre), t.creado_por, 'turno', t.id
  from turnos t
 where not exists (select 1 from grupos g where g.turno_id = t.id);

-- Responsable: quien creó el turno.
insert ignore into grupo_integrantes (grupo_id, usuario_id, es_responsable)
select g.id, g.creado_por, 1
  from grupos g
 where g.tipo = 'turno';

-- Integrantes: los usuarios del turno (salvo los dados de baja, que no están en ningún grupo).
insert ignore into grupo_integrantes (grupo_id, usuario_id, es_responsable)
select g.id, ut.usuario_id, 0
  from grupos g
  join usuario_turnos ut on ut.turno_id = g.turno_id
  join usuarios u on u.id = ut.usuario_id
  join estado_usuario e on e.id = u.id_estado
 where g.tipo = 'turno' and e.codigo <> 'dado_de_baja';
