import React, { useState, lazy, Suspense } from 'react';
import { useAuth } from '../../context/AuthContext';
import MiCuentaMenu from '../shared/MiCuentaMenu';
import ThemeSwitch from '../shared/ThemeSwitch';
import './GerenciaPanel.css';

const GerenciaInicio    = lazy(() => import('./GerenciaInicio'));
const GerenciaOperacion = lazy(() => import('./GerenciaOperacion'));
const GerenciaEquipos   = lazy(() => import('./GerenciaEquipos'));
const GerenciaConsultar = lazy(() => import('./GerenciaVera'));
const GerenciaCostos    = lazy(() => import('./GerenciaCostos'));
const GerenciaCasos     = lazy(() => import('./GerenciaCasos'));
const GerenciaBenchmark = lazy(() => import('../Benchmarking'));
const GerenciaInformeIA = lazy(() => import('../PremiumTab'));

const MODULES = [
  { id: 'inicio',     label: 'Inicio',     icon: '🏠', desc: 'KPIs estratégicos del mes' },
  { id: 'operacion',  label: 'Operación',  icon: '📊', desc: 'Casos por proyecto y partida' },
  { id: 'equipos',    label: 'Equipos',    icon: '🏆', desc: 'Ranking supervisores y maestros' },
  { id: 'benchmark',  label: 'Benchmark',  icon: '📈', desc: 'Comparación contra industria CChC' },
  { id: 'informe-ia', label: 'Informe IA', icon: '✨', desc: 'Causa raíz y sugerencias con IA' },
  { id: 'consultar',  label: 'Consultar',  icon: '💬', desc: 'Pregúntale a Vera' },
  { id: 'casos',      label: 'Casos',      icon: '📋', desc: 'Vista gerencial de casos' },
];

function LoadingModule() {
  return <div className="gp-loading-module">Cargando…</div>;
}

export default function GerenciaPanel({ logout }) {
  const { ejecutivo } = useAuth();
  const [modulo, setModulo] = useState('inicio');

  return (
    <div className="gp-root">
      {/* Header minimalista: solo acciones a la derecha. El módulo activo se
          identifica por la tab bar inferior + el saludo/título de cada vista,
          sin duplicar el nombre del módulo arriba. */}
      <header className="gp-header">
        <div className="gp-header-right">
          <ThemeSwitch />
          <MiCuentaMenu ejecutivo={ejecutivo} logout={logout} />
        </div>
      </header>

      <main className="gp-content">
        <Suspense fallback={<LoadingModule />}>
          {modulo === 'inicio'    && <GerenciaInicio    ejecutivo={ejecutivo} />}
          {modulo === 'operacion' && <GerenciaOperacion ejecutivo={ejecutivo} />}
          {modulo === 'equipos'   && <GerenciaEquipos   ejecutivo={ejecutivo} />}
          {modulo === 'benchmark'  && <GerenciaBenchmark />}
          {modulo === 'informe-ia' && <GerenciaInformeIA plan={ejecutivo?.inmobiliaria?.plan ?? 'Starter'} />}
          {modulo === 'consultar'  && <GerenciaConsultar ejecutivo={ejecutivo} />}
          {modulo === 'casos'     && <GerenciaCasos     ejecutivo={ejecutivo} />}
        </Suspense>
      </main>

      <nav className="gp-tabbar" role="navigation">
        {MODULES.map(m => (
          <button
            key={m.id}
            type="button"
            className={`gp-tab-item${modulo === m.id ? ' active' : ''}`}
            onClick={() => setModulo(m.id)}
            title={m.desc}
          >
            <span className="gp-tab-icon">{m.icon}</span>
            <span className="gp-tab-label">{m.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
