// Albarán y factura con los formatos de David en GeminisWin: ALBARAN_2021_DAVID.FRX y FACTURA_2021_DAVID.FRX (Rober,
// 20/12/2026). Los dos informes son el mismo diseño; cambian el título, el número, el total (en la factura, el de la
// factura) y el pie (la factura lleva lo pagado / pendiente; el código de barras del .FRX no sale en GeminisWin).
//
// Datos: la copia de GeminisWin (gw_venta, gw_venta_linea y, para la factura, gw_factura).
// Posiciones sacadas del .FRX (1/10000 de pulgada → mm). Bandas:
//   · Cabecera de página (todas): logo y datos de Ofipapel, título, fecha, Nº pedido, Nº documento, recuadro del
//     cliente, empleado, comercial, sucursal, observaciones, forma de pago, página y cabecera de columnas (gris).
//   · Líneas: Código · Descripción · Uds. · Precio · Dto. · Igic · Total, con rejilla vertical.
//   · Pie del documento: «Fecha de la entrega / Recibí conforme», desglose de IGIC y totales. GeminisWin lo empuja
//     a un sitio fijo rellenando líneas en blanco (m.n_FactLin).
//   · Pie de página (todas): IBAN, plazo y condiciones de devolución, ruta, recuadro del repartidor, LOPD y
//     registro mercantil; en la factura, además, total pagado / pendiente.
// La Arial Narrow del informe se imita con Helvetica estrechada (horizontalScale).

import { jsPDF } from 'jspdf'
import { supabase } from '../../lib/supabase'
import { imagen } from './facturaGwPdf'

export type TipoDocDavid = 'albaran' | 'factura'

interface LineaDoc {
  codigo: string
  descripcion: string
  cantidad: number
  precio: number
  dto: number
  igic: number
  importe: number
}

export interface DocDavid {
  tipo: TipoDocDavid
  /** Nº de albarán «2.473.845-54» o de factura «1106233». */
  numero: string
  /** Para el nombre del PDF y el código de barras. */
  numeroCorto: string
  fecha: string | null
  pedido: string | null
  clienteCodigo: string
  nombre: string
  razonSocial: string
  nif: string
  direccion: string
  codigoPostal: string
  poblacion: string
  provincia: string
  telefono: string
  movil: string
  empleado: string
  vendedor: string
  sucursal: { nombre: string; direccion: string } | null
  formaPago: string
  ruta: string
  lineas: LineaDoc[]
  subtotal: number
  dtoPct: number
  totalDto: number
  subtotal2: number
  base: number
  igic: number
  total: number
  pagado: number | null
}

const n = (v: unknown) => Number(v ?? 0) || 0
const num = (v: number, dec = 2) => v.toLocaleString('de-DE', { minimumFractionDigits: dec, maximumFractionDigits: dec })
const miles = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 0 })
const fecha = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '')

type VentaGw = Record<string, unknown> & { oficina: string; id_venta: number }

async function lineasDe(ventas: VentaGw[]): Promise<LineaDoc[]> {
  if (!ventas.length) return []
  const { data, error } = await supabase
    .from('gw_venta_linea')
    .select('oficina, id_venta, linea, codigo_venta, articulo_codigo, descripcion, cantidad, total_unidades, pvp, descuento, igic, subtotal')
    .in(
      'id_venta',
      ventas.map((v) => v.id_venta),
    )
    .order('id_venta')
    .order('linea')
  if (error) throw new Error(error.message)
  const claves = new Set(ventas.map((v) => `${v.oficina}/${v.id_venta}`))
  return (data ?? [])
    .filter((l) => claves.has(`${l.oficina}/${l.id_venta}`))
    .map((l) => ({
      codigo: l.codigo_venta || l.articulo_codigo || '',
      descripcion: l.descripcion ?? '',
      cantidad: n(l.total_unidades ?? l.cantidad),
      precio: n(l.pvp),
      dto: n(l.descuento),
      igic: n(l.igic),
      importe: n(l.subtotal),
    }))
}

