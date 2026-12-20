// Factura de GeminisWin en A4, con el formato de su informe FACTGLO2.FRX (Rober, 20/12/2026: «que la impresión sea
// igual que la de Geminis»). Sirve para imprimir en papel o sacar el PDF para mandarlo por correo sin abrir GeminisWin.
//
// Los datos salen de la copia de GeminisWin en el ERP (gw_factura → gw_venta → gw_venta_linea), no de la tabla
// «factura» del ERP: las facturas se siguen emitiendo en GeminisWin. Es una copia fiel, no una factura nueva.
//
// Las posiciones se han sacado del propio .FRX (unidades de 1/10000 de pulgada → mm) y se respetan sus bandas:
//   · Cabecera de página (todas): logo y datos de Ofipapel, recuadro del cliente, «FACTURA», Nº, fecha, página y
//     cabecera de columnas.
//   · Cabecera de albarán: «Albarán Nº» y su fecha.
//   · Líneas: Referencia · Descripción · Cantidad · Precio · %Igic · Importe.
//   · Pie de albarán: subtotal del albarán (y su dto. de pie si lo tiene).
//   · Pie de factura (al final): observaciones, base imponible, descuento, desglose por tipo de IGIC, TOTAL, forma
//     de pago, IBAN, recuadro «RECIBÍ ORIGINAL» y código de barras del número.
//   · Pie de página: registro mercantil, gestor de residuos y texto LOPD (solo en la última página).
// Se hace en el navegador con jsPDF (sin servidor). Courier y Helvetica son las fuentes de serie del PDF, que
// equivalen a las Courier New y Arial del informe.

import { jsPDF } from 'jspdf'
import JsBarcode from 'jsbarcode'
import { supabase } from '../../lib/supabase'

export interface RefFacturaGw {
  oficina: string
  id_factura: number
}

interface Linea {
  codigo: string
  descripcion: string
  cantidad: number
  precio: number
  igic: number
  importe: number
  base: number
}

interface Albaran {
  id: number
  fecha: string | null
  subtotal: number
  dtoPie: number
  totalDtoPie: number
  base: number
  lineas: Linea[]
}

export interface FacturaGw {
  oficina: string
  id: number
  numero: number
  fecha: string | null
  clienteCodigo: string
  nombre: string
  razonSocial: string
  nif: string
  direccion: string
  codigoPostal: string
  poblacion: string
  formaPago: string
  subtotal: number
  dtoPct: number
  totalDto: number
  totalIgic: number
  total: number
  albaranes: Albaran[]
}

const n = (v: unknown) => Number(v ?? 0) || 0
// Las máscaras del informe (9,999.99) agrupan también los miles de 4 cifras; es-ES no lo hace, de-DE sí.
const num = (v: number, dec = 2) => v.toLocaleString('de-DE', { minimumFractionDigits: dec, maximumFractionDigits: dec })
const fecha = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '')
const r2 = (v: number) => Math.round(v * 100) / 100

