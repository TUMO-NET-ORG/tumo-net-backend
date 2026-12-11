use tumo_net;

alter table comentarios_publicacion
  add column activo tinyint not null default 1,
  add column fecha_edicion datetime null,
  add column fecha_eliminacion datetime null,
  add column eliminado_por int unsigned null,
  add constraint fk_comentario_eliminado_por foreign key (eliminado_por)
    references usuarios (id),
  add index idx_comentario_publicacion_activo_fecha
    (publicacion_id, activo, fecha_creacion, id);
