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
/** «25/12/2026» o «2026-12-25» → «2026-12-25»; null si no es una fecha. */
function aIso(t: string): string | null {
  const s = t.trim()
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s)
  if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return null
}

export function RepartoAutomaticoDialog({ onClose }: { onClose: () => void }) {
  const [cfg, setCfg] = useState<Config | null>(null)
  const [activo, setActivo] = useState(false)
  const [hora, setHora] = useState('19:30')
  const [corte, setCorte] = useState('15:00')
  const [dias, setDias] = useState<number[]>([1, 2, 3, 4, 5])
  const [correos, setCorreos] = useState('')
  const [festivos, setFestivos] = useState('')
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
      setFestivos((c.festivos ?? []).map(aEs).join('\n'))
    })()
  }, [])

  const guardar = async () => {
    setError(null)
    setOk(null)
    const lineas = festivos.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean)
    const malas = lineas.filter((x) => !aIso(x))
    if (malas.length) return setError(`Festivo no válido: «${malas[0]}». Escríbelo como 25/12/2026.`)
    setGuardando(true)
    const { data, error: e } = await supabase.rpc('fn_reparto_auto_guardar', {
      p: {
        activo,
        hora,
        hora_corte: corte,
        dias,
        correos: correos.split(/[\s,;]+/).filter(Boolean),
        festivos: lineas.map(aIso),
      },
    })
    setGuardando(false)
    if (e) return setError(e.message)
    const c = data as Config
    setFestivos((c.festivos ?? []).map(aEs).join('\n'))
    setCorreos((c.correos ?? []).join('\n'))
    setOk('Guardado.')
  }

  return createPortal(
    <div className="fixed inset-0 z-[400] flex items-start justify-center bg-black/25 pt-16" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <GwWindow title="Reparto automático de reserva" onClose={onClose} className="w-[620px] max-w-[95vw]">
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
                <span className="self-start pt-1">
                  Festivos
                  <br />
                  <span className="text-[11px] text-[#666]">Esos días no se genera y no se reparte</span>
                </span>
                <textarea className="gw-input h-[120px] w-full" value={festivos} onChange={(e) => setFestivos(e.target.value)} placeholder="25/12/2026 (uno por línea)" />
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
