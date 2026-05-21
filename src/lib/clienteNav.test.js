// Tests del helper de navegación SPA del cliente.
// Reusable desde ClientePanel, ClienteNotifCampana, ClienteCaso, etc.
// Si esta función rompe, los clicks de navegación recargan la página.

import { navegarCliente } from './clienteNav';

describe('navegarCliente', () => {
  let originalLocation;
  let pushStateSpy;
  let dispatchEventSpy;

  beforeEach(() => {
    originalLocation = window.location;
    // Configurar pathname controlable (delete antes de definir, jsdom)
    delete window.location;
    window.location = { ...originalLocation, pathname: '/cliente' };

    pushStateSpy = jest.spyOn(window.history, 'pushState').mockImplementation(() => {});
    dispatchEventSpy = jest.spyOn(window, 'dispatchEvent').mockImplementation(() => {});
  });

  afterEach(() => {
    window.location = originalLocation;
    pushStateSpy.mockRestore();
    dispatchEventSpy.mockRestore();
  });

  test('navega a una ruta nueva con pushState + popstate', () => {
    navegarCliente('/cliente/mantenciones');
    expect(pushStateSpy).toHaveBeenCalledWith({}, '', '/cliente/mantenciones');
    expect(dispatchEventSpy).toHaveBeenCalled();
    const event = dispatchEventSpy.mock.calls[0][0];
    expect(event).toBeInstanceOf(PopStateEvent);
    expect(event.type).toBe('popstate');
  });

  test('NO navega si el path es el mismo (evita re-render innecesario)', () => {
    window.location = { ...originalLocation, pathname: '/cliente/mantenciones' };
    navegarCliente('/cliente/mantenciones');
    expect(pushStateSpy).not.toHaveBeenCalled();
    expect(dispatchEventSpy).not.toHaveBeenCalled();
  });

  test('path vacío o null no hace nada', () => {
    navegarCliente('');
    navegarCliente(null);
    navegarCliente(undefined);
    expect(pushStateSpy).not.toHaveBeenCalled();
    expect(dispatchEventSpy).not.toHaveBeenCalled();
  });

  test('navegaciones múltiples se procesan en orden', () => {
    navegarCliente('/cliente/historial');
    window.location.pathname = '/cliente/historial';
    navegarCliente('/cliente/documentos');

    expect(pushStateSpy).toHaveBeenCalledTimes(2);
    expect(pushStateSpy.mock.calls[0][2]).toBe('/cliente/historial');
    expect(pushStateSpy.mock.calls[1][2]).toBe('/cliente/documentos');
  });
});
