import { useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { GwDate, GwField, GwGroup, GwInput, GwNumber, GwSelect, GwTabs, type GwTabDef } from '../../../components/gw'
import { GwCampoBusqueda } from '../../../components/gw/GwCampoBusqueda'
import { GwOperativa } from '../../../components/gw/GwOperativa'
import { BarraFicha, BotonCasilla, FilasVacias, ObsImagen, useFicha } from './common'

export interface Vehiculo {
  codigo: string
  matricula: string
  descripcion: string | null
  tipo: string
  carga_kg: number | null
  volumen_m3: number | null
  propiedad: string
  renting_empresa: string | null
  renting_hasta: string | null
  itv_hasta: string | null
  seguro_compania: string | null
  seguro_poliza: string | null
  seguro_hasta: string | null
  revision_proxima: string | null
  deshabilitado: boolean
  en_taller: boolean
  observaciones: string | null
  imagen_url: string | null
  imagen_modo: number
  actualizado_en?: string
  [k: string]: unknown
}

const VACIO: Vehiculo = {
  codigo: '',
  matricula: '',
  descripcion: null,
  tipo: 'furgoneta',
  carga_kg: null,
  volumen_m3: null,
  propiedad: 'propio',
  renting_empresa: null,
  renting_hasta: null,
  itv_hasta: null,
  seguro_compania: null,
  seguro_poliza: null,
  seguro_hasta: null,
  revision_proxima: null,
  deshabilitado: false,
  en_taller: false,
  observaciones: null,
  imagen_url: null,
  imagen_modo: 1,
}

const TIPOS: [string, string][] = [
  ['furgoneta', 'Furgoneta'],
  ['turismo', 'Turismo'],
  ['camion', 'Camión'],
  ['moto', 'Moto'],
  ['otro', 'Otro'],
]

const TABS: GwTabDef[][] = [
  [
    { key: 'generales', label: 'Datos y Vencimientos' },
    { key: 'uso', label: 'Repartidores y Repartos' },
    { key: 'obs', label: 'Observaciones e Imagen' },
    { key: 'operativa', label: 'Operativa' },
  ],
]

/** Días hasta una fecha (negativo = vencida). */
function dias(f: string | null) {
  if (!f) return null
  const hoy = new Date(new Date().toISOString().slice(0, 10))
  return Math.round((new Date(f).getTime() - hoy.getTime()) / 86400000)
}

function Vence({ fecha, avisar }: { fecha: string | null; avisar: number }) {
  const n = dias(fecha)
  if (n == null) return null
  if (n < 0) return <span className="font-semibold text-[#c42b1c]">Vencido hace {-n} día{n === -1 ? '' : 's'}</span>
  if (n <= avisar) return <span className="font-semibold text-[#b35c00]">Faltan {n} día{n === 1 ? '' : 's'}</span>
  return <span className="text-[#555]">Faltan {n} días</span>
}

export function VehiculoFichaPage() {
  const f = useFicha<Vehiculo>({ tabla: 'vehiculo', ruta: '/vehiculos', vacio: VACIO, digitos: 2, campoNombre: 'matricula', que: 'el vehículo', titulo: 'Vehículos', etiquetaNombre: 'Matrícula' })
  const [tab, setTab] = useState('generales')
  const [avisar, setAvisar] = useState(15)
  const ro = !f.editing
  const d = f.draft

  useEffect(() => {
    supabase
      .from('parametro')
      .select('valor')
      .eq('clave', 'vehiculo.avisos')
      .maybeSingle()
      .then(({ data }) => {
        const n = Number((data?.valor as { dias?: number } | null)?.dias)
        if (n > 0) setAvisar(n)
      })
  }, [])

  if (f.loading) return <div className="p-4 text-[13px]">Cargando…</div>

  async function borrar() {
    if (f.vacia || !f.registro.codigo) return
    if (!confirm(`¿Eliminar el vehículo ${f.registro.matricula}? Los repartidores y repartos que lo tengan se quedan sin vehículo.`)) return
    const { data: borradas, error } = await supabase.from('vehiculo').delete().eq('codigo', f.registro.codigo).select('codigo')
    if (error) return f.setError(error.message)
    if (!borradas?.length) return f.setError('No tienes permiso para eliminar vehículos. Márcalo como «Vehículo de baja».')
    f.setLista((l) => l.filter((x) => x.codigo !== f.registro.codigo))
    f.navigate('/vehiculos', { replace: true })
  }

  const fecha = (k: keyof Vehiculo, label: string) => (
    <div className="grid grid-cols-[150px_120px_minmax(0,1fr)] items-center gap-2">
      <span className="gw-label">{label}</span>
      <GwDate value={(d[k] as string | null) ?? null} readOnly={ro} onChange={ro ? undefined : (v) => f.patch({ [k]: v } as Partial<Vehiculo>)} />
      <Vence fecha={(d[k] as string | null) ?? null} avisar={avisar} />
    </div>
  )

  return (
    <div className="flex flex-col gap-1">
      <div className="grid grid-cols-[80px_200px_minmax(0,420px)_minmax(0,1fr)_160px_160px] items-end gap-x-2">
        <GwField label="Código">
          <GwCampoBusqueda value={d.codigo} editable={f.mode === 'alta'} disabled={f.mode === 'edicion'} title="CODIGO" onChange={(v) => f.patch({ codigo: v })} {...f.busqueda('codigo')} />
        </GwField>
        <GwField label="Matrícula">
          <GwCampoBusqueda value={d.matricula} editable={!ro} title="MATRICULA" onChange={(v) => f.patch({ matricula: v.toUpperCase() })} {...f.busqueda('nombre')} />
        </GwField>
        <GwField label="Marca y modelo">
          <GwInput value={d.descripcion ?? ''} disabled={ro} placeholder="p. ej. Citroën Berlingo" onChange={(e) => f.patch({ descripcion: e.target.value || null })} />
        </GwField>
        <span />
        <BotonCasilla label="En taller" checked={d.en_taller} disabled={ro} title="Mientras está en el taller no se pone a nadie: el repartidor elige otro en la app al fichar" className="h-[34px] justify-center" onChange={(v) => f.patch({ en_taller: v })} />
        <BotonCasilla label="Vehículo de baja" checked={d.deshabilitado} disabled={ro} title="No se ofrece a los repartidores ni en la app" className="h-[34px] justify-center" onChange={(v) => f.patch({ deshabilitado: v })} />
      </div>
      {f.error && <div className="text-[13px] text-[#c42b1c]">{f.error}</div>}

      <div className="mt-1">
        <GwTabs rows={TABS} active={tab} onChange={setTab}>
          {tab === 'operativa' ? (
            <GwOperativa
              bloques={[
                {
                  titulo: 'Cómo se usa',
                  pasos: [
                    'Nuevo (F3): escribe la matrícula, marca y modelo, tipo y fechas de ITV, seguro y revisión; Acepta (F1).',
                    'En la ficha de cada Repartidor elige su «Vehículo habitual» (el vehículo va con el repartidor, no con la ruta).',
                    'Cada reparto lleva el vehículo de quien lo hace: se pone solo al asignar el repartidor (también si coge la ruta desde la app). Ese día se puede cambiar en Control de Repartos o desde la app (el repartidor lo confirma al fichar la entrada).',
                  ],
                  notas: [
                    `Avisos: ${avisar} días antes de que venza la ITV, el seguro, la revisión o el renting se crea una tarea y se manda un correo (una sola vez por fecha). Al renovar, pon la nueva fecha aquí.`,
                    'Días, correos y personas avisadas: parámetro «vehiculo.avisos» (Archivo → Parámetros).',
                    '«En taller»: mientras esté marcado no se pone a nadie; quien lo tenga de habitual elige otro en la app al fichar (o se elige en Control de Repartos). Al quitarlo vuelve solo a su repartidor.',
                    '«Vehículo de baja» lo quita de las listas sin borrar su historial.',
                  ],
                },
              ]}
            />
          ) : f.vacia ? (
            <div className="min-h-[285px] p-3 text-[13px]">No hay ningún vehículo. Pulsa Nuevo para dar de alta el primero.</div>
          ) : (
            <>
              {tab === 'generales' && (
                <div className="grid min-h-[285px] grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 p-1">
                  <GwGroup title="Vehículo" className="flex flex-col gap-1.5">
                    <div className="grid grid-cols-[150px_minmax(0,220px)] items-center gap-2">
                      <span className="gw-label">Tipo</span>
                      <GwSelect value={d.tipo} disabled={ro} onChange={(e) => f.patch({ tipo: e.target.value })}>
                        {TIPOS.map(([v, t]) => (
                          <option key={v} value={v}>
                            {t}
                          </option>
                        ))}
                      </GwSelect>
                      <span className="gw-label">Carga útil (kg)</span>
                      <GwNumber value={d.carga_kg} decimals={0} disabled={ro} onChange={(v) => f.patch({ carga_kg: v })} />
                      <span className="gw-label">Volumen (m³)</span>
                      <GwNumber value={d.volumen_m3} decimals={1} disabled={ro} onChange={(v) => f.patch({ volumen_m3: v })} />
                      <span className="gw-label">Propiedad</span>
                      <GwSelect value={d.propiedad} disabled={ro} onChange={(e) => f.patch({ propiedad: e.target.value })}>
                        <option value="propio">Propio</option>
                        <option value="renting">Renting</option>
                        <option value="alquiler">Alquiler</option>
                      </GwSelect>
                      {d.propiedad !== 'propio' && (
                        <>
                          <span className="gw-label">Empresa de {d.propiedad}</span>
                          <GwInput value={d.renting_empresa ?? ''} disabled={ro} onChange={(e) => f.patch({ renting_empresa: e.target.value || null })} />
                        </>
                      )}
                      <span className="gw-label">Compañía de seguro</span>
                      <GwInput value={d.seguro_compania ?? ''} disabled={ro} onChange={(e) => f.patch({ seguro_compania: e.target.value || null })} />
                      <span className="gw-label">Nº de póliza</span>
                      <GwInput value={d.seguro_poliza ?? ''} disabled={ro} onChange={(e) => f.patch({ seguro_poliza: e.target.value || null })} />
                    </div>
                  </GwGroup>
                  <GwGroup title={`Vencimientos (aviso ${avisar} días antes)`} className="flex flex-col gap-1.5">
                    {fecha('itv_hasta', 'ITV válida hasta')}
                    {fecha('seguro_hasta', 'Seguro hasta')}
                    {fecha('revision_proxima', 'Próxima revisión')}
                    {d.propiedad !== 'propio' && fecha('renting_hasta', `Fin de ${d.propiedad}`)}
                  </GwGroup>
                </div>
              )}
              {tab === 'uso' && (f.mode === 'alta' ? <div className="min-h-[285px] p-3 text-[13px]">Acepta el alta del vehículo para ver dónde se usa.</div> : <UsoVehiculo codigo={f.registro.codigo} />)}
              {tab === 'obs' && (
                <ObsImagen nombre="vehículo" tituloImagen observaciones={d.observaciones} imagenUrl={d.imagen_url} imagenModo={d.imagen_modo} editing={f.editing} onChange={(p) => f.patch(p)} />
              )}
            </>
          )}
        </GwTabs>
      </div>

      <BarraFicha
        f={f}
        ruta="/vehiculos"
        tabla="vehiculo"
        titulo="Buscar Vehículo"
        columnas={[
          { key: 'codigo', label: 'Código', width: 80 },
          { key: 'matricula', label: 'Matrícula', width: 120 },
          { key: 'descripcion', label: 'Marca y modelo' },
        ]}
        buscarEn={['codigo', 'matricula', 'descripcion']}
        onDelete={borrar}
      />
    </div>
  )
}

/** Repartidores que lo tienen como habitual, y últimos repartos hechos con él. */
function UsoVehiculo({ codigo }: { codigo: string }) {
  const [reps, setReps] = useState<{ codigo: string; nombre: string }[]>([])
  const [repartos, setRepartos] = useState<{ numero: number; fecha: string; ruta_codigo: string | null; repartidor: string | null; manual: boolean }[]>([])

  useEffect(() => {
    supabase.from('repartidor').select('codigo, nombre').eq('vehiculo_codigo', codigo).order('codigo').then(({ data }) => setReps((data ?? []) as typeof reps))
    supabase
      .from('reparto')
      .select('numero, fecha, ruta_codigo, vehiculo_manual, rp:repartidor_codigo(nombre)')
      .eq('vehiculo_codigo', codigo)
      .order('fecha', { ascending: false })
      .limit(30)
      .then(({ data }) =>
        setRepartos(
          ((data ?? []) as unknown as { numero: number; fecha: string; ruta_codigo: string | null; vehiculo_manual: boolean; rp: { nombre: string } | null }[]).map((r) => ({
            numero: r.numero,
            fecha: r.fecha,
            ruta_codigo: r.ruta_codigo,
            repartidor: r.rp?.nombre ?? null,
            manual: r.vehiculo_manual,
          })),
        ),
      )
  }, [codigo])

  return (
    <div className="grid min-h-[285px] grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-3 p-1">
      <GwGroup title="Habitual de los repartidores">
        <div className="h-[230px] overflow-y-auto border border-[var(--gw-border)] bg-white">
          <table className="gw-grid">
            <tbody>
              {reps.map((r) => (
                <tr key={r.codigo}>
                  <td style={{ width: 50 }}>{r.codigo}</td>
                  <td className="truncate">{r.nombre}</td>
                </tr>
              ))}
              <FilasVacias cols={2} ocupadas={reps.length} total={9} />
            </tbody>
          </table>
        </div>
      </GwGroup>
      <GwGroup title="Últimos repartos">
        <div className="h-[230px] overflow-y-auto border border-[var(--gw-border)] bg-white">
          <table className="gw-grid">
            <thead className="sticky top-0">
              <tr>
                <th style={{ width: 85 }}>Fecha</th>
                <th style={{ width: 45 }}>Ruta</th>
                <th>Repartidor</th>
              </tr>
            </thead>
            <tbody>
              {repartos.map((r) => (
                <tr key={r.numero} title={r.manual ? 'Vehículo elegido a mano' : 'Vehículo puesto automáticamente'}>
                  <td>{r.fecha.split('-').reverse().join('/')}</td>
                  <td>{r.ruta_codigo}</td>
                  <td className="truncate">
                    {r.repartidor}
                    {r.manual ? ' ✎' : ''}
                  </td>
                </tr>
              ))}
              <FilasVacias cols={3} ocupadas={repartos.length} total={8} />
            </tbody>
          </table>
        </div>
      </GwGroup>
    </div>
  )
}

/** Desplegable de vehículos activos (para «Vehículo habitual» del repartidor y en Control de Repartos). */
export function SelectorVehiculo({
  value,
  onChange,
  disabled,
  className = '',
  vacio = '— Sin vehículo —',
  repartidor,
}: {
  value: string | null | undefined
  onChange: (v: string | null) => void
  disabled?: boolean
  className?: string
  vacio?: string
  /** Ficha de repartidor: los vehículos que ya son el habitual de OTRO repartidor salen marcados y no se pueden elegir. */
  repartidor?: string
}) {
  const vehiculos = useVehiculos()
  const [duenos, setDuenos] = useState<Record<string, string>>({})
  useEffect(() => {
    if (repartidor === undefined) return
    void supabase
      .from('repartidor')
      .select('codigo, nombre, nombre_corto, vehiculo_codigo')
      .not('vehiculo_codigo', 'is', null)
      .then(({ data }) =>
        setDuenos(
          Object.fromEntries(
            ((data ?? []) as { codigo: string; nombre: string; nombre_corto: string | null; vehiculo_codigo: string }[])
              .filter((r) => r.codigo !== repartidor)
              .map((r) => [r.vehiculo_codigo, r.nombre_corto || r.nombre]),
          ),
        ),
      )
  }, [repartidor, disabled])
  const actual = value ? vehiculos.find((v) => v.codigo === value) : undefined
  return (
    <GwSelect value={value ?? ''} disabled={disabled} className={className} title="Vehículo" onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{vacio}</option>
      {vehiculos
        .filter((v) => !v.deshabilitado || v.codigo === value)
        .map((v) => (
          <option key={v.codigo} value={v.codigo} disabled={!!duenos[v.codigo] && v.codigo !== value}>
            {v.matricula}
            {v.descripcion ? ` · ${v.descripcion}` : ''}
            {v.deshabilitado ? ' (baja)' : v.en_taller ? ' (en taller)' : ''}
            {duenos[v.codigo] ? ` — lo tiene ${duenos[v.codigo]}` : ''}
          </option>
        ))}
      {value && !actual && <option value={value}>{value}</option>}
    </GwSelect>
  )
}

export interface VehiculoLista {
  codigo: string
  matricula: string
  descripcion: string | null
  deshabilitado: boolean
  en_taller: boolean
}

let cacheVehiculos: Promise<VehiculoLista[]> | null = null
export function useVehiculos() {
  const [lista, setLista] = useState<VehiculoLista[]>([])
  useEffect(() => {
    cacheVehiculos ??= Promise.resolve(
      supabase
        .from('vehiculo')
        .select('codigo, matricula, descripcion, deshabilitado, en_taller')
        .order('matricula')
        .then(({ data }) => (data ?? []) as VehiculoLista[]),
    )
    let vivo = true
    cacheVehiculos.then((l) => vivo && setLista(l))
    // La caché dura lo que la pantalla: al volver a entrar se recarga (por si se dio de alta uno).
    return () => {
      vivo = false
      cacheVehiculos = null
    }
  }, [])
  return lista
}
