// Gestor 2.0 → «Pedidos a proveedor» (Rober, 22/11/2026): control de TODOS los pedidos a proveedor en un sitio, los del
// ERP y los de GeminisWin (espejo), con los 4 estados que se usan: Pendiente, Pend. confirmar, Confirmado y Liquidado.
// Por defecto, los abiertos (los tres primeros). Cada pedido dice cuántos días lleva y si ya debería haber llegado
// (fecha del pedido + días de entrega del proveedor; en los del ERP, la fecha de llegada prevista si la tiene).
// Pulsar un pedido abre su ficha (la del ERP o la consulta de GeminisWin). Sustituye a la pestaña de pedidos del
// gestor antiguo.
// Proceso (Rober, 6/12/2026: «una marquita de cada uno de los procesos completados… para saber si los pedidos están
// completados o les falta algo»): cada pedido del ERP enseña 5 pasos — Creado · Enviado · Aceptado
// · En GeminisWin (Gemma lo ha subido; en cola o con error si no) · Liquidado — y qué le falta.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { RefreshCw, Search } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { todasLasFilas } from '../../../lib/todasLasFilas'

type Estado = 'pendiente' | 'pendiente_confirmar' | 'confirmado' | 'liquidado'
type Filtro = 'abiertos' | Estado | 'retrasados'

const ESTADOS: { k: Estado; texto: string; color: string; fondo: string }[] = [
  { k: 'pendiente', texto: 'Pendiente', color: '#7a1f5c', fondo: '#f8e7f1' },
  {
    k: 'pendiente_confirmar',
    texto: 'Pend. confirmar',
    color: '#1d2a8c',
    fondo: '#e6e9fb',
  },
  { k: 'confirmado', texto: 'Confirmado', color: '#a3123f', fondo: '#fde6ee' },
  { k: 'liquidado', texto: 'Liquidado', color: '#4b5563', fondo: '#eceef1' },
]

interface Fila {
  key: string
  origen: 'ERP' | 'GW'
  tienda: string
  numero: number
  fecha: string
  proveedor: string
  nombre: string
  estado: Estado
  total: number
  llegada: string | null
  dias: number
  retrasado: boolean
  /** Solo pedidos del ERP: su último envío a Gemma y si la compra de GeminisWin ya está liquidada. */
  gemma?: Envio | null
  liquidadoGw?: boolean
  /** Hay borrador de correo al proveedor hecho desde el ERP (no se sabe si ya se envió desde Outlook). */
  correo?: boolean
  /** El correo ya salió desde Outlook (lo comprueba la función pedido-proveedor-enviado). */
  enviado?: boolean
  /** Ha llegado la propuesta del proveedor por E-milio; 'reclamada' = se le ha reclamado y se espera su respuesta. */
  propuesta?: 'recibida' | 'reclamada'
  /** Solo pedidos del ERP ya subidos: la compra de GeminisWin que es este mismo pedido («42-95861»). Esa compra no sale
   *  en fila aparte ni suma dos veces (Rober, 16/12/2026). */
  gwRef?: string
  /** Pedido creado desde la factura o el albarán del proveedor: la mercancía ya está pedida y facturada, no hay nada que enviarle ni que esperar. */
  deFactura?: boolean
  /** Total de su compra en GeminisWin, para avisar si no suma lo mismo que el pedido (Rober, 21/12/2026). Solo avisa: no corrige nada. */
  totalGw?: number
}

interface Envio {
  estado: 'pendiente' | 'subido' | 'error' | 'repetido'
  copiado: boolean
  compra_gw: string | null
  /** El pedido cambió después de subirlo y Gemma aún no ha cambiado la compra en GeminisWin (Rober, 30/12/2026). */
  cambios?: boolean
}

type Paso = 'hecho' | 'medio' | 'error' | 'no'

