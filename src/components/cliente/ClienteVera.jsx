// ClienteVera — chat conversacional para que el cliente reporte un caso
// nuevo desde su portal autenticado (Sprint 11 + 11.1).
//
// Replica el flujo del ChatWidget público, saltando solo la captura de
// identidad (RUT/dirección) porque el cliente ya está autenticado vía
// magic link.
//
// Pasos:
//   1. Saludo y pregunta abierta ("cuéntame qué pasa")
//   2. Llamada a /api/clasificar → identifica caso (key del árbol)
//   3. Navegación del árbol (info → yn → fecha → fin) hasta resultado
//   4. Si NO aplica → cierra explicando justificación legal
//   5. Si SI/EVAL → captura recinto + elemento + tiempo de aparición
//   6. Auto-asigna supervisor por especialidad
//   7. Propone 3 alternativas de horario para la visita técnica
//   8. Confirma → POST crear_caso → folio + estado 'Visita programada'

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useClienteAuth } from '../../context/ClienteAuthContext';
import { useUi } from '../../context/UiContext';
import VeraLogo from '../VeraLogo';
import MiCuentaMenuCliente from './MiCuentaMenuCliente';
import ClienteTabBar from './ClienteTabBar';
import { arbol, RUTA_DESDE_CLASIFICACION } from '../../data/arbol';
import { clasificarProblema } from '../../lib/clasificar';
import {
  RECINTOS, TIEMPOS, elementosParaPartida,
  inferirImpacto, prioridadDesdeImpacto, calcularSLA,
  partidaDesdeCaso, asignarSupervisor,
  generarAlternativasHorario,
  especialidadDB, alcanceDB,
} from '../../lib/veraFlow';
import './ClienteVera.css';
import './ClienteTabBar.css';

function navegarA(path) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

// Compresión client-side
function comprimirImagen(file, { maxW = 1280, maxH = 1280, quality = 0.75 } = {}) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type?.startsWith('image/')) return reject(new Error('No es una imagen válida'));
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error('Error leyendo archivo'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('No se pudo decodificar la imagen'));
      img.onload = () => {
        let { width, height } = img;
        const ratio = Math.min(maxW / width, maxH / height, 1);
        width  = Math.round(width  * ratio);
        height = Math.round(height * ratio);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function ThemeToggle() {
  const { theme, toggleTheme } = useUi();
  const isDark = theme === 'dark';
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Modo claro' : 'Modo oscuro'}
      style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        width: 30, height: 30, border: '0.5px solid var(--border-200)',
        borderRadius: 7, background: 'var(--bg-muted)', color: 'var(--ink-500)',
        cursor: 'pointer', fontFamily: 'inherit',
      }}
    >
      {isDark ? (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4"/>
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>
        </svg>
      ) : (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
        </svg>
      )}
    </button>
  );
}

// ── Componente principal ─────────────────────────────────────────────────

