// Comprobación de una propuesta, factura o albarán de proveedor contra su pedido (lo que falta, cambia o sobra) y la
// decisión de cada diferencia. La usan «Correo de proveedores» (facturas y albaranes) y «Propuestas de proveedor» (las
// propuestas que coge E-milio del correo: ahí se acepta el pedido o se reclama, Rober 10/12/2026).

import { Check, Download } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { recalcularTotalesPedido } from '../pedidos/totales'
import { descargarExcelDePedido, type PedidoExcelGw } from '../../../lib/excelGeminiswin'

export type Decision = 'reclamar' | 'aceptar' | 'excluir'

export interface LineaDif {
  n: number
  articulo: string | null
  referencia: string | null
  descripcion: string
  pedido: number
  servido?: number
  precio_pedido?: number
  precio_documento?: number
  precio_bruto_documento?: number
  descuento_documento?: number
}
export interface Comprobacion {
  /** Unidad distinta (Rober, 19/12/2026): el proveedor cuenta en otra unidad (bloc suelto y pack de 6, funda y caja de 100).
   *  Siempre se avisa. factor = cuántas unidades nuestras es una del documento; null = no se ha podido deducir. */
  unidad?: { n: number; referencia: string | null; descripcion: string; pedido: number; precio_pedido: number | null; cantidad_documento: number; precio_documento: number | null; factor: number | null; equivale: number | null }[]
  faltan: LineaDif[]
  menos: LineaDif[]
  mas: LineaDif[]
  precio: LineaDif[]
  ajustes?: { n: number; precio_pedido: number; precio_documento: number; precio_bruto_documento?: number; descuento_documento?: number }[]
  dto_lineas?: Record<string, [number, number]>
  anadidos: {
    descripcion: string
    cantidad: number | null
    referencia: string | null
    precio?: number | null
    descuento?: number
    importe?: number | null
  }[]
  lineas_pedido: number
  lineas_documento: number
  /** inicial = propuesta contra el pedido Pendiente; final = albarán/factura contra el Confirmado (Rober, 15/12/2026). */
  momento?: 'inicial' | 'final'
  total_documento?: number | null
  total_pedido?: number | null
  diferencia_total?: number | null
  /** Documento final cuyo total cuadra al céntimo: está bien y no se miran las líneas (Rober, 16/12/2026). */
  cuadra_total?: boolean
  total_de?: 'pedido' | 'propuesta'
}


/** Pasa al pedido del ERP las pequeñas variaciones de precio (dentro del margen) y recalcula sus totales. Devuelve el error o null. */
export async function aplicarAjustesAlPedido(d: { id: number; pedido_origen: string | null; pedido_tienda: string | null; pedido_numero: number | null; comprobacion: Comprobacion | null }): Promise<string | null> {
  if (d.pedido_origen !== 'ERP' || d.pedido_numero == null || !d.comprobacion?.ajustes?.length) return null
  const tienda = d.pedido_tienda ?? ''
  const { data: cab, error: e0 } = await supabase.from('pedido_proveedor').select('estado').eq('tienda_terminal_codigo', tienda).eq('numero', d.pedido_numero).maybeSingle()
  if (e0 || !cab) return e0?.message ?? 'No encuentro el pedido del ERP.'
  if (!['pendiente', 'confirmado'].includes(String(cab.estado))) return `El pedido está «${cab.estado}»: ya no se cambian sus precios.`
  const { data: ls, error: e1 } = await supabase.from('pedido_proveedor_linea').select('linea').eq('tienda_terminal_codigo', tienda).eq('numero', d.pedido_numero).order('linea')
  if (e1) return e1.message
  const lineas = (ls ?? []).map((l) => Number(l.linea))
  for (const a of d.comprobacion.ajustes) {
    const linea = lineas[a.n - 1]
    if (linea == null) continue
    const { error: e2 } = await supabase
      .from('pedido_proveedor_linea')
      .update({ precio_compra: a.precio_bruto_documento ?? a.precio_documento, descuento_pct: a.precio_bruto_documento != null ? (a.descuento_documento ?? 0) : 0 })
      .eq('tienda_terminal_codigo', tienda)
      .eq('numero', d.pedido_numero)
      .eq('linea', linea)
    if (e2) return e2.message
  }
  try {
    await recalcularTotalesPedido(tienda, d.pedido_numero)
  } catch (e) {
    return e instanceof Error ? e.message : 'No se han podido recalcular los totales del pedido.'
  }
  await supabase.rpc('fn_correo_ajustes_aplicados', { p_id: d.id })
  return null
}

