import React from 'react'
import { AlertTriangle } from 'lucide-react'

export const ErrorDialog = ({ error, onClose }) => {
  if (!error) return null
  return (
    <div className="mtb-overlay mtb-overlay--error" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="mtb-dialog mtb-dialog--error" role="alertdialog" aria-modal="true" aria-labelledby="mtb-error-title" aria-describedby="mtb-error-text">
        <AlertTriangle size={40} color="#dc2626" aria-hidden="true" />
        <h3 id="mtb-error-title" style={{ margin: '12px 0 8px', fontSize: '1.15rem', fontWeight: 'bold' }}>{error.title}</h3>
        <p id="mtb-error-text" style={{ margin: '0 0 20px', color: '#475569' }}>{error.message}</p>
        <button type="button" autoFocus className="btn btn-primary" onClick={onClose} style={{ width: '100%', justifyContent: 'center' }}>Entendi</button>
      </div>
    </div>
  )
}
