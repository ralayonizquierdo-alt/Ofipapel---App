import { impuestosGestora, type ModoIrpf } from '../lib/controlArenal'
import { useRecordado } from '../lib/recordado'
import { num } from '../lib/formato'

const eur = (n: number) => `${num(n, 2)} €`
const menos = (n: number) => (n === 0 ? '0,00 €' : `−${num(n, 2)} €`)

/**
 * «Impuestos y ganancia real», el mismo cuadro para cada gestora. Arriba, por
 * dónde llega el neto (transferencia, efectivo); el IRPF, en porcentaje o en
 * importe, cada uno en su casilla (Luis, 02/12/2026).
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

  // Dos casillas enlazadas: manda la última en la que se escribió y la otra se
  // calcula (Luis, 02/12/2026).
  // Número y no texto: con texto, React borraba el cero al escribir «8500,05».
  const dos = (n: number) => Math.round(n * 100) / 100 || ''
  const tipoReal = modo === '%' ? tipo : imp.baseIrpf ? importe / imp.baseIrpf * 100 : 0
  const casillas = [
    { m: '%' as const, texto: 'IRPF en porcentaje', valor: modo === '%' ? tipo || '' : dos(tipoReal), pon: setTipo, paso: 0.5, ancho: 'w-20' },
    { m: '€' as const, texto: 'IRPF en importe', valor: modo === '€' ? importe || '' : dos(imp.irpf), pon: setImporte, paso: 0.01, ancho: 'w-28' },
  ]
  const celda = 'py-2 px-2 pr-4 text-right whitespace-nowrap tabular-nums'
  const textoIrpf = `IRPF al ${num(tipoReal, tipoReal % 1 ? 2 : 0)} %`

  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden max-w-xl">
      <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 flex-wrap">
        <p className="text-sm font-semibold text-slate-700">Impuestos y ganancia real</p>
        <div className="flex items-center gap-2 text-sm text-slate-700 print:hidden">
          <span>IRPF</span>
          {casillas.map(c => (
            <label key={c.m} className="flex items-center gap-1">
              <input type="number" min={0} max={c.m === '%' ? 100 : undefined} step={c.paso} value={c.valor} placeholder="0"
                aria-label={c.texto} title={`${c.texto}: escribe aquí y la otra casilla se calcula sola`}
                onChange={e => {
                  const n = Math.max(0, Number(e.target.value) || 0)
                  setModo(c.m)
                  c.pon(c.m === '%' ? Math.min(100, n) : n)
                }}
                className={`${c.ancho} border rounded px-2 py-1 text-right ${modo === c.m ? 'border-blue-500 bg-white font-semibold' : 'border-slate-300 bg-slate-50 text-slate-600'}`} />
              {c.m}
            </label>
          ))}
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
