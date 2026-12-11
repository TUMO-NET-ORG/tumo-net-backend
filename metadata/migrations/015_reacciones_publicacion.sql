use tumo_net;

create table reacciones_publicacion (
  id int unsigned auto_increment primary key,
  publicacion_id int unsigned not null,
  usuario_id int unsigned not null,
  tipo enum('recomendar', 'celebrar', 'apoyar', 'encantar', 'interesar') not null,
  fecha_creacion datetime not null default current_timestamp,
  constraint fk_reaccion_publicacion_publicacion foreign key (publicacion_id)
    references publicaciones (id) on delete cascade,
  constraint fk_reaccion_publicacion_usuario foreign key (usuario_id)
    references usuarios (id) on delete cascade,
  constraint uk_reaccion_publicacion_usuario unique (publicacion_id, usuario_id),
  index idx_reaccion_publicacion_tipo (publicacion_id, tipo)
) engine=innodb default charset=utf8mb4 collate=utf8mb4_unicode_ci;
