// ──────────────────────────────────────────────────────────────────────────
// Modal de importación de planilla — Sprint 15.10
//
// Se abre desde el drawer del superadmin cuando un documento de tipo
// planilla_* llega a estado aprobado. Descarga el archivo desde Storage,
// parsea, muestra preview + errores de validación, ejecuta la importación.
// ──────────────────────────────────────────────────────────────────────────
import React, { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { parseCSV, validarFilas, importarPlanilla } from '../../lib/importadorPlanillas';
import './ImportarPlanillaModal.css';

const TIPO_LABELS = {
  planilla_proyectos:      'Planilla de proyectos',
  planilla_propietarios:   'Planilla de propietarios',
  planilla_personal_roles: 'Planilla de personal-roles',
};

export default function ImportarPlanillaModal({ documento, inmobiliariaId, onClose, onImportado }) {
  const [estado, setEstado] = useState('cargando'); // cargando | listo | importando | exito | error
  const [error,    setError]   = useState(null);
  const [headers,  setHeaders] = useState([]);
  const [filas,    setFilas]   = useState([]);
  const [errsVal,  setErrsVal] = useState([]);
  const [resultado, setResultado] = useState(null);

  useEffect(() => { cargarYParsear(); }, []); // eslint-disable-line

  async function cargarYParsear() {
    setEstado('cargando'); setError(null);
    console.info('[ImportarModal v15.28] cargarYParsear iniciando', { docId: documento.id, tipo: documento.tipo });
    try {
      // 1) Descargar el archivo via endpoint admin (service-role bypassa RLS).
      // Sprint 15.28: el supabase.storage.download() directo desde el browser
      // estaba dando 403 con mensaje engañoso "new row violates RLS" cuando
      // la session del superadmin no llegaba bien al storage. Ahora pasamos
      // por /api/admin/users action=doc-signed-url que genera URL firmada
      // con service-role y la traemos via fetch público.
      const { data: { session } } = await supabase.auth.getSession();
      const respUrl = await fetch('/api/admin/users', {
        method: 'POST',
        headers: {
          'Content-Type':  'application/json',
          'Authorization': `Bearer ${session?.access_token ?? ''}`,
        },
        body: JSON.stringify({ action: 'doc-signed-url', documento_id: documento.id }),
      });
      const urlBody = await respUrl.json().catch(() => ({}));
      if (!respUrl.ok) {
        throw new Error(urlBody?.error || `Error ${respUrl.status} al pedir URL firmada`);
      }
      console.info('[ImportarModal v15.28] signed URL obtenida');

      const respFile = await fetch(urlBody.url);
      if (!respFile.ok) {
        throw new Error(`No se pudo descargar el archivo (${respFile.status})`);
      }
      const texto = await respFile.text();
      console.info('[ImportarModal v15.28] archivo descargado, parseando', { bytes: texto.length });

      // 2) Parsear
      const { headers: h, filas: f } = parseCSV(texto);
      if (f.length === 0) throw new Error('La planilla no tiene filas de datos.');

      // 3) Validar
      const errs = validarFilas(documento.tipo, f);

      setHeaders(h);
      setFilas(f);
      setErrsVal(errs);
      setEstado('listo');
      console.info('[ImportarModal v15.28] listo', { filas: f.length, errores: errs.length });
    } catch (e) {
      console.error('[ImportarModal v15.28] cargarYParsear error', e);
      setError(e.message || 'No se pudo leer el archivo');
      setEstado('error');
    }
  }

  async function ejecutar() {
    setEstado('importando'); setError(null);
    try {
      const r = await importarPlanilla({
        tipo: documento.tipo,
        filas,
        inmobiliariaId,
        documentoId: documento.id,
        importadoPor: 'Vera',
      });
      setResultado(r);
      setEstado('exito');
      onImportado?.();
    } catch (e) {
      setError(e.message || 'Error al importar');
      setEstado('error');
    }
  }

  const hayErrores = errsVal.length > 0;
  const puedeImportar = estado === 'listo' && !hayErrores;
  const tipoLabel = TIPO_LABELS[documento.tipo] || documento.tipo;

  return (
    <div className="imp-overlay" onClick={onClose}>
      <div className="imp-card" onClick={e => e.stopPropagation()}>
        <header className="imp-header">
          <div>
            <h2>📥 Importar al sistema</h2>
            <p className="imp-sub">{tipoLabel} · {documento.nombre_archivo}</p>
          </div>
          <button type="button" className="imp-close" onClick={onClose}>×</button>
        </header>

        <div className="imp-body">
          {estado === 'cargando' && (
            <div className="imp-loading">Descargando y parseando archivo…</div>
          )}

          {estado === 'error' && (
            <div className="imp-error">
              ⚠ {error}
              <button type="button" onClick={cargarYParsear}>Reintentar</button>
            </div>
          )}

          {(estado === 'listo' || estado === 'importando') && (
            <>
              <div className="imp-summary">
                <strong>{filas.length}</strong> filas detectadas
                {hayErrores && (
                  <span className="imp-warn"> · {errsVal.length} con errores de validación</span>
                )}
              </div>

              {hayErrores && (
                <div className="imp-errs">
                  <h4>Errores de validación</h4>
                  <ul>
                    {errsVal.slice(0, 10).map((e, i) => (
                      <li key={i}>
                        <strong>Fila {e.fila}:</strong> {e.errores.join('; ')}
                      </li>
                    ))}
                    {errsVal.length > 10 && (
                      <li><em>…y {errsVal.length - 10} errores más</em></li>
                    )}
                  </ul>
                  <p className="imp-errs-hint">
                    Corrige estos errores en la planilla original, rechaza la planilla actual desde el drawer (con motivo) y pide al cliente que vuelva a subirla.
                  </p>
                </div>
              )}

              {!hayErrores && (
                <>
                  <h4 style={{ marginTop: 16, marginBottom: 8 }}>Preview (primeras 5 filas)</h4>
                  <div className="imp-table-wrap">
                    <table className="imp-table">
                      <thead><tr>{headers.map(h => <th key={h}>{h}</th>)}</tr></thead>
                      <tbody>
                        {filas.slice(0, 5).map((f, i) => (
                          <tr key={i}>{headers.map(h => <td key={h}>{f[h] || ''}</td>)}</tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}

          {estado === 'exito' && resultado && (
            <div className="imp-success">
              <div className="imp-success-icon">✓</div>
              <h3>Importación completa</h3>
              <p>
                <strong>{resultado.creados}</strong> registros creados en el sistema.
              </p>
              {resultado.detalle && (
                <div className="imp-detalle">
                  {Object.entries(resultado.detalle).map(([k, v]) => (
                    <div key={k}><strong>{v}</strong> · {k}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <footer className="imp-footer">
          {estado === 'exito' ? (
            <button type="button" className="imp-btn-primary" onClick={onClose}>Cerrar</button>
          ) : (
            <>
              <button type="button" className="imp-btn-secondary" onClick={onClose}>Cancelar</button>
              <button
                type="button"
                className="imp-btn-primary"
                disabled={!puedeImportar || estado === 'importando'}
                onClick={ejecutar}
              >
                {estado === 'importando' ? 'Importando…' : `Importar ${filas.length} filas`}
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
