// Control de Repartos · «Repartos de hoy» (Rober, 03/11/2026): va arriba de la ficha de Repartos, en la misma ventana
// (antes era una pantalla aparte, «Seguimiento de Repartos»). Con el estilo del ERP.
//  · Una fila por ruta abierta hoy, en vivo (cada 20 s) con lo que marca el repartidor en la app (/repartidor):
//    un punto por pedido en su color, cuántos quedan y cuándo se le vio por última vez.
//  · Pulsando el nombre de una ruta se abre debajo la ficha de su reparto; pulsando su barra de puntos, la lista de
//    pedidos como en la app (lo mismo que «▾ Pedidos»).
//  · Cierre (19/11/2026, «todo en Control de Repartos»): en las rutas pasadas al ERP, «Cerrar reparto» usa el cierre
//    del ERP (fn_reparto_erp_cerrar: lo sin marcar pasa a «no entregado» y vuelve a la propuesta del día siguiente).
//    Las rutas de GeminisWin ponen «Se cierra en GeminisWin» (allí no se pueden cerrar: lo impide fn_reparto_gw_guarda).
//  · «Generar repartos»: abre aquí mismo la propuesta de cada ruta y «Comparar con GeminisWin» (GenerarRepartosPage).
//  · «▾ Pedidos» (David, 19/11/2026): despliega los pedidos de la ruta como en la vista de oficina de la app, con la
//    marca de comprobado para revisar y separar albaranes y facturas. Al pasar el ratón por cada puntito sale ese
//    pedido (fn_reparto_control_lineas, mismo orden que los puntos; fn_reparto_control_comprobar).
//    «⇄ Cambiar de ruta» en cada pedido sin entregar: lo pasa a otro reparto abierto, o, si esa ruta ya está cerrada, al reparto abierto más nuevo de esa ruta (23/11/2026), con motivo (fn_reparto_cambiar_ruta,
//    queda anotado en reparto_cambio_ruta).
//  · «💶 Por cobrar» (19/11/2026): el mismo cuadro que la oficina ve en la app (facturas entregadas con importe
//    pendiente: contado, transferencias, remesas) y los abonos recogidos que el almacén aún no ha validado, con el
//    botón «Validar» (fn_reparto_control_por_cobrar, fn_reparto_abono_validar; apartados en reparto-app/porCobrar.ts).
//  · NULOS e incidencias por ruta (19/11/2026): «⊘ Anular (Nulo)» en cada pedido del desplegable lo saca del reparto
//    (fn_reparto_linea_nulo); y arriba del desplegable de cada ruta salen sus incidencias: facturas por cobrar, abonos
//    y nulos por validar en almacén, con «Validar» (fn_reparto_abono_validar / fn_reparto_nulo_validar). Lo de rutas
//    que hoy no tienen reparto sale en «Todas las incidencias».
//  · Acciones en bloque (20/11/2026): la casilla de cada pedido lo SELECCIONA; con los seleccionados se marcan como
//    comprobados, se pasan a otra ruta o se anulan (un solo motivo). «Comprobado» va en su botón propio en cada pedido.
//  · Mapa, PIN de la app de cada repartidor y enlace para la TV.
// Sin ranking ni totales: eso es solo para la TV (/reparto-tv). Datos: migración 20261103_reparto_app.sql.

import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import QRCode from 'qrcode'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../../../lib/supabase'
import { GwDate, GwWindow } from '../../../components/gw'
import { BarraPuntos, VistaMapa, textoGps, type DatosSeg, type RutaSeg } from '../../../reparto-app/PanelReparto'
import { GenerarRepartosPage } from './GenerarRepartosPage'
import { GwLookupDialog } from '../../../components/gw/GwLookupDialog'
import { filtroDocumentoReparto } from './filtroDocumentoReparto'
import { VentaGeminisDialog } from './VentaGeminisDialog'
import { MarcasRevisar } from './MarcasRevisar'
import { SelectorVehiculo } from '../maestros/VehiculoFichaPage'
import type { PorCobrar } from '../../../reparto-app/api'
import { GRUPO_ABONOS, GRUPO_NO_QUIERE, GRUPO_NULOS, gruposPorCobrar, listaPorCobrar, sumaPorCobrar } from '../../../reparto-app/porCobrar'

interface LineaCtl {
  vt: string
  vn: number
  estado: 'entregado' | 'liquidado' | 'incidencia' | 'no_entregado' | 'pendiente'
  cliente: string
  poblacion: string | null
  /** Ruta compartida: repartidor que lleva (o entregó) el albarán. */
  lleva?: string | null
  factura: string | number | null
  total: number | null
  pagado: number | null
  contado: boolean | null
  forma_pago: string | null
  incidencia: string | null
  /** Abono (importe negativo) o factura a cero ya entregado: no sale en la lista de pedidos, sí en la hoja de entrega. */
  retirada?: boolean
  motivo: string | null
  no_cobro: string | null
  medio: 'efectivo' | 'tarjeta' | 'talon' | null
  nota: string | null
  hora: string | null
  comprobado: boolean
  /** Viene del reparto anterior: lo que pasó allí («No entregado: otro · se entrega cuando el cliente avise»). */
  anterior?: string | null
  /** Cambio de ruta apuntado para el próximo reparto (la ruta de destino no tenía reparto abierto, 21/12/2026). */
  siguiente?: string | null
}
/** Venta de la ruta de comerciales (Rober, 7/12/2026): la lleva el comercial, no va en ningún reparto. */
interface VentaComercial {
  vt: string
  vn: number
  fecha: string
  hora: string | null
  factura: string | null
  cliente: string
  poblacion: string | null
  total: number | null
  pendiente: number | null
  forma_pago: string | null
  entregada: boolean
  dias: number
  comercial: string | null
}
const eur = (n: number | null) => (n == null ? '' : `${Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`)
const docDe = (l: LineaCtl) => (l.factura ? `Factura ${l.factura}` : `Albarán ${l.vt}/${l.vn}`)
/**
 * Hoja de entrega en oficina (Rober, 26/12/2026): lo que cada repartidor tiene que entregar al volver, en tres apartados
 * que deben coincidir con lo que marcó en la app: 1) lo cobrado (efectivo, tarjeta o talón), 2) los albaranes y 3) las
 * facturas que no se cobraron. Aparte, lo que vuelve sin entregar. Solo lo esencial para identificar cada documento.
 */
