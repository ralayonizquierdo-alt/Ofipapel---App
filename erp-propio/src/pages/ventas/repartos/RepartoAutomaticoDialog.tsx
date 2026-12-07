// Configuración del reparto automático de reserva (Rober, 7/12/2026): a la hora elegida, los días elegidos que no sean
// festivo, el ERP genera las rutas que nadie haya generado y avisa por correo. Lo hace fn_reparto_auto (pg_cron); aquí
// solo se ve y se cambia el parámetro reparto.auto (fn_reparto_auto_config / fn_reparto_auto_guardar).

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../../../lib/supabase'
import { GwWindow } from '../../../components/gw'

interface Config {
  activo?: boolean
  hora?: string
  hora_corte?: string
  dias?: number[]
  correos?: string[]
  festivos?: string[]
  hecho_dia?: string | null
  siguiente_dia?: string
  hoy?: string
}

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
const aEs = (iso: string) => iso.split('-').reverse().join('/')
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Un mes, de lunes a domingo: pulsar un día lo marca o desmarca como festivo. */
function Mes({ a, m, festivos, hoy, dias, onPulsar }: { a: number; m: number; festivos: string[]; hoy: string; dias: number[]; onPulsar: (iso: string) => void }) {
  const desfase = (new Date(a, m, 1).getDay() + 6) % 7
  const n = new Date(a, m + 1, 0).getDate()
  return (
    <div className="w-[220px] select-none">
      <div className="mb-1 bg-[#dbe6f4] text-center font-bold">
        {MESES[m]} {a}
      </div>
      <div className="grid grid-cols-7 gap-[2px] text-center text-[12px]">
        {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => (
          <span key={d} className="text-[#555]">
            {d}
          </span>
        ))}
        {Array.from({ length: desfase }, (_, i) => (
          <span key={`v${i}`} />
        ))}
        {Array.from({ length: n }, (_, i) => {
          const d = new Date(a, m, i + 1)
          const k = iso(d)
          const fest = festivos.includes(k)
          const sinReparto = !dias.includes(((d.getDay() + 6) % 7) + 1)
          return (
            <button
              key={k}
              type="button"
              title={fest ? 'Festivo: pulsa para quitarlo' : 'Pulsa para marcarlo como festivo'}
              onClick={() => onPulsar(k)}
              className={`h-[24px] rounded border ${
                fest
                  ? 'border-[#b00020] bg-[#c42b1c] font-bold text-white'
                  : sinReparto
                    ? 'border-transparent bg-[#f0f0f0] text-[#999]'
                    : 'border-transparent hover:border-[#1d3a8a] hover:bg-[#eef3fb]'
              } ${k === hoy ? 'outline outline-2 outline-[#1d3a8a]' : ''}`}
            >
              {i + 1}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function RepartoAutomaticoDialog({ onClose }: { onClose: () => void }) {
  const [cfg, setCfg] = useState<Config | null>(null)
  const [activo, setActivo] = useState(false)
  const [hora, setHora] = useState('19:30')
  const [corte, setCorte] = useState('15:00')
  const [dias, setDias] = useState<number[]>([1, 2, 3, 4, 5])
  const [correos, setCorreos] = useState('')
  const [festivos, setFestivos] = useState<string[]>([])
  const [mes, setMes] = useState(() => ({ a: new Date().getFullYear(), m: new Date().getMonth() }))
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    void (async () => {
      const { data, error: e } = await supabase.rpc('fn_reparto_auto_config')
      if (e) return setError(e.message)
      const c = data as Config
      setCfg(c)
      setActivo(!!c.activo)
      setHora(c.hora ?? '19:30')
      setCorte(c.hora_corte ?? '15:00')
      setDias(c.dias ?? [1, 2, 3, 4, 5])
      setCorreos((c.correos ?? []).join('\n'))
      setFestivos(c.festivos ?? [])
    })()
  }, [])

  const guardar = async () => {
    setError(null)
    setOk(null)
    setGuardando(true)
    const { data, error: e } = await supabase.rpc('fn_reparto_auto_guardar', {
      p: {
        activo,
        hora,
        hora_corte: corte,
        dias,
        correos: correos.split(/[\s,;]+/).filter(Boolean),
        festivos,
      },
    })
    setGuardando(false)
    if (e) return setError(e.message)
    const c = data as Config
    setFestivos(c.festivos ?? [])
    setCorreos((c.correos ?? []).join('\n'))
    setOk('Guardado.')
  }

  return createPortal(
    <div className="fixed inset-0 z-[400] flex items-start justify-center bg-black/25 pt-16" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <GwWindow title="Reparto automático de reserva" onClose={onClose} className="w-[640px] max-w-[95vw]">
        <div className="flex max-h-[76vh] flex-col gap-3 overflow-y-auto p-2 text-[13px]">
          <p className="text-[#444]">
            Si a la hora elegida alguna ruta del ERP no tiene reparto generado para el siguiente día de reparto, el ERP la genera
            sola con lo propuesto por defecto (solo las ventas hasta la hora de corte) y con el repartidor habitual. Lo que ya se
            haya generado a mano no se toca. Avisa por correo, con una tarea en el Registro de incidencias y con una nota.
          </p>
          {!cfg && !error && <p>Cargando…</p>}
          {cfg && (
            <>
              <label className="flex items-center gap-2 font-bold">
                <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} />
                Activado
              </label>
              <div className="grid grid-cols-[180px_1fr] items-center gap-x-3 gap-y-2">
                <span>Hora (de Canarias)</span>
                <input type="time" className="gw-input w-[110px]" value={hora} onChange={(e) => setHora(e.target.value)} />
                <span>Ventas hasta (corte)</span>
                <input type="time" className="gw-input w-[110px]" value={corte} onChange={(e) => setCorte(e.target.value)} />
                <span className="self-start pt-1">Días</span>
                <div className="flex flex-wrap gap-3">
                  {DIAS.map((d, i) => (
                    <label key={d} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={dias.includes(i + 1)}
                        onChange={(e) => setDias((ds) => (e.target.checked ? [...ds, i + 1].sort() : ds.filter((x) => x !== i + 1)))}
                      />
                      {d}
                    </label>
                  ))}
                </div>
                <span className="self-start pt-1">Correos del aviso</span>
                <textarea className="gw-input h-[54px] w-full" value={correos} onChange={(e) => setCorreos(e.target.value)} placeholder="Uno por línea" />
              </div>
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <b>Festivos</b>
                  <span className="text-[#666]">Pulsa un día para marcarlo o quitarlo. Esos días no se genera ni se reparte.</span>
                </div>
                <div className="flex items-start gap-3">
                  <button type="button" className="gw-btn h-[24px] px-2 font-bold" title="Mes anterior" onClick={() => setMes(({ a, m }) => (m === 0 ? { a: a - 1, m: 11 } : { a, m: m - 1 }))}>
                    ‹
                  </button>
                  {[0, 1].map((k) => {
                    const d = new Date(mes.a, mes.m + k, 1)
                    return (
                      <Mes
                        key={k}
                        a={d.getFullYear()}
                        m={d.getMonth()}
                        festivos={festivos}
                        hoy={cfg.hoy ?? ''}
                        dias={dias}
                        onPulsar={(f) => setFestivos((fs) => (fs.includes(f) ? fs.filter((x) => x !== f) : [...fs, f].sort()))}
                      />
                    )
                  })}
                  <button type="button" className="gw-btn h-[24px] px-2 font-bold" title="Mes siguiente" onClick={() => setMes(({ a, m }) => (m === 11 ? { a: a + 1, m: 0 } : { a, m: m + 1 }))}>
                    ›
                  </button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {festivos.filter((f) => f >= (cfg.hoy ?? '')).map((f) => (
                    <span key={f} className="inline-flex items-center gap-1 rounded border border-[#e3a1a1] bg-[#fdecec] px-1.5">
                      {aEs(f)}
                      <button type="button" className="font-bold text-[#b00020]" title="Quitar" onClick={() => setFestivos((fs) => fs.filter((x) => x !== f))}>
                        ×
                      </button>
                    </span>
                  ))}
                  {!festivos.some((f) => f >= (cfg.hoy ?? '')) && <span className="text-[#666]">Ningún festivo próximo.</span>}
                </div>
              </div>
              <p className="text-[#555]">
                Siguiente día de reparto: <b>{cfg.siguiente_dia ? aEs(cfg.siguiente_dia) : '—'}</b> · Hoy:{' '}
                {cfg.hecho_dia === cfg.hoy ? 'ya ha pasado (o no tenía nada que hacer)' : 'todavía no ha pasado'}
              </p>
            </>
          )}
          {error && <p className="font-bold text-[#b00020]">{error}</p>}
          {ok && <p className="font-bold text-[#1b5e20]">{ok}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="gw-btn font-bold" disabled={!cfg || guardando} onClick={() => void guardar()}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
            <button type="button" className="gw-btn" onClick={onClose}>
              Cerrar
            </button>
          </div>
        </div>
      </GwWindow>
    </div>,
    document.body,
  )
}
