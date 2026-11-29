-- CU18: turnos. Por ahora solo existen (alta y listado); todavía no se vinculan
-- con grupos ni usuarios. Ejemplo: referencia "G1", nombre "Martes y jueves de 17 a 19".
-- Solo para bases creadas ANTES de que esta tabla se agregara a "sql script.sql".
-- Verificar con: SHOW TABLES LIKE 'turnos';

create table turnos (
  id int unsigned auto_increment primary key,
  referencia varchar(20) not null,
  nombre varchar(100) not null,
  creado_por int unsigned not null,
  fecha_creacion datetime not null default current_timestamp,
  unique key uk_turno_referencia (referencia),
  constraint fk_turno_creado_por foreign key (creado_por) references usuarios (id)
) engine=innodb default charset=utf8mb4 collate=utf8mb4_unicode_ci;
