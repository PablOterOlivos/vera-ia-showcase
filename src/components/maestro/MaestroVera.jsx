// MaestroVera — chat de apoyo operacional para el maestro.
//
// v1: UI lista, backend no conectado todavía. Mismo placeholder que el
// SupervisorVera, con prompts orientados al trabajo de campo del maestro
// (procedimientos, materiales, plazos, cuándo escalar al supervisor).

import React, { useState, useRef, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { VeraIsotipo } from '../VeraLogo';
import VeraBrandBar from '../shared/VeraBrandBar';
import './MaestroVera.css';

const SUGERENCIAS = [
  '¿Qué materiales necesito para reparar humedad en muro?',
  '¿Cómo registro un avance cuando faltan días para terminar?',
  '¿Qué hago si el cliente no me deja entrar?',
  '¿Cuándo debo escalar al supervisor?',
];

export default function MaestroVera({ ejecutivo }) {
  const [mensajes, setMensajes] = useState([
    {
      from: 'vera',
      text: `Hola ${ejecutivo?.nombre?.split(' ')[0] || 'maestro'}, soy Vera. Pregúntame sobre procedimientos de reparación, materiales, plazos o cuándo escalar al supervisor.`,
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
    const nuevosMensajes = [...mensajes, { from: 'maestro', text: limpio }];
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
          role: 'maestro',
          message: limpio,
          history,
          context: {
            nombre:       ejecutivo?.nombre,
            inmobiliaria: ejecutivo?.inmobiliaria?.nombre_empresa,
            especialidad: ejecutivo?.trabajador?.especialidad || ejecutivo?.especialidad,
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
    <div className="mv-root">
      <VeraBrandBar
        size="sm"
        product="Vera Asistente"
        tagline="Tu apoyo en obra: procedimientos, materiales y escalamientos"
        className="mv-brand"
      />
      <div className="mv-list" ref={listRef}>
        {mensajes.map((m, i) => (
          <div key={i} className={`mv-msg mv-msg--${m.from}`}>
            {m.from === 'vera' && (
              <div className="mv-avatar" aria-hidden="true">
                <VeraIsotipo size={26} />
              </div>
            )}
            <div className="mv-bubble">{m.text}</div>
          </div>
        ))}
      </div>

      {mensajes.length === 1 && (
        <div className="mv-sugerencias">
          <div className="mv-sug-titulo">Pruébame con</div>
          <div className="mv-sug-list">
            {SUGERENCIAS.map((s) => (
              <button
                key={s}
                type="button"
                className="mv-sug-chip"
                onClick={() => enviar(s)}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}

      <form
        className="mv-composer"
        onSubmit={(e) => { e.preventDefault(); enviar(); }}
      >
        <textarea
          className="mv-input"
          rows={1}
          placeholder="Pregúntale a Vera…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={enviando}
        />
        <button
          type="submit"
          className="mv-send"
          disabled={enviando || !input.trim()}
          aria-label="Enviar"
        >
          {enviando ? '…' : '↑'}
        </button>
      </form>
    </div>
  );
}
