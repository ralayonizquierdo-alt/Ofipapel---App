import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { DoorOpen, ExternalLink, Monitor, RefreshCw, Smartphone, Tablet } from 'lucide-react'
import { GwOperativa } from '../../components/gw/GwOperativa'
import { WEB_NUEVA_URL } from '../../lib/webNueva'

// Web → Vista previa (web nueva, en pruebas): la web de pruebas dentro del ERP, a tamaño de
// ordenador, tableta o móvil. La web solo deja que la enmarque el ERP (frame-ancestors).

const ANCHOS = [
  { id: 'pc', etiqueta: 'Ordenador', ancho: '100%', icono: Monitor },
  { id: 'tableta', etiqueta: 'Tableta', ancho: '820px', icono: Tablet },
  { id: 'movil', etiqueta: 'Móvil', ancho: '390px', icono: Smartphone },
] as const

export function VistaPreviaWebPage() {
  const navigate = useNavigate()
  const [ancho, setAncho] = useState<(typeof ANCHOS)[number]['id']>('pc')
  const [clave, setClave] = useState(0)
  const [ayuda, setAyuda] = useState(false)
  const actual = ANCHOS.find((a) => a.id === ancho)!

  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5 text-[13px]">
      <div className="flex flex-none flex-wrap items-center gap-1">
        {ANCHOS.map((a) => (
          <button key={a.id} type="button" className={`gw-btn h-[26px] ${ancho === a.id ? 'bg-[#91c9f7] font-bold' : ''}`} onClick={() => setAncho(a.id)}>
            <a.icono size={14} /> {a.etiqueta}
          </button>
        ))}
        <button type="button" className="gw-btn h-[26px]" onClick={() => setClave((k) => k + 1)} title="Vuelve a cargar la web con los últimos cambios">
          <RefreshCw size={14} /> Recargar
        </button>
        <a className="gw-btn h-[26px]" href={WEB_NUEVA_URL} target="_blank" rel="noreferrer">
          <ExternalLink size={14} /> Abrir en otra pestaña
        </a>
        <button type="button" className="gw-btn h-[26px]" onClick={() => navigate('/web/contenidos')}>
          Contenidos
        </button>
        <button type="button" className="gw-btn h-[26px]" onClick={() => navigate('/web/catalogo-web')}>
          Catálogo web
        </button>
        <span className="text-[12px] text-[#b05a00]">Sitio de PRUEBAS (Google no lo indexa). ofipapel.net no cambia.</span>
        <button type="button" className="gw-btn ml-auto h-[26px]" onClick={() => setAyuda((v) => !v)}>
          {ayuda ? 'Ocultar operativa' : 'Operativa'}
        </button>
        <button type="button" className="gw-btn h-[26px]" onClick={() => navigate('/')}>
          <DoorOpen size={14} /> Salir
        </button>
      </div>
      {ayuda && (
        <div className="flex-none border border-[var(--gw-border-light)] p-1">
          <GwOperativa
            bloques={[
              {
                titulo: 'Vista previa',
                pasos: ['Cambia algo en Contenidos o en Catálogo web y pulsa «Guardar».', 'Vuelve aquí y pulsa «Recargar».', 'Usa «Móvil» o «Tableta» para ver cómo queda en pantallas pequeñas.'],
                notas: ['Si sale en blanco, pulsa «Abrir en otra pestaña»: puede que el sitio de pruebas aún no esté creado o se esté publicando.'],
              },
            ]}
          />
        </div>
      )}
      <div className="flex min-h-0 flex-1 justify-center overflow-auto bg-[#e6e6e6] p-1">
        <iframe
          key={clave}
          title="Vista previa de la web nueva"
          src={`${WEB_NUEVA_URL}/?vista=previa&t=${clave}`}
          className="h-full border border-[#999] bg-white"
          style={{ width: actual.ancho, maxWidth: '100%' }}
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
    </div>
  )
}
