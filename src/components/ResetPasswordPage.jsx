// src/components/ResetPasswordPage.jsx
// Página a la que Supabase redirige tras click en el link de "recuperar
// contraseña". El token viene en el hash de la URL y supabase-js lo
// procesa automáticamente al inicializarse, dejando una sesión activa
// (transitoria) que permite hacer updateUser({ password }).

import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import './Login.css';

export default function ResetPasswordPage() {
  const [pwd1, setPwd1] = useState('');
  const [pwd2, setPwd2] = useState('');
  const [loading, setLoading] = useState(false);
  const [tokenOk, setTokenOk] = useState(null); // null = chequeando, true/false
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);

  // Al montar, esperamos a que supabase procese el hash del URL.
  // Si tras 2s no hay sesión, asumimos token inválido o expirado.
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      if (alive && tokenOk === null) setTokenOk(false);
    }, 3000);
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!alive) return;
      clearTimeout(timer);
      setTokenOk(!!session);
    });
    const sub = supabase.auth.onAuthStateChange((event, session) => {
      if (!alive) return;
      if (event === 'PASSWORD_RECOVERY' || (event === 'SIGNED_IN' && session)) {
        clearTimeout(timer);
        setTokenOk(true);
      }
    });
    return () => { alive = false; clearTimeout(timer); sub.data?.subscription?.unsubscribe?.(); };
  }, [tokenOk]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (pwd1.length < 8) { setError('La contraseña debe tener al menos 8 caracteres'); return; }
    if (pwd1 !== pwd2)   { setError('Las contraseñas no coinciden');                   return; }
    setLoading(true); setError(null);
    try {
      const { error: err } = await supabase.auth.updateUser({ password: pwd1 });
      if (err) throw err;
      setDone(true);
      // Después de 2s, redirigir al login limpio.
      setTimeout(async () => {
        await supabase.auth.signOut();
        window.location.href = '/';
      }, 2200);
    } catch (e) {
      setError(e.message || 'No se pudo cambiar la contraseña');
    } finally {
      setLoading(false);
    }
  }

  if (tokenOk === null) {
    return (
      <div className="login-bg">
        <div className="login-card">
          <p style={{ textAlign: 'center', fontSize: 13, color: 'var(--text-muted)', padding: 20 }}>
            Verificando link…
          </p>
        </div>
      </div>
    );
  }

  if (tokenOk === false) {
    return (
      <div className="login-bg">
        <div className="login-card">
          <h2 style={{ margin: '0 0 8px', fontSize: 18, color: 'var(--text-strong)' }}>
            Link inválido o expirado
          </h2>
          <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--text-soft)', lineHeight: 1.5 }}>
            Este link de recuperación ya se usó o expiró. Vuelve al login y
            pide uno nuevo.
          </p>
          <button
            type="button"
            onClick={() => { window.location.href = '/'; }}
            style={{
              width: '100%', padding: 11, background: 'var(--vera-orange)',
              color: '#fff', border: 0, borderRadius: 8, fontWeight: 700,
              fontSize: 14, cursor: 'pointer',
            }}
          >
            Volver al login
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="login-bg">
      <div className="login-card">
        <div className="login-logo">Vera <span>IA</span></div>
        <p className="login-sub">Elige una contraseña nueva</p>

        {done ? (
          <p style={{ marginTop: 16, padding: '12px 14px', background: 'rgba(16,185,129,0.10)', color: '#059669', borderRadius: 8, fontSize: 13, textAlign: 'center' }}>
            ✅ Contraseña actualizada. Te llevamos al login…
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="login-form">
            <div className="login-field">
              <label className="login-label">Nueva contraseña</label>
              <input
                type="password"
                className="login-input"
                placeholder="Mínimo 8 caracteres"
                value={pwd1}
                onChange={e => setPwd1(e.target.value)}
                required
                minLength={8}
                autoFocus
              />
            </div>
            <div className="login-field">
              <label className="login-label">Confirmar nueva contraseña</label>
              <input
                type="password"
                className="login-input"
                placeholder="Repetí la contraseña"
                value={pwd2}
                onChange={e => setPwd2(e.target.value)}
                required
                minLength={8}
              />
            </div>

            {error && <p className="login-error">{error}</p>}

            <button type="submit" className="login-btn" disabled={loading}>
              {loading ? <span className="login-spinner" /> : 'Cambiar contraseña'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
