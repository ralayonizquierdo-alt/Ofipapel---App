// Gestor de Pedidos 2.0 (Rober, 17/11/2026): «que el ERP me proponga cada semana los pedidos a
// proveedores y yo vaya decidiendo si envío o aguanto un poco más».
//
// Pantalla nueva y aparte del Gestor de siempre (que es calco de GeminisWin y no se toca). Por debajo usa
// el mismo motor: mínimos y máximos de cada artículo (fn_compras_propuesta_pedidos, vía fn_compras2_*) y
// la misma función que crea el pedido (fn_compras_crear_pedido): el pedido nace «pendiente» y aparece
// también en el Gestor de siempre y en Pedidos a Proveedores.
//
// A propósito NO tiene el aspecto de ventana de GeminisWin: Rober la pidió sencilla, atractiva y moderna.
// Mínimos y máximos PROPIOS del ERP (18/11/2026, migración 20261118_compras_politica_erp.sql): los de las fichas de
// GeminisWin no se usaban nunca. El ERP los calcula con la venta de 12 meses y el plazo de entrega (la forma ganadora
// del estudio fn_compras_estudio_minimos). Los artículos raros se deciden aquí, uno a uno o en bloque: «en stock» o
// «bajo pedido». Plazo, pedido mínimo y portes de cada proveedor se ponen aquí (compra_proveedor_condicion).

import { puntoOComa } from '../../../lib/numeroTecleado'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Calculator, CircleHelp, FileSpreadsheet, PackageX, RefreshCw, Send, Settings2, Sparkles, TrendingDown, Truck, UserRound, X } from 'lucide-react'
import BarraStock from './BarraStock'
import { supabase } from '../../../lib/supabase'
import { esErrorExcel } from '../../../lib/excelGeminiswin'
import { asuntoPedido, cargarLogoPdf, cuerpoPedido, nombrePdfPedido, pdfPedidoProveedor } from '../pedidos/pedidoProveedorPdf'
import { useRevisarGemma } from './RevisarParaGemma'
import { Campanas } from './Campanas'
import { Tarifas } from './Tarifas'
import { Expositores } from './Expositores'
import { ImportarPedido, type DocumentoCorreo } from './ImportarPedido'
import { Propuestas } from './Propuestas'
import { PedidosControl } from './PedidosControl'
import { EVENTO_DOCUMENTOS } from './documentosAtendidos'
import { CorreoProveedores } from './CorreoProveedores'
import { FotosNuevas } from './FotosNuevas'
import { ControlNuevos } from './ControlNuevos'
import { TabPeticiones } from '../gestor/TabPeticiones'
import { Globo } from '../peticiones/ImprimirResueltasDialog'
import { useResueltasNuevas } from '../peticiones/resueltas'
import { GwOperativa, type BloqueOperativa } from '../../../components/gw/GwOperativa'

interface Resumen {
  proveedor_codigo: string
  proveedor_nombre: string | null
  articulos: number
  agotados: number
  con_peticion: number
  unidades: number
  importe: number
  compra_minima: number | null
  dias_entrega: number | null
  ultimo_pedido: string | null
  mas_baratos_en_otro: number
  aplazado_hasta: string | null
  aplazado_motivo: string | null
  portes_gratis_desde: number | null
  condiciones_erp: boolean | null
  raros_por_decidir: number
}
interface Estado {
  calculado_en: string | null
  con_minimo: number
  regulares: number
  intermitentes: number
  raros: number
  raros_por_decidir: number
  bajo_pedido: number
}
interface Raro {
  articulo_codigo: string
  descripcion: string
  proveedor_codigo: string | null
  proveedor_nombre: string | null
  meses_con_venta: number
  venta_12m: number
  coste: number
  stock_actual: number
  valor_stock: number
  decision: 'stock' | 'bajo_pedido' | 'campana' | null
  peticiones_abiertas: number | null
  ultima_compra_fecha: string | null
  ultima_venta_fecha: string | null
}
interface Linea {
  articulo_codigo: string
  descripcion: string
  referencia_compra: string | null
  stock_actual: number
  pendiente_recibir: number
  stock_minimo: number
  stock_maximo: number
  peticiones: number
  cantidad_sugerida: number
  unidades_por_caja: number | null
  coste: number
  importe: number
  mejor_proveedor: string | null
  mejor_proveedor_nombre: string | null
  mejor_coste: number | null
  tipo: 'regular' | 'intermitente' | 'raro' | 'sin_ventas' | null
  decision: 'stock' | 'bajo_pedido' | 'campana' | null
  venta_mes: number | null
  plazo_dias: number | null
  ultima_compra_uds: number | null
  ultima_compra_fecha: string | null
  dias_dura_compra: number | null
}

const TIENDA = '01' // la misma que usa el Gestor de siempre
const eur = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
const eur0 = (n: number) => Math.round(n).toLocaleString('de-DE') + ' €'
const uds = (n: number) => Number(n).toLocaleString('de-DE', { maximumFractionDigits: 2 })
const fecha = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '')
const num = (v: unknown) => Number(v ?? 0)

