import React, { useRef, useState } from 'react'

const isCompleteDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '2000-01-01'

// Digitação só é aplicada no Enter ou ao sair do campo; escolha no calendário aplica na hora.
export const DateFilterInput = ({ value, onCommit }) => {
  const [draft, setDraft] = useState(value)
  const [lastValue, setLastValue] = useState(value)
  const typing = useRef(false)

  if (value !== lastValue) {
    setLastValue(value)
    setDraft(value)
  }

  const commit = (next) => {
    typing.current = false
    if (!isCompleteDate(next)) return setDraft(value)
    if (next !== value) onCommit(next)
  }

  return (
    <input
      type="date"
      className="input-field"
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value)
        if (!typing.current && isCompleteDate(e.target.value)) commit(e.target.value)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') return commit(e.currentTarget.value)
        if (/^[0-9]$/.test(e.key) || ['ArrowUp', 'ArrowDown', 'Backspace', 'Delete'].includes(e.key)) typing.current = true
      }}
      onPointerDown={() => { typing.current = false }}
      onBlur={(e) => commit(e.currentTarget.value)}
    />
  )
}
