// src/lib/actaPdf.js
// Helper compartido que abre el Acta de Entrega Conforme en una pestaña
// nueva con dialog de impresión auto-abierto. Lo usan FirmaDigital.jsx (al
// firmar y cuando ya está firmado) y ClienteCaso.jsx (botón 'Ver acta'
// en estado Cerrada).

export function abrirActa({ caso, firmaData }) {
  const fecha = new Date().toLocaleDateString('es-CL', {
    day: 'numeric', month: 'long', year: 'numeric'
  });
  const fechaEntrega = caso.fecha_entrega
    ? new Date(caso.fecha_entrega).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })
    : fecha;
  const fechaCierre = caso.fecha_cierre
    ? new Date(caso.fecha_cierre).toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' })
    : fecha;
  const generadoEn = new Date().toLocaleString('es-CL');
  const vivienda = [
    caso.vivienda?.codigo_vivienda,
    caso.vivienda?.proyecto_edificio,
  ].filter(Boolean).join(' · ') || '—';

  // Acta v2 — diseño profesional con marca, tipografía cuidada, layout
  // formal de documento legal. Imprimible en A4. El logo se sirve desde
  // /vera.png (mismo asset que usa la app). El color de marca (--vera-orange
  // = #FF6428) marca el header y el sello.
  const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8"/>
