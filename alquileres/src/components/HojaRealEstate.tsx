import { num, numSuelto } from '../lib/formato'
import { cuentasFila, type BloqueLista } from '../lib/tarifaRealEstate'

/**
 * Una cara de la lista para Real Estate (pages/TarifaRealEstate.tsx): dos
 * listas lado a lado, en milímetros de A4 apaisado, con los colores del Excel
 * de Luis. Va aparte de la pantalla para poder pintarla también fuera de ella.
 */

export const CSS = `
.lre-hoja { width: 297mm; height: 210mm; box-sizing: border-box; padding: 6mm; background: #fff;
  display: flex; gap: 4mm; font-family: Calibri, Arial, Helvetica, sans-serif; color: #000; }
.lre-bloque { flex: 1 1 0; min-width: 0; border: 0.6mm solid #000; display: flex; flex-direction: column; }
.lre-vacio { flex: 1 1 0; }
.lre-bloque table { width: 100%; border-collapse: collapse; table-layout: fixed; }
.lre-bloque td, .lre-bloque th { border: 0.2mm solid #555; padding: 0 0.6mm; font-size: 7.6pt; height: 5.9mm;
  text-align: right; white-space: nowrap; overflow: hidden; }
.lre-bloque th { font-size: 6.6pt; font-weight: bold; text-align: center; white-space: normal; line-height: 1.05; height: 8mm; }
.lre-titulo { font-family: 'Algerian', 'Copperplate Gothic Bold', 'Copperplate', Georgia, serif; font-weight: bold;
  font-size: 17pt; text-align: center; padding: 1.6mm 0; border-bottom: 0.4mm solid #000; letter-spacing: 0.3mm; }
.lre-banda { display: flex; border-bottom: 0.3mm solid #000; font-weight: bold; font-size: 8.4pt; }
.lre-banda > div { padding: 0.8mm 1.5mm; }
.lre-banda .lre-dto { flex: 1; text-align: center; }
.lre-banda .lre-rev { background: #fff6a8; border-left: 0.3mm solid #000; text-align: center; min-width: 38mm; }
.lre-sub { text-align: center; font-weight: bold; font-size: 8.4pt; padding: 0.8mm; border-bottom: 0.3mm solid #000; }
.lre-tipo td { background: #fff6a8; font-weight: bold; text-align: left; font-size: 7.8pt; }
.lre-tipo .lre-subida { text-align: right; font-weight: normal; font-size: 6.8pt; }
.lre-bloque td.lre-et { text-align: left; font-weight: bold; }
.lre-directo td { background: #fff6a8; font-weight: bold; font-size: 7pt; }
.lre-directo td.lre-neg { text-align: center; }
.lre-pie { font-size: 6.4pt; padding: 1mm 1.5mm; margin-top: auto; border-top: 0.3mm solid #000; }
.lre-verano .lre-titulo, .lre-verano .lre-sub { background: #c4e3a3; }
.lre-invierno .lre-titulo, .lre-invierno .lre-sub { background: #ebc4c3; }
.lre-oferta .lre-titulo, .lre-oferta .lre-sub { background: #ffd970; }
.lre-verano .c-ant { background: #f3f7eb; } .lre-verano .c-act { background: #c4e3a3; font-weight: bold; }
.lre-invierno .c-ant { background: #eaf0f7; } .lre-invierno .c-act { background: #f2d6d5; font-weight: bold; }
.lre-oferta .c-ant { background: #f2f2f2; } .lre-oferta .c-act { background: #ffd970; font-weight: bold; }
.lre-verano td.lre-et { background: #fef3ec; } .lre-invierno td.lre-et { background: #fef3ec; }
.lre-oferta td.lre-et { background: #fff2cc; }
.c-lim { background: #fde6d2; } .c-tot { background: #d4ecf2; font-weight: bold; }
.c-re { background: #e0d8ea; } .c-bk { background: #e8efd6; } .c-web { background: #9fe5a3; font-weight: bold; }
.c-dia { background: #fff; }
.lre-bloque tr.lre-directo td { background: #fff6a8; }
`

export const PRINT_CSS = `
@page { size: A4 landscape; margin: 0; }
html, body { margin: 0; padding: 0; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.lre-hoja { page-break-after: always; break-after: page; }
.lre-hoja:last-child { page-break-after: auto; break-after: auto; }
`

const eu = (n: number) => `${numSuelto(Math.round(n * 100) / 100)} €`

