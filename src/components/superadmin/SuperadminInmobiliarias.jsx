// SuperadminInmobiliarias — wrapper que reusa el componente AdminInmobiliarias.
// El componente original ya tiene toda la lógica de listar/crear/editar/cambiar
// plan; lo movemos al panel del superadmin que es donde corresponde según el
// modelo de roles definido en el Sprint 13.12.
//
// El superadmin además puede retomar el onboarding de un cliente que quedó
// a medias (Guardar y salir): el callback onContinuarOnboarding hace que
// el panel cambie al wizard precargado con esa inmobiliaria.
//
// Sprint 15.28: pasamos onNavegar al drawer para que los botones
// "Ir al módulo → Proyectos / Propietarios / Ejecutivos" funcionen. Como
// el superadmin no vive en el AdminLayout (ese es del admin de inmobiliaria),
// navegamos a /admin con query params para que el AdminLayout abra el
// módulo correcto pre-filtrado por la inmobiliaria.
import React from 'react';
import AdminInmobiliarias from '../admin/AdminInmobiliarias';

export default function SuperadminInmobiliarias({ onContinuarOnboarding }) {
  function navegarAModuloAdmin(moduloId, inmId) {
    if (!moduloId) return;
    const url = `/admin?modulo=${encodeURIComponent(moduloId)}${inmId ? `&inm=${encodeURIComponent(inmId)}` : ''}`;
    window.location.href = url;
  }

  return (
    <AdminInmobiliarias
      onContinuarOnboarding={onContinuarOnboarding}
      onNavegar={navegarAModuloAdmin}
    />
  );
}
