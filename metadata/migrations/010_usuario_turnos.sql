-- CU18: turnos de cada usuario. Un alumno tiene exactamente un turno (lo controla
-- el backend); un trabajador puede tener ninguno, uno o varios.
-- Los usuarios que ya existían quedan sin turno hasta que un administrador se lo asigne.
-- Requiere 009_turnos.sql. Verificar con: SHOW TABLES LIKE 'usuario_turnos';

create table usuario_turnos (
  usuario_id int unsigned not null,
  turno_id int unsigned not null,
  fecha_alta datetime not null default current_timestamp,
  primary key (usuario_id, turno_id),
  index idx_usuario_turnos_turno (turno_id),
  constraint fk_usuario_turnos_usuario foreign key (usuario_id)
    references usuarios (id) on delete cascade,
  constraint fk_usuario_turnos_turno foreign key (turno_id)
    references turnos (id)
) engine=innodb default charset=utf8mb4 collate=utf8mb4_unicode_ci;
