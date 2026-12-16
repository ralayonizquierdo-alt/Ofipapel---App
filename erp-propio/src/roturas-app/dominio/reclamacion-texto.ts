/**
 * Plantilla del correo de reclamación a proveedor, compartida entre el
 * previsualizador del cliente (antes de enviar) y el envío real por
 * Microsoft Graph en el servidor -- así ambos muestran exactamente el
 * mismo texto, sin duplicar la redacción en dos sitios que puedan
 * desincronizarse.
 */

export interface ItemParaCorreoReclamacion {
  numero: string;
  codigoInterno: string;
  referencia: string;
  descripcion: string;
  cantidad: number;
  motivo: string;
}

export function construirAsuntoReclamacion(fecha: string): string {
  return `Reclamación de abono - Ofipapel - ${fecha}`;
}

export function construirCuerpoReclamacion(
  proveedorNombre: string,
  items: ItemParaCorreoReclamacion[]
): string {
  const plural = items.length === 1 ? "artículo" : "artículos";
  return [
    `Estimados señores/as de ${proveedorNombre},`,
    "",
    `Les remitimos la reclamación de abono de ${items.length} ${plural}. En el PDF adjunto` +
      " encontrarán el detalle completo: referencia, código interno, cantidad y motivo de cada" +
      " uno, además de fotos de la mercancía dañada cuando las hay.",
    "",
    "Quedamos a la espera de su decisión y abono antes de proceder con la destrucción de la mercancía.",
    "",
    "En caso de necesitar más fotos o detalles de alguno de los artículos, háganoslo saber.",
    "",
    "Un saludo,",
    "Ofipapel · Devoluciones y Roturas",
  ].join("\n");
}

/**
 * Datos de la entrega en una rotura de transporte (pedido de proveedor
 * recepcionado con daños): identifican el envío ante el proveedor para que
 * pueda reclamarlo a su agencia / seguro de transporte.
 */
export interface DatosEntregaTransporte {
  numeroPedidoGeminis: string;
  numeroFacturaProveedor: string;
  importeFacturaTotal: number | null;
}

const formatoImporteEntrega = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });

export function formatearImporteEntrega(importe: number): string {
  return formatoImporteEntrega.format(importe);
}

export function construirAsuntoRoturaTransporte(entrega: DatosEntregaTransporte, fecha: string, falta = false): string {
  return (
    `Reclamación por ${falta ? "falta de artículos" : "rotura de transporte"} - Ofipapel - Factura ${entrega.numeroFacturaProveedor}` +
    ` - Pedido ${entrega.numeroPedidoGeminis} - ${fecha}`
  );
}

/**
 * Texto pensado para el proveedor, tal cual: es el mismo que recibe Compras
 * en el parte que rellena Almacén (para poder reenviarlo sin retocar nada)
 * y el que sale si se envía desde "Reclamar a proveedor".
 */
export function construirCuerpoRoturaTransporte(
  proveedorNombre: string,
  entrega: DatosEntregaTransporte,
  items: ItemParaCorreoReclamacion[],
  falta = false
): string {
  if (falta) {
    const cuantos = items.length === 1 ? "artículo" : "artículos";
    return [
      `Estimados señores/as de ${proveedorNombre},`,
      "",
      "Al recepcionar su envío hemos comprobado que no ha llegado mercancía que sí figura en su factura:",
      "",
      `- Nuestro pedido nº: ${entrega.numeroPedidoGeminis}`,
      `- Su factura nº: ${entrega.numeroFacturaProveedor}` +
        (entrega.importeFacturaTotal != null
          ? ` (importe total ${formatearImporteEntrega(entrega.importeFacturaTotal)})`
          : ""),
      "",
      `Detalle de lo que falta (${items.length} ${cuantos}):`,
      "",
      ...items.map(
        (item) => `- Ref. ${item.referencia} · ${item.descripcion} · Faltan ${item.cantidad} ud. · ${item.motivo}`
      ),
      "",
      "En el PDF adjunto tienen el detalle completo.",
      "",
      "Les agradecemos que nos indiquen cómo proceden: envío de la mercancía que falta o abono de la misma.",
      "",
      "Un saludo,",
      "Ofipapel · Compras",
    ].join("\n");
  }
  const plural = items.length === 1 ? "artículo dañado" : "artículos dañados";
  const lineas = items.map(
    (item) => `- Ref. ${item.referencia} · ${item.descripcion} · Cant. ${item.cantidad} · ${item.motivo}`
  );
  return [
    `Estimados señores/as de ${proveedorNombre},`,
    "",
    "Al recepcionar su envío hemos detectado mercancía dañada en el transporte:",
    "",
    `- Nuestro pedido nº: ${entrega.numeroPedidoGeminis}`,
    `- Su factura nº: ${entrega.numeroFacturaProveedor}` +
      (entrega.importeFacturaTotal != null
        ? ` (importe total ${formatearImporteEntrega(entrega.importeFacturaTotal)})`
        : ""),
    "",
    `Detalle (${items.length} ${plural}):`,
    "",
    ...lineas,
    "",
    "En el PDF adjunto tienen el detalle completo con las fotografías de la mercancía, para que" +
      " puedan tramitar la reclamación con su agencia o seguro de transporte.",
    "",
    "Les agradecemos que nos indiquen cómo proceden: abono, reposición de la mercancía o recogida." +
      " Conservamos el género dañado a su disposición hasta entonces.",
    "",
    "Un saludo,",
    "Ofipapel · Compras",
  ].join("\n");
}
