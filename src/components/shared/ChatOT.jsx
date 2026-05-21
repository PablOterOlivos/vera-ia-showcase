import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import './ChatOT.css';

function formatHora(iso) {
  return new Date(iso).toLocaleString('es-CL', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

export default function ChatOT({ casoId, autorId, autorNombre, autorRol }) {
  const [mensajes, setMensajes]   = useState([]);
  const [texto,    setTexto]      = useState('');
  const [enviando, setEnviando]   = useState(false);
  const [loading,  setLoading]    = useState(true);
  const [open,     setOpen]       = useState(false);
  const bottomRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    cargar();
  }, [casoId]);

  useEffect(() => {
    if (open) bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [mensajes, open]);

  async function cargar() {
    setLoading(true);
    const { data } = await supabase
      .from('mensajes_ot')
      .select('*')
      .eq('caso_id', casoId)
      .order('created_at', { ascending: true });
    setMensajes(data ?? []);
    setLoading(false);
  }

  async function enviar() {
    if (!texto.trim() || enviando) return;
    setEnviando(true);
    const { data } = await supabase
      .from('mensajes_ot')
      .insert({
        caso_id:      casoId,
        autor_id:     autorId,
        autor_nombre: autorNombre,
        autor_rol:    autorRol,
        mensaje:      texto.trim(),
      })
      .select()
      .single();
    if (data) setMensajes(prev => [...prev, data]);
    setTexto('');
    setEnviando(false);
    setTimeout(() => textareaRef.current?.focus(), 50);
  }

  function handleKey(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      enviar();
    }
  }

  const sinLeer = mensajes.length;

  return (
    <div className="chat-wrap">
      {/* ── Cabecera toggleable ── */}
      <button type="button" className="chat-header" onClick={() => setOpen(x => !x)}>
        <span className="chat-header-left">
          <span className="chat-icon">💬</span>
          <span className="chat-titulo">Comunicación interna</span>
          {!loading && sinLeer > 0 && (
            <span className="chat-badge">{sinLeer}</span>
          )}
        </span>
        <span className="chat-chevron">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <>
          {/* ── Hilo de mensajes ── */}
          <div className="chat-thread">
            {loading && <div className="chat-loading">Cargando…</div>}
            {!loading && mensajes.length === 0 && (
              <div className="chat-empty">
                Sin mensajes aún. Escribe para iniciar la conversación.
              </div>
            )}
            {mensajes.map(m => {
              const esMio = m.autor_id === autorId;
              return (
                <div key={m.id} className={`chat-msg${esMio ? ' chat-msg--mine' : ' chat-msg--other'}`}>
                  <div className="chat-msg-meta">
                    <span className="chat-msg-nombre">{m.autor_nombre}</span>
                    <span className={`chat-msg-rol chat-msg-rol--${m.autor_rol}`}>
                      {m.autor_rol === 'supervisor' ? 'Supervisor' : 'Maestro'}
                    </span>
                    <span className="chat-msg-hora">{formatHora(m.created_at)}</span>
                  </div>
                  <div className="chat-msg-burbuja">{m.mensaje}</div>
                </div>
              );
            })}
            <div ref={bottomRef} />
          </div>

          {/* ── Input ── */}
          <div className="chat-input-wrap">
            <textarea
              ref={textareaRef}
              className="chat-textarea"
              rows={2}
              placeholder="Escribe un mensaje… (Enter para enviar)"
              value={texto}
              onChange={e => setTexto(e.target.value)}
              onKeyDown={handleKey}
              disabled={enviando}
            />
            <button
              type="button"
              className="chat-send-btn"
              onClick={enviar}
              disabled={!texto.trim() || enviando}
              aria-label="Enviar mensaje"
            >
              {enviando ? '…' : '↑'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