/** La última comprobación de la factura o albarán contra su pedido: lo que falta, cambia o sobra. En cada diferencia
 *  se elige qué hacer (reclamar, aceptar lo del proveedor o excluir la línea) y se exporta el pedido para GeminisWin. */
export function DetalleComprobacion({
  c,
  diferencias,
  tipo,
  decisiones,
  onDecidir,
  onDecidirVarias,
  onExportar,
  onAplicar,
  aplicados,
  onAceptar,
  aceptando,
  onPasar,
  pasada,
  aceptada,
  onGemma,
  nuevas,
}: {
  c: Comprobacion
  diferencias: number
  tipo: string
  decisiones: Record<string, Decision>
  onDecidir: (clave: string, valor: Decision | '') => void
  /** Decide varias líneas de una vez (botón «Aceptar todos los precios»). */
  onDecidirVarias?: (claves: string[], valor: Decision) => void
  onExportar?: () => void
  onAplicar?: () => void
  aplicados?: string | null
  onAceptar?: () => void
  aceptando?: boolean
  /** Paso 1 del circuito (Rober, 19/12/2026): pasa precios y cantidades de la propuesta al pedido del ERP. */
  onPasar?: () => void
  /** Cuándo se pasaron (texto ya formateado): el paso 1 está hecho. */
  pasada?: string | null
  aceptada?: string | null
  onGemma?: () => void
  /** Si esta propuesta sustituye a otra anterior: las claves («precio:12») de las diferencias que NO estaban igual en la anterior. */
  nuevas?: Set<string>
}) {
  const doc = tipo === 'albaran' ? 'el albarán' : tipo === 'propuesta' ? 'la propuesta' : 'la factura'
  const eur2 = (v: number) => v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
  const momento = c.momento && (
    <span className={`mr-1 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase ${c.momento === 'final' ? 'bg-[#1d3a8a] text-white' : 'bg-[#e6ecfb] text-[#1d3a8a]'}`}>
      Comparación {c.momento}
    </span>
  )
  const totales =
    c.total_documento != null ? (
      <div className="mt-1 text-[12px] font-semibold">
        Total sin impuestos de {doc}: {eur2(c.total_documento)}
        {c.total_pedido != null && <> · {c.total_de === 'propuesta' ? 'de la propuesta' : 'del pedido'}: {eur2(c.total_pedido)}</>}
        {c.diferencia_total != null && Math.abs(c.diferencia_total) >= 0.01 && <> · <span className="text-[#b3261e]">diferencia {c.diferencia_total > 0 ? '+' : ''}{eur2(c.diferencia_total)}</span></>}
      </div>
    ) : null
  const exportar = onExportar && (
    <button
      type="button"
      onClick={onExportar}
      className="mt-1 flex h-8 items-center gap-1 self-start rounded-full bg-[#1A5C1A] px-3 text-[13px] font-semibold text-white hover:bg-[#144a14]"
      title="Descarga el pedido en la plantilla de Excel de GeminisWin, con lo que has decidido en cada línea"
    >
      <Download size={14} /> Exportar a Excel (GeminisWin)
    </button>
  )
  // Propuesta de un pedido del ERP: «Aceptar el pedido» pasa las decisiones al pedido y manda el Excel a Gemma.
  const aceptar = (onAceptar || aceptada || onPasar || pasada) && (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      {onPasar && !pasada && (
        <button
          type="button"
          onClick={onPasar}
          disabled={aceptando}
          className="flex h-9 items-center gap-1 rounded-full border-2 border-[#1d3a8a] px-3 text-[13px] font-semibold text-[#1d3a8a] hover:bg-[#e6ecfb] disabled:opacity-50"
          title="Cambia en el pedido del ERP las cantidades y los precios por los de la propuesta, en las líneas que has aceptado, y recalcula sus totales"
        >
          1 · Pasar precios y cantidades al pedido del ERP
        </button>
      )}
      {pasada && <span className="text-[13px] font-semibold text-[#185a18]">✓ Precios y cantidades pasados al pedido del ERP el {pasada}.</span>}
      {onAceptar && (
        <button
          type="button"
          onClick={onAceptar}
          disabled={aceptando}
          className="flex h-9 items-center gap-1 rounded-full bg-[#1A5C1A] px-3 text-[13px] font-semibold text-white hover:bg-[#144a14] disabled:opacity-50"
          title="Abre el correo para aceptarle la propuesta al proveedor y, una vez enviado, te pregunta si mandas el pedido a Gemma"
        >
          <Check size={14} /> {aceptando ? 'Aceptando…' : '2 · Aceptar la propuesta al proveedor y mandar a Gemma'}
        </button>
      )}
      {aceptada && (
        <>
          <span className="text-[13px] font-semibold text-[#185a18]">✓ Pedido aceptado el {aceptada}. Su Excel está en la cola de Gemma.</span>
          {onGemma && (
            <button type="button" onClick={onGemma} className="h-8 rounded-full border border-[#1d3a8a] px-3 text-[13px] font-semibold text-[#1d3a8a] hover:bg-[#e6ecfb]"
              title="Vuelve a preparar el Excel del pedido tal como está ahora y lo deja en la cola de Gemma (sustituye al anterior si aún no se ha subido)">
              Volver a mandar a Gemma
            </button>
          )}
        </>
      )}
    </div>
  )
  const num = (v: number | null | undefined, dec = 2) => (v ?? 0).toLocaleString('de-DE', { maximumFractionDigits: dec })
  // Rober, 22/12/2026: «¿todo ese escrito para esto?». Si lo del proveedor equivale justo a lo pedido (misma cantidad en
  // nuestra unidad), no hay nada que comprobar: se queda en una línea plegada. El aviso grande, solo para las que no cuadran.
  const uIguales = (c.unidad ?? []).filter((u) => !!u.factor && Math.abs((u.equivale ?? 0) - u.pedido) < 0.005)
  const uDudosas = (c.unidad ?? []).filter((u) => !uIguales.includes(u))
  const unidades = c.unidad?.length ? (
    <>
    {uIguales.length > 0 && (
      <details className="mt-1 text-[12px] text-[#6b6f7a]">
        <summary className="cursor-pointer">
          {uIguales.length === 1 ? 'Un artículo viene contado' : `${uIguales.length} artículos vienen contados`} en otra unidad (suelta o por envase), pero es la misma cantidad: nada que hacer.
        </summary>
        <ul className="list-disc pl-5">
          {uIguales.map((u) => (
            <li key={`ui${u.n}`}>{u.descripcion}{u.referencia ? ` (ref. ${u.referencia})` : ''}: pediste {num(u.pedido)} y {doc} pone {num(u.cantidad_documento)}.</li>
          ))}
        </ul>
      </details>
    )}
    {uDudosas.length > 0 && (
    <div role="alert" className="mt-1 rounded-lg border-2 border-[#b45309] bg-[#fff4e5] px-3 py-2 text-[13px] text-[#7c2d12]">
      <div className="font-bold">⚠ Unidad distinta en {uDudosas.length} {uDudosas.length === 1 ? 'artículo' : 'artículos'}: el proveedor no cuenta igual que nosotros. Compruébalo antes de aceptar.</div>
      <ul className="mt-1 list-none pl-0">
        {uDudosas.map((u) => {
          const envase = u.factor ? (u.factor < 1 ? Math.round(1 / u.factor) : Math.round(u.factor)) : null
          return (
            <li key={`u${u.n}`} className="py-0.5">
              <b>{u.descripcion}{u.referencia ? ` (ref. ${u.referencia})` : ''}</b>: pediste {num(u.pedido)} a {num(u.precio_pedido, 4)} € y {doc} pone {num(u.cantidad_documento)} a {num(u.precio_documento, 4)} €.{' '}
              {u.factor && envase
                ? u.factor < 1
                  ? `Parece que el proveedor cuenta por unidad suelta y nosotros por envase de ${num(envase)}: lo suyo equivale a ${num(u.equivale)} de los nuestros.`
                  : `Parece que el proveedor cuenta por envase de ${num(envase)} y nosotros por unidad: lo suyo equivale a ${num(u.equivale)} de los nuestros.`
                : 'El precio es muy distinto y no cuadra con ningún envase: mira si es otra unidad antes de darlo por cambio de precio.'}
            </li>
          )
        })}
      </ul>
    </div>
    )}
    </>
  ) : null
  if (!diferencias)
    return (
      <div className="flex flex-col">
        <div className="mt-1 text-[13px] font-semibold text-[#185a18]">
          {momento}
          {c.cuadra_total
            ? `✓ El importe total cuadra al céntimo con ${c.total_de === 'propuesta' ? 'la propuesta' : 'el pedido'}.`
            : `✓ Cuadra con el pedido: las ${c.lineas_pedido} líneas vienen completas en ${doc}.`}
        </div>
        {unidades}
        {totales}
        {exportar}
        {aceptar}
      </div>
    )
  const art = (l: LineaDif) => `${l.descripcion}${l.referencia ? ` (ref. ${l.referencia})` : ''}`
  const pr = (v: number | undefined) =>
    (v ?? 0).toLocaleString('de-DE', {
      minimumFractionDigits: 3,
      maximumFractionDigits: 3,
    })
  const n = (v: number | undefined) => (v ?? 0).toLocaleString('de-DE', { maximumFractionDigits: 2 })
  const elegir = (t: string, l: { n: number }) => {
    const clave = `${t}:${l.n}`
    return (
      <select
        value={decisiones[clave] ?? ''}
        onChange={(e) => onDecidir(clave, e.target.value as Decision | '')}
        className="ml-2 h-7 rounded-md border border-[#d5b0ab] bg-white px-1.5 text-[12px] font-semibold text-[#3b4660]"
        aria-label="Qué hacer con esta línea"
      >
        <option value="">Sin decidir</option>
        <option value="reclamar">A. Reclamar al proveedor</option>
        <option value="aceptar">B. Aceptar propuesta</option>
        <option value="excluir">C. Excluir línea</option>
      </select>
    )
  }
  const nueva = (t: string, l: { n: number }) =>
    nuevas?.has(`${t}:${l.n}`) ? <span className="mr-1 rounded bg-[#b3261e] px-1.5 py-0.5 text-[11px] font-bold text-white">NUEVA</span> : null
  const nAjustes = c.ajustes?.length ?? 0
  // Lo que de verdad pide una decisión (Rober, 22/12/2026: arriba solo eso; lo demás, plegado).
  const claves = [
    ...c.faltan.map((l) => `faltan:${l.n}`), ...c.menos.map((l) => `menos:${l.n}`), ...c.mas.map((l) => `mas:${l.n}`),
    ...c.precio.map((l) => `precio:${l.n}`), ...(c.anadidos ?? []).map((_, i) => `anadido:${i + 1}`),
  ]
  // Lo reclamado sigue pendiente hasta que el proveedor lo arregle; lo aceptado o excluido ya no se vuelve a preguntar.
  const hecha = (k: string) => decisiones[k] === 'aceptar' || decisiones[k] === 'excluir'
  const hechasN = claves.filter(hecha).length
  const porDecidir = claves.length - hechasN
  // Lo ya decidido (también lo heredado de la propuesta anterior) va aparte y plegado: arriba solo lo que falta por decidir (Rober, 22/12/2026).
  const lista = (hechas: boolean) => {
    const toca = (t: string, num: number) => hecha(`${t}:${num}`) === hechas
    return (
        <ul className="mt-1 list-none pl-0">
          {c.faltan.filter((l) => toca('faltan', l.n)).map((l) => (
            <li key={`f${l.n}`} className="py-0.5">
              {nueva('faltan', l)}<b>Falta:</b> {art(l)}, pedidas {n(l.pedido)}
              {elegir('faltan', l)}
            </li>
          ))}
          {c.menos.filter((l) => toca('menos', l.n)).map((l) => (
            <li key={`m${l.n}`} className="py-0.5">
              {nueva('menos', l)}<b>Menos:</b> {art(l)}, pedidas {n(l.pedido)} y vienen {n(l.servido)}
              {elegir('menos', l)}
            </li>
          ))}
          {c.mas.filter((l) => toca('mas', l.n)).map((l) => (
            <li key={`x${l.n}`} className="py-0.5">
              {nueva('mas', l)}<b>Más:</b> {art(l)}, pedidas {n(l.pedido)} y vienen {n(l.servido)}
              {elegir('mas', l)}
            </li>
          ))}
          {/* Subida de tarifa: muchas líneas de precio que se aceptan todas (Rober, 16/12/2026). */}
          {!hechas && onDecidirVarias && c.precio.length > 1 && (() => {
            const quedan = c.precio.map((l) => `precio:${l.n}`).filter((k) => decisiones[k] !== 'aceptar')
            return quedan.length ? (
              <li className="py-1">
                <button
                  type="button"
                  onClick={() => onDecidirVarias(quedan, 'aceptar')}
                  className="h-8 rounded-full border border-[#1d3a8a] bg-white px-3 text-[13px] font-semibold text-[#1d3a8a] hover:bg-[#e6ecfb]"
                  title="Pone «B. Aceptar propuesta» en todas las líneas de precio. Luego puedes cambiar las que quieras una a una."
                >
                  Aceptar todos los precios ({quedan.length})
                </button>
              </li>
            ) : null
          })()}
          {c.precio.filter((l) => toca('precio', l.n)).map((l) => (
            <li key={`p${l.n}`} className="py-0.5">
              {nueva('precio', l)}<b>Precio:</b> {art(l)}, en el pedido {pr(l.precio_pedido)} € y en {doc} {pr(l.precio_documento)} €{(l.descuento_documento ?? 0) > 0 ? ` (dto. ${n(l.descuento_documento)} %)` : ''}{' '}
              {(l.precio_documento ?? 0) < (l.precio_pedido ?? 0) ? '(más barato)' : '(más caro)'}
              {elegir('precio', l)}
            </li>
          ))}
          {c.anadidos.map((l, i) => (
            <li key={`a${i}`} className={toca('anadido', i + 1) ? 'py-0.5' : 'hidden'}>
              <b>No estaba en el pedido:</b> {l.descripcion}
              {l.referencia ? ` (ref. ${l.referencia})` : ''}
              {l.cantidad != null ? `, ${n(l.cantidad)} uds.` : ''}
              {l.precio != null ? ` a ${pr(l.precio)} €${(l.descuento ?? 0) > 0 ? ` (dto. ${n(l.descuento)} %)` : ''}` : ''}
              {onExportar ? (
                l.precio != null && l.cantidad != null ? (
                  elegir('anadido', { n: i + 1 })
                ) : (
                  <span className="text-[12px]"> (sin precio leído: no puede entrar en el Excel; añádela a mano)</span>
                )
              ) : (
                <span className="text-[12px]"> (no entra en el pedido; añádela a mano)</span>
              )}
            </li>
          ))}
        </ul>
    )
  }
  return (
    <>
    {unidades}
    <details className="mt-1 rounded-lg border border-[#f3b4ad] bg-[#fdeceb] px-3 py-1.5 text-[13px] text-[#8a1c12]" open={porDecidir > 0 && porDecidir <= 6}>
      <summary className="cursor-pointer font-bold">
        {momento}
        {porDecidir > 0
          ? `⚠ ${porDecidir} ${porDecidir === 1 ? 'cosa' : 'cosas'} por decidir`
          : 'Nada nuevo que decidir'}
        {hechasN ? ` · ${hechasN} ya decididas` : ''}
        {nuevas ? ` · ${nuevas.size} ${nuevas.size === 1 ? 'nueva' : 'nuevas'} respecto a la anterior` : ''}
      </summary>
      {lista(false)}
      {hechasN > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-[12px] font-semibold">✓ {hechasN} ya {hechasN === 1 ? 'decidida' : 'decididas'} (ver o cambiar)</summary>
          {lista(true)}
        </details>
      )}
      {totales}
      <p className="mt-1 text-[12px] text-[#6b3a35]">
        {nAjustes > 0 && (
          <>
            {nAjustes} {nAjustes === 1 ? 'precio cambia' : 'precios cambian'} unos céntimos (dentro del margen): nada que decidir.{' '}
          </>
        )}
      {nAjustes > 0 && onAplicar && (
        <button
          type="button"
          onClick={onAplicar}
          className="mt-1 mr-2 flex h-8 items-center gap-1 self-start rounded-full border border-[#1d3a8a] px-3 text-[13px] font-semibold text-[#1d3a8a] hover:bg-[#e6ecfb]"
          title="Cambia en el pedido del ERP el precio de esas líneas por el de la propuesta y recalcula sus totales"
        >
          Pasar los precios nuevos al pedido del ERP
        </button>
      )}
      {nAjustes > 0 && aplicados && <p className="mt-1 text-[12px] font-semibold text-[#185a18]">✓ Precios nuevos ya pasados al pedido del ERP.</p>}
      </p>
      {porDecidir > 0 && (
        <details className="text-[12px] text-[#6b3a35]">
          <summary className="cursor-pointer">Qué hace cada opción</summary>
          En el Excel: <b>Sin decidir</b> y <b>Reclamar</b> dejan la línea como se pidió; <b>Aceptar</b> usa la cantidad o el precio del documento
          (si falta, la línea sale); <b>Excluir</b> la quita{tipo !== 'propuesta' && <>, salvo si llega menos: ahí se queda con lo servido</>}.
          {onAceptar && <> Las líneas que dejes sin decidir se quedan como las pediste.</>}
        </details>
      )}
      {exportar}
      {aceptar}
    </details>
    </>
  )
}

