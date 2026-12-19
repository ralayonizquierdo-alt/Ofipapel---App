// Catálogos y ofertas (Ventas): una sola pantalla con dos pestañas.
//  · Catálogos: de una familia (precios de la tarifa) o de temporada (Excel del año, como el Escolar).
//  · Ofertas: artículos elegidos con precio especial o descuento, para imprimir o mandar en PDF, WhatsApp o correo.
import { BookOpen, Tag } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { CatalogosImpresosPage } from './CatalogosImpresosPage'
import { OfertasDemandaPage } from './OfertasDemandaPage'

const PESTANAS = [
  { clave: 'catalogos', rotulo: 'Catálogos', icono: BookOpen },
  { clave: 'ofertas', rotulo: 'Ofertas', icono: Tag },
] as const

export function CatalogosOfertasPage() {
  const [params, setParams] = useSearchParams()
  const activa = params.get('pestana') === 'ofertas' ? 'ofertas' : 'catalogos'
  return (
    <div className="flex flex-col gap-4 p-4">
      <div role="tablist" aria-label="Catálogos y ofertas" className="flex flex-wrap gap-2">
        {PESTANAS.map(({ clave, rotulo, icono: Icono }) => (
          <button
            key={clave}
            type="button"
            role="tab"
            aria-selected={activa === clave}
            onClick={() => setParams(clave === 'catalogos' ? {} : { pestana: clave }, { replace: true })}
            className={`flex h-11 items-center gap-2 rounded-full border px-5 text-[15px] font-semibold ${activa === clave ? 'border-[#1d3a8a] bg-[#1d3a8a] text-white' : 'border-[#d5dcec] bg-white text-[#1d3a8a] hover:bg-[#f1f5fd]'}`}
          >
            <Icono size={17} aria-hidden /> {rotulo}
          </button>
        ))}
      </div>
      {/* Las dos se quedan montadas: cambiar de pestaña no pierde lo que se estaba haciendo en la otra. */}
      <div hidden={activa !== 'catalogos'}><CatalogosImpresosPage /></div>
      <div hidden={activa !== 'ofertas'}><OfertasDemandaPage /></div>
    </div>
  )
}
