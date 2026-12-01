// Períodos rápidos da grade de ponto. Datas em texto AAAA-MM-DD, sem fuso (evita deslocar o dia).

const pad = (n) => String(n).padStart(2, '0')
const toIso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`
const parseYmd = (s) => {
  const [y, m, d] = String(s).split('-').map(Number)
  return { y, m, d }
}
const lastDayOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const addDays = (s, n) => {
  const { y, m, d } = parseYmd(s)
  const dt = new Date(Date.UTC(y, m - 1, d + n))
  return toIso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
}
const weekDay = (s) => {
  const { y, m, d } = parseYmd(s)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

export const PERIODOS_GRADE = [
  { key: 'semana', label: 'Semana' },
  { key: 'mes', label: 'Mês' },
  { key: 'trimestre', label: '3 meses' },
  { key: 'semestre', label: 'Semestre' },
  { key: 'personalizado', label: 'Personalizado' },
]

// Intervalo do período escolhido, ancorado na data filtrada (dia selecionado).
// semana: segunda a domingo; mês: mês civil; 3 meses: os 3 meses até o mês da âncora;
// semestre: 1º–6º ou 7º–12º mês da âncora.
export const intervaloDoPeriodo = (chave, ancora) => {
  const { y, m } = parseYmd(ancora)
  if (chave === 'semana') {
    const dia = weekDay(ancora)
    const deslocamento = dia === 0 ? -6 : 1 - dia
    return { inicio: addDays(ancora, deslocamento), fim: addDays(ancora, deslocamento + 6) }
  }
  if (chave === 'trimestre') {
    const mesInicial = m - 2
    const anoInicial = mesInicial <= 0 ? y - 1 : y
    const mesAjustado = mesInicial <= 0 ? mesInicial + 12 : mesInicial
    return { inicio: toIso(anoInicial, mesAjustado, 1), fim: toIso(y, m, lastDayOf(y, m)) }
  }
  if (chave === 'semestre') {
    const primeiro = m <= 6 ? 1 : 7
    const ultimo = m <= 6 ? 6 : 12
    return { inicio: toIso(y, primeiro, 1), fim: toIso(y, ultimo, lastDayOf(y, ultimo)) }
  }
  return { inicio: toIso(y, m, 1), fim: toIso(y, m, lastDayOf(y, m)) }
}