/** Datos comunes de cliente, sucursal, forma de pago y ruta. */
async function datosCliente(v: VentaGw) {
  const cod = String(v.cliente_codigo ?? '')
  const [cli, suc, fp] = await Promise.all([
    cod
      ? supabase.from('cliente').select('nombre, razon_social, nif, direccion, codigo_postal, poblacion, provincia_codigo, telefono_fijo, telefono_movil, ruta_codigo').eq('codigo', cod).maybeSingle()
      : Promise.resolve({ data: null }),
    cod && v.sucursal
      ? supabase.from('cliente_sucursal').select('nombre, direccion, poblacion, telefono_fijo, telefono_movil, ruta_codigo').eq('cliente_codigo', cod).eq('codigo', String(v.sucursal)).maybeSingle()
      : Promise.resolve({ data: null }),
    v.forma_pago ? supabase.from('forma_pago').select('descripcion').eq('codigo', String(v.forma_pago)).maybeSingle() : Promise.resolve({ data: null }),
  ])
  const c = (cli.data ?? {}) as Record<string, string | null>
  const s = (suc.data ?? null) as Record<string, string | null> | null
  let provincia = ''
  if (c.provincia_codigo) {
    const { data } = await supabase.from('provincia').select('nombre').eq('codigo', c.provincia_codigo).maybeSingle()
    provincia = (data as { nombre?: string } | null)?.nombre ?? ''
  }
  return {
    clienteCodigo: cod,
    nombre: String(v.nombre ?? '').trim() || c.nombre || '',
    razonSocial: c.razon_social ?? '',
    nif: String(v.nif ?? '') || c.nif || '',
    direccion: c.direccion ?? '',
    codigoPostal: c.codigo_postal ?? '',
    poblacion: c.poblacion ?? '',
    provincia,
    telefono: c.telefono_fijo ?? '',
    movil: c.telefono_movil ?? '',
    empleado: String(v.empleado_codigo ?? ''),
    vendedor: String(v.vendedor_codigo ?? ''),
    sucursal: s ? { nombre: s.nombre ?? '', direccion: [s.direccion, s.poblacion, s.telefono_fijo, s.telefono_movil].filter(Boolean).join('') } : null,
    formaPago: ((fp.data ?? {}) as { descripcion?: string | null }).descripcion ?? String(v.forma_pago ?? ''),
    ruta: String(v.ruta_codigo ?? '') || s?.ruta_codigo || c.ruta_codigo || '',
    pedido: v.pedido_id ? `${miles(n(v.pedido_id))}-${v.pedido_oficina ?? ''}` : null,
  }
}

/** Albarán (venta) de la copia de GeminisWin. */
export async function cargarAlbaranGw(oficina: string, idVenta: number): Promise<DocDavid> {
  const { data: v, error } = await supabase.from('gw_venta').select('*').eq('oficina', oficina).eq('id_venta', idVenta).maybeSingle()
  if (error) throw new Error(error.message)
  if (!v) throw new Error('No está el albarán en la copia de GeminisWin.')
  const [cli, lineas] = await Promise.all([datosCliente(v as VentaGw), lineasDe([v as VentaGw])])
  if (!lineas.length) throw new Error(`El albarán ${v.id_venta} no tiene líneas en la copia de GeminisWin.`)
  const subtotal = n(v.subtotal)
  const totalDto = n(v.total_descuento_pie)
  return {
    tipo: 'albaran',
    numero: `${miles(v.id_venta)}-${v.oficina}`,
    numeroCorto: String(v.id_venta),
    fecha: v.fecha,
    ...cli,
    lineas,
    subtotal,
    dtoPct: n(v.descuento_pie),
    totalDto,
    subtotal2: subtotal - totalDto,
    base: n(v.base),
    igic: n(v.total_igic),
    total: n(v.total),
    pagado: null,
  }
}

