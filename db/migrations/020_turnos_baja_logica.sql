-- CU18: los turnos se pueden eliminar (solo el superadmin, y solo si su grupo no
-- tiene estudiantes). La baja es lógica: el turno y su grupo quedan en la base
-- con activo = 0 y dejan de aparecer.


ALTER TABLE turnos
  ADD COLUMN activo tinyint NOT NULL DEFAULT 1;
