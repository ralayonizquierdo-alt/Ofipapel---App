// Factura resumida (Rober, 2/1/2027): el formato FACTGLO1.FRX de GeminisWin, una línea por albarán (fecha, nº de
// albarán, oficina e importe) en vez del detalle de artículos. Al final, el desglose por tipo de IGIC y el TOTAL; en
// las páginas que no son la última, «Suma y Sigue». Mismos datos que la factura normal (copia de GeminisWin).
//
// Posiciones sacadas del .FRX (1/10000 de pulgada → mm). Bandas del informe: cabecera de factura (se repite en cada
// página), una fila por albarán y pie de página fijo abajo. No se pintan las 4 fotos de tienda del pie (of1…of6.tif):
// no están en el ERP. Los faxes tampoco (Rober, 20/12/2026: solo teléfono, sin fax).

import { jsPDF } from 'jspdf'
import { supabase } from '../../lib/supabase'
import { cargarFacturaGw, codigoBarras, imagen, type FacturaGw, type RefFacturaGw } from './facturaGwPdf'

interface Fila {
  oficina: string
  oficinaNombre: string
  id: number
  fecha: string | null
  total: number
}

export interface FacturaResumida extends FacturaGw {
  telefono: string
  vendedor: string
  filas: Fila[]
}

const n = (v: unknown) => Number(v ?? 0) || 0
const num = (v: number, dec = 2) => v.toLocaleString('de-DE', { minimumFractionDigits: dec, maximumFractionDigits: dec })
const fecha = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '')
const r2 = (v: number) => Math.round(v * 100) / 100

export async function cargarFacturaResumida(ref: RefFacturaGw): Promise<FacturaResumida> {
  const f = await cargarFacturaGw(ref)
  const [vs, fac, cli] = await Promise.all([
    supabase.from('gw_venta').select('oficina, id_venta, fecha, total').eq('factura_oficina', ref.oficina).eq('factura_id', ref.id_factura).order('id_venta'),
    supabase.from('gw_factura').select('vendedor_codigo').eq('oficina', ref.oficina).eq('id_factura', ref.id_factura).maybeSingle(),
    supabase.from('cliente').select('telefono_fijo, telefono_movil').eq('codigo', f.clienteCodigo).maybeSingle(),
  ])
  if (vs.error) throw new Error(vs.error.message)
  const ofis = [...new Set((vs.data ?? []).map((v) => v.oficina))]
  const { data: tt } = ofis.length ? await supabase.from('tienda_terminal').select('codigo, descripcion').in('codigo', ofis) : { data: [] }
  const nom = new Map((tt ?? []).map((t) => [t.codigo as string, (t.descripcion as string | null) ?? '']))
  const c = (cli.data ?? {}) as { telefono_fijo?: string | null; telefono_movil?: string | null }
  return {
    ...f,
    telefono: c.telefono_fijo || c.telefono_movil || '',
    vendedor: ((fac.data ?? {}) as { vendedor_codigo?: string | null }).vendedor_codigo ?? '',
    filas: (vs.data ?? []).map((v) => ({ oficina: v.oficina, oficinaNombre: nom.get(v.oficina) ?? '', id: v.id_venta, fecha: v.fecha, total: n(v.total) })),
  }
}

export const nombrePdfResumida = (f: FacturaResumida) =>
  `Factura resumida ${f.numero}${f.nombre ? ` ${f.nombre.replace(/[^\w áéíóúñÁÉÍÓÚÑ.-]/g, '').trim().slice(0, 40)}` : ''}.pdf`

const u = (v: number) => v * 0.00254
const OX = 4.2
const OY = 4.2
const CAB = { ini: 5417, alto: 35417, arriba: 3334 } // cabecera de factura; «arriba» = cabecera de página (vacía)
const FILA = u(1875)
const PIE = { ini: 50417, alto: 49375 }
const PIE_Y = 297 - 4.1 - u(PIE.alto)