/** Factura de la copia de GeminisWin con el formato de David (sus albaranes, todos seguidos). */
export async function cargarFacturaDavidGw(oficina: string, idFactura: number): Promise<DocDavid> {
  const { data: f, error } = await supabase.from('gw_factura').select('*').eq('oficina', oficina).eq('id_factura', idFactura).maybeSingle()
  if (error) throw new Error(error.message)
  if (!f) throw new Error('No está la factura en la copia de GeminisWin.')
  const { data: vs, error: e2 } = await supabase.from('gw_venta').select('*').eq('factura_oficina', oficina).eq('factura_id', idFactura).order('id_venta')
  if (e2) throw new Error(e2.message)
  const ventas = (vs ?? []) as VentaGw[]
  if (!ventas.length) throw new Error(`La factura ${f.numero} no tiene albaranes en la copia de GeminisWin: imprímela desde GeminisWin.`)
  const [cli, lineas] = await Promise.all([datosCliente({ ...ventas[0], nombre: f.nombre ?? ventas[0].nombre, nif: f.nif ?? ventas[0].nif }), lineasDe(ventas)])
  if (!lineas.length) throw new Error(`La factura ${f.numero} no tiene líneas en la copia de GeminisWin: imprímela desde GeminisWin.`)
  const subtotal = ventas.reduce((s, v) => s + n(v.subtotal), 0)
  const totalDto = ventas.reduce((s, v) => s + n(v.total_descuento_pie), 0)
  return {
    tipo: 'factura',
    numero: String(f.numero),
    numeroCorto: String(f.numero),
    // El informe pone la fecha de la venta (Ventas.fecha), que en estas facturas es la misma que la de la factura.
    fecha: ventas.length === 1 ? (ventas[0].fecha as string) : f.fecha,
    ...cli,
    pedido: ventas.length === 1 ? cli.pedido : null,
    lineas,
    subtotal,
    dtoPct: ventas.length === 1 ? n(ventas[0].descuento_pie) : 0,
    totalDto,
    subtotal2: subtotal - totalDto,
    base: n(f.total_bases),
    igic: n(f.total_igic),
    total: n(f.total),
    pagado: n(f.total_pagado),
  }
}

export const nombrePdfDavid = (d: DocDavid) =>
  `${d.tipo === 'factura' ? 'Factura' : 'Albaran'} ${d.numero}${d.nombre ? ` ${d.nombre.replace(/[^\w áéíóúñÁÉÍÓÚÑ.-]/g, '').trim().slice(0, 40)}` : ''}.pdf`

// Unidades del .FRX (1/10000 de pulgada) → mm.
const u = (v: number) => v * 0.00254
// Anchos medidos en los PDF de GeminisWin: su Arial mide lo mismo que la Helvetica del PDF y su Arial Narrow, un 18 %
// menos. OJO: jsPDF deja puesta la escala (Tz) para el texto siguiente, así que se pasa siempre, también cuando es 1.
const ANCHO_FAM = { arial: 1, narrow: 0.82, courier: 1 }
// Medidas comprobadas contra el albarán 2.475.137-54 y la factura 1106655 impresos a PDF desde GeminisWin (20/12/2026).
// GeminisWin saca el albarán 5 mm más a la derecha que la factura.
const OX = { albaran: 5, factura: 0 }
const OY = 0
const CAB = 30521 // alto de la cabecera de página
const LIN_ALTO = 1979 // fila de línea (la 2.ª fila, observaciones de línea, se quita si va en blanco)
// Pie del documento: GeminisWin lo empuja hasta un sitio fijo rellenando líneas en blanco (m.n_FactLin).
const PIE_DOC_TOP = 160.7
const PIE_DOC = { albaran: { ini: 40781, alto: 18230 }, factura: { ini: 40781, alto: 18125 } }
const PIE_PAG = { albaran: { ini: 61042, alto: 20417 }, factura: { ini: 60937, alto: 20730 } }
const FONDO_PAGINA = 296.6
// Columnas de la rejilla.
const COLS = [521, 8542, 49896, 55208, 61042, 65208, 68958, 77500]
// Filas fijas del desglose de IGIC (imp1_1..imp1_4): 0 %, 3 %, 7 % y la cuarta para cualquier otro tipo.
const TIPOS_FIJOS = [0, 3, 7]