const html = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)
function imprimirHojaOficina(r: RutaSeg, todas: LineaCtl[], soloDe?: string) {
  const quien = (l: LineaCtl) => l.lleva ?? r.repartidor_nombre ?? 'Sin repartidor'
  // Impresión automática: solo la hoja del repartidor que ha terminado (si el nombre no cuadra, la de toda la ruta).
  const suyas = soloDe ? todas.filter((l) => quien(l) === soloDe) : todas
  const lineas = suyas.length ? suyas : todas
  const fecha = new Date().toLocaleDateString('es-ES', { timeZone: 'Atlantic/Canary', day: '2-digit', month: '2-digit', year: 'numeric' })
  const medioTxt = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', talon: 'Talón' } as const
  const num = (l: LineaCtl) => (l.factura ? `Fra. ${l.factura}` : `Alb. ${l.vt}/${l.vn}`)
  // Por qué vuelve, con el motivo que marcó el repartidor (Rober, 31/12/2026): «No entregado: cliente ausente», «… no le dio tiempo».
  const MOTIVO_HOJA: Record<string, string> = {
    no_contesta: 'nadie contesta', direccion: 'la dirección no coincide', ausente: 'cliente ausente', cerrado: 'cerrado',
    sin_tiempo: 'no le dio tiempo', no_lo_quiere: 'no lo quiere', otro: 'otro motivo',
    faltan: 'faltan artículos', devuelve: 'devuelve artículos', no_corresponde: 'no corresponde con lo pedido',
  }
  const motivoTxt = (m: string | null | undefined) => (m ? (MOTIVO_HOJA[m] ?? m.replace(/_/g, ' ')) : '')
  const porQueVuelve = (l: LineaCtl) => {
    if (l.estado === 'pendiente') return 'SIN MARCAR'
    if (l.estado === 'incidencia') return l.incidencia ? `Incidencia: ${motivoTxt(l.incidencia)}` : 'Incidencia'
    if (/no.lo.quiere/i.test(l.motivo ?? '')) return 'No lo quiere'
    return l.motivo ? `No entregado: ${motivoTxt(l.motivo)}` : 'No entregado'
  }
  // La nota que escribió el repartidor, debajo del cliente (Rober, 31/12/2026: «Entregado, no quiere la cartulina»).
  const notaHoja = (l: LineaCtl) => (l.nota?.trim() ? `<div class="nota">Nota: ${html(l.nota.trim())}</div>` : '')
  const tabla = (titulo: string, ls: LineaCtl[], conMedio: boolean, conForma = false) => {
    if (!ls.length) return `<h3>${titulo} <small>(ninguno)</small></h3>`
    const total = ls.reduce((t, l) => t + Number(l.total ?? 0), 0)
    // Nota del repartidor en su propia columna, al lado (no debajo del nombre), solo si alguna línea tiene (Rober, 31/12/2026).
    const conNota = ls.some((l) => !!l.nota?.trim())
    const filas = ls
      .map((l) => `<tr><td class="ok">☐</td><td>${html(num(l))}</td><td>${html(l.cliente)}</td>${conNota ? `<td class="nota">${html(l.nota?.trim() ?? '')}</td>` : ''}${conMedio ? `<td>${l.medio ? medioTxt[l.medio] : ''}</td>` : ''}${conForma ? `<td>${html(l.forma_pago ?? '')}</td>` : ''}<td class="n">${eur(l.total)}</td></tr>`)
      .join('')
    const porMedio = conMedio
      ? (['efectivo', 'tarjeta', 'talon'] as const)
          .map((m) => [m, ls.filter((l) => l.medio === m).reduce((t, l) => t + Number(l.total ?? 0), 0)] as const)
          .filter(([, v]) => v)
          .map(([m, v]) => `${medioTxt[m]}: ${eur(v)}`)
          .join(' · ')
      : ''
    return `<h3>${titulo} <small>(${ls.length})</small></h3><table><tr><th></th><th>Documento</th><th>Cliente</th>${conNota ? '<th>Nota</th>' : ''}${conMedio ? '<th>Cobro</th>' : ''}${conForma ? '<th>Forma de pago</th>' : ''}<th class="n">Importe</th></tr>${filas}<tr class="tot"><td></td><td colspan="${2 + (conNota ? 1 : 0) + (conMedio ? 1 : 0) + (conForma ? 1 : 0)}">${porMedio}</td><td class="n">${eur(total)}</td></tr></table>`
  }
  const porQuien = [...new Set(lineas.map(quien))]
  const hojas = porQuien.map((q) => {
    const ls = lineas.filter((l) => quien(l) === q)
    const entregadas = ls.filter((l) => l.estado === 'entregado' || l.estado === 'liquidado' || l.estado === 'incidencia')
    // Abonos (importe negativo): apartado propio, para que la oficina recoja el papel firmado (Rober, 30/12/2026).
    const abonos = entregadas.filter((l) => Number(l.total ?? 0) < -0.005)
    const esAbono = (l: LineaCtl) => Number(l.total ?? 0) < -0.005
    // Cobrado: lo que quedaba pendiente, no el total de la factura. Si se pagó una parte antes (o ya la había registrado
    // la oficina), el total engañaba (Rober, 30/12/2026: salió 465,51 € de una factura a la que solo le faltaba 0,01 €).
    const cobrado = (l: LineaCtl) => {
      const p = Math.round((Number(l.total ?? 0) - Number(l.pagado ?? 0)) * 100) / 100
      return p > 0.005 ? p : Number(l.total ?? 0)
    }
    const cobradas = entregadas.filter((l) => !!l.medio && !esAbono(l)).map((l) => ({ ...l, total: cobrado(l) }))
    // Con incidencia y sin cobrar: va con lo que vuelve, no con los albaranes / facturas entregados (Rober, 30/12/2026).
    const conIncidencia = (l: LineaCtl) => l.estado === 'incidencia'
    const albaranes = entregadas.filter((l) => !l.medio && !l.factura && !conIncidencia(l) && !esAbono(l))
    const facturas = entregadas.filter((l) => !l.medio && !!l.factura && !conIncidencia(l) && !esAbono(l))
    const vuelven = ls.filter((l) => l.estado === 'no_entregado' || l.estado === 'pendiente' || (conIncidencia(l) && !l.medio && !esAbono(l)))
    const vuelta = vuelven.length
      ? `<h3>Vuelven sin entregar o con incidencia <small>(${vuelven.length})</small></h3><table>${vuelven
          .map((l) => `<tr><td class="ok">☐</td><td>${html(num(l))}</td><td>${html(l.cliente)}</td><td>${html(porQueVuelve(l))}${notaHoja(l)}</td><td class="n">${eur(l.total)}</td></tr>`)
          .join('')}</table>`
      : ''
    return `<section><h1>Entrega en oficina · ${html(nombreRuta(r))} · ${html(q)}</h1><p>Reparto nº ${r.numero} · ${fecha}</p>
${tabla('1. Cobrado', cobradas, true)}${tabla('2. Albaranes', albaranes, false)}${tabla('3. Facturas sin cobrar', facturas, false, true)}${abonos.length ? tabla('4. Abonos', abonos, false) : ''}${vuelta}
<p class="firma">Entrega: ______________________ &nbsp;&nbsp;&nbsp; Recibe en oficina: ______________________</p></section>`
  })
  // Marco oculto en vez de ventana nueva: así también imprime sola, sin que nadie pulse nada (el navegador bloquea las
  // ventanas que no abre una persona). Con Chrome en modo --kiosk-printing sale directa por la impresora predeterminada.
  const f = document.createElement('iframe')
  f.setAttribute('aria-hidden', 'true')
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.appendChild(f)
  const w = f.contentWindow
  if (!w) return f.remove()
  w.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Entrega en oficina · ${html(nombreRuta(r))}</title><style>
body{font:12px Arial,sans-serif;margin:12mm;color:#000}h1{font-size:16px;margin:0 0 2px}p{margin:0 0 8px}h3{font-size:13px;margin:12px 0 4px;border-bottom:2px solid #1a5c1a}
small{font-weight:normal;color:#555}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #ccc;padding:3px 4px;text-align:left}
th{font-size:11px;color:#555}.n{text-align:right;white-space:nowrap}.ok{width:14px;font-size:14px}.tot td{font-weight:bold;border-bottom:none}
.nota{font-size:11px;font-style:italic;color:#333}.firma{margin-top:24px}section{page-break-after:always}section:last-child{page-break-after:auto}@page{size:A4;margin:0}</style></head><body>${hojas.join('')}</body></html>`)
  w.document.close()
  w.focus()
  w.print()
  setTimeout(() => f.remove(), 60_000)
}
/** Hoja de prueba al activar la impresión automática: para comprobar que sale por la impresora buena (y sin diálogo, con --kiosk-printing). */
function imprimirPrueba() {
  const f = document.createElement('iframe')
  f.setAttribute('aria-hidden', 'true')
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.appendChild(f)
  const w = f.contentWindow
  if (!w) return f.remove()
  const hora = new Date().toLocaleString('es-ES', { timeZone: 'Atlantic/Canary' })
  w.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Prueba</title><style>body{font:14px Arial,sans-serif;margin:15mm}</style></head><body>
<h2>Prueba de impresión · Control de Repartos</h2><p>${hora}</p><p>Desde ahora, este ordenador imprime sola la hoja de entrega en oficina de cada repartidor cuando pulse «He terminado el reparto», mientras Control de Repartos esté abierto.</p></body></html>`)
  w.document.close()
  w.focus()
  w.print()
  setTimeout(() => f.remove(), 60_000)
}
/** Este ordenador imprime solo las hojas de entrega (Rober, 30/12/2026): guarda desde cuándo, para no imprimir las de antes. */
const CLAVE_AUTO = 'control-repartos:imprimir-hojas-desde'
/** Hojas de los repartidores que han pulsado «He terminado» desde que se activó, sin imprimir todavía: las reserva
 * (fn_reparto_hoja_marcar_impresa, para que dos pantallas abiertas no la impriman dos veces) y las imprime. */
async function imprimirTerminadas(rutas: RutaSeg[], lineas: Record<string, LineaCtl[]>, desde: string) {
  const { data } = await supabase
    .from('reparto_hoja_oficina')
    .select('tienda_terminal_codigo, numero, repartidor_codigo')
    .is('impreso_en', null)
    .is('reabierto_en', null)
    .gte('terminado_en', desde)
  const cola = (data ?? []) as { tienda_terminal_codigo: string; numero: number; repartidor_codigo: string }[]
  if (!cola.length) return
  const { data: ns } = await supabase.from('repartidor').select('codigo, nombre, nombre_corto').in('codigo', cola.map((c) => c.repartidor_codigo))
  const nombre = new Map(((ns ?? []) as { codigo: string; nombre: string; nombre_corto: string | null }[]).map((n) => [n.codigo, n.nombre_corto || n.nombre]))
  for (const c of cola) {
    const r = rutas.find((x) => x.tienda === c.tienda_terminal_codigo && x.numero === Number(c.numero))
    const ls = lineas[`${c.tienda_terminal_codigo}-${c.numero}`]
    if (!r || !ls?.length) continue
    const { data: mia } = await supabase.rpc('fn_reparto_hoja_marcar_impresa', {
      p_tienda: c.tienda_terminal_codigo,
      p_numero: c.numero,
      p_repartidor: c.repartidor_codigo,
      p_equipo: 'Control de Repartos (automática)',
    })
    if (mia === true) imprimirHojaOficina(r, ls, nombre.get(c.repartidor_codigo))
  }
}
/** Repartidores que han pulsado «He terminado el reparto» en esta ruta, con «Reabrir» para que puedan corregir (Rober, 26/12/2026). */
function Terminados({ r }: { r: RutaSeg }) {
  const [filas, setFilas] = useState<{ repartidor_codigo: string; terminado_en: string; impreso_en: string | null }[]>([])
  const [nombres, setNombres] = useState<Record<string, string>>({})
  const cargar = useCallback(() => {
    void supabase
      .from('reparto_hoja_oficina')
      .select('repartidor_codigo, terminado_en, impreso_en')
      .eq('tienda_terminal_codigo', r.tienda)
      .eq('numero', r.numero)
      .is('reabierto_en', null)
      .then(({ data }) => {
        const fs = (data ?? []) as { repartidor_codigo: string; terminado_en: string; impreso_en: string | null }[]
        setFilas(fs)
        if (fs.length)
          void supabase
            .from('repartidor')
            .select('codigo, nombre, nombre_corto')
            .in('codigo', fs.map((f) => f.repartidor_codigo))
            .then(({ data: ns }) => setNombres(Object.fromEntries(((ns ?? []) as { codigo: string; nombre: string; nombre_corto: string | null }[]).map((n) => [n.codigo, n.nombre_corto || n.nombre]))))
      })
  }, [r.tienda, r.numero])
  useEffect(() => cargar(), [cargar])
  if (!filas.length) return null
  const reabrir = async (cod: string) => {
    if (!window.confirm(`¿Reabrir el reparto a ${nombres[cod] ?? cod}? Podrá volver a cambiar lo marcado en la app y tendrá que pulsar «He terminado» otra vez.`)) return
    const { error } = await supabase.rpc('fn_reparto_hoja_reabrir', { p_tienda: r.tienda, p_numero: r.numero, p_repartidor: cod })
    if (error) alert(error.message)
    cargar()
  }
  const hh = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { timeZone: 'Atlantic/Canary', hour: '2-digit', minute: '2-digit' })
  return (
    <div className="mb-1.5 flex flex-wrap items-center gap-2 border border-[#9ccc9c] bg-[#eef8ee] px-2 py-1 text-[12px]">
      {filas.map((f) => (
        <span key={f.repartidor_codigo} className="flex items-center gap-1">
          <b className="text-[#1a5c1a]">✔ {nombres[f.repartidor_codigo] ?? f.repartidor_codigo} terminó a las {hh(f.terminado_en)}</b>
          {f.impreso_en ? <span className="text-[#555]">· hoja impresa {hh(f.impreso_en)}</span> : null}
          <button type="button" className="gw-btn h-[22px] px-1.5" title="Le deja volver a cambiar lo marcado en la app" onClick={() => void reabrir(f.repartidor_codigo)}>
            Reabrir
          </button>
        </span>
      ))}
    </div>
  )
}
type EstadoOficina = 'pendiente' | 'entregado' | 'incidencia' | 'no_entregado' | 'quitar'
const ESTADO_OFICINA: Record<EstadoOficina, string> = {
  entregado: 'Entregado',
  incidencia: 'Entregado con incidencia',
  no_entregado: 'No entregado',
  pendiente: 'Pendiente',
  quitar: 'Quitado del reparto',
}
const MOTIVOS: Partial<Record<EstadoOficina, [string, string][]>> = {
  incidencia: [['faltan', 'Faltan artículos'], ['devuelve', 'Devuelve artículos'], ['no_corresponde', 'No corresponde con lo pedido'], ['otro', 'Otra (explícala)']],
  // Quitar del reparto (Rober, 6/12/2026): sale de la ruta y de la app del repartidor, y no vuelve a proponerse.
  quitar: [['sin_reparto', 'Ya no lleva reparto'], ['recoge', 'Lo recoge el cliente'], ['otro', 'Otro (explícalo)']],
  no_entregado: [['no_contesta', 'Nadie contesta'], ['direccion', 'La dirección no coincide'], ['ausente', 'Cliente ausente'], ['cerrado', 'Cerrado'], ['otro', 'Otro (explícalo)']],
}
const ESTADO_TXT: Record<LineaCtl['estado'], string> = {
  entregado: 'Entregado',
  liquidado: 'Entregado y liquidado',
  incidencia: 'Entregado con incidencia',
  no_entregado: 'No entregado',
  pendiente: 'Por entregar',
}
const ESTADO_COLOR: Record<LineaCtl['estado'], string> = {
  entregado: '#2e7d32',
  liquidado: '#1f6fb2', // azul, como en la app (Rober, 20/11/2026)
  incidencia: '#a86400',
  no_entregado: '#c62828',
  pendiente: '#666',
}
// «El cliente no lo quiere»: se guarda como no entregado, pero se ve como una incidencia más, en amarillo (Rober, 26/12/2026).
const noQuiere = (l: LineaCtl) => l.estado === 'no_entregado' && /no.lo.quiere/i.test(l.motivo ?? '')
const colorDe = (l: LineaCtl) => (noQuiere(l) ? ESTADO_COLOR.incidencia : ESTADO_COLOR[l.estado])
const estadoTxt = (l: LineaCtl) => (noQuiere(l) ? 'Entregado con incidencia: el cliente no lo quiere (decidir nulo o volver a repartir)' : ESTADO_TXT[l.estado])
const NO_COBRO_TXT: Record<string, string> = {
  paga_banco: 'dice que paga por transferencia',
  sin_dinero: 'no tenía el dinero',
  no_responsable: 'no estaba quien paga',
  importe: 'no está de acuerdo con el importe',
  ya_pagado: 'dice que ya la pagó',
  abono: 'se descuenta de un abono',
  otro: 'otro',
}
/** Cobro: lo cobrado en el reparto (efectivo/tarjeta) o lo que queda por cobrar. */
const cobro = (l: LineaCtl) => {
  const total = Number(l.total ?? 0)
  const pagado = Number(l.pagado ?? 0)
  if (l.medio) return `Cobrado · ${l.medio === 'tarjeta' ? '💳 tarjeta' : l.medio === 'talon' ? '🧾 talón' : '💶 efectivo'}`
  // Pagada en GeminisWin manda sobre lo que dijo el repartidor (Rober, 7/12/2026: «Sin cobrar: ya_pagado» en una ya pagada).
  if (total > 0 && pagado >= total) return l.no_cobro ? `Pagada (el repartidor: ${NO_COBRO_TXT[l.no_cobro] ?? l.no_cobro})` : 'Pagada'
  if (l.no_cobro) return `Sin cobrar: ${NO_COBRO_TXT[l.no_cobro] ?? l.no_cobro}`
  if (l.contado && total > 0) return `Cobrar ${eur(total - pagado)}`
  return ''
}
const resumen = (l: LineaCtl) =>
  [
    `${l.cliente} · ${eur(l.total)}`,
    [docDe(l), l.poblacion].filter(Boolean).join(' · '),
    [l.forma_pago, cobro(l)].filter(Boolean).join(' · '),
    `${estadoTxt(l)}${l.hora ? ` · ${l.hora}` : ''}`,
    l.incidencia ? `Incidencia: ${l.incidencia}` : '',
    l.motivo && !noQuiere(l) ? `Motivo: ${l.motivo}` : '',
    l.nota ? `Nota: ${l.nota}` : '',
    l.anterior ? `Reparto anterior: ${l.anterior}` : '',
    l.comprobado ? '✓ Comprobado' : '',
  ]
    .filter(Boolean)
    .join('\n')

// La ruta desplegada sobrevive a que la ficha de abajo recargue la pantalla (al abrir otro reparto se vuelve a montar).
let ultimaDesplegada: string | null = null

/** «RUTA 1 · LOS CRISTIANOS», como en el resto del ERP. */
/** Destinos para «Cambiar de ruta»: los repartos abiertos y, de las rutas ya cerradas hoy que no tienen ninguno abierto en
 *  la lista, una por ruta (el pedido va al reparto abierto más nuevo de esa ruta, que decide el servidor). */
const destinosCambio = (rutas: RutaSeg[], r: RutaSeg): RutaSeg[] => {
  const otras = rutas.filter((x) => !(x.tienda === r.tienda && x.numero === r.numero))
  const abiertas = otras.filter((x) => x.estado === 2)
  const conAbierta = new Set(abiertas.map((x) => x.ruta))
  const cerradas: RutaSeg[] = []
  for (const x of otras) {
    if (x.estado !== 2 && !conAbierta.has(x.ruta)) {
      conAbierta.add(x.ruta)
      cerradas.push(x)
    }
  }
  return [...abiertas, ...cerradas]
}

const nombreRuta = (r: Pick<RutaSeg, 'ruta' | 'ruta_nombre'>) =>
  r.ruta ? `RUTA ${/^\d+$/.test(r.ruta) ? Number(r.ruta) : r.ruta} · ${r.ruta_nombre ?? ''}`.replace(/ · $/, '') : (r.ruta_nombre ?? 'Sin ruta')

/** En las filas del Control basta «RUTA 1» (Rober, 19/11/2026): sin nº de reparto ni zona. */
const rutaCorta = (r: Pick<RutaSeg, 'ruta' | 'ruta_nombre'>) => (r.ruta ? `RUTA ${/^\d+$/.test(r.ruta) ? Number(r.ruta) : r.ruta}` : (r.ruta_nombre ?? 'Sin ruta'))

const hace = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  return m < 1 ? 'ahora' : m < 60 ? `hace ${m} min` : `hace ${Math.floor(m / 60)} h`
}

export function ControlRepartosHoy({
  actual,
  bloqueado,
  onAbrir,
  onLocalizarVenta,
  localizar,
}: {
  actual: { tienda_terminal_codigo: string; numero: number } | null
  bloqueado: boolean
  onAbrir: (tienda: string, numero: number) => void
  /** Busca una venta en cualquier reparto (de hoy o anteriores) y va a él: la búsqueda vive en la ficha (Rober, 9/12/2026). */
  onLocalizarVenta?: () => void
  /** Venta localizada (Rober, 22/12/2026): se abren los pedidos de su ruta aquí y se resalta el pedido. n cambia en cada búsqueda. */
  localizar?: { tienda: string; numero: number; vt: string; vn: number; fecha: string | null; n: number } | null
}) {
  const [datos, setDatos] = useState<DatosSeg | null>(null)
  /** Día que se ve: null = hoy (lo de siempre). Con otra fecha, el panel de ese día. */
  const [dia, setDia] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [cambiandoRep, setCambiandoRep] = useState<RutaSeg | null>(null)
  const [plegado, setPlegado] = useState(() => {
    try {
      return localStorage.getItem('erp.repartos.controlPlegado') === '1'
    } catch {
      return false
    }
  })
  const [mapa, setMapa] = useState(false)
  const [pines, setPines] = useState(false)
  const [tv, setTv] = useState(false)
  const [lineas, setLineas] = useState<Record<string, LineaCtl[]>>({})
  const [retiradas, setRetiradas] = useState<Record<string, LineaCtl[]>>({})
  const [autoDesde, setAutoDesde] = useState<string | null>(() => localStorage.getItem(CLAVE_AUTO))
  const autoRef = useRef(autoDesde)
  autoRef.current = autoDesde
  const [cobros, setCobros] = useState<PorCobrar[] | null>(null)
  const [verCobros, setVerCobros] = useState(false)
  const [comerciales, setComerciales] = useState<VentaComercial[] | null>(null)
  const [verComerciales, setVerComerciales] = useState(false)
  const [verMarcas, setVerMarcas] = useState(false)
  const [desplegada, setDesplegadaEstado] = useState<string | null>(() => ultimaDesplegada)
  const [resaltado, setResaltado] = useState<string | null>(null)
  // El amarillo es solo para encontrar el pedido: el primer clic en cualquier sitio lo quita (Rober, 22/12/2026).
  useEffect(() => {
    if (!resaltado) return
    const quitar = () => setResaltado(null)
    const t = setTimeout(() => document.addEventListener('pointerdown', quitar, { once: true }), 0)
    return () => {
      clearTimeout(t)
      document.removeEventListener('pointerdown', quitar)
    }
  }, [resaltado])
  const [seleccion, setSeleccion] = useState<Set<string>>(() => new Set())
  const setDesplegada = (k: string | null) => {
    if (k !== ultimaDesplegada) setSeleccion(new Set())
    ultimaDesplegada = k
    setDesplegadaEstado(k)
  }
  const [params, setParams] = useSearchParams()
  const generar = params.get('generar') === '1'
  const verGenerar = (v: boolean) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p)
        if (v) n.set('generar', '1')
        else n.delete('generar')
        return n
      },
      { replace: true },
    )

  const cargar = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('fn_reparto_seguimiento', dia ? { p_fecha: dia } : {})
    if (e) return setError(e.message)
    setError(null)
    setDatos(data as DatosSeg)
    const [l, c, k, sg] = await Promise.all([
      supabase.rpc('fn_reparto_control_lineas', dia ? { p_fecha: dia, p_con_retiradas: true } : { p_con_retiradas: true }),
      supabase.rpc('fn_reparto_control_por_cobrar', {}),
      supabase.rpc('fn_reparto_ventas_comerciales', {}),
      supabase.from('reparto_ruta_siguiente').select('venta_tienda_codigo, venta_numero, ruta_codigo'),
    ])
    if (!l.error) {
      // Pedidos con el cambio de ruta apuntado para el próximo reparto: se avisa en su fila mientras sigan en otra ruta.
      const sig = new Map(((sg.data ?? []) as { venta_tienda_codigo: string; venta_numero: number; ruta_codigo: string }[]).map((x) => [`${x.venta_tienda_codigo}/${x.venta_numero}`, x.ruta_codigo]))
      const rutaDe = new Map(((data as DatosSeg).rutas ?? []).map((r) => [`${r.tienda}-${r.numero}`, r.ruta]))
      const todas = (l.data ?? {}) as Record<string, LineaCtl[]>
      // Abonos y facturas a cero ya entregados: fuera de la lista de pedidos (van a incidencias), pero a la hoja de entrega.
      const m: Record<string, LineaCtl[]> = {}
      const ret: Record<string, LineaCtl[]> = {}
      for (const [clave, ls] of Object.entries(todas)) {
        m[clave] = ls.filter((x) => !x.retirada)
        ret[clave] = ls.filter((x) => x.retirada)
      }
      setRetiradas(ret)
      for (const [clave, ls] of Object.entries(m))
        for (const x of ls) {
          const rs = sig.get(`${x.vt}/${x.vn}`)
          if (rs && rs !== rutaDe.get(clave)) x.siguiente = rs
        }
      setLineas(m)
      if (autoRef.current) void imprimirTerminadas((data as DatosSeg).rutas ?? [], todas, autoRef.current)
    }
    if (!c.error) setCobros((c.data ?? []) as PorCobrar[])
    if (!k.error) setComerciales((k.data ?? []) as VentaComercial[])
  }, [dia])

  const comprobar = async (r: RutaSeg, l: LineaCtl) => {
    const k = `${r.tienda}-${r.numero}`
    setLineas((m) => ({ ...m, [k]: (m[k] ?? []).map((x) => (x.vt === l.vt && x.vn === l.vn ? { ...x, comprobado: !l.comprobado } : x)) }))
    const { error: e } = await supabase.rpc('fn_reparto_control_comprobar', { p_tienda: r.tienda, p_numero: r.numero, p_vt: l.vt, p_vn: l.vn, p_ok: !l.comprobado })
    if (e) setMensaje(e.message)
    void cargar()
  }


  // Cambiar el ESTADO de un pedido desde oficina (Rober, 1/12/2026): pendiente, entregado, con incidencia o no entregado.
  // Antes pedía el motivo con window.prompt/confirm: si el navegador bloqueaba esas ventanas no se guardaba
  // nada y no avisaba (Rober, 3/12/2026). Ahora el motivo y la confirmación van en un recuadro dentro de la fila.
  const cambiarEstado = async (r: RutaSeg, l: LineaCtl, estado: EstadoOficina, detalle: string | null, nota: string | null): Promise<string | null> => {
    const { data, error: e } =
      estado === 'quitar'
        ? await supabase.rpc('fn_reparto_control_quitar', { p_tienda: r.tienda, p_numero: r.numero, p_vt: l.vt, p_vn: l.vn, p_motivo: detalle, p_nota: nota })
        : await supabase.rpc('fn_reparto_control_estado', { p_tienda: r.tienda, p_numero: r.numero, p_vt: l.vt, p_vn: l.vn, p_estado: estado, p_detalle: detalle, p_nota: nota })
    if (e) return e.message
    // Reparto ya cerrado: la incidencia / no entregado pasa sola al reparto abierto siguiente (o avisa si no hay).
    const aviso = (data as { aviso?: string | null } | null)?.aviso
    setMensaje(`${l.cliente} (${docDe(l)}) cambiado a ${ESTADO_OFICINA[estado].toUpperCase()} desde oficina.${aviso ? ` ${aviso}` : ''}`)
    void cargar()
    return null
  }

  // ---- Acciones en bloque con los pedidos seleccionados (uno a uno por detrás; se dice cuántos salieron bien).
  const enBloque = async (sel: LineaCtl[], hacer: (l: LineaCtl) => PromiseLike<{ error: { message: string } | null }>, hecho: string) => {
    let bien = 0
    const fallos: string[] = []
    for (const l of sel) {
      const { error: e } = await hacer(l)
      if (e) fallos.push(`${l.cliente}: ${e.message}`)
      else bien++
    }
    setSeleccion(new Set())
    setMensaje(`${hecho}: ${bien} de ${sel.length}.${fallos.length ? ` No se pudo con: ${fallos.slice(0, 5).join(' · ')}${fallos.length > 5 ? '…' : ''}` : ''}`)
    void cargar()
  }
  const comprobarVarios = (r: RutaSeg, sel: LineaCtl[], ok: boolean) =>
    enBloque(
      sel,
      (l) => supabase.rpc('fn_reparto_control_comprobar', { p_tienda: r.tienda, p_numero: r.numero, p_vt: l.vt, p_vn: l.vn, p_ok: ok }),
      ok ? 'Marcados como comprobados' : 'Desmarcados',
    )
  const anularVarios = (r: RutaSeg, sel: LineaCtl[]) => {
    const motivo = prompt(
      `Pasar a NULO ${sel.length} pedido(s) de ${nombreRuta(r)}.\n\nSalen del reparto y quedan en las incidencias de la ruta hasta validarlos. Recuerda anularlos también en GeminisWin.\n\n¿Por qué se anulan?`,
    )
    if (motivo == null) return
    if (!motivo.trim()) return setMensaje('Para anular hay que poner el motivo.')
    void enBloque(
      sel,
      (l) => supabase.rpc('fn_reparto_linea_nulo', { p_tienda: r.tienda, p_numero: r.numero, p_vt: l.vt, p_vn: l.vn, p_motivo: motivo.trim(), p_ok: true }),
      'Pasados a NULO (anúlalos también en GeminisWin)',
    )
  }
  const pasarVarios = (r: RutaSeg, sel: LineaCtl[], dest: RutaSeg, motivo: string) =>
    enBloque(
      sel,
      (l) =>
        supabase.rpc('fn_reparto_cambiar_ruta', {
          p_tienda: r.tienda,
          p_numero: r.numero,
          p_vt: l.vt,
          p_vn: l.vn,
          p_dest_tienda: dest.tienda,
          p_dest_numero: dest.numero,
          p_motivo: motivo,
        }),
      `Pasados a ${nombreRuta(dest)}`,
    )

  const validar = async (c: PorCobrar) => {
    const que = c.nulo ? 'el nulo' : (c.total ?? 0) < -0.005 ? 'el abono' : 'la factura a cero'
    if (!confirm(`¿Validar ${que} de ${c.cliente} (${eur(c.total)})? Confirma que la mercancía ha llegado al almacén y está bien.`)) return
    const { error: e } = await supabase.rpc(c.nulo ? 'fn_reparto_nulo_validar' : 'fn_reparto_abono_validar', { p_tienda: c.rt, p_numero: c.rn, p_vt: c.vt, p_vn: c.vn, p_ok: true })
    setMensaje(e ? e.message : `${c.nulo ? 'Nulo' : 'Abono'} de ${c.cliente} validado.`)
    void cargar()
  }
  // Quitar del reparto desde las incidencias (Rober, 11/12/2026): un abono o factura a cero ya «entregado» no sale en
  // «▾ Pedidos» (pasa a incidencias), así que se quita desde aquí. Misma función que «➖ Quitar del reparto»: no vuelve a proponerse.
  const quitarIncidencia = async (c: PorCobrar) => {
    const doc = c.factura ? `factura ${c.factura}` : `${c.vt}-${c.vn}`
    const nota = prompt(`Quitar del reparto: ${c.cliente} (${doc}, ${eur(c.total)}).\n\nSale de la ruta y de las incidencias, y no vuelve a proponerse.\n\n¿Por qué se quita?`, 'Ya no lleva reparto')
    if (nota == null || !nota.trim()) return
    const { error: e } = await supabase.rpc('fn_reparto_control_quitar', { p_tienda: c.rt, p_numero: c.rn, p_vt: c.vt, p_vn: c.vn, p_motivo: 'otro', p_nota: nota.trim() })
    setMensaje(e ? e.message : `${c.cliente} (${doc}) quitado del reparto.`)
    void cargar()
  }
  // «El cliente no lo quiere» (28/11/2026): lo marca el repartidor, pero solo la oficina la anula o la vuelve a repartir.
  const decidirNoQuiere = async (c: PorCobrar, anular: boolean) => {
    const doc = c.factura ? `factura ${c.factura}` : `${c.vt}-${c.vn}`
    if (anular) {
      const motivo = prompt(`Pasar a NULO: ${c.cliente} (${doc}, ${eur(c.total)}).\n\nQueda en incidencias hasta validar que la mercancía ha vuelto al almacén. Anúlala también en GeminisWin.\n\n¿Por qué se anula?`, 'El cliente no la quiere')
      if (motivo == null || !motivo.trim()) return
      const { error: e } = await supabase.rpc('fn_reparto_linea_nulo', { p_tienda: c.rt, p_numero: c.rn, p_vt: c.vt, p_vn: c.vn, p_motivo: motivo.trim(), p_ok: true })
      setMensaje(e ? e.message : `${c.cliente} (${doc}) pasa a NULO. Anúlala también en GeminisWin.`)
    } else {
      if (!confirm(`¿Volver a repartir ${c.cliente} (${doc})? Entrará en el próximo reparto de su ruta.`)) return
      const { error: e } = await supabase.rpc('fn_reparto_no_quiere_reenviar', { p_tienda: c.rt, p_numero: c.rn, p_vt: c.vt, p_vn: c.vn })
      setMensaje(e ? e.message : `${c.cliente} (${doc}) volverá al próximo reparto de su ruta.`)
    }
    void cargar()
  }

  const anular = async (r: RutaSeg, l: LineaCtl) => {
    const motivo = prompt(
      `Pasar a NULO: ${l.cliente} (${docDe(l)}, ${eur(l.total)}).\n\nSale del reparto y queda en las incidencias de la ruta hasta que valides que la mercancía ha vuelto al almacén. Recuerda anularla también en GeminisWin.\n\n¿Por qué se anula?`,
    )
    if (motivo == null) return
    if (!motivo.trim()) return setMensaje('Para anular hay que poner el motivo.')
    const { error: e } = await supabase.rpc('fn_reparto_linea_nulo', { p_tienda: r.tienda, p_numero: r.numero, p_vt: l.vt, p_vn: l.vn, p_motivo: motivo.trim(), p_ok: true })
    setMensaje(e ? e.message : `${l.cliente} (${docDe(l)}) pasa a NULO y sale del reparto de ${nombreRuta(r)}. Queda en sus incidencias hasta validarlo. Anúlala también en GeminisWin.`)
    void cargar()
  }

  const cambiarRuta = async (r: RutaSeg, l: LineaCtl, dest: RutaSeg, motivo: string) => {
    const { data, error: e } = await supabase.rpc('fn_reparto_cambiar_ruta', {
      p_tienda: r.tienda,
      p_numero: r.numero,
      p_vt: l.vt,
      p_vn: l.vn,
      p_dest_tienda: dest.tienda,
      p_dest_numero: dest.numero,
      p_motivo: motivo,
    })
    if (e) return e.message
    // Sin reparto abierto en esa ruta, el cambio queda apuntado para el próximo que se genere (23/12/2026).
    setMensaje(
      (data as { pendiente?: boolean } | null)?.pendiente
        ? `${l.cliente} (${docDe(l)}): ${nombreRuta(dest)} no tiene reparto abierto; irá en su próximo reparto. Hoy sigue en ${nombreRuta(r)}.`
        : `${l.cliente} (${docDe(l)}) pasa de ${nombreRuta(r)} a ${nombreRuta(dest)}.`,
    )
    void cargar()
    return null
  }
  useEffect(() => {
    const primera = setTimeout(() => void cargar(), 0)
    const t = setInterval(() => void cargar(), 20_000)
    return () => {
      clearTimeout(primera)
      clearInterval(t)
    }
  }, [cargar])

  const plegar = (v: boolean) => {
    setPlegado(v)
    try {
      localStorage.setItem('erp.repartos.controlPlegado', v ? '1' : '0')
    } catch {
      /* sin almacenamiento */
    }
  }

  // Añadir una venta (factura o albarán de GeminisWin) a una ruta abierta desde su ventana de pedidos (Rober, 1/12/2026).
  const [anadiendo, setAnadiendo] = useState<RutaSeg | null>(null)
  const anadirVenta = async (r: RutaSeg, v: Record<string, unknown>) => {
    setAnadiendo(null)
    const { error: e } = await supabase.rpc('fn_reparto_erp_anadir_factura', {
      p_tienda: r.tienda,
      p_numero: r.numero,
      p_vt: String(v.venta_tienda_codigo),
      p_vn: Number(v.venta_numero),
    })
    setMensaje(e ? e.message : `Factura ${v.factura_numero ?? `${v.venta_tienda_codigo}/${v.venta_numero}`} añadida a ${nombreRuta(r)}.`)
    // La venta añadida queda resaltada y la lista baja hasta ella en cuanto se recargan los pedidos (Rober, 22/12/2026).
    if (!e) setResaltado(`${String(v.venta_tienda_codigo)}/${Number(v.venta_numero)}`)
    void cargar()
  }

  const cerrar = async (r: RutaSeg): Promise<boolean> => {
    const texto = r.pendientes
      ? `Quedan ${r.pendientes} pedido(s) sin marcar en ${nombreRuta(r)}. Si cierras, pasan a «no entregado» y vuelven a salir en la propuesta del día siguiente. ¿Cerrar?`
      : `¿Cerrar el reparto de ${nombreRuta(r)}? Lo no entregado vuelve a salir en la propuesta del día siguiente.`
    if (!confirm(texto)) return false
    const { data, error: e } = await supabase.rpc('fn_reparto_erp_cerrar', { p_tienda: r.tienda, p_numero: r.numero })
    if (e) {
      setMensaje(e.message)
      return false
    }
    const x = data as { sin_marcar: number }
    setMensaje(`Reparto de ${nombreRuta(r)} cerrado${x.sin_marcar ? `: ${x.sin_marcar} sin marcar pasan a «no entregado» y vuelven a la propuesta` : ''}.`)
    void cargar()
    return true
  }

  const rutas = datos?.rutas ?? []
  // «Localizar venta»: abre la ventana de pedidos de esa ruta y deja el pedido resaltado. Si el reparto es de otro día, cambia
  // antes el día del panel; si ni así sale (reparto oculto), lo dice.
  const locHecho = useRef<number | null>(null)
  const locDia = useRef<number | null>(null)
  useEffect(() => {
    if (!localizar || locHecho.current === localizar.n || !datos) return
    const k = `${localizar.tienda}-${localizar.numero}`
    if (datos.rutas.some((x) => `${x.tienda}-${x.numero}` === k)) {
      locHecho.current = localizar.n
      plegar(false)
      setDesplegada(k)
      setResaltado(`${localizar.vt}/${localizar.vn}`)
      return
    }
    if (localizar.fecha && locDia.current !== localizar.n && localizar.fecha !== datos.fecha) {
      locDia.current = localizar.n
      setDia(localizar.fecha)
      return
    }
    locHecho.current = localizar.n
    setMensaje(`La venta ${localizar.vn}-${localizar.vt} está en el reparto nº ${localizar.numero}, que no sale en el panel de ese día.`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localizar?.n, datos])
  const quedan = rutas.filter((r) => r.estado === 2).reduce((s, r) => s + r.pendientes, 0)

  return (
    <div className="border border-[var(--gw-border)] bg-[var(--gw-face)] text-[13px]">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--gw-border-light)] px-1.5 py-1">
        <button type="button" className="gw-btn h-[24px] font-bold" onClick={() => plegar(!plegado)} title={plegado ? 'Ver las rutas de hoy' : 'Plegar'}>
          {plegado ? '▸' : '▾'} {dia ? `Repartos del ${dia.split('-').reverse().join('/')}` : 'Repartos de hoy'}
        </button>
        <span className="w-[120px]" title="Ver los repartos de otro día">
          <GwDate className="h-[24px] w-full border border-[var(--gw-border)] bg-white px-1 text-[13px]" value={dia ?? datos?.fecha ?? null} onChange={(v) => (setDia(v), plegar(false))} />
        </span>
        {dia && (
          <button type="button" className="gw-btn h-[24px]" onClick={() => setDia(null)} title="Volver a los repartos de hoy">
            Hoy
          </button>
        )}
        <span className="text-[#333]">
          {rutas.length} ruta(s) · <b>{quedan}</b> pedido(s) por entregar
        </span>
        <span className="flex-1" />
        {onLocalizarVenta && (
          <button
            type="button"
            className="gw-btn h-[24px]"
            disabled={bloqueado}
            title="Localizar una venta en cualquier reparto (de hoy o de días anteriores, abierto o cerrado) por nº de venta, nº de factura o cliente"
            onClick={onLocalizarVenta}
          >
            🔍 Localizar venta
          </button>
        )}
        <button
          type="button"
          className={`gw-btn h-[24px] font-bold ${generar ? 'bg-[#91c9f7]' : ''}`}
          title="Propuesta de reparto de cada ruta: generar y cerrar las del ERP y comparar las de GeminisWin"
          onClick={() => verGenerar(!generar)}
        >
          ➕ Generar repartos
        </button>
        <button
          type="button"
          className={`gw-btn h-[24px] ${autoDesde ? 'bg-[#c8ecc8] font-bold' : ''}`}
          title={
            autoDesde
              ? 'Este ordenador imprime sola la hoja de entrega en oficina de cada repartidor cuando pulsa «He terminado el reparto». Pulsa para dejar de imprimir aquí.'
              : 'Activa en el ordenador de la oficina que tiene la impresora: imprimirá sola la hoja de entrega de cada repartidor cuando pulse «He terminado el reparto» (con esta pantalla abierta).'
          }
          onClick={() => {
            if (autoDesde) {
              localStorage.removeItem(CLAVE_AUTO)
              setAutoDesde(null)
            } else {
              const ahora = new Date().toISOString()
              localStorage.setItem(CLAVE_AUTO, ahora)
              setAutoDesde(ahora)
              imprimirPrueba()
            }
          }}
        >
          🖨 {autoDesde ? 'Hojas: se imprimen aquí' : 'Imprimir aquí las hojas'}
        </button>
        <button
          type="button"
          className={`gw-btn h-[24px] ${verCobros ? 'bg-[#91c9f7] font-bold' : ''}`}
          title="Facturas entregadas con importe pendiente (contado, transferencias, remesas) y abonos por validar en almacén"
          onClick={() => (setVerCobros(!verCobros), plegar(false))}
        >
          💶 Todas las incidencias
          {cobros && (() => {
            const ab = cobros.filter((x) => x.abono || x.nulo).length
            return ab ? <b className="ml-1 text-[#c42b1c]">· {ab} por validar</b> : null
          })()}
        </button>
        <button
          type="button"
          className={`gw-btn h-[24px] ${verComerciales ? 'bg-[#91c9f7] font-bold' : ''}`}
          title="Ventas de la ruta de comerciales: no van en ningún reparto, las lleva el comercial"
          onClick={() => (setVerComerciales(!verComerciales), plegar(false))}
        >
          🧑‍💼 Comerciales{comerciales ? ` (${comerciales.length})` : ''}
        </button>
        <button
          type="button"
          className={`gw-btn h-[24px] ${verMarcas ? 'bg-[#91c9f7] font-bold' : ''}`}
          title="Entregas marcadas sin ubicación o que llegaron al ERP mucho después de la hora del móvil"
          onClick={() => (setVerMarcas(!verMarcas), plegar(false))}
        >
          🕓 Horas y ubicaciones
        </button>
        <button type="button" className={`gw-btn h-[24px] ${mapa ? 'bg-[#91c9f7] font-bold' : ''}`} onClick={() => (setMapa(!mapa), plegar(false))}>
          🗺 Mapa
        </button>
        <button type="button" className="gw-btn h-[24px]" onClick={() => setPines(true)}>
          PIN de la app
        </button>
        <button
          type="button"
          className="gw-btn h-[24px]"
          title="Abre aquí mismo la pantalla grande de repartos (rutas, mapa y ranking), sin crear ningún enlace"
          onClick={() => window.open(`${import.meta.env.BASE_URL}reparto-pantalla`, '_blank')}
        >
          🖥️ Ver la pantalla
        </button>
        <button type="button" className="gw-btn h-[24px]" title="Crea el enlace para ponerla en una TV que no tiene usuario del ERP" onClick={() => setTv(true)}>
          📺 Enlace para la TV
        </button>
      </div>
      {!plegado && (
        <div className="flex flex-col gap-1 p-1.5">
          {error && <div className="font-bold text-[#c42b1c]">{error}</div>}
          {mensaje && (
            <div className="flex items-center justify-between border border-[var(--gw-border)] bg-white px-2 py-0.5 text-[#1a4fd0]">
              {mensaje}
              <button type="button" className="gw-btn h-[20px]" onClick={() => setMensaje(null)}>
                ✕
              </button>
            </div>
          )}
          {verCobros && (
            <CuadroPorCobrar titulo="TODAS LAS INCIDENCIAS (todas las rutas)" cobros={cobros} onValidar={(c) => void validar(c)} onDecidir={(c, anular) => void decidirNoQuiere(c, anular)} onQuitar={(c) => void quitarIncidencia(c)} />
          )}
          {verMarcas && <MarcasRevisar />}
          {verComerciales && (
            <CuadroComerciales
              ventas={comerciales}
              onValidar={async (v) => {
                const { error: e } = await supabase.rpc('fn_reparto_comercial_validar', { p_vt: v.vt, p_vn: v.vn, p_ok: true })
                if (e) return e.message
                setMensaje(`${v.cliente} (${v.factura ? `Fra. ${v.factura}` : `Alb. ${v.vt}/${v.vn}`}) validada: entregada por ${v.comercial ?? 'el comercial'}.`)
                void cargar()
                return null
              }}
            />
          )}
          {mapa && (
            <div className="h-[340px] border border-[var(--gw-border)]">
              <VistaMapa rutas={rutas} tv={false} />
            </div>
          )}
          {!datos && !error && <div>Cargando…</div>}
          {datos && !rutas.length && <div>{dia ? 'No hay repartos ese día.' : 'No hay repartos hoy.'}</div>}
          {!!rutas.length && (
            <table className="w-full table-fixed border-collapse bg-white">
              <tbody>
                {rutas.map((r) => {
                  const esActual = actual?.tienda_terminal_codigo === r.tienda && actual.numero === r.numero
                  const cerrado = r.estado !== 2
                  const k = `${r.tienda}-${r.numero}`
                  const ls = lineas[k]
                  const abierta = desplegada === k
                  const inc = cobros ? listaPorCobrar(cobros.filter((c) => c.ruta === r.ruta)) : []
                  const porValidar = inc.filter((c) => c.abono || c.nulo).length
                  return (
                    <Fragment key={k}>
                    <tr
                      onClick={() => !bloqueado && onAbrir(r.tienda, r.numero)}
                      title={bloqueado ? 'Termina de editar el reparto de abajo para abrir otro' : 'Abrir aquí debajo la ficha de este reparto'}
                      className={`cursor-pointer ${esActual ? 'bg-[#cce4f7]' : 'hover:bg-[#e5f1fb]'} ${cerrado ? 'text-[#888]' : ''}`}
                    >
                      <td className="w-[150px] border-b border-[var(--gw-border-light)] px-1.5 py-1">
                        <div className="font-bold text-[#1d3a8a]" title={`${r.ruta_nombre ?? ''} · reparto nº ${r.numero}`}>
                          {esActual ? '▸ ' : ''}
                          {rutaCorta(r)}
                        </div>
                        {!cerrado && r.repartidor && (() => {
                          const g = textoGps(r)
                          return <div className={`text-[11px] ${g.mal ? 'font-bold text-[#c42b1c]' : 'text-[#6d6d6d]'}`}>{g.texto}</div>
                        })()}
                        <div className="text-[12px] text-[#555]">
                          🚚 {r.repartidor_nombre ?? 'sin repartidor'}
                          {!cerrado && (
                            <button
                              type="button"
                              className="gw-btn ml-1 !h-[18px] !px-1 text-[11px]"
                              title="Cambiar el repartidor de esta ruta (solo cambia el repartidor, no toca los pedidos)"
                              onClick={(e) => {
                                e.stopPropagation()
                                setCambiandoRep(r)
                              }}
                            >
                              Cambiar
                            </button>
                          )}
                          {r.posicion && ` · 📍 ${hace(r.posicion.en)}`}
                        </div>
                        {cerrado ? (
                          r.vehiculo && <div className="font-mono text-[11px] text-[#555]">{r.vehiculo}</div>
                        ) : (
                          <div onClick={(e) => e.stopPropagation()} title="Vehículo de este reparto (se pone solo el del repartidor o el de la ruta; aquí se cambia para hoy)">
                            <SelectorVehiculo
                              className="!h-[20px] w-full !py-0 text-[11px]"
                              value={r.vehiculo_codigo}
                              vacio="— vehículo automático —"
                              disabled={bloqueado}
                              onChange={(v) =>
                                void supabase
                                  .rpc('fn_reparto_cambiar_vehiculo', { p_tienda: r.tienda, p_numero: r.numero, p_vehiculo: v })
                                  .then(({ data, error: e }) => {
                                    if (e) return setMensaje(e.message)
                                    const m = (data as { matricula: string | null } | null)?.matricula
                                    setMensaje(`${nombreRuta(r)}: ${m ? `vehículo ${m}` : 'sin vehículo'}.`)
                                    void cargar()
                                  })
                              }
                            />
                          </div>
                        )}
                      </td>
                      <td
                        className="cursor-pointer border-b border-[var(--gw-border-light)] px-1.5"
                        title="Pincha para ver o esconder los pedidos de esta ruta (como en la app)"
                        onClick={(e) => {
                          e.stopPropagation()
                          setDesplegada(abierta ? null : k)
                          setResaltado(null)
                        }}
                      >
                        <div className="flex overflow-hidden">
                          {/* Horas encima solo si caben: con muchos pedidos la barra se salía de la pantalla. */}
                          <BarraPuntos
                            r={r}
                            alto={22}
                            horas={(r.pedidos?.length ?? 0) <= 16}
                            detalle={ls && ls.length === (r.pedidos?.length ?? -1) ? (i) => (ls[i] ? resumen(ls[i]) : undefined) : undefined}
                            onPunto={(i) => {
                              setDesplegada(k)
                              const l = ls && ls.length === (r.pedidos?.length ?? -1) ? ls[i] : undefined
                              setResaltado(l ? `${l.vt}/${l.vn}` : null)
                            }}
                          />
                        </div>
                      </td>
                      <td className="w-[170px] border-b border-[var(--gw-border-light)] px-1.5 text-right">
                        <div className="font-bold">{cerrado ? 'Cerrado' : !r.total ? 'Sin pedidos' : r.pendientes ? `${r.pendientes} quedan` : '✔ Hecho'}</div>
                        <div className="text-[11px] text-[#555]">
                          {r.entregados + r.incidencias}/{r.total} entregados
                          {r.incidencias ? ` · ${r.incidencias} incid.` : ''}
                          {r.no_entregados ? ` · ${r.no_entregados} no` : ''}
                        </div>
                      </td>
                      <td className="w-[275px] whitespace-nowrap border-b border-[var(--gw-border-light)] px-1.5 text-right">
                        <button
                          type="button"
                          className={`gw-btn mr-1 h-[24px] whitespace-nowrap ${abierta ? 'bg-[#91c9f7] font-bold' : ''}`}
                          title="Ver aquí los pedidos de la ruta, como en la vista de oficina, para revisarlos y separarlos"
                          onClick={(e) => {
                            e.stopPropagation()
                            setDesplegada(abierta ? null : k)
                          }}
                        >
                          {abierta ? '▴' : '▾'} Pedidos{ls ? ` (${ls.filter((x) => x.comprobado).length}/${ls.length} ✓)` : ''}
                          {porValidar > 0 && <b className="ml-1 text-[#c42b1c]">⚠{porValidar}</b>}
                        </button>
                        {!cerrado && !r.generado_erp && (
                          <span className="inline-block w-[64px] whitespace-normal text-center align-middle text-[10px] leading-tight text-[#666]" title="Esta ruta se lleva en GeminisWin: el reparto se cierra allí y aquí se actualiza solo">
                            Se cierra en GeminisWin
                          </span>
                        )}
                        {!cerrado && r.generado_erp && (
                          <button
                            type="button"
                            className="gw-btn h-[24px] whitespace-nowrap font-bold"
                            onClick={(e) => {
                              e.stopPropagation()
                              void cerrar(r)
                            }}
                          >
                            Cerrar reparto
                          </button>
                        )}
                      </td>
                    </tr>
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          )}
          <div className="flex flex-wrap gap-3 text-[11px] text-[#333]">
            <Leyenda color="#3DAF3D">Entregado</Leyenda>
            <Leyenda color="#F5A623">Con incidencia</Leyenda>
            <Leyenda color="#C62828">No entregado</Leyenda>
            <Leyenda color="#b9c4b9">Por entregar</Leyenda>
            <Leyenda color="#1E6FD9">Contado por cobrar</Leyenda>
            <span>· Se actualiza solo cada 20 s.</span>
          </div>
        </div>
      )}
      {pines && <DialogoPines onCerrar={() => setPines(false)} />}
      {cambiandoRep && (
        <DialogoRepartidor
          ruta={cambiandoRep}
          onCerrar={() => setCambiandoRep(null)}
          onHecho={(txt) => {
            setMensaje(txt)
            setCambiandoRep(null)
            void cargar()
          }}
        />
      )}
      {/* Pedidos de la ruta en su propia ventana, encima de todo (19/11/2026): desplegados dentro de la tabla no se le
          veían a Rober. Va con portal a <body> para que nada de la pantalla de abajo la tape ni la recorte. */}
      {desplegada &&
        (() => {
          const r = rutas.find((x) => `${x.tienda}-${x.numero}` === desplegada)
          if (!r) return null
          const k = desplegada
          const ls = lineas[k]
          const cerrado = r.estado !== 2
          const inc = cobros ? listaPorCobrar(cobros.filter((c) => c.ruta === r.ruta)) : []
          return createPortal(
            <div
              className="fixed inset-0 z-[400] flex items-start justify-center bg-black/30 py-4"
              onClick={() => setDesplegada(null)}
              onKeyDown={(e) => e.key === 'Escape' && setDesplegada(null)}
            >
              <div onClick={(e) => e.stopPropagation()} className="w-[1000px] max-w-[97vw]">
                <GwWindow title={`Pedidos · ${nombreRuta(r)} · nº ${r.numero} · ${r.repartidor_nombre ?? 'sin repartidor'}`} onClose={() => setDesplegada(null)}>
                  <div className="gw-seleccionable max-h-[85vh] overflow-auto bg-[#f6f8f6] p-1.5 text-[13px]">
                    {mensaje && <div className="mb-1 border border-[var(--gw-border)] bg-white px-2 py-0.5 text-[#1a4fd0]">{mensaje}</div>}
                    <Terminados r={r} />
                    {ls && ls.length > 0 && (
                      <div className="mb-1.5 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          className="gw-btn h-[26px] whitespace-nowrap font-bold"
                          title="Hoja para cuando el repartidor vuelve a la oficina: lo cobrado, los albaranes y las facturas sin cobrar, como lo marcó en la app"
                          onClick={() => imprimirHojaOficina(r, [...ls, ...(retiradas[k] ?? [])])}
                        >
                          🖨 Hoja de entrega en oficina
                        </button>
                      </div>
                    )}
                    {!cerrado && (
                      <div className="mb-1.5 flex items-center justify-end gap-2">
                        {r.generado_erp && (
                          <button
                            type="button"
                            className="gw-btn h-[26px] whitespace-nowrap font-bold"
                            title="Añade a esta ruta una factura o un albarán de GeminisWin (busca por nº de factura, albarán o cliente)"
                            onClick={() => setAnadiendo(r)}
                          >
                            ＋ Añadir venta
                          </button>
                        )}
                        {r.generado_erp ? (
                          <button
                            type="button"
                            className="gw-btn h-[26px] whitespace-nowrap font-bold"
                            title="Cierra el reparto de esta ruta sin salir de esta pantalla (lo sin marcar pasa a «no entregado»)"
                            onClick={() => void cerrar(r).then((ok) => ok && setDesplegada(null))}
                          >
                            ✔ Cerrar reparto{r.pendientes ? ` (quedan ${r.pendientes} sin marcar)` : ''}
                          </button>
                        ) : (
                          <span className="text-[12px] text-[#666]" title="Esta ruta se lleva en GeminisWin: el reparto se cierra allí y aquí se actualiza solo">
                            Esta ruta se cierra en GeminisWin
                          </span>
                        )}
                      </div>
                    )}
                    {inc.length > 0 && (
                      <div className="mb-1.5">
                        <CuadroPorCobrar titulo={`INCIDENCIAS DE ${nombreRuta(r).toUpperCase()}`} cobros={inc} onValidar={(c) => void validar(c)} onDecidir={(c, anular) => void decidirNoQuiere(c, anular)} onQuitar={(c) => void quitarIncidencia(c)} />
                      </div>
                    )}
                    {ls && ls.length > 0 && (
                      <AccionesBloque
                        lineas={ls}
                        seleccion={seleccion}
                        onSeleccion={setSeleccion}
                        destinos={cerrado ? [] : destinosCambio(rutas, r)}
                        onComprobar={(sel, ok) => void comprobarVarios(r, sel, ok)}
                        onAnular={(sel) => anularVarios(r, sel)}
                        onPasar={(sel, d, m) => void pasarVarios(r, sel, d, m)}
                      />
                    )}
                    <ListaPedidos
                      lineas={ls}
                      seleccion={seleccion}
                      onSeleccion={setSeleccion}
                      onAnular={(l) => void anular(r, l)}
                      resaltado={resaltado}
                      onComprobar={(l) => void comprobar(r, l)}
                      onEstado={(l, e, d, n) => cambiarEstado(r, l, e, d, n)}
                      destinos={cerrado ? [] : destinosCambio(rutas, r)}
                      onCambiarRuta={(l, d, m) => cambiarRuta(r, l, d, m)}
                    />
                  </div>
                </GwWindow>
              </div>
            </div>,
            document.body,
          )
        })()}
      {anadiendo &&
        createPortal(
          <GwLookupDialog<Record<string, unknown>>
            capa="z-[500]"
            title={`Añadir venta a ${nombreRuta(anadiendo)} · busca por nº de factura, albarán o cliente`}
            table="reparto_gw_venta"
            columns={[
              { key: 'factura_numero', label: 'Factura', width: 100 },
              { key: 'venta_tienda_codigo', label: 'Tie.', width: 45 },
              { key: 'venta_numero', label: 'Albarán', width: 85 },
              { key: 'fecha', label: 'Fecha', width: 95 },
              { key: 'nombre_cliente', label: 'Cliente' },
              { key: 'total', label: 'Total', width: 80 },
              { key: 'total_pagado', label: 'Pagado', width: 80 },
              { key: 'forma_pago_texto', label: 'Forma de pago', width: 150 },
            ]}
            searchColumns={['nombre_cliente', 'factura_numero']}
            filtroOr={filtroDocumentoReparto}
            orderBy="fecha"
            descendente
            keyColumn="venta_numero"
            onPick={(v) => void anadirVenta(anadiendo, v)}
            onClose={() => setAnadiendo(null)}
          />,
          document.body,
        )}
      {generar &&
        // En el body (portal) y por encima de la barra de menús: dentro de la página quedaba debajo de ella al hacer scroll
        // (Rober, 4/12/2026; mismo arreglo que en peticiones resueltas, 25/11).
        createPortal(
          <div className="fixed inset-0 z-[400] flex items-start justify-center overflow-auto bg-black/25 py-6" onKeyDown={(e) => e.key === 'Escape' && verGenerar(false)}>
          <GwWindow
            title="Generar repartos"
            onClose={() => {
              verGenerar(false)
              void cargar()
            }}
            className="w-[1180px] max-w-[97vw]"
          >
            <GenerarRepartosPage enControl />
          </GwWindow>
          </div>,
          document.body,
        )}
      {tv && <DialogoTv onCerrar={() => setTv(false)} />}
    </div>
  )
}

function ListaPedidos({
  lineas,
  seleccion,
  onSeleccion,
  resaltado,
  onAnular,
  onComprobar,
  onEstado,
  destinos,
  onCambiarRuta,
}: {
  lineas: LineaCtl[] | undefined
  seleccion: Set<string>
  onSeleccion: (s: Set<string>) => void
  resaltado: string | null
  onAnular: (l: LineaCtl) => void
  onComprobar: (l: LineaCtl) => void
  onEstado: (l: LineaCtl, estado: EstadoOficina, detalle: string | null, nota: string | null) => Promise<string | null>
  destinos: RutaSeg[]
  onCambiarRuta: (l: LineaCtl, destino: RutaSeg, motivo: string) => Promise<string | null>
}) {
  const [cambiando, setCambiando] = useState<string | null>(null)
  const [editEstado, setEditEstado] = useState<{ clave: string; estado: EstadoOficina } | null>(null)
  /** Pedido cuyo documento (artículos) se está viendo (Rober, 9/12/2026). */
  const [verDoc, setVerDoc] = useState<{ vt: string; vn: number } | null>(null)
  // Al pinchar un punto de la barra, la lista baja hasta ese pedido.
  // Si los pedidos aún no estaban cargados (venta localizada), se baja en cuanto llegan, una sola vez.
  const bajado = useRef<string | null>(null)
  useEffect(() => {
    if (!resaltado) return void (bajado.current = null)
    if (bajado.current === resaltado) return
    const el = document.getElementById(`ctl-ped-${resaltado}`)
    if (!el) return
    bajado.current = resaltado
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [resaltado, lineas])
  if (!lineas) return <div>Cargando…</div>
  if (!lineas.length) return <div>Este reparto no tiene pedidos.</div>
  return (
    <div className="flex flex-col gap-1">
      {verDoc && <VentaGeminisDialog oficina={verDoc.vt} numero={verDoc.vn} onClose={() => setVerDoc(null)} />}
      {lineas.map((l) => (
        <div
          key={`${l.vt}/${l.vn}`}
          id={`ctl-ped-${l.vt}/${l.vn}`}
          className={`flex items-start gap-2 border border-[var(--gw-border-light)] px-2 py-1 ${resaltado === `${l.vt}/${l.vn}` ? 'bg-[#fff6c2]' : 'bg-white'}`}
          style={{ borderLeft: `4px solid ${l.estado === 'pendiente' && l.contado && Number(l.total ?? 0) > Number(l.pagado ?? 0) ? '#1E6FD9' : colorDe(l)}` }}
        >
          <label className="flex cursor-pointer items-center gap-1 pt-0.5 text-[11px] text-[#555]" title="Seleccionar para hacer algo con varios a la vez (barra de arriba)">
            <input
              type="checkbox"
              checked={seleccion.has(`${l.vt}/${l.vn}`)}
              onChange={() => {
                const n = new Set(seleccion)
                if (n.has(`${l.vt}/${l.vn}`)) n.delete(`${l.vt}/${l.vn}`)
                else n.add(`${l.vt}/${l.vn}`)
                onSeleccion(n)
              }}
            />
          </label>
          <div className="min-w-0 flex-1">
            <div className="flex justify-between gap-2">
              <b className="truncate">{l.cliente}</b>
              <span className="flex items-center gap-2">
                <button type="button" className="gw-btn h-[22px] whitespace-nowrap" title="Ver el albarán o la factura con sus artículos" onClick={() => setVerDoc({ vt: String(l.vt), vn: Number(l.vn) })}>
                  📄 Ver
                </button>
                <button
                  type="button"
                  className={`gw-btn h-[22px] whitespace-nowrap ${l.comprobado ? 'bg-[#d8f0d8] font-bold text-[#1b5e20]' : ''}`}
                  title="Revisado y separado (lo mismo que «① Comprobar» en la app)"
                  onClick={() => onComprobar(l)}
                >
                  {l.comprobado ? '☑ Comprobado' : '☐ Comprobado'}
                </button>
                {l.estado !== 'liquidado' && (
                  <select
                    className="gw-btn h-[22px] whitespace-nowrap font-bold"
                    title="Cambiar el estado de este pedido desde aquí (queda constancia de que se hizo desde oficina)"
                    value=""
                    onChange={(e) => {
                      const v = e.target.value as EstadoOficina | ''
                      if (v) setEditEstado({ clave: `${l.vt}/${l.vn}`, estado: v })
                    }}
                  >
                    <option value="">Cambiar estado…</option>
                    <option value="entregado">✓ Entregado</option>
                    <option value="incidencia">⚠ Entregado con incidencia</option>
                    <option value="no_entregado">✗ No entregado</option>
                    <option value="pendiente">↺ Pendiente (deshacer)</option>
                    <option value="quitar">➖ Quitar del reparto</option>
                  </select>
                )}
                <button type="button" className="gw-btn h-[22px] whitespace-nowrap" title="Anular esta factura o albarán (NULO): sale del reparto y queda en las incidencias de la ruta hasta validarlo" onClick={() => onAnular(l)}>
                  ⊘ Anular (Nulo)
                </button>
                {(l.estado === 'pendiente' || l.estado === 'no_entregado') && (
                  <button
                    type="button"
                    className={`gw-btn h-[22px] whitespace-nowrap ${cambiando === `${l.vt}/${l.vn}` ? 'bg-[#91c9f7]' : ''}`}
                    title="Pasar este pedido a otra ruta"
                    onClick={() => setCambiando(cambiando === `${l.vt}/${l.vn}` ? null : `${l.vt}/${l.vn}`)}
                  >
                    ⇄ Cambiar de ruta
                  </button>
                )}
                <b className="whitespace-nowrap">{eur(l.total)}</b>
              </span>
            </div>
            <div className="text-[12px] text-[#444]">
              {[l.forma_pago, cobro(l)].filter(Boolean).join(' · ')}
            </div>
            <div className="text-[12px] text-[#555]">
              {[docDe(l), l.poblacion].filter(Boolean).join(' · ')}
              {l.lleva && <b className="ml-1 text-[#7a5a00]">· 👤 {l.lleva}</b>}
            </div>
            <div className="text-[12px] font-bold" style={{ color: colorDe(l) }}>
              {estadoTxt(l)}
              {l.hora ? ` · ${l.hora}` : ''}
              {l.incidencia ? ` · ${l.incidencia}` : ''}
              {l.motivo && !noQuiere(l) ? ` · ${l.motivo}` : ''}
            </div>
            {l.nota && <div className="text-[12px] italic text-[#555]">Nota: {l.nota}</div>}
            {l.anterior && (
              <div className="text-[12px] font-semibold text-[#a86400]" title="Lo que se marcó en el reparto anterior, de donde viene este pedido">
                ↩ Reparto anterior: {l.anterior}
              </div>
            )}
            {l.siguiente && (
              <div className="text-[12px] font-bold text-[#0b5cad]" title="Se pasó a esa ruta cuando ya estaba cerrada y sin reparto abierto: entra en su próximo reparto">
                ➜ Próximo reparto: {rutaCorta({ ruta: l.siguiente, ruta_nombre: null })} (hoy sigue aquí)
              </div>
            )}
            {editEstado?.clave === `${l.vt}/${l.vn}` && (
              <CambioEstado
                linea={l}
                estado={editEstado.estado}
                onCancelar={() => setEditEstado(null)}
                onHacer={async (d, n) => {
                  const err = await onEstado(l, editEstado.estado, d, n)
                  if (!err) setEditEstado(null)
                  return err
                }}
              />
            )}
            {cambiando === `${l.vt}/${l.vn}` && (
              <CambioRuta destinos={destinos} onCancelar={() => setCambiando(null)} onHacer={async (d, m) => {
                const err = await onCambiarRuta(l, d, m)
                if (!err) setCambiando(null)
                return err
              }} />
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

function AccionesBloque({
  lineas,
  seleccion,
  onSeleccion,
  destinos,
  onComprobar,
  onAnular,
  onPasar,
}: {
  lineas: LineaCtl[]
  seleccion: Set<string>
  onSeleccion: (s: Set<string>) => void
  destinos: RutaSeg[]
  onComprobar: (sel: LineaCtl[], ok: boolean) => void
  onAnular: (sel: LineaCtl[]) => void
  onPasar: (sel: LineaCtl[], destino: RutaSeg, motivo: string) => void
}) {
  const [pasar, setPasar] = useState(false)
  const sel = lineas.filter((l) => seleccion.has(`${l.vt}/${l.vn}`))
  // Solo se pueden pasar de ruta los que no se han entregado.
  const movibles = sel.filter((l) => l.estado === 'pendiente' || l.estado === 'no_entregado')
  return (
    <div className="mb-1 flex flex-col gap-1 border border-[var(--gw-border)] bg-white px-2 py-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <b>{lineas.filter((x) => x.comprobado).length} de {lineas.length} comprobados</b>
        <span className="text-[#888]">·</span>
        <button type="button" className="gw-btn h-[22px]" onClick={() => onSeleccion(new Set(lineas.map((l) => `${l.vt}/${l.vn}`)))}>
          Seleccionar todos
        </button>
        <button type="button" className="gw-btn h-[22px]" disabled={!sel.length} onClick={() => onSeleccion(new Set())}>
          Ninguno
        </button>
        <b className={sel.length ? 'text-[#1d3a8a]' : 'text-[#888]'}>{sel.length} seleccionado(s):</b>
        <button type="button" className="gw-btn h-[22px] font-bold" disabled={!sel.length} onClick={() => onComprobar(sel, true)}>
          ✓ Marcar comprobados
        </button>
        <button type="button" className="gw-btn h-[22px]" disabled={!sel.length} onClick={() => onComprobar(sel, false)}>
          Quitar comprobado
        </button>
        <button
          type="button"
          className={`gw-btn h-[22px] ${pasar ? 'bg-[#91c9f7]' : ''}`}
          disabled={!movibles.length}
          title={sel.length && !movibles.length ? 'Solo se pueden pasar de ruta los pedidos sin entregar' : 'Pasar los seleccionados (sin entregar) a otra ruta'}
          onClick={() => setPasar(!pasar)}
        >
          ⇄ Pasar a ruta…{sel.length && movibles.length < sel.length ? ` (${movibles.length})` : ''}
        </button>
        <button type="button" className="gw-btn h-[22px]" disabled={!sel.length} onClick={() => onAnular(sel)}>
          ⊘ Anular (Nulo)
        </button>
      </div>
      {pasar && movibles.length > 0 && (
        <CambioRuta
          destinos={destinos}
          onCancelar={() => setPasar(false)}
          onHacer={async (d, m) => {
            onPasar(movibles, d, m)
            setPasar(false)
            return null
          }}
        />
      )}
    </div>
  )
}

function CambioEstado({ linea, estado, onCancelar, onHacer }: { linea: LineaCtl; estado: EstadoOficina; onCancelar: () => void; onHacer: (detalle: string | null, nota: string | null) => Promise<string | null> }) {
  const motivos = MOTIVOS[estado]
  const [detalle, setDetalle] = useState<string | null>(null)
  const [nota, setNota] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const hacer = async () => {
    if (motivos && !detalle) return setError('Elige el motivo.')
    if (detalle === 'otro' && !nota.trim()) return setError('Con «otro» hay que explicarlo en la nota.')
    setOcupado(true)
    setError(null)
    const err = await onHacer(detalle, nota.trim() || null)
    setOcupado(false)
    if (err) setError(err)
  }
  return (
    <div className="mt-1 flex flex-col gap-1 border border-[#1E6FD9] bg-[#eef5ff] p-2 text-[12px]">
      <div>
        {estado === 'quitar' ? 'Quitar del reparto' : 'Cambiar'} <b className="text-[14px]">{docDe(linea)}</b> · {linea.cliente} · {eur(linea.total)}
        {estado !== 'quitar' && (
          <>
            {' '}
            a <b className="text-[14px]">{ESTADO_OFICINA[estado].toUpperCase()}</b>
          </>
        )}
      </div>
      {estado === 'quitar' && <div className="text-[11px] text-[#555]">Sale de la ruta y de la app del repartidor, y no vuelve a salir en los repartos siguientes.</div>}
      {motivos && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {motivos.map(([v, t]) => (
            <label key={v} className="flex cursor-pointer items-center gap-1">
              <input type="radio" name={`motivo-${linea.vt}-${linea.vn}`} checked={detalle === v} onChange={() => setDetalle(v)} />
              {t}
            </label>
          ))}
        </div>
      )}
      {motivos && (
        <input className="gw-input h-[22px]" placeholder={detalle === 'otro' ? 'Explícalo (obligatorio)' : 'Nota (opcional)'} value={nota} onChange={(e) => setNota(e.target.value)} />
      )}
      <div className="text-[11px] text-[#555]">Queda constancia de que se cambió desde oficina.</div>
      {error && <div className="font-bold text-[#b00020]">{error}</div>}
      <div className="flex gap-2">
        <button type="button" className="gw-btn h-[22px] font-bold" disabled={ocupado} onClick={() => void hacer()}>
          {ocupado ? 'Guardando…' : 'Confirmar'}
        </button>
        <button type="button" className="gw-btn h-[22px]" disabled={ocupado} onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  )
}

function CambioRuta({ destinos, onCancelar, onHacer }: { destinos: RutaSeg[]; onCancelar: () => void; onHacer: (d: RutaSeg, motivo: string) => Promise<string | null> }) {
  const [dest, setDest] = useState('')
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  // Rutas que hoy no tienen reparto (Rober, 11/12/2026: ruta 12 COMERCIALES): al pasar, se crea el reparto de hoy de esa ruta.
  const [sinReparto, setSinReparto] = useState<{ codigo: string; descripcion: string | null }[]>([])
  useEffect(() => {
    let vivo = true
    const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Atlantic/Canary' })
    void Promise.all([
      // Ni la de prueba (99) ni la de comerciales (12): esas ventas las lleva el comercial, no se crea reparto (Rober, 11/12/2026).
      supabase.from('ruta_reparto').select('codigo, descripcion').eq('deshabilitada', false).not('codigo', 'in', '(99,12)').order('codigo'),
      // La ruta de origen también tiene reparto hoy: así no se ofrece «crear» la ruta en la que ya está.
      supabase.from('reparto').select('ruta_codigo').eq('fecha', hoy).eq('estado', 2).eq('oculto', false),
    ]).then(([rr, hoyRep]) => {
      const ocupadas = new Set((hoyRep.data ?? []).map((x) => x.ruta_codigo))
      if (vivo) setSinReparto((rr.data ?? []).filter((x) => !ocupadas.has(x.codigo)))
    })
    return () => {
      vivo = false
    }
  }, [])
  const conReparto = new Set(destinos.map((x) => x.ruta))
  // Reparto cerrado (sin destinos): solo se puede pasar a Comerciales.
  const nuevas = destinos.length ? sinReparto.filter((x) => !conReparto.has(x.codigo)) : []
  const nueva = dest.startsWith('nueva-') ? nuevas.find((x) => `nueva-${x.codigo}` === dest) : undefined
  const d = destinos.find((x) => `${x.tienda}-${x.numero}` === dest)
  const destinoFinal = async (): Promise<RutaSeg | string> => {
    if (d) return d
    // Comerciales (Rober, 11/12/2026): sale del reparto y la lleva el comercial (lista «🧑‍💼 Comerciales»).
    if (dest === 'COMERCIALES') return { tienda: 'COMERCIALES', numero: 0, estado: 2, ruta: null, ruta_nombre: 'Comerciales' } as RutaSeg
    if (!nueva) return 'Elige ruta.'
    const { data, error: e } = await supabase.rpc('fn_reparto_hoy_de_ruta', { p_ruta: nueva.codigo })
    if (e) return e.message
    const r = data as { tienda: string; numero: number }
    return { tienda: r.tienda, numero: r.numero, estado: 2, ruta: nueva.codigo, ruta_nombre: nueva.descripcion } as RutaSeg
  }
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5 border-t border-[var(--gw-border-light)] pt-1 text-[12px]">
      <b>Pasar a:</b>
      <select className="gw-input" value={dest} onChange={(e) => setDest(e.target.value)}>
        <option value="">Elige ruta…</option>
        <option value="COMERCIALES">🧑‍💼 Comerciales · la lleva el comercial (sale del reparto)</option>
        {destinos.map((x) => (
          <option key={`${x.tienda}-${x.numero}`} value={`${x.tienda}-${x.numero}`}>
            {nombreRuta(x)} · {x.repartidor_nombre ?? 'sin repartidor'} · nº {x.numero}{x.estado !== 2 ? ' · cerrada: irá al próximo reparto abierto de esa ruta' : ''}
          </option>
        ))}
        {nuevas.map((x) => (
          <option key={`nueva-${x.codigo}`} value={`nueva-${x.codigo}`}>
            {nombreRuta({ ruta: x.codigo, ruta_nombre: x.descripcion })} · sin reparto hoy: se crea al pasar
          </option>
        ))}
      </select>
      <input className="gw-input w-[220px]" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo (obligatorio)" maxLength={500} />
      <button
        type="button"
        className="gw-btn font-bold"
        disabled={(!d && !nueva && dest !== 'COMERCIALES') || !motivo.trim() || ocupado}
        onClick={async () => {
          setOcupado(true)
          const destino = await destinoFinal()
          setError(typeof destino === 'string' ? destino : await onHacer(destino, motivo.trim()))
          setOcupado(false)
        }}
      >
        Pasar
      </button>
      <button type="button" className="gw-btn" onClick={onCancelar}>
        Cancelar
      </button>
      {error && <span className="font-bold text-[#c42b1c]">{error}</span>}
    </div>
  )
}

function CuadroPorCobrar({
  titulo,
  cobros,
  onValidar,
  onDecidir,
  onQuitar,
}: {
  titulo: string
  cobros: PorCobrar[] | null
  onValidar: (c: PorCobrar) => void
  onDecidir: (c: PorCobrar, anular: boolean) => void
  onQuitar: (c: PorCobrar) => void
}) {
  // «📄 Ver» también aquí, para revisar los artículos antes de validar (Rober, 24/12/2026).
  const [verDoc, setVerDoc] = useState<{ vt: string; vn: number } | null>(null)
  if (!cobros) return <div>Cargando…</div>
  const grupos = gruposPorCobrar(cobros)
  const total = grupos.reduce((t, x) => t + sumaPorCobrar(x.filas), 0)
  return (
    <div className="border border-[#1f6fb2] bg-[#eef5fc] p-1.5">
      {verDoc && <VentaGeminisDialog oficina={verDoc.vt} numero={verDoc.vn} onClose={() => setVerDoc(null)} />}
      <div className="flex items-baseline gap-2">
        <b className="flex-1 text-[#1f6fb2]">{titulo}</b>
        <b className="text-[#1f6fb2]">{eur(total)}</b>
      </div>
      <div className="text-[12px] text-[#555]">
        Por cobrar (facturas entregadas con importe pendiente, sin los albaranes a crédito), y abonos y nulos que el almacén aún no ha validado. El cobro se
        apunta en GeminisWin y la factura sale sola de aquí cuando allí queda pagada.
      </div>
      {!grupos.length && <div className="mt-1">No hay nada por cobrar ni abonos o nulos por validar.</div>}
      {grupos.map((x) => (
        <div key={x.g} className="mt-1.5">
          <div className={`flex items-baseline border-b-2 pb-0.5 ${x.g === GRUPO_ABONOS || x.g === GRUPO_NULOS || x.g === GRUPO_NO_QUIERE ? 'border-[#c42b1c]' : 'border-[#1f6fb2]'}`}>
            <b className={`flex-1 ${x.g.includes('no cobró') || x.g === GRUPO_ABONOS || x.g === GRUPO_NULOS || x.g === GRUPO_NO_QUIERE ? 'text-[#c42b1c]' : 'text-[#1f6fb2]'}`}>
              {x.g} ({x.filas.length})
            </b>
            <b>{eur(x.g === GRUPO_ABONOS || x.g === GRUPO_NULOS || x.g === GRUPO_NO_QUIERE ? x.filas.reduce((t, c) => t + (c.total ?? 0), 0) : sumaPorCobrar(x.filas))}</b>
          </div>
          <table className="w-full border-collapse bg-white text-[12px]">
            <tbody>
              {x.filas.map((c) => (
                <tr key={`${c.vt}-${c.vn}`} className="border-b border-[var(--gw-border-light)]">
                  <td className="px-1.5 py-0.5 font-bold">{c.cliente}</td>
                  <td className="px-1.5 text-[#555]">{c.factura ? `Factura ${c.factura}` : `Albarán ${c.vt}/${c.vn}`}</td>
                  <td className="px-1.5 text-[#555]">
                    {c.ruta ? `Ruta ${/^\d+$/.test(c.ruta) ? Number(c.ruta) : c.ruta}` : ''}
                    {c.repartidor ? ` · ${c.repartidor}` : ''}
                    {c.hora ? ` · ${c.abono ? 'recogido ' : c.nulo ? 'anulado ' : c.no_quiere ? 'intento ' : ''}${c.hora}` : ''}
                  </td>
                  <td className="px-1.5">{c.forma_pago ?? ''}</td>
                  <td className="px-1.5 font-bold text-[#c42b1c]">{c.no_cobro ? `No cobró: ${c.no_cobro}` : c.incidencia ? `Incidencia: ${c.incidencia}` : c.nota ?? ''}</td>
                  <td className="whitespace-nowrap px-1.5 text-right font-bold">{eur(c.abono || c.nulo || c.no_quiere ? c.total : c.pendiente)}</td>
                  <td className="w-[230px] whitespace-nowrap px-1.5 text-right">
                    <button type="button" className="gw-btn mr-1 h-[22px] whitespace-nowrap" title="Ver el albarán o la factura con sus artículos" onClick={() => setVerDoc({ vt: String(c.vt), vn: Number(c.vn) })}>
                      📄 Ver
                    </button>
                    {c.no_quiere && (
                      <span className="inline-flex gap-1">
                        <button type="button" className="gw-btn h-[22px] whitespace-nowrap font-bold" title="Anular la venta: sale del reparto y queda pendiente de validar en almacén" onClick={() => onDecidir(c, true)}>
                          ⊘ Nulo
                        </button>
                        <button type="button" className="gw-btn h-[22px] whitespace-nowrap" title="Que vuelva a salir en el próximo reparto de su ruta" onClick={() => onDecidir(c, false)}>
                          ↻ Volver a repartir
                        </button>
                      </span>
                    )}
                    {(c.abono || c.nulo) && (
                      <button type="button" className="gw-btn h-[22px] whitespace-nowrap font-bold" title="La mercancía ha llegado al almacén y está bien" onClick={() => onValidar(c)}>
                        ✔ Validar
                      </button>
                    )}
                    {c.abono && (
                      <button type="button" className="gw-btn ml-1 h-[22px] whitespace-nowrap" title="No llevaba reparto: sale de la ruta y de las incidencias, y no vuelve a proponerse" onClick={() => onQuitar(c)}>
                        ➖ Quitar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  )
}

function Leyenda({ color, children }: { color: string; children: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className="inline-block h-[10px] w-[10px] rounded-full" style={{ background: color }} />
      {children}
    </span>
  )
}

function Modal({ titulo, onCerrar, children }: { titulo: string; onCerrar: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-[320] flex items-start justify-center bg-black/25 pt-16" onKeyDown={(e) => e.key === 'Escape' && onCerrar()}>
      <GwWindow title={titulo} onClose={onCerrar} className="w-[520px] max-w-[95vw]">
        <div className="flex flex-col gap-2 p-2 text-[13px]">
          {children}
          <div className="text-right">
            <button type="button" className="gw-btn" onClick={onCerrar}>
              Cerrar
            </button>
          </div>
        </div>
      </GwWindow>
    </div>
  )
}

// ------------------------------------------------------------------ Cambiar el repartidor de una ruta (25/11/2026)
// Solo cambia el repartidor del reparto (fn_reparto_cambiar_repartidor): no guarda la ficha entera, así que no pisa nada.
function DialogoRepartidor({ ruta, onCerrar, onHecho }: { ruta: RutaSeg; onCerrar: () => void; onHecho: (txt: string) => void }) {
  const [lista, setLista] = useState<{ codigo: string; nombre: string }[] | null>(null)
  const [quien, setQuien] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  useEffect(() => {
    // Los mismos repartidores que salen en la pantalla de entrada de la app (los de las rutas), sin oficina, caja ni pruebas.
    void supabase.rpc('fn_app_rep_repartidores').then(({ data, error: e }) => (e ? setError(e.message) : setLista((data ?? []) as typeof lista)))
  }, [])
  const nombreRutaTxt = nombreRuta(ruta)
  const guardar = async () => {
    setGuardando(true)
    setError(null)
    const { data, error: e } = await supabase.rpc('fn_reparto_cambiar_repartidor', { p_tienda: ruta.tienda, p_numero: ruta.numero, p_repartidor: quien || null })
    setGuardando(false)
    if (e) return setError(e.message)
    const d = data as { nombre: string | null; otras_rutas_abiertas: number }
    onHecho(
      d.nombre
        ? `${nombreRutaTxt}: ahora la lleva ${d.nombre}.${d.otras_rutas_abiertas ? ` Ojo: ${d.nombre} ya tiene otra ruta abierta ese día.` : ''}`
        : `${nombreRutaTxt}: queda sin repartidor, lo elige quien la coja en la app.`,
    )
  }
  const candidatos = (lista ?? []).filter((r) => !['OFI', 'PAG', 'PED', '11', '999', 'Z01', 'Z02'].includes(r.codigo))
  return (
    <Modal titulo={`Repartidor de la ${nombreRutaTxt}`} onCerrar={onCerrar}>
      <div>
        Ahora: <b>{ruta.repartidor_nombre ?? 'sin repartidor'}</b>. Solo cambia el repartidor: los pedidos no se tocan.
      </div>
      <select className="gw-input" value={quien} onChange={(e) => setQuien(e.target.value)} autoFocus>
        <option value="">Sin repartidor (lo elige él en la app)</option>
        {candidatos.map((r) => (
          <option key={r.codigo} value={r.codigo}>
            {r.nombre}
          </option>
        ))}
      </select>
      <button type="button" className="gw-btn self-start font-bold" disabled={guardando || !lista} onClick={() => void guardar()}>
        Guardar
      </button>
      {error && <div className="font-bold text-[#b00020]">{error}</div>}
    </Modal>
  )
}

// ------------------------------------------------------------------ Pantalla de la TV
function DialogoTv({ onCerrar }: { onCerrar: () => void }) {
  const [enlace, setEnlace] = useState<string | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [codigoTv, setCodigoTv] = useState('')
  const vincular = async () => {
    const { error } = await supabase.rpc('fn_reparto_tv_vincular', { p_codigo: codigoTv })
    if (error) return setMsg(error.message)
    setCodigoTv('')
    setMsg('TV vinculada: en unos segundos empieza a verse. Si ya había otra TV vinculada, esa deja de verse.')
  }
  const generar = async () => {
    if (!confirm('Se crea un enlace nuevo y el anterior deja de funcionar (habrá que abrir el nuevo en la TV). ¿Seguir?')) return
    const { data, error } = await supabase.rpc('fn_reparto_tv_generar')
    if (error) return setMsg(error.message)
    const url = `${location.origin}${import.meta.env.BASE_URL}reparto-tv?k=${data as string}`
    setEnlace(url)
    setQr(await QRCode.toDataURL(url, { margin: 1, width: 220 }))
  }
  return (
    <Modal titulo="Pantalla de la TV" onCerrar={onCerrar}>
      <div className="border border-[var(--gw-border)] bg-white p-2">
        <div className="font-bold">Vincular la TV con un código (lo más fácil)</div>
        <div>
          1) En el navegador de la TV escribe la dirección corta <b>{`${location.host}/tv`}</b>. 2) La TV enseña un código de 8 letras/números. 3) Escríbelo aquí y pulsa
          «Vincular TV». No hace falta correo ni escribir el enlace largo. Es una pantalla simple (rutas, progreso y totales, sin mapa) que funciona hasta en TVs viejas.
        </div>
        <div className="mt-1 flex gap-1">
          <input
            className="gw-input h-[28px] w-[170px] font-mono text-[16px] uppercase"
            maxLength={8}
            placeholder="CÓDIGO DE LA TV"
            value={codigoTv}
            onChange={(e) => setCodigoTv(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && codigoTv.trim().length === 8 && void vincular()}
          />
          <button type="button" className="gw-btn font-bold" disabled={codigoTv.trim().length !== 8} onClick={() => void vincular()}>
            Vincular TV
          </button>
        </div>
      </div>
      <div>
        La TV no usa el ERP: crea el enlace, cópialo o mándalo por correo, y ábrelo en el navegador de la TV en pantalla completa (o escanea el
        código con el móvil). Solo se crea desde aquí: los repartidores no tienen acceso. Allí se ven las rutas, el mapa, el ranking y los totales, y se alternan solos. El enlace solo se enseña una vez: guárdalo
        en la TV. Si se pierde, crea otro y el anterior deja de valer.
      </div>
      {!enlace ? (
        <button type="button" className="gw-btn self-start font-bold" onClick={() => void generar()}>
          Crear enlace para la TV
        </button>
      ) : (
        <div className="flex items-center gap-3">
          {qr && <img src={qr} alt="Código QR del enlace" className="h-[150px] w-[150px]" />}
          <div className="min-w-0 flex-1">
            <div className="break-all border border-[var(--gw-border)] bg-white p-1 text-[12px]">{enlace}</div>
            <div className="mt-1 flex gap-1">
              <button type="button" className="gw-btn" onClick={() => void navigator.clipboard.writeText(enlace).then(() => setMsg('Enlace copiado.'))}>
                Copiar enlace
              </button>
              <a
                className="gw-btn"
                href={`mailto:?subject=${encodeURIComponent('Pantalla de repartos (TV)')}&body=${encodeURIComponent(`Ábrelo en el navegador de la TV y ponlo en pantalla completa:\n\n${enlace}\n\nNo lo reenvíes: quien lo tenga ve los repartos de hoy.`)}`}
              >
                ✉ Enviar por correo
              </a>
            </div>
          </div>
        </div>
      )}
      {msg && <div className="font-bold text-[#127a12]">{msg}</div>}
    </Modal>
  )
}

// ------------------------------------------------------------------ PIN de la app de reparto
function DialogoPines({ onCerrar }: { onCerrar: () => void }) {
  const [lista, setLista] = useState<{ codigo: string; nombre: string; con_pin: boolean; puede_cambiar_ruta: boolean; min_cifras?: number; bloqueos?: number }[] | null>(null)
  const [quien, setQuien] = useState('')
  const [pin, setPin] = useState('')
  const [cambiar, setCambiar] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const cargar = useCallback(() => {
    void supabase.rpc('fn_repartidores_app').then(({ data, error }) => (error ? setMsg(error.message) : setLista((data ?? []) as typeof lista)))
  }, [])
  useEffect(cargar, [cargar])
  const elegido = lista?.find((x) => x.codigo === quien)
  const minimo = elegido?.min_cifras ?? 4
  const guardar = async () => {
    const { error } = await supabase.rpc('fn_repartidor_pin_poner', { p_repartidor: quien, p_pin: pin, p_puede_cambiar_ruta: cambiar })
    if (error) return setMsg(error.message)
    setMsg('PIN guardado. Si tenía la app abierta, tendrá que volver a entrar.')
    setPin('')
    cargar()
  }
  return (
    <Modal titulo="PIN de la app de reparto" onCerrar={onCerrar}>
      <div>
        Los repartidores entran en <b>{`${location.origin}${import.meta.env.BASE_URL}repartidor`}</b> con su nombre y este PIN de 4 a 8 cifras (oficina y Caja, 6 como mínimo; o directamente
        desde Fichaje con «🚚 Mi reparto»).
      </div>
      <select
        className="gw-input"
        value={quien}
        onChange={(e) => {
          setQuien(e.target.value)
          setCambiar(lista?.find((x) => x.codigo === e.target.value)?.puede_cambiar_ruta ?? false)
        }}
      >
        <option value="">Elige repartidor…</option>
        {lista?.map((r) => (
          <option key={r.codigo} value={r.codigo}>
            {r.nombre} {r.con_pin ? '· tiene PIN' : ''} {r.bloqueos ? '· ⛔ intentos fallidos' : ''}
          </option>
        ))}
      </select>
      <input
        className="gw-input w-[160px]"
        value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
        inputMode="numeric"
        placeholder={`PIN nuevo (${minimo} a 8 cifras)`}
      />
      <label className="flex items-center gap-1">
        <input type="checkbox" checked={cambiar} onChange={(e) => setCambiar(e.target.checked)} /> Puede cambiar pedidos de ruta él mismo (queda anotado)
      </label>
      <button type="button" className="gw-btn self-start font-bold" disabled={!quien || pin.length < minimo || pin.length % 2 === 1} onClick={() => void guardar()}>
        Guardar PIN
      </button>
      {!!elegido?.bloqueos && (
        <div className="font-bold text-[#b00020]">
          Esta semana se ha bloqueado {elegido.bloqueos === 1 ? 'una vez' : `${elegido.bloqueos} veces`} por PIN equivocado. Si no ha sido esta persona, ponle un PIN nuevo.
        </div>
      )}
      {msg && <div className="font-bold text-[#127a12]">{msg}</div>}
    </Modal>
  )
}

/** Ventas que lleva el comercial: salen cuando la oficina las valida (o al entregarse en GeminisWin; las de contado, cobradas). */
function CuadroComerciales({ ventas, onValidar }: { ventas: VentaComercial[] | null; onValidar: (v: VentaComercial) => Promise<string | null> }) {
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [verDoc, setVerDoc] = useState<VentaComercial | null>(null)
  const validar = async (v: VentaComercial) => {
    if (!confirm(`¿Validar que ${v.comercial ?? 'el comercial'} ha entregado la mercancía de ${v.cliente}?\n\nSale de esta lista.`)) return
    setOcupado(`${v.vt}/${v.vn}`)
    setError(await onValidar(v))
    setOcupado(null)
  }
  if (!ventas) return <div className="border border-[var(--gw-border)] bg-white px-2 py-1">Cargando…</div>
  const pendiente = ventas.reduce((t, v) => t + Number(v.pendiente ?? 0), 0)
  return (
    <div className="border border-[var(--gw-border)] bg-white">
      <div className="flex flex-wrap items-baseline gap-2 border-b border-[var(--gw-border-light)] px-2 py-1">
        <b className="text-[#1d3a8a]">VENTAS DE COMERCIALES (ruta 12)</b>
        <span className="text-[#555]">
          {ventas.length} venta(s) · pendiente {eur(pendiente)} · No van en ningún reparto: las lleva el comercial. Cuando ha entregado la mercancía, la oficina pulsa «Validar» y sale de aquí.
        </span>
      </div>
      {error && <div className="px-2 py-0.5 font-bold text-[#b00020]">{error}</div>}
      {!ventas.length ? (
        <div className="px-2 py-1 text-[#555]">Ninguna pendiente.</div>
      ) : (
        <table className="w-full text-[12px]">
          <thead className="bg-[var(--gw-face)] text-left">
            <tr>
              <th className="px-2 py-0.5">Fecha</th>
              <th className="px-2 py-0.5">Documento</th>
              <th className="px-2 py-0.5">Comercial</th>
              <th className="px-2 py-0.5">Cliente</th>
              <th className="px-2 py-0.5">Población</th>
              <th className="px-2 py-0.5">Forma de pago</th>
              <th className="px-2 py-0.5 text-right">Importe</th>
              <th className="px-2 py-0.5 text-right">Pendiente</th>
              <th className="px-2 py-0.5">Estado</th>
              <th className="px-2 py-0.5" />
            </tr>
          </thead>
          <tbody>
            {ventas.map((v) => (
              <tr key={`${v.vt}/${v.vn}`} className="border-t border-[var(--gw-border-light)]">
                <td className="whitespace-nowrap px-2 py-0.5">
                  {v.fecha.split('-').reverse().slice(0, 2).join('/')}
                  <span className={v.dias > 7 ? 'ml-1 font-bold text-[#c42b1c]' : 'ml-1 text-[#777]'}>({v.dias} d)</span>
                </td>
                <td className="whitespace-nowrap px-2 py-0.5">{v.factura ? `Fra. ${v.factura}` : `Alb. ${v.vt}/${v.vn}`}</td>
                <td className="whitespace-nowrap px-2 py-0.5 font-bold">{v.comercial ?? '—'}</td>
                <td className="px-2 py-0.5">{v.cliente}</td>
                <td className="px-2 py-0.5">{v.poblacion}</td>
                <td className="px-2 py-0.5">{v.forma_pago}</td>
                <td className="px-2 py-0.5 text-right">{eur(v.total)}</td>
                <td className="px-2 py-0.5 text-right">{Number(v.pendiente ?? 0) > 0.005 ? eur(v.pendiente) : ''}</td>
                <td className="px-2 py-0.5">{v.entregada ? 'Entregada, sin cobrar' : 'Por entregar'}</td>
                <td className="whitespace-nowrap px-2 py-0.5 text-right">
                  <button type="button" className="gw-btn mr-1 h-[22px]" title="Ver el albarán o la factura con sus artículos" onClick={() => setVerDoc(v)}>
                    📄 Ver
                  </button>
                  <button type="button" className="gw-btn h-[22px] font-bold" disabled={ocupado === `${v.vt}/${v.vn}`} onClick={() => void validar(v)}>
                    {ocupado === `${v.vt}/${v.vn}` ? 'Validando…' : '✓ Validar'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {verDoc && <VentaGeminisDialog oficina={verDoc.vt} numero={verDoc.vn} onClose={() => setVerDoc(null)} />}
    </div>
  )
}
