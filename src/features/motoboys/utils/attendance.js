const SPECIAL_STATUSES = ['FERIAS', 'ATESTADO', 'FOLGA', 'TROCA_DE_ESCALA', 'FOLGA_FERIADO', 'FALTA']
export const ATTENDANCE_TOLERANCE_MINUTES = 5

export const FERIADO_SCHEDULE = { entrada: 8 * 60, saida: 20 * 60 }

// Dia de feriado sem escala com ponto registrado: horas contam como o escalado,
// mas fica pendente até o usuário marcar que houve feriado.
export const PENDENTE_AJUSTE_FERIADO = 'PENDENTE_AJUSTE_FERIADO'
// Marcação gravada no campo observacoes de um registro de ponto do dia (sem mudar o tipo_registro).
export const MARCACAO_FERIADO = '[FERIADO]'

const getDefaultHolidaySchedule = () => FERIADO_SCHEDULE

const isHolidayUnscheduled = (holiday) => holiday?.status === 'CONFIRMADA' && !holiday.works

export const hasHolidayMark = (records = []) => records.some((record) => String(record.observacoes || '').toUpperCase().includes(MARCACAO_FERIADO))

// Texto de observacoes com a marcação FERIADO acrescentada, preservando o texto existente.
export const buildHolidayMark = (observacoes) => [String(observacoes || '').trim(), MARCACAO_FERIADO].filter(Boolean).join(' ')

// Texto de observacoes sem a marcação FERIADO (reversão). Retorna null se ficar vazio.
export const removeHolidayMark = (observacoes) => String(observacoes || '').replace(/\[FERIADO\]/gi, '').trim() || null

export const getLocalDateStr = (isoString) => {
  const date = new Date(isoString)
  const tzOffset = date.getTimezoneOffset() * 60000
  return new Date(date.getTime() - tzOffset).toISOString().split('T')[0]
}

const parseRange = (value) => {
  if (!value) return null
  const match = String(value).replace(/\s+/g, ' ').trim().match(/(\d{1,2}:\d{2})\s*(?:às|as|-|–|—)\s*(\d{1,2}:\d{2})/i)
  if (!match) return null
  const toMinutes = (time) => {
    const [hours, minutes] = time.split(':').map(Number)
    return hours * 60 + minutes
  }
  return { entrada: toMinutes(match[1]), saida: toMinutes(match[2]) }
}

const parseSchedule = (value) => {
  const result = { semana: null, sabado: null, domingo: null }
  if (!value) return result

  String(value).split('|').map((part) => part.trim()).filter(Boolean).forEach((part) => {
    const lower = part.toLowerCase()
    if (lower.includes('segunda') || lower.includes('seg')) {
      result.semana = part.replace(/^(segunda a sexta|segundas? a sextas?|seg-sex|semana)\s*:\s*/i, '').trim()
    } else if (lower.includes('sábado') || lower.includes('sabado') || lower.includes('sab')) {
      result.sabado = part.replace(/^(sábado|sabado|sab)\s*:\s*/i, '').trim()
    } else if (lower.includes('domingo') || lower.includes('dom')) {
      result.domingo = part.replace(/^(domingo|dom)\s*:\s*/i, '').trim()
    } else if (!result.semana) {
      result.semana = part
    }
  })

  return result
}

export const getScheduleForDate = (dateString, storedSchedule, holiday) => {
  if (holiday?.status === 'CONFIRMADA') {
    // Feriado: a drogaria funciona 08:00–20:00. Não usa a escala normal do motoboy
    // nem horários vindos da integração, que podem não refletir o expediente do feriado.
    if (!holiday.works) return null
    return getDefaultHolidaySchedule()
  }

  const day = new Date(`${dateString}T00:00:00`).getDay()
  const schedule = parseSchedule(storedSchedule)
  if (day === 0 && schedule.domingo) return parseRange(schedule.domingo)
  if (day === 6 && schedule.sabado) return parseRange(schedule.sabado)
  if (day === 0 || day === 6) return null
  return schedule.semana ? parseRange(schedule.semana) : null
}