export async function facturaResumidaPdf(facturas: FacturaResumida[]): Promise<Blob> {
  const [lopd, logo, residuos] = await Promise.all([
    supabase.from('parametro').select('valor').eq('clave', 'tpv.texto_lopd').maybeSingle(),
    imagen(`${import.meta.env.BASE_URL}marca/logo-ofipapel.png`),
    imagen(`${import.meta.env.BASE_URL}marca/residuos.jpg`),
  ])
  const v = ((lopd.data ?? {}) as { valor?: unknown }).valor
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  facturas.forEach((f, i) => pintar(doc, f, logo, residuos, typeof v === 'string' ? v.trim() : '', i === 0))
  return doc.output('blob')
}

function pintar(doc: jsPDF, f: FacturaResumida, logo: string | null, residuos: string | null, lopd: string, primera: boolean) {
  const X = (mm: number) => OX + mm
  const txt = (t: string | string[], x: number, y: number, o?: { align?: 'left' | 'right' | 'center' }) => doc.text(t, X(x), y, o)
  const fuente = (fam: 'courier' | 'helvetica', est: 'normal' | 'bold', tam: number) => doc.setFont(fam, est).setFontSize(tam).setTextColor(0)
  const base = (top: number, tam = 10) => top + tam * 0.3
  const der = (t: string, hpos: number, ancho: number, top: number, tam = 10) => txt(t, u(hpos + ancho) - 0.3, base(top, tam), { align: 'right' })
  const raya = (x: number, y: number, w: number) => doc.setDrawColor(0).setLineWidth(0.25).line(X(x), y, X(x + w), y)
  const caja = (x: number, y: number, w: number, h: number) => doc.setDrawColor(0).setLineWidth(0.25).rect(X(x), y, w, h)
  const corta = (t: string, w: number) => (doc.splitTextToSize(t, u(w)) as string[])[0] ?? ''
  const hy = (v: number) => OY + u(CAB.arriba) + u(v - CAB.ini)
  const fy = (v: number) => PIE_Y + u(v - PIE.ini)

  const porPagina = Math.max(1, Math.floor((PIE_Y - (OY + u(CAB.arriba + CAB.alto))) / FILA))
  const trozos: Fila[][] = []
  for (let i = 0; i < f.filas.length; i += porPagina) trozos.push(f.filas.slice(i, i + porPagina))
  if (!trozos.length) trozos.push([])
  const barras = codigoBarras(String(f.numero))
  let suma = 0

  trozos.forEach((filas, p) => {
    if (!primera || p > 0) doc.addPage()
    const ultima = p === trozos.length - 1
    // Cabecera.
    if (logo) {
      const im = doc.getImageProperties(logo)
      const w = u(22604), h = u(9895), k = Math.min(w / im.width, h / im.height)
      doc.addImage(logo, 'PNG', X(u(2500)) + (w - im.width * k) / 2, hy(5729) + (h - im.height * k) / 2, im.width * k, im.height * k)
    }
    fuente('helvetica', 'bold', 10)
    ;['SUMINISTROS DE OFICINA OFIPAPEL, S.L.', 'C.I.F.: B-38381653', 'BULEVAR CHAJOFE, 4 EDF. OFIPAPEL', '38650 - LOS CRISTIANOS - TENERIFE'].forEach((t, i) =>
      txt(t, u(25625 + 28229 / 2), base(hy(7396)) + i * 4.2, { align: 'center' }),
    )
    // Sin las líneas de fax, los contactos van juntos y centrados en el hueco que ocupaban (Rober, 2/1/2027).
    {
      const paso = 4.2
      const y0 = hy(8300)
      txt('Tel. CENTRAL: 922 753 520', u(58333), base(y0))
      txt('ofipapelsl@ofipapelsl.com', u(58333), base(y0 + paso))
      raya(u(58229), y0 + 2 * paso + 0.2, u(18333))
      txt('Tel. PEDIDOS: 922 750 050', u(58333), base(y0 + 2 * paso + 1.2))
      txt('pedidos@ofipapelsl.com', u(58333), base(y0 + 3 * paso + 1.2))
    }
    fuente('helvetica', 'bold', 12)
    txt('www.ofipapel.org', u(5521), base(hy(15625), 12))
    // Recuadros de nº, fecha y código de cliente.
    caja(u(2604), hy(19479), u(12604), u(1979))
    caja(u(2604), hy(21562), u(12604), u(3333))
    caja(u(21458), hy(19479), u(12604), u(1979))
    caja(u(21458), hy(21562), u(12604), u(3333))
    caja(u(2604), hy(26250), u(12604), u(1979))
    caja(u(2708), hy(28333), u(12604), u(3333))
    fuente('helvetica', 'normal', 10)
    txt('Nº DOCUMENTO', u(3542), base(hy(19688)))
    txt('FECHA', u(25000), base(hy(19688)))
    txt('COD. CLIENTE', u(4271), base(hy(26458)))
    fuente('helvetica', 'normal', 12)
    txt(String(f.numero), u(3750), base(hy(21979), 12))
    fuente('courier', 'normal', 10)
    txt(fecha(f.fecha), u(22396), base(hy(22188)))
    txt(f.clienteCodigo.trim(), u(4375), base(hy(29167)))
    fuente('helvetica', 'bold', 24)
    txt('FACTURA', u(20104), base(hy(27708), 24))
    // Cliente.
    caja(u(39479), hy(19479), u(37604), u(12604))
    fuente('courier', 'normal', 10)
    const cx = u(40521)
    txt(corta(f.nombre, 34896), cx, base(hy(20312)))
    txt(corta(f.razonSocial, 34896), cx, base(hy(22083)))
    txt(corta(f.nif, 16875), cx, base(hy(23854)))
    txt(corta(f.direccion, 34792), cx, base(hy(25625)))
    txt(corta(f.telefono, 24375), cx, base(hy(27396)))
    txt(f.codigoPostal, cx, base(hy(29167)))
    txt(corta(f.poblacion, 23438), u(46979), base(hy(29167)))
    txt('Observaciones:', u(521), base(hy(31979)))
    fuente('helvetica', 'normal', 10)
    if (f.vendedor) txt(`Comercial: ${f.vendedor}`, u(52000), base(hy(35000)))
    fuente('courier', 'normal', 10)
    txt(`Página: ${p + 1}/${trozos.length}`, u(77604), base(hy(35000)), { align: 'right' })
    raya(0, hy(37500), u(78958))
    raya(0, hy(37708), u(78958))
    fuente('helvetica', 'normal', 10)
    txt('FECHA', u(4062), base(hy(37917)))
    txt('Nº ALBARAN', u(15000), base(hy(37917)))
    txt('OFICINA', u(34896), base(hy(37917)))
    txt('IMPORTE', u(70938), base(hy(37917)))
    raya(0, hy(39688), u(78958))
    raya(0, hy(39896), u(78958))

    // Una fila por albarán.
    let y = OY + u(CAB.arriba + CAB.alto)
    fuente('courier', 'normal', 10)
    for (const a of filas) {
      txt(fecha(a.fecha), u(3229), base(y))
      der(String(a.id), 13542, 10625, y)
      txt(a.oficina, u(30833), base(y))
      txt(corta(`-${a.oficinaNombre}`, 21771), u(33646), base(y))
      der(num(a.total, 3), 63021, 14583, y)
      suma += a.total
      y += FILA
    }

    // Pie de página.
    fuente('helvetica', 'bold', 10)
    txt(`Forma de Pago: ${f.formaPago}`, u(2083), base(fy(51354)))
    txt('Cuenta Bancaria Ofipapel SL: IBAN ES04 0049 5740 4522 1661 5740', u(2083), base(fy(53021)))
    caja(u(2500), fy(55104), u(27604), u(13854))
    raya(u(2500), fy(58646), u(27604))
    fuente('helvetica', 'normal', 10)
    txt('RECIBÍ ORIGINAL', u(3542), base(fy(55938)))
    txt('Fecha ___/___/___', u(16354), base(fy(55938)))
    txt('FIRMA Y SELLO', u(10208), base(fy(59062)))
    raya(u(10208), base(fy(59062)) + 0.6, doc.getTextWidth('FIRMA Y SELLO'))
    caja(u(57500), fy(58438), u(20104), u(8854))
    if (ultima) {
      fuente('helvetica', 'normal', 10)
      txt('Subtotal:', u(63438), base(fy(50625)))
      der(num(suma), 67188, 10000, fy(50521))
      if (f.totalDto) {
        fuente('courier', 'normal', 10)
        txt('Dto.(%):', u(57396), base(fy(52500)))
        der(num(f.dtoPct), 62083, 6250, fy(52500))
        fuente('helvetica', 'normal', 10)
        der(num(f.totalDto), 68125, 9062, fy(52396))
        txt('Base imp.:', u(62500), base(fy(54271)))
        der(num(f.subtotal - f.totalDto), 68125, 9062, fy(54271))
        txt('Igic:', u(62500), base(fy(56250)))
        der(num(f.totalIgic), 68125, 9062, fy(56042))
      }
      // Desglose por tipo de IGIC (hasta 5 tipos, los que lleva la factura).
      fuente('helvetica', 'normal', 10)
      txt('BASE IMP.', u(34271), base(fy(57500)))
      txt('%', u(43750), base(fy(57500)))
      txt('IMPORTE', u(46875), base(fy(57500)))
      raya(u(33438), fy(59375), u(19688))
      const tipos = new Map<number, number>()
      for (const a of f.albaranes) for (const l of a.lineas) tipos.set(l.igic, (tipos.get(l.igic) ?? 0) + l.base)
      const usados = [...tipos.entries()].filter(([, b]) => Math.abs(b) > 0.004).sort(([p1], [p2]) => p1 - p2).slice(0, 5)
      fuente('courier', 'normal', 10)
      const TOP = [59896, 61667, 63438, 65208, 66979]
      usados.forEach(([pct, b], i) => {
        der(num(b), 33542, 7292, fy(TOP[i]))
        der(num(pct, 1), 41875, 3854, fy(TOP[i]))
        der(num(r2((b * pct) / 100)), 45521, 7396, fy(TOP[i]))
      })
      fuente('helvetica', 'bold', 20)
      txt('TOTAL', u(66458), base(fy(58750), 20))
      fuente('courier', 'bold', 20)
      der(num(f.total, 3), 58854, 17604, fy(62500), 20)
      if (residuos) doc.addImage(residuos, 'JPEG', X(u(27812)), fy(83854), u(1354), u(1354))
      fuente('helvetica', 'normal', 10)
      txt('Gestor de Residuos RNP-0674-IC', u(29792), base(fy(83750)))
    } else {
      fuente('courier', 'normal', 10)
      txt('Suma y Sigue:', u(57396), base(fy(61146)))
      fuente('helvetica', 'normal', 10)
      der(num(suma, 3), 64792, 12708, fy(61146))
    }
    fuente('helvetica', 'normal', 9)
    txt('R.M. de S/C de Tenerife Hoja TF-10655 - Tomo 1705, Folio142 Secc. Gral. - SUMINISTRO DE OFICINA OFIPAPEL S.L. CIF:B-38381653', u(729), base(fy(81875), 9))
    if (lopd) {
      fuente('helvetica', 'normal', 8)
      txt((doc.splitTextToSize(lopd, u(78229)) as string[]).slice(0, 6), u(417), base(fy(86042), 8))
    }
    if (barras) doc.addImage(barras, 'PNG', X(u(55521)), fy(92396), u(12500), u(6354) * 0.75)
  })
}
