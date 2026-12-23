// PDFs de los certificados de buena ejecución (Rober, 24/12/2026): el certificado que se manda al cliente para que lo
// firme, y la declaración responsable de principales suministros que se presenta en un concurso con los ya firmados.
// Se hacen en el navegador con jsPDF, como el pedido a proveedor (compras/pedidos/pedidoProveedorPdf.ts).

import { jsPDF } from 'jspdf'
import type { LogoPdf } from '../../compras/pedidos/pedidoProveedorPdf'

export const EMPRESA = 'SUMINISTROS DE OFICINA OFIPAPEL, S.L.'
export const NIF_EMPRESA = 'B38381653'
export const DOMICILIO = 'Bulevar Chajofe, 4 · 38650 Los Cristianos (Arona) · Tel. 922 753 520'

export interface LineaCert {
  categoria: string
  cpv: string
  objeto: string
  importe: number
  desde: string | null
  hasta: string | null
}

export const fechaEs = (f: string | null | undefined) => (f ? f.slice(0, 10).split('-').reverse().join('/') : '')
export const eurEs = (n: number) => `${new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} €`

const M = 20 // margen (mm)
const ANCHO = 210 - 2 * M

function parrafo(pdf: jsPDF, texto: string, y: number, tam = 10.5, negrita = false): number {
  pdf.setFont('helvetica', negrita ? 'bold' : 'normal')
  pdf.setFontSize(tam)
  const lineas = pdf.splitTextToSize(texto, ANCHO) as string[]
  pdf.text(lineas, M, y)
  return y + lineas.length * tam * 0.45 + 2.5
}

/** Tabla sencilla con rejilla; columnas en mm y alineación. Devuelve la y de debajo. */
function tabla(pdf: jsPDF, y: number, cab: string[], filas: string[][], anchos: number[], derecha: boolean[], negritaUltima = false): number {
  const fila = (celdas: string[], negrita: boolean, fondo: boolean) => {
    pdf.setFont('helvetica', negrita ? 'bold' : 'normal')
    pdf.setFontSize(8.5)
    const partes = celdas.map((c, i) => pdf.splitTextToSize(c, anchos[i] - 2.4) as string[])
    const alto = Math.max(...partes.map((p) => p.length)) * 3.8 + 2.4
    if (y + alto > 280) {
      pdf.addPage()
      y = 20
    }
    let x = M
    partes.forEach((p, i) => {
      if (fondo) {
        pdf.setFillColor(230, 230, 230)
        pdf.rect(x, y, anchos[i], alto, 'FD')
      } else pdf.rect(x, y, anchos[i], alto)
      if (derecha[i]) pdf.text(p, x + anchos[i] - 1.2, y + 4, { align: 'right' })
      else pdf.text(p, x + 1.2, y + 4)
      x += anchos[i]
    })
    y += alto
  }
  pdf.setDrawColor(120)
  pdf.setLineWidth(0.2)
  fila(cab, true, true)
  filas.forEach((f, i) => fila(f, negritaUltima && i === filas.length - 1, false))
  return y + 3
}

function cabecera(pdf: jsPDF, logo: LogoPdf | null | undefined, membreteDe?: string): number {
  if (membreteDe) {
    // El certificado lo expide el cliente: el hueco de arriba es para su membrete, no para el logo de Ofipapel.
    pdf.setFont('helvetica', 'italic')
    pdf.setFontSize(8.5)
    pdf.setTextColor(130)
    pdf.text(`[Membrete de ${membreteDe}]`, 210 - M, 16, { align: 'right' })
    pdf.setTextColor(0)
    return 30
  }
  if (logo) {
    const alto = 14
    pdf.addImage(logo.datos, 'PNG', M, 10, (logo.ancho / logo.alto) * alto, alto)
  }
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(8)
  pdf.text([EMPRESA, `NIF ${NIF_EMPRESA}`, DOMICILIO], 210 - M, 13, { align: 'right' })
  return 32
}

export interface DatosCertificado {
  anio: number
  cliente: string
  nif: string
  publico: boolean
  lineas: LineaCert[]
}

