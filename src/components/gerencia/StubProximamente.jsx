import React from 'react';
import './StubProximamente.css';

export default function StubProximamente({ icon, titulo, descripcion, items = [] }) {
  return (
    <div className="gst-root">
      <div className="gst-icon">{icon}</div>
      <h2 className="gst-titulo">{titulo}</h2>
      <p className="gst-desc">{descripcion}</p>
      {items.length > 0 && (
        <ul className="gst-list">
          {items.map((item, i) => <li key={i}>{item}</li>)}
        </ul>
      )}
      <div className="gst-badge">Próximamente</div>
    </div>
  );
}