function proceso(f: Fila): { descuadre: string | null; pasos: { texto: string; estado: Paso; ayuda: string }[]; falta: string; completo: boolean } {
  const liquidado = f.estado === 'liquidado' || !!f.liquidadoGw
  const aceptado = liquidado || f.estado === 'confirmado' || !!f.deFactura
  const g = f.gemma
  const subido = g?.estado === 'subido' || g?.estado === 'repetido'
  const cambios = !!g?.cambios && !liquidado
  const gw: Paso = cambios ? 'medio' : subido || liquidado ? 'hecho' : g?.estado === 'error' ? 'error' : g?.estado === 'pendiente' ? 'medio' : 'no'
  const falta = liquidado
    ? 'Completado'
    : g?.estado === 'error'
      ? 'Gemma no pudo subirlo'
      : g?.estado === 'pendiente'
        ? g.copiado ? 'En la carpeta de Gemma' : 'En la cola de Gemma'
        : cambios
          ? 'Cambios pendientes de subir a GeminisWin'
        : subido
          ? 'Esperando la mercancía'
          : !aceptado
            ? f.propuesta === 'reclamada'
              ? 'Reclamación enviada: esperando la respuesta del proveedor'
              : f.propuesta
                ? 'Propuesta recibida: falta revisarla'
                : f.enviado
                  ? 'Enviado: esperando la propuesta del proveedor'
                  : f.correo ? 'Correo preparado: envíalo y espera la propuesta' : 'Falta enviarlo al proveedor'
            : 'Falta revisar y mandar a Gemma'
  const descuadre = f.totalGw != null && Math.abs(f.totalGw - f.total) > 0.02
    ? `OJO: en GeminisWin suma ${f.totalGw.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € y aquí ${f.total.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €: revisa la compra en GeminisWin`
    : null
  return {
    descuadre,
    pasos: [
      { texto: 'Creado', estado: 'hecho', ayuda: 'Pedido creado en el ERP' },
      {
        // Rober, 18/12/2026: el primer paso decía «hecho y enviado al proveedor» aunque solo estuviera creado.
        texto: 'Enviado',
        estado: aceptado || f.enviado || f.propuesta ? 'hecho' : f.correo ? 'medio' : 'no',
        ayuda: f.deFactura ? 'Creado desde la factura o el albarán del proveedor: no hay que enviarle nada' : aceptado ? 'El proveedor ya lo tiene (pedido confirmado)' : f.propuesta ? 'El proveedor ya ha contestado con su propuesta' : f.enviado ? 'El correo ya salió desde Outlook' : f.correo ? 'Correo preparado en Borradores de compras@: el ERP no sabe si ya lo has enviado desde Outlook' : 'Todavía no se ha preparado el correo al proveedor',
      },
      {
        texto: 'Aceptado',
        estado: aceptado ? 'hecho' : f.propuesta ? 'medio' : 'no',
        ayuda: f.deFactura ? 'Creado desde la factura o el albarán del proveedor: ya está servido' : aceptado ? 'Propuesta del proveedor revisada y pedido confirmado' : f.propuesta === 'reclamada' ? 'Propuesta recibida y reclamada: se espera la respuesta del proveedor' : f.propuesta ? 'Propuesta recibida: falta revisarla y aceptar el pedido' : 'Todavía no ha llegado la propuesta del proveedor',
      },
      {
        texto: 'GeminisWin',
        estado: gw,
        ayuda: cambios ? `El pedido cambió después de subirlo: Gemma tiene el encargo de cambiar la compra${g?.compra_gw ? ` ${g.compra_gw}` : ''} en GeminisWin` : gw === 'hecho' ? `Subido a GeminisWin${g?.compra_gw ? ` (compra ${g.compra_gw})` : ''}` : gw === 'medio' ? 'En la cola de Gemma, aún sin subir' : gw === 'error' ? 'Gemma no pudo subirlo' : 'Aún no se ha mandado a Gemma',
      },
      { texto: 'Liquidado', estado: liquidado ? 'hecho' : 'no', ayuda: 'Mercancía recibida y liquidada en GeminisWin' },
    ],
    falta,
    completo: liquidado,
  }
}

const COLOR_PASO: Record<Paso, string> = { hecho: '#15803d', medio: '#d97706', error: '#c42b1c', no: '#c3cad8' }