export const getDayStatus = (records, dateString, schedule, holiday) => {
  const explicitStatus = [...SPECIAL_STATUSES]
    .map((status) => records.find((record) => record.tipo_registro === status))
    .find(Boolean)
  if (explicitStatus) return explicitStatus.tipo_registro
  const hasEntry = records.some((record) => record.tipo_registro === 'ENTRADA')
  const hasExit = records.some((record) => record.tipo_registro === 'SAIDA')
  // Feriado confirmado sem escala e sem ponto: folga (ATESTADO e FÉRIAS já foram tratados acima).
  if (isHolidayUnscheduled(holiday) && !hasEntry && !hasExit) return 'FOLGA'
  // Feriado sem escala com ponto: pendente de ajuste até ser marcado como FERIADO.
  if (isHolidayUnscheduled(holiday) && (hasEntry || hasExit) && !hasHolidayMark(records)) return PENDENTE_AJUSTE_FERIADO
  if (hasEntry !== hasExit) return 'REGISTRO_INCOMPLETO'
  if (hasEntry && hasExit) return null

  // Fim de semana sem nenhuma marcação é folga, mesmo que haja escala
  // cadastrada para sábado/domingo (ex.: plantão eventual não cumprido).
  const weekday = new Date(`${dateString}T00:00:00`).getDay()
  if (weekday === 0 || weekday === 6) return 'FOLGA'

  // Dia de semana escalado sem ponto aguarda conferência; sem escala, não há pendência.
  return schedule ? 'PENDENTE_CONFERENCIA' : 'SEM_ESCALA'
}

const ABSENCE_TYPES = ['FOLGA', 'FALTA', 'ATESTADO', 'FERIAS', 'FOLGA_FERIADO']

// Valida se um dia pode receber a justificativa. Não grava nada.
export const canJustify = ({ motoboyId, date, tipo, records = [], isAdmin = false }) => {
  const deny = (reason) => ({ ok: false, reason })

  if (!motoboyId) return deny('Selecione o motoboy.')
  const parsed = new Date(`${date}T00:00:00`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || Number.isNaN(parsed.getTime()) || getLocalDateStr(parsed) !== date) {
    return deny('Informe uma data válida.')
  }
  if (!SPECIAL_STATUSES.includes(tipo)) return deny('Selecione uma situação válida.')
  if (tipo === 'FALTA' && !isAdmin) return deny('Somente ADMIN pode registrar falta.')
  if (date > getLocalDateStr(new Date())) return deny('Não é possível justificar uma data futura.')

  const dayRecords = records.filter((record) => record.motoboy_id === motoboyId
    && getLocalDateStr(record.registro_time) === date)
  const hasType = (type) => dayRecords.some((record) => record.tipo_registro === type)
  const isAbsence = ABSENCE_TYPES.includes(tipo)

  if (isAbsence && hasType('ENTRADA') && hasType('SAIDA')) {
    return deny('Este dia já tem entrada e saída registradas e não pode ser justificado como ausência.')
  }

  // Um dia aceita uma única ausência; a troca de escala só não pode se repetir.
  const duplicated = (isAbsence ? ABSENCE_TYPES : [tipo]).find(hasType)
  if (duplicated) {
    return deny(`Este dia já possui a justificativa "${getAttendanceStatusLabel(duplicated)}".`)
  }

  return { ok: true, reason: null }
}

// Valida se um dia pode receber a marcação FERIADO (feriado sem escala com ponto). Não grava nada.
export const canMarkHoliday = ({ motoboyId, date, records = [], holiday }) => {
  const deny = (reason) => ({ ok: false, reason })

  if (!motoboyId) return deny('Selecione o motoboy.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || getLocalDateStr(new Date(`${date}T00:00:00`)) !== date) {
    return deny('Informe uma data válida.')
  }
  if (!isHolidayUnscheduled(holiday)) return deny('Esta data não é feriado sem escala.')
  if (date > getLocalDateStr(new Date())) return deny('Não é possível marcar uma data futura.')

  const dayRecords = records.filter((record) => record.motoboy_id === motoboyId
    && getLocalDateStr(record.registro_time) === date)
  const hasPunch = dayRecords.some((record) => record.tipo_registro === 'ENTRADA' || record.tipo_registro === 'SAIDA')
  if (!hasPunch) return deny('Não há ponto neste dia para marcar como feriado.')
  if (hasHolidayMark(dayRecords)) return deny('Este dia já está marcado como feriado.')
  const special = dayRecords.find((record) => SPECIAL_STATUSES.includes(record.tipo_registro))
  if (special) return deny(`Este dia já possui a situação "${getAttendanceStatusLabel(special.tipo_registro)}".`)

  return { ok: true, reason: null }
}

