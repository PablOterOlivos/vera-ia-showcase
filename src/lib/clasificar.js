// lib/clasificar.js
// Wrapper del cliente sobre el endpoint serverless /api/clasificar.
// La API key vive solo en el servidor — nunca debe llegar al bundle del cliente.
//
// Sprint 15.29: el endpoint exige auth para evitar abuso del API de
// Anthropic. Pasamos el bearer del cliente (JWT propio del portal) si
// existe; sino caemos al de Supabase Auth (ejecutivo logueado).

import { supabase } from './supabase';

const CLIENTE_STORAGE_KEY = 'vera_cliente_session';

async function resolveAuthToken() {
  // 1. Sesión de cliente (portal propietario) — JWT propio HS256.
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(CLIENTE_STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.token && (!parsed.expiresAt || new Date(parsed.expiresAt) > new Date())) {
        return parsed.token;
      }
    }
  } catch (_) { /* localStorage o JSON inválido — caemos al fallback */ }

  // 2. Sesión de ejecutivo (Supabase Auth).
  try {
    const { data: { session } } = await supabase.auth.getSession();
    return session?.access_token || null;
  } catch (_) { return null; }
}

export async function clasificarProblema(textoLibre, opciones = {}) {
  const token = await resolveAuthToken();
  const response = await fetch('/api/clasificar', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      texto:           textoLibre,
      inmobiliaria_id: opciones.inmobiliaria_id || null,
      caso_id:         opciones.caso_id || null,
    }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err?.error || `Error HTTP ${response.status}`);
  }

  const data = await response.json();
  return {
    caso: data.caso || 'fuera_de_casos',
    interpretacion: data.interpretacion || 'Problema registrado',
    confianza: data.confianza || 'media',
    especialista: data.especialista || null,
  };
}
