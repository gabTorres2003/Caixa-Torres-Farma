const SPECIAL_STATUSES = ['FERIAS', 'ATESTADO', 'FOLGA', 'TROCA_DE_ESCALA', 'FOLGA_FERIADO', 'FALTA']
export const ATTENDANCE_TOLERANCE_MINUTES = 5

export const FERIADO_SCHEDULE = { entrada: 8 * 60, saida: 20 * 60 }
// Jornada prevista em feriado: 12 h dentro de 08:00–20:00.
export const FERIADO_PREVISTO_MINUTES = FERIADO_SCHEDULE.saida - FERIADO_SCHEDULE.entrada
// Excedente sobre 12 h até este limite não gera pendência nem hora extra. Limite de ajuste: 30 min.
export const FERIADO_TOLERANCIA_MINUTES = 30

// Dia de feriado com ponto sem escolha do ADMIN (ou com excedente acima da tolerância).
export const PENDENTE_AJUSTE_FERIADO = 'PENDENTE_AJUSTE_FERIADO'

// Escolhas do ADMIN no dia de feriado.
export const FERIADO_OPCAO = { FERIADO: 'FERIADO', EXTRA: 'EXTRA', HORA_NORMAL: 'HORA_NORMAL' }
export const FERIADO_OPCOES = [FERIADO_OPCAO.FERIADO, FERIADO_OPCAO.EXTRA, FERIADO_OPCAO.HORA_NORMAL]
const FERIADO_OPCAO_LABEL = { FERIADO: 'FERIADO', EXTRA: 'EXTRA', HORA_NORMAL: 'HORA NORMAL' }

// Tokens gravados em observacoes de um ponto do dia (sem alterar tipo_registro nem o CHECK do banco).
const TOKEN_POR_OPCAO = {
  FERIADO: '[FERIADO]',
  EXTRA: '[FERIADO_EXTRA]',
  HORA_NORMAL: '[FERIADO_HORA_NORMAL]'
}
// Mantido para compatibilidade: token da opção FERIADO.
export const MARCACAO_FERIADO = TOKEN_POR_OPCAO.FERIADO
const TOKENS_REGEX = /\[FERIADO(?:_EXTRA|_HORA_NORMAL)?\]/gi

const isHolidayUnscheduled = (holiday) => holiday?.status === 'CONFIRMADA' && !holiday.works

const isPunch = (record) => record.tipo_registro === 'ENTRADA' || record.tipo_registro === 'SAIDA'

// Escolha já gravada no dia (FERIADO, EXTRA ou HORA_NORMAL), ou null.
export const getHolidayDecision = (records = []) => {
  const textos = records.map((record) => String(record.observacoes || '').toUpperCase())
  return FERIADO_OPCOES.find((opcao) => textos.some((texto) => texto.includes(TOKEN_POR_OPCAO[opcao]))) || null
}

export const hasHolidayMark = (records = []) => getHolidayDecision(records) !== null

// Texto de observacoes com a opção acrescentada; substitui qualquer token de feriado anterior.
export const buildHolidayMark = (observacoes, opcao = FERIADO_OPCAO.FERIADO) => [removeHolidayMark(observacoes), TOKEN_POR_OPCAO[opcao]].filter(Boolean).join(' ')

// Texto de observacoes sem nenhum token de feriado. Retorna null se ficar vazio.
export const removeHolidayMark = (observacoes) => String(observacoes || '').replace(TOKENS_REGEX, '').trim() || null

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
    return FERIADO_SCHEDULE
  }

  const day = new Date(`${dateString}T00:00:00`).getDay()
  const schedule = parseSchedule(storedSchedule)
  if (day === 0 && schedule.domingo) return parseRange(schedule.domingo)
  if (day === 6 && schedule.sabado) return parseRange(schedule.sabado)
  if (day === 0 || day === 6) return null
  return schedule.semana ? parseRange(schedule.semana) : null
}

// Minutos do dia do primeiro ENTRADA e do último SAIDA (ponto real, sem corte de janela).
const getRealPunches = (records) => {
  const entries = records.filter((record) => record.tipo_registro === 'ENTRADA').sort((a, b) => new Date(a.registro_time) - new Date(b.registro_time))
  const exits = records.filter((record) => record.tipo_registro === 'SAIDA').sort((a, b) => new Date(a.registro_time) - new Date(b.registro_time))
  const entry = entries[0] ? new Date(entries[0].registro_time) : null
  const exit = exits[exits.length - 1] ? new Date(exits[exits.length - 1].registro_time) : null
  let realEntry = entry ? entry.getHours() * 60 + entry.getMinutes() : null
  let realExit = exit ? exit.getHours() * 60 + exit.getMinutes() : null
  // Saída depois da meia-noite (ex.: 04:00) pertence ao dia seguinte; ajusta para comparar com a entrada.
  if (realEntry !== null && realExit !== null && realExit < realEntry) realExit += 24 * 60
  return {
    realEntry,
    realExit
  }
}