export const calculateDay = ({ dateString, records, storedSchedule, holiday }) => {
  const baseSchedule = getScheduleForDate(dateString, storedSchedule, holiday)
  const status = getDayStatus(records, dateString, baseSchedule, holiday)
  const hasPunch = records.some((record) => record.tipo_registro === 'ENTRADA' || record.tipo_registro === 'SAIDA')
  // Feriado sem escala com ponto: horas contam como o escalado (08:00–20:00), sem situação lançada.
  const holidayWithPunch = isHolidayUnscheduled(holiday) && hasPunch && !SPECIAL_STATUSES.includes(status)
  const schedule = holidayWithPunch ? getDefaultHolidaySchedule() : baseSchedule
  const entries = records.filter((record) => record.tipo_registro === 'ENTRADA').sort((a, b) => new Date(a.registro_time) - new Date(b.registro_time))
  const exits = records.filter((record) => record.tipo_registro === 'SAIDA').sort((a, b) => new Date(a.registro_time) - new Date(b.registro_time))
  const entry = entries[0] ? new Date(entries[0].registro_time) : null
  const exit = exits[exits.length - 1] ? new Date(exits[exits.length - 1].registro_time) : null
  const realEntry = entry ? entry.getHours() * 60 + entry.getMinutes() : null
  const realExit = exit ? exit.getHours() * 60 + exit.getMinutes() : null
  const hoursExpected = schedule ? schedule.saida - schedule.entrada : 0
  // A troca é uma anotação explícita, não altera horas trabalhadas nem saldo.
  const statusAffectsHours = status && status !== 'TROCA_DE_ESCALA' && status !== PENDENTE_AJUSTE_FERIADO
  // Feriado com motoboy escalado: só conta o expediente do feriado (08:00–20:00).
  // Batidas fora desse intervalo são cortadas, sem gerar hora extra.
  const isHolidayShift = holiday?.status === 'CONFIRMADA' && Boolean(schedule)
  const countedEntry = isHolidayShift && realEntry !== null ? Math.max(realEntry, schedule.entrada) : realEntry
  const countedExit = isHolidayShift && realExit !== null ? Math.min(realExit, schedule.saida) : realExit
  const hoursWorked = countedEntry !== null && countedExit !== null && !statusAffectsHours ? Math.max(0, countedExit - countedEntry) : 0
  // Ausências (férias, atestado, folga, folga feriado) não afetam saldo nem
  // horas previstas: exibem apenas a situação visualmente, sem impacto no cálculo.
  const NAO_AFETAM_SALDO = [
    'PENDENTE_CONFERENCIA',
    'REGISTRO_INCOMPLETO',
    'FERIAS',
    'ATESTADO',
    'FOLGA',
    'FOLGA_FERIADO'
  ]
  // Pendente de ajuste de feriado com só entrada ou só saída: saldo nulo, como REGISTRO_INCOMPLETO.
  const incompleteHolidayPunch = status === PENDENTE_AJUSTE_FERIADO && (realEntry === null) !== (realExit === null)
  const balance = NAO_AFETAM_SALDO.includes(status) || incompleteHolidayPunch
    ? null
    : hoursWorked - hoursExpected

  return {
    schedule,
    status,
    realEntry,
    realExit,
    hoursExpected,
    hoursWorked,
    balance,
    // Atrasos de até cinco minutos são tolerados e não entram no total.
    entryDelay: realEntry !== null && schedule
      ? Math.max(0, realEntry - schedule.entrada - ATTENDANCE_TOLERANCE_MINUTES)
      : 0,
    exitDifference: realExit !== null && schedule ? realExit - schedule.saida : 0
  }
}

