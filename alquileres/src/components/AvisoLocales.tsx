import { Link } from 'react-router-dom'
import { Store } from 'lucide-react'
import { useColeccion } from '../lib/useColeccion'
import { COL_COBROS_LOCALES, COL_LOCALES, avisosLocales, previstoDelMes, type CobroLocal, type Local } from '../lib/locales'
import { formatDate } from '../lib/dateUtils'
import { num } from '../lib/formato'

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const nombreMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
const eur = (n: number) => `${num(n, 2)} €`

/**
 * Avisos de los locales en el Dashboard (Luis, 28/12/2026): el mes vencido sin
 * cobrar, el mes de la subida de la renta y el contrato que se acaba.
 * Ver lib/locales.ts — avisosLocales().
 */
export default function AvisoLocales() {
  const locales = useColeccion<Local>(COL_LOCALES)
  const cobros = useColeccion<CobroLocal>(COL_COBROS_LOCALES)
  if (locales.cargando || cobros.cargando || locales.error || cobros.error) return null
  const avisos = avisosLocales(locales.datos, cobros.datos)
  if (!avisos.length) return null
  return (
    <div className="mb-6 space-y-2">
      {avisos.map(a => {
        const rojo = a.tipo === 'sin-cobrar'
        const falta = a.meses?.reduce((s, m) => {
          const p = previstoDelMes(a.local, m)
          const cobrado = cobros.datos.filter(c => c.localId === a.local.id && c.mes === m).reduce((x, c) => x + c.cobrado, 0)
          return s + p.aCobrar - cobrado
        }, 0) ?? 0
        return (
          <Link key={`${a.local.id}-${a.tipo}`} to="/locales"
            style={{ backgroundColor: rojo ? '#fef2f2' : '#fffbeb', borderColor: rojo ? '#fca5a5' : '#fcd34d', color: rojo ? '#7f1d1d' : '#78350f' }}
            className="flex items-start gap-3 rounded-xl border px-4 py-3 text-sm hover:opacity-90">
            <Store size={16} className="shrink-0 mt-0.5" />
            <span>
              <b>{a.local.nombre}</b>
              {a.tipo === 'sin-cobrar' && <> · sin cobrar: {a.meses!.map(nombreMes).join(', ')} · faltan <b>{eur(falta)}</b> (paga el día {a.local.diaPago})</>}
              {a.tipo === 'subida' && <> · este año toca subir la renta ({a.texto}). Pon la renta nueva en la ficha.</>}
              {a.tipo === 'fin-contrato' && <> · el contrato se acaba el <b>{formatDate(a.texto)}</b>.</>}
            </span>
          </Link>
        )
      })}
    </div>
  )
}
