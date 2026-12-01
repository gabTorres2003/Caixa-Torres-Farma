import React, { useEffect, useState } from 'react'
import { CheckCircle2, HelpCircle } from 'lucide-react'

/*
 * Diálogo reutilizável do módulo Motoboys: mensagem de sucesso e confirmação.
 * Substitui window.alert e window.confirm. Visual igual ao ErrorDialog.
 *
 * Uso (no hook ou em qualquer componente do módulo):
 *   import { showSuccessDialog, showConfirmDialog } from '../components/MessageDialog'
 *
 *   await showSuccessDialog('Ponto salvo.')                       // Promise<void>
 *   await showSuccessDialog('Ponto salvo.', { title: 'Pronto' })  // título opcional
 *
 *   const ok = await showConfirmDialog('Excluir o registro?', {   // Promise<boolean>
 *     title: 'Excluir registro',        // opcional, padrão "Confirmar ação"
 *     confirmLabel: 'Excluir',          // opcional, padrão "Confirmar"
 *     cancelLabel: 'Cancelar',          // opcional, padrão "Cancelar"
 *     danger: true                      // opcional, botão vermelho
 *   })
 *   if (!ok) return
 *
 * Requisito: <MessageDialogHost /> montado uma vez na página (já está em Motoboys.jsx).
 * Sem o host montado, as funções usam window.alert / window.confirm como reserva.
 */

let enqueueRequest = null

const requestDialog = (request) => {
  if (enqueueRequest) {
    return new Promise((resolve) => enqueueRequest({ ...request, resolve }))
  }
  // Reserva: o host não está montado. Mantém o comportamento antigo em vez de travar.
  console.warn('MessageDialogHost não está montado; usando o diálogo do navegador.')
  if (request.type === 'confirm') return Promise.resolve(window.confirm(request.message))
  window.alert(request.message)
  return Promise.resolve()
}

export const showSuccessDialog = (message, { title = 'Concluído' } = {}) =>
  requestDialog({ type: 'success', message, title })

export const showConfirmDialog = (message, {
  title = 'Confirmar ação',
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = false
} = {}) => requestDialog({ type: 'confirm', message, title, confirmLabel, cancelLabel, danger })

export const MessageDialogHost = () => {
  // Fila: uma mensagem por vez; as demais esperam a anterior ser fechada.
  const [queue, setQueue] = useState([])

  useEffect(() => {
    enqueueRequest = (request) => setQueue((items) => [...items, request])
    return () => { enqueueRequest = null }
  }, [])

  const current = queue[0]
  if (!current) return null

  const finish = (result) => {
    current.resolve(result)
    setQueue((items) => items.slice(1))
  }

  const isConfirm = current.type === 'confirm'
  const Icon = isConfirm ? HelpCircle : CheckCircle2
  const accent = isConfirm ? '#2563eb' : '#16a34a'

  return (
    <div
      className="mtb-overlay mtb-overlay--error"
      onKeyDown={(e) => {
        if (e.key === 'Escape') finish(isConfirm ? false : undefined)
      }}
    >
      <div
        className="mtb-dialog mtb-dialog--message"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="mtb-message-title"
        aria-describedby="mtb-message-text"
        style={{ borderTop: `5px solid ${current.danger ? '#dc2626' : accent}` }}
      >
        <Icon size={40} color={current.danger ? '#dc2626' : accent} aria-hidden="true" />
        <h3 id="mtb-message-title" style={{ margin: '12px 0 8px', fontSize: '1.15rem', fontWeight: 'bold' }}>{current.title}</h3>
        <p id="mtb-message-text" style={{ margin: '0 0 20px', color: '#475569', whiteSpace: 'pre-line' }}>{current.message}</p>
        {isConfirm ? (
          <div className="mtb-dialog-actions">
            <button type="button" className="btn btn-secondary" onClick={() => finish(false)}>{current.cancelLabel}</button>
            <button
              type="button"
              autoFocus
              className="btn btn-primary"
              onClick={() => finish(true)}
              style={current.danger ? { backgroundColor: '#dc2626', borderColor: '#dc2626' } : undefined}
            >
              {current.confirmLabel}
            </button>
          </div>
        ) : (
          <div className="mtb-dialog-actions">
            <button type="button" autoFocus className="btn btn-primary" onClick={() => finish(undefined)}>Entendi</button>
          </div>
        )}
      </div>
    </div>
  )
}
