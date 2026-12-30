use tumo_net;

create table reacciones_comentario (
  id int unsigned auto_increment primary key,
  comentario_id int unsigned not null,
  usuario_id int unsigned not null,
  tipo enum('recomendar', 'celebrar', 'apoyar', 'encantar', 'interesar') not null,
  fecha_creacion datetime not null default current_timestamp,
  constraint fk_reaccion_comentario_comentario foreign key (comentario_id)
    references comentarios_publicacion (id) on delete cascade,
  constraint fk_reaccion_comentario_usuario foreign key (usuario_id)
    references usuarios (id) on delete cascade,
  constraint uk_reaccion_comentario_usuario unique (comentario_id, usuario_id),
  index idx_reaccion_comentario_tipo (comentario_id, tipo)
) engine=innodb default charset=utf8mb4 collate=utf8mb4_unicode_ci;