export default function ClienteVera() {
  const { fetchAuth, cliente } = useClienteAuth();

  // Mensajes en el chat (cada uno con autor + texto + opcionales)
  const [mensajes, setMensajes] = useState([]);

  // step controla qué input mostramos abajo
  // 'init' | 'descripcion' | 'arbol' | 'recinto' | 'recinto_otro' |
  // 'elemento' | 'elemento_otro' | 'tiempo' | 'foto' | 'agendar' |
  // 'confirmar' | 'enviando' | 'enviado' | 'error' | 'no_aplica'
  const [step, setStep]               = useState('init');
  const [textoInput, setTextoInput]   = useState('');
  const [error, setError]             = useState(null);

  // Datos acumulados durante la conversación
  const [descripcion, setDescripcion] = useState('');
  const [casoKey, setCasoKey]         = useState(null);  // 'sanitario', 'pintura', etc
  const [partida, setPartida]         = useState('');
  const [arbolNodeId, setArbolNodeId] = useState(null);
  const [resultadoArbol, setResultado] = useState(null); // 'SI' | 'NO' | 'EVAL'
  const [plazoLegal, setPlazoLegal]   = useState(null);
  const [recinto, setRecinto]         = useState('');
  const [elemento, setElemento]       = useState('');
  const [tiempo, setTiempo]           = useState('');
  const [fotoData, setFotoData]       = useState(null);
  const [supervisor, setSupervisor]   = useState(null);
  const [alternativas, setAlternativas] = useState([]);
  const [altElegidaIso, setAltElegidaIso] = useState(null);
  const [casoCreado, setCasoCreado]   = useState(null);

  const fileRef   = useRef(null);
  const bottomRef = useRef(null);
  const textRef   = useRef(null);

  const nombrePila = (cliente?.nombre_completo || '').split(' ')[0];
  const codigoViv  = cliente?.vivienda?.codigo_vivienda;

  // ── Helpers ─────────────────────────────────────────────────────────────
  const agregarVera = useCallback((texto, options = null) => {
    setMensajes(prev => [...prev, { id: Date.now() + Math.random(), autor: 'vera', texto, options }]);
  }, []);
  const agregarCliente = useCallback((texto) => {
    setMensajes(prev => [...prev, { id: Date.now() + Math.random(), autor: 'cliente', texto }]);
  }, []);

  // ── Init ────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (step !== 'init') return;
    const saludo = nombrePila
      ? `¡Hola, ${nombrePila}! 😊 Soy Vera, tu asistente de atención al cliente.`
      : '¡Hola! Bienvenido/a 😊 Soy Vera, tu asistente de atención al cliente.';
    const proposito = 'Estoy aquí para ayudarte a mantener tu vivienda en excelentes condiciones — cualquier consulta que tengas, grande o pequeña, con gusto te ayudo 🏠✨';
    const invitacion = codigoViv
      ? `Cuéntame con tus propias palabras ¿qué está pasando en tu vivienda ${codigoViv}? Mientras más detalle me des, mejor podré ayudarte.`
      : 'Cuéntame con tus propias palabras ¿qué está pasando en tu vivienda? Mientras más detalle me des, mejor podré ayudarte.';
    setMensajes([
      { id: 1, autor: 'vera', texto: saludo },
      { id: 2, autor: 'vera', texto: proposito },
      { id: 3, autor: 'vera', texto: invitacion },
    ]);
    setStep('descripcion');
  }, [step, nombrePila, codigoViv]);

  // Auto-scroll
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [mensajes, step]);

  // Foco al input cuando toca escribir
  useEffect(() => {
    if (step === 'descripcion' || step === 'recinto_otro' || step === 'elemento_otro') {
      setTimeout(() => textRef.current?.focus(), 200);
    }
  }, [step]);

  // ── Paso: descripción libre + clasificación ─────────────────────────────
  const submitDescripcion = useCallback(async () => {
    const txt = textoInput.trim();
    if (txt.length < 10) {
      agregarVera('No te preocupes 😊 necesito un poco más de detalle (mínimo 10 caracteres) para entender bien qué pasó. ¿Puedes ampliar un poco?');
      return;
    }
    agregarCliente(txt);
    setDescripcion(txt);
    setTextoInput('');
    setStep('arbol');
    agregarVera('Perfecto, dame un momento mientras reviso lo que me cuentas… 🔍', 0);
    try {
      const res = await clasificarProblema(txt);
      const k = res.caso || 'fuera_de_casos';
      setCasoKey(k);
      const nodeId = RUTA_DESDE_CLASIFICACION[k] || 'fuera_demo';
      const part = partidaDesdeCaso(k);
      setPartida(part);
      // Si la clasificación fue "fuera_de_casos" o el árbol no tiene esa ruta,
      // saltamos directo a captura porque igual queremos el reporte.
      if (!arbol[nodeId]) {
        agregarVera('¡Perfecto! Sigamos con algunos detalles para coordinar la visita 🏠');
        setResultado('EVAL');
        await iniciarCaptura();
        return;
      }
      mostrarNodoArbol(nodeId);
    } catch (e) {
      // Fallback: si la clasificación falla, vamos directo al flujo de
      // captura sin el árbol legal. Mejor un caso mal clasificado que
      // ningún caso registrado.
      console.warn('[ClienteVera] clasificarProblema falló:', e);
      agregarVera('No te preocupes 😊 vamos a registrar igual el caso para que tu inmobiliaria lo evalúe. Sigamos.');
      setPartida('Otro');
      setResultado('EVAL');
      await iniciarCaptura();
    }
  }, [textoInput, agregarCliente, agregarVera]);

  // ── Navegación del árbol ────────────────────────────────────────────────
  // Cada nodo tiene tipo: info | yn | fecha | fin.
  function mostrarNodoArbol(nodeId) {
    const nodo = arbol[nodeId];
    if (!nodo) {
      // Salida silenciosa: vamos a captura
      iniciarCaptura();
      return;
    }
    setArbolNodeId(nodeId);
    if (nodo.tipo === 'info') {
      const tit = nodo.titulo ? `**${nodo.titulo}**` : '';
      const desc = nodo.desc || '';
      const plazoMsg = nodo.plazo ? `\n\n_Plazo legal aplicable: ${nodo.plazo} años (LGUC Art. 18)._` : '';
      if (nodo.plazo) setPlazoLegal(nodo.plazo);
      agregarVera([tit, desc, plazoMsg].filter(Boolean).join('\n\n'));
      // Avanzar tras un beat
      setTimeout(() => mostrarNodoArbol(nodo.siguiente), 300);
      return;
    }
    if (nodo.tipo === 'yn') {
      let texto = nodo.pregunta;
      if (nodo.ayuda) texto += `\n\n_${nodo.ayuda}_`;
      agregarVera(texto, [
        { label: nodo.si_label || 'Sí', value: 'si' },
        { label: nodo.no_label || 'No', value: 'no' },
      ]);
      return;
    }
    if (nodo.tipo === 'fecha') {
      let texto = nodo.pregunta;
      if (nodo.desc) texto += `\n\n_${nodo.desc}_`;
      agregarVera(texto, [
        { label: 'Hace menos de ' + (nodo.plazo || 5) + ' años', value: 'aplica' },
        { label: 'Hace más de '   + (nodo.plazo || 5) + ' años', value: 'no_aplica' },
        { label: 'No estoy seguro', value: 'aplica' },
      ]);
      return;
    }
    if (nodo.tipo === 'fin') {
      const tit  = nodo.titulo ? `**${nodo.titulo}**` : '';
      const just = nodo.justificacion || '';
      agregarVera([tit, just].filter(Boolean).join('\n\n'));
      setResultado(nodo.resultado);
      if (nodo.resultado === 'NO') {
        agregarVera('Si quieres, igual podemos dejar el reporte registrado para que tu inmobiliaria lo evalúe 🙏 ¿Continuar de todos modos?', [
          { label: 'Sí, continuar', value: 'si' },
          { label: 'Volver al inicio', value: 'no' },
        ]);
        setStep('no_aplica');
      } else {
        // Resultado SI o EVAL → seguimos con la captura
        setTimeout(() => iniciarCaptura(), 500);
      }
      return;
    }
    // Tipo desconocido: saltar al siguiente
    iniciarCaptura();
  }

  function handleArbolRespuesta(value) {
    const nodo = arbol[arbolNodeId];
    if (!nodo) return;

    if (nodo.tipo === 'yn') {
      const labelEscogido = value === 'si' ? (nodo.si_label || 'Sí') : (nodo.no_label || 'No');
      agregarCliente(labelEscogido);
      const next = value === 'si' ? nodo.si : nodo.no;
      mostrarNodoArbol(next);
      return;
    }
    if (nodo.tipo === 'fecha') {
      const labelEscogido = value === 'aplica'
        ? `Hace menos de ${nodo.plazo} años`
        : `Hace más de ${nodo.plazo} años`;
      agregarCliente(labelEscogido);
      const next = value === 'aplica' ? nodo.aplica : nodo.no_aplica;
      mostrarNodoArbol(next);
    }
  }

  function handleNoAplicaContinuar(value) {
    agregarCliente(value === 'si' ? 'Sí, continuar' : 'Volver al inicio');
    if (value === 'si') {
      iniciarCaptura();
    } else {
      navegarA('/cliente');
    }
  }

  // ── Captura: recinto + elemento + tiempo ────────────────────────────────
  async function iniciarCaptura() {
    agregarVera('Para que el especialista llegue preparado, ¿en qué espacio de tu vivienda ocurre el problema? 🏠', RECINTOS);
    setStep('recinto');
  }

  function handleRecinto(valor) {
    if (valor === 'Otro') {
      agregarCliente('Otro');
      agregarVera('Cuéntame en pocas palabras dónde está, por favor 🙏');
      setStep('recinto_otro');
      return;
    }
    agregarCliente(valor);
    setRecinto(valor);
    pedirElemento(valor, partida);
  }

  function submitRecintoOtro() {
    const txt = textoInput.trim();
    if (!txt) return;
    agregarCliente(txt);
    setRecinto(txt);
    setTextoInput('');
    pedirElemento(txt, partida);
  }

  function pedirElemento(rec, part) {
    const elems = elementosParaPartida(part);
    agregarVera('Genial. ¿Y cuál es el elemento específico que presenta el problema?', elems);
    setStep('elemento');
  }

  function handleElemento(valor) {
    if (valor === 'Otro') {
      agregarCliente('Otro');
      agregarVera('Descríbelo brevemente, por favor 🙏');
      setStep('elemento_otro');
      return;
    }
    agregarCliente(valor);
    setElemento(valor);
    pedirTiempo();
  }

  function submitElementoOtro() {
    const txt = textoInput.trim();
    if (!txt) return;
    agregarCliente(txt);
    setElemento(txt);
    setTextoInput('');
    pedirTiempo();
  }

  function pedirTiempo() {
    agregarVera('¿Cuándo notaste el problema por primera vez? ⏱️', TIEMPOS);
    setStep('tiempo');
  }

  function handleTiempo(valor) {
    agregarCliente(valor);
    setTiempo(valor);
    // Foto opcional antes de agendar
    agregarVera('¿Quieres agregar una foto del problema? 📸 Es opcional, pero le ayuda mucho al especialista a llegar preparado.');
    setStep('foto');
  }

  // ── Foto opcional ───────────────────────────────────────────────────────
  const handleFotoSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await comprimirImagen(file);
      setFotoData(dataUrl);
      agregarCliente('📸 Foto cargada');
      proponerHorarios();
    } catch (err) {
      agregarVera(`No te preocupes 😊 no pude procesar esa imagen — ${err.message || 'prueba con otra'}.`);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSinFoto = () => {
    agregarCliente('Sin foto');
    proponerHorarios();
  };

  // ── Agendamiento: auto-asignar supervisor + 3 alternativas ──────────────
  function proponerHorarios() {
    const sup = asignarSupervisor(partida);
    setSupervisor(sup);
    const alts = generarAlternativasHorario();
    setAlternativas(alts);
    agregarVera(
      `¡Perfecto! Para revisar este problema, un especialista en ${sup.especialidadRaw} va a visitar tu vivienda 🏠\n\n${sup.nombre} tiene estos horarios disponibles — elige el que más te acomode:`,
      alts.map((a, i) => ({ label: a.label, value: 'alt_' + i })),
    );
    setStep('agendar');
  }

  function handleAgendar(value) {
    const idx = parseInt(value.replace('alt_', ''), 10);
    const alt = alternativas[idx];
    if (!alt) return;
    agregarCliente(alt.label);
    setAltElegidaIso(alt.iso);
    agregarVera('¡Excelente elección! ¿Confirmamos la visita técnica en ese horario?');
    setStep('confirmar');
  }

  // ── Confirmar y crear caso ──────────────────────────────────────────────
  const enviarCaso = useCallback(async () => {
    setError(null);
    setStep('enviando');
    agregarCliente('Confirmar');
    try {
      const impacto = inferirImpacto(descripcion);
      const prio    = prioridadDesdeImpacto(impacto);
      const sla     = calcularSLA(prio);
      const espRaw  = supervisor?.especialidadRaw || 'estructural';
      const body = {
        tipo: 'crear_caso',
        descripcion,
        recinto_afectado:  recinto,
        elemento_afectado: elemento,
        tiempo_aparicion:  tiempo,
        partida,
        tipo_falla:        casoKey,
        especialidad:      especialidadDB(espRaw),
        alcance_responsabilidad: alcanceDB(espRaw),
        plazo_legal_anos:  plazoLegal,
        resultado_ia:      resultadoArbol === 'SI' ? 'Aplica' : (resultadoArbol === 'NO' ? 'No aplica' : 'Requiere evaluación'),
        impacto_funcional: impacto,
        prioridad:         prio,
        sla_fecha_limite:  sla,
        fecha_visita_tecnica: altElegidaIso ? altElegidaIso.split('T')[0] : null,
        fecha_visita_iso:  altElegidaIso,
        especialista_asignado: supervisor?.nombre || null,
        estado:            altElegidaIso ? 'Visita programada' : 'Abierta',
        foto:              fotoData,
      };
      const res = await fetchAuth('/api/cliente/accion', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error || 'No se pudo crear el caso';
        setError(msg);
        agregarVera(`⚠️ ${msg}. No te preocupes, ¿quieres intentar de nuevo?`);
        setStep('error');
        return;
      }
      const caso = data.payload || {};
      setCasoCreado({ id: caso.id, folio: caso.folio });
      const fechaTxt = altElegidaIso
        ? new Date(altElegidaIso).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' })
        : '';
      const closing = altElegidaIso
        ? `Te confirmamos por email cuando ${supervisor?.nombre || 'el especialista'} esté en camino 🚗 La visita es el ${fechaTxt}.\n\nSi necesitas algo más, recuerda que estoy siempre aquí 😊`
        : 'Tu inmobiliaria lo va a tomar y agendaremos la visita pronto 📅\n\nSi necesitas algo más, recuerda que estoy siempre aquí 😊';
      agregarVera(`¡Todo listo${nombrePila ? `, ${nombrePila}` : ''}! 🎉\n\nTu reporte quedó registrado con folio **${caso.folio || caso.id?.slice(0,6)}**.\n\n${closing}`);
      setStep('enviado');
    } catch (err) {
      if (err.message !== 'Sesión expirada') {
        setError('Error de conexión.');
        agregarVera('⚠️ Hubo un problema de conexión. Por favor, prueba de nuevo en unos segundos.');
        setStep('error');
      }
    }
  }, [
    descripcion, recinto, elemento, tiempo, partida, casoKey,
    supervisor, plazoLegal, resultadoArbol, altElegidaIso, fotoData,
    fetchAuth, agregarCliente, agregarVera,
  ]);

  const handleVerCaso = () => {
    if (casoCreado?.id) navegarA(`/cliente/caso/${casoCreado.id}`);
  };

  // ── Determinar qué quick replies / inputs mostrar ───────────────────────
  const ultimoVeraConOpts = (() => {
    for (let i = mensajes.length - 1; i >= 0; i--) {
      const m = mensajes[i];
      if (m.autor === 'vera' && m.options) return m;
      if (m.autor === 'cliente') return null;
    }
    return null;
  })();

  // Handler unificado para el click de quick reply
  function handleQR(opt) {
    if (step === 'arbol')      return handleArbolRespuesta(opt.value);
    if (step === 'no_aplica')  return handleNoAplicaContinuar(opt.value);
    if (step === 'recinto')    return handleRecinto(opt.label);
    if (step === 'elemento')   return handleElemento(opt.label);
    if (step === 'tiempo')     return handleTiempo(opt.label);
    if (step === 'agendar')    return handleAgendar(opt.value);
  }

  const mostrarInput     = step === 'descripcion' || step === 'recinto_otro' || step === 'elemento_otro';
  const mostrarFoto      = step === 'foto';
  const mostrarConfirmar = step === 'confirmar';
  const mostrarReintentar = step === 'error';
  const mostrarVerCaso   = step === 'enviado' && casoCreado;

  return (
    <div className="cv-root">
      <header className="cv-header">
        <button type="button" className="cv-back" onClick={() => navegarA('/cliente')}>
          ← Volver
        </button>
        <div className="cv-header-logo"><VeraLogo size={16} /></div>
        <div className="cv-header-actions">
          <ThemeToggle />
          <MiCuentaMenuCliente />
        </div>
      </header>

      <main className="cv-main">
        <div className="cv-mensajes">
          {mensajes.map((m) => (
            <div key={m.id} className={`cv-msg cv-msg--${m.autor}`}>
              {m.autor === 'vera' && <div className="cv-msg-avatar" aria-hidden="true">V</div>}
              <div className="cv-msg-bubble">
                {m.texto.split('\n').map((line, i) => (
                  <p key={i} dangerouslySetInnerHTML={{
                    // Auditoría 15 may — A5: escape HTML antes de aplicar
                    // markdown para que un texto del cliente con
                    // `<img onerror>` no se interprete como HTML.
                    __html: line
                      .replace(/&/g, '&amp;')
                      .replace(/</g, '&lt;')
                      .replace(/>/g, '&gt;')
                      .replace(/"/g, '&quot;')
                      .replace(/'/g, '&#39;')
                      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
                      .replace(/_(.+?)_/g, '<em>$1</em>'),
                  }} />
                ))}
              </div>
            </div>
          ))}

          {ultimoVeraConOpts && ['arbol', 'no_aplica', 'recinto', 'elemento', 'tiempo', 'agendar'].includes(step) && (
            <div className="cv-quickreplies">
              {ultimoVeraConOpts.options.map((opt) => (
                <button
                  key={opt.label || opt.value || opt}
                  type="button"
                  className="cv-qr-btn"
                  onClick={() => handleQR(typeof opt === 'string' ? { label: opt, value: opt } : opt)}
                >
                  {typeof opt === 'string' ? opt : opt.label}
                </button>
              ))}
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </main>

      <div className="cv-composer">
        {mostrarInput && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (step === 'descripcion')    submitDescripcion();
              if (step === 'recinto_otro')   submitRecintoOtro();
              if (step === 'elemento_otro')  submitElementoOtro();
            }}
            className="cv-input-row"
          >
            {step === 'descripcion' ? (
              <textarea
                ref={textRef}
                className="cv-textarea"
                rows={3}
                value={textoInput}
                onChange={(e) => setTextoInput(e.target.value)}
                placeholder="Cuéntame qué pasa…"
              />
            ) : (
              <input
                ref={textRef}
                type="text"
                className="cv-input"
                value={textoInput}
                onChange={(e) => setTextoInput(e.target.value)}
                placeholder="Escribí tu respuesta…"
              />
            )}
            <button
              type="submit"
              className="cv-send"
              disabled={textoInput.trim().length === 0}
              aria-label="Enviar"
            >
              ↑
            </button>
          </form>
        )}

        {mostrarFoto && (
          <div className="cv-foto-row">
            {fotoData && (
              <div className="cv-foto-preview">
                <img src={fotoData} alt="Vista previa" />
                <button type="button" className="cv-foto-clear" onClick={() => setFotoData(null)}>✕</button>
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFotoSelect}
              className="cv-foto-input"
            />
            <div className="cv-foto-actions">
              <button type="button" className="cv-btn cv-btn--ghost" onClick={handleSinFoto}>Sin foto</button>
              <button type="button" className="cv-btn cv-btn--primary" onClick={() => fileRef.current?.click()}>
                📷 Subir foto
              </button>
            </div>
          </div>
        )}

        {mostrarConfirmar && (
          <div className="cv-confirm-row">
            <button type="button" className="cv-btn cv-btn--ghost" onClick={() => navegarA('/cliente')}>
              Cancelar
            </button>
            <button type="button" className="cv-btn cv-btn--primary" onClick={enviarCaso}>
              Confirmar visita
            </button>
          </div>
        )}

        {step === 'enviando' && <div className="cv-status">Creando tu reporte…</div>}
        {step === 'arbol' && !ultimoVeraConOpts && <div className="cv-status">Pensando…</div>}

        {mostrarReintentar && (
          <div className="cv-confirm-row">
            <button type="button" className="cv-btn cv-btn--ghost" onClick={() => navegarA('/cliente')}>Cancelar</button>
            <button type="button" className="cv-btn cv-btn--primary" onClick={enviarCaso}>Reintentar</button>
          </div>
        )}

        {mostrarVerCaso && (
          <div className="cv-confirm-row">
            <button type="button" className="cv-btn cv-btn--ghost" onClick={() => navegarA('/cliente')}>Volver al inicio</button>
            <button type="button" className="cv-btn cv-btn--primary" onClick={handleVerCaso}>Ver caso</button>
          </div>
        )}
      </div>

      <ClienteTabBar activeTab="vera" />
    </div>
  );
}