function Proceso({ f }: { f: Fila }) {
  const { pasos, falta, completo, descuadre } = proceso(f)
  return (
    <div className="flex flex-col gap-1">
      <ol className="flex items-center" aria-label={`Proceso: ${pasos.map((p) => `${p.texto} ${p.estado === 'hecho' ? 'hecho' : p.estado === 'no' ? 'pendiente' : p.estado === 'medio' ? 'en curso' : 'con error'}`).join(', ')}`}>
        {pasos.map((p, i) => (
          <li key={p.texto} className="flex items-center" title={p.ayuda}>
            {i > 0 && <span className="h-0.5 w-3" style={{ background: p.estado === 'no' ? '#e1e6ef' : COLOR_PASO[p.estado] }} />}
            <span
              className="inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] font-bold"
              style={{
                color: p.estado === 'no' ? '#7a849c' : '#fff',
                background: p.estado === 'no' ? '#fff' : COLOR_PASO[p.estado],
                borderColor: COLOR_PASO[p.estado],
                borderStyle: p.estado === 'medio' ? 'dashed' : 'solid',
              }}
            >
              {p.estado === 'hecho' ? '✓' : p.estado === 'error' ? '!' : p.estado === 'medio' ? '…' : i + 1} {p.texto}
            </span>
          </li>
        ))}
      </ol>
      <span className={`text-[12px] font-semibold ${completo ? 'text-[#15803d]' : falta.startsWith('Gemma no') ? 'text-[#c42b1c]' : 'text-[#5b6680]'}`}>{falta}</span>
      {descuadre && <span className="text-[12px] font-bold text-[#c42b1c]">{descuadre}</span>}
    </div>
  )
}

