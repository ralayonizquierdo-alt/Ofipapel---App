// Factura electrónica Facturae 3.2.1 (la de FACe / B2Brouter) a partir de la copia de GeminisWin (Rober, 2/1/2027).
// Copia el fichero que hace GeminisWin con «botón derecho → Generar Factura Electrónica» (modelo: factura 1107693,
// 29/12/2026), elemento a elemento y en el mismo orden, para que B2Brouter lo lea igual. Sin firma: GeminisWin pide el
// certificado pero en la oficina se cancela siempre y B2Brouter lo acepta así.
// Los centros de FACe (órgano gestor 02, unidad tramitadora 03, oficina contable 01) salen de la sucursal de la factura
// si los tiene y, si no, de la ficha del cliente.

import { supabase } from '../../lib/supabase'

export interface RefFactura {
  oficina: string
  id_factura: number
}

export interface Facturae {
  numero: number
  total: number
  xml: string
  nombreFichero: string
}

const n = (v: unknown) => Number(v ?? 0) || 0
const d2 = (v: number) => (Math.round(v * 100) / 100).toFixed(2)
const d6 = (v: number) => v.toFixed(6)
const esc = (v: unknown) =>
  String(v ?? '')
    .trim()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;') // las comillas, tal cual: así las deja GeminisWin (son válidas dentro de un elemento)
const cant = (v: number) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 1e6) / 1e6))
const tipoPersona = (nif: string) => (/^[0-9XYZKLM]/i.test(nif.trim()) ? 'F' : 'J')

// Datos de Ofipapel tal y como los pone GeminisWin en sus ficheros.
const EMISOR =
  '<SellerParty><TaxIdentification><PersonTypeCode>J</PersonTypeCode><ResidenceTypeCode>R</ResidenceTypeCode><TaxIdentificationNumber>B38381653</TaxIdentificationNumber></TaxIdentification><LegalEntity><CorporateName>SUMINISTROS DE OFICINA OFIPAPEL,S.L.</CorporateName><TradeName>OFIPAPEL</TradeName><AddressInSpain><Address>BULEVAR CHAJOFE Nº4</Address><PostCode>38650</PostCode><Town>Los Cristianos</Town><Province>S/C de Tenerife</Province><CountryCode>ESP</CountryCode></AddressInSpain><ContactDetails><Telephone>922 753 520</Telephone><TeleFax>922 752 889</TeleFax><WebAddress>www.ofipapel.org</WebAddress><ElectronicMail>ofipapelsl@gmail.com</ElectronicMail></ContactDetails></LegalEntity></SellerParty>'

/** Si al cliente (o a la sucursal de la factura) le falta algo para FACe, qué falta; si no, null. */
export function faltaFace(c: Record<string, unknown> | null): string | null {
  if (!c) return 'no está el cliente'
  const f = ['face_organo_gestor', 'face_unidad_tramitadora', 'face_oficina_contable'].filter((k) => !String(c[k] ?? '').trim())
  if (f.length) return `faltan códigos de FACe en la ficha (${f.map((k) => k.replace('face_', '').replace('_', ' ')).join(', ')})`
  if (!String(c.nif ?? '').trim()) return 'el cliente no tiene NIF'
  return null
}