<title>Acta de Entrega Conforme — ${caso.folio || caso.id}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"/>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin/>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap"/>
<style>
  *{box-sizing:border-box}
  body{
    font-family:'Manrope',system-ui,-apple-system,sans-serif;
    max-width:780px;margin:0 auto;padding:64px 56px 32px;
    color:#1a1a18;background:#fff;line-height:1.55;
    -webkit-print-color-adjust:exact;print-color-adjust:exact;
  }

  /* Barra flotante con botones (cerrar / imprimir). Visible solo en pantalla,
     oculta al imprimir. Permite volver al portal cliente sin tener que cerrar
     la pestaña manualmente. */
  .toolbar{
    position:fixed;top:14px;right:14px;display:flex;gap:8px;z-index:100;
    padding-top:env(safe-area-inset-top, 0);
  }
  .toolbar button{
    font-family:'Manrope',system-ui,sans-serif;font-size:13px;font-weight:600;
    padding:9px 14px;border-radius:8px;cursor:pointer;border:0.5px solid transparent;
    transition:background .15s,color .15s;
  }
  .toolbar .btn-cerrar{background:#1a1a18;color:#fff;border-color:#1a1a18}
  .toolbar .btn-cerrar:hover{background:#3a3732}
  .toolbar .btn-imprimir{background:#fff;color:#1a1a18;border-color:#d8d4ca}
  .toolbar .btn-imprimir:hover{background:#fafaf7}
  .header{
    display:flex;align-items:center;justify-content:space-between;
    padding-bottom:18px;border-bottom:2px solid #FF6428;margin-bottom:32px;
  }
  .brand{display:flex;align-items:center;gap:12px}
  .brand img{width:42px;height:42px}
  .brand-name{font-size:22px;font-weight:800;letter-spacing:-0.02em}
  .brand-name .accent{color:#FF6428}
  .brand-name .ia{color:#C83C3C}
  .brand-tag{
    font-size:10px;color:#888;text-transform:uppercase;letter-spacing:0.08em;
    margin-top:2px;font-weight:600;
  }
  .doc-meta{text-align:right;font-size:11px;color:#666;line-height:1.5}
  .doc-meta strong{color:#1a1a18;font-weight:700;font-size:12px}

  h1{
    font-size:26px;font-weight:800;margin:0 0 6px;letter-spacing:-0.02em;
    color:#1a1a18;
  }
  .subtitle{font-size:13px;color:#666;margin-bottom:36px;font-weight:500}

  .section-label{
    font-size:10px;font-weight:700;color:#FF6428;
    text-transform:uppercase;letter-spacing:0.1em;margin-bottom:12px;
  }
  table.datos{
    width:100%;border-collapse:separate;border-spacing:0;font-size:13px;
    margin-bottom:32px;background:#fafaf7;border-radius:10px;overflow:hidden;
    border:0.5px solid #e8e5dc;
  }
  table.datos td{padding:11px 14px;border-bottom:0.5px solid #e8e5dc;vertical-align:top}
  table.datos tr:last-child td{border-bottom:none}
  table.datos td:first-child{
    color:#666;width:170px;font-size:10.5px;text-transform:uppercase;
    letter-spacing:0.06em;font-weight:600;background:#f4f1ea;
  }
  table.datos td:last-child{font-weight:600;color:#1a1a18}

  .declaracion{
    font-size:13.5px;color:#1a1a18;line-height:1.7;margin:0 0 32px;
    padding:18px 22px;background:#fefdf9;border-left:3px solid #FF6428;
    border-radius:0 8px 8px 0;
  }
  .declaracion strong{color:#FF6428}

  .firma-block{
    margin-top:40px;padding-top:28px;border-top:0.5px solid #d8d4ca;
    display:flex;flex-direction:column;align-items:center;
  }
  .firma-label{
    font-size:10px;text-transform:uppercase;letter-spacing:0.1em;
    color:#888;margin-bottom:14px;font-weight:700;
  }
  .firma-img{
    display:block;max-width:340px;width:100%;
    border:0.5px solid #e8e5dc;border-radius:8px;background:#fff;padding:8px;
  }
  .firma-nombre{
    margin-top:14px;font-size:12px;color:#1a1a18;font-weight:600;
    border-top:0.5px solid #1a1a18;padding-top:6px;min-width:240px;text-align:center;
  }
  .firma-rol{font-size:10px;color:#888;font-weight:500;margin-top:2px}

  .pie{
    margin-top:48px;padding-top:18px;border-top:0.5px solid #e8e5dc;
    font-size:10px;color:#999;text-align:center;line-height:1.6;
  }
  .pie strong{color:#666;font-weight:600}

  @media print{
    body{margin:0;padding:32px 40px 20px;max-width:none}
    .header{margin-bottom:24px}
    .toolbar{display:none}
    @page{margin:14mm 12mm}
  }
</style>
</head>
<body>

<div class="toolbar">
  <button type="button" class="btn-imprimir" onclick="window.print()">Imprimir</button>
  <button type="button" class="btn-cerrar" onclick="window.close()">✕ Cerrar</button>
</div>

<header class="header">
  <div>
    <div class="brand">
      <img src="/vera.png" alt="Vera.ia"/>
      <div>
        <div class="brand-name"><span class="accent">Vera</span><span class="ia">.ia</span></div>
        <div class="brand-tag">Postventa inmobiliaria</div>
      </div>
    </div>
  </div>
  <div class="doc-meta">
    <div><strong>${caso.folio || '—'}</strong></div>
    <div>${fecha}</div>
  </div>
</header>

<h1>Acta de Entrega Conforme</h1>
<div class="subtitle">Cierre formal del caso de postventa</div>

<div class="section-label">Datos del caso</div>
<table class="datos">
  <tr><td>Folio</td><td>${caso.folio || '—'}</td></tr>
  <tr><td>Orden de Trabajo</td><td>${caso.ot_numero || '—'}</td></tr>
  <tr><td>Propietario</td><td>${caso.propietario?.nombre_completo || '—'}</td></tr>
  <tr><td>Vivienda</td><td>${vivienda}</td></tr>
  <tr><td>Dirección</td><td>${caso.vivienda?.direccion || '—'}</td></tr>
  <tr><td>Partida</td><td>${caso.partida || '—'}</td></tr>
  <tr><td>Procedimiento ejecutado</td><td>${caso.procedimiento_nombre || '—'}</td></tr>
  <tr><td>Fecha de entrega</td><td>${fechaEntrega}</td></tr>
  <tr><td>Fecha de cierre</td><td>${fechaCierre}</td></tr>
</table>

<div class="section-label">Declaración del propietario</div>
<p class="declaracion">
  El propietario declara haber <strong>revisado el trabajo de reparación</strong> y encontrarse
  <strong>conforme con el resultado</strong>, autorizando el cierre formal del caso. Esta conformidad
  se otorga sin perjuicio de los derechos que le confiere la <strong>Ley General de Urbanismo y
  Construcciones (Art. 18)</strong> respecto a los plazos de prescripción de garantías legales por especialidad.
</p>

${firmaData ? `
<div class="firma-block">
  <div class="firma-label">Firma del propietario</div>
  <img class="firma-img" src="${firmaData}" alt="Firma del propietario"/>
  <div class="firma-nombre">${caso.propietario?.nombre_completo || 'Propietario'}</div>
  <div class="firma-rol">Propietario</div>
</div>
` : ''}

<footer class="pie">
  <div><strong>Documento generado electrónicamente por Vera.ia</strong></div>
  <div>${generadoEn} · ia-vera.com</div>
</footer>

<script>
  // Tras terminar el print dialog (sea imprimiendo, guardando PDF o
  // cancelando), cerrar automáticamente la pestaña para que el user no
  // quede atrapado en la vista previa de PDF de iOS sin botón "volver".
  // El delay corto da tiempo a iOS de cerrar su Quick Look antes de que
  // window.close() dispare.
  window.addEventListener('afterprint', () => {
    setTimeout(() => window.close(), 300);
  });
</script>
</body></html>`;
  const win = window.open('', '_blank');
  win.document.write(html);
  win.document.close();
}