const OPERATIVA: BloqueOperativa[] = [
  {
    titulo: 'Pedidos de la semana',
    pasos: [
      'Cada ficha es un proveedor con lo que el programa propone pedirle: los artículos que están en su stock mínimo o por debajo, en la cantidad que los lleva a su máximo, redondeada al embalaje del proveedor (el de su tarifa, si la última compra ya fue en ese embalaje; si no, las unidades por caja de la ficha): sube para completar el embalaje y baja cuando sobra menos de medio, y lo que hace falta para servir las peticiones de clientes.',
      'Arriba salen primero los que tienen artículos agotados. La barra dice cuánto falta para que el proveedor nos pague los portes.',
      'En cada línea, la barra de stock: el color dice cómo va (rojo sin stock, naranja bajo mínimo, verde bien, azul por encima del máximo), la franja verde clara es la zona entre mínimo y máximo, lo rayado es lo que ya viene en camino y el borde discontinuo lo que se va a pedir; debajo, «−N para clientes» (peticiones aún sin pedir, que salen al llegar) y «con el pedido quedan N»: lo que queda en la tienda después de servir a los clientes, que es lo que se compara con el máximo.',
      '«Pedidos a proveedor»: cada pedido del ERP lleva sus 5 pasos — Creado · Enviado (naranja: correo preparado en Borradores, sin saber si ya salió) · Aceptado · GeminisWin (Gemma lo ha subido; naranja si está en cola, rojo si falló) · Liquidado — y debajo qué le falta. Los de GeminisWin enseñan su estado.',
      '«Revisar y enviar»: abre la propuesta. Quita lo que no quieras, cambia cantidades y pulsa «Crear pedido», o «Crear y enviar al proveedor»: crea el pedido y abre un cuadro con el correo (dirección, asunto y texto) para que lo revises; al pulsar «Enviar» sale desde compras@ con el PDF (referencia, descripción y cantidad, sin precios). Si cierras el cuadro sin enviar, el pedido queda creado y el correo se hace luego desde la ficha del pedido, con el sobre morado. El pedido nace pendiente, igual que los del Gestor de siempre. Al crearlo, el proveedor pasa a «Pueden esperar» hasta el lunes: así no vuelve a ofrecer lo que quitaste. La barra de portes gratis usa «Condiciones» y, si está vacío, la plantilla de condiciones descargada del proveedor (portes a Canarias).',
      '«Propuestas de proveedor»: cuando el proveedor contesta al pedido con su propuesta (proforma o confirmación en PDF), elige el pedido y sube el PDF. La IA lo lee y el ERP lo compara línea a línea con lo pedido: precio neto, cantidad, lo que no aparece, sin stock, sustitutos y lo que añaden. En cada diferencia pulsa «Aceptar» o «Reparo» (el texto del reparo se puede cambiar). Al final, «Enviar confirmación» o «Enviar reparos» manda el correo al proveedor desde el buzón de compras; «Guardar sin enviar» si ya se lo has dicho por teléfono. No cambia el pedido: lo que aceptes distinto, corrígelo en la ficha del pedido. También se llega desde la ficha del pedido (botón de la barra de líneas).',
      '«Tarifas»: sube el Excel (también .xls antiguo) o CSV de tarifa de un proveedor, elige el proveedor y comprueba las columnas (referencia, código de barras, precio, descuento). Cada línea se empareja con el artículo por la referencia de ese proveedor o por el código de barras. «Ver qué cambia» enseña qué sube y qué baja frente al coste actual y si otro proveedor lo tiene más barato. «¿Quién es más barato?» compara los artículos que más pesan entre todos sus proveedores (compras de los últimos 2 años y tarifas subidas). Las tarifas no cambian los costes de GeminisWin.',
      'En «Expositores», al abrir uno, la columna «Foto» dice de cada artículo de dentro si ya tiene foto, si está para aprobar o si no tiene. Esos artículos no cuentan como pendientes en «Fotos de artículos nuevos».',
      '«Expositores»: el contenido de cada expositor surtido (Apli lo manda con la factura y E-milio lo guarda solo; también se puede subir a mano: Excel, o una foto o PDF que lee la IA y conviene revisar). Al descargar el Excel para GeminisWin, el expositor sale desglosado artículo por artículo, con el precio repartido según la tarifa, entre dos rayas, y el resumen de cada expositor (cuántos artículos y cuánto suman) va en la hoja aparte «INFORME». Los artículos que no están dados de alta salen en amarillo y con un aviso; su descripción para GeminisWin la propone la IA al estilo de los artículos parecidos que ya tenemos, y se corrige escribiendo (con autocompletar).',
      'En «Propuestas de proveedor», abajo, solo quedan a la vista los pedidos que esperan propuesta: «Subir propuesta (PDF)» abre directamente el archivo. Los que ya están aceptados o decididos se pliegan en «Ya gestionadas»; ahí, «Ver propuesta» enseña lo que llegó por correo, qué se decidió y su PDF.',
      'Los abonos que llegan por correo salen arriba en «Propuestas de proveedor», con la reclamación de Devoluciones a la que responden ya marcada. «Cuadrar el abono con la reclamación» la da por abonada, guarda el PDF en ella, quita el correo de las dos pestañas y encarga a Gemma la compra negativa en GeminisWin (roturas, almacén 06; faltas, almacén 04).',
      '«Subir una factura o albarán que no llegó por correo» (en «Propuestas de proveedor»): escribe el número del pedido, del ERP o de GeminisWin, elige cuál es y sube el PDF. Se compara con ese pedido igual que lo que llega al buzón; decides cada diferencia y sacas el Excel para GeminisWin ya ajustado. En GeminisWin no cambia nada hasta que se importa ese Excel.',
      'Si el proveedor manda la propuesta corregida, en «Propuestas de proveedor» solo queda la última: un recuadro azul dice qué ha corregido, cuántas diferencias son nuevas (salen marcadas «NUEVA») y cuántas siguen igual con tu decisión ya puesta.',
      '«Aceptar todos los precios»: cuando una propuesta trae varias líneas con el precio cambiado (la subida anual, por ejemplo), este botón las pone todas en «Aceptar propuesta» de una vez. Después puedes cambiar a mano las que no quieras aceptar.',
      '«Correo de proveedores»: lo que E-milio coge del buzón de compras. Las propuestas se deciden en «Propuestas de proveedor» (apartado «Llegadas por correo»): ahí salen las diferencias, se decide cada una (Reclamar, Aceptar o Excluir; se guarda al momento) y después «Reclamar al proveedor» (le sale un correo con esas líneas; el pedido no cambia) o, en dos pasos: «1 · Pasar precios y cantidades al pedido del ERP» cambia el pedido con lo aceptado (lo que dejes sin decidir se queda como lo pediste; las peticiones de clientes pasan a «tramitada») y «2 · Aceptar la propuesta al proveedor y mandar a Gemma» abre el correo de aceptación al proveedor y, una vez enviado, pregunta si se manda a Gemma y abre la revisión: se miran descripción y referencia de cada línea (sobre todo los artículos nuevos, en amarillo) y «Revisado, mandar a Gemma» pone su Excel en la cola, sin descargarlo. Los pedidos que no pasan por propuesta (proveedor local, pedido hecho al comercial) siguen por «Importar pedido manual» o por la ficha del pedido, como siempre.',
      '«Importar pedido manual»: para los pedidos que no salen de Compras (los que se hacen con el comercial del proveedor). Arrastra el PDF a la zona punteada, o púlsala para buscarlo en el ordenador. Vale también el Excel (incluido el de la app «PDF a Excel») o una foto del pedido, albarán o factura del proveedor. El PDF lo lee el lector de proveedores homologados y, si no lo reconoce, la IA (revísalo). Antes de crear se ve qué artículo nuestro casa con cada línea (por la referencia del proveedor o el código de barras), cuáles son expositores y cuáles no están dados de alta; se pueden quitar líneas. «Crear pedido» lo deja pendiente con los precios del documento y su Excel para GeminisWin sale como siempre (expositores desglosados y lo no dado de alta en amarillo): antes se revisan descripción y referencia y «Revisado, mandar a Gemma» lo deja en la cola para subirlo a GeminisWin.',
      '«Importar pedido manual» con una FACTURA de Integral Informática (Mándatelo): si subes el PDF de su factura, la pantalla lo dice en un recuadro azul y el pedido se crea con las reglas de ese proveedor, igual que cuando la factura llega por correo: las referencias RE- van a su sobrepedido, se calculan los precios de venta desde el PVP recomendado, los portes van a los gastos del pedido y los artículos nuevos a la familia «solo Mándatelo». Tienen que entrar todas las líneas (deben sumar la base de la factura); si no suman, avisa y no crea nada, y si la factura ya tiene pedido no crea otro. La familia de cada sobrepedido se pone después, en el pedido. Si la factura es SOLO de regalos promocionales (se piden en factura aparte), marca la casilla: sus artículos nuevos van a la familia de regalos, que sí sube a la web. Una factura antigua (2023, con decimales en coma) no entra por aquí.',
      'En «Propuestas de proveedor» y «Correo de proveedores», el número en rojo con la pestaña en amarillo son los documentos que esperan tu revisión. Atender un documento en una lo quita de las dos: al crear su pedido, aceptar la propuesta o marcarlo revisado se cierran también sus copias y los documentos del mismo pedido con el mismo total. Si la factura trae otro total, se queda para que la mires. No avisan, y van directos a «Revisados» con el motivo: lo de Inforpor, UFP y Exadi, las facturas y albaranes repetidos o que cuadran con su pedido, las relaciones de facturas recibidas y las tarifas que subes tú y ya están cargadas. Sin nada pendiente, la pestaña vuelve a su color.',
      '«PEDIDO CREADO: falta revisarlo y mandarlo a Gemma» (en «Correo de proveedores»): el ERP ya hizo el pedido desde esa factura o albarán. Púlsalo para verlo, o usa «Revisar y mandar a Gemma». Si un artículo nuevo tiene una referencia casi igual a la de una ficha, la revisión avisa en rojo de que puede ser el mismo.',
      '«Fotos de artículos nuevos» (el Fotógrafo): la foto de cada artículo nuevo se prepara y se aprueba antes de que exista en GeminisWin; cuando GeminisWin le da el código, se empareja sola. Tiene su propia «Operativa» dentro.',
      '«Campañas» (vuelta al cole y similares): eliges los meses del año pasado y cuánto más quieres pedir (%). Por cada artículo propone lo vendido en esos meses más ese %, menos el stock y lo que está en camino, a cajas completas. Se revisa proveedor a proveedor y «Crear pedido» lo deja pendiente, con su Excel para GeminisWin. Al quedar en camino, la propuesta semanal no lo vuelve a pedir.',
      '«Pueden esperar»: los proveedores con un pedido por debajo de 500 € (o de su pedido mínimo, si es mayor) se apartan aquí para juntarlo con el de otra semana. Si alguno trae una petición de cliente, sale en «Para decidir» aunque el pedido sea pequeño. Se pueden enviar igual con «Revisar y enviar». El importe se cambia en el parámetro compras.pedido_pequeno.',
      '«Puede esperar» (botón en cada proveedor de «Para decidir»): lo pasa a «Pueden esperar» hasta el lunes; ese día vuelve solo a «Para decidir». «Volver a decidir» lo devuelve antes.',
      '«Ocultar proveedor»: para los proveedores a los que no se hacen pedidos. Deja de salir en el Gestor. Se vuelve a mostrar marcando la casilla «Sale en el Gestor de Pedidos 2.0» en su ficha de proveedor.',
      'Los consumibles de informática (cartuchos, tóner, tambores y cintas) no salen aquí: se piden aparte cada semana comparando entre tres proveedores. Se pueden volver a incluir desde el parámetro compras.familias_aparte.',
      'Los obsequios (familia 055050) y los artículos de hogar del depósito de Mándatelo (808075), y los de sobrepedido (00003…) de Integral, no se proponen para pedir, ni aquí ni en campañas: solo salen si un cliente lo ha pedido con una petición. Se cambia en los parámetros compras.familias_solo_peticion y compras.codigos_solo_peticion.',
      '«No pedir solo» (en cada línea de la propuesta): marca el artículo «Bajo pedido». Deja de proponerse por mínimos y solo se pide cuando lo pide un cliente. Sirve para servicios (portes, fotocopias) y artículos que no se quieren tener en stock. Si el stock es negativo en GeminisWin se cuenta como 0.',
      '«Solo campaña» (en cada línea de la propuesta): para artículos de temporada (Oxford de la vuelta al cole, parte de Apli…). Deja de salir en la propuesta semanal y solo se propone en la pestaña «Campañas». Si lo pide un cliente, sí sale. Se deshace en la misma línea.',
      'Lista de pedidos: un pedido del ERP que Gemma ya subió a GeminisWin sale en una sola línea, la del ERP, con el número de GeminisWin debajo («GeminisWin 42-95861»); la compra de GeminisWin no se repite ni suma dos veces. Se puede buscar por cualquiera de los dos números.',
      '«Excel para GeminisWin»: al crear el pedido sale este enlace (y en la ficha del pedido, el botón verde de la barra de líneas). Abre primero la revisión: las líneas tal como irán (expositores desglosados), con descripción y referencia para corregir (se guarda al salir del campo; los artículos nuevos y las líneas sin referencia salen primero). «Revisado, mandar a Gemma» lo pone en la cola de Gemma; «Solo descargar» baja el Excel sin mandarlo. Los pedidos del Gestor que esperan la propuesta del proveedor se mandan a Gemma al aceptarlos en «Propuestas de proveedor». Gemma los sube a GeminisWin cuando se le pide (a demanda, con el ordenador libre). Es el Excel 5.0/95 con la hoja «fichero», el mismo que hace la app de Importación de Pedidos, listo para importarlo en Compras de GeminisWin. Sin tildes ni Ñ, porque ese formato no las admite. Si el pedido lleva artículos nuevos o expositores, la hoja aparte «INFORME» dice cuántas fotos están listas, cuáles faltan y el detalle de cada una, y el resumen de cada expositor desglosado (cuántos artículos y cuánto suman). La hoja «fichero», la que importa GeminisWin, no lleva ningún texto de más.',
    ],
  },
  {
    titulo: 'Bueno es saber',
    notas: [
      'El aviso «más barato en…» compara el precio neto por unidad con el de los otros proveedores dados de alta en la ficha del artículo.',
      'En camino: cuentan los pedidos del ERP pendientes o confirmados y los de GeminisWin sin actualizar que no estén recepcionados ni liquidados (llegan por el espejo), lo que falta por recibir de cada línea. Si un pedido está en los dos (el del ERP importado en GeminisWin) no se cuenta dos veces: de cada artículo se toma lo mayor.',
      'Pestaña «Peticiones de clientes»: pulsa un estado (Pendiente, Tramitada, Resuelta…) para verlo u ocultarlo; la lista se actualiza sola, sin «Aplicar». Solo salen peticiones de pedido (sin devoluciones). Por ahora es solo para consultar: las peticiones se cambian en GeminisWin (lo de aquí es su copia diaria).',
      'Peticiones de clientes: siguen pendientes mientras el pedido es una propuesta. Pasan solas a «tramitada» cuando el pedido se acepta, y a «resuelta» cuando se liquida, igual que con el Gestor de siempre.',
      'El pedido creado se ve y se cambia en Compras › Pedidos a Proveedores y en el Gestor de Pedidos a Proveedores.',
      'Los mínimos y máximos los calcula el ERP (los de las fichas de GeminisWin no se usan): venta media de los últimos 12 meses, más un margen para no quedarse sin stock durante el plazo de entrega (como mucho, lo que se vende en ese plazo: las subidas de temporada van por campañas); el máximo cubre tres semanas más de venta (parámetro compras.cobertura_dias), para no pedir cada semana al mismo proveedor. «Recalcular mínimos» los rehace con las ventas al día.',
      'Tipos: regular (se vende 9 o más meses del año), intermitente (4 a 8) y raro (3 o menos). Los raros no tienen mínimo hasta que decides: pestaña «Raros», «En stock» o «Bajo pedido». Bajo pedido = solo se pide cuando lo pide un cliente. Un raro sin decidir no se repone ni sale en el pedido.',
      'El botón «Raros por decidir» solo sale cuando hay alguno por decidir: con la lista a cero se esconde y vuelve solo, en rojo y con su número, cuando el recálculo de mínimos encuentra raros nuevos.',
      'Pestaña «Raros»: separados en grupos para ir por tandas: a 0 y vendidos en 30 días (empieza por aquí), a 0 vendidos hace 1 a 3 meses, hace 3 a 12 meses, sin venta en un año y con stock. El stock es solo el de Ofipapel (almacén 04).',
      'En «Raros» salen primero los que hoy tienen stock: si quieres seguir teniéndolos, márcalos «En stock»; si no, no se repondrán.',
      '«Condiciones» en cada proveedor: plazo de entrega real, pedido mínimo y portes gratis. Mandan sobre la ficha de GeminisWin y recalculan al momento los mínimos de sus artículos.',
      'Junto a cada artículo: lo que vende al mes y la última compra con cuántos días le dura al ritmo de venta de ahora.',
      'Las campañas (vuelta al cole, Navidad) no van por aquí: se piden comparando con el año anterior.',
    ],
  },
]

type Vista = 'decidir' | 'esperar' | 'aplazados' | 'raros' | 'campanas' | 'tarifas' | 'expositores' | 'importar' | 'propuestas' | 'peticiones' | 'pedidos' | 'correo' | 'fotos' | 'control'

/**
 * Dos zonas separadas (Rober, 23/11/2026): «distinguir los pedidos automáticos a proveedores, donde entra E-milio, de las
 * peticiones de clientes… cuando esté en peticiones no quiero ver los pedidos a proveedores y cuando esté en pedidos no
 * quiero ver las peticiones, a no ser las que estén incluidas en los pedidos».
 */
const ZONAS: { id: 'pedidos' | 'peticiones'; titulo: string; vistas: Vista[]; subs: { vista: Vista; titulo: string }[] }[] = [
  {
    id: 'pedidos',
    titulo: 'Pedidos a proveedores',
    vistas: ['decidir', 'esperar', 'aplazados', 'raros', 'propuestas', 'correo', 'tarifas', 'expositores', 'importar', 'campanas', 'fotos', 'control', 'pedidos'],
    subs: [
      { vista: 'decidir', titulo: 'Para decidir' },
      { vista: 'esperar', titulo: 'Pueden esperar' },
      { vista: 'raros', titulo: 'Raros por decidir' },
      { vista: 'pedidos', titulo: 'Pedidos hechos' },
      { vista: 'propuestas', titulo: 'Propuestas de proveedor' },
      { vista: 'correo', titulo: 'Correo de proveedores (E-milio)' },
      { vista: 'tarifas', titulo: 'Tarifas' },
      { vista: 'expositores', titulo: 'Expositores' },
      { vista: 'importar', titulo: 'Importar pedido manual' },
      { vista: 'campanas', titulo: 'Campañas' },
      { vista: 'fotos', titulo: 'Fotos de artículos nuevos' },
      { vista: 'control', titulo: 'Control de artículos nuevos' },
    ],
  },
  { id: 'peticiones', titulo: 'Peticiones de clientes', vistas: ['peticiones'], subs: [] },
]