/** Excel de importación de GeminisWin con el pedido tal como queda tras las decisiones de cada diferencia. */
export async function excelGwConDecisiones(d: {
pedido_origen: string | null
pedido_tienda: string | null
pedido_numero: number | null
comprobacion: Comprobacion | null
decisiones: Record<string, Decision> | null
tipo?: string
}): Promise<string | null> {
  if (d.pedido_numero == null || !d.pedido_origen || !d.comprobacion) return 'Este documento no tiene pedido.'
  const { data, error: e } = await supabase.rpc('fn_correo_pedido_excel_gw', {
    p_origen: d.pedido_origen,
    p_tienda: d.pedido_tienda ?? '',
    p_numero: d.pedido_numero,
  })
  if (e) return e.message
  type PedidoN = PedidoExcelGw & { lineas: (PedidoExcelGw['lineas'][number] & { n: number })[] }
  let ped = data as PedidoN | null
  // Altas nuevas de un pedido de GeminisWin (código 2) sin descripción propuesta: se piden a la IA y se vuelve a leer.
  if (d.pedido_origen === 'GW' && ped?.lineas?.some((l) => l.nuevo && l.sin_propuesta)) {
    await supabase.functions.invoke('expositor-imagen-ia', { body: { modo: 'descripciones_gw', tienda: d.pedido_tienda ?? '', numero: d.pedido_numero } })
    const { data: otra } = await supabase.rpc('fn_correo_pedido_excel_gw', { p_origen: d.pedido_origen, p_tienda: d.pedido_tienda ?? '', p_numero: d.pedido_numero })
    ped = (otra as PedidoN | null) ?? ped
  }
  if (!ped?.lineas?.length) return 'No encuentro las líneas del pedido.'
  const c = d.comprobacion
  // Albarán o factura: «excluir» en un «llega menos» deja la línea con lo servido (Rober, 28/12/2026).
  const dec: Record<string, Decision> = { ...(d.decisiones ?? {}) }
  if (d.tipo === 'albaran' || d.tipo === 'factura') for (const k of Object.keys(dec)) if (k.startsWith('menos:') && dec[k] === 'excluir') dec[k] = 'aceptar'
  const lineas: PedidoExcelGw['lineas'] = []
  for (const l of ped.lineas) {
    const de = (t: string) => dec[`${t}:${l.n}`]
    const tipos = ['faltan', 'menos', 'mas', 'precio']
    if (tipos.some((t) => de(t) === 'excluir')) continue
    let unidades = Number(l.unidades) || 0
    let precio = Number(l.precio) || 0
    let descuento = Number(l.descuento) || 0
    // El descuento que trae el documento va siempre al Excel (el precio de la copia de GeminisWin es el de tarifa).
    const dl = c.dto_lineas?.[String(l.n)]
    if (dl) descuento = dl[1]
    let fuera = false
    if (de('faltan') === 'aceptar') fuera = true
    const m = c.menos.find((x) => x.n === l.n) ?? c.mas.find((x) => x.n === l.n)
    const tm = c.menos.some((x) => x.n === l.n) ? 'menos' : 'mas'
    if (m && de(tm) === 'aceptar' && m.servido != null) unidades = m.servido
    const p = c.precio.find((x) => x.n === l.n)
    if (p && de('precio') === 'aceptar' && p.precio_documento != null) {
      precio = p.precio_bruto_documento ?? p.precio_documento
      descuento = p.precio_bruto_documento != null ? (p.descuento_documento ?? 0) : 0
    }
    // Variación pequeña (no es incidencia): el Excel sale con el precio del documento.
    const aj = c.ajustes?.find((x) => x.n === l.n)
    if (aj && !p) {
      precio = aj.precio_bruto_documento ?? aj.precio_documento
      descuento = aj.precio_bruto_documento != null ? (aj.descuento_documento ?? 0) : 0
    }
    if (fuera || unidades <= 0) continue
    const ud = l.uds_caja ?? 0
    const cajas = ud > 1 && unidades % ud === 0 ? unidades / ud : null
    lineas.push({
      ...l,
      unidades,
      precio,
      descuento,
      cajas,
      uds_caja: cajas == null ? null : ud,
      importe: Math.round(unidades * precio * (1 - descuento / 100) * 100) / 100,
    })
  }
  // Lo que el proveedor añade y se acepta también entra (Rober, 16/12/2026): con nuestro artículo si casa por la referencia.
  for (const [i, a] of (c.anadidos ?? []).entries()) {
    if (dec[`anadido:${i + 1}`] !== 'aceptar' || a.precio == null || !a.cantidad) continue
    const { data: art } = await supabase.rpc('fn_correo_anadido_articulo', { p_proveedor: ped.proveedor, p_referencia: a.referencia ?? '' })
    const x = (art ?? {}) as { articulo?: string; ean?: string; marca?: string; descripcion?: string; familia?: string }
    const descuento = a.descuento ?? 0
    lineas.push({
      ean: x.ean ?? '',
      marca: x.marca ?? '',
      ref: a.referencia ?? '',
      descripcion: x.descripcion ?? a.descripcion,
      cajas: null,
      uds_caja: null,
      unidades: a.cantidad,
      precio: a.precio,
      descuento,
      igic: 0,
      importe: Math.round(a.cantidad * a.precio * (1 - descuento / 100) * 100) / 100,
      familia: x.familia ?? '',
      articulo: x.articulo ?? null,
      nuevo: !x.articulo,
    })
  }
  if (!lineas.length) return 'Con esas decisiones no queda ninguna línea en el pedido.'
  const fallo = await descargarExcelDePedido({ ...ped, lineas, origen: d.pedido_origen })
  // Cuadre al céntimo con el documento: se avisa si el Excel no suma lo mismo (además del aviso que ya traiga).
  if (fallo && !fallo.startsWith('Aviso')) return fallo
  const suma = Math.round(lineas.reduce((t, l) => t + l.importe, 0) * 100) / 100
  if (c.total_documento != null && Math.abs(suma - c.total_documento) >= 0.01) {
    const e2 = (v: number) => v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    return `${fallo ? fallo + ' ' : ''}Excel descargado, pero NO cuadra con el documento: el Excel suma ${e2(suma)} € y el documento ${e2(c.total_documento)} € (diferencia ${e2(suma - c.total_documento)} €). Revisa las líneas sin decidir, reclamadas o excluidas.`
  }
  return fallo
}