/** Certificado para que lo firme el cliente (o, si es una Administración, su órgano competente). */
export function pdfCertificado(d: DatosCertificado): Blob {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
  let y = cabecera(pdf, null, d.cliente)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(14)
  pdf.text('CERTIFICADO DE BUENA EJECUCIÓN DE SUMINISTROS', 105, y, { align: 'center' })
  y += 12
  y = parrafo(
    pdf,
    d.publico
      ? `D./Dª ____________________________________, en calidad de ____________________________________ (órgano competente) de ${d.cliente}, con NIF ${d.nif},`
      : `D./Dª ____________________________________, con DNI ______________, en calidad de ____________________________________ de ${d.cliente}, con NIF ${d.nif},`,
    y,
  )
  y = parrafo(pdf, 'CERTIFICA:', y + 2, 10.5, true)
  y = parrafo(pdf, `Que la empresa ${EMPRESA}, con NIF ${NIF_EMPRESA}, ha realizado para esta entidad durante el año ${d.anio} los siguientes suministros:`, y)
  const total = d.lineas.reduce((s, l) => s + Number(l.importe), 0)
  const filas = d.lineas.map((l) => [l.cpv, l.objeto, `${fechaEs(l.desde)} – ${fechaEs(l.hasta)}`, eurEs(Number(l.importe))])
  if (d.lineas.length > 1) filas.push(['', 'TOTAL', '', eurEs(total)])
  y = tabla(pdf, y + 1, ['Código CPV', 'Objeto del suministro', 'Fechas', 'Importe (sin IGIC)'], filas, [25, 85, 36, 24], [false, false, false, true], d.lineas.length > 1)
  y = parrafo(pdf, 'Y que dichos suministros se han ejecutado de forma satisfactoria, a plena conformidad de esta entidad, en los plazos y condiciones acordados.', y + 2)
  y = parrafo(
    pdf,
    'Y para que conste, a efectos de acreditar la solvencia técnica o profesional de la citada empresa en los procedimientos de contratación en que participe, expide el presente certificado.',
    y + 1,
  )
  y = parrafo(pdf, 'En ____________________, a ____ de ____________ de ______', y + 6)
  parrafo(pdf, 'Fdo.: ____________________________________\n(Nombre, cargo, firma y sello de la entidad)', y + 22)
  return pdf.output('blob')
}

export interface CategoriaConcurso {
  nombre: string
  cpv: string
  objeto: string
  minimo: number
  anio: number
  filas: { cliente: string; nif: string; publico: boolean; importe: number; desde: string | null; hasta: string | null }[]
}

/** Declaración responsable de principales suministros (solvencia técnica: art. 89.1.a LCSP), una tabla por categoría. */
export function pdfDeclaracion(o: { expediente: string; organo: string; anios: string; categorias: CategoriaConcurso[]; logo?: LogoPdf | null }): Blob {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
  let y = cabecera(pdf, o.logo)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(13)
  pdf.text('DECLARACIÓN RESPONSABLE DE LOS PRINCIPALES SUMINISTROS REALIZADOS', 105, y, { align: 'center' })
  y += 9
  if (o.expediente || o.organo) y = parrafo(pdf, `Expediente: ${o.expediente || '________'}${o.organo ? ` — ${o.organo}` : ''}`, y)
  y = parrafo(
    pdf,
    `D./Dª ____________________________________, con DNI ______________, en nombre y representación de ${EMPRESA}, con NIF ${NIF_EMPRESA} y domicilio en ${DOMICILIO.split(' · Tel.')[0]}, en calidad de ____________________,`,
    y + 1,
  )
  y = parrafo(pdf, 'DECLARA BAJO SU RESPONSABILIDAD:', y + 1, 10.5, true)
  y = parrafo(
    pdf,
    `Que los principales suministros de igual o similar naturaleza que los del objeto de las categorías a las que opta, realizados en los últimos tres años (${o.anios}), son los que se relacionan a continuación. Los importes son sin IGIC. Se acompañan los certificados de buena ejecución expedidos por cada destinatario.`,
    y,
  )
  for (const c of o.categorias) {
    if (y > 250) {
      pdf.addPage()
      y = 20
    }
    y = parrafo(pdf, c.nombre, y + 3, 11, true)
    y = parrafo(pdf, `CPV ${c.cpv} — ${c.objeto}.${c.minimo ? ` Importe mínimo exigido: ${eurEs(c.minimo)}.` : ''} Año de mayor ejecución: ${c.anio}.`, y - 1, 9)
    const total = c.filas.reduce((s, f) => s + f.importe, 0)
    const filas = c.filas.map((f, i) => [String(i + 1), f.cliente, f.nif, f.publico ? 'Público' : 'Privado', c.cpv, `${fechaEs(f.desde)} – ${fechaEs(f.hasta)}`, eurEs(f.importe)])
    filas.push(['', `TOTAL ACUMULADO ${c.anio}`, '', '', '', '', eurEs(total)])
    y = tabla(pdf, y, ['Nº', 'Destinatario', 'NIF', 'Tipo', 'CPV', 'Fechas', 'Importe'], filas, [8, 58, 20, 15, 20, 26, 23], [false, false, false, false, false, false, true], true)
  }
  y = parrafo(pdf, 'En ____________________, a ____ de ____________ de ______', y + 6)
  parrafo(pdf, `Fdo.: ____________________________________\nEn representación de ${EMPRESA}`, y + 20)
  return pdf.output('blob')
}