export function Bloque({ b, revisado }: { b: BloqueLista; revisado: string }) {
  return (
    <div className={`lre-bloque lre-${b.tono}`}>
      <div className="lre-titulo">{b.titulo}</div>
      <div className="lre-banda">
        <div className="lre-dto">DESCUENTO DEL 10 % PARA PAGOS EN EFECTIVO</div>
        <div className="lre-rev">REVISADO {revisado}</div>
      </div>
      <div className="lre-sub">{b.subtitulo}</div>
      <table>
        <colgroup>
          {/* Anchos a medida: «Web publicar» y «Total propiedad» llevan miles con decimales. */}
          {[19, 8, 8, 4.5, 6.5, 6.5, 8, 7.5, 7.5, 9, 6.5, 8.5].map((w, i) => <col key={i} style={{ width: `${w}%` }} />)}
        </colgroup>
        <thead>
          <tr>
            <th className="lre-et" />
            <th className="c-ant">{b.colAnterior}</th>
            <th className="c-act">{b.colActual}</th>
            <th>Días</th>
            <th>€ día neto s/l</th>
            <th className="c-lim">Limpieza</th>
            <th className="c-tot">Total propiedad</th>
            <th className="c-re">Real Estate 15 %</th>
            <th className="c-bk">Booking 15 %</th>
            <th className="c-web">Web publicar</th>
            <th className="c-lim">Limpieza</th>
            <th className="c-dia">Total € día incl. limp.</th>
          </tr>
        </thead>
        <tbody>
          {b.tablas.map(t => {
            const conAnterior = t.filas.filter(f => !f.directo && f.anterior)
            const subida = conAnterior.length
              ? conAnterior.reduce((s, f) => s + (f.actual / f.anterior! - 1), 0) / conAnterior.length * 100
              : null
            return [
              <tr key={`${t.tipo}-t`} className="lre-tipo">
                <td colSpan={8}>{t.nombre} · {t.aptos} · Vacacional</td>
                <td colSpan={4} className="lre-subida">
                  {subida !== null && Math.abs(subida) >= 0.05
                    ? `${subida > 0 ? '+' : '−'}${num(Math.abs(subida), 1)} % sobre ${b.colAnterior.toLowerCase()}` : ''}
                </td>
              </tr>,
              ...t.filas.map(f => {
                const c = cuentasFila(f)
                if (!f.actual) return null
                return (
                  <tr key={`${t.tipo}-${f.etiqueta}`} className={f.directo ? 'lre-directo' : ''}>
                    <td className="lre-et">{f.etiqueta}</td>
                    <td className="c-ant">{f.anterior ? eu(f.anterior) : '—'}</td>
                    <td className="c-act">{eu(f.actual)}</td>
                    <td>{f.dias}</td>
                    <td>{num(c.netoDia, 2)}</td>
                    <td className="c-lim">{eu(f.limpieza)}</td>
                    <td className="c-tot">{eu(c.totalPropiedad)}</td>
                    {f.directo ? (
                      <td colSpan={5} className="lre-neg">Pago en efectivo · negociamos opciones</td>
                    ) : (<>
                      <td className="c-re">{eu(c.realEstate)}</td>
                      <td className="c-bk">{eu(c.booking)}</td>
                      <td className="c-web">{t.tipo === '3BR' ? '—' : eu(c.web)}</td>
                      <td className="c-lim">{f.pacto ? 'incl.' : eu(f.limpieza)}</td>
                      <td className="c-dia">{num(c.totalDia, 1)}</td>
                    </>)}
                  </tr>
                )
              }),
            ]
          })}
        </tbody>
      </table>
      <div className="lre-pie">
        {b.pacto
          ? <>Web publicar = (precio + limpieza) × 1,30: Real Estate 15 % + Booking 15 % sobre precio + limpieza, con la limpieza incluida (desde el 18/11/2026).</>
          : <>Web publicar = precio + Real Estate 15 % + Booking 15 % (sobre el precio, sin la limpieza). La limpieza se cobra aparte.</>}
        {' '}Total € día = (precio + Real Estate + limpieza) ÷ días.
      </div>
    </div>
  )
}

export function Hoja({ bloques, revisado }: { bloques: BloqueLista[]; revisado: string }) {
  return (
    <div className="lre-hoja">
      {bloques.map(b => <Bloque key={b.clave} b={b} revisado={revisado} />)}
      {bloques.length === 1 && <div className="lre-vacio" />}
    </div>
  )
}
