import { useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'

interface Fila {
  repartidor: string
  marcadas: number
  sin_ubicacion: number
  tarde: { cliente: string | null; marcada: string; llego: string }[]
}
const cuando = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Atlantic/Canary' })

/** Entregas de los últimos 7 días marcadas sin ubicación o que llegaron al ERP más de 30 minutos después de la hora que puso el móvil. */
export function MarcasRevisar() {
  const [filas, setFilas] = useState<Fila[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void supabase.rpc('fn_reparto_marcas_revisar', { p_dias: 7 }).then(({ data, error: e }) => (e ? setError(e.message) : setFilas((data ?? []) as Fila[])))
  }, [])
  return (
    <div className="border border-[var(--gw-border)] bg-white p-1.5">
      <b>HORAS Y UBICACIONES (últimos 7 días)</b>
      <div className="text-[#555]">La hora la pone el móvil. «Llegó tarde» suele ser falta de cobertura: solo es para mirarlo.</div>
      {error && <div className="font-bold text-[#c42b1c]">{error}</div>}
      {!error && !filas && <div>Cargando…</div>}
      {filas && !filas.length && <div>Sin entregas marcadas en la app.</div>}
      {!!filas?.length && (
        <table className="mt-1">
          <thead>
            <tr className="text-left">
              <th className="pr-4">Repartidor</th>
              <th className="pr-4">Marcadas</th>
              <th className="pr-4">Sin ubicación</th>
              <th>Llegaron tarde (más de 30 min)</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.repartidor} className="align-top">
                <td className="pr-4 font-bold">{f.repartidor}</td>
                <td className="pr-4">{f.marcadas}</td>
                <td className={`pr-4 ${f.sin_ubicacion ? 'font-bold text-[#c42b1c]' : ''}`}>{f.sin_ubicacion}</td>
                <td>{f.tarde.length ? f.tarde.map((t, i) => <div key={i}>{t.cliente ?? 'Sin nombre'}: marcada {cuando(t.marcada)}, llegó {cuando(t.llego)}</div>) : 'Ninguna'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
