import { useEffect, useState } from 'react'
import { SupabaseMotoboyRepository } from '../../../infrastructure/supabase/repositories/SupabaseMotoboyRepository'
import { BalcaoHolidayRepository } from '../../../infrastructure/supabase/repositories/BalcaoHolidayRepository'

// Carrega ponto e feriados do período da grade, independente do mês carregado na página.
// storeId nulo desliga a carga (usado fora da visão Grade). reloadKey recarrega após ações.
export const useGradeRecords = (storeId, inicio, fim, reloadKey) => {
  const [records, setRecords] = useState([])
  const [feriados, setFeriados] = useState([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!storeId || !inicio || !fim || inicio > fim) return undefined
    let cancelled = false
    setIsLoading(true)
    setError(false)
    Promise.all([
      SupabaseMotoboyRepository.getTimeTracking(storeId, inicio, fim),
      BalcaoHolidayRepository.getSchedules(inicio, fim),
    ])
      .then(([timeData, holidays]) => {
        if (cancelled) return
        setRecords(timeData || [])
        setFeriados(holidays || [])
      })
      .catch(() => {
        if (cancelled) return
        setRecords([])
        setFeriados([])
        setError(true)
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => { cancelled = true }
  }, [storeId, inicio, fim, reloadKey])

  return { records, feriados, isLoading, error }
}
