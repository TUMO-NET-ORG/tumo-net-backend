ALTER TABLE publicaciones
  ADD COLUMN grupo_id int unsigned NULL AFTER usuario_id,
  ADD INDEX idx_publicacion_grupo_fecha (grupo_id, fecha_creacion),
  ADD CONSTRAINT fk_publicacion_grupo FOREIGN KEY (grupo_id)
    REFERENCES grupos (id);
