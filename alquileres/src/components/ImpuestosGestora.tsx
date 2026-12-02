import { impuestosGestora, type ModoIrpf } from '../lib/controlArenal'
import { useRecordado } from '../lib/recordado'
import { num } from '../lib/formato'

const eur = (n: number) => `${num(n, 2)} €`
const menos = (n: number) => (n === 0 ? '0,00 €' : `−${num(n, 2)} €`)

/**
 * «Impuestos y ganancia real», el mismo cuadro para cada gestora. Arriba, por
 * dónde llega el neto (transferencia, efectivo); el IRPF, en porcentaje o en
 * importe (Luis, 02/12/2026).
 */
export default function ImpuestosGestora({ clave, transferencia, efectivo, pendiente = 0, gastos, textoGastos }: {
  /** Con qué nombre se recuerda el IRPF de esta gestora. */
  clave: string
  transferencia: number
  efectivo: number
  pendiente?: number
  gastos: number
  textoGastos: string
}) {
  const [modo, setModo] = useRecordado<ModoIrpf>(`${clave}.irpfModo`, '%')
  const [tipo, setTipo] = useRecordado<number>(`${clave}.irpf`, 0)
  const [importe, setImporte] = useRecordado<number>(`${clave}.irpfImporte`, 0)
  const valor = modo === '%' ? tipo : importe
  const imp = impuestosGestora(transferencia + efectivo + pendiente, gastos, modo, valor)

  const cambia = (texto: string) => {
    const n = Math.max(0, Number(texto) || 0)
    if (modo === '%') setTipo(Math.min(60, n))
    else setImporte(n)
  }
  const celda = 'py-2 px-2 pr-4 text-right whitespace-nowrap tabular-nums'
  const textoIrpf = modo === '%'
    ? `IRPF al ${num(tipo || 0, tipo % 1 ? 1 : 0)} %`
    : `IRPF (importe${imp.baseIrpf && importe ? `, el ${num(importe / imp.baseIrpf * 100, 1)} % de la base` : ''})`

  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden max-w-xl">
      <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 flex-wrap">
        <p className="text-sm font-semibold text-slate-700">Impuestos y ganancia real</p>
        <div className="flex items-center gap-2 text-sm text-slate-700 print:hidden">
          <label htmlFor={`${clave}-irpf`}>IRPF</label>
          <input id={`${clave}-irpf`} type="number" min={0} max={modo === '%' ? 60 : undefined}
            step={modo === '%' ? 0.5 : 0.01} value={valor || ''} placeholder="0"
            onChange={e => cambia(e.target.value)}
            className="w-28 border border-slate-300 rounded px-2 py-1 text-right bg-white" />
          <div className="flex rounded border border-slate-300 overflow-hidden">
            {(['%', '€'] as const).map(m => (
              <button key={m} type="button" onClick={() => setModo(m)} aria-pressed={modo === m}
                title={m === '%' ? 'IRPF en porcentaje' : 'IRPF en importe'}
                className={`px-3 py-1 font-semibold ${modo === m ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>
                {m}
              </button>
            ))}
          </div>
        </div>
      </div>
      <table className="w-full text-sm">
        <tbody>
          <tr className="border-b border-slate-100 font-semibold text-blue-700"><td className="py-2 px-4">Por transferencia</td><td className={celda}>{eur(transferencia)}</td></tr>
          <tr className="border-b border-slate-100 font-semibold text-red-600"><td className="py-2 px-4">En efectivo</td><td className={celda}>{eur(efectivo)}</td></tr>
          {pendiente > 0 && (
            <tr className="border-b border-slate-100 text-amber-700"><td className="py-2 px-4">Pendiente de cobro</td><td className={celda}>{eur(pendiente)}</td></tr>
          )}
          <tr className="border-b border-slate-200 bg-slate-50 font-semibold"><td className="py-2 px-4">Neto que te llega</td><td className={celda}>{eur(imp.neto)}</td></tr>
          <tr className="border-b border-slate-100 text-red-700"><td className="py-2 px-4">IGIC 7 % sobre el neto</td><td className={celda}>{menos(imp.igic)}</td></tr>
          <tr className="border-b border-slate-100 text-red-700"><td className="py-2 px-4">{textoGastos}</td><td className={celda}>{menos(imp.gastos)}</td></tr>
          <tr className="border-b border-slate-100 text-slate-500"><td className="py-2 px-4">Base para el IRPF</td><td className={celda}>{eur(imp.baseIrpf)}</td></tr>
          <tr className="border-b border-slate-100 text-red-700"><td className="py-2 px-4">{textoIrpf}</td><td className={celda}>{menos(imp.irpf)}</td></tr>
          <tr className="bg-green-50 font-bold text-green-800 text-base">
            <td className="py-3 px-4">Ganancia real</td><td className={celda}>{eur(imp.ganancia)}</td>
          </tr>
          <tr><td colSpan={2} className="px-4 py-2 text-xs text-slate-500">
            De cada 100 € que te llegan, te quedan {imp.neto ? num((imp.ganancia / imp.neto) * 100, 0) : '—'} € después de impuestos y gastos.
          </td></tr>
        </tbody>
      </table>
    </div>
  )
}