export async function generarFacturae(ref: RefFactura): Promise<Facturae> {
  const { data: f, error } = await supabase.from('gw_factura').select('*').eq('oficina', ref.oficina).eq('id_factura', ref.id_factura).maybeSingle()
  if (error) throw new Error(error.message)
  if (!f) throw new Error('No está la factura en la copia de GeminisWin.')
  const { data: ventas, error: e2 } = await supabase.from('gw_venta').select('oficina, id_venta, fecha, descuento_pie, total_descuento_pie').eq('factura_oficina', ref.oficina).eq('factura_id', ref.id_factura)
  if (e2) throw new Error(e2.message)
  const vs = ventas ?? []
  const [lin, cli, suc, prov] = await Promise.all([
    vs.length
      ? supabase.from('gw_venta_linea').select('oficina, id_venta, linea, articulo_codigo, codigo_venta, descripcion, cantidad, pvp, subtotal, descuento, igic, total_base').in('id_venta', vs.map((v) => v.id_venta)).order('id_venta').order('linea')
      : Promise.resolve({ data: [], error: null }),
    supabase.from('cliente').select('*').eq('codigo', f.cliente_codigo).maybeSingle(),
    f.sucursal ? supabase.from('cliente_sucursal').select('*').eq('cliente_codigo', f.cliente_codigo).eq('codigo', f.sucursal).maybeSingle() : Promise.resolve({ data: null, error: null }),
    supabase.from('provincia').select('codigo, nombre'),
  ])
  if (lin.error) throw new Error(lin.error.message)
  const c = (cli.data ?? null) as Record<string, string | null> | null
  const s = (suc.data ?? null) as Record<string, string | null> | null
  // Los códigos de FACe: los de la sucursal si los tiene; si no, los del cliente.
  const conSuc = s && s.face_organo_gestor ? { ...c, ...Object.fromEntries(Object.entries(s).filter(([k, v]) => k.startsWith('face_') && v)) } : c
  const falta = faltaFace(conSuc)
  if (falta) throw new Error(`Factura ${f.numero}: ${falta}.`)
  const cf = conSuc as Record<string, string | null>
  const lineas = (lin.data ?? []).filter((l) => vs.some((v) => v.id_venta === l.id_venta && v.oficina === l.oficina))
  if (!lineas.length) throw new Error(`Factura ${f.numero}: no tiene líneas en la copia de GeminisWin.`)
  const total = n(f.total)
  if (total < 0) throw new Error(`Factura ${f.numero}: es un abono (total negativo). Los abonos, de momento, desde GeminisWin.`)
  // Descuento de pie del albarán (modelo: factura 1107036, 22/12/2026): GeminisWin pone la línea sin descuento
  // (GrossAmount) con su base ya descontada (TaxableBase), y el descuento en GeneralDiscounts de la factura. Con varios
  // albaranes a distinto %, o con descuento de pie de la propia factura, no hay modelo: desde GeminisWin.
  if (n(f.total_descuento)) throw new Error(`Factura ${f.numero}: lleva descuento en el pie de la factura. De momento, desde GeminisWin.`)
  const conDto = vs.filter((v) => n(v.total_descuento_pie))
  const pctDto = [...new Set(conDto.map((v) => n(v.descuento_pie)))]
  if (pctDto.length > 1) throw new Error(`Factura ${f.numero}: albaranes con distinto descuento de pie. De momento, desde GeminisWin.`)
  const importeDto = Math.round(conDto.reduce((t, v) => t + n(v.total_descuento_pie), 0) * 100) / 100

  const provNom = new Map(((prov.data ?? []) as { codigo: string; nombre: string }[]).map((p) => [p.codigo, p.nombre]))
  const provincia = (c?.provincia_codigo && provNom.get(c.provincia_codigo)?.toUpperCase()) || 'S/C DE TENERIFE'
  const dir = `<AddressInSpain><Address>${esc(c?.direccion)}</Address><PostCode>${esc(c?.codigo_postal)}</PostCode><Town>${esc(c?.poblacion)}</Town><Province>${esc(provincia)}</Province><CountryCode>ESP</CountryCode></AddressInSpain>`
  // Sin nombre del centro, GeminisWin usa la razón social (órgano gestor), el gerente (unidad tramitadora) o el
  // comentario (oficina contable), y si tampoco hay, no pone ni Name ni CentreDescription (modelo: factura 1107036).
  const centro = (codigo: string | null, rol: string, nombre: string | null | undefined) => {
    const nom = String(nombre ?? '').trim()
    return `<AdministrativeCentre><CentreCode>${esc(codigo)}</CentreCode><RoleTypeCode>${rol}</RoleTypeCode>${nom ? `<Name>${esc(nom)}</Name>` : ''}${dir}<ContactDetails/>${nom ? `<CentreDescription>${esc(nom)}</CentreDescription>` : ''}</AdministrativeCentre>`
  }
  const nif = String(cf.nif ?? '').trim().toUpperCase()
  const razon = c?.razon_social || f.nombre || ''
  const comprador =
    `<BuyerParty><TaxIdentification><PersonTypeCode>${tipoPersona(nif)}</PersonTypeCode><ResidenceTypeCode>R</ResidenceTypeCode><TaxIdentificationNumber>${esc(nif)}</TaxIdentificationNumber></TaxIdentification>` +
    `<AdministrativeCentres>${centro(cf.face_organo_gestor, '02', cf.face_organo_gestor_nombre || c?.razon_social)}${centro(cf.face_unidad_tramitadora, '03', cf.face_unidad_tramitadora_nombre || c?.gerente)}${centro(cf.face_oficina_contable, '01', cf.face_oficina_contable_nombre || c?.comentario)}</AdministrativeCentres>` +
    `<LegalEntity><CorporateName>${esc(razon)}</CorporateName><TradeName>${esc(f.nombre || razon)}</TradeName>${dir}<ContactDetails/></LegalEntity></BuyerParty>`

  // Impuestos: por tipo de IGIC, sumando las bases de las líneas; la cuota, redondeada por tipo.
  const porTipo = new Map<number, number>()
  let brutoTotal = 0
  const items = lineas.map((l) => {
    const q = n(l.cantidad)
    const precio = n(l.pvp)
    const bruto = n(l.subtotal)
    const base = n(l.total_base ?? l.subtotal)
    const coste = q * precio
    const tipo = n(l.igic)
    porTipo.set(tipo, (porTipo.get(tipo) ?? 0) + base)
    brutoTotal += bruto
    if (Math.abs(coste - bruto) > 0.006) throw new Error(`Factura ${f.numero}: la línea «${l.descripcion}» lleva descuento. De momento, desde GeminisWin.`)
    return (
      `<InvoiceLine><ItemDescription>${esc(l.descripcion)}</ItemDescription><Quantity>${cant(q)}</Quantity><UnitOfMeasure>01</UnitOfMeasure><UnitPriceWithoutTax>${d6(precio)}</UnitPriceWithoutTax><TotalCost>${d6(coste)}</TotalCost><GrossAmount>${d2(bruto)}</GrossAmount>` +
      `<TaxesOutputs><Tax><TaxTypeCode>03</TaxTypeCode><TaxRate>${d2(tipo)}</TaxRate><TaxableBase><TotalAmount>${d2(base)}</TotalAmount></TaxableBase><TaxAmount><TotalAmount>${d2((base * tipo) / 100)}</TotalAmount></TaxAmount></Tax></TaxesOutputs>` +
      `<ArticleCode>${esc(l.articulo_codigo || l.codigo_venta)}</ArticleCode></InvoiceLine>`
    )
  })
  const tipos = [...porTipo.entries()].filter(([, b]) => Math.abs(b) > 0.004).sort(([a], [b]) => a - b)
  let bases = 0
  let cuotas = 0
  const impuestos = tipos
    .map(([tipo, b]) => {
      const cuota = Math.round(((b * tipo) / 100) * 100) / 100
      bases += Math.round(b * 100) / 100
      cuotas += cuota
      return `<Tax><TaxTypeCode>03</TaxTypeCode><TaxRate>${d2(tipo)}</TaxRate><TaxableBase><TotalAmount>${d2(b)}</TotalAmount></TaxableBase><TaxAmount><TotalAmount>${d2(cuota)}</TotalAmount></TaxAmount></Tax>`
    })
    .join('')
  // Comprobación: lo calculado tiene que dar el total de GeminisWin al céntimo.
  if (Math.abs(bases + cuotas - total) > 0.011)
    throw new Error(`Factura ${f.numero}: las líneas suman ${d2(bases + cuotas)} y la factura ${d2(total)}. Actualízala desde GeminisWin o hazla allí.`)

  const serie = '04'
  const fechaOp = vs.map((v) => v.fecha).filter(Boolean).sort().pop() ?? f.fecha
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n<fe:Facturae xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:fe="http://www.facturae.es/Facturae/2014/v3.2.1/Facturae">` +
    `<FileHeader><SchemaVersion>3.2.1</SchemaVersion><Modality>I</Modality><InvoiceIssuerType>EM</InvoiceIssuerType><Batch><BatchIdentifier>${esc(nif)}${f.numero}${serie}</BatchIdentifier><InvoicesCount>1</InvoicesCount><TotalInvoicesAmount><TotalAmount>${d2(total)}</TotalAmount></TotalInvoicesAmount><TotalOutstandingAmount><TotalAmount>${d2(total)}</TotalAmount></TotalOutstandingAmount><TotalExecutableAmount><TotalAmount>${d2(total)}</TotalAmount></TotalExecutableAmount><InvoiceCurrencyCode>EUR</InvoiceCurrencyCode></Batch></FileHeader>` +
    `<Parties>${EMISOR}${comprador}</Parties>` +
    `<Invoices><Invoice><InvoiceHeader><InvoiceNumber>${f.numero}</InvoiceNumber><InvoiceSeriesCode>${serie}</InvoiceSeriesCode><InvoiceDocumentType>FC</InvoiceDocumentType><InvoiceClass>OO</InvoiceClass></InvoiceHeader>` +
    `<InvoiceIssueData><IssueDate>${f.fecha}</IssueDate>${fechaOp ? `<OperationDate>${fechaOp}</OperationDate>` : ''}${f.desde && f.hasta && f.desde !== f.hasta ? `<InvoicingPeriod><StartDate>${f.desde}</StartDate><EndDate>${f.hasta}</EndDate></InvoicingPeriod>` : ''}<InvoiceCurrencyCode>EUR</InvoiceCurrencyCode><TaxCurrencyCode>EUR</TaxCurrencyCode><LanguageName>es</LanguageName></InvoiceIssueData>` +
    `<TaxesOutputs>${impuestos}</TaxesOutputs>` +
    `<InvoiceTotals><TotalGrossAmount>${d2(importeDto ? brutoTotal : bases)}</TotalGrossAmount>` +
    (importeDto
      ? `<GeneralDiscounts><Discount><DiscountReason>Descuento Pie Factura</DiscountReason><DiscountRate>${d2(pctDto[0])}</DiscountRate><DiscountAmount>${d2(importeDto)}</DiscountAmount></Discount></GeneralDiscounts><TotalGeneralDiscounts>${d2(importeDto)}</TotalGeneralDiscounts>`
      : '') +
    `<TotalGrossAmountBeforeTaxes>${d2(bases)}</TotalGrossAmountBeforeTaxes><TotalTaxOutputs>${d2(cuotas)}</TotalTaxOutputs><TotalTaxesWithheld>0.00</TotalTaxesWithheld><InvoiceTotal>${d2(total)}</InvoiceTotal><TotalOutstandingAmount>${d2(total)}</TotalOutstandingAmount><TotalExecutableAmount>${d2(total)}</TotalExecutableAmount><TotalReimbursableExpenses>0.00</TotalReimbursableExpenses></InvoiceTotals>` +
    `<Items>${items.join('')}</Items></Invoice></Invoices></fe:Facturae>\n`
  return { numero: f.numero, total, xml, nombreFichero: `${f.numero}.XML` }
}
