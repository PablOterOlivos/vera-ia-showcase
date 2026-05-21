// GerenciaVera — chat de apoyo estratégico para el gerente.
//
// v1: UI lista, backend no conectado todavía. Mismo placeholder que el
// SupervisorVera/MaestroVera, con prompts orientados al rol gerencial:
// análisis de KPIs, decisiones de negocio, lectura de tendencias,
// benchmarking, gestión de equipos, normativa CCHC desde la óptica
// del gerente (no operativa).

import React, { useState, useRef, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { VeraIsotipo } from '../VeraLogo';
import VeraBrandBar from '../shared/VeraBrandBar';
import './GerenciaVera.css';

const SUGERENCIAS = [
  '¿Cómo interpreto un SLA de 65% en mi inmobiliaria?',
  '¿Qué tendencias muestran las partidas con más reincidencia?',
  '¿Cuándo debería contratar un nuevo supervisor o maestro?',
  '¿Cómo mejoro el CSAT del equipo sin aumentar costos?',
  '¿Qué dice la Ley 19.300 sobre garantías legales para mi proyecto?',
  '¿Cuál es el costo promedio por caso en proyectos similares al mío?',
];

export default function GerenciaVera({ ejecutivo }) {
  const [mensajes, setMensajes] = useState([
    {
      from: 'vera',
      text: `Hola ${ejecutivo?.nombre?.split(' ')[0] || 'gerente'}, soy Vera. Pregúntame sobre KPIs, tendencias del negocio, gestión del equipo, normativa CCHC, costos, o cualquier decisión estratégica de la operación postventa de tu inmobiliaria.`,
    },
  ]);
  const [input, setInput] = useState('');
  const [enviando, setEnviando] = useState(false);
  const listRef = useRef(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [mensajes]);

  const enviar = async (texto) => {
    const limpio = (texto || input).trim();
    if (!limpio || enviando) return;
    setInput('');
    const nuevosMensajes = [...mensajes, { from: 'gerente', text: limpio }];
    setMensajes(nuevosMensajes);
    setEnviando(true);

    try {
      const history = nuevosMensajes.slice(0, -1).map(m => ({
        role: m.from === 'vera' ? 'assistant' : 'user',
        content: m.text,
      }));
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      const r = await fetch('/api/vera-staff', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          role: 'gerencia',
          message: limpio,
          history,
          context: {
            nombre:       ejecutivo?.nombre,
            inmobiliaria: ejecutivo?.inmobiliaria?.nombre_empresa,
          },
          inmobiliaria_id: ejecutivo?.inmobiliaria_id,
        }),
      });
      const data = await r.json();
      const reply = data?.reply || 'No pude responder en este momento. Prueba de nuevo en un rato.';
      setMensajes(prev => [...prev, { from: 'vera', text: reply }]);
    } catch (e) {
      setMensajes(prev => [...prev, { from: 'vera', text: 'Hubo un problema de conexión. Prueba nuevamente en un momento.' }]);
    } finally {
      setEnviando(false);
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      enviar();
    }
  };

  return (
    <div className="gv-root">
      <VeraBrandBar
        size="sm"
        product="Vera Asistente"
        tagline="Inteligencia ejecutiva para tomar mejores decisiones"
        className="gv-brand"
      />
      <div className="gv-list" ref={listRef}>
        {mensajes.map((m, i) => (
          <div key={i} className={`gv-msg gv-msg--${m.from}`}>
            {m.from === 'vera' && (
              <div className="gv-avatar" aria-hidden="true">
                <VeraIsotipo size={26} />
              </div>
            )}
            <div className="gv-bubble">{m.text}</div>
          </div>
        ))}
      </div>

      {mensajes.length === 1 && (
        <div className="gv-sugerencias">
          <div className="gv-sug-titulo">Pruébame con</div>
          <div className="gv-sug-list">
            {SUGERENCIAS.map((s) => (
              <button
                key={s}
                type="button"
                className="gv-sug-chip"
                onClick={() => enviar(s)}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}

      <form
        className="gv-composer"
        onSubmit={(e) => { e.preventDefault(); enviar(); }}
      >
        <textarea
          className="gv-input"
          rows={1}
          placeholder="Pregúntale a Vera…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={enviando}
        />
        <button
          type="submit"
          className="gv-send"
          disabled={enviando || !input.trim()}
          aria-label="Enviar"
        >
          {enviando ? '…' : '↑'}
        </button>
      </form>
    </div>
  );
}
