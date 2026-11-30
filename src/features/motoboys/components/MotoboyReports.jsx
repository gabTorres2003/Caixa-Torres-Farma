import React, { useState } from 'react'
import { Card } from '../../../shared/components/cards/Card'
import { Button } from '../../../shared/components/buttons/Button'
import { FileBarChart, Download, FileText } from 'lucide-react'
import { SupabaseMotoboyRepository } from '../../../infrastructure/supabase/repositories/SupabaseMotoboyRepository'
import { BalcaoHolidayRepository } from '../../../infrastructure/supabase/repositories/BalcaoHolidayRepository'
import { generateMotoboyPdf, generateMotoboyPdfBlob } from '../../../core/utils/pdfGenerator'
import { calculateDay, formatMinutesClock, getAttendanceStatusLabel, getLocalDateStr } from '../utils/attendance'

export const MotoboyReports = ({ user, motoboys }) => {
  const [selectedMotoboy, setSelectedMotoboy] = useState('')
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  })
  
  const [reportData, setReportData] = useState(null)
  const [isGenerating, setIsGenerating] = useState(false)
  const [isExportingPdf, setIsExportingPdf] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewPdfUrl, setPreviewPdfUrl] = useState(null)
  const [previewPdfLoading, setPreviewPdfLoading] = useState(false)
  const [previewSaldoOpen, setPreviewSaldoOpen] = useState(false)
  const [previewSaldoHtml, setPreviewSaldoHtml] = useState('')
  const [saldoTotalMes, setSaldoTotalMes] = useState(0)
  const [previewHtml, setPreviewHtml] = useState('')

  const getNomeMes = (mesIndex) => {
    const meses = ['JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'];
    return meses[mesIndex];
  }

  const parseHorarioTrabalho = (texto) => {
    if (!texto) return { semana: '', sabado: '', domingo: '' }

    const padrao = { semana: '', sabado: '', domingo: '' }
    const partes = String(texto).split('|').map(p => p.trim()).filter(Boolean)

    partes.forEach((parte) => {
      const lower = parte.toLowerCase()
      if (lower.includes('segunda') || lower.includes('seg') || lower.includes('semana')) {
        padrao.semana = parte.replace(/^(segunda a sexta|segundas? a sextas?|seg-sex|semana)\s*:\s*/i, '').trim()
        return
      }
      if (lower.includes('sábado') || lower.includes('sabado') || lower.includes('sab')) {
        padrao.sabado = parte.replace(/^(sábado|sabado|sab)\s*:\s*/i, '').trim()
        return
      }
      if (lower.includes('domingo') || lower.includes('dom')) {
        padrao.domingo = parte.replace(/^(domingo|dom)\s*:\s*/i, '').trim()
        return
      }
      if (!padrao.semana) padrao.semana = parte.trim()
    })

    return padrao
  }

  const getHorarioResumo = (texto) => {
    const horarios = parseHorarioTrabalho(texto)
    return horarios.semana ? `SEG-SEX: ${horarios.semana}` : 'NÃO INFORMADO'
  }

  const getHorarioDoDia = (dateString, texto) => {
    const horarios = parseHorarioTrabalho(texto)
    const dia = new Date(`${dateString}T00:00:00`).getDay()

    if (dia === 0 && horarios.domingo) return horarios.domingo
    if (dia === 6 && horarios.sabado) return horarios.sabado
    if (horarios.semana) return horarios.semana
    return horarios.semana || horarios.sabado || horarios.domingo || 'NÃO INFORMADO'
  }

  const handleGenerateReport = async () => {
    if (!selectedMotoboy || !selectedMonth) return alert("Selecione o motoboy e o mês/ano.")
    setIsGenerating(true)
    
    try {
      const [year, month] = selectedMonth.split('-');
      const startOfMonth = `${year}-${month}-01`;
      const lastDay = new Date(year, month, 0).getDate();
      const endOfMonth = `${year}-${month}-${lastDay}`;

      const [timeData, routesData, holidayData] = await Promise.all([
        SupabaseMotoboyRepository.getTimeTracking(user.store_id, startOfMonth, endOfMonth),
        SupabaseMotoboyRepository.getRoutesByDate(user.store_id, startOfMonth, endOfMonth),
        BalcaoHolidayRepository.getSchedules(startOfMonth, endOfMonth)
      ])

      const myTime = timeData.filter(t => t.motoboy_id === selectedMotoboy)
      const myRoutes = routesData.filter(r => r.motoboy_id === selectedMotoboy && r.status === 'CONCLUIDA')

      const totalKm = myRoutes.reduce((acc, curr) => acc + Number(curr.total_distance_km || 0), 0)
      const totalRotas = myRoutes.length
      
      let noPrazo = 0; let atrasadas = 0;
      myRoutes.forEach(r => {
        if(r.departure_time && r.return_time && r.estimated_time_minutes > 0) {
          const tOut = new Date(r.departure_time).getTime();
          const tIn = new Date(r.return_time).getTime();
          const diffMinutes = Math.round((tIn - tOut) / 60000);
          if(diffMinutes <= r.estimated_time_minutes) noPrazo++; else atrasadas++;
        }
      })

      const targetMotoboy = motoboys.find(m => m.id === selectedMotoboy);

      setReportData({
        motoboy: targetMotoboy, month: selectedMonth, timeRecords: myTime, routes: myRoutes,
        holidayData,
        metrics: { totalKm, totalRotas, noPrazo, atrasadas }
      })

      // Saldo mensal (BH): soma dos saldos diários apurados (ignora dias sem apuracao).
      const [yearSaldo, monthNum] = selectedMonth.split('-');
      const lastDaySaldo = new Date(yearSaldo, monthNum, 0).getDate();
      let saldoMes = 0;
      for (let i = 1; i <= lastDaySaldo; i++) {
        const dayString = `${yearSaldo}-${monthNum}-${String(i).padStart(2, '0')}`;
        const recordsOfDay = myTime.filter(t => getLocalDateStr(t.registro_time) === dayString);
        const holiday = holidayData.find((item) => item.data === dayString);
        const holidayForMotoboy = holiday
          ? { ...holiday, motoboyId: selectedMotoboy, works: holiday.works(selectedMotoboy) }
          : null;
        const dayData = calculateDay({
          dateString: dayString,
          records: recordsOfDay,
          storedSchedule: targetMotoboy.horario_trabalho,
          holiday: holidayForMotoboy
        });
        if (dayData.balance != null) saldoMes += dayData.balance;
      }
      setSaldoTotalMes(saldoMes);

    } catch (err) {
      alert("Erro ao gerar relatório: " + err.message)
    } finally {
      setIsGenerating(false)
    }
  }

  const gerarConteudoPDF = () => {
    if (!reportData) return ''
    const [year, month] = reportData.month.split('-');
    const nomeMesStr = getNomeMes(parseInt(month) - 1);
    const diasNoMes = new Date(year, month, 0).getDate();
    const holidayData = reportData.holidayData || [];

    let rowsHtml = '';
    
    for (let i = 1; i <= 31; i++) {
        let entradaTime = '';
        let saidaTime = '';
        let statusDoDia = null;
        let balanceDoDia = 0;

        if (i <= diasNoMes) {
            const dayString = `${year}-${month}-${String(i).padStart(2, '0')}`;
            const recordsOfDay = reportData.timeRecords.filter(t => getLocalDateStr(t.registro_time) === dayString);
            const holiday = holidayData.find((item) => item.data === dayString)
            const holidayForMotoboy = holiday
              ? { ...holiday, motoboyId: reportData.motoboy.id, works: holiday.works(reportData.motoboy.id) }
              : null
            const dayData = calculateDay({
              dateString: dayString,
              records: recordsOfDay,
              storedSchedule: reportData.motoboy.horario_trabalho,
              holiday: holidayForMotoboy
            })
            statusDoDia = dayData.status ? getAttendanceStatusLabel(dayData.status) : null
            balanceDoDia = dayData.balance;

            if (dayData.realEntry != null) entradaTime = formatMinutesClock(dayData.realEntry)
            if (dayData.realExit != null) saidaTime = formatMinutesClock(dayData.realExit)

            if (statusDoDia === 'REGISTRO INCOMPLETO') {
                if (dayData.realEntry != null) saidaTime = statusDoDia
                else entradaTime = statusDoDia
            } else if (statusDoDia) {
                entradaTime = statusDoDia;
                saidaTime = statusDoDia;
            }

        }

        rowsHtml += `
            <tr>
                <td class="bold">${i}</td>
                <td>${entradaTime}</td>
                <td>${saidaTime}</td>
            <td>${formatMinutesClock(balanceDoDia)}</td>
        </tr>
        `;
    }

    const saldoHrs = saldoTotalMes >= 0 ? '+' : '-';
    const saldoAbs = Math.abs(saldoTotalMes);
    const saldoH = Math.floor(saldoAbs / 60);
    const saldoM = saldoAbs % 60;

    const conteudoPDF = `
      <html>
        <head>
          <title>Folha de Ponto - ${reportData.motoboy.nome}</title>
          <style>
            @page { size: A4 portrait; margin: 5mm 6mm 0.5mm 6mm; }
            html, body {
              margin: 0 !important;
              padding: 0 !important;
              width: 100%;
              height: auto;
              font-family: 'Arial', sans-serif;
              color: #000;
              background: #fff;
            }
            body {
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            .title {
              text-align: center;
              font-size: 20px;
              font-weight: bold;
              text-transform: uppercase;
              margin: 0 0 16px 0;
            }
            .header-info {
              display: flex;
              justify-content: space-between;
              align-items: flex-end;
              font-weight: bold;
              font-size: 12px;
              text-transform: uppercase;
              margin-bottom: 8px;
              gap: 8px;
            }
            .header-info > div {
              white-space: nowrap;
              overflow: hidden;
              text-overflow: ellipsis;
            }
            table {
              width: 100%;
              border-collapse: collapse;
              text-align: center;
              font-size: 12px;
              table-layout: fixed;
            }
            th, td {
              border: 1px solid #000;
              padding: 4px 2px;
              vertical-align: middle;
            }
            th {
              font-weight: bold;
              text-transform: uppercase;
              background-color: #f8f9fa;
            }
            .bold { font-weight: bold; }
            .signature-box {
              margin-top: 20px;
              text-align: center;
            }
            .signature-line {
              border-bottom: 2px solid #000;
              width: 72%;
              margin: 0 auto 8px;
              height: 16px;
            }
            .signature-text {
              font-size: 12px;
              font-weight: bold;
              text-transform: uppercase;
            }
            .saldo-bh {
              margin-top: 24px;
              padding: 10px;
              border: 1px solid #000;
              background: #f8f9fa;
              font-size: 13px;
              text-align: center;
            }
            @media print {
              html, body {
                margin: 0 !important;
                padding: 0 !important;
                overflow: visible !important;
              }
              @page {
                size: A4 portrait;
                margin: 5mm 6mm 0.5mm 6mm;
              }
              body {
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
              }
            }
          </style>
        </head>
        <body>
          <div class="title">FOLHA DE PONTO</div>
          
          <div class="header-info">
            <div>MOTOBOY: &nbsp; ${reportData.motoboy.nome}</div>
            <div>MÊS: ${nomeMesStr} ${year}</div>
            <div>HORÁRIO: ${getHorarioResumo(reportData.motoboy.horario_trabalho)}</div>
          </div>

          <table>
            <thead>
              <tr>
                <th style="width: 15%;">DIA</th>
                <th style="width: 30%;">HORÁRIO DE ENTRADA</th>
                <th style="width: 30%;">HORÁRIO DE SAÍDA</th>
                <th style="width: 25%;">HORAS (+/-)</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>

          <div class="signature-box">
            <div class="signature-line"></div>
            <div class="signature-text">Assinatura</div>
          </div>

          <div class="saldo-bh">
            <strong>SALDO DE HORAS DO MÊS (BH):</strong> ${saldoHrs}${String(saldoH).padStart(2, '0')}:${String(saldoM).padStart(2, '0')}
          </div>
        </body>
      </html>
    `;
    return conteudoPDF
  }

  const handleSaldoHoras = () => {
    if (!reportData?.motoboy) {
      alert('Carregue a folha de ponto antes de visualizar o saldo.')
      return
    }
    setPreviewSaldoHtml(gerarConteudoPDF())
    setPreviewSaldoOpen(true)
  }

  const handleExportPdfSaldoHoras = async () => {
    if (!reportData) return
    setIsExportingPdf(true)
    try {
      await generateMotoboyPdf(reportData)
    } catch (err) {
      alert('Erro ao gerar PDF: ' + err.message)
    } finally {
      setIsExportingPdf(false)
    }
  }

  const handleOpenPreview = async () => {
    if (!reportData) return
    setPreviewPdfLoading(true)
    try {
      const url = await generateMotoboyPdfBlob(reportData)
      setPreviewPdfUrl(url)
      setPreviewOpen(true)
    } catch (err) {
      alert('Erro ao gerar prévia do PDF: ' + err.message)
    } finally {
      setPreviewPdfLoading(false)
    }
  }

  const handleExportPdfPrevia = async () => {
    if (!reportData) return
    setIsExportingPdf(true)
    try {
      await generateMotoboyPdf(reportData)
    } catch (err) {
      alert('Erro ao gerar PDF: ' + err.message)
    } finally {
      setIsExportingPdf(false)
    }
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '24px' }}>
      <Card title="Geração da Folha de Ponto" icon={FileBarChart}>
        <div style={{ display: 'flex', gap: '16px', alignItems: 'end', flexWrap: 'wrap', backgroundColor: '#f8fafc', padding: '16px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
          <div style={{ flex: 1, minWidth: '200px' }}>
            <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--color-text-main)', display: 'block', marginBottom: '8px' }}>Mês/Ano de Referência</label>
            <input type="month" className="input-field" value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)} style={{ width: '100%' }} />
          </div>
          <div style={{ flex: 1, minWidth: '200px' }}>
            <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--color-text-main)', display: 'block', marginBottom: '8px' }}>Selecione o Motoboy</label>
            <select className="input-field" value={selectedMotoboy} onChange={(e) => setSelectedMotoboy(e.target.value)} style={{ width: '100%' }}>
              <option value="">Selecione...</option>
              {motoboys.map(m => <option key={m.id} value={m.id}>{m.nome}</option>)}
            </select>
          </div>
          <div>
            <Button onClick={handleGenerateReport} isLoading={isGenerating} icon={FileBarChart}>Carregar Informações</Button>
          </div>
        </div>

        {reportData && (
          <div style={{ marginTop: '24px', borderTop: '2px solid #e2e8f0', paddingTop: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 'bold', color: 'var(--color-primary)' }}>Folha Pronta para Impressão</h3>
              <div style={{ display: 'flex', gap: '8px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <Button onClick={handleSaldoHoras} icon={FileBarChart} style={{ backgroundColor: '#16a34a', border: 'none' }}>Saldo de Horas</Button>
                  <Button onClick={handleExportPdfSaldoHoras} isLoading={isExportingPdf} icon={Download} style={{ backgroundColor: '#7c3aed', border: 'none', fontSize: '0.8rem', padding: '6px 10px' }}>Exportar PDF</Button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <Button onClick={handleOpenPreview} isLoading={previewPdfLoading} icon={FileText} style={{ backgroundColor: '#2563eb', border: 'none' }}>Prévia do Espelho</Button>
                  <Button onClick={handleExportPdfPrevia} isLoading={isExportingPdf} icon={Download} style={{ backgroundColor: '#7c3aed', border: 'none', fontSize: '0.8rem', padding: '6px 10px' }}>Exportar PDF</Button>
                </div>
              </div>
            </div>
            <div style={{ padding: '16px', backgroundColor: '#f0fdf4', borderRadius: '8px', border: '1px solid #86efac', color: '#166534', fontSize: '0.9rem' }}>
              O sistema mesclou o modelo fotográfico com as informações digitais. Se o motoboy tiver pontos registrados pelo ADM no sistema, os campos <b>"Entrada"</b> e <b>"Saída"</b> já sairão preenchidos! Os demais dias e a assinatura ficarão em branco para caneta.
            </div>
          </div>
        )}

        {previewOpen && (
          <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
            <div style={{ backgroundColor: '#fff', borderRadius: '12px', width: '100%', maxWidth: '1200px', maxHeight: '95vh', display: 'flex', flexDirection: 'column' }}>
              <div style={{ padding: '16px 20px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: '1rem', color: '#0f172a' }}>Prévia da Folha de Ponto (PDF para assinatura)</strong>
                <Button onClick={() => { setPreviewOpen(false); if (previewPdfUrl) URL.revokeObjectURL(previewPdfUrl) }} variant="secondary" style={{ padding: '6px 12px' }}>Fechar</Button>
              </div>
              <div style={{ flex: 1, overflow: 'auto', padding: '16px', backgroundColor: '#f8fafc', display: 'flex', justifyContent: 'center' }}>
                {previewPdfLoading ? (
                  <div style={{ color: '#64748b' }}>Gerando prévia do PDF...</div>
                ) : (
                  <embed
                    src={previewPdfUrl}
                    type="application/pdf"
                    width="100%"
                    height="72vh"
                    style={{ backgroundColor: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px' }}
                  />
                )}
              </div>
            </div>
          </div>
        )}

        {previewSaldoOpen && (
          <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
            <div style={{ backgroundColor: '#fff', borderRadius: '12px', width: '100%', maxWidth: '1000px', maxHeight: '95vh', display: 'flex', flexDirection: 'column' }}>
              <div style={{ padding: '16px 20px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: '1rem', color: '#0f172a' }}>Saldo de Horas — Folha de Ponto</strong>
                <Button onClick={() => setPreviewSaldoOpen(false)} variant="secondary" style={{ padding: '6px 12px' }}>Fechar</Button>
              </div>
              <div style={{ flex: 1, overflow: 'auto', padding: '16px', backgroundColor: '#f8fafc', display: 'flex', justifyContent: 'center' }}>
                <div
                  dangerouslySetInnerHTML={{ __html: previewSaldoHtml }}
                  style={{ backgroundColor: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '20px', width: '100%', maxWidth: '210mm', boxSizing: 'border-box' }}
                />
              </div>
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