/** Lee una factura de la copia de GeminisWin con sus albaranes y líneas. */
export async function cargarFacturaGw(ref: RefFacturaGw): Promise<FacturaGw> {
  const { data: f, error } = await supabase.from('gw_factura').select('*').eq('oficina', ref.oficina).eq('id_factura', ref.id_factura).maybeSingle()
  if (error) throw new Error(error.message)
  if (!f) throw new Error('No está la factura en la copia de GeminisWin.')
  const { data: ventas, error: e2 } = await supabase
    .from('gw_venta')
    .select('oficina, id_venta, fecha, subtotal, descuento_pie, total_descuento_pie, base')
    .eq('factura_oficina', ref.oficina)
    .eq('factura_id', ref.id_factura)
    .order('id_venta')
  if (e2) throw new Error(e2.message)
  const vs = ventas ?? []
  const ids = vs.map((v) => v.id_venta)
  const [lin, cli, fp] = await Promise.all([
    ids.length
      ? supabase
          .from('gw_venta_linea')
          .select('oficina, id_venta, linea, codigo_venta, articulo_codigo, descripcion, cantidad, total_unidades, pvp, subtotal, igic, total_base')
          .in('id_venta', ids)
          .order('linea')
      : Promise.resolve({ data: [], error: null }),
    supabase.from('cliente').select('razon_social, direccion, codigo_postal, poblacion').eq('codigo', f.cliente_codigo).maybeSingle(),
    f.forma_pago ? supabase.from('forma_pago').select('descripcion').eq('codigo', f.forma_pago).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ])
  if (lin.error) throw new Error(lin.error.message)
  const c = (cli.data ?? {}) as Record<string, string | null>
  const albaranes: Albaran[] = vs.map((v) => ({
    id: v.id_venta,
    fecha: v.fecha,
    subtotal: n(v.subtotal),
    dtoPie: n(v.descuento_pie),
    totalDtoPie: n(v.total_descuento_pie),
    base: n(v.base),
    lineas: (lin.data ?? [])
      .filter((l) => l.id_venta === v.id_venta && l.oficina === v.oficina)
      .map((l) => ({
        codigo: l.codigo_venta || l.articulo_codigo || '',
        descripcion: l.descripcion ?? '',
        cantidad: n(l.total_unidades ?? l.cantidad),
        precio: n(l.pvp),
        igic: n(l.igic),
        importe: n(l.subtotal),
        base: n(l.total_base ?? l.subtotal),
      })),
  }))
  if (!albaranes.some((a) => a.lineas.length)) throw new Error(`La factura ${f.numero} no tiene líneas en la copia de GeminisWin: imprímela desde GeminisWin.`)
  return {
    oficina: f.oficina,
    id: f.id_factura,
    numero: f.numero,
    fecha: f.fecha,
    clienteCodigo: f.cliente_codigo ?? '',
    nombre: f.nombre ?? '',
    razonSocial: c.razon_social ?? '',
    nif: f.nif ?? '',
    direccion: c.direccion ?? '',
    codigoPostal: c.codigo_postal ?? '',
    poblacion: c.poblacion ?? '',
    formaPago: ((fp.data ?? {}) as { descripcion?: string | null }).descripcion ?? f.forma_pago ?? '',
    subtotal: n(f.subtotal ?? f.total_bases),
    dtoPct: n(f.descuento_pie),
    totalDto: n(f.total_descuento),
    totalIgic: n(f.total_igic),
    total: n(f.total),
    albaranes,
  }
}

export async function imagen(url: string): Promise<string | null> {
  try {
    const r = await fetch(url)
    if (!r.ok) return null
    const b = await r.blob()
    return await new Promise((ok) => {
      const fr = new FileReader()
      fr.onload = () => ok(String(fr.result))
      fr.onerror = () => ok(null)
      fr.readAsDataURL(b)
    })
  } catch {
    return null
  }
}

/** Código de barras (CODE128) del número de factura, como el BarcodeToImg del informe. */
export function codigoBarras(texto: string): string | null {
  try {
    const c = document.createElement('canvas')
    JsBarcode(c, texto, { format: 'CODE39', text: `*${texto}*`, displayValue: true, fontSize: 16, textMargin: 2, margin: 0, height: 60, width: 2, lineColor: '#000' })
    return c.toDataURL('image/png')
  } catch {
    return null
  }
}

export const nombrePdfFacturaGw = (f: FacturaGw) =>
  `Factura ${f.numero}${f.nombre ? ` ${f.nombre.replace(/[^\w áéíóúñÁÉÍÓÚÑ.-]/g, '').trim().slice(0, 40)}` : ''}.pdf`

// Unidades del .FRX (1/10000 de pulgada) → mm.
const u = (v: number) => v * 0.00254
// Márgenes del papel: medidos sobre la 1106233 impresa a PDF desde GeminisWin (20/12/2026).
const OX = 4.2
const OY = 4.2
// Bandas: dónde empieza cada una en el diseño del .FRX (incluye las barras de banda) y su alto.
const CAB_PAG = { ini: 0, alto: 28542 }
const CAB_ALB = { ini: 32708, alto: 1980 }
const LINEA = { ini: 36771, alto: 1875 } // la banda mide 3750 pero la 2.ª fila (canon) se quita si va en blanco
const PIE_ALB = { ini: 42604, alto: 4375 }
const PIE_FAC = { ini: 49062, alto: 39896 }
const PIE_PAG = { ini: 91041, alto: 9792 }
const PIE_PAG_Y = 297 - 4.1 - u(PIE_PAG.alto)
const INTERLINEA = 4.23 // Courier New 10 al estirarse la descripción

