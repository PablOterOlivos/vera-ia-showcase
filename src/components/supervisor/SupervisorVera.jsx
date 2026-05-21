// SupervisorVera — chat de apoyo operacional para el supervisor.
//
// v1: UI lista, backend no conectado todavía. Cuando el supervisor envía
// un mensaje, mostramos respuesta canned indicando que el endpoint está
// próximo. La conexión real al modelo (con prompt orientado a apoyo:
// normativa CCHC, procedimientos, agendamiento, etc.) queda como
// siguiente iteración.

import React, { useState, useRef, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { VeraIsotipo } from '../VeraLogo';
import VeraBrandBar from '../shared/VeraBrandBar';
import './SupervisorVera.css';

const SUGERENCIAS = [
  '¿Qué procedimiento aplica para humedad en muro de baño?',
  '¿Cuánto plazo legal me queda para una garantía estructural?',
  '¿Qué materiales necesito para reparar terminaciones de yeso?',
  '¿Cómo registro un defecto que el cliente no aceptó?',
];

export default function SupervisorVera({ ejecutivo }) {
  const [mensajes, setMensajes] = useState([
    {
      from: 'vera',
      text: `Hola ${ejecutivo?.nombre?.split(' ')[0] || 'supervisor'}, soy Vera. Pregúntame sobre normativa CCHC, procedimientos de reparación, plazos de garantía o cómo manejar una situación con un cliente.`,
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
    const nuevosMensajes = [...mensajes, { from: 'super', text: limpio }];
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
          role: 'supervisor',
          message: limpio,
          history,
          context: {
            nombre:       ejecutivo?.nombre,
            inmobiliaria: ejecutivo?.inmobiliaria?.nombre_empresa,
            especialidad: ejecutivo?.especialidad,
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
    <div className="svv-root">
      <VeraBrandBar
        size="sm"
        product="Vera Asistente"
        tagline="Tu copiloto en la coordinación de equipos y casos"
        className="svv-brand"
      />
      <div className="svv-list" ref={listRef}>
        {mensajes.map((m, i) => (
          <div key={i} className={`svv-msg svv-msg--${m.from}`}>
            {m.from === 'vera' && (
              <div className="svv-avatar" aria-hidden="true">
                <VeraIsotipo size={26} />
              </div>
            )}
            <div className="svv-bubble">{m.text}</div>
          </div>
        ))}
      </div>

      {mensajes.length === 1 && (
        <div className="svv-sugerencias">
          <div className="svv-sug-titulo">Pruébame con</div>
          <div className="svv-sug-list">
            {SUGERENCIAS.map((s) => (
              <button
                key={s}
                type="button"
                className="svv-sug-chip"
                onClick={() => enviar(s)}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}

      <form
        className="svv-composer"
        onSubmit={(e) => { e.preventDefault(); enviar(); }}
      >
        <textarea
          className="svv-input"
          rows={1}
          placeholder="Pregúntale a Vera…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={enviando}
        />
        <button
          type="submit"
          className="svv-send"
          disabled={enviando || !input.trim()}
          aria-label="Enviar"
        >
          {enviando ? '…' : '↑'}
        </button>
      </form>
    </div>
  );
}
