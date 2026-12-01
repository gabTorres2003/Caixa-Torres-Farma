import { useState, useCallback, useEffect, useRef } from 'react'
import { SupabaseMotoboyRepository } from '../../infrastructure/supabase/repositories/SupabaseMotoboyRepository'
import { showSuccessDialog, showConfirmDialog } from '../../features/motoboys/components/MessageDialog'
import {
  FERIADO_OPCAO, canMarkHoliday, canUnmarkHoliday, buildHolidayDecisionUpdates, prepararFeriado, getPendenciasFeriado, getLocalDateStr
} from '../../features/motoboys/utils/attendance'

const FERIADO_OPCAO_LABEL = { FERIADO: 'FERIADO', EXTRA: 'EXTRA', HORA_NORMAL: 'HORA NORMAL' }

// Intervalo do mês da data filtrada; null quando a data está vazia ou incompleta.
const getMonthRange = (dateString) => {
  const match = String(dateString || '').match(/^([1-9]\d{3})-(\d{2})-\d{2}$/)
  if (!match) return null
  const [, year, month] = match
  const lastDay = new Date(Number(year), Number(month), 0).getDate()
  return { start: `${year}-${month}-01`, end: `${year}-${month}-${lastDay}` }
}

export const useMotoboys = (user, dataFiltro) => {
  const isAdmin = user?.role === 'ADMIN'
  const [motoboys, setMotoboys] = useState([])
  const [timeRecords, setTimeRecords] = useState([])
  const [routes, setRoutes] = useState([])
  const [isPageLoading, setIsPageLoading] = useState(true)
  const [isActionLoading, setIsActionLoading] = useState(false)

  const [isRefreshing, setIsRefreshing] = useState(false)
  const storeId = user?.store_id
  // Refs evitam que uma recarga antiga use outro filtro ou sobrescreva uma mais nova.
  const dataFiltroRef = useRef(dataFiltro)
  dataFiltroRef.current = dataFiltro
  const loadedStoreRef = useRef(null)
  const timeRequestRef = useRef(0)
  const dataRequestRef = useRef(0)

  // Atualiza somente os registros de ponto, sem loading de página.
  const refreshTimeRecords = useCallback(async () => {
    const range = getMonthRange(dataFiltroRef.current)
    if (!storeId || !range) return false
    const requestId = ++timeRequestRef.current
    setIsRefreshing(true)
    try {
      const timeData = await SupabaseMotoboyRepository.getTimeTracking(storeId, range.start, range.end)
      if (requestId === timeRequestRef.current) setTimeRecords(timeData)
      return true
    } catch (err) {
      console.error('Erro ao atualizar registros de ponto:', err.message)
      return false
    } finally {
      if (requestId === timeRequestRef.current) setIsRefreshing(false)
    }
  }, [storeId])

  // O loading de página só aparece na primeira carga da loja; as demais são silenciosas.
  const carregarDados = useCallback(async () => {
    if (!storeId) return
    const dateString = dataFiltroRef.current
    if (!getMonthRange(dateString)) {
      setIsPageLoading(false)
      return
    }
    const requestId = ++dataRequestRef.current
    if (loadedStoreRef.current !== storeId) setIsPageLoading(true)
    try {
      const [motoboysData, routesData] = await Promise.all([
        SupabaseMotoboyRepository.getMotoboys(storeId),
        SupabaseMotoboyRepository.getRoutesByDate(storeId, dateString),
        refreshTimeRecords()
      ])
      if (requestId !== dataRequestRef.current) return
      setMotoboys(motoboysData)
      setRoutes(routesData)
      loadedStoreRef.current = storeId
    } catch (err) {
      console.error('Erro ao buscar dados dos motoboys:', err.message)
    } finally {
      if (requestId === dataRequestRef.current) setIsPageLoading(false)
    }
  }, [storeId, refreshTimeRecords])

  useEffect(() => { carregarDados() }, [carregarDados, dataFiltro])

  // === GESTÃO DE MOTOBOYS (CRIAR, EDITAR E EXCLUIR) ===
  const salvarMotoboy = async (payload, editingId) => {
    setIsActionLoading(true)
    try {
      if (editingId) {
        await SupabaseMotoboyRepository.updateMotoboy(editingId, payload)
        await showSuccessDialog('Cadastro atualizado com sucesso!')
      } else {
        await SupabaseMotoboyRepository.addMotoboy({ ...payload, store_id: user.store_id })
        await showSuccessDialog('Motoboy cadastrado com sucesso!')
      }
      await carregarDados()
      return true
    } catch (err) {
      await showSuccessDialog('Erro ao salvar motoboy: ' + err.message, { title: 'Erro' })
      return false
    } finally {
      setIsActionLoading(false)
    }
  }

  const excluirMotoboy = async (id) => {
    if (!(await showConfirmDialog('Deseja excluir este motoboy? O histórico dele será mantido.', { danger: true, confirmLabel: 'Excluir' }))) return
    setIsActionLoading(true)
    try {
      await SupabaseMotoboyRepository.deleteMotoboy(id)
      await carregarDados()
    } catch (err) {
      await showSuccessDialog('Erro ao excluir motoboy: ' + err.message, { title: 'Erro' })
    } finally {
      setIsActionLoading(false)
    }
  }

  // === REGISTRO DE PONTO MANUAL E AUSÊNCIAS ===
  const registrarHorarioManual = async ({ id, motoboy_id, tipo_registro, registro_time }) => {
    if (id && !isAdmin) {
      await showSuccessDialog('Somente ADMIN pode corrigir registros de ponto.', { title: 'Atenção' })
      return false
    }
    setIsActionLoading(true)
    try {
      const payload = {
        store_id: user.store_id,
        motoboy_id,
        tipo_registro,
        registro_time,
        registered_by: user.id
      }

      if (id) {
        await SupabaseMotoboyRepository.updateTimeRecord(id, payload)
        await showSuccessDialog('Registro manual atualizado com sucesso!')
      } else {
        await SupabaseMotoboyRepository.registerTime(payload)
        await showSuccessDialog('Registro manual inserido com sucesso!')
      }
      await refreshTimeRecords()
      return true
    } catch (err) {
      await showSuccessDialog('Erro ao salvar horário manual: ' + err.message, { title: 'Erro' })
      return false
    } finally {
      setIsActionLoading(false)
    }
  }

  const registrarAusencia = async ({ motoboyId, tipoRegistro, dataInicio, dataFim }) => {
    setIsActionLoading(true)
    try {
      const start = new Date(`${dataInicio}T00:00:00`)
      const end = new Date(`${dataFim}T00:00:00`)

      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
        throw new Error('Informe datas válidas para o período.')
      }

      const dias = []
      const cursor = new Date(start)
      while (cursor <= end) {
        const dateString = cursor.toISOString().slice(0, 10)
        dias.push({
          store_id: user.store_id,
          motoboy_id: motoboyId,
          tipo_registro: tipoRegistro,
          registro_time: new Date(`${dateString}T12:00:00-03:00`).toISOString(),
          registered_by: user.id
        })
        cursor.setDate(cursor.getDate() + 1)
      }

      await SupabaseMotoboyRepository.registerTimeBulk(dias)
      await refreshTimeRecords()
      await showSuccessDialog(`${tipoRegistro} registrado com sucesso!`)
      return true
    } catch (err) {
      await showSuccessDialog('Erro ao registrar ausência: ' + err.message, { title: 'Erro' })
      return false
    } finally {
      setIsActionLoading(false)
    }
  }

  // === REGISTRO DE PONTO ===
  const registrarPonto = async (motoboyId, tipoRegistro) => {
    setIsActionLoading(true)
    try {
      await SupabaseMotoboyRepository.registerTime({
        store_id: user.store_id, motoboy_id: motoboyId,
        tipo_registro: tipoRegistro, registro_time: new Date().toISOString(),
        registered_by: user.id
      })
      await refreshTimeRecords()
      await showSuccessDialog(`Ponto de ${tipoRegistro} registrado com sucesso!`)
      return true
    } catch (err) {
      await showSuccessDialog('Erro ao registrar ponto: ' + err.message, { title: 'Erro' })
      return false
    } finally {
      setIsActionLoading(false)
    }
  }

  const salvarObservacao = async (id, observacoes) => {
    if (!isAdmin) {
      await showSuccessDialog('Somente ADMIN pode alterar dados de registros de ponto.', { title: 'Atenção' })
      return false
    }
    setIsActionLoading(true)
    try {
      await SupabaseMotoboyRepository.updateTimeRecord(id, { observacoes })
      await refreshTimeRecords()
      return true
    } catch (err) {
      await showSuccessDialog('Erro ao salvar observacao: ' + err.message, { title: 'Erro' })
      return false
    } finally {
      setIsActionLoading(false)
    }
  }

  const registrarTrocaTurno = async ({ motoboyIds, modo, dataInicio, dataFim }) => {
    // O schema atual não possui entidade para exceção temporal de escala.
    // Não reatribui batidas nem grava em observacoes, que não modela reversão.
    if (!motoboyIds || motoboyIds.length < 2) {
      await showSuccessDialog('Selecione pelo menos 2 motoboys para a troca.', { title: 'Atenção' })
      return false
    }
    const start = new Date(`${dataInicio}T00:00:00`)
    const end = new Date(`${dataFim}T00:00:00`)
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
      await showSuccessDialog('Periodo invalido.', { title: 'Atenção' })
      return false
    }
    await showSuccessDialog('A troca não foi registrada: o schema atual não possui estrutura para persistir uma exceção temporal de escala com reversão.', { title: 'Atenção' })
    return false
  }

  const registrarAusenciaMulti = async ({ motoboyIds, tipoRegistro, dataInicio, dataFim }) => {
    setIsActionLoading(true)
    try {
      const start = new Date(`${dataInicio}T00:00:00`)
      const end = new Date(`${dataFim}T00:00:00`)

      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
        throw new Error('Informe datas validas para o periodo.')
      }

      const todosRegistros = []
      const cursor = new Date(start)
      while (cursor <= end) {
        const dateString = cursor.toISOString().slice(0, 10)
        motoboyIds.forEach(motoboyId => {
          todosRegistros.push({
            store_id: user.store_id,
            motoboy_id: motoboyId,
            tipo_registro: tipoRegistro,
            registro_time: new Date(`${dateString}T12:00:00-03:00`).toISOString(),
            registered_by: user.id
          })
        })
        cursor.setDate(cursor.getDate() + 1)
      }

      await SupabaseMotoboyRepository.registerTimeBulk(todosRegistros)
      await refreshTimeRecords()
      await showSuccessDialog(`${tipoRegistro} registrado para ${motoboyIds.length} motoboys com sucesso!`)
      return true
    } catch (err) {
      await showSuccessDialog('Erro ao registrar ausencia: ' + err.message, { title: 'Erro' })
      return false
    } finally {
      setIsActionLoading(false)
    }
  }

  const excluirPonto = async (id) => {
    if (!isAdmin) {
      await showSuccessDialog('Somente ADMIN pode excluir registros de ponto.', { title: 'Atenção' })
      return
    }
    if (!(await showConfirmDialog('Deseja mesmo excluir este registro de ponto?', { danger: true, confirmLabel: 'Excluir' }))) return
    setIsActionLoading(true)
    try {
      await SupabaseMotoboyRepository.deleteTimeRecord(id)
      await refreshTimeRecords()
    } catch (err) {
      await showSuccessDialog('Erro ao excluir registro de ponto: ' + err.message, { title: 'Erro' })
    } finally {
      setIsActionLoading(false)
    }
  }

  // === FERIADO (ESCOLHA DO ADMIN NO DIA) ===
  // Grava a escolha (FERIADO, EXTRA ou HORA_NORMAL) como token em observacoes; não altera tipo_registro.
  const aplicarEscolhaFeriado = async ({ motoboyId, date, opcao, mensagem }) => {
    const dayRecords = timeRecords.filter((record) => record.motoboy_id === motoboyId
      && getLocalDateStr(record.registro_time) === date)
    const updates = buildHolidayDecisionUpdates(dayRecords, opcao)
    setIsActionLoading(true)
    try {
      for (const update of updates) {
        await SupabaseMotoboyRepository.updateTimeRecord(update.id, { observacoes: update.observacoes })
      }
      await refreshTimeRecords()
      await showSuccessDialog(mensagem)
      return true
    } catch (err) {
      await refreshTimeRecords()
      await showSuccessDialog('Erro ao salvar a escolha de feriado: ' + err.message, { title: 'Erro' })
      return false
    } finally {
      setIsActionLoading(false)
    }
  }

  // holiday: item de feriado do Balcão (com works como função, ou já preparado com works booleano).
  const marcarFeriado = async ({ motoboyId, date, opcao = FERIADO_OPCAO.FERIADO, holiday }) => {
    if (!isAdmin) {
      await showSuccessDialog('Somente ADMIN pode marcar feriado.', { title: 'Atenção' })
      return false
    }
    const check = canMarkHoliday({ motoboyId, date, records: timeRecords, holiday: prepararFeriado(holiday, motoboyId), opcao })
    if (!check.ok) {
      await showSuccessDialog(check.reason, { title: 'Atenção' })
      return false
    }
    return aplicarEscolhaFeriado({ motoboyId, date, opcao, mensagem: `Feriado marcado como ${FERIADO_OPCAO_LABEL[opcao]}.` })
  }

  const desmarcarFeriado = async ({ motoboyId, date }) => {
    if (!isAdmin) {
      await showSuccessDialog('Somente ADMIN pode alterar a marcação de feriado.', { title: 'Atenção' })
      return false
    }
    const check = canUnmarkHoliday({ motoboyId, date, records: timeRecords })
    if (!check.ok) {
      await showSuccessDialog(check.reason, { title: 'Atenção' })
      return false
    }
    return aplicarEscolhaFeriado({ motoboyId, date, opcao: null, mensagem: 'Marcação de feriado removida.' })
  }

  // Pendências de feriado (PENDENTE_AJUSTE_FERIADO) por motoboy. feriados: lista do Balcão do período.
  const listarPendenciasFeriado = ({ dates, feriados }) => getPendenciasFeriado({ motoboys, records: timeRecords, feriados, dates })

  // === GESTÃO DE ROTAS ===
  const cadastrarRota = async (motoboyId, estimatedTime, distanceKm, deliveries) => {
    setIsActionLoading(true)
    try {
      const routePayload = {
        store_id: user.store_id, motoboy_id: motoboyId, status: 'PREPARANDO',
        estimated_time_minutes: estimatedTime || 0, total_distance_km: distanceKm || 0, created_by: user.id
      }
      await SupabaseMotoboyRepository.createRoute(routePayload, deliveries)
      await carregarDados()
      await showSuccessDialog('Rota cadastrada com sucesso!')
      return true
    } catch (err) {
      await showSuccessDialog('Erro ao cadastrar rota: ' + err.message, { title: 'Erro' })
      return false
    } finally {
      setIsActionLoading(false)
    }
  }

  const atualizarStatusRota = async (routeId, novoStatus) => {
    setIsActionLoading(true)
    try {
      const payload = { status: novoStatus }
      if (novoStatus === 'EM_ROTA') payload.departure_time = new Date().toISOString()
      if (novoStatus === 'CONCLUIDA') payload.return_time = new Date().toISOString()

      await SupabaseMotoboyRepository.updateRouteStatus(routeId, payload)
      await carregarDados()
      return true
    } catch (err) {
      await showSuccessDialog('Erro ao atualizar rota: ' + err.message, { title: 'Erro' })
      return false
    } finally {
      setIsActionLoading(false)
    }
  }

  const excluirRota = async (id) => {
    if (!(await showConfirmDialog('Deseja mesmo apagar esta rota? As entregas vinculadas também serão removidas.', { danger: true, confirmLabel: 'Apagar' }))) return
    setIsActionLoading(true)
    try {
      await SupabaseMotoboyRepository.deleteRoute(id)
      await carregarDados()
    } catch (err) {
      await showSuccessDialog('Erro ao excluir rota: ' + err.message, { title: 'Erro' })
    } finally {
      setIsActionLoading(false)
    }
  }

  return {
    motoboys, timeRecords, routes, isPageLoading, isActionLoading, isRefreshing, refreshTimeRecords,
    carregarDados, registrarPonto, registrarHorarioManual, registrarAusencia, excluirPonto, cadastrarRota, atualizarStatusRota, excluirRota,
    salvarMotoboy, excluirMotoboy, salvarObservacao, registrarTrocaTurno, registrarAusenciaMulti,
    marcarFeriado, desmarcarFeriado, listarPendenciasFeriado
  }
}