type Empresa = { nombre: string; cif: string; direccion: string; cp: string; poblacion: string; provincia: string; tel: string }

/** PDF con una o varias facturas (cada una empieza en página nueva y lleva su propia numeración de páginas). */
export async function facturaGwPdf(facturas: FacturaGw[]): Promise<Blob> {
  const [emp, lopd, logo, residuos] = await Promise.all([
    supabase.from('empresa').select('nombre, cif, direccion, codigo_postal, poblacion, provincia_codigo, telefono_fijo').order('codigo').limit(1).maybeSingle(),
    supabase.from('parametro').select('valor').eq('clave', 'tpv.texto_lopd').maybeSingle(),
    imagen(`${import.meta.env.BASE_URL}marca/logo-ofipapel.png`),
    imagen(`${import.meta.env.BASE_URL}marca/residuos.jpg`),
  ])
  const e0 = (emp.data ?? {}) as Record<string, string | null>
  let provincia = ''
  if (e0.provincia_codigo) {
    const { data } = await supabase.from('provincia').select('nombre').eq('codigo', e0.provincia_codigo).maybeSingle()
    provincia = (data as { nombre?: string } | null)?.nombre ?? ''
  }
  const emp1: Empresa = {
    nombre: e0.nombre ?? 'SUMINISTROS DE OFICINA OFIPAPEL,S.L.',
    cif: e0.cif ?? 'B38381653',
    direccion: e0.direccion ?? 'Bulevar Chajofe, 4',
    cp: e0.codigo_postal ?? '38650',
    poblacion: e0.poblacion ?? 'Los Cristianos',
    provincia: provincia || 'S/C De Tenerife',
    tel: e0.telefono_fijo ?? '',
  }
  const textoLopd = ((lopd.data ?? {}) as { valor?: unknown }).valor
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  let primera = true
  for (const f of facturas) {
    pintarFactura(doc, f, emp1, logo, residuos, typeof textoLopd === 'string' ? textoLopd.trim() : '', primera)
    primera = false
  }
  return doc.output('blob')
}

