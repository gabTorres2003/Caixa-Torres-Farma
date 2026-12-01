import React, { useEffect, useState } from 'react'
import { Card } from '../../../shared/components/cards/Card'
import { Table } from '../../../shared/components/tables/Table'
import { Button } from '../../../shared/components/buttons/Button'
import { BalcaoHolidayRepository } from '../../../infrastructure/supabase/repositories/BalcaoHolidayRepository'
import { calculateDay, getLocalDateStr, canJustify, canMarkHoliday, buildHolidayMark, removeHolidayMark, hasHolidayMark, PENDENTE_AJUSTE_FERIADO } from '../utils/attendance'
import { ErrorDialog } from './ErrorDialog'
import { DateFilterInput } from './DateFilterInput'
import { Clock, Calendar, Trash2, ArrowRightCircle, ArrowLeftCircle, MessageSquare, ArrowLeftRight, CheckSquare } from 'lucide-react'

const toLocalInputValue = (date) => {
  const offset = date.getTimezoneOffset() * 60000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

const getLocalDateTimeValue = () => toLocalInputValue(new Date())

const getTipoLabel = (tipo) => {
  const mapa = {
    ENTRADA: 'ENTRADA',
    SAIDA: 'SAIDA',
    FOLGA: 'FOLGA',
    FERIAS: 'FERIAS',
    ATESTADO: 'ATESTADO',
    FALTA: 'FALTA',
    TROCA_DE_ESCALA: 'TROCA DE ESCALA',
    FOLGA_FERIADO: 'FOLGA FERIADO'
  }
  return mapa[tipo] || tipo
}

const getTodayStr = () => {
  const tzOffset = new Date().getTimezoneOffset() * 60000
  return new Date(Date.now() - tzOffset).toISOString().split('T')[0]
}

const getYesterdayStr = () => {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  const tzOffset = d.getTimezoneOffset() * 60000
  return new Date(d.getTime() - tzOffset).toISOString().split('T')[0]
}

const getWeekStartStr = () => {
  const d = new Date()
  const day = d.getDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setDate(d.getDate() + diff)
  const tzOffset = d.getTimezoneOffset() * 60000
  return new Date(d.getTime() - tzOffset).toISOString().split('T')[0]
}

const getMonthStartStr = () => {
  const d = new Date()
  d.setDate(1)
  const tzOffset = d.getTimezoneOffset() * 60000
  return new Date(d.getTime() - tzOffset).toISOString().split('T')[0]
}

const rotuloPendencia = (status) => {
  if (status === 'REGISTRO_INCOMPLETO') return 'registro incompleto'
  if (status === PENDENTE_AJUSTE_FERIADO) return 'feriado, pendente de ajuste'
  return 'pendente de conferência'
}

export const TimeTracking = ({
  motoboys,
  timeRecords,
  registrarPonto,
  registrarHorarioManual,
  registrarAusencia,
  excluirPonto,
  salvarObservacao,
  registrarAusenciaMulti,
  isActionLoading,
  dataFiltro,
  setDataFiltro,
  userRole
}) => {
  const isAdmin = userRole === 'ADMIN'
  const [selectedMotoboy, setSelectedMotoboy] = useState('')
  const [manualForm, setManualForm] = useState({
    motoboy_id: '',
    tipo_registro: 'ENTRADA',
    registro_time: getLocalDateTimeValue(),
  })
  const [editingManualId, setEditingManualId] = useState(null)
  const [absenceForm, setAbsenceForm] = useState({
    motoboyId: '',
    tipoRegistro: 'FOLGA',
    dataInicio: '',
    dataFim: ''
  })
  const [selectedMotoboyIds, setSelectedMotoboyIds] = useState([])
  const [obsModal, setObsModal] = useState({ open: false, recordId: null, value: '' })
  const [showPendingModal, setShowPendingModal] = useState(false)
  const [pendingView, setPendingView] = useState('list')
  const [pendingMotoboy, setPendingMotoboy] = useState(null)
  const [pendingDate, setPendingDate] = useState('')
  const [pendingMissingTypes, setPendingMissingTypes] = useState([])
  const [pendingMissing, setPendingMissing] = useState(null)
  const [pendingStatus, setPendingStatus] = useState(null)
  const [adjustmentTime, setAdjustmentTime] = useState('')
  const [adjustmentJustificativa, setAdjustmentJustificativa] = useState('')
  const [justificativaTipo, setJustificativaTipo] = useState('FOLGA')
  const [tipoFiltro, setTipoFiltro] = useState('todos')
  const [motoboyFiltro, setMotoboyFiltro] = useState('todos')
  const [ordenacao, setOrdenacao] = useState('data-desc')
  const [modoVisao, setModoVisao] = useState('dia')
  const [gradeInicio, setGradeInicio] = useState(() => `${dataFiltro.slice(0, 7)}-01`)
  const [gradeFim, setGradeFim] = useState(dataFiltro)
  const [feriados, setFeriados] = useState([])
  const [feriadosErro, setFeriadosErro] = useState(false)
  const [errorDialog, setErrorDialog] = useState(null)

  // Feriados do mês carregado, da mesma fonte que o espelho usa (integração do Balcão).
  useEffect(() => {
    let cancelled = false
    const [year, month] = dataFiltro.split('-')
    const lastDay = new Date(Number(year), Number(month), 0).getDate()
    BalcaoHolidayRepository.getSchedules(`${year}-${month}-01`, `${year}-${month}-${String(lastDay).padStart(2, '0')}`)
      .then((data) => {
        if (cancelled) return
        setFeriados(data || [])
        setFeriadosErro(false)
      })
      .catch(() => {
        if (cancelled) return
        setFeriados([])
        setFeriadosErro(true)
      })
    return () => { cancelled = true }
  }, [dataFiltro])

  const showError = (message, title = 'Não foi possível continuar') => setErrorDialog({ title, message })

  const formatDateBR = (dateString) => {
    const [y, m, d] = String(dateString).split('-')
    return `${d}/${m}/${y}`
  }

  const formatTimeBR = (isoString) => {
    if (!isoString) return null
    return new Date(isoString).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  }

  // Marcações de entrada e saída de um motoboy em uma data específica.
  const getDayMarks = (motoboyId, dateString) => {
    const dayRecords = timeRecords.filter(
      (r) => r.motoboy_id === motoboyId && getLocalDateStr(r.registro_time) === dateString
    )
    const entradas = dayRecords
      .filter((r) => r.tipo_registro === 'ENTRADA')
      .sort((a, b) => new Date(a.registro_time) - new Date(b.registro_time))
    const saidas = dayRecords
      .filter((r) => r.tipo_registro === 'SAIDA')
      .sort((a, b) => new Date(a.registro_time) - new Date(b.registro_time))
    return {
      entrada: entradas.length > 0 ? formatTimeBR(entradas[0].registro_time) : null,
      saida: saidas.length > 0 ? formatTimeBR(saidas[saidas.length - 1].registro_time) : null,
    }
  }

  const resetManualForm = () => {
    setManualForm({ motoboy_id: '', tipo_registro: 'ENTRADA', registro_time: getLocalDateTimeValue() })
    setEditingManualId(null)
  }

  const handleRegistrar = async (tipo) => {
    if (!selectedMotoboy) return showError('Selecione um motoboy primeiro.')
    const ok = await registrarPonto(selectedMotoboy, tipo)
    if (ok) setSelectedMotoboy('')
  }

  const handleSaveManualTime = async () => {
    if (!selectedMotoboy || !manualForm.registro_time) {
      return showError('Selecione o motoboy e informe a data/hora do ponto.')
    }

    // Usuarios comuns so podem inserir novo registro (sem id).
    // Apenas ADMIN pode editar um registro existente (editingManualId).
    const payload = isAdmin ? { id: editingManualId } : {}
    payload.motoboy_id = selectedMotoboy
    payload.tipo_registro = manualForm.tipo_registro
    payload.registro_time = new Date(`${manualForm.registro_time}:00`).toISOString()

    const ok = await registrarHorarioManual(payload)
    if (ok) resetManualForm()
  }

  const handleSaveAbsence = async (tipo = absenceForm.tipoRegistro) => {
    if (selectedMotoboyIds.length === 0) {
      return showError('Selecione ao menos um motoboy.')
    }
    if (!absenceForm.dataInicio || !absenceForm.dataFim) {
      return showError('Informe o período da ausência.')
    }
    const ok = await registrarAusenciaMulti({
      motoboyIds: selectedMotoboyIds,
      tipoRegistro: tipo,
      dataInicio: absenceForm.dataInicio,
      dataFim: absenceForm.dataFim
    })
    if (!ok) return
    setSelectedMotoboyIds([])
    setAbsenceForm({ motoboyId: '', tipoRegistro: 'FOLGA', dataInicio: '', dataFim: '' })
  }

  const handleEditManualTime = (row) => {
    setEditingManualId(row.id)
    setSelectedMotoboy(row.motoboy_id)
    setManualForm({
      motoboy_id: row.motoboy_id,
      tipo_registro: row.tipo_registro,
      // datetime-local usa horário local; ISO (UTC) deslocaria o ponto ao salvar.
      registro_time: toLocalInputValue(new Date(row.registro_time))
    })
  }

  const handleOpenObs = (row) => {
    setObsModal({ open: true, recordId: row.id, value: row.observacoes || '', hasHoliday: hasHolidayMark([row]), removeHoliday: false })
  }

  const handleSaveObs = async () => {
    // A marcação FERIADO só sai pelo checkbox; editar o texto não pode apagá-la sem querer.
    let texto = obsModal.value
    if (obsModal.hasHoliday) {
      if (obsModal.removeHoliday) texto = removeHolidayMark(texto) ?? ''
      else if (!hasHolidayMark([{ observacoes: texto }])) texto = buildHolidayMark(texto)
    }
    const ok = await salvarObservacao(obsModal.recordId, texto)
    if (ok) setObsModal({ open: false, recordId: null, value: '', hasHoliday: false, removeHoliday: false })
  }

  const toggleMotoboySelection = (motoboyId) => {
    setSelectedMotoboyIds(prev =>
      prev.includes(motoboyId) ? prev.filter(id => id !== motoboyId) : [...prev, motoboyId]
    )
  }

  const pendenciesByMotoboy = motoboys.map((motoboy) => {
    const byDate = {}
    timeRecords.filter((record) => record.motoboy_id === motoboy.id).forEach((record) => {
      const d = getLocalDateStr(record.registro_time)
      if (!byDate[d]) byDate[d] = []
      byDate[d].push(record)
    })
    const pendencias = Object.entries(byDate).map(([dateString, records]) => {
      // Mesma regra do espelho: feriado passado ao calculateDay e o status vem dele.
      const holiday = feriados.find((item) => item.data === dateString)
      const holidayForMotoboy = holiday
        ? { ...holiday, motoboyId: motoboy.id, works: holiday.works(motoboy.id) }
        : null
      const day = calculateDay({ dateString, records, storedSchedule: motoboy.horario_trabalho, holiday: holidayForMotoboy })
      const hasEntry = records.some((record) => record.tipo_registro === 'ENTRADA')
      const hasExit = records.some((record) => record.tipo_registro === 'SAIDA')
      const status = day.status
      let missing = []
      if (status === 'PENDENTE_CONFERENCIA') missing = ['ENTRADA', 'SAIDA']
      else if (status === 'REGISTRO_INCOMPLETO') missing = hasEntry ? ['SAIDA'] : ['ENTRADA']
      else if (status === PENDENTE_AJUSTE_FERIADO) missing = hasEntry && hasExit ? [] : [hasEntry ? 'SAIDA' : 'ENTRADA']
      return { dateString, status, missing }
    }).filter(Boolean).filter((p) => p.status === 'PENDENTE_CONFERENCIA' || p.status === 'REGISTRO_INCOMPLETO' || p.status === PENDENTE_AJUSTE_FERIADO)
    return { id: motoboy.id, nome: motoboy.nome, pendencias }
  }).filter((m) => m.pendencias.length > 0)

  // Registros da tabela: data, tipo e motoboy escolhidos, na ordem selecionada.
  // O timeRecords completo segue servindo ao painel de pendências (todos os dias do mês).
  const porData = (a, b) => new Date(a.registro_time) - new Date(b.registro_time)
  const filteredRecords = timeRecords.filter((record) => (
    getLocalDateStr(record.registro_time) === dataFiltro
    && (tipoFiltro === 'todos' || record.tipo_registro === tipoFiltro)
    && (motoboyFiltro === 'todos' || String(record.motoboy_id) === motoboyFiltro)
  )).sort((a, b) => {
    if (ordenacao === 'data-asc') return porData(a, b)
    if (ordenacao === 'tipo') return getTipoLabel(a.tipo_registro).localeCompare(getTipoLabel(b.tipo_registro)) || porData(a, b)
    return porData(b, a)
  })

  // Grade A–B: usa o mesmo timeRecords (mês carregado) e as mesmas pendências do painel,
  // filtrados pelo intervalo. Não consulta o banco.
  const gradeMes = dataFiltro.slice(0, 7)
  const gradeDatasValidas = Boolean(gradeInicio && gradeFim) && gradeInicio <= gradeFim
  const gradeNoMesCarregado = gradeInicio.startsWith(gradeMes) && gradeFim.startsWith(gradeMes)
  const gradeAtiva = gradeDatasValidas && gradeNoMesCarregado
  const dentroDoPeriodo = (dateString) => dateString >= gradeInicio && dateString <= gradeFim
  const gradeRegistros = gradeAtiva
    ? timeRecords.filter((r) => dentroDoPeriodo(getLocalDateStr(r.registro_time))).sort(porData)
    : []
  const gradePendencias = gradeAtiva
    ? pendenciesByMotoboy
      .map(({ id, nome, pendencias }) => ({
        id,
        nome,
        pendencias: pendencias
          .filter((p) => dentroDoPeriodo(p.dateString))
          .sort((a, b) => a.dateString.localeCompare(b.dateString))
      }))
      .filter((m) => m.pendencias.length > 0)
    : []
  const totalGradePendencias = gradePendencias.reduce((soma, m) => soma + m.pendencias.length, 0)
  const formatMesBR = (yyyyMm) => {
    const [y, m] = yyyyMm.split('-')
    return `${m}/${y}`
  }

  const gradeColumns = [
    { header: 'Data', render: (row) => formatDateBR(getLocalDateStr(row.registro_time)) },
    { header: 'Hora', render: (row) => formatTimeBR(row.registro_time) },
    { header: 'Motoboy', render: (row) => <strong style={{ color: 'var(--color-text-main)' }}>{row.motoboys?.nome}</strong> },
    { header: 'Tipo', render: (row) => <span className={`mtb-badge mtb-badge--${row.tipo_registro}`}>{getTipoLabel(row.tipo_registro)}</span> },
    { header: 'Registrado por', render: (row) => <span style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>{row.users?.nome}</span> }
  ]

  const handleOpenDateOptions = (motoboy, dateString, missingTypes, status) => {
    setPendingMotoboy(motoboy)
    setPendingDate(dateString)
    setPendingMissingTypes(missingTypes)
    setPendingStatus(status)
    setPendingMissing(null)
    setAdjustmentTime('')
    setAdjustmentJustificativa('')
    setPendingView('options')
    setShowPendingModal(true)
  }

  const handleSaveJustificativa = async () => {
    // Validação de apoio à tela (attendance.js); não substitui regra no servidor.
    const check = canJustify({
      motoboyId: pendingMotoboy.id,
      date: pendingDate,
      tipo: justificativaTipo,
      records: timeRecords,
      isAdmin
    })
    if (!check.ok) return showError(check.reason, 'Justificativa não permitida')
    // Registra a situacao como ausencia/excecao para aquele dia (inicio = fim = data).
    const ok = await registrarAusencia({
      motoboyId: pendingMotoboy.id,
      tipoRegistro: justificativaTipo,
      dataInicio: pendingDate,
      dataFim: pendingDate
    })
    if (!ok) return
    setJustificativaTipo('FOLGA')
    setPendingView('list')
  }

  const handleMarkHoliday = async () => {
    // Validação de apoio à tela (attendance.js); a gravação usa salvarObservacao, como as demais marcações.
    const holiday = feriados.find((item) => item.data === pendingDate)
    const holidayForMotoboy = holiday
      ? { ...holiday, motoboyId: pendingMotoboy.id, works: holiday.works(pendingMotoboy.id) }
      : null
    const check = canMarkHoliday({ motoboyId: pendingMotoboy.id, date: pendingDate, records: timeRecords, holiday: holidayForMotoboy })
    if (!check.ok) return showError(check.reason, 'Marcação não permitida')
    const primeiroPonto = timeRecords
      .filter((r) => r.motoboy_id === pendingMotoboy.id
        && getLocalDateStr(r.registro_time) === pendingDate
        && (r.tipo_registro === 'ENTRADA' || r.tipo_registro === 'SAIDA'))
      .sort(porData)[0]
    if (!primeiroPonto) return showError('Não há ponto neste dia para marcar como feriado.')
    const ok = await salvarObservacao(primeiroPonto.id, buildHolidayMark(primeiroPonto.observacoes))
    if (!ok) return
    setPendingView('list')
  }

  const handleSaveAdjustment = async () => {
    if (!adjustmentTime) return showError('Informe a data/hora do ajuste.')
    const ok = await registrarHorarioManual({
      motoboy_id: pendingMotoboy.id,
      tipo_registro: pendingMissing,
      registro_time: new Date(`${adjustmentTime}:00`).toISOString()
    })
    if (ok) {
      setAdjustmentTime('')
      setPendingView('list')
    }
  }

  const columns = [
    { header: 'Data/Hora', render: (row) => new Date(row.registro_time).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) },
    { header: 'Motoboy', render: (row) => <strong style={{ color: 'var(--color-text-main)' }}>{row.motoboys?.nome}</strong> },
    { header: 'Tipo', render: (row) => <span className={`mtb-badge mtb-badge--${row.tipo_registro}`}>{getTipoLabel(row.tipo_registro)}</span> },
    { header: 'Obs', render: (row) => (
        isAdmin ? (
        <button onClick={() => handleOpenObs(row)} style={{ background: 'none', border: 'none', color: row.observacoes ? '#2563eb' : '#94a3b8', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }} title={row.observacoes || 'Adicionar observacao'}>
          <MessageSquare size={16} />
          {row.observacoes && <span style={{ fontSize: '0.75rem', maxWidth: '80px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'inline-block' }}>{row.observacoes}</span>}
        </button>
        ) : <span>{row.observacoes || '—'}</span>
      )
    },
    { header: 'Registrado por', render: (row) => <span style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>{row.users?.nome}</span> },
    { header: 'Ações', render: (row) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {isAdmin && ['ENTRADA', 'SAIDA'].includes(row.tipo_registro) && (
            <button onClick={() => handleEditManualTime(row)} style={{ background: 'none', border: 'none', color: '#d97706', cursor: 'pointer' }} title="Editar registro">
              Editar
            </button>
          )}
          {isAdmin && <button onClick={() => excluirPonto(row.id)} style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer' }} title="Excluir Registro">
            <Trash2 size={18} />
          </button>}
        </div>
      )
    }
  ]

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '24px' }}>
      <Card title="Relógio de Ponto Manual" icon={Clock}>
        <div style={{ display: 'flex', gap: '16px', alignItems: 'end', flexWrap: 'wrap', backgroundColor: '#f8fafc', padding: '16px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
          <div style={{ flex: 1, minWidth: '200px' }}>
            <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--color-text-main)', display: 'block', marginBottom: '8px' }}>Selecione o Motoboy</label>
            <select className="input-field" value={selectedMotoboy} onChange={(e) => setSelectedMotoboy(e.target.value)} style={{ width: '100%' }}>
              <option value="">Selecione...</option>
              {motoboys.map(m => <option key={m.id} value={m.id}>{m.nome}</option>)}
            </select>
          </div>
          <div style={{ display: 'flex', gap: '12px' }}>
            <Button onClick={() => handleRegistrar('ENTRADA')} isLoading={isActionLoading} icon={ArrowRightCircle} style={{ backgroundColor: '#16a34a', border: 'none' }}>Registrar Entrada</Button>
            <Button onClick={() => handleRegistrar('SAIDA')} isLoading={isActionLoading} icon={ArrowLeftCircle} style={{ backgroundColor: '#dc2626', border: 'none' }}>Registrar Saída</Button>
          </div>
        </div>

        <div style={{ marginTop: '20px', padding: '16px', border: '1px solid #dbeafe', borderRadius: '10px', backgroundColor: '#eff6ff' }}>
          <h4 style={{ margin: '0 0 12px', fontSize: '1rem', fontWeight: 'bold', color: '#1d4ed8' }}>Inserir Horario Manual</h4>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', alignItems: 'end' }}>
            <div>
              <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '6px' }}>Tipo</label>
              <select className="input-field" value={manualForm.tipo_registro} onChange={(e) => setManualForm({ ...manualForm, tipo_registro: e.target.value })} style={{ width: '100%' }}>
                <option value="ENTRADA">Entrada</option>
                <option value="SAIDA">Saída</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '6px' }}>Data/Hora</label>
              <input type="datetime-local" className="input-field" value={manualForm.registro_time} onChange={(e) => setManualForm({ ...manualForm, registro_time: e.target.value })} style={{ width: '100%' }} />
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <Button onClick={handleSaveManualTime} isLoading={isActionLoading} style={{ backgroundColor: '#2563eb', border: 'none' }}>
                {editingManualId ? 'Salvar edição' : 'Salvar horário'}
              </Button>
              {editingManualId && (
                <Button onClick={resetManualForm} variant="secondary">Cancelar</Button>
              )}
            </div>
          </div>
        </div>
      </Card>

      <Card title="Exceção de escala" icon={ArrowLeftRight}>
        <div role="status" style={{ padding: '14px 16px', border: '1px solid #fcd34d', borderRadius: '10px', backgroundColor: '#fffbeb', color: '#92400e' }}>
          O registro de troca reversível ficará disponível após a estrutura de persistência da fase 2. Nenhuma batida será movida ou alterada por esta tela.
        </div>
      </Card>

      <Card title="Exceções, ausências e folgas" icon={CheckSquare}>
          <div style={{ display: 'grid', gap: '16px' }}>
            <div style={{ padding: '14px', border: '1px solid #dbeafe', borderRadius: '10px', backgroundColor: '#eff6ff' }}>
              <h4 style={{ margin: '0 0 12px', fontSize: '1rem', fontWeight: 'bold', color: '#1d4ed8' }}>Selecionar Motoboys para Ausencia</h4>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
                {motoboys.map(m => (
                  <label key={m.id} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', border: '1px solid #e2e8f0', borderRadius: '8px', cursor: 'pointer', backgroundColor: selectedMotoboyIds.includes(m.id) ? '#dbeafe' : '#fff', fontSize: '0.9rem' }}>
                    <input type="checkbox" checked={selectedMotoboyIds.includes(m.id)} onChange={() => toggleMotoboySelection(m.id)} />
                    {m.nome}
                  </label>
                ))}
              </div>

              <h4 style={{ margin: '0 0 12px', fontSize: '1rem', fontWeight: 'bold', color: '#1d4ed8' }}>Registrar Ausencia</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', alignItems: 'end' }}>
                <div>
                  <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '6px' }}>Data inicial</label>
                  <input type="date" className="input-field" value={absenceForm.dataInicio} onChange={(e) => setAbsenceForm({ ...absenceForm, dataInicio: e.target.value })} style={{ width: '100%' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '6px' }}>Data final</label>
                  <input type="date" className="input-field" value={absenceForm.dataFim} onChange={(e) => setAbsenceForm({ ...absenceForm, dataFim: e.target.value })} style={{ width: '100%' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '6px' }}>Situação</label>
                  <select className="input-field" value={absenceForm.tipoRegistro} onChange={(e) => setAbsenceForm({ ...absenceForm, tipoRegistro: e.target.value })} style={{ width: '100%' }}>
                    <option value="FOLGA">Folga</option>
                    {isAdmin && <option value="FALTA">Confirmar Falta</option>}
                    <option value="ATESTADO">Atestado</option>
                    <option value="FOLGA_FERIADO">Folga Feriado</option>
                    <option value="FERIAS">Férias</option>
                  </select>
                </div>
                <div>
                  <Button onClick={() => handleSaveAbsence(absenceForm.tipoRegistro)} isLoading={isActionLoading} style={{ backgroundColor: '#2563eb', border: 'none' }}>
                    {selectedMotoboyIds.length > 0 ? `Salvar para ${selectedMotoboyIds.length} motoboys` : 'Salvar situacao'}
                  </Button>
                </div>
              </div>
              {selectedMotoboyIds.length > 0 && (
                <p style={{ margin: '8px 0 0', fontSize: '0.85rem', color: '#1d4ed8' }}>
                  {selectedMotoboyIds.length} motoboys selecionados. A ausencia sera registrada para todos no periodo informado.
                </p>
              )}
            </div>
          </div>
      </Card>

      <Card title="Registros de Ponto do Dia" icon={Calendar}>
        {pendenciesByMotoboy.length > 0 && (
          <div role="status" aria-live="polite" style={{ marginBottom: '14px', padding: '12px 14px', background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: '8px', color: '#92400e' }}>
            <strong>Conferência necessária</strong>
            <ul style={{ margin: '8px 0 0', paddingLeft: '20px' }}>
              {pendenciesByMotoboy.map(({ id, nome, pendencias }) => (
                <li key={id}>{nome}: {pendencias.length === 1 ? '1 dia pendente' : `${pendencias.length} dias pendentes`}</li>
              ))}
            </ul>
            <Button onClick={() => setShowPendingModal(true)} style={{ backgroundColor: '#d97706', border: 'none', marginTop: '10px', alignSelf: 'flex-start' }}>
              Ajustar pendências
            </Button>
          </div>
        )}
        {feriadosErro && (
          <p className="mtb-aviso" role="status">Não foi possível carregar os feriados. Pendências em feriado podem não seguir a regra de feriado.</p>
        )}
        <div className="mtb-modo" role="group" aria-label="Modo de visualização">
          <button type="button" className="mtb-chip" aria-pressed={modoVisao === 'dia'} onClick={() => setModoVisao('dia')}>Por dia</button>
          <button type="button" className="mtb-chip" aria-pressed={modoVisao === 'grade'} onClick={() => setModoVisao('grade')}>Grade entre datas</button>
        </div>

        {modoVisao === 'dia' && (<>
        <div className="mtb-toolbar">
          <div className="mtb-chips" role="group" aria-label="Atalhos de data">
            {[['Hoje', getTodayStr()], ['Ontem', getYesterdayStr()], ['Início da semana', getWeekStartStr()], ['Início do mês', getMonthStartStr()]].map(([label, value]) => (
              <button key={label} type="button" className="mtb-chip" aria-pressed={dataFiltro === value} onClick={() => setDataFiltro(value)}>{label}</button>
            ))}
          </div>
          <label className="mtb-field">
            <span>Data (Enter para aplicar)</span>
            <DateFilterInput value={dataFiltro} onCommit={setDataFiltro} />
          </label>
          <label className="mtb-field">
            <span>Motoboy</span>
            <select className="input-field" value={motoboyFiltro} onChange={(e) => setMotoboyFiltro(e.target.value)}>
              <option value="todos">Todos os motoboys</option>
              {motoboys.map(m => <option key={m.id} value={m.id}>{m.nome}</option>)}
            </select>
          </label>
          <label className="mtb-field">
            <span>Tipo</span>
            <select className="input-field" value={tipoFiltro} onChange={(e) => setTipoFiltro(e.target.value)}>
              <option value="todos">Todos os tipos</option>
              <option value="ENTRADA">Entrada</option>
              <option value="SAIDA">Saída</option>
              <option value="FOLGA">Folga</option>
              <option value="FERIAS">Férias</option>
              <option value="ATESTADO">Atestado</option>
              <option value="FALTA">Falta</option>
              <option value="TROCA_DE_ESCALA">Troca de escala</option>
              <option value="FOLGA_FERIADO">Folga Feriado</option>
            </select>
          </label>
          <label className="mtb-field">
            <span>Ordenar por</span>
            <select className="input-field" value={ordenacao} onChange={(e) => setOrdenacao(e.target.value)}>
              <option value="data-desc">Data/hora: mais recente</option>
              <option value="data-asc">Data/hora: mais antiga</option>
              <option value="tipo">Tipo</option>
            </select>
          </label>
        </div>
        <p className="mtb-count" aria-live="polite">{filteredRecords.length} registro(s)</p>
        <div style={{ overflowX: 'auto' }}>
          <Table columns={columns} data={filteredRecords} emptyMessage="Nenhum registro para os filtros escolhidos." />
        </div>
        </>)}

        {modoVisao === 'grade' && (<>
          <div className="mtb-toolbar">
            <label className="mtb-field">
              <span>De (dia A)</span>
              <input type="date" className="input-field" value={gradeInicio} onChange={(e) => setGradeInicio(e.target.value)} />
            </label>
            <label className="mtb-field">
              <span>Até (dia B)</span>
              <input type="date" className="input-field" value={gradeFim} onChange={(e) => setGradeFim(e.target.value)} />
            </label>
          </div>

          {!gradeDatasValidas && (
            <p className="mtb-aviso" role="status">Informe as duas datas. A data inicial não pode ser depois da final.</p>
          )}
          {gradeDatasValidas && !gradeNoMesCarregado && (
            <p className="mtb-aviso" role="status">
              A grade usa os dados do mês {formatMesBR(gradeMes)} carregados na tela. Escolha datas desse mês; para ver outro mês, use a visão "Por dia" e selecione uma data dele.
            </p>
          )}

          {gradeAtiva && (
            <>
              <div className="mtb-grade-pendencias" role="region" aria-label="Ajustes pendentes do período">
                <strong>Ajustes pendentes no período: {totalGradePendencias}</strong>
                {gradePendencias.length === 0 && (
                  <p style={{ margin: 0, fontSize: '0.85rem', color: '#166534' }}>
                    Nenhuma pendência entre {formatDateBR(gradeInicio)} e {formatDateBR(gradeFim)}.
                  </p>
                )}
                {gradePendencias.map(({ id, nome, pendencias }) => (
                  <div key={id} className="mtb-pendencia-linha">
                    <span>{nome}</span>
                    {pendencias.map((p) => (
                      <button
                        key={p.dateString}
                        type="button"
                        className="mtb-pendencia-btn"
                        onClick={() => handleOpenDateOptions({ id, nome }, p.dateString, p.missing, p.status)}
                      >
                        {formatDateBR(p.dateString)} — {rotuloPendencia(p.status)}
                      </button>
                    ))}
                  </div>
                ))}
              </div>

              <p className="mtb-count" aria-live="polite">
                {gradeRegistros.length} registro(s) de {formatDateBR(gradeInicio)} a {formatDateBR(gradeFim)}
              </p>
              <div style={{ overflowX: 'auto' }}>
                <Table columns={gradeColumns} data={gradeRegistros} emptyMessage="Nenhum registro no período." />
              </div>
            </>
          )}
        </>)}
      </Card>

      {showPendingModal && (
        <div className="mtb-overlay">
          <div className="mtb-dialog" role="dialog" aria-modal="true">
            {pendingView === 'list' && (
              <>
                <h3 style={{ margin: '0 0 16px', fontSize: '1.1rem', fontWeight: 'bold' }}>Inconsistências Pendentes</h3>
                <p style={{ marginBottom: '16px', fontSize: '0.9rem', color: '#475569' }}>
                  Ao lado de cada motoboy há um botão com cada data que precisa de ajuste. Clique na data para justificar ou inserir o ajuste de horário.
                </p>
                {pendenciesByMotoboy.length === 0 && <p role="status" style={{ marginBottom: '12px', color: '#166534', fontWeight: 600 }}>Todas as pendências foram resolvidas.</p>}
                <div style={{ maxHeight: '340px', overflowY: 'auto', marginBottom: '16px', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                  {pendenciesByMotoboy.map(({ id, nome, pendencias }) => (
                    <div key={id} style={{ padding: '10px 14px', borderBottom: '1px solid #f1f5f9' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                        <span style={{ fontWeight: '600' }}>{nome}</span>
                        <span className="mtb-badge mtb-badge--pendente">{pendencias.length === 1 ? '1 dia' : `${pendencias.length} dias`}</span>
                      </div>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {[...pendencias].sort((a, b) => a.dateString.localeCompare(b.dateString)).map((p) => {
                          const label = rotuloPendencia(p.status)
                          return (
                            <button
                              key={p.dateString}
                              onClick={() => handleOpenDateOptions({ id, nome }, p.dateString, p.missing, p.status)}
                              style={{ padding: '6px 10px', fontSize: '0.8rem', border: '1px solid #d97706', borderRadius: '6px', background: '#fffbeb', color: '#92400e', cursor: 'pointer' }}
                            >
                              {formatDateBR(p.dateString)} — {label}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
                <Button onClick={() => setShowPendingModal(false)} variant="secondary" style={{ width: '100%' }}>
                  Fechar
                </Button>
              </>
            )}

            {pendingView === 'options' && pendingMotoboy && (
              <>
                <button onClick={() => setPendingView('list')} style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', marginBottom: '12px', display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.9rem' }}>
                  ← Voltar
                </button>
                <h3 style={{ margin: '0 0 8px', fontSize: '1.1rem', fontWeight: 'bold' }}>{pendingMotoboy.nome}</h3>
                <p style={{ marginBottom: '12px', fontSize: '0.9rem', color: '#475569' }}>{formatDateBR(pendingDate)} — selecione como deseja resolver esta pendência.</p>
                <div style={{ marginBottom: '16px', padding: '10px 14px', border: '1px solid #e2e8f0', borderRadius: '8px', background: '#f8fafc' }}>
                  <p style={{ margin: '0 0 8px', fontSize: '0.85rem', fontWeight: 'bold', color: '#475569' }}>Marcações do dia</p>
                  <div style={{ display: 'flex', gap: '16px' }}>
                    <div>
                      <span style={{ display: 'block', fontSize: '0.8rem', color: '#64748b', marginBottom: '2px' }}>Entrada</span>
                      <span style={{ fontWeight: '600' }}>{(getDayMarks(pendingMotoboy.id, pendingDate).entrada || 'Não registrada')}</span>
                    </div>
                    <div>
                      <span style={{ display: 'block', fontSize: '0.8rem', color: '#64748b', marginBottom: '2px' }}>Saída</span>
                      <span style={{ fontWeight: '600' }}>{(getDayMarks(pendingMotoboy.id, pendingDate).saida || 'Não registrada')}</span>
                    </div>
                  </div>
                </div>
                {pendingStatus === PENDENTE_AJUSTE_FERIADO && (
                  <p style={{ marginBottom: '12px', fontSize: '0.85rem', color: '#92400e' }}>
                    Feriado sem escala: as horas já contam como escalado (08:00–20:00). Marcar o feriado encerra a pendência.
                  </p>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px' }}>
                  <button onClick={() => setPendingView('justify')} style={{ width: '100%', padding: '10px 14px', border: '1px solid #e2e8f0', borderRadius: '8px', background: '#fff', color: '#475569', cursor: 'pointer', fontSize: '0.9rem', textAlign: 'left' }}>
                    📝 Justificar
                  </button>
                  {isAdmin && pendingStatus === PENDENTE_AJUSTE_FERIADO && (
                    <button onClick={handleMarkHoliday} disabled={isActionLoading} style={{ width: '100%', padding: '10px 14px', border: '1px solid #16a34a', borderRadius: '8px', background: '#f0fdf4', color: '#166534', cursor: 'pointer', fontSize: '0.9rem', textAlign: 'left' }}>
                      🎉 Marcar que houve feriado
                    </button>
                  )}
                  {pendingMissingTypes.length > 0 && (
                    <button onClick={() => setPendingView('adjustTimes')} style={{ width: '100%', padding: '10px 14px', border: '1px solid #2563eb', borderRadius: '8px', background: '#eff6ff', color: '#2563eb', cursor: 'pointer', fontSize: '0.9rem', textAlign: 'left' }}>
                      ⏰ Inserir ajuste de horário
                    </button>
                  )}
                </div>
                <Button onClick={() => setPendingView('list')} variant="secondary" style={{ width: '100%' }}>
                  Fechar
                </Button>
              </>
            )}

            {pendingView === 'justify' && pendingMotoboy && (
              <>
                <button onClick={() => setPendingView('options')} style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', marginBottom: '12px', display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.9rem' }}>
                  ← Voltar
                </button>
                <h3 style={{ margin: '0 0 8px', fontSize: '1.1rem', fontWeight: 'bold' }}>Justificar — {pendingMotoboy.nome}</h3>
                <p style={{ marginBottom: '12px', fontSize: '0.9rem', color: '#475569' }}>{formatDateBR(pendingDate)} — selecione a situação.</p>
                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '6px' }}>Situação</label>
                  <select className="input-field" value={justificativaTipo} onChange={(e) => setJustificativaTipo(e.target.value)} style={{ width: '100%' }}>
                    <option value="FOLGA">Folga</option>
                    {isAdmin && <option value="FALTA">Confirmar Falta</option>}
                    <option value="ATESTADO">Atestado</option>
                    <option value="FOLGA_FERIADO">Folga Feriado</option>
                    <option value="FERIAS">Férias</option>
                  </select>
                </div>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <Button onClick={() => setPendingView('options')} variant="secondary">Cancelar</Button>
                  <Button onClick={handleSaveJustificativa} isLoading={isActionLoading} style={{ backgroundColor: '#2563eb', border: 'none' }}>Salvar justificativa</Button>
                </div>
              </>
            )}

            {pendingView === 'adjustTimes' && pendingMotoboy && (
              <>
                <button onClick={() => setPendingView('options')} style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', marginBottom: '12px', display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.9rem' }}>
                  ← Voltar
                </button>
                <h3 style={{ margin: '0 0 8px', fontSize: '1.1rem', fontWeight: 'bold' }}>Ajuste de horário — {pendingMotoboy.nome}</h3>
                <p style={{ marginBottom: '16px', fontSize: '0.9rem', color: '#475569' }}>{formatDateBR(pendingDate)} — horários faltantes:</p>
                <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
                  {pendingMissingTypes.map((tipo) => (
                    <button
                      key={tipo}
                      onClick={() => { setPendingMissing(tipo); setAdjustmentTime(`${pendingDate}T${getLocalDateTimeValue().slice(11)}`); setPendingView('adjust') }}
                      style={{ flex: 1, padding: '10px 14px', border: '1px solid #2563eb', borderRadius: '8px', background: '#eff6ff', color: '#2563eb', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 'bold' }}
                    >
                      {tipo === 'ENTRADA' ? 'Entrada' : 'Saída'}
                    </button>
                  ))}
                </div>
                <Button onClick={() => setPendingView('options')} variant="secondary" style={{ width: '100%' }}>
                  Voltar
                </Button>
              </>
            )}

            {pendingView === 'adjust' && pendingMotoboy && pendingMissing && (
              <>
                <button onClick={() => setPendingView('adjustTimes')} style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', marginBottom: '12px', display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.9rem' }}>
                  ← Voltar
                </button>
                <h3 style={{ margin: '0 0 8px', fontSize: '1.1rem', fontWeight: 'bold' }}>Ajustar {pendingMissing === 'ENTRADA' ? 'Entrada' : 'Saída'} — {pendingMotoboy.nome}</h3>
                <p style={{ marginBottom: '16px', fontSize: '0.9rem', color: '#475569' }}>{formatDateBR(pendingDate)}</p>
                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontWeight: 'bold', marginBottom: '6px' }}>Data e hora do ajuste</label>
                  <input type="datetime-local" className="input-field" value={adjustmentTime} onChange={(e) => setAdjustmentTime(e.target.value)} style={{ width: '100%' }} />
                </div>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <Button onClick={() => setPendingView('adjustTimes')} variant="secondary">Cancelar</Button>
                  <Button onClick={handleSaveAdjustment} isLoading={isActionLoading} style={{ backgroundColor: '#2563eb', border: 'none' }}>Salvar ajuste</Button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {obsModal.open && (
        <div className="mtb-overlay">
          <div className="mtb-dialog" role="dialog" aria-modal="true">
            <h3 style={{ margin: '0 0 16px', fontSize: '1.1rem', fontWeight: 'bold' }}>Observação do Registro</h3>
            <textarea
              className="input-field"
              value={obsModal.value}
              onChange={(e) => setObsModal({ ...obsModal, value: e.target.value })}
              placeholder="Digite sua observacao..."
              rows={4}
              style={{ width: '100%', resize: 'vertical' }}
            />
            {obsModal.hasHoliday && (
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '12px', fontSize: '0.9rem' }}>
                <input type="checkbox" checked={obsModal.removeHoliday} onChange={(e) => setObsModal({ ...obsModal, removeHoliday: e.target.checked })} />
                Desmarcar feriado deste dia (volta a ser pendente de ajuste)
              </label>
            )}
            <div style={{ display: 'flex', gap: '10px', marginTop: '16px', justifyContent: 'flex-end' }}>
              <Button onClick={() => setObsModal({ open: false, recordId: null, value: '' })} variant="secondary">Cancelar</Button>
              <Button onClick={handleSaveObs} isLoading={isActionLoading} style={{ backgroundColor: '#2563eb', border: 'none' }}>Salvar</Button>
            </div>
          </div>
        </div>
      )}
      <ErrorDialog error={errorDialog} onClose={() => setErrorDialog(null)} />
    </div>
  )
}
