// Gestor de Pedidos 2.0 → Albaranes a clientes (PDF): SOLO para consultar (Rober, 10/12/2026; notas 525-528).
// Los PDF llegan solos desde \\SERVER-OFIPAPEL\Aplicaciones\PDF_ALBARANES\<código cliente>\ (programa del PC →
// albaranes-pdf-ingesta) y el ERP deja un borrador en compras@ con todos ellos. Aquí ni se suben ni se envían:
// se ve qué borradores se han creado, para quién, con qué PDF y si alguno ha fallado.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'

interface Envio {
  id: number
  cliente_codigo: string
  cliente_nombre: string | null
  para: string
  asunto: string
  archivos: { ruta: string; nombre: string; bytes: number }[]
  estado: string
  creado_en: string
  borrador_enlace: string | null
  error: string | null
}

const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`

export function AlbaranesPdf() {
  const [envios, setEnvios] = useState<Envio[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('fn_albaran_pdf_lista')
    if (e) return setError(e.message)
    setEnvios((data ?? []) as Envio[])
  }, [])
  useEffect(() => {
    void cargar()
  }, [cargar])

  async function ver(ruta: string) {
    const { data, error: e } = await supabase.storage.from('albaranes_pdf').createSignedUrl(ruta, 300)
    if (e || !data) return setError(e?.message ?? 'No se ha podido abrir el PDF.')
    window.open(data.signedUrl, '_blank', 'noopener')
  }

  return (
    <section className="space-y-3 rounded-2xl border border-[#e1e7f3] bg-white p-4 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
      <h2 className="text-[18px] font-bold">Albaranes a clientes (PDF)</h2>
      <p className="text-[14px] text-[#5b6680]">
        Los PDF que se guardan en PDF_ALBARANES\&lt;código del cliente&gt; del servidor acaban en un borrador de correo en compras@ con todos ellos.
        Ábrelo en tu correo, revísalo y envíalo tú. Aquí solo se consulta.
      </p>
      {error && <p role="alert" className="text-[14px] font-bold text-[#c42b1c]">{error}</p>}
      {envios === null && !error && <p className="text-[14px] text-[#5b6680]">Cargando…</p>}
      {envios?.length === 0 && <p className="text-[14px] text-[#5b6680]">Todavía no ha llegado ninguno.</p>}
      <ul className="divide-y divide-[#eef2f8]">
        {envios?.map((x) => {
          const peso = x.archivos.reduce((s, a) => s + (a.bytes ?? 0), 0)
          return (
            <li key={x.id} className="space-y-1 py-3 text-[14px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{x.cliente_nombre ?? x.cliente_codigo}</span>
                <span className="text-[#5b6680]">→ {x.para || 'sin destinatario (ponlo en el borrador)'}</span>
                <span className="text-[#5b6680]">· {x.archivos.length} PDF · {mb(peso)}</span>
                <span className="ml-auto">
                  {x.estado === 'borrador' && <span className="rounded-full bg-[#e3f6ea] px-3 py-1 font-semibold text-[#17773a]">Borrador en compras@</span>}
                  {x.estado === 'subiendo' && <span className="rounded-full bg-[#eef3ff] px-3 py-1 font-semibold text-[#1f3a93]">Subiendo…</span>}
                  {x.estado === 'error' && <span className="rounded-full bg-[#fde8e6] px-3 py-1 font-semibold text-[#c42b1c]">Ha fallado</span>}
                  {!['borrador', 'subiendo', 'error'].includes(x.estado) && <span className="rounded-full bg-[#eef2f8] px-3 py-1 text-[#5b6680]">{x.estado}</span>}
                </span>
              </div>
              <div className="text-[#5b6680]">
                {x.asunto} · {new Date(x.creado_en).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}
                {x.borrador_enlace && (
                  <>
                    {' · '}
                    <a href={x.borrador_enlace} target="_blank" rel="noopener noreferrer" className="text-[#1f3a93] underline">
                      Abrir el borrador
                    </a>
                  </>
                )}
              </div>
              {x.estado === 'error' && x.error && <div className="text-[13px] font-semibold text-[#c42b1c]">{x.error} (los PDF siguen en la carpeta: se reintenta solo)</div>}
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {x.archivos.map((a) => (
                  <button key={a.ruta} type="button" onClick={() => void ver(a.ruta)} className="text-[13px] text-[#1f3a93] underline">
                    {a.nombre}
                  </button>
                ))}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