// Lista as datas YYYY-MM-DD de início a fim (inclusive). Usa UTC para não depender do fuso.
export const listarDatas = (inicio, fim) => {
  const dates = []
  if (!inicio || !fim || inicio > fim) return dates
  const toIso = (value) => value.toISOString().slice(0, 10)
  const cursor = new Date(`${inicio}T00:00:00Z`)
  while (toIso(cursor) <= fim && dates.length < 400) {
    dates.push(toIso(cursor))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return dates
}

// Datas de um mês a partir de qualquer data YYYY-MM-DD dele.
export const getMonthDates = (dateString) => {
  const match = String(dateString || '').match(/^(\d{4})-(\d{2})-\d{2}$/)
  if (!match) return []
  const [, year, month] = match
  const lastDay = new Date(Number(year), Number(month), 0).getDate()
  return listarDatas(`${year}-${month}-01`, `${year}-${month}-${String(lastDay).padStart(2, '0')}`)
}

const PENDENCIA_STATUSES = ['PENDENTE_CONFERENCIA', 'REGISTRO_INCOMPLETO', PENDENTE_AJUSTE_FERIADO]

// Pendências por motoboy no período. Vale a mesma regra do calculateDay usada no relatório:
// considera todas as datas do período (inclusive dias escalados sem nenhum ponto), até hoje.
export const getPendenciasDoPeriodo = ({ motoboys = [], records = [], feriados = [], dates = [], today = getLocalDateStr(new Date()) }) => motoboys.map((motoboy) => {
  const byDate = {}
  records.forEach((record) => {
    if (record.motoboy_id !== motoboy.id) return
    const d = getLocalDateStr(record.registro_time)
    if (!byDate[d]) byDate[d] = []
    byDate[d].push(record)
  })
  const pendencias = dates
    .filter((dateString) => dateString <= today)
    .map((dateString) => {
      const holiday = feriados.find((item) => item.data === dateString)
      const holidayForMotoboy = holiday
        ? { ...holiday, motoboyId: motoboy.id, works: holiday.works(motoboy.id) }
        : null
      const dayRecords = byDate[dateString] || []
      const day = calculateDay({ dateString, records: dayRecords, storedSchedule: motoboy.horario_trabalho, holiday: holidayForMotoboy })
      const status = day.status
      const hasEntry = dayRecords.some((record) => record.tipo_registro === 'ENTRADA')
      const hasExit = dayRecords.some((record) => record.tipo_registro === 'SAIDA')
      let missing = []
      if (status === 'PENDENTE_CONFERENCIA') missing = ['ENTRADA', 'SAIDA']
      else if (status === 'REGISTRO_INCOMPLETO') missing = hasEntry ? ['SAIDA'] : ['ENTRADA']
      else if (status === PENDENTE_AJUSTE_FERIADO) missing = hasEntry && hasExit ? [] : [hasEntry ? 'SAIDA' : 'ENTRADA']
      return { dateString, status, missing }
    })
    .filter((p) => PENDENCIA_STATUSES.includes(p.status))
  return { id: motoboy.id, nome: motoboy.nome, pendencias }
}).filter((m) => m.pendencias.length > 0)

export const getAttendanceStatusLabel = (status) => ({
  FERIAS: 'FÉRIAS',
  ATESTADO: 'ATESTADO',
  FOLGA: 'FOLGA',
  TROCA_DE_ESCALA: 'TROCA DE ESCALA',
  FOLGA_FERIADO: 'FOLGA FERIADO',
  FALTA: 'FALTA',
  PENDENTE_CONFERENCIA: 'PENDENTE DE CONFERÊNCIA',
  PENDENTE_AJUSTE_FERIADO: 'PENDENTE DE AJUSTE (FERIADO)',
  REGISTRO_INCOMPLETO: 'REGISTRO INCOMPLETO',
  SEM_ESCALA: 'SEM ESCALA'
}[status] || status || 'OK')

export const formatMinutesClock = (minutes) => {
  if (minutes == null || Number.isNaN(minutes)) return '-'
  const rounded = Math.round(minutes)
  const sign = rounded < 0 ? '-' : ''
  const absolute = Math.abs(rounded)
  return `${sign}${String(Math.floor(absolute / 60)).padStart(2, '0')}:${String(absolute % 60).padStart(2, '0')}`
}

export const formatMinutes = (minutes) => {
  if (minutes == null || Number.isNaN(minutes)) return '0:00'
  const sign = minutes < 0 ? '-' : ''
  const absolute = Math.abs(minutes)
  return `${sign}${Math.floor(absolute / 60)}:${String(absolute % 60).padStart(2, '0')}`
}
