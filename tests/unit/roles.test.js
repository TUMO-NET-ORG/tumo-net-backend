const {
  ROLES,
  ROLES_TRABAJADORES,
  ROLES_ADMINISTRADORES,
  ROLES_GESTION_ESTUDIANTES,
  ROLES_RESPONSABLES_DE_TURNO,
  rolIgualOInferior,
} = require('../../src/server/v1/utils/roles');

describe('jerarquía de roles (RNF12)', () => {
  test('los roles son superadmin, administrador, staff, tutor, líder de taller y estudiante', () => {
    expect(ROLES).toEqual(['superadmin', 'administrador', 'staff', 'tutor', 'lider_taller', 'estudiante']);
  });

  test('los trabajadores son todos menos el estudiante', () => {
    expect(ROLES_TRABAJADORES).toEqual(['superadmin', 'administrador', 'staff', 'tutor', 'lider_taller']);
  });

  test('los administradores son superadmin y administrador', () => {
    expect(ROLES_ADMINISTRADORES).toEqual(['superadmin', 'administrador']);
  });

  test('a los estudiantes los gestionan superadmin, administrador y tutor', () => {
    expect(ROLES_GESTION_ESTUDIANTES).toEqual(['superadmin', 'administrador', 'tutor']);
  });

  test('los responsables automáticos de los grupos de turno son tutor y líder de taller', () => {
    expect(ROLES_RESPONSABLES_DE_TURNO).toEqual(['tutor', 'lider_taller']);
  });

  test.each([
    ['estudiante', 'tutor', true],
    ['tutor', 'tutor', true],
    // staff, tutor y líder de taller están en el mismo nivel
    ['staff', 'tutor', true],
    ['tutor', 'staff', true],
    ['lider_taller', 'staff', true],
    ['staff', 'lider_taller', true],
    ['administrador', 'staff', false],
    ['administrador', 'administrador', true],
    ['superadmin', 'administrador', false],
    ['superadmin', 'superadmin', true],
    ['estudiante', 'superadmin', true],
  ])('%s es igual o inferior a %s: %s', (rol, tope, esperado) => {
    expect(rolIgualOInferior(rol, tope)).toBe(esperado);
  });

  test('con un rol desconocido devuelve false', () => {
    expect(rolIgualOInferior('invitado', 'superadmin')).toBe(false);
    expect(rolIgualOInferior('estudiante', 'invitado')).toBe(false);
    expect(rolIgualOInferior('alumno', 'superadmin')).toBe(false);
  });
});
