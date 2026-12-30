import { Link } from 'react-router-dom'
import { useMemo, useState } from 'react'
import { Download, History, Paperclip } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import { ORIGEN_LABEL, type ImportLog, type OrigenSubida } from '../types'
import { abreJustificante } from '../lib/justificantes'
import { rolDe, usuarioActual } from '../lib/auth'
import PageHeader from '../components/ui/PageHeader'
import Operativa from '../components/Operativa'
import { OPERATIVA_REGISTRO } from '../lib/operativas'
import GuardarRespuestaAgencia from '../components/GuardarRespuestaAgencia'

/**
 * El registro de todo lo que ha entrado en la aplicación.
 *
 * Cada vía de entrada —los dos Excel, lo que se pega, los justificantes y las
 * correcciones puntuales— deja aquí una línea con quién, cuándo, por dónde y
 * qué. Es un histórico: no se edita ni se borra desde la aplicación.
 *
 * Sirve para responder a «¿de dónde salió esta cifra?» meses después, que es
 * justo lo que hace falta cuando el asesor pregunta o algo no cuadra.
 *
 * Quien entra con el rol «gastos» lo ve entero salvo una cosa: la frase de
 * resumen de las subidas ajenas. Ahí es donde asoma algún importe —«1.240,00 €
 * en APART.104», de un cobro que pegó otro— y ellas no ven el dinero del
 * negocio. De lo suyo sí lo ven: lo han subido ellas. Lo demás —quién, cuándo,
 * por dónde y cuántas cosas entraron— no lleva ni un euro y se enseña igual.
 */

/** Las cosas que puede traer una subida, en el orden en que se enseñan. */
const CONCEPTOS: { clave: keyof ImportLog; uno: string; varios: string; color: string }[] = [
  { clave: 'reservas',     uno: 'reserva',     varios: 'reservas',     color: 'bg-blue-100 text-blue-800' },
  { clave: 'cobros',       uno: 'cobro',       varios: 'cobros',       color: 'bg-green-100 text-green-800' },
  { clave: 'gastos',       uno: 'gasto',       varios: 'gastos',       color: 'bg-red-100 text-red-800' },
  { clave: 'ingresos',     uno: 'ingreso',     varios: 'ingresos',     color: 'bg-emerald-100 text-emerald-800' },
  { clave: 'ocupaciones',  uno: 'ocupación',   varios: 'ocupaciones',  color: 'bg-slate-100 text-slate-700' },
  { clave: 'reparaciones', uno: 'reparación',  varios: 'reparaciones', color: 'bg-amber-100 text-amber-800' },
]

/** «1 reserva» / «3 reservas». */
const cuenta = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

const COLOR_ORIGEN: Record<OrigenSubida, string> = {
  'excel-gastos': 'bg-red-50 text-red-700 border-red-200',
  'excel-limpieza': 'bg-sky-50 text-sky-700 border-sky-200',
  'excel-calendario': 'bg-blue-50 text-blue-700 border-blue-200',
  'pegado-whatsapp': 'bg-green-50 text-green-700 border-green-200',
  'pegado-airbnb': 'bg-rose-50 text-rose-700 border-rose-200',
  'informe-airbnb': 'bg-rose-50 text-rose-800 border-rose-300',
  'justificante': 'bg-violet-50 text-violet-700 border-violet-200',
  'efectivo': 'bg-amber-50 text-amber-800 border-amber-300',
  'anulacion': 'bg-orange-50 text-orange-800 border-orange-200',
  'correcciones': 'bg-amber-50 text-amber-800 border-amber-200',
  'envio': 'bg-cyan-50 text-cyan-800 border-cyan-200',
  'respuesta-agencia': 'bg-teal-50 text-teal-800 border-teal-300',
  'precio-pactado': 'bg-indigo-50 text-indigo-800 border-indigo-200',
  'anulacion-resuelta': 'bg-teal-50 text-teal-800 border-teal-200',
  'regularizacion': 'bg-stone-100 text-stone-700 border-stone-300',
  'prolongacion': 'bg-sky-100 text-sky-800 border-sky-300',
  'edicion': 'bg-slate-50 text-slate-700 border-slate-300',
  'locales': 'bg-lime-50 text-lime-800 border-lime-300',
}

