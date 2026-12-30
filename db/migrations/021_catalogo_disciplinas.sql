-- Mantiene las disciplinas históricas para no romper publicaciones existentes,
-- pero permite retirarlas del catálogo y bloquear nuevas publicaciones.
ALTER TABLE disciplinas
  ADD COLUMN activo tinyint NOT NULL DEFAULT 1;

INSERT INTO disciplinas (codigo, nombre) values
  ('cine', 'Cine'),
  ('desarrollo_videojuegos', 'Desarrollo de Videojuegos'),
  ('ia_generativa', 'Inteligencia Artificial Generativa'),
  ('modelado_3d', 'Modelado 3D'),
  ('musica', 'Música');

UPDATE disciplinas
   SET activo = 0
 WHERE codigo = 'diseno';
