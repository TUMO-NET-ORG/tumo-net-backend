// Roles (RNF12). Deben coincidir con la tabla `roles`. El orden es el de las listas.
const ROLES = ['superadmin', 'administrador', 'staff', 'tutor', 'lider_taller', 'estudiante'];

// Jerarquía por niveles (0 es el más alto). Staff, tutor y líder de taller están
// en el mismo nivel. Un usuario solo opera sobre usuarios con un rol de igual o
// menor nivel que el suyo, y solo asigna roles de igual o menor nivel.
const NIVELES = {
  superadmin: 0,
  administrador: 1,
  staff: 2,
  tutor: 2,
  lider_taller: 2,
  estudiante: 3,
};

// Trabajadores: todos menos el estudiante. Ven usuarios y grupos.
const ROLES_TRABAJADORES = ROLES.filter((rol) => rol !== 'estudiante');

// Editan los datos y restablecen la contraseña de otros trabajadores, y gestionan
// cualquier grupo.
const ROLES_ADMINISTRADORES = ['superadmin', 'administrador'];

// Crean y editan estudiantes (datos, turno, estado, contraseña). Staff y líder de
// taller solo los ven.
const ROLES_GESTION_ESTUDIANTES = ['superadmin', 'administrador', 'tutor'];

// Responsables automáticos de todos los grupos de turno (CU18).
const ROLES_RESPONSABLES_DE_TURNO = ['tutor', 'lider_taller'];

// true si `rol` está al mismo nivel o por debajo de `tope`.
function rolIgualOInferior(rol, tope) {
  if (!(rol in NIVELES) || !(tope in NIVELES)) return false;
  return NIVELES[rol] >= NIVELES[tope];
}

module.exports = {
  ROLES,
  NIVELES,
  ROLES_TRABAJADORES,
  ROLES_ADMINISTRADORES,
  ROLES_GESTION_ESTUDIANTES,
  ROLES_RESPONSABLES_DE_TURNO,
  rolIgualOInferior,
};
