// ──────────────────────────────────────────────────────────────────────────
// Helper para generar el "Acta de Entrega de Planos — Espacios Comunes CChC"
// (Anexo N°4 de la Guía CChC). Abre una pestaña con HTML imprimible.
//
// Histórico: vivía dentro de RepositorioPlanos.jsx (función inline). Se
// extrajo en el Sprint 13.13 cuando Pablo decidió que el botón "Acta CChC"
// salía del módulo Documentos del admin para vivir en un módulo futuro
// dedicado a "Administraciones de condominios" — ese módulo lo importará
// desde aquí sin duplicar.
// ──────────────────────────────────────────────────────────────────────────

import { CATALOGO_CCHC } from './planosCatalogoCchc';
import { calcularGapsCchc } from './planos';

function escapeHtml(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * Abre una pestaña con el Acta CChC del proyecto y dispara print().
 *
 * @param {Object} opts
 * @param {string} opts.proyecto       Nombre/edificio del proyecto
 * @param {string} opts.inmobiliaria   Nombre de la inmobiliaria
 * @param {string} opts.responsable    Nombre del ejecutivo que firma
 * @param {Array}  opts.planosComunes  Rows de planos del proyecto (vivienda_id null)
 */
export function abrirActaCchc({ proyecto, inmobiliaria, responsable, planosComunes }) {
  if (!proyecto) return;
  const fecha = new Date().toLocaleDateString('es-CL', { year: 'numeric', month: 'long', day: 'numeric' });

  const slugsCargados = new Set(
    (planosComunes || [])
      .filter((p) => p.tipo === 'cchc' && p.subtipo_cchc)
      .map((p) => p.subtipo_cchc)
  );
  const gaps     = calcularGapsCchc(planosComunes || []);
  const cargados = CATALOGO_CCHC.length - gaps.length;

  const rows = CATALOGO_CCHC.map((c) => {
    const present = slugsCargados.has(c.slug);
    const plano = (planosComunes || []).find((p) => p.subtipo_cchc === c.slug);
    const version = plano?.version ? `<span class="v">${escapeHtml(plano.version)}</span>` : '';
    const estadoCls = present ? 'ok' : 'pend';
    const estadoTxt = present ? '✓ Entregado' : '○ Pendiente';
    return `<tr class="${estadoCls}">
      <td>${escapeHtml(c.categoria)}</td>
      <td>${escapeHtml(c.nombre)} ${version}</td>
      <td class="estado">${estadoTxt}</td>
    </tr>`;
  }).join('');

  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"/>
<title>Acta CChC — ${escapeHtml(proyecto)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, system-ui, 'Segoe UI', sans-serif; color: #1a1a18; margin: 0; padding: 36px 48px; background: #fff; }
  h1 { margin: 0 0 4px; font-size: 20px; font-weight: 700; letter-spacing: -0.02em; }
  .sub { color: #5f5e5a; font-size: 12px; }
  .meta { margin-top: 18px; padding: 14px 16px; background: #fafaf8; border: 0.5px solid #e8e6e0; border-radius: 8px; font-size: 12px; display: grid; grid-template-columns: auto 1fr; gap: 4px 16px; }
  .meta b { color: #1a1a18; font-weight: 600; }
  .intro { margin: 22px 0 14px; font-size: 11.5px; color: #3a3a36; line-height: 1.5; }
  .summary { margin: 8px 0 18px; padding: 10px 14px; background: #FFECE2; border-left: 3px solid #FF6428; border-radius: 4px; font-size: 12.5px; }
  .summary b { font-size: 14px; }
  table { width: 100%; border-collapse: collapse; font-size: 11.5px; margin-bottom: 28px; }
  th { text-align: left; padding: 10px 12px; background: #fafaf8; border-bottom: 1px solid #1a1a18; font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; color: #3a3a36; }
  td { padding: 10px 12px; border-bottom: 0.5px solid #ebeae4; vertical-align: top; }
  tr.ok td.estado { color: #3a6e10; font-weight: 600; }
  tr.pend td.estado { color: #B84A3A; font-weight: 600; }
  tr.pend { background: #fdf4f2; }
  .v { display: inline-block; margin-left: 6px; padding: 1px 6px; background: #ebeae4; border-radius: 4px; font-family: ui-monospace, Menlo, monospace; font-size: 10px; color: #5f5e5a; }
  .firmas { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; margin-top: 40px; font-size: 11px; }
  .firma { border-top: 0.5px solid #1a1a18; padding-top: 6px; }
  .firma b { display: block; font-weight: 600; }
  .firma span { color: #5f5e5a; }
  .foot { margin-top: 32px; font-size: 9.5px; color: #888780; line-height: 1.5; border-top: 0.5px solid #ebeae4; padding-top: 10px; }
  @media print {
    body { padding: 24px 32px; }
    table { page-break-inside: auto; }
    tr { page-break-inside: avoid; }
  }
</style></head>
<body>
  <h1>Acta de Entrega de Planos — Espacios Comunes CChC</h1>
  <div class="sub">Anexo N°4 · Guía de Entrega de Espacios Comunes (Cámara Chilena de la Construcción)</div>

  <div class="meta">
    <b>Proyecto:</b><span>${escapeHtml(proyecto)}</span>
    <b>Inmobiliaria:</b><span>${escapeHtml(inmobiliaria || '')}</span>
    <b>Fecha de emisión:</b><span>${escapeHtml(fecha)}</span>
    <b>Responsable:</b><span>${escapeHtml(responsable || 'Ejecutivo')}</span>
  </div>

  <div class="intro">
    El presente documento registra el estado de entrega al primer comité de
    administración de los 14 planos de instalaciones comunes obligatorios
    según la Guía CChC. Cada ítem se marca como entregado (✓) cuando el
    plano correspondiente se encuentra cargado en el repositorio de la
    inmobiliaria al momento de emisión.
  </div>

  <div class="summary"><b>${cargados} de ${CATALOGO_CCHC.length}</b> planos entregados · ${gaps.length} pendiente${gaps.length === 1 ? '' : 's'}</div>

  <table>
    <thead><tr><th>Categoría</th><th>Plano</th><th>Estado</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>

  <div class="firmas">
    <div class="firma"><b>Inmobiliaria</b><span>${escapeHtml(responsable || '')} · ${escapeHtml(inmobiliaria || '')}</span></div>
    <div class="firma"><b>Comité de Administración</b><span>Nombre · RUT · Firma</span></div>
  </div>

  <div class="foot">
    Documento generado automáticamente por Vera.ia · Módulo Administración de Condominios.
    La completitud de este listado es responsabilidad de la inmobiliaria; los ítems pendientes deben subsanarse antes de la recepción final del comité.
  </div>

  <script>window.onload = () => setTimeout(() => window.print(), 200);</script>
</body></html>`;

  const w = window.open('', '_blank');
  if (!w) { alert('Habilitá popups para exportar el acta.'); return; }
  w.document.open();
  w.document.write(html);
  w.document.close();
}
