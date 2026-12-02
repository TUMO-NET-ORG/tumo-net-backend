-- CU04 (RF42, RF43): lista de palabras inapropiadas que gestiona el administrador.
-- El sistema la usa para advertir (y rechazar) publicaciones que contengan alguna.
-- Borrado físico: si fuera lógico, la clave única impediría volver a agregar la palabra.
-- La collation utf8mb4_spanish_ci de la columna hace que la clave única ignore
-- mayúsculas y tildes ("Tonto" = "tonto", "pápa" = "papa") pero no la ñ ("año" <> "ano").
-- Solo para bases creadas ANTES de que esta tabla se agregara a
-- "sql script.sql". Verificar con: SHOW TABLES LIKE 'palabras_inapropiadas';

use tumo_net;

create table palabras_inapropiadas (
  id int unsigned auto_increment primary key,
  -- spanish_ci: ignora mayúsculas y tildes, pero distingue la ñ ("año" <> "ano")
  palabra varchar(100) collate utf8mb4_spanish_ci not null,
  creado_por int unsigned not null,
  fecha_creacion datetime not null default current_timestamp,
  fecha_modificacion datetime null on update current_timestamp,
  unique key uk_palabra_inapropiada (palabra),
  constraint fk_palabra_creado_por foreign key (creado_por) references usuarios (id)
) engine=innodb default charset=utf8mb4 collate=utf8mb4_unicode_ci;
