// PDF del pedido a proveedor para mandarlo por correo (Rober, 08/12/2026): «Solamente se envía referencia,
// descripción y cantidad.» Sin precios ni descuentos. Se hace en el navegador con jsPDF, como la reclamación
// de roturas (roturas/reclamacionPdf.ts), y lo adjunta la Edge Function pedido-proveedor-borrador.

import { jsPDF } from 'jspdf'

export interface LineaPdfPedido {
  referencia: string
  descripcion: string
  cantidad: number
}

export interface DatosPdfPedido {
  numero: number
  fecha: string // dd/mm/aaaa
  proveedor: string
  lineas: LineaPdfPedido[]
}

const EMPRESA = 'SUMINISTROS DE OFICINA OFIPAPEL, S.L.'
const DIRECCION = 'Bulevar Chajofe, 4 · Los Cristianos · Tel. 922 753 520'

export const asuntoPedido = (numero: number) => `Pedido ${numero} - Ofipapel`
export const nombrePdfPedido = (numero: number) => `Pedido Ofipapel ${numero}.pdf`

export function cuerpoPedido(proveedor: string, numero: number, n: number) {
  return [
    `Estimados señores/as de ${proveedor},`,
    '',
    `Les adjuntamos nuestro pedido nº ${numero} (${n} ${n === 1 ? 'línea' : 'líneas'}), con referencia, descripción y cantidad de cada artículo.`,
    '',
    'Les rogamos que nos confirmen el pedido, con precios y plazo de entrega, e indiquen cualquier artículo que no puedan servir.',
    '',
    'Un saludo,',
  ].join('\n')
}

const cant = (n: number) => (Number.isInteger(n) ? String(n) : n.toLocaleString('es-ES', { maximumFractionDigits: 3 }))

export function pdfPedidoProveedor(d: DatosPdfPedido): Blob {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const ancho = doc.internal.pageSize.getWidth()
  const alto = doc.internal.pageSize.getHeight()
  const m = 15
  // Columnas: referencia | descripción | cantidad
  const xRef = m
  const xDesc = m + 42
  const xCant = ancho - m
  const anchoDesc = xCant - 22 - xDesc

  const cabecera = (primera: boolean) => {
    let y = m
    doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(20)
    doc.text(EMPRESA, m, y)
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(90)
    doc.text(DIRECCION, m, (y += 5))
    doc.setFont('helvetica', 'bold').setFontSize(16).setTextColor(20)
    doc.text(`PEDIDO Nº ${d.numero}`, ancho - m, m, { align: 'right' })
    doc.setFont('helvetica', 'normal').setFontSize(10)
    doc.text(`Fecha: ${d.fecha}`, ancho - m, m + 6, { align: 'right' })
    y += 8
    if (primera) {
      doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(20)
      doc.text('Proveedor:', m, y)
      doc.setFont('helvetica', 'normal')
      doc.text(d.proveedor, m + 22, y)
      y += 7
    }
    doc.setFillColor(235, 235, 235)
    doc.rect(m, y - 4.5, ancho - 2 * m, 7, 'F')
    doc.setFont('helvetica', 'bold').setFontSize(10)
    doc.text('Referencia', xRef + 1, y)
    doc.text('Descripción', xDesc, y)
    doc.text('Cantidad', xCant - 1, y, { align: 'right' })
    return y + 7
  }

  let y = cabecera(true)
  doc.setFont('helvetica', 'normal').setFontSize(10)
  for (const l of d.lineas) {
    const desc = doc.splitTextToSize(l.descripcion || '', anchoDesc) as string[]
    const ref = doc.splitTextToSize(l.referencia || '', xDesc - xRef - 3) as string[]
    const filas = Math.max(desc.length, ref.length, 1)
    const altoFila = filas * 4.6 + 1.6
    if (y + altoFila > alto - 18) {
      doc.addPage()
      y = cabecera(false)
      doc.setFont('helvetica', 'normal').setFontSize(10)
    }
    doc.setTextColor(20)
    doc.text(ref, xRef + 1, y)
    doc.text(desc, xDesc, y)
    doc.text(cant(l.cantidad), xCant - 1, y, { align: 'right' })
    y += altoFila
    doc.setDrawColor(225)
    doc.line(m, y - 4, ancho - m, y - 4)
  }

  const paginas = doc.getNumberOfPages()
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p)
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(120)
    doc.text(`Pedido ${d.numero} · ${d.lineas.length} líneas · página ${p} de ${paginas}`, ancho / 2, alto - 8, { align: 'center' })
  }
  return doc.output('blob')
}