function pintarFactura(doc: jsPDF, f: FacturaGw, emp: Empresa, logo: string | null, residuos: string | null, lopd: string, primera: boolean) {
  const X = (mm: number) => OX + mm
  const txt = (t: string | string[], x: number, y: number, o?: { align?: 'left' | 'right' | 'center' }) => doc.text(t, X(x), y, o)
  const fuente = (familia: 'courier' | 'helvetica', estilo: 'normal' | 'bold' | 'italic' | 'bolditalic', tam: number) =>
    doc.setFont(familia, estilo).setFontSize(tam).setTextColor(0)
  // Línea base de un texto dentro de una caja del .FRX que empieza en «top».
  const base = (top: number, tam = 10) => top + tam * 0.3
  // Número alineado a la derecha de su caja (hpos + ancho), como los campos numéricos del informe.
  const derecha = (t: string, hpos: number, ancho: number, top: number, tam = 10) => txt(t, u(hpos + ancho) - 0.3, base(top, tam), { align: 'right' })
  const linea = (x1: number, y1: number, x2: number, y2: number) => doc.setDrawColor(0).setLineWidth(0.25).line(X(x1), y1, X(x2), y2)

  const paginas: number[] = []
  let y = 0

  const nuevaPagina = () => {
    if (!primera || paginas.length > 0) doc.addPage()
    paginas.push(doc.getNumberOfPages())
    cabeceraPagina()
    // La raya de arriba del pie de página sale en todas; el resto, solo en la última.
    linea(0, PIE_PAG_Y + u(91146 - PIE_PAG.ini), u(77604), PIE_PAG_Y + u(91146 - PIE_PAG.ini))
    y = OY + u(CAB_PAG.alto)
  }

  function cabeceraPagina() {
    const r = (v: number) => OY + u(v - CAB_PAG.ini)
    if (logo) {
      const p = doc.getImageProperties(logo)
      const hMax = u(7917)
      const wMax = u(18125)
      const k = Math.min(wMax / p.width, hMax / p.height)
      doc.addImage(logo, 'PNG', X(u(6042)) + (wMax - p.width * k) / 2, r(417) + (hMax - p.height * k) / 2, p.width * k, p.height * k)
    }
    // Datos de Ofipapel, centrados en su columna (32604 de ancho).
    const centro = u(16302)
    fuente('courier', 'bold', 12)
    const nom = doc.splitTextToSize(emp.nombre, u(32604)) as string[]
    nom.slice(0, 2).forEach((t, i) => txt(t, centro, base(r(8854), 12) + i * 4.6, { align: 'center' }))
    fuente('helvetica', 'normal', 10)
    txt(emp.direccion, centro, base(r(13021)), { align: 'center' })
    txt(emp.cp, u(3958), base(r(14792)))
    txt(`- ${emp.poblacion}`, u(8333), base(r(14792)))
    txt(`- ${emp.provincia}`, u(18438), base(r(14792)))
    // Rober, 20/12/2026: solo el teléfono fijo, sin el fax que lleva FACTGLO2.
    txt(`Tel. ${emp.tel}`, u(208) + u(16198), base(r(16562)), { align: 'center' })
    txt(`CIF: ${emp.cif}`, u(6562) + u(9635), base(r(18438)), { align: 'center' })
    // Recuadro del cliente.
    doc.setDrawColor(0).setLineWidth(0.25).rect(X(u(33125)), r(6667), u(44375), u(11250))
    fuente('courier', 'normal', 10)
    const ancho = (t: string, w: number) => (doc.splitTextToSize(t, u(w)) as string[])[0] ?? ''
    txt(ancho(`(${f.clienteCodigo.trim()}) ${f.nombre}`, 43750), u(33542), base(r(7396)))
    txt(ancho(f.razonSocial, 43750), u(33542), base(r(9375)))
    txt(ancho(f.direccion, 43750), u(33542), base(r(11354)))
    txt(f.codigoPostal, u(33542), base(r(13333)))
    txt(ancho(f.poblacion, 37083), u(40208), base(r(13333)))
    txt('NIF:', u(33750), base(r(15417)))
    txt(f.nif, u(37083), base(r(15312)))
    // Título, número, fecha y página.
    fuente('courier', 'bold', 26)
    txt('FACTURA', u(61354), base(r(2292), 26) - 0.4)
    doc.rect(X(0), r(20833), u(25104), u(2917))
    doc.rect(X(u(48438)), r(20833), u(29271), u(2917))
    fuente('courier', 'bold', 12)
    txt('Nº Factura:', u(625), base(r(21146), 12))
    txt('Fecha Factura:', u(49062), base(r(21458), 12))
    txt(fecha(f.fecha), u(63854), base(r(21354), 12))
    fuente('courier', 'bold', 14)
    txt(String(f.numero), u(11771), base(r(21042), 14))
    // «Página: n/N» se escribe al terminar la factura, cuando ya se sabe N.
    // Cabecera de columnas.
    linea(0, r(26458), u(77396), r(26458))
    fuente('courier', 'normal', 10)
    const yc = base(r(26771))
    txt('Referencia', u(104), yc)
    txt('Descripción', u(22083), yc)
    txt('Cantidad', u(43125), yc)
    txt('Precio', u(53438), yc)
    txt('%Igic', u(61562), yc)
    txt('Importe', u(71042), yc)
    linea(0, r(28438), u(77396), r(28438))
  }

  const cabe = (alto: number) => y + alto <= PIE_PAG_Y
  nuevaPagina()

  for (const a of f.albaranes) {
    if (!a.lineas.length) continue
    // Cabecera del albarán (con al menos una línea debajo, para que no quede huérfana).
    if (!cabe(u(CAB_ALB.alto) + u(LINEA.alto))) nuevaPagina()
    {
      const r = (v: number) => y + u(v - CAB_ALB.ini)
      fuente('courier', 'bolditalic', 10)
      txt('Albarán Nº', u(25625), base(r(32917)))
      txt('Fecha:', u(46562), base(r(32917)))
      fuente('courier', 'bold', 10)
      txt(String(a.id), u(33958), base(r(32812)))
      txt(fecha(a.fecha), u(51979), base(r(32812)))
      y += u(CAB_ALB.alto)
    }
    for (const l of a.lineas) {
      fuente('courier', 'normal', 10)
      const desc = doc.splitTextToSize(l.descripcion, u(29792)) as string[]
      const alto = u(LINEA.alto) + (desc.length - 1) * INTERLINEA
      if (!cabe(alto)) nuevaPagina()
      const top = y + u(36771 - LINEA.ini)
      txt((doc.splitTextToSize(l.codigo, u(10938)) as string[])[0] ?? '', u(104), base(top))
      txt(desc, u(11250), base(top), {})
      derecha(num(l.cantidad), 41146, 8542, top)
      derecha(num(l.precio, 3), 50000, 10521, top)
      derecha(num(l.igic), 60729, 5729, top)
      derecha(num(l.importe), 66146, 11042, top)
      y += alto
    }
    // Pie del albarán.
    if (!cabe(u(PIE_ALB.alto))) nuevaPagina()
    {
      const r = (v: number) => y + u(v - PIE_ALB.ini)
      linea(u(104), r(42604), u(104) + u(77396), r(42604))
      if (a.totalDtoPie) {
        fuente('courier', 'italic', 10)
        txt('Subtotal Albarán:', u(48854), base(r(43125)))
        txt('Dto. Pie Albarán:', u(417), base(r(45000)))
        fuente('courier', 'normal', 10)
        derecha(num(a.subtotal), 60104, 17083, r(42812))
        derecha(num(a.totalDtoPie), 14792, 10833, r(44896))
      }
      // Sin dto. de pie, GeminisWin quita la fila en blanco y el subtotal sube pegado a la raya.
      const sube = a.totalDtoPie ? 0 : u(2400)
      fuente('courier', 'bold', 10)
      txt('Subtotal Albarán:', u(51250), base(r(45000)) - sube)
      derecha(num(a.base || a.subtotal - a.totalDtoPie), 60104, 17083, r(44792) - sube)
      y += u(PIE_ALB.alto) - sube
    }
  }

  // Pie de la factura: entero en la misma página.
  // Desglose por tipo de IGIC, como GeminisWin: 4 filas fijas (0 %, 3 %, 7 % y una libre) y de la 5.ª a la 9.ª
  // solo si hacen falta; las que no salen se quitan y todo lo de debajo sube.
  const tipos = new Map<number, number>()
  for (const a of f.albaranes) for (const l of a.lineas) tipos.set(l.igic, (tipos.get(l.igic) ?? 0) + l.base)
  const usados = [...tipos.entries()].filter(([, b]) => Math.abs(b) > 0.004).map(([p]) => p)
  const pcts = [...new Set([0, 3, 7, ...usados])].sort((p, q) => p - q).slice(0, 9)
  while (pcts.length < 4) pcts.push(0)
  const extra = Math.max(0, pcts.length - 4)
  const sube = u((5 - extra) * 1875)
  const altoPie = u(PIE_FAC.alto) - sube
  if (!cabe(altoPie)) nuevaPagina()
  {
    const r0 = (v: number) => y + u(v - PIE_FAC.ini)
    // Lo que va por debajo de la 4.ª fila de IGIC sube lo que ocupaban las filas quitadas.
    const r = (v: number) => (v >= 60625 ? r0(v) - sube : r0(v))
    fuente('courier', 'normal', 10)
    txt('Observaciones', u(1042), base(r(49688)))
    linea(u(1250), r(51146), u(1250) + u(37083), r(51146))
    // Totales.
    txt('Base Imponible.:', u(42396), base(r(49479)))
    derecha(num(f.subtotal), 59688, 17292, r(49271))
    txt('Descuento:', u(42396), base(r(51146)))
    if (f.dtoPct) derecha(num(f.dtoPct), 54375, 5104, r(51146))
    txt('%', u(59688), base(r(51354)))
    derecha(num(f.totalDto), 60938, 16042, r(51146))
    // Base de las líneas por tipo; la cuota, sobre esa base (así la calcula GeminisWin por factura). Un tipo que no
    // lleva la factura sale con 0,00, como en GeminisWin.
    const TOP = [53125, 55000, 56875, 58750, 60625, 62500, 64375, 66250, 68125]
    const vistos = new Set<number>()
    pcts.forEach((pct, i) => {
      const top = r0(TOP[i])
      const b = vistos.has(pct) ? 0 : (tipos.get(pct) ?? 0)
      vistos.add(pct)
      txt(`Base al ${num(pct, 1)}%`, u(42396), base(top))
      derecha(num(b), 53854, 13125, top)
      derecha(num(r2((b * pct) / 100)), 66667, 10312, top)
    })
    const finCaja = r0(60833) + extra * u(1875)
    linea(u(41979), r0(49062), u(41979), finCaja)
    linea(u(77448), r0(49062), u(77448), finCaja)
    // TOTAL.
    linea(u(41979), r(70104), u(41979), r(74583))
    linea(u(77448), r(70104), u(77448), r(74583))
    linea(u(41979), r(74583), u(41979) + u(35521), r(74583))
    fuente('courier', 'bold', 11)
    txt('TOTAL...:', u(46250), base(r(70625), 11))
    fuente('courier', 'bold', 12)
    derecha(num(f.total), 55938, 21042, r(70417), 12)
    // Forma de pago e IBAN.
    fuente('helvetica', 'bold', 10)
    txt(`Forma de Pago: ${f.formaPago}`, u(312), base(r(72917)))
    txt('Cuenta Bancaria Suministros de Oficina Ofipapel SL: IBAN ES04 0049 5740 4522 1661 5740', u(417), base(r(74896)))
    // Recibí original.
    doc.setDrawColor(0).setLineWidth(0.25).rect(X(u(2708)), r(77604), u(27604), u(11354))
    linea(u(2708), r(81146), u(2708) + u(27604), r(81146))
    fuente('helvetica', 'normal', 10)
    txt('RECIBÍ ORIGINAL', u(3750), base(r(78438)))
    txt('Fecha ___/___/___', u(16562), base(r(78438)))
    txt('FIRMA Y SELLO', u(10417), base(r(81562)))
    const wFirma = doc.getTextWidth('FIRMA Y SELLO')
    linea(u(10417), base(r(81562)) + 0.6, u(10417) + wFirma, base(r(81562)) + 0.6)
    // Código de barras del número.
    const barras = codigoBarras(String(f.numero))
    if (barras) doc.addImage(barras, 'PNG', X(u(53229)), r(82604), u(12500), u(6354) * 0.75)
    y += altoPie
  }

  // Pie de página (solo en la última página de la factura).
  {
    const r = (v: number) => PIE_PAG_Y + u(v - PIE_PAG.ini)
    fuente('helvetica', 'normal', 9)
    txt(
      'R.M. de S/C de Tenerife Hoja TF-10655 - Tomo 1705, Folio142 Secc. Gral. - SUMINISTROS DE OFICINA OFIPAPEL S.L. CIF:B-38381653',
      u(312),
      base(r(91354), 9),
    )
    fuente('helvetica', 'normal', 10)
    if (residuos) doc.addImage(residuos, 'JPEG', X(u(29062)), r(93125), u(1354), u(1354))
    txt('Gestor de Residuos RNP-0674-IC', u(31042), base(r(93021)))
    if (lopd) {
      fuente('helvetica', 'normal', 8)
      const t = doc.splitTextToSize(lopd, u(77917)) as string[]
      txt(t.slice(0, 6), 0, base(r(94792), 8))
    }
  }

  // «Página: n/N» en cada página de esta factura.
  paginas.forEach((p, i) => {
    doc.setPage(p)
    fuente('helvetica', 'bold', 10)
    txt(`Página: ${i + 1}/${paginas.length}`, u(65938 + 11354), base(OY + u(24271)), { align: 'right' })
  })
  doc.setPage(paginas[paginas.length - 1])
}