const ULTIMA_VISTA = 'gestor2.vista'
const VISTAS: Vista[] = ['decidir', 'esperar', 'aplazados', 'raros', 'campanas', 'tarifas', 'expositores', 'importar', 'propuestas', 'peticiones', 'pedidos', 'correo', 'fotos', 'control']

export function GestorSemanalPage() {
  const [busqueda, setBusqueda] = useSearchParams()
  const pedidoInicial = useMemo(() => {
    const m = /^(.+)-(\d+)$/.exec(busqueda.get('pedido') ?? '')
    return m ? { tienda: m[1], numero: Number(m[2]) } : null
  }, [busqueda])
  const [datos, setDatos] = useState<Resumen[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<{ texto: string; pedido?: number; error?: boolean; enlace?: string | null } | null>(null)
  const [vista, setVista] = useState<Vista>(() => {
    const v = busqueda.get('vista')
    if (v === 'propuestas' || v === 'peticiones' || v === 'pedidos' || v === 'correo' || v === 'fotos') return v
    // Al volver de una ficha (un pedido, un artículo…) se abre la pestaña en la que se estaba (Rober, 29/12/2026).
    const ultima = sessionStorage.getItem(ULTIMA_VISTA) as Vista | null
    return ultima && VISTAS.includes(ultima) ? ultima : 'decidir'
  })
  useEffect(() => sessionStorage.setItem(ULTIMA_VISTA, vista), [vista])
  // Al cambiar de pestaña se quita «vista» de la dirección: si no, al volver de una ficha se abriría la del enlace y no la última.
  useEffect(() => {
    const v = busqueda.get('vista')
    if (v && v !== vista) setBusqueda((b) => (b.delete('vista'), b), { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vista])
  const [abierto, setAbierto] = useState<Resumen | null>(null)
  const [ayuda, setAyuda] = useState(false)
  const [verAgotados, setVerAgotados] = useState(false)
  const resueltasNuevas = useResueltasNuevas()
  // Factura o albarán del correo sin pedido: se lleva a «Importar pedido» para crear el suyo (Rober, 29/12/2026).
  const [docImportar, setDocImportar] = useState<DocumentoCorreo | null>(null)
  const enPeticiones = vista === 'peticiones'
  const [sinProveedor, setSinProveedor] = useState(0)
  const [estado, setEstado] = useState<Estado | null>(null)
  const [calculando, setCalculando] = useState(false)
  const [condiciones, setCondiciones] = useState<Resumen | null>(null)
  const [pequeno, setPequeno] = useState(300)
  const [fotosPend, setFotosPend] = useState(0)
  // Proveedores a los que no se hacen pedidos (compras.proveedores_ocultos): no salen en el Gestor (Rober, 9/12/2026).
  const [ocultos, setOcultos] = useState<string[]>([])

  // Documentos esperando revisión, para que se vea en la pestaña sin entrar (Rober, 30/12/2026). Cuentan lo mismo que
  // enseña cada una; las ya reclamadas no cuentan en ninguna: esperan al proveedor.
  const [esperan, setEsperan] = useState({ propuestas: 0, correo: 0 })
  const contarDocumentos = useCallback(async () => {
    const { data, error: e } = await supabase
      .from('correo_proveedor_documento')
      .select('id, tipo, total, diferencias, pedido_origen, pedido_tienda, pedido_numero, reclamada_en')
      .in('estado', ['nuevo', 'error'])
      .limit(1000)
    if (e) return // el contador es un aviso: si falla, se queda el último número y la pestaña sigue funcionando
    const ds = data ?? []
    const ped = (x: (typeof ds)[number]) => `${x.pedido_origen}|${x.pedido_tienda}|${x.pedido_numero}`
    // Los abonos (en negativo) se cuadran también en «Propuestas de proveedor», tengan pedido o no.
    const esAbono = (x: (typeof ds)[number]) => (x.tipo === 'factura' || x.tipo === 'albaran') && Number(x.total) < 0
    const propuestas = ds.filter((x) => esAbono(x) || (x.pedido_numero != null && !x.reclamada_en && (x.tipo === 'propuesta'
      ? !ds.some((y) => y.tipo === 'propuesta' && y.id > x.id && ped(y) === ped(x))
      : (x.tipo === 'albaran' || x.tipo === 'factura') && (x.diferencias ?? 0) > 0)))
    setEsperan({ propuestas: propuestas.length, correo: ds.filter((x) => !x.reclamada_en).length })
  }, [])
  useEffect(() => {
    void contarDocumentos()
    const t = setInterval(() => void contarDocumentos(), 60_000)
    const alAtender = () => void contarDocumentos()
    window.addEventListener(EVENTO_DOCUMENTOS, alAtender)
    return () => {
      clearInterval(t)
      window.removeEventListener(EVENTO_DOCUMENTOS, alAtender)
    }
  }, [contarDocumentos, vista])

  const cargar = useCallback(async () => {
    setError(null)
    const { data, error: e } = await supabase.rpc('fn_compras_semanal_proveedores')
    if (e) return setError(e.message)
    supabase.rpc('fn_compras_semanal_sin_proveedor').then(({ data: n }) => setSinProveedor(Number(n ?? 0)))
    supabase
      .from('parametro')
      .select('valor')
      .eq('clave', 'compras.pedido_pequeno')
      .maybeSingle()
      .then(({ data: pp }) => pp && Number(pp.valor) >= 0 && setPequeno(Number(pp.valor)))
    supabase
      .from('parametro')
      .select('valor')
      .eq('clave', 'compras.proveedores_ocultos')
      .maybeSingle()
      .then(({ data: po }) => setOcultos(Array.isArray(po?.valor) ? (po!.valor as string[]) : []))
    // Pendientes = lo mismo que la pestaña «Pendientes»: sin foto, para aprobar o descartadas, quitando lo que
    // todavía no está dado de alta o marcado para la web.
    Promise.all([
      supabase.from('foto_articulo_nuevo').select('id').in('estado', ['sin_foto', 'revisar', 'descartada']).limit(5000),
      supabase.rpc('fn_fotografo_en_espera'),
    ]).then(([{ data: ps }, { data: esp }]) => {
      const enEspera = new Set(((esp ?? []) as { id: number }[]).map((x) => x.id))
      setFotosPend(((ps ?? []) as { id: number }[]).filter((x) => !enEspera.has(x.id)).length)
    })
    supabase.rpc('fn_compras_politica_estado').then(({ data: est }) => setEstado((est ?? null) as Estado | null))
    setDatos(
      ((data ?? []) as Resumen[])
        .map((r) => ({ ...r, importe: num(r.importe), unidades: num(r.unidades), compra_minima: r.compra_minima == null ? null : num(r.compra_minima), portes_gratis_desde: r.portes_gratis_desde == null ? null : num(r.portes_gratis_desde) }))
        .sort((a, b) => b.agotados - a.agotados || b.importe - a.importe),
    )
  }, [])
  useEffect(() => {
    void cargar()
  }, [cargar])

  // Pedido pequeño: por debajo de compras.pedido_pequeno (o del pedido mínimo del proveedor, si es mayor) y sin
  // peticiones de clientes, se aparta en «Pueden esperar» para juntarlo con el de otra semana (Rober, 18/11/2026).
  const limiteDe = useCallback((r: Resumen) => Math.max(pequeno, r.compra_minima ?? 0), [pequeno])
  const esPequeno = useCallback((r: Resumen) => !r.aplazado_hasta && r.con_peticion === 0 && r.importe < limiteDe(r), [limiteDe])
  const visibles = useMemo(() => (datos ?? []).filter((r) => !ocultos.includes(r.proveedor_codigo)), [datos, ocultos])
  const decidir = useMemo(() => visibles.filter((r) => !r.aplazado_hasta && !esPequeno(r)), [visibles, esPequeno])
  const provAgotados = useMemo(() => decidir.map((r) => r.proveedor_codigo), [decidir])
  // «Pueden esperar»: los pedidos pequeños y los que se han apartado con el botón «Puede esperar» hasta el lunes.
  const esperar = useMemo(() => visibles.filter((r) => esPequeno(r) || !!r.aplazado_hasta), [visibles, esPequeno])
  const aplazados = useMemo(() => visibles.filter((r) => r.aplazado_hasta), [visibles])
  const lista = vista === 'decidir' ? decidir : vista === 'esperar' ? esperar : vista === 'aplazados' ? aplazados : []

  // El Excel para GeminisWin pasa siempre por la revisión de descripción y referencia antes de ir a Gemma (Rober, 6/12/2026).
  const revision = useRevisarGemma((texto) => setAviso({ texto, error: esErrorExcel(texto) }))
  const excel = (numero: number) => revision.abrir(TIENDA, numero)

  async function recalcular() {
    setError(null)
    setCalculando(true)
    const { data, error: e } = await supabase.rpc('fn_compras_politica_calcular')
    setCalculando(false)
    if (e) return setError(e.message)
    const d = data as Estado & { articulos: number }
    setAviso({ texto: `Mínimos recalculados: ${d.con_minimo} artículos con mínimo (${d.regulares} regulares, ${d.intermitentes} intermitentes). ${d.raros_por_decidir} raros por decidir.` })
    await cargar()
  }

  async function aplazar(r: Resumen, dias: number) {
    setError(null)
    const { error: e } = await supabase.rpc('fn_compras2_aplazar', { p_proveedor: r.proveedor_codigo, p_dias: dias, p_motivo: null })
    if (e) return setError(e.message)
    setAviso({ texto: dias ? `${r.proveedor_nombre ?? r.proveedor_codigo} pasa a «Pueden esperar» hasta el lunes.` : `${r.proveedor_nombre ?? r.proveedor_codigo} vuelve a «Para decidir».` })
    await cargar()
  }

  /** «Puede esperar»: lo aparta hasta el domingo; el lunes vuelve solo a «Para decidir». */
  function puedeEsperar(r: Resumen) {
    const hoy = new Date().getDay() // 0 = domingo
    void aplazar(r, Math.max(1, (7 - hoy) % 7))
  }

  async function ocultar(r: Resumen) {
    if (!confirm(`¿Ocultar ${r.proveedor_nombre ?? r.proveedor_codigo} del Gestor de Pedidos? Se vuelve a mostrar desde su ficha de proveedor (casilla «Sale en el Gestor de Pedidos 2.0»).`)) return
    setError(null)
    const { data, error: e } = await supabase.rpc('fn_compras_proveedor_ocultar', { p_proveedor: r.proveedor_codigo, p_ocultar: true })
    if (e) return setError(e.message)
    setOcultos(Array.isArray(data) ? (data as string[]) : [...ocultos, r.proveedor_codigo])
    setAviso({ texto: `${r.proveedor_nombre ?? r.proveedor_codigo} ya no sale en el Gestor de Pedidos.` })
  }

  return (
    <div className="mx-auto flex w-full flex-col gap-4 p-3 text-[#1b2540]">
      {revision.modal}
      <nav className="flex flex-wrap items-center gap-2 border-b border-[#d5dcec] pb-3 print:hidden">
        {ZONAS.map((z) => (
          <Pestana key={z.id} grande activa={z.vistas.includes(vista)} onClick={() => !z.vistas.includes(vista) && setVista(z.vistas[0])}>
            {z.titulo}
            {z.id === 'peticiones' && <Globo n={resueltasNuevas} className="absolute -right-2 -top-2" />}
          </Pestana>
        ))}
      </nav>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold leading-tight">{enPeticiones ? 'Peticiones de clientes' : 'Pedidos de la semana'}</h1>
          <p className="text-[14px] text-[#5b6680]">
            {enPeticiones
              ? 'Lo que piden los clientes y no hay en tienda: pendientes, tramitadas a un pedido y resueltas (la mercancía ya llegó, para preparar y repartir).'
              : 'Lo que el programa propone pedir a cada proveedor, según el stock mínimo y máximo. Tú decides qué se envía.'}
          </p>
          {!enPeticiones && estado?.calculado_en && (
            <p className="text-[13px] text-[#7a849c]">
              Mínimos del ERP calculados el {fecha(estado.calculado_en.slice(0, 10))} · {estado.con_minimo} artículos con mínimo · {estado.raros_por_decidir} raros por decidir
            </p>
          )}
        </div>
        <div className={`flex items-center gap-2 print:hidden ${enPeticiones ? 'hidden' : ''}`}>
          <button type="button" onClick={() => void recalcular()} disabled={calculando} className="flex h-9 items-center gap-1.5 rounded-full border border-[#d5dcec] bg-white px-3 text-[14px] hover:bg-[#f1f5fd] disabled:opacity-50">
            <Calculator size={15} /> {calculando ? 'Calculando…' : 'Recalcular mínimos'}
          </button>
          <button type="button" onClick={() => void cargar()} className="flex h-9 items-center gap-1.5 rounded-full border border-[#d5dcec] bg-white px-3 text-[14px] hover:bg-[#f1f5fd]">
            <RefreshCw size={15} /> Actualizar
          </button>
          <button type="button" onClick={() => setAyuda(true)} className="flex h-9 items-center gap-1.5 rounded-full border border-[#d5dcec] bg-white px-3 text-[14px] hover:bg-[#f1f5fd]">
            <CircleHelp size={15} /> Operativa
          </button>
        </div>
      </header>

      <section className={`grid grid-cols-2 gap-3 md:grid-cols-3 ${enPeticiones ? 'hidden' : ''}`}>
        <Dato titulo="Proveedores por decidir" valor={String(decidir.length)} />
        <Dato titulo="Importe propuesto" valor={eur0(decidir.reduce((s, r) => s + r.importe, 0))} />
        <Dato titulo="Artículos agotados" valor={String(decidir.reduce((s, r) => s + r.agotados, 0))} alerta onClick={() => setVerAgotados(true)} />
      </section>

      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {!enPeticiones &&
          // «Raros por decidir» se esconde cuando no queda ninguno (Rober, 20/12/2026); vuelve sola, en rojo y con su número, al aparecer raros nuevos.
          ZONAS[0].subs.filter((x) => x.vista !== 'raros' || vista === 'raros' || (estado?.raros_por_decidir ?? 1) > 0).map((x) => (
            <SubPestana key={x.vista} activa={vista === x.vista} onClick={() => setVista(x.vista)} tono={(x.vista === 'propuestas' || x.vista === 'correo') && esperan[x.vista] > 0 ? 'espera' : x.vista === 'decidir' || x.vista === 'pedidos' || x.vista === 'propuestas' ? 'principal' : x.vista === 'importar' ? 'manual' : x.vista === 'raros' ? 'aviso' : undefined}>
              {x.titulo}
              {x.vista === 'decidir' && ` · ${decidir.length}`}
              {x.vista === 'esperar' && ` · ${esperar.length}`}
              {x.vista === 'raros' && ` · ${estado?.raros_por_decidir ?? '…'}`}
              {x.vista === 'fotos' && fotosPend > 0 && ` · ${fotosPend}`}
              {(x.vista === 'propuestas' || x.vista === 'correo') && esperan[x.vista] > 0 && (
                <span
                  className="ml-2 inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[#c42b1c] px-1.5 text-[13px] font-bold tabular-nums text-white"
                  aria-label={`${esperan[x.vista]} por revisar`}
                >
                  {esperan[x.vista]}
                </span>
              )}
            </SubPestana>
          ))}
        {error && (
          <span role="alert" className="text-[14px] font-bold text-[#c42b1c]">
            {error}
          </span>
        )}
        {aviso && (
          <span role="status" className={`text-[14px] font-bold ${aviso.error ? 'text-[#b42318]' : 'text-[#127a12]'}`}>
            {aviso.texto}{' '}
            {aviso.pedido != null && (
              <>
                {aviso.enlace && (
                  <a href={aviso.enlace} target="_blank" rel="noreferrer" className="mr-2 underline">
                    Abrir el correo en Outlook
                  </a>
                )}
                <button type="button" onClick={() => excel(aviso.pedido!)} className="mr-2 inline-flex items-center gap-1 underline">
                  <FileSpreadsheet size={14} /> Excel para GeminisWin
                </button>
                <button type="button" onClick={() => setVista('pedidos')} className="underline">
                  Verlo en «Pedidos a proveedor»
                </button>
              </>
            )}
          </span>
        )}
      </div>

      {enPeticiones && sinProveedor > 0 && (
        <p className="rounded-xl border border-[#f1d58a] bg-[#fff8e1] px-4 py-2 text-[14px] text-[#6b4a00]">
          Hay <b>{sinProveedor}</b> {sinProveedor === 1 ? 'petición de cliente que no sale' : 'peticiones de clientes que no salen'} en ninguna propuesta: ni la petición ni el artículo tienen proveedor.{' '}
          <Link to="/peticiones" className="font-semibold underline">
            Ver peticiones
          </Link>
        </p>
      )}
      {datos === null && !error && <p className="text-[15px] text-[#5b6680]">Calculando las propuestas…</p>}
      {vista === 'campanas' && <Campanas />}
      {vista === 'tarifas' && <Tarifas />}
      {vista === 'expositores' && <Expositores />}
      {vista === 'importar' && <ImportarPedido documento={docImportar} onDocumentoHecho={() => setDocImportar(null)} />}
      {vista === 'propuestas' && <Propuestas pedidoInicial={pedidoInicial} />}
      {vista === 'pedidos' && <PedidosControl />}
      {vista === 'correo' && <CorreoProveedores onIrAPropuestas={() => (setBusqueda({}, { replace: true }), setVista('propuestas'))} onCrearPedido={(d) => (setDocImportar(d), setVista('importar'))} />}
      {vista === 'control' && <ControlNuevos />}
      {vista === 'fotos' && <FotosNuevas articuloInicial={busqueda.get('articulo')} />}
      {vista === 'peticiones' && (
        <div className="overflow-hidden rounded-2xl border border-[#e1e7f3] bg-white p-2 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
          <TabPeticiones onError={setError} />
        </div>
      )}
      {vista === 'raros' && (
        <Raros
          proveedores={(datos ?? []).map((r) => ({ codigo: r.proveedor_codigo, nombre: r.proveedor_nombre }))}
          onCambio={() => void cargar()}
          onError={setError}
        />
      )}
      {(vista === 'decidir' || vista === 'esperar' || vista === 'aplazados') && datos !== null && !lista.length && (
        <p className="rounded-2xl border border-dashed border-[#c9d3e8] bg-white p-8 text-center text-[15px] text-[#5b6680]">
          {vista === 'decidir' ? 'No hay nada que pedir: ningún artículo con mínimo está por debajo de él.' : 'No hay ningún proveedor que pueda esperar.'}
        </p>
      )}

      <section className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {!enPeticiones && lista.map((r) => (
          <Ficha key={r.proveedor_codigo} r={r} pequeno={esPequeno(r) ? limiteDe(r) : null} onAbrir={() => setAbierto(r)} onAplazar={(d) => void aplazar(r, d)} onEsperar={() => puedeEsperar(r)} onOcultar={() => void ocultar(r)} onCondiciones={() => setCondiciones(r)} />
        ))}
      </section>

      {abierto && (
        <Propuesta
          r={abierto}
          onCerrar={() => setAbierto(null)}
          onCreado={(texto, numero, enlace) => {
            setAbierto(null)
            setAviso({ texto, pedido: numero, enlace })
            void cargar()
          }}
        />
      )}
      {condiciones && (
        <Condiciones
          r={condiciones}
          onCerrar={() => setCondiciones(null)}
          onGuardado={(texto) => {
            setCondiciones(null)
            setAviso({ texto })
            void cargar()
          }}
        />
      )}
      {verAgotados && <ListaAgotados proveedores={provAgotados} onCerrar={() => setVerAgotados(false)} />}
      {ayuda && (
        <Capa titulo="Operativa" onCerrar={() => setAyuda(false)} ancho="max-w-[820px]">
          <GwOperativa bloques={OPERATIVA} />
        </Capa>
      )}
    </div>
  )
}

function Dato({ titulo, valor, alerta, onClick }: { titulo: string; valor: string; alerta?: boolean; onClick?: () => void }) {
  const dentro = (
    <>
      <div className="text-[13px] text-[#5b6680]">{titulo}</div>
      <div className={`text-[24px] font-bold tabular-nums ${alerta && valor !== '0' ? 'text-[#c42b1c]' : ''}`}>{valor}</div>
    </>
  )
  const clase = 'rounded-2xl border border-[#e1e7f3] bg-white px-4 py-3 text-left shadow-[0_1px_2px_rgba(20,40,90,0.06)]'
  return onClick ? (
    <button type="button" onClick={onClick} className={`${clase} hover:border-[#9fb3e0] hover:bg-[#f7f9fe]`} title="Ver la lista">
      {dentro}
    </button>
  ) : (
    <div className={clase}>{dentro}</div>
  )
}

/** 2026-03-05 → 05/03/26 (pequeño, para listas). */
const fechaCorta = (f: string | null) => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : 'nunca')

interface Agotado { articulo_codigo: string; descripcion: string; referencia_compra: string | null; proveedor_codigo: string; proveedor_nombre: string | null; stock_actual: number; pendiente_recibir: number }

/** Lista de los artículos agotados de los proveedores por decidir (Rober, 9/12/2026: al pinchar el número de agotados).
 *  Son los mismos que cuenta la tarjeta: stock 0 o menos en la propuesta de esos proveedores. */
function ListaAgotados({ proveedores, onCerrar }: { proveedores: string[]; onCerrar: () => void }) {
  const [filas, setFilas] = useState<Agotado[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [texto, setTexto] = useState('')
  // Buscador: código, referencia, proveedor o palabras de la descripción (todas, en cualquier orden, sin tildes).
  const vistas = useMemo(() => {
    const norm = (x: string | null | undefined) => (x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    const palabras = norm(texto).split(/\s+/).filter(Boolean)
    if (!filas || !palabras.length) return filas
    return filas.filter((l) => {
      const todo = norm(`${l.descripcion} ${l.articulo_codigo} ${l.referencia_compra ?? ''} ${l.proveedor_nombre ?? ''} ${l.proveedor_codigo}`)
      return palabras.every((w) => todo.includes(w))
    })
  }, [filas, texto])
  useEffect(() => {
    const quiero = new Set(proveedores)
    supabase.rpc('fn_compras_semanal_propuesta', { p_proveedor: null }).then(({ data, error: e }) => {
      if (e) return setError(e.message)
      const ls = ((data ?? []) as Agotado[])
        .map((l) => ({ ...l, stock_actual: Number(l.stock_actual) || 0, pendiente_recibir: Number(l.pendiente_recibir) || 0 }))
        .filter((l) => l.stock_actual <= 0 && quiero.has(l.proveedor_codigo))
      ls.sort((a, b) => (a.descripcion ?? '').localeCompare(b.descripcion ?? '', 'es', { sensitivity: 'base' }) || a.articulo_codigo.localeCompare(b.articulo_codigo))
      setFilas(ls)
    })
  }, [proveedores])
  return (
    <Capa titulo={`Artículos agotados${filas ? ` · ${vistas && vistas.length !== filas.length ? `${vistas.length} de ` : ''}${filas.length}` : ''}`} onCerrar={onCerrar}>
      {error && <p className="text-[14px] text-[#c42b1c]">{error}</p>}
      {!filas && !error && <p className="text-[14px] text-[#5b6680]">Cargando…</p>}
      {filas && (
        <input
          type="search"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Buscar por código, referencia, proveedor o palabras de la descripción"
          aria-label="Buscar artículo agotado"
          className="mb-3 h-11 w-full rounded-xl border border-[#d6deec] px-3 text-[16px]"
        />
      )}
      {vistas && !vistas.length && <p className="text-[14px] text-[#5b6680]">Ningún agotado coincide con «{texto}».</p>}
      {vistas && vistas.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[14px]">
            <thead>
              <tr className="border-b border-[#e1e7f3] text-left text-[12px] uppercase text-[#5b6680]">
                <th className="py-2 pr-2">Artículo</th>
                <th className="py-2 pr-2">Código</th>
                <th className="py-2 pr-2">Referencia</th>
                <th className="py-2 pr-2">Proveedor</th>
                <th className="py-2 pr-2 text-right">Stock</th>
                <th className="py-2 text-right">En camino</th>
              </tr>
            </thead>
            <tbody>
              {vistas.map((l) => (
                <tr key={`${l.proveedor_codigo}-${l.articulo_codigo}`} className="border-b border-[#f0f3f9]">
                  <td className="py-2 pr-2 font-semibold">{l.descripcion}</td>
                  <td className="py-2 pr-2 tabular-nums">{l.articulo_codigo}</td>
                  <td className="py-2 pr-2">{l.referencia_compra ?? ''}</td>
                  <td className="py-2 pr-2">{l.proveedor_nombre ?? l.proveedor_codigo}</td>
                  <td className="py-2 pr-2 text-right font-bold tabular-nums text-[#c42b1c]">{l.stock_actual.toLocaleString('de-DE')}</td>
                  <td className="py-2 text-right tabular-nums">{l.pendiente_recibir ? l.pendiente_recibir.toLocaleString('de-DE') : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Capa>
  )
}

// Rober, 19/12/2026: las tres que más usa (Para decidir, Pedidos hechos, Propuestas) van resaltadas en azul, y
// «Importar pedido manual» en naranja para que no se confunda con ellas.
function SubPestana({ activa, onClick, children, tono }: { activa: boolean; onClick: () => void; children: React.ReactNode; tono?: 'principal' | 'manual' | 'aviso' | 'espera' }) {
  const clase =
    tono === 'aviso'
      ? activa ? 'h-9 px-4 text-[14px] font-bold bg-[#c42b1c] text-white shadow-sm' : 'h-9 px-4 text-[14px] font-bold border-2 border-[#c42b1c] bg-[#fdecea] text-[#a12217] hover:bg-[#fbd9d5]'
    : tono === 'espera'
      ? `h-9 px-4 text-[14px] font-bold border-2 border-[#d9a400] text-[#5c4300] ${activa ? 'bg-[#ffd95a] shadow-sm' : 'bg-[#fff3c4] hover:bg-[#ffe99a]'}`
    : tono === 'principal'
      ? activa ? 'h-9 px-4 text-[14px] font-bold bg-[#1d3a8a] text-white shadow-sm' : 'h-9 px-4 text-[14px] font-bold border-2 border-[#1d3a8a] bg-[#eaf0fd] text-[#1d3a8a] hover:bg-[#dbe5fb]'
      : tono === 'manual'
        ? activa ? 'h-9 px-4 text-[14px] font-bold bg-[#b45309] text-white shadow-sm' : 'h-9 px-4 text-[14px] font-bold border-2 border-[#b45309] bg-[#fff4e5] text-[#92400e] hover:bg-[#ffe8c7]'
        : `h-8 px-3 text-[13px] font-semibold ${activa ? 'bg-[#dbe5fb] text-[#1d3a8a]' : 'bg-white text-[#1b2540] hover:bg-[#eef3fd]'}`
  return (
    <button type="button" onClick={onClick} aria-pressed={activa} className={`rounded-full ${clase}`}>
      {children}
    </button>
  )
}

function Pestana({ activa, onClick, children, grande = false }: { activa: boolean; onClick: () => void; children: React.ReactNode; grande?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={activa} className={`relative rounded-full font-semibold ${grande ? 'h-11 px-6 text-[17px]' : 'h-9 px-4 text-[14px]'} ${activa ? 'bg-[#1d3a8a] text-white' : 'border border-[#d5dcec] bg-white text-[#1b2540] hover:bg-[#f1f5fd]'}`}>
      {children}
    </button>
  )
}

function Ficha({ r, pequeno, onAbrir, onAplazar, onEsperar, onOcultar, onCondiciones }: { r: Resumen; pequeno: number | null; onAbrir: () => void; onAplazar: (dias: number) => void; onEsperar: () => void; onOcultar: () => void; onCondiciones: () => void }) {
  // La barra mide lo que falta para portes gratis: es lo que importa al pedir (Rober, 15/12/2026), no el pedido mínimo.
  const portes = r.portes_gratis_desde && r.portes_gratis_desde > 0 ? r.portes_gratis_desde : null
  const llega = portes == null || r.importe >= portes
  const pct = portes ? Math.min(100, Math.round((r.importe / portes) * 100)) : 100
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-[#e1e7f3] bg-white p-4 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate text-[17px] font-bold" title={r.proveedor_nombre ?? ''}>
            {r.proveedor_nombre ?? '(sin nombre)'}
          </h2>
          <div className="text-[12px] text-[#7a849c]">
            {r.proveedor_codigo}
            {r.ultimo_pedido ? ` · último pedido ${fecha(r.ultimo_pedido)}` : ''}
          </div>
        </div>
        <div className="shrink-0 text-right text-[22px] font-bold tabular-nums">{eur0(r.importe)}</div>
      </div>

      <div className="flex flex-wrap gap-1.5 text-[13px]">
        <Chip>{r.articulos} {r.articulos === 1 ? 'artículo' : 'artículos'}</Chip>
        {pequeno != null && <Chip color="ambar">Pedido pequeño: se junta hasta {eur0(pequeno)}</Chip>}
        {r.agotados > 0 && (
          <Chip color="rojo">
            <PackageX size={13} /> {r.agotados} sin stock
          </Chip>
        )}
        {r.con_peticion > 0 && (
          <Chip color="azul">
            <UserRound size={13} /> {r.con_peticion} con petición de cliente
          </Chip>
        )}
        {r.mas_baratos_en_otro > 0 && (
          <Chip color="ambar">
            <TrendingDown size={13} /> {r.mas_baratos_en_otro} más {r.mas_baratos_en_otro === 1 ? 'barato' : 'baratos'} en otro
          </Chip>
        )}
        {r.dias_entrega ? (
          <Chip color={r.condiciones_erp ? undefined : 'ambar'}>
            <Truck size={13} /> {r.dias_entrega} días{r.condiciones_erp ? '' : ' (ficha de GeminisWin)'}
          </Chip>
        ) : null}
        <button type="button" onClick={onCondiciones} className="inline-flex items-center gap-1 rounded-full border border-[#d5dcec] px-2.5 py-0.5 font-semibold text-[#33415f] hover:bg-[#f1f5fd]">
          <Settings2 size={13} /> Condiciones
        </button>
      </div>

      <div>
        <div className="h-2 overflow-hidden rounded-full bg-[#e9eef8]">
          <div className={`h-full rounded-full ${llega ? 'bg-[#1f9d55]' : 'bg-[#e0a100]'}`} style={{ width: `${pct}%` }} />
        </div>
        <div className={`mt-1 text-[13px] font-semibold ${llega ? 'text-[#127a12]' : 'text-[#8a5a00]'}`}>
          {portes == null ? 'Sin dato de portes gratis (ponlo en «Condiciones»)' : llega ? `Portes pagados (desde ${eur0(portes)})` : `Faltan ${eur0(portes - r.importe)} para portes gratis (${eur0(portes)})`}
        </div>
      </div>

      {r.aplazado_hasta && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] text-[#5b6680]">Puede esperar hasta el {fecha(r.aplazado_hasta)}</span>
          <button type="button" onClick={() => onAplazar(0)} className="h-9 rounded-full border border-[#d5dcec] px-4 text-[14px] font-semibold hover:bg-[#f1f5fd]">
            Volver a decidir
          </button>
        </div>
      )}
      <div className="relative flex gap-2">
        <button type="button" onClick={onAbrir} className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#1d3a8a] text-[15px] font-semibold text-white hover:bg-[#16306f]">
          <Send size={15} /> Revisar y enviar
        </button>
      </div>
      <div className="flex gap-2">
        {!r.aplazado_hasta && pequeno == null && (
          <button type="button" onClick={onEsperar} title="Lo pasa a «Pueden esperar» hasta el lunes" className="h-9 flex-1 rounded-full border border-[#d5dcec] px-3 text-[14px] font-semibold hover:bg-[#f1f5fd]">
            Puede esperar
          </button>
        )}
        <button type="button" onClick={onOcultar} title="No le haces pedidos: deja de salir en el Gestor" className="h-9 flex-1 rounded-full border border-[#d5dcec] px-3 text-[14px] font-semibold text-[#7a3e00] hover:bg-[#fff4d6]">
          Ocultar proveedor
        </button>
      </div>
    </article>
  )
}

function Chip({ children, color }: { children: React.ReactNode; color?: 'rojo' | 'ambar' | 'azul' }) {
  const c = color === 'rojo' ? 'bg-[#fdecea] text-[#b3261e]' : color === 'azul' ? 'bg-[#dfe9ff] text-[#16306f]' : color === 'ambar' ? 'bg-[#fff4d6] text-[#7a5200]' : 'bg-[#eef2fb] text-[#33415f]'
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${c}`}>{children}</span>
}

function Capa({ titulo, onCerrar, children, ancho = 'max-w-[1100px]' }: { titulo: string; onCerrar: () => void; children: React.ReactNode; ancho?: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-[#0b1530]/40 p-3 md:p-8" onKeyDown={(e) => e.key === 'Escape' && onCerrar()}>
      <div role="dialog" aria-label={titulo} className={`w-full ${ancho} rounded-2xl bg-white shadow-2xl`}>
        <div className="flex items-center justify-between gap-2 border-b border-[#e1e7f3] px-5 py-3">
          <h2 className="truncate text-[19px] font-bold">{titulo}</h2>
          <button type="button" aria-label="Cerrar" onClick={onCerrar} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[#f1f5fd]">
            <X size={18} />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

/** La propuesta de un proveedor: se quita lo que no se quiera, se cambian cantidades y se crea el pedido. */
function Propuesta({ r, onCerrar, onCreado }: { r: Resumen; onCerrar: () => void; onCreado: (texto: string, numero: number, enlace?: string | null) => void }) {
  const [lineas, setLineas] = useState<Linea[] | null>(null)
  const [cant, setCant] = useState<Record<string, number>>({})
  const [fuera, setFuera] = useState<Set<string>>(new Set())
  const [bajoPedido, setBajoPedido] = useState<Set<string>>(new Set())
  const [campana, setCampana] = useState<Set<string>>(new Set())
  // Rober 15/12/2026: cambiar el proveedor habitual del artículo (solo en el ERP) desde la propia propuesta.
  const [cambiando, setCambiando] = useState<string | null>(null)
  const [pasado, setPasado] = useState<Record<string, string>>({})

  async function noPedirSolo(l: Linea) {
    setError(null)
    const { error: e } = await supabase.rpc('fn_compras_articulo_decidir', { p_articulo: l.articulo_codigo, p_decision: 'bajo_pedido', p_motivo: 'Desde la propuesta semanal' })
    if (e) return setError(e.message)
    setBajoPedido(new Set(bajoPedido).add(l.articulo_codigo))
    setFuera(new Set(fuera).add(l.articulo_codigo))
  }

  // Rober 15/12/2026: artículos de temporada (Oxford, parte de Apli…). Fuera de la propuesta semanal, sí en «Campañas».
  async function soloCampana(l: Linea) {
    setError(null)
    const { error: e } = await supabase.rpc('fn_compras_articulo_decidir', { p_articulo: l.articulo_codigo, p_decision: 'campana', p_motivo: 'Desde la propuesta semanal' })
    if (e) return setError(e.message)
    setCampana(new Set(campana).add(l.articulo_codigo))
    setFuera(new Set(fuera).add(l.articulo_codigo))
  }

  async function deshacerBajoPedido(l: Linea) {
    setError(null)
    const { error: e } = await supabase.rpc('fn_compras_articulo_decidir', { p_articulo: l.articulo_codigo, p_decision: null, p_motivo: null })
    if (e) return setError(e.message)
    const b = new Set(bajoPedido)
    b.delete(l.articulo_codigo)
    setBajoPedido(b)
    const c = new Set(campana)
    c.delete(l.articulo_codigo)
    setCampana(c)
    const f = new Set(fuera)
    f.delete(l.articulo_codigo)
    setFuera(f)
  }
  const [error, setError] = useState<string | null>(null)
  const [creando, setCreando] = useState(false)

  useEffect(() => {
    supabase.rpc('fn_compras_semanal_propuesta', { p_proveedor: r.proveedor_codigo }).then(({ data, error: e }) => {
      if (e) return setError(e.message)
      const ls = ((data ?? []) as Linea[]).map((l) => ({ ...l, stock_actual: num(l.stock_actual), pendiente_recibir: num(l.pendiente_recibir), stock_minimo: num(l.stock_minimo), stock_maximo: num(l.stock_maximo), peticiones: num(l.peticiones), cantidad_sugerida: num(l.cantidad_sugerida), coste: num(l.coste), importe: num(l.importe), mejor_coste: l.mejor_coste == null ? null : num(l.mejor_coste), venta_mes: l.venta_mes == null ? null : num(l.venta_mes), ultima_compra_uds: l.ultima_compra_uds == null ? null : num(l.ultima_compra_uds) }))
      ls.sort((a, b) => (a.descripcion ?? '').localeCompare(b.descripcion ?? '', 'es', { sensitivity: 'base' }) || a.articulo_codigo.localeCompare(b.articulo_codigo))
      setLineas(ls)
      setCant(Object.fromEntries(ls.map((l) => [l.articulo_codigo, l.cantidad_sugerida])))
    })
  }, [r.proveedor_codigo])

  const elegidas = (lineas ?? []).filter((l) => !fuera.has(l.articulo_codigo) && (cant[l.articulo_codigo] ?? 0) > 0)
  const total = elegidas.reduce((s, l) => s + (cant[l.articulo_codigo] ?? 0) * l.coste, 0)

  // «Crear y enviar al proveedor» (Rober, 23/12/2026): tras crear el pedido se abre un cuadro con el correo (Para, asunto y
  // texto), como en las reclamaciones de roturas. No sale nada hasta que la persona pulsa «Enviar». Antes se dejaba un
  // borrador en compras@ —sin destinatario si el proveedor no estaba repasado— y parecía que ya se había enviado.
  // El PDF lleva referencia, descripción y cantidad, sin precios. Aún no hay número de GeminisWin: va con el del ERP.
  const [correo, setCorreo] = useState<{ numero: number; resumen: string } | null>(null)
  const [para, setPara] = useState('')
  const [asunto, setAsunto] = useState('')
  const [cuerpo, setCuerpo] = useState('')
  const [paso, setPaso] = useState<string | null>(null)
  const [errorCorreo, setErrorCorreo] = useState<string | null>(null)
  const nombreProv = r.proveedor_nombre?.trim() || r.proveedor_codigo

  async function abrirCorreo(numero: number, lineasPedido: number, resumen: string) {
    setErrorCorreo(null)
    setAsunto(asuntoPedido(numero))
    setCuerpo(cuerpoPedido(nombreProv, numero, lineasPedido))
    // El correo para pedidos ya repasado en «Correos de proveedores» manda; si no, el de la ficha, para que lo revises.
    const [{ data: repasado }, { data: ficha }] = await Promise.all([
      supabase.rpc('fn_proveedor_correo_para', { p_proveedor: r.proveedor_codigo, p_uso: 'pedidos' }),
      supabase.from('proveedor').select('email').eq('codigo', r.proveedor_codigo).maybeSingle(),
    ])
    setPara(String(repasado ?? '').trim() || String(ficha?.email ?? '').trim())
    setCorreo({ numero, resumen })
  }

  async function enviarCorreo() {
    if (!correo) return
    setErrorCorreo(null)
    if (!para.trim()) return setErrorCorreo('Escribe el correo del proveedor en «Para».')
    try {
      setPaso('Preparando el PDF…')
      const { data: ls, error: eL } = await supabase.from('pedido_proveedor_linea').select('articulo_codigo, codigo_compra, descripcion, cantidad').eq('tienda_terminal_codigo', TIENDA).eq('numero', correo.numero).order('linea')
      if (eL) throw new Error(eL.message)
      const filas = ((ls ?? []) as { articulo_codigo: string | null; codigo_compra: string | null; descripcion: string | null; cantidad: number }[]).map((l) => ({ referencia: l.codigo_compra || l.articulo_codigo || '', descripcion: l.descripcion ?? '', cantidad: Number(l.cantidad) || 0 }))
      if (!filas.length) throw new Error('El pedido no tiene líneas.')
      const fecha = new Date().toLocaleDateString('es-ES', { timeZone: 'Atlantic/Canary' })
      const pdf = pdfPedidoProveedor({ numero: correo.numero, fecha, proveedor: nombreProv, lineas: filas, logo: await cargarLogoPdf() })
      const archivo = `pedidos/${TIENDA}-${correo.numero}/${crypto.randomUUID()}.pdf`
      const { error: eSubir } = await supabase.storage.from('correo_proveedores').upload(archivo, pdf, { contentType: 'application/pdf' })
      if (eSubir) throw new Error(`No se ha podido subir el PDF: ${eSubir.message}`)
      setPaso('Enviando el correo…')
      const { data, error: eR } = await supabase.rpc('fn_compras_pedido_enviar_correo', {
        p_tienda: TIENDA, p_numero: correo.numero, p_para: para, p_asunto: asunto, p_cuerpo: cuerpo, p_archivo: archivo, p_nombre_pdf: nombrePdfPedido(correo.numero),
      })
      if (eR) throw new Error(eR.message)
      // Que salga ya, sin esperar a los 10 minutos del programador de la cola.
      await supabase.functions.invoke('correo-enviar', { body: {} }).catch(() => null)
      const d = data as { correo_id: number; para: string }
      const { data: est } = await supabase.rpc('fn_compras_pedido_correo_estado', { p_correo: d.correo_id })
      const e2 = est as { enviado_en: string | null; error: string | null } | null
      setPaso(null)
      const fin = e2?.enviado_en
        ? ` Correo enviado a ${d.para} desde compras@, con el PDF.`
        : e2?.error
          ? ` OJO: el correo para ${d.para} NO ha salido todavía (${e2.error}). Se reintenta solo cada 10 minutos.`
          : ` El correo para ${d.para} está en la cola: sale solo en menos de 10 minutos.`
      onCreado(correo.resumen + fin, correo.numero, null)
    } catch (x) {
      setPaso(null)
      setErrorCorreo(x instanceof Error ? x.message : String(x))
    }
  }

  async function crear(enviar = false) {
    setError(null)
    if (!elegidas.length) return setError('No hay ninguna línea marcada.')
    setCreando(true)
    const { data, error: e } = await supabase.rpc('fn_compras_crear_pedido', {
      p_proveedor: r.proveedor_codigo,
      p_lineas: elegidas.map((l) => ({ articulo: l.articulo_codigo, cantidad: cant[l.articulo_codigo] })),
      p_almacen: null,
      p_observaciones: 'Propuesta semanal por mínimos y máximos (Gestor de Pedidos 2.0): revisar antes de confirmar',
      p_tienda: TIENDA,
    })
    if (e) return setCreando(false), setError(e.message)
    const d = data as { numero: number; lineas: number; total: number }
    // Pedido hecho: el proveedor pasa a «Pueden esperar» hasta la semana que viene, para que no vuelva a
    // ofrecer lo que se desmarcó ni lo que acaba de pedirse (el lunes vuelve solo a «Para decidir»).
    const hoy = new Date().getDay() // 0 = domingo
    await supabase.rpc('fn_compras2_aplazar', { p_proveedor: r.proveedor_codigo, p_dias: Math.max(1, (7 - hoy) % 7), p_motivo: `Pedido ${d.numero} hecho` })
    setCreando(false)
    const resumen = `Pedido ${d.numero} creado para ${r.proveedor_nombre ?? r.proveedor_codigo}: ${d.lineas} líneas, ${eur(num(d.total))}. Queda pendiente y el proveedor no vuelve a salir hasta el lunes.`
    // Con «enviar» no se cierra todavía: se abre el cuadro del correo para poner la dirección.
    if (enviar) return void abrirCorreo(d.numero, d.lineas, resumen)
    onCreado(resumen, d.numero, null)
  }

  return (
    <Capa titulo={`${r.proveedor_nombre ?? r.proveedor_codigo} · propuesta de pedido`} onCerrar={onCerrar}>
      {!lineas && !error && <p className="text-[15px] text-[#5b6680]">Cargando la propuesta…</p>}
      {lineas && (
        <div className="max-h-[58vh] overflow-auto rounded-xl border border-[#e1e7f3]">
          <table className="w-full border-collapse text-[14px]">
            <thead className="sticky top-0 z-10 bg-[#f4f7fc] text-left text-[12px] uppercase tracking-wide text-[#5b6680]">
              <tr>
                <th className="w-9 px-2 py-2" />
                <th className="px-2 py-2">Artículo</th>
                <th className="w-[210px] px-2 py-2">Stock</th>
                <th className="w-[100px] px-2 py-2 text-right">Pedir</th>
                <th className="w-[90px] px-2 py-2 text-right">Precio</th>
                <th className="w-[100px] px-2 py-2 text-right">Importe</th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((l) => {
                const quitada = fuera.has(l.articulo_codigo)
                const c = cant[l.articulo_codigo] ?? 0
                return (
                  <tr key={l.articulo_codigo} className={`border-t border-[#eef2f8] ${quitada ? 'opacity-45' : ''}`}>
                    <td className="px-2 py-2 text-center">
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        checked={!quitada}
                        aria-label={`Incluir ${l.descripcion}`}
                        onChange={() => {
                          const s = new Set(fuera)
                          if (quitada) s.delete(l.articulo_codigo)
                          else s.add(l.articulo_codigo)
                          setFuera(s)
                        }}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <div className="font-semibold">{l.descripcion}</div>
                      <div className="text-[12px] text-[#7a849c]">
                        {l.articulo_codigo}
                        {l.referencia_compra ? ` · ref. ${l.referencia_compra}` : ''}
                        {l.unidades_por_caja && l.unidades_por_caja > 1 ? ` · caja de ${uds(l.unidades_por_caja)}` : ''}
                      </div>
                      <div className="text-[12px] text-[#5b6680]">
                        {l.tipo === 'raro' ? <b className="text-[#7a5200]">Raro · </b> : l.tipo === 'intermitente' ? 'Intermitente · ' : ''}
                        {l.venta_mes ? `vende ~${uds(l.venta_mes)}/mes` : 'sin ventas en 12 meses'}
                        {l.ultima_compra_uds ? ` · última compra ${uds(l.ultima_compra_uds)} uds${l.ultima_compra_fecha ? ` el ${fecha(l.ultima_compra_fecha)}` : ''}` : ''}
                        {l.dias_dura_compra ? ` · le dura ~${l.dias_dura_compra} días` : ''}
                      </div>
                      {l.stock_actual < 0 && (
                        <div className="text-[12px] text-[#b42318]">Stock negativo en GeminisWin: se cuenta como 0.</div>
                      )}
                      {bajoPedido.has(l.articulo_codigo) ? (
                        <div className="text-[12px] font-semibold text-[#7a5200]">
                          Marcado «Bajo pedido»: ya no se propondrá solo (solo si lo pide un cliente).{' '}
                          <button type="button" onClick={() => void deshacerBajoPedido(l)} className="font-normal underline">
                            Deshacer
                          </button>
                        </div>
                      ) : campana.has(l.articulo_codigo) ? (
                        <div className="text-[12px] font-semibold text-[#7a5200]">
                          Marcado «Solo campaña»: ya no sale en la propuesta semanal, solo en «Campañas».{' '}
                          <button type="button" onClick={() => void deshacerBajoPedido(l)} className="font-normal underline">
                            Deshacer
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => void noPedirSolo(l)}
                            title="Marca el artículo «Bajo pedido»: deja de proponerse por mínimos y solo se pide cuando lo pide un cliente. Se puede deshacer aquí mismo"
                            className="mr-2 text-[12px] text-[#5b6680] underline hover:text-[#1d3a8a]"
                          >
                            No pedir solo
                          </button>
                          <button
                            type="button"
                            onClick={() => void soloCampana(l)}
                            title="Artículo de temporada: deja de salir en la propuesta semanal y solo se pide desde «Campañas» (vuelta al cole…). Se puede deshacer aquí mismo"
                            className="mr-2 text-[12px] text-[#5b6680] underline hover:text-[#1d3a8a]"
                          >
                            Solo campaña
                          </button>
                        </>
                      )}
                      {pasado[l.articulo_codigo] ? (
                        <div className="text-[12px] font-semibold text-[#185a18]">Ahora se pide a {pasado[l.articulo_codigo]} (cambiado en el ERP).</div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setCambiando(cambiando === l.articulo_codigo ? null : l.articulo_codigo)}
                          title="Cambia el proveedor habitual de este artículo, solo en el ERP (GeminisWin no se toca)"
                          className="text-[12px] text-[#5b6680] underline hover:text-[#1d3a8a]"
                        >
                          Cambiar proveedor
                        </button>
                      )}
                      {cambiando === l.articulo_codigo && (
                        <ElegirProveedor
                          articulo={l.articulo_codigo}
                          actual={r.proveedor_codigo}
                          onCerrar={() => setCambiando(null)}
                          onCambiado={(nombre) => {
                            setCambiando(null)
                            setPasado({ ...pasado, [l.articulo_codigo]: nombre })
                            setFuera(new Set(fuera).add(l.articulo_codigo))
                          }}
                        />
                      )}
                      {l.peticiones > 0 && (
                        <div className="mr-1 mt-0.5 inline-flex items-center gap-1 rounded-full bg-[#dfe9ff] px-2 py-0.5 text-[12px] font-semibold text-[#16306f]">
                          <UserRound size={12} /> {uds(l.peticiones)} {l.peticiones === 1 ? 'pedida por un cliente' : 'pedidas por clientes'}
                        </div>
                      )}
                      {l.mejor_proveedor && l.mejor_coste != null && (
                        <div className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-[#fff4d6] px-2 py-0.5 text-[12px] font-semibold text-[#7a5200]">
                          <TrendingDown size={12} /> Más barato en {l.mejor_proveedor_nombre ?? l.mejor_proveedor}: {eur(l.mejor_coste)} ({Math.round((1 - l.mejor_coste / l.coste) * 100)} % menos)
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-2">
                      <BarraStock stock={l.stock_actual} minimo={l.stock_minimo} maximo={l.stock_maximo} camino={l.pendiente_recibir} clientes={l.peticiones} pedir={quitada ? 0 : c} />
                    </td>
                    <td className="px-2 py-2 text-right">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        disabled={quitada}
                        aria-label={`Cantidad de ${l.descripcion}`}
                        className="h-8 w-[84px] rounded-lg border border-[#c9d3e8] px-2 text-right tabular-nums"
                        value={c}
                        onChange={(e) => setCant({ ...cant, [l.articulo_codigo]: Math.max(0, Number(e.target.value) || 0) })}
                      />
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{l.coste ? eur(l.coste) : <span className="text-[#c42b1c]">sin precio</span>}</td>
                    <td className="px-2 py-2 text-right font-semibold tabular-nums">{quitada ? '' : eur(c * l.coste)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[13px] text-[#5b6680]">
            {elegidas.length} {elegidas.length === 1 ? 'línea' : 'líneas'} · sin IGIC
          </div>
          <div className="text-[24px] font-bold tabular-nums">{eur(total)}</div>
          {r.portes_gratis_desde ? (
            <div className={`text-[13px] font-semibold ${total >= r.portes_gratis_desde ? 'text-[#127a12]' : 'text-[#8a5a00]'}`}>
              {total >= r.portes_gratis_desde ? 'Portes pagados' : `Faltan ${eur0(r.portes_gratis_desde - total)} para portes gratis`}
            </div>
          ) : null}
          {error && (
            <div role="alert" className="text-[14px] font-bold text-[#c42b1c]">
              {error}
            </div>
          )}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onCerrar} className="h-10 rounded-full border border-[#d5dcec] px-5 text-[15px] font-semibold hover:bg-[#f1f5fd]">
            Cancelar
          </button>
          <button type="button" onClick={() => void crear()} disabled={creando || !elegidas.length} className="flex h-10 items-center gap-1.5 rounded-full bg-[#1d3a8a] px-5 text-[15px] font-semibold text-white hover:bg-[#16306f] disabled:opacity-50">
            {creando ? 'Creando…' : 'Crear pedido'}
          </button>
          <button type="button" onClick={() => void crear(true)} disabled={creando || !elegidas.length} title="Crea el pedido y abre el correo al proveedor para que pongas la dirección y lo envíes" className="flex h-10 items-center gap-1.5 rounded-full bg-[#127a12] px-5 text-[15px] font-semibold text-white hover:bg-[#0e630e] disabled:opacity-50">
            <Send size={15} /> {creando ? 'Creando…' : 'Crear y enviar al proveedor'}
          </button>
        </div>
      </div>
      {correo && (
        <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-auto bg-[#0b1530]/50 p-3 md:p-8">
          <div role="dialog" aria-label="Enviar el pedido al proveedor" className="w-full max-w-[720px] rounded-2xl bg-white p-5 shadow-2xl">
            <h3 className="text-[19px] font-bold">Enviar el pedido {correo.numero} a {nombreProv}</h3>
            <p className="mt-1 text-[14px] text-[#5b6680]">El pedido ya está creado. El correo no sale hasta que pulses «Enviar». Lleva el PDF con referencia, descripción y cantidad, sin precios.</p>
            <label className="mt-3 block text-[14px] font-semibold" htmlFor="correo-para">Para (correo del proveedor; varios separados por ;)</label>
            <input id="correo-para" type="text" autoFocus value={para} onChange={(e) => setPara(e.target.value)} placeholder="pedidos@proveedor.com" className="mt-1 h-10 w-full rounded-lg border border-[#c9d3e8] px-3 text-[15px]" />
            <label className="mt-3 block text-[14px] font-semibold" htmlFor="correo-asunto">Asunto</label>
            <input id="correo-asunto" type="text" value={asunto} onChange={(e) => setAsunto(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-[#c9d3e8] px-3 text-[15px]" />
            <label className="mt-3 block text-[14px] font-semibold" htmlFor="correo-cuerpo">Texto del correo (tu firma se añade sola)</label>
            <textarea id="correo-cuerpo" rows={9} value={cuerpo} onChange={(e) => setCuerpo(e.target.value)} className="mt-1 w-full rounded-lg border border-[#c9d3e8] px-3 py-2 text-[15px]" />
            {errorCorreo && <div role="alert" className="mt-2 text-[14px] font-bold text-[#c42b1c]">{errorCorreo}</div>}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button type="button" disabled={!!paso} onClick={() => onCreado(`${correo.resumen} El correo NO se ha enviado: hazlo desde la ficha del pedido, con el sobre morado.`, correo.numero, null)} className="h-10 rounded-full border border-[#d5dcec] px-5 text-[15px] font-semibold hover:bg-[#f1f5fd] disabled:opacity-50">
                No enviar ahora
              </button>
              <button type="button" disabled={!!paso} onClick={() => void enviarCorreo()} className="flex h-10 items-center gap-1.5 rounded-full bg-[#6d28d9] px-5 text-[15px] font-semibold text-white hover:bg-[#5b21b6] disabled:opacity-50">
                <Send size={15} /> {paso ?? 'Enviar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Capa>
  )
}

/** Condiciones de compra del proveedor en el ERP: plazo real, pedido mínimo y portes gratis (mandan sobre GeminisWin). */
function Condiciones({ r, onCerrar, onGuardado }: { r: Resumen; onCerrar: () => void; onGuardado: (texto: string) => void }) {
  const [plazo, setPlazo] = useState(r.dias_entrega != null ? String(r.dias_entrega) : '')
  const [minimo, setMinimo] = useState(r.compra_minima != null ? String(r.compra_minima).replace('.', ',') : '')
  const [portes, setPortes] = useState(r.portes_gratis_desde != null ? String(r.portes_gratis_desde).replace('.', ',') : '')
  const [notas, setNotas] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const n = (t: string) => (t.trim() === '' ? null : Number(puntoOComa(t)))

  useEffect(() => {
    supabase
      .from('compra_proveedor_condicion')
      .select('notas')
      .eq('proveedor_codigo', r.proveedor_codigo)
      .maybeSingle()
      .then(({ data }) => setNotas((data as { notas: string | null } | null)?.notas ?? ''))
  }, [r.proveedor_codigo])

  async function guardar() {
    const p = n(plazo)
    const m = n(minimo)
    const g = n(portes)
    if ([p, m, g].some((x) => x != null && !Number.isFinite(x))) return setError('Revisa los números: solo cifras, con coma para los decimales.')
    setGuardando(true)
    setError(null)
    const { data, error: e } = await supabase.rpc('fn_compras_proveedor_condicion_poner', {
      p_proveedor: r.proveedor_codigo,
      p_plazo_dias: p == null ? null : Math.round(p),
      p_pedido_minimo: m,
      p_portes_gratis_desde: g,
      p_notas: notas || null,
    })
    setGuardando(false)
    if (e) return setError(e.message)
    onGuardado(`${r.proveedor_nombre ?? r.proveedor_codigo}: condiciones guardadas; ${num((data as { articulos_recalculados: number }).articulos_recalculados)} artículos recalculados con el plazo nuevo.`)
  }

  const campo = 'h-10 w-full rounded-lg border border-[#c9d3e8] px-3 text-right text-[15px] tabular-nums'
  return (
    <Capa titulo={`${r.proveedor_nombre ?? r.proveedor_codigo} · condiciones de compra`} onCerrar={onCerrar} ancho="max-w-[520px]">
      <div className="flex flex-col gap-3 text-[14px]">
        {!r.condiciones_erp && (
          <p className="rounded-xl bg-[#fff4d6] px-3 py-2 text-[#6b4a00]">Ahora salen los datos de la ficha de GeminisWin. Lo que guardes aquí manda sobre ellos y el espejo no lo pisa.</p>
        )}
        <label className="flex items-center justify-between gap-3">
          <span>
            <b>Plazo de entrega</b> (días desde que se pide hasta que llega)
          </span>
          <input className={`${campo} max-w-[110px]`} inputMode="numeric" value={plazo} onChange={(e) => setPlazo(e.target.value)} />
        </label>
        <label className="flex items-center justify-between gap-3">
          <span>
            <b>Pedido mínimo</b> (€ sin IGIC)
          </span>
          <input className={`${campo} max-w-[140px]`} inputMode="decimal" value={minimo} onChange={(e) => setMinimo(e.target.value)} />
        </label>
        <label className="flex items-center justify-between gap-3">
          <span>
            <b>Portes gratis desde</b> (€ sin IGIC)
          </span>
          <input className={`${campo} max-w-[140px]`} inputMode="decimal" value={portes} onChange={(e) => setPortes(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          <b>Notas</b>
          <textarea className="min-h-[70px] rounded-lg border border-[#c9d3e8] p-2" value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Día de reparto, persona de contacto, cómo se le pide…" />
        </label>
        <p className="text-[13px] text-[#5b6680]">Deja en blanco lo que no sepas. Al cambiar el plazo se recalculan al momento los mínimos de los artículos de este proveedor.</p>
        {error && (
          <p role="alert" className="font-bold text-[#c42b1c]">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCerrar} className="h-10 rounded-full border border-[#d5dcec] px-5 font-semibold hover:bg-[#f1f5fd]">
            Cancelar
          </button>
          <button type="button" onClick={() => void guardar()} disabled={guardando} className="h-10 rounded-full bg-[#1d3a8a] px-5 font-semibold text-white hover:bg-[#16306f] disabled:opacity-50">
            {guardando ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </div>
    </Capa>
  )
}

/** Raros por decidir: los que se venden 3 meses o menos al año. Primero los que tienen stock parado. */
const GRUPOS_RAROS = [
  ['v30', 'A 0 · vendidos en 30 días'],
  ['v90', 'A 0 · vendidos hace 1 a 3 meses'],
  ['v365', 'A 0 · vendidos hace 3 a 12 meses'],
  ['viejo', 'A 0 · sin venta en el último año'],
  ['stock', 'Con stock'],
] as const
type GrupoRaro = (typeof GRUPOS_RAROS)[number][0]

function Raros({ proveedores, onCambio, onError }: { proveedores: { codigo: string; nombre: string | null }[]; onCambio: () => void; onError: (t: string | null) => void }) {
  const [filtro, setFiltro] = useState('')
  // Por tandas (Rober, 10/12/2026): primero los que están a 0 y se vendieron hace poco.
  const [grupo, setGrupo] = useState<GrupoRaro>('v30')
  const [cuantos, setCuantos] = useState<Record<string, number>>({})
  const [filas, setFilas] = useState<Raro[] | null>(null)
  const [marcados, setMarcados] = useState<Set<string>>(new Set())
  const [ocupado, setOcupado] = useState(false)

  const cargar = useCallback(async () => {
    setFilas(null)
    supabase.rpc('fn_compras_raros_grupos', { p_proveedor: filtro || null }).then(({ data: g }) => setCuantos((g ?? {}) as Record<string, number>))
    const { data, error: e } = await supabase.rpc('fn_compras_raros', { p_proveedor: filtro || null, p_todos: false, p_grupo: grupo })
    if (e) return onError(e.message)
    setFilas(((data ?? []) as Raro[]).map((f) => ({ ...f, stock_actual: num(f.stock_actual), valor_stock: num(f.valor_stock), venta_12m: num(f.venta_12m), coste: num(f.coste) })))
    setMarcados(new Set())
  }, [filtro, grupo, onError])
  useEffect(() => {
    void cargar()
  }, [cargar])

  async function decidir(codigos: string[], decision: 'stock' | 'bajo_pedido') {
    setOcupado(true)
    onError(null)
    const { error: e } = await supabase.rpc('fn_compras_articulos_decidir', { p_articulos: codigos, p_decision: decision, p_motivo: null })
    setOcupado(false)
    if (e) return onError(e.message)
    await cargar()
    onCambio()
  }

  const conStock = (filas ?? []).filter((f) => f.stock_actual > 0)
  const todos = (filas ?? []).map((f) => f.articulo_codigo)
  const elegidos = [...marcados]
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-[#e1e7f3] bg-white p-4">
      <div className="flex flex-wrap items-center gap-2 text-[14px]">
        <Sparkles size={16} className="text-[#7a5200]" />
        <b>Artículos raros</b>
        <span className="text-[#5b6680]">(se venden 3 meses o menos al año). Decide si se tienen en stock o se traen bajo pedido.</span>
        <select className="ml-auto h-9 rounded-full border border-[#d5dcec] px-3" value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          <option value="">Todos los proveedores</option>
          {proveedores.map((p) => (
            <option key={p.codigo} value={p.codigo}>
              {p.nombre ?? p.codigo}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Grupos de raros">
        {GRUPOS_RAROS.map(([k, t]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={grupo === k}
            onClick={() => setGrupo(k)}
            className={`h-9 rounded-full px-3 text-[14px] font-semibold ${grupo === k ? 'bg-[#1d3a8a] text-white' : 'border border-[#d5dcec] hover:bg-[#f1f5fd]'}`}
          >
            {t} · {(cuantos[k] ?? 0).toLocaleString('de-DE')}
          </button>
        ))}
      </div>
      {filas && grupo === 'stock' && conStock.length > 0 && (
        <p className="rounded-xl bg-[#fff4d6] px-3 py-2 text-[14px] text-[#6b4a00]">
          <b>{conStock.length}</b> {conStock.length === 1 ? 'tiene' : 'tienen'} stock hoy ({eur0(conStock.reduce((s, f) => s + f.valor_stock, 0))} parados): salen arriba. Si no los marcas «En stock», no se repondrán.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 text-[14px]">
        <button type="button" className="h-9 rounded-full border border-[#d5dcec] px-3 hover:bg-[#f1f5fd]" onClick={() => setMarcados(new Set(marcados.size === todos.length ? [] : todos))}>
          {marcados.size === todos.length && todos.length ? 'Desmarcar todos' : 'Marcar todos'}
        </button>
        <span className="text-[#5b6680]">{elegidos.length} marcados</span>
        <button type="button" disabled={ocupado || !elegidos.length} onClick={() => void decidir(elegidos, 'stock')} className="h-9 rounded-full bg-[#1f9d55] px-4 font-semibold text-white disabled:opacity-40">
          En stock
        </button>
        <button type="button" disabled={ocupado || !elegidos.length} onClick={() => void decidir(elegidos, 'bajo_pedido')} className="h-9 rounded-full bg-[#33415f] px-4 font-semibold text-white disabled:opacity-40">
          Bajo pedido
        </button>
        {ocupado && <span className="text-[#5b6680]">Guardando…</span>}
      </div>
      {!filas && <p className="text-[14px] text-[#5b6680]">Cargando…</p>}
      {filas && !filas.length && <p className="text-[14px] text-[#5b6680]">No queda ningún raro por decidir{filtro ? ' de este proveedor' : ''}.</p>}
      {filas && filas.length > 0 && (
        <div className="max-h-[60vh] overflow-auto rounded-xl border border-[#e1e7f3]">
          <table className="w-full border-collapse text-[14px]">
            <thead className="sticky top-0 bg-[#f4f7fc] text-left text-[12px] uppercase tracking-wide text-[#5b6680]">
              <tr>
                <th className="w-9 px-2 py-2" />
                <th className="px-2 py-2">Artículo</th>
                <th className="px-2 py-2">Proveedor</th>
                <th className="px-2 py-2 text-right">Vendido en 12 meses</th>
                <th className="px-2 py-2 text-right">Stock hoy</th>
                <th className="px-2 py-2">Última compra / venta</th>
                <th className="w-[230px] px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.articulo_codigo} className="border-t border-[#eef2f8]">
                  <td className="px-2 py-2 text-center">
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={marcados.has(f.articulo_codigo)}
                      aria-label={`Marcar ${f.descripcion}`}
                      onChange={() => {
                        const s = new Set(marcados)
                        if (s.has(f.articulo_codigo)) s.delete(f.articulo_codigo)
                        else s.add(f.articulo_codigo)
                        setMarcados(s)
                      }}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <div className="font-semibold">{f.descripcion}</div>
                    <div className="text-[12px] text-[#7a849c]">
                      {f.articulo_codigo}
                      {f.peticiones_abiertas ? ` · ${uds(num(f.peticiones_abiertas))} pedidas por clientes` : ''}
                    </div>
                  </td>
                  <td className="px-2 py-2 text-[13px]">{f.proveedor_nombre ?? f.proveedor_codigo ?? '—'}</td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {uds(f.venta_12m)} uds <span className="text-[12px] text-[#7a849c]">· {f.meses_con_venta} {f.meses_con_venta === 1 ? 'mes' : 'meses'}</span>
                  </td>
                  <td className={`px-2 py-2 text-right tabular-nums ${f.stock_actual > 0 ? 'font-semibold' : 'text-[#7a849c]'}`}>
                    {uds(f.stock_actual)} uds
                    {f.valor_stock > 0 ? <div className="text-[12px] font-normal text-[#7a849c]">{eur0(f.valor_stock)}</div> : null}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-[12px] leading-5 text-[#5b6680] tabular-nums">
                    <div>Compra: <b className="font-semibold text-[#1b2540]">{fechaCorta(f.ultima_compra_fecha)}</b></div>
                    <div>Venta: <b className="font-semibold text-[#1b2540]">{fechaCorta(f.ultima_venta_fecha)}</b></div>
                  </td>
                  <td className="px-2 py-2 text-right">
                    <div className="flex justify-end gap-1.5">
                      <button type="button" disabled={ocupado} onClick={() => void decidir([f.articulo_codigo], 'stock')} className="h-8 whitespace-nowrap rounded-full border border-[#1f9d55] px-3 text-[13px] font-semibold text-[#127a12] hover:bg-[#eaf7ef] disabled:opacity-40">
                        En stock
                      </button>
                      <button type="button" disabled={ocupado} onClick={() => void decidir([f.articulo_codigo], 'bajo_pedido')} className="h-8 whitespace-nowrap rounded-full border border-[#33415f] px-3 text-[13px] font-semibold text-[#33415f] hover:bg-[#eef2fb] disabled:opacity-40">
                        Bajo pedido
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[13px] text-[#5b6680]">Se enseñan como mucho 500 a la vez; al decidir salen de la lista y aparecen los siguientes. Las decisiones se pueden cambiar más adelante.</p>
    </section>
  )
}

type ProvArt = { proveedor_codigo: string; nombre: string | null; codigo_compra: string | null; coste: number | null; ultima_compra: string | null; habitual: boolean; lo_tiene: boolean }

/** Elegir otro proveedor habitual para un artículo (solo ERP). Primero salen los que ya lo tienen; se puede buscar cualquiera. */
function ElegirProveedor({ articulo, actual, onCerrar, onCambiado }: { articulo: string; actual: string; onCerrar: () => void; onCambiado: (nombre: string) => void }) {
  const [buscar, setBuscar] = useState('')
  const [lista, setLista] = useState<ProvArt[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => {
      void supabase.rpc('fn_compras_articulo_proveedores', { p_articulo: articulo, p_buscar: buscar.trim() || null }).then(({ data, error: e }) => {
        if (e) return setError(e.message)
        setLista((data ?? []) as ProvArt[])
      })
    }, 250)
    return () => clearTimeout(t)
  }, [articulo, buscar])

  async function elegir(p: ProvArt) {
    setError(null)
    setGuardando(true)
    const { error: e } = await supabase.rpc('fn_compras_articulo_cambiar_proveedor', { p_articulo: articulo, p_proveedor: p.proveedor_codigo })
    setGuardando(false)
    if (e) return setError(e.message)
    onCambiado(p.nombre ?? p.proveedor_codigo)
  }

  return (
    <div className="mt-1 rounded-xl border border-[#d5dcec] bg-[#f8faff] p-2 text-[13px]">
      <div className="mb-1 flex items-center gap-2">
        <input
          autoFocus
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
          placeholder="Buscar otro proveedor por nombre o código"
          className="h-9 min-w-0 flex-1 rounded-lg border border-[#d5dcec] px-2"
        />
        <button type="button" onClick={onCerrar} aria-label="Cerrar" className="h-9 w-9 rounded-lg hover:bg-white">
          <X size={16} className="mx-auto" />
        </button>
      </div>
      <p className="mb-1 text-[12px] text-[#5b6680]">Se cambia solo en el ERP. El artículo sale de este pedido y se propondrá con el proveedor elegido.</p>
      {error && <p className="font-semibold text-[#b42318]">{error}</p>}
      {lista == null ? (
        <p className="text-[#7a849c]">Cargando…</p>
      ) : lista.length === 0 ? (
        <p className="text-[#7a849c]">Ningún otro proveedor lo tiene. Escribe al menos 2 letras para buscar.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {lista
            .filter((p) => p.proveedor_codigo !== actual)
            .map((p) => (
              <li key={p.proveedor_codigo}>
                <button
                  type="button"
                  disabled={guardando}
                  onClick={() => void elegir(p)}
                  className="flex min-h-[40px] w-full flex-col items-start rounded-lg border border-[#e3e8f3] bg-white px-2 py-1 text-left hover:border-[#1d3a8a] disabled:opacity-50"
                >
                  <span className="font-semibold">{p.nombre ?? p.proveedor_codigo} <span className="font-normal text-[#7a849c]">{p.proveedor_codigo}</span></span>
                  <span className="text-[12px] text-[#5b6680]">
                    {p.lo_tiene
                      ? `ref. ${p.codigo_compra ?? '—'}${p.coste != null ? ` · coste ${eur(Number(p.coste))}` : ''}${p.ultima_compra ? ` · última compra ${fecha(p.ultima_compra)}` : ''}`
                      : 'No se le ha comprado nunca este artículo'}
                  </span>
                </button>
              </li>
            ))}
        </ul>
      )}
    </div>
  )
}