// Minutos trabalhados acima de 12 h, medidos no ponto real (sem o corte 08:00–20:00).
export const getHolidayExcess = (records = []) => {
  const { realEntry, realExit } = getRealPunches(records)
  if (realEntry === null || realExit === null) return 0
  return Math.max(0, realExit - realEntry - FERIADO_PREVISTO_MINUTES)
}

// Feriado com ponto fica pendente até o ADMIN escolher, sempre (inclusive escalado, dia curto ou ponto incompleto).
// EXTRA e HORA NORMAL encerram a pendência. FERIADO só encerra se o excedente real ficar até a tolerância.
const isHolidayPendente = (records) => {
  const decision = getHolidayDecision(records)
  if (decision === null) return true
  if (decision === FERIADO_OPCAO.FERIADO) return getHolidayExcess(records) > FERIADO_TOLERANCIA_MINUTES
  return false
}

export const getDayStatus = (records, dateString, schedule, holiday) => {
  const explicitStatus = [...SPECIAL_STATUSES]
    .map((status) => records.find((record) => record.tipo_registro === status))
    .find(Boolean)
  if (explicitStatus) return explicitStatus.tipo_registro
  const hasEntry = records.some((record) => record.tipo_registro === 'ENTRADA')
  const hasExit = records.some((record) => record.tipo_registro === 'SAIDA')
  const hasPunch = hasEntry || hasExit
  // Feriado confirmado sem escala e sem ponto: folga (ATESTADO e FÉRIAS já foram tratados acima).
  if (isHolidayUnscheduled(holiday) && !hasPunch) return 'FOLGA'
  // Feriado com ponto sem decisão do ADMIN: pendente, inclusive escalado e com ponto incompleto.
  if (holiday && hasPunch && isHolidayPendente(records)) return PENDENTE_AJUSTE_FERIADO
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

// Escolhas válidas para o dia de feriado com ponto. Vazio se não há feriado, ponto ou situação lançada.
export const getHolidayOptions = ({ records = [], holiday }) => {
  if (!holiday || !records.some(isPunch) || records.some((record) => SPECIAL_STATUSES.includes(record.tipo_registro))) return []
  // FERIADO com excedente acima da tolerância: o dia segue pendente e só volta HORA NORMAL ou EXTRA.
  if (getHolidayDecision(records) === FERIADO_OPCAO.FERIADO && getHolidayExcess(records) > FERIADO_TOLERANCIA_MINUTES) {
    return [FERIADO_OPCAO.EXTRA, FERIADO_OPCAO.HORA_NORMAL]
  }
  return [...FERIADO_OPCOES]
}

// Valida a escolha de feriado (FERIADO, EXTRA ou HORA NORMAL) no dia. Não grava nada.
export const canMarkHoliday = ({ motoboyId, date, records = [], holiday, opcao = FERIADO_OPCAO.FERIADO }) => {
  const deny = (reason) => ({ ok: false, reason })

  if (!motoboyId) return deny('Selecione o motoboy.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || getLocalDateStr(new Date(`${date}T00:00:00`)) !== date) {
    return deny('Informe uma data válida.')
  }
  if (!FERIADO_OPCOES.includes(opcao)) return deny('Escolha FERIADO, EXTRA ou HORA NORMAL.')
  if (!holiday) return deny('Esta data não é feriado.')
  if (date > getLocalDateStr(new Date())) return deny('Não é possível marcar uma data futura.')

  const dayRecords = records.filter((record) => record.motoboy_id === motoboyId
    && getLocalDateStr(record.registro_time) === date)
  if (!dayRecords.some(isPunch)) return deny('Não há ponto neste dia para marcar como feriado.')
  const special = dayRecords.find((record) => SPECIAL_STATUSES.includes(record.tipo_registro))
  if (special) return deny(`Este dia já possui a situação "${getAttendanceStatusLabel(special.tipo_registro)}".`)
  if (getHolidayDecision(dayRecords) === opcao) return deny(`Este dia já está marcado como ${FERIADO_OPCAO_LABEL[opcao]}.`)
  if (!getHolidayOptions({ records: dayRecords, holiday }).includes(opcao)) {
    return deny(`Com FERIADO e excedente acima de 12 h e ${FERIADO_TOLERANCIA_MINUTES} min, escolha HORA NORMAL ou EXTRA.`)
  }

  return { ok: true, reason: null }
}

// Valida a remoção da escolha de feriado do dia. Não grava nada.
export const canUnmarkHoliday = ({ motoboyId, date, records = [] }) => {
  const deny = (reason) => ({ ok: false, reason })

  if (!motoboyId) return deny('Selecione o motoboy.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || getLocalDateStr(new Date(`${date}T00:00:00`)) !== date) {
    return deny('Informe uma data válida.')
  }
  const dayRecords = records.filter((record) => record.motoboy_id === motoboyId
    && getLocalDateStr(record.registro_time) === date)
  if (!getHolidayDecision(dayRecords)) return deny('Este dia não tem marcação de feriado.')

  return { ok: true, reason: null }
}

// Atualizações de observacoes que trocam a escolha de feriado do dia: [{ id, observacoes }].
// opcao null remove a marcação. A escolha vai para o primeiro ponto do dia; as demais batidas perdem o token.
export const buildHolidayDecisionUpdates = (dayRecords = [], opcao = null) => {
  const ordenados = [...dayRecords].sort((a, b) => new Date(a.registro_time) - new Date(b.registro_time))
  const primeiroPonto = opcao ? ordenados.find(isPunch) : null
  return ordenados.flatMap((record) => {
    if (record === primeiroPonto) return [{ id: record.id, observacoes: buildHolidayMark(record.observacoes, opcao) }]
    if (getHolidayDecision([record]) !== null) return [{ id: record.id, observacoes: removeHolidayMark(record.observacoes) ?? '' }]
    return []
  })
}

// Feriado do Balcão para um motoboy, com works (escalado) calculado. Null se a data não é feriado.
export const prepararFeriado = (holiday, motoboyId) => holiday
  ? { ...holiday, motoboyId, works: typeof holiday.works === 'function' ? holiday.works(motoboyId) : Boolean(holiday.works) }
  : null

// Somente as pendências de feriado (PENDENTE_AJUSTE_FERIADO) do período, por motoboy.
export const getPendenciasFeriado = (args) => getPendenciasDoPeriodo(args)
  .map((motoboy) => ({ ...motoboy, pendencias: motoboy.pendencias.filter((p) => p.status === PENDENTE_AJUSTE_FERIADO) }))
  .filter((motoboy) => motoboy.pendencias.length > 0)

export const calculateDay = ({ dateString, records, storedSchedule, holiday }) => {
  const baseSchedule = getScheduleForDate(dateString, storedSchedule, holiday)
  const status = getDayStatus(records, dateString, baseSchedule, holiday)
  const hasPunch = records.some(isPunch)
  // Feriado com ponto, escalado ou não e qualquer que seja a escala no Balcão: janela 08:00–20:00, previsto 12 h.
  const holidayWithPunch = Boolean(holiday) && hasPunch && !SPECIAL_STATUSES.includes(status)
  const schedule = holidayWithPunch ? FERIADO_SCHEDULE : baseSchedule
  const decision = holidayWithPunch ? getHolidayDecision(records) : null
  const { realEntry, realExit } = getRealPunches(records)
  const hoursExpected = schedule ? schedule.saida - schedule.entrada : 0
  // A troca é uma anotação explícita, não altera horas trabalhadas nem saldo.
  const statusAffectsHours = status && status !== 'TROCA_DE_ESCALA' && status !== PENDENTE_AJUSTE_FERIADO
  // Feriado com ponto: só conta o trabalhado dentro de 08:00–20:00 (no máximo 12 h). Batidas fora da janela não geram hora extra.
  const countedEntry = holidayWithPunch && realEntry !== null ? Math.max(realEntry, schedule.entrada) : realEntry
  const countedExit = holidayWithPunch && realExit !== null ? Math.min(realExit, schedule.saida) : realExit
  let hoursWorked = countedEntry !== null && countedExit !== null && !statusAffectsHours ? Math.max(0, countedExit - countedEntry) : 0
  if (holidayWithPunch && !statusAffectsHours) {
    // FERIADO: conta as 12 h do feriado (o excedente de até 10 min é desconsiderado).
    if (decision === FERIADO_OPCAO.FERIADO) hoursWorked = FERIADO_PREVISTO_MINUTES
    // EXTRA: o excedente real sobre 12 h vira hora extra, desde que passe da tolerância (até 12h10 não gera extra).
    // HORA NORMAL não soma excedente.
    if (decision === FERIADO_OPCAO.EXTRA) {
      const excesso = getHolidayExcess(records)
      if (excesso > FERIADO_TOLERANCIA_MINUTES) hoursWorked += excesso
    }
  }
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
  // Dia pendente de ajuste de feriado não gera saldo até o ADMIN escolher (nenhum saldo sai pela janela 08–20).
  const balance = NAO_AFETAM_SALDO.includes(status) || status === PENDENTE_AJUSTE_FERIADO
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
    // Escolha de feriado gravada no dia (FERIADO, EXTRA, HORA_NORMAL) ou null.
    feriadoOpcao: decision,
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
      const holidayForMotoboy = prepararFeriado(holiday, motoboy.id)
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
