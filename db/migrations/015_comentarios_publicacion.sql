use tumo_net;

create table comentarios_publicacion (
  id int unsigned auto_increment primary key,
  publicacion_id int unsigned not null,
  usuario_id int unsigned not null,
  texto varchar(2000) not null,
  fecha_creacion datetime not null default current_timestamp,
  constraint fk_comentario_publicacion_publicacion foreign key (publicacion_id)
    references publicaciones (id) on delete cascade,
  constraint fk_comentario_publicacion_usuario foreign key (usuario_id)
    references usuarios (id),
  index idx_comentario_publicacion_fecha (publicacion_id, fecha_creacion, id)
) engine=innodb default charset=utf8mb4 collate=utf8mb4_unicode_ci;