const TEXTO_DEVOLUCION =
  'No se admitirá ninguna devolucion si el producto ha sido abierto, roto el precinto o el embalaje no esté en perfectas condiciones. Quedan exentos de devolución aquellos artículos pedidos expresamente para el cliente.'

export async function docDavidPdf(docs: DocDavid[]): Promise<Blob> {
  const [lopd, logo] = await Promise.all([
    supabase.from('parametro').select('valor').eq('clave', 'tpv.texto_lopd').maybeSingle(),
    imagen(`${import.meta.env.BASE_URL}marca/logo-ofipapel.png`),
  ])
  const v = ((lopd.data ?? {}) as { valor?: unknown }).valor
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
  docs.forEach((d, i) => pintar(pdf, d, logo, typeof v === 'string' ? v.trim() : '', i === 0))
  return pdf.output('blob')
}

function pintar(doc: jsPDF, d: DocDavid, logo: string | null, lopd: string, primera: boolean) {
  const f = d.tipo === 'factura'
  const pieDoc = PIE_DOC[d.tipo]
  const piePag = PIE_PAG[d.tipo]
  const PIE_PAG_Y = FONDO_PAGINA - u(piePag.alto)
  const ox = OX[d.tipo]
  const X = (mm: number) => ox + mm
  type Fam = 'arial' | 'narrow' | 'courier'
  let escala = 1
  let fam: Fam = 'arial'
  const usar = (fa: Fam, estilo: 'normal' | 'bold', tam: number) => {
    doc.setFont(fa === 'courier' ? 'courier' : 'helvetica', estilo).setFontSize(tam).setTextColor(0)
    escala = ANCHO_FAM[fa]
    fam = fa
  }
  // Línea base desde el borde de arriba de la caja del .FRX (ascendente de Arial 0,905; Courier New 0,833).
  const base = (top: number, tam = 10) => top + tam * 0.3528 * (fam === 'courier' ? 0.833 : 0.735)
  // Texto en una caja del .FRX: hpos y ancho en unidades; al = 0 izquierda, 1 derecha, 2 centro.
  const caja = (t: string | string[], hpos: number, ancho: number, top: number, tam = 10, al: 0 | 1 | 2 = 0, interlinea?: number) => {
    const lineas = Array.isArray(t) ? t : [t]
    lineas.forEach((s, i) => {
      const w = doc.getTextWidth(s) * escala
      const x = al === 0 ? u(hpos) : al === 1 ? u(hpos + ancho) - w : u(hpos + ancho / 2) - w / 2
      doc.text(s, X(x), base(top, tam) + i * (interlinea ?? tam * 0.3528 * 1.15), { horizontalScale: escala })
    })
  }
  const partir = (t: string, ancho: number) => doc.splitTextToSize(t, u(ancho) / escala) as string[]
  const linea = (x1: number, y1: number, x2: number, y2: number) => doc.setDrawColor(0).setLineWidth(0.25).line(X(x1), y1, X(x2), y2)
  const rejilla = (y1: number, y2: number) => COLS.forEach((c) => linea(u(c), y1, u(c), y2))

  const paginas: number[] = []
  let y = 0

  function cabecera() {
    const r = (v: number) => OY + u(v)
    if (logo) {
      const p = doc.getImageProperties(logo)
      const hMax = u(7917)
      const wMax = u(18125)
      const k = Math.min(wMax / p.width, hMax / p.height)
      doc.addImage(logo, 'PNG', X(u(833)), r(1146) + (hMax - p.height * k) / 2, p.width * k, p.height * k)
    }
    usar('arial', 'bold', 10)
    caja('SUMINISTROS DE OFICINA OFIPAPEL, S.L.', 20208, 28229, r(521), 10, 2)
    usar('narrow', 'normal', 10)
    caja(['B38381653', 'BULEVAR CHAJOFE,4', '38650 - LOS CRISTIANOS - TENERIFE', 'Tel. 922 753 520', 'comercial@ofipapelsl.com  www.ofipapel.org'], 20312, 21979, r(2083), 10, 0, u(1667))
    usar('arial', 'bold', 26)
    caja(f ? 'FACTURA' : 'ALBARAN', 57500, 17083, r(1667), 26)
    usar('arial', 'normal', 10)
    caja(f ? 'Fecha Factura' : 'Fecha Albarán', 47083, 8750, r(7188))
    if (f) caja('Nº Factura', 69375, 6458, r(7188), 10, 2)
    else caja('Nº Albarán', 70104, 6458, r(7188))
    if (d.pedido) caja('Nº Pedido', f ? 59583 : 59792, 6042, r(7188))
    usar('arial', 'bold', 11)
    caja(fecha(d.fecha), 47083, 8750, r(8750), 11, 2)
    if (f) caja(d.numero, 69167, 6875, r(8750), 11, 2)
    else caja(d.numero, 68646, 10208, r(8750), 11, 2)
    if (d.pedido) {
      usar('arial', 'normal', 10)
      caja(d.pedido, f ? 58438 : 58750, f ? 8333 : 8229, r(8854), 10, 2)
    }
    linea(u(417), r(11146), u(417 + 78333), r(11146))
    linea(u(417), r(11354), u(417 + 78333), r(11354))
    // Cliente.
    doc.setDrawColor(0).setLineWidth(0.25).rect(X(u(312)), r(12500), u(37604), u(13854))
    usar('arial', 'normal', 10)
    caja('Cliente Nº', 625, 6042, r(f ? 13125 : 13021))
    caja(`NIF/CIF: ${d.nif}`, 625, 36000, r(18438))
    usar('arial', 'bold', 10)
    caja(d.clienteCodigo, 7604, 5833, r(f ? 13021 : 12917))
    caja(partir(d.nombre, 36875)[0] ?? '', 625, 36875, r(f ? 14896 : 14792))
    usar('arial', 'normal', 10)
    caja(partir(d.razonSocial, 36667)[0] ?? '', 625, 36667, r(16667))
    usar('arial', 'normal', 8)
    caja(partir(d.direccion, 36979)[0] ?? '', 625, 36979, r(20312), 8)
    caja(d.codigoPostal, 625, 5000, r(22188), 8)
    caja(partir(d.poblacion, 15521)[0] ?? '', f ? 5625 : 5208, 15521, r(22188), 8)
    caja(partir(d.provincia, 14479)[0] ?? '', 21146, 14479, r(22188), 8)
    usar('arial', 'normal', 10)
    caja(d.telefono, 625, 12292, r(23958))
    caja(d.movil, 13333, 12292, r(23958))
    // Derecha: empleado, comercial, sucursal, observaciones, forma de pago.
    const xd = f ? 38542 : 38438
    caja(`Empleado:${d.empleado}`, xd, 16000, r(12500))
    caja(`Comercial:${d.vendedor}`, f ? 55312 : 55208, 16000, r(12500))
    usar('narrow', 'normal', 10)
    if (d.sucursal) {
      caja(partir(`Sucursal:${d.sucursal.nombre}`, 40208)[0] ?? '', xd, 40208, r(15000))
      if (d.sucursal.direccion) caja(partir(`Direccion:${d.sucursal.direccion}`, 40208)[0] ?? '', xd, 40208, r(16771))
    }
    caja('Observaciones: ', xd, 40208, r(18542))
    usar('arial', 'bold', 10)
    caja(`Forma Pago: ${d.formaPago}`, f ? 38750 : 38542, 30521, r(f ? 26458 : 26042))
    // Cabecera de columnas (gris).
    doc.setFillColor(192, 192, 192).rect(X(u(521)), r(28438), u(77083), u(2083), 'F')
    doc.setDrawColor(0).setLineWidth(0.25).rect(X(u(521)), r(28438), u(77083), u(2083))
    ;[8542, 49896, 55208, 61042, 65208, 68958].forEach((c) => linea(u(c), r(28438), u(c), r(28438 + 2083)))
    usar('arial', 'normal', 10)
    caja('Código', 3438, 4167, r(28646))
    caja('Descripción', 11042, 7083, r(28646))
    caja('Uds.', 50938, 2812, r(28646))
    caja('Precio', 56042, 3854, r(28646))
    caja('Dto.', 61875, 2500, r(28646), 10, 2)
    caja('Igic', 65938, 2083, r(28646))
    caja('Base Imp.', 69688, 7396, r(28646), 10, 1)
  }

  function piePagina() {
    const r = (v: number) => PIE_PAG_Y + u(v - piePag.ini)
    usar('arial', 'bold', 10)
    caja('Cuenta Bancaria OFIPAPEL: ES04 0049 5740 4522 1661 5740', 521, 38958, r(61458))
    usar('narrow', 'normal', 10)
    caja('Plazo máximo de 15 días para devoluciones y/o cambios.', 521, 28021, r(f ? 63229 : 63021))
    caja(partir(TEXTO_DEVOLUCION, f ? 77083 : 78333), 521, 78333, r(f ? 65000 : 64792), 10, 0, 5.85)
    caja('Repartidor', f ? 66042 : 67292, 5208, r(f ? 68021 : 67604))
    doc.setDrawColor(0).setLineWidth(0.25).rect(X(u(f ? 63646 : 64896)), r(f ? 69479 : 69167), u(10000), u(4375))
    usar('arial', 'bold', 16)
    caja(`Ruta:${d.ruta}`, 521, 11042, r(f ? 70417 : 70312), 16)
    if (f) {
      // «@$9,999,999» de GeminisWin sale con tres decimales.
      const pagado = d.pagado ?? 0
      usar('arial', 'normal', 10)
      caja(`Total Pagado:${num(pagado, 3)} €`, 13125, 18333, r(70833))
      caja(`Pendiente:${num(d.total - pagado, 3)} €`, 33125, 15729, r(70833))
    }
    if (lopd) {
      usar('narrow', 'normal', 8)
      caja(partir(lopd, 78229).slice(0, 4), 521, 78229, r(f ? 74271 : 73854), 8, 0, 4.0)
    }
    usar('arial', 'normal', 8)
    caja(
      'R.M. de S/C de Tenerife Hoja TF-10655 - Tomo 1705, Folio142 Secc. Gral. - SUMINISTRO DE OFICINA OFIPAPEL S.L. CIF:B-38381653',
      f ? 5104 : 5625,
      66250,
      r(f ? 80000 : 79792) - 0.2,
      8,
    )
  }

  const nuevaPagina = () => {
    if (!primera || paginas.length > 0) doc.addPage()
    paginas.push(doc.getNumberOfPages())
    cabecera()
    piePagina()
    y = OY + u(CAB)
  }

  // Pie del documento: en su sitio fijo, o justo después de las líneas si no caben; si tampoco cabe antes del pie de
  // página, a la página siguiente.
  const altoPieDoc = u(pieDoc.alto)
  nuevaPagina()
  for (const l of d.lineas) {
    usar('narrow', 'normal', 10)
    const desc = partir(l.descripcion, 40625)
    const alto = u(LIN_ALTO) + (desc.length - 1) * 4.2
    if (y + alto > PIE_PAG_Y) {
      linea(u(521), y, u(77500), y)
      nuevaPagina()
    }
    const top = y
    rejilla(y, y + alto)
    caja(partir(l.codigo, 7917)[0] ?? '', 833, 7917, top)
    caja(desc, 8854, 40625, top, 10, 0, 4.2)
    caja(num(l.cantidad), 50208, 4688, top, 10, 1)
    caja(num(l.precio), 55521, 5104, top, 10, 1)
    if (l.dto) caja(num(l.dto), 61250, 3854, top, 10, 1)
    caja(String(Math.round(l.igic * 100) / 100).replace('.', ','), 65625, 2708, top, 10, 2)
    caja(num(l.importe), 69583, 7604, top, 10, 1)
    y += alto
  }
  let pieTop = Math.max(PIE_DOC_TOP, y - u(43125 - pieDoc.ini))
  if (pieTop + altoPieDoc > PIE_PAG_Y) {
    linea(u(521), y, u(77500), y)
    nuevaPagina()
    pieTop = PIE_DOC_TOP
  }
  {
    const r = (v: number) => pieTop + u(v - pieDoc.ini)
    // La rejilla baja hasta el pie (paramuse.Imp_line).
    rejilla(y, r(43125))
    linea(u(521), r(43125), u(521 + 76979), r(43125))
    // Recibí (recuadro de esquinas redondeadas).
    doc.setDrawColor(0).setLineWidth(0.25).roundedRect(X(u(729)), r(44062), u(f ? 25729 : 25521), u(f ? 14896 : 15104), 2, 2)
    usar('arial', 'normal', 10)
    caja('Fecha de la Entrega  ___/____/____', 1458, 21875, r(44375))
    caja('Recibí conforme (Firma y DNI/ Sello)', 1354, 21979, r(46667))
    // Desglose de IGIC: 4 filas fijas; un tipo sin base sale en blanco.
    const bases = new Map<number, number>()
    for (const l of d.lineas) bases.set(l.igic, (bases.get(l.igic) ?? 0) + l.importe)
    const otro = [...bases.keys()].find((p) => !TIPOS_FIJOS.includes(p) && Math.abs(bases.get(p) ?? 0) > 0.004)
    const filas = [...TIPOS_FIJOS, otro ?? 0]
    caja('Desglose IGIC', 30938, 22708, r(43646), 10, 2)
    usar('arial', 'normal', 8)
    caja('%', 34167, 1042, r(45417), 8)
    caja('Base', 40312, 2604, r(45417), 8)
    caja('Importe', 47604, 3646, r(45417), 8)
    linea(u(33646), r(46667), u(33646 + 18229), r(46667))
    usar('courier', 'normal', 9)
    const xBase = f ? 33958 : 34792
    ;[46875, 48646, 50417, 52188].forEach((top, i) => {
      const pct = filas[i]
      const b = i === 3 && otro == null ? 0 : (bases.get(pct) ?? 0)
      if (Math.abs(b) < 0.005) return
      caja(num(pct, 1), 31771, 4271, r(top), 9, 1)
      caja(num(b), xBase, 9896, r(top), 9, 1)
      caja(num(Math.round(b * pct) / 100), 42500, 8854, r(top), 9, 1)
    })
    // Totales.
    linea(u(55208), r(43229), u(55208), r(55104))
    linea(u(77500), r(43125), u(77500), r(55104))
    linea(u(55208), r(55104), u(55208 + 22396), r(55104))
    const fila = (etq: string, top: number, valor: string, xv: number, wv: number) => {
      usar('arial', 'normal', 10)
      caja(etq, 56042, 9479, r(top))
      usar('courier', 'normal', 10)
      caja(valor, xv, wv, r(top), 10, 1)
    }
    fila('Subtotal:', 43229, num(d.subtotal), 64583, 12604)
    fila('Dto:', 45104, num(d.totalDto), 64583, 12604)
    usar('arial', 'normal', 10)
    caja(`${num(d.dtoPct)}%`, 58438, 6146, r(45104), 10, 1)
    fila('Subtotal:', 47188, num(d.subtotal2), 64167, 13021)
    fila('Total Canon:', 49062, num(0), 64479, 12708)
    fila('Base Imp.:', 50938, num(d.base), 65104, 12083)
    fila('Total IGIC :', 52812, num(d.igic), 64479, 12708)
    usar('arial', 'bold', 12)
    caja('Total......:', 56042, 7083, r(55417), 12)
    usar('courier', 'bold', 10)
    caja(num(d.total), 61875, 15312, r(55417), 10, 1)
  }

  paginas.forEach((p, i) => {
    doc.setPage(p)
    usar('arial', 'normal', 10)
    caja(`Página: ${i + 1}/${paginas.length}`, 66250, 11354, OY + u(f ? 26458 : 26042), 10, 1)
  })
  doc.setPage(paginas[paginas.length - 1])
}