const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Atlantic/Canary' }).format(new Date())
const masDias = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000)
const fecha = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '')
const eur = (n: number) =>
  n.toLocaleString('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) + ' €'
const eur0 = (n: number) => Math.round(n).toLocaleString('de-DE') + ' €'

/** Estado de GeminisWin → los 4 que se usan (Conformado y Pend. entrega cuentan como confirmados). */
function estadoGw(e: number | null, actualizado: boolean): Estado {
  if (actualizado || e === 6 || e === 7) return 'liquidado'
  if (e === 2) return 'pendiente_confirmar'
  if (e === 3 || e === 4 || e === 5) return 'confirmado'
  return 'pendiente'
}
function estadoErp(e: string | null): Estado {
  if (e === 'pendiente_confirmar' || e === 'confirmado' || e === 'liquidado') return e
  if (e === 'conformado' || e === 'pendiente_entrega') return 'confirmado'
  if (e === 'recepcionado') return 'liquidado'
  return 'pendiente'
}

export function PedidosControl() {
  const navigate = useNavigate()
  const [filas, setFilas] = useState<Fila[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filtro, setFiltro] = useState<Filtro>('abiertos')
  const [texto, setTexto] = useState('')
  const [meses, setMeses] = useState(3)

  const cargar = useCallback(async () => {
    setError(null)
    setFilas(null)
    const desde = masDias(hoy(), -31 * meses)
    const [erp, gw] = await Promise.all([
      todasLasFilas(() =>
        supabase
          .from('pedido_proveedor')
          .select('tienda_terminal_codigo, numero, fecha_hora, proveedor_codigo, estado, total, fecha_prevista, es_abono, numero_factura_proveedor_externo, observaciones')
          .gte('fecha_hora', desde)
          .eq('es_abono', false)
          .order('fecha_hora')
          .order('numero'),
      ),
      todasLasFilas(() =>
        supabase
          .from('gw_pedido_proveedor')
          .select('oficina, numero, fecha_hora, proveedor_codigo, estado_pedido, total, actualizado, abono, recibido')
          .gte('fecha_hora', desde)
          .eq('abono', false)
          // 00099 «Facturación OBSOLETOS» no es un proveedor: ahí se apuntan las roturas para regularizar (Rober, 30/12/2026).
          .neq('proveedor_codigo', '00099')
          .order('fecha_hora')
          .order('numero'),
      ),
    ])
    if (erp.error || gw.error) {
      setError(erp.error ?? gw.error)
      setFilas([])
      return
    }
    // Envíos a Gemma de los pedidos del ERP (el último que no esté sustituido) y compras de GeminisWin ya liquidadas.
    const envios = new Map<string, Envio>()
    const numsErp = (erp.data ?? []).map((r) => Number(r.numero))
    for (let i = 0; i < numsErp.length; i += 300) {
      const { data } = await supabase
        .from('compra_pedido_gw_envio')
        .select('tienda_terminal_codigo, numero, estado, copiado_en, compra_gw, creado_en, cambios_pedidos_en')
        .in('numero', numsErp.slice(i, i + 300))
        .neq('estado', 'sustituido')
        .order('creado_en')
      for (const e of data ?? []) {
        // Un Excel «repetido» (pedido ya subido) no tapa la compra ni la marca de cambios del envío que sí se subió.
        const k = `${e.tienda_terminal_codigo}/${e.numero}`
        const antes = envios.get(k)
        envios.set(k, {
          estado: e.estado as Envio['estado'],
          copiado: !!e.copiado_en,
          compra_gw: (e.compra_gw as string | null) ?? antes?.compra_gw ?? null,
          cambios: !!e.cambios_pedidos_en || !!antes?.cambios,
        })
      }
    }
    // Pedidos con borrador de correo al proveedor ya preparado (paso «Enviado»).
    // Antes de leerlos, se mira en el buzón si los borradores pendientes ya han salido (solo lectura; si falla, no pasa nada).
    await supabase.functions.invoke('pedido-proveedor-enviado', { body: {} }).catch(() => null)
    const conCorreo = new Set<string>()
    const enviados = new Set<string>()
    const propuestas = new Map<string, 'recibida' | 'reclamada'>()
    for (let i = 0; i < numsErp.length; i += 300) {
      const trozo = numsErp.slice(i, i + 300)
      const [c, p, pm] = await Promise.all([
        supabase.from('pedido_proveedor_correo').select('tienda_terminal_codigo, numero, enviado_en').in('numero', trozo),
        supabase.from('correo_proveedor_documento').select('pedido_tienda, pedido_numero, reclamada_en').eq('pedido_origen', 'ERP').eq('tipo', 'propuesta').neq('estado', 'descartado').in('pedido_numero', trozo),
        // Propuestas subidas a mano (PDF): cuentan igual que las que llegan por correo (Rober, 29/12/2026).
        supabase.from('compra_propuesta').select('pedido_tienda, pedido_numero, estado').in('estado', ['revisando', 'con_reparos']).in('pedido_numero', trozo),
      ])
      for (const e of c.data ?? []) {
        conCorreo.add(`${e.tienda_terminal_codigo}/${e.numero}`)
        if (e.enviado_en) enviados.add(`${e.tienda_terminal_codigo}/${e.numero}`)
      }
      for (const d of p.data ?? []) {
        const k = `${d.pedido_tienda}/${d.pedido_numero}`
        if (d.reclamada_en || !propuestas.has(k)) propuestas.set(k, d.reclamada_en ? 'reclamada' : 'recibida')
      }
      for (const d of pm.data ?? []) {
        const k = `${d.pedido_tienda}/${d.pedido_numero}`
        if (d.estado === 'con_reparos' || !propuestas.has(k)) propuestas.set(k, d.estado === 'con_reparos' ? 'reclamada' : 'recibida')
      }
    }
    // La compra de GeminisWin de un pedido del ERP se busca por su número y su proveedor: la oficina de GeminisWin («42»)
    // no es la tienda del ERP («01»).
    const gwPorNumero = new Map<string, { oficina: string; numero: number; liquidado: boolean; total: number }>()
    for (const r of gw.data ?? [])
      gwPorNumero.set(`${r.proveedor_codigo ?? ''}/${Number(r.numero)}`, {
        oficina: r.oficina,
        numero: Number(r.numero),
        liquidado: estadoGw(r.estado_pedido, !!r.actualizado || !!r.recibido) === 'liquidado',
        total: Number(r.total ?? 0),
      })
    const fusionadas = new Set<string>()
    const codigos = [...new Set([...(erp.data ?? []), ...(gw.data ?? [])].map((r) => r.proveedor_codigo).filter(Boolean) as string[])]
    const provs = new Map<string, { nombre: string; dias: number }>()
    for (let i = 0; i < codigos.length; i += 200) {
      const { data } = await supabase
        .from('proveedor')
        .select('codigo, nombre, dias_entrega')
        .in('codigo', codigos.slice(i, i + 200))
      for (const p of data ?? [])
        provs.set(p.codigo as string, {
          nombre: String(p.nombre ?? ''),
          dias: Number(p.dias_entrega) > 0 ? Number(p.dias_entrega) : 7,
        })
    }
    const h = hoy()
    const fila = (
      origen: 'ERP' | 'GW',
      tienda: string,
      numero: number,
      fh: string,
      prov: string,
      estado: Estado,
      total: number,
      prevista: string | null,
    ): Fila => {
      const f = fh.slice(0, 10)
      const p = provs.get(prov)
      const llegada = prevista ?? masDias(f, p?.dias ?? 7)
      return {
        key: `${origen}/${tienda}/${numero}`,
        origen,
        tienda,
        numero,
        fecha: f,
        proveedor: prov,
        nombre: p?.nombre ?? '',
        estado,
        total,
        llegada,
        dias: diasEntre(f, h),
        // Solo se retrasa lo que el proveedor ya ha confirmado: sin confirmar no hay fecha que incumplir (Rober, 30/12/2026).
        retrasado: estado === 'confirmado' && llegada < h,
      }
    }
    const conFactura = new Set((erp.data ?? []).filter((r) => String(r.numero_factura_proveedor_externo ?? '').trim() || /^Creado desde el albarán /.test(String(r.observaciones ?? ''))).map((r) => `${r.tienda_terminal_codigo}/${Number(r.numero)}`))
    const todas = [
      ...(erp.data ?? []).map((r) =>
        fila(
          'ERP',
          r.tienda_terminal_codigo,
          Number(r.numero),
          r.fecha_hora,
          r.proveedor_codigo ?? '',
          estadoErp(r.estado),
          Number(r.total ?? 0),
          r.fecha_prevista,
        ),
      ).map((f) => {
        const deFactura = conFactura.has(`${f.tienda}/${f.numero}`)
        const g = envios.get(`${f.tienda}/${f.numero}`) ?? null
        const c = g?.compra_gw ? gwPorNumero.get(`${f.proveedor}/${Number(String(g.compra_gw).replace(/\D/g, ''))}`) : undefined
        if (c) fusionadas.add(`${c.oficina}/${c.numero}`)
        // Liquidada su compra en GeminisWin: el pedido pasa a «Liquidado» (Rober, 18/12/2026: salía con los 4 pasos en
        // verde y «Completado», pero seguía en la lista de Pendientes porque el filtro miraba solo el estado del ERP).
        const liq = !!c?.liquidado
        return { ...f, ...(liq ? { estado: 'liquidado' as Estado, retrasado: false } : {}), gemma: g, liquidadoGw: liq, deFactura, correo: conCorreo.has(`${f.tienda}/${f.numero}`), enviado: enviados.has(`${f.tienda}/${f.numero}`), propuesta: propuestas.get(`${f.tienda}/${f.numero}`), gwRef: c ? `${c.oficina}-${c.numero}` : undefined, totalGw: c ? c.total : undefined }
      }),
      ...(gw.data ?? []).map((r) =>
        fila(
          'GW',
          r.oficina,
          Number(r.numero),
          r.fecha_hora,
          r.proveedor_codigo ?? '',
          estadoGw(r.estado_pedido, !!r.actualizado || !!r.recibido),
          Number(r.total ?? 0),
          null,
        ),
      ),
    ].filter((f) => f.origen !== 'GW' || !fusionadas.has(`${f.tienda}/${f.numero}`))
    todas.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.numero - a.numero)
    setFilas(todas)
  }, [meses])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const cuenta = useMemo(() => {
    const c: Record<string, { n: number; importe: number }> = {}
    for (const f of filas ?? []) {
      for (const k of [f.estado, f.estado !== 'liquidado' ? 'abiertos' : '', f.retrasado ? 'retrasados' : '']) {
        if (!k) continue
        c[k] ??= { n: 0, importe: 0 }
        c[k].n++
        c[k].importe += f.total
      }
    }
    return c
  }, [filas])

  const vista = useMemo(() => {
    const t = texto.trim().toLowerCase()
    return (filas ?? []).filter(
      (f) =>
        (filtro === 'abiertos' ? f.estado !== 'liquidado' : filtro === 'retrasados' ? f.retrasado : f.estado === filtro) &&
        (!t || f.nombre.toLowerCase().includes(t) || f.proveedor.includes(t) || String(f.numero).includes(t) || (f.gwRef ?? '').includes(t)),
    )
  }, [filas, filtro, texto])

  const abrir = (f: Fila) =>
    navigate(
      f.origen === 'ERP' ? `/pedidos-proveedor/${encodeURIComponent(f.tienda)}/${f.numero}` : `/pedidos-geminiswin/${encodeURIComponent(f.tienda)}/${f.numero}`,
    )

  const boton = (k: Filtro, t: string) => (
    <button
      key={k}
      type="button"
      onClick={() => setFiltro(k)}
      aria-pressed={filtro === k}
      className={`h-8 rounded-full px-3 text-[13px] font-semibold ${filtro === k ? 'bg-[#1b2540] text-white' : 'border border-[#d5dcec] bg-white text-[#1b2540] hover:bg-[#f1f5fd]'}`}
    >
      {t} · {cuenta[k]?.n ?? 0}
    </button>
  )

  return (
    <section className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Dato titulo="Pedidos abiertos" valor={String(cuenta.abiertos?.n ?? 0)} sub={eur0(cuenta.abiertos?.importe ?? 0)} />
        <Dato titulo="Pendientes de enviar o de respuesta" valor={String(cuenta.pendiente?.n ?? 0)} sub={eur0(cuenta.pendiente?.importe ?? 0)} />
        <Dato
          titulo="Confirmados, en camino"
          valor={String((cuenta.confirmado?.n ?? 0) + (cuenta.pendiente_confirmar?.n ?? 0))}
          sub={eur0((cuenta.confirmado?.importe ?? 0) + (cuenta.pendiente_confirmar?.importe ?? 0))}
        />
        <Dato titulo="Ya deberían haber llegado" valor={String(cuenta.retrasados?.n ?? 0)} sub={eur0(cuenta.retrasados?.importe ?? 0)} alerta />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {boton('abiertos', 'Abiertos')}
        {ESTADOS.map((e) => boton(e.k, e.texto))}
        {boton('retrasados', 'Retrasados')}
        <span className="flex-1" />
        <label className="flex h-8 items-center gap-1.5 rounded-full border border-[#d5dcec] bg-white px-3 text-[13px]">
          <Search size={14} className="text-[#7a849c]" />
          <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Proveedor o nº" className="w-[150px] bg-transparent outline-none" />
        </label>
        <select
          value={meses}
          onChange={(e) => setMeses(Number(e.target.value))}
          className="h-8 rounded-full border border-[#d5dcec] bg-white px-2 text-[13px]"
          title="Desde cuándo"
        >
          <option value={1}>Último mes</option>
          <option value={3}>Últimos 3 meses</option>
          <option value={6}>Últimos 6 meses</option>
          <option value={12}>Último año</option>
        </select>
        <button
          type="button"
          onClick={() => void cargar()}
          className="flex h-8 items-center gap-1 rounded-full border border-[#d5dcec] bg-white px-3 text-[13px] font-semibold hover:bg-[#f1f5fd]"
        >
          <RefreshCw size={14} /> Actualizar
        </button>
      </div>

      {error && <p className="font-bold text-[#c42b1c]">{error}</p>}
      {filas === null && !error && <p className="text-[15px] text-[#5b6680]">Cargando los pedidos…</p>}

      {filas !== null && (
        <div className="overflow-x-auto rounded-2xl border border-[#e1e7f3] bg-white shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
          <table className="w-full min-w-[960px] border-collapse text-[14px]">
            <thead>
              <tr className="border-b border-[#e1e7f3] text-left text-[11px] font-bold uppercase tracking-wide text-[#5b6680]">
                <th className="px-4 py-2.5">Pedido</th>
                <th className="px-2 py-2.5">Fecha</th>
                <th className="px-2 py-2.5">Proveedor</th>
                <th className="px-2 py-2.5">Estado · proceso</th>
                <th className="px-2 py-2.5">Llegada prevista</th>
                <th className="px-4 py-2.5 text-right">Importe</th>
              </tr>
            </thead>
            <tbody>
              {vista.map((f) => {
                const e = ESTADOS.find((x) => x.k === f.estado)!
                return (
                  <tr key={f.key} onClick={() => abrir(f)} className="cursor-pointer border-b border-[#eef2f8] last:border-0 hover:bg-[#f6f9ff]">
                    <td className="whitespace-nowrap px-4 py-2">
                      <span
                        className={`mr-2 rounded px-1.5 py-0.5 text-[10px] font-bold ${f.origen === 'ERP' ? 'bg-[#e3f3e3] text-[#1A5C1A]' : 'bg-[#eef0f4] text-[#4b5563]'}`}
                        title={f.origen === 'ERP' ? 'Hecho en el ERP' : 'Hecho en GeminisWin'}
                      >
                        {f.origen === 'ERP' ? 'ERP' : 'GEMINIS'}
                      </span>
                      <b className="tabular-nums">
                        {f.tienda}-{f.numero}
                      </b>
                      {f.gwRef && (
                        <div className="mt-0.5 text-[11px] text-[#5b6680]" title="Es este mismo pedido, ya subido a GeminisWin">
                          GeminisWin <span className="tabular-nums">{f.gwRef}</span>
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 tabular-nums">
                      {fecha(f.fecha)} <span className="text-[12px] text-[#7a849c]">· hace {f.dias} d</span>
                    </td>
                    <td className="max-w-[340px] truncate px-2 py-2" title={f.nombre}>
                      {f.nombre || f.proveedor} <span className="text-[12px] text-[#7a849c]">{f.proveedor}</span>
                    </td>
                    <td className="px-2 py-2">
                      {f.origen === 'ERP' ? (
                        <Proceso f={f} />
                      ) : (
                        <span className="rounded-full px-2.5 py-0.5 text-[12px] font-bold" style={{ color: e.color, background: e.fondo }}>
                          {e.texto}
                        </span>
                      )}
                    </td>
                    <td className={`whitespace-nowrap px-2 py-2 tabular-nums ${f.retrasado ? 'font-bold text-[#c42b1c]' : ''}`}>
                      {f.estado === 'liquidado' ? '—' : fecha(f.llegada)}
                      {f.retrasado && <span className="ml-1 text-[12px]">· retrasado</span>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-right font-semibold tabular-nums">{eur(f.total)}</td>
                  </tr>
                )
              })}
              {!vista.length && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#5b6680]">
                    No hay pedidos con este filtro.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function Dato({ titulo, valor, sub, alerta }: { titulo: string; valor: string; sub?: string; alerta?: boolean }) {
  return (
    <div className="rounded-2xl border border-[#e1e7f3] bg-white px-4 py-3 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
      <div className="text-[13px] text-[#5b6680]">{titulo}</div>
      <div className={`text-[24px] font-bold tabular-nums ${alerta ? 'text-[#c42b1c]' : 'text-[#1b2540]'}`}>{valor}</div>
      {sub && <div className="text-[13px] font-semibold text-[#5b6680] tabular-nums">{sub}</div>}
    </div>
  )
}