function cuando(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('es-ES', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

/** Los registros viejos no traen origen: todos eran del Excel de gastos. */
const origenDe = (l: ImportLog): OrigenSubida => l.origen ?? 'excel-gastos'

/**
 * Dinero que entró de verdad. Al pegar una reserva se crea también su cobro
 * pendiente y el apunte lo cuenta, pero eso no es un cobro: por eso salían
 * mezclados (Luis, 02/12/2026).
 */
const cobrosDe = (l: ImportLog): number => origenDe(l).startsWith('pegado') ? 0 : Number(l.cobros) || 0
/** Pasar un cobro de una reserva a otra (CobroDeOtraReserva) también es de cobros. */
const mueveCobro = (l: ImportLog) => origenDe(l) === 'edicion' && / del cobro de /.test(l.resumen ?? '')
const cuentaDe = (l: ImportLog, clave: keyof ImportLog): number =>
  clave === 'cobros' ? cobrosDe(l) : Number(l[clave]) || 0

type Grupo = 'todo' | 'reservas' | 'cobros' | 'envios' | 'gastos'

/** Los botones de arriba: cada uno enseña solo lo suyo. */
const GRUPOS: { id: Grupo; nombre: string; es: (l: ImportLog) => boolean; activo: string; inactivo: string }[] = [
  { id: 'todo', nombre: 'Todo', es: () => true,
    activo: 'bg-slate-700 text-white border-slate-700', inactivo: 'bg-white text-slate-700 border-slate-300' },
  { id: 'reservas', nombre: 'Reservas',
    es: l => !mueveCobro(l) && (!!l.reservas || ['anulacion', 'anulacion-resuelta', 'precio-pactado', 'regularizacion', 'prolongacion', 'edicion'].includes(origenDe(l))),
    activo: 'bg-blue-600 text-white border-blue-600', inactivo: 'bg-blue-50 text-blue-800 border-blue-200' },
  { id: 'cobros', nombre: 'Cobros', es: l => cobrosDe(l) > 0 || mueveCobro(l),
    activo: 'bg-green-700 text-white border-green-700', inactivo: 'bg-green-50 text-green-800 border-green-200' },
  { id: 'envios', nombre: 'Correos y WhatsApp', es: l => ['envio', 'respuesta-agencia'].includes(origenDe(l)),
    activo: 'bg-cyan-700 text-white border-cyan-700', inactivo: 'bg-cyan-50 text-cyan-800 border-cyan-200' },
  { id: 'gastos', nombre: 'Gastos y limpieza',
    es: l => ['excel-gastos', 'excel-limpieza'].includes(origenDe(l)) || !!(l.gastos || l.ingresos || l.ocupaciones || l.reparaciones),
    activo: 'bg-red-700 text-white border-red-700', inactivo: 'bg-red-50 text-red-800 border-red-200' },
]

export default function Registro() {
  const { importLogs } = useData()
  const [filtro, setFiltro] = useState<'todo' | OrigenSubida>('todo')
  const [grupo, setGrupo] = useState<Grupo>('todo')
  const yo = usuarioActual()
  const conImportes = rolDe(yo) !== 'gastos'
  /** ¿Se le puede enseñar la frase de resumen de esta subida? */
  const resumenDe = (l: ImportLog) =>
    conImportes || l.by === yo ? l.resumen : undefined

  const ordenados = useMemo(
    () => [...importLogs].sort((a, b) => b.at.localeCompare(a.at)),
    [importLogs],
  )
  const delGrupo = useMemo(() => ordenados.filter(GRUPOS.find(g => g.id === grupo)!.es), [ordenados, grupo])
  const visibles = filtro === 'todo' ? delGrupo : delGrupo.filter(l => origenDe(l) === filtro)

  /** Cuántas subidas hay de cada vía en el botón elegido, para el desplegable. */
  const porOrigen = useMemo(() => {
    const m = new Map<OrigenSubida, number>()
    for (const l of delGrupo) m.set(origenDe(l), (m.get(origenDe(l)) ?? 0) + 1)
    return m
  }, [delGrupo])

  /** El registro entero en CSV, por si hay que enseñárselo a alguien de fuera. */
  function descargar() {
    const cab = ['Fecha', 'Quién', 'Por dónde', 'Fichero', 'Ejercicio', 'Qué entró', 'Texto pegado',
      'Reservas', 'Cobros', 'Gastos', 'Ingresos', 'Ocupaciones', 'Reparaciones', 'Retirados',
      'Justificante']
    const fila = (l: ImportLog) => [
      cuando(l.at), l.by, ORIGEN_LABEL[origenDe(l)], l.fileName ?? '', l.year ?? '', resumenDe(l) ?? '', resumenDe(l) !== undefined ? l.texto ?? '' : '',
      l.reservas ?? '', cobrosDe(l) || '', l.gastos ?? '', l.ingresos ?? '',
      l.ocupaciones ?? '', l.reparaciones ?? '', l.borrados ?? '', l.justificanteUrl ?? '',
    ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')

    // El punto y coma y el BOM son para que Excel en español lo abra bien.
    const csv = '﻿' + [cab.join(';'), ...ordenados.map(fila)].join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `registro-subidas-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="p-6">
      <PageHeader
        title="Registro de subidas"
        subtitle={`${ordenados.length} ${ordenados.length === 1 ? 'entrada' : 'entradas'} desde que se lleva la cuenta`}
        actions={
          <div className="flex flex-wrap gap-2">
            <select value={filtro} onChange={e => setFiltro(e.target.value as typeof filtro)}
              className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white">
              <option value="todo">Cualquier vía ({delGrupo.length})</option>
              {[...porOrigen.entries()].map(([o, n]) => (
                <option key={o} value={o}>{ORIGEN_LABEL[o]} ({n})</option>
              ))}
            </select>
            {conImportes && (
              <Link to="/reclamaciones"
                className="flex items-center gap-2 px-3 py-2 border border-red-300 rounded-lg text-sm font-medium text-red-700 bg-white hover:bg-red-50 whitespace-nowrap">
                Reclamaciones
              </Link>
            )}
            <button onClick={descargar} disabled={!ordenados.length}
              className="flex items-center gap-2 px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-700 hover:border-blue-300 hover:text-blue-700 disabled:opacity-40 whitespace-nowrap">
              <Download size={15} /> Descargar
            </button>
          </div>
        }
      />
      <Operativa titulo="Registro" reglas={OPERATIVA_REGISTRO} />
      {conImportes && <GuardarRespuestaAgencia />}

      {ordenados.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-5" role="group" aria-label="Qué enseñar">
          {GRUPOS.map(g => ({ ...g, n: ordenados.filter(g.es).length })).filter(g => g.n > 0).map(g => (
            <button key={g.id} type="button" aria-pressed={grupo === g.id}
              onClick={() => { setGrupo(g.id); setFiltro('todo') }}
              className={`text-sm font-medium px-3.5 py-1.5 rounded-full border ${grupo === g.id ? g.activo : g.inactivo}`}>
              {g.nombre} ({g.n})
            </button>
          ))}
        </div>
      )}

      {visibles.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
          <History size={28} className="text-slate-300 mx-auto mb-3" />
          <p className="text-sm text-slate-500">
            {ordenados.length
              ? 'No hay subidas de ese tipo.'
              : 'Todavía no hay ninguna subida registrada. Se irá llenando solo a partir de ahora.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {/* El texto pegado lleva importes: se enseña a quien ve el resumen. */}
          {visibles.map(l => <Entrada key={l.id} log={l} resumen={resumenDe(l)}
            texto={resumenDe(l) !== undefined ? l.texto : undefined} />)}
        </div>
      )}
    </div>
  )
}

function Entrada({ log, resumen, texto }: { log: ImportLog; resumen?: string; texto?: string }) {
  const o = origenDe(log)
  const cosas = CONCEPTOS.map(c => ({ ...c, n: cuentaDe(log, c.clave) })).filter(c => c.n)

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-1.5">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <span className={`text-xs font-medium px-2 py-0.5 rounded border ${COLOR_ORIGEN[o]}`}>
            {ORIGEN_LABEL[o]}
          </span>
          {log.year && <span className="text-xs text-slate-500">ejercicio {log.year}</span>}
          {log.fileName && (
            <span className="text-xs text-slate-500 truncate max-w-[16rem]" title={log.fileName}>
              {log.fileName}
            </span>
          )}
          {/* El documento guardado. No es una URL: el fichero vive troceado
              en la base de datos y se arma al pincharlo. */}
          {log.justificanteUrl && (
            <button
              onClick={() => abreJustificante(log.justificanteUrl!)
                .catch(e => alert(e instanceof Error ? e.message : 'No se ha podido abrir el justificante.'))}
              title="Abrir el documento guardado"
              className="text-xs inline-flex items-center gap-1 px-2 py-0.5 rounded border border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100 cursor-pointer">
              <Paperclip size={11} />
              {log.justificanteNombre ? log.justificanteNombre.slice(0, 28) : 'ver justificante'}
            </button>
          )}
        </div>
        <div className="text-xs text-slate-500 text-right shrink-0">
          <span className="tabular-nums">{cuando(log.at)}</span>
          <span className="mx-1.5 text-slate-300">·</span>
          <b className="text-slate-700">{log.by}</b>
        </div>
      </div>

      {resumen && <p className="text-sm text-slate-700 mb-2">{resumen}</p>}

      {/* Lo pegado, tal cual llegó: con sus saltos de línea y sin tocar. */}
      {texto && (
        <div className="mb-2">
          <div className="text-xs text-slate-500 mb-1">{o === 'respuesta-agencia' ? 'Texto del correo:' : 'Texto pegado:'}</div>
          <p className="text-sm text-slate-800 whitespace-pre-wrap break-words bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">{texto}</p>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {cosas.map(c => (
          <span key={String(c.clave)} className={`text-xs px-2 py-0.5 rounded ${c.color}`}>
            {cuenta(c.n, c.uno, c.varios)}
          </span>
        ))}
        {!!log.borrados && (
          <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600">
            {cuenta(log.borrados, 'retirado', 'retirados')}
          </span>
        )}
      </div>
    </div>
  )
}
