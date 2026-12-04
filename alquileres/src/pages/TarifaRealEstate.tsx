import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Printer } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import PageHeader from '../components/ui/PageHeader'
import Operativa from '../components/Operativa'
import { OPERATIVA_TARIFA_RE } from '../lib/operativas'
import { formatDate, today } from '../lib/dateUtils'
import { aniosLista, hojasLista } from '../lib/tarifaRealEstate'
import { CSS, Hoja, PRINT_CSS } from '../components/HojaRealEstate'

/**
 * Lista de precios para Real Estate, como el Excel de Luis «TARIFA ALQUILERES
 * (Reale State)»: dos listas por cara de A4 apaisado —verano e invierno en la
 * primera, las ofertas de dos en dos en las siguientes—, con sus colores.
 *
 * Lo que se ve en pantalla es lo mismo que se imprime: las hojas se pintan en
 * milímetros con el CSS de abajo, y al imprimir se copian tal cual a un marco
 * aparte (como «Imprimir / PDF para la agencia» de Comparar con Booking), así
 * que la pantalla de la app no entra en el papel.
 */

export default function TarifaRealEstate() {
  const { prices, offerPrices, apartments } = useData()
  const anios = aniosLista(prices)
  const [anio, setAnio] = useState<number | null>(null)
  const year = anio ?? anios[0] ?? new Date().getFullYear()
  const hojas = hojasLista(prices, offerPrices, apartments, year)
  const revisado = formatDate(today()).replace(/\/(\d{2})(\d{2})$/, '/$2')

  // En pantalla las hojas se encogen para caber a lo ancho (en el móvil, la
  // hoja entera a la vista); en el papel van a su tamaño.
  const caja = useRef<HTMLDivElement>(null)
  const papel = useRef<HTMLDivElement>(null)
  const [escala, setEscala] = useState(1)
  useLayoutEffect(() => {
    const mide = () => {
      if (!caja.current) return
      const anchoHoja = 297 * 96 / 25.4
      setEscala(Math.min(1, caja.current.clientWidth / anchoHoja))
    }
    mide()
    window.addEventListener('resize', mide)
    return () => window.removeEventListener('resize', mide)
  }, [])
  useEffect(() => () => document.getElementById('imprimir-real-estate')?.remove(), [])

  function imprime() {
    if (!papel.current) return
    const html = `<!doctype html><html lang="es"><head><meta charset="utf-8">`
      + `<title>Tarifa alquileres ${year}-${year + 1} (Real Estate)</title>`
      + `<style>${CSS}${PRINT_CSS}</style></head><body>${papel.current.innerHTML}</body></html>`
    document.getElementById('imprimir-real-estate')?.remove()
    const marco = document.createElement('iframe')
    marco.id = 'imprimir-real-estate'
    marco.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
    document.body.appendChild(marco)
    const doc = marco.contentDocument!
    doc.open()
    doc.write(html)
    doc.close()
    setTimeout(() => { marco.contentWindow!.focus(); marco.contentWindow!.print() }, 300)
  }

  const altoHoja = 210 * 96 / 25.4
  const caras = hojas.length

  return (
    <div className="p-6">
      <style>{CSS}</style>
      <PageHeader
        title="Lista de precios para Real Estate"
        subtitle={`Como el Excel: dos listas por cara de A4 apaisado · ${caras} ${caras === 1 ? 'cara' : 'caras'}`}
        actions={<>
          <select value={year} onChange={e => setAnio(Number(e.target.value))}
            className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white text-slate-700">
            {anios.map(a => <option key={a} value={a}>Verano {a} · Invierno {a}/{String(a + 1).slice(2)}</option>)}
          </select>
          <button onClick={imprime}
            title="Abre el diálogo de imprimir solo con la lista; ahí se elige la impresora o «Guardar como PDF»"
            className="flex items-center gap-2 px-3 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700">
            <Printer size={16} /> Imprimir / PDF
          </button>
        </>}
      />
      <Operativa titulo="Lista para Real Estate" reglas={OPERATIVA_TARIFA_RE} />

      <div ref={caja} className="w-full space-y-4">
        <div ref={papel} style={{ display: 'none' }}>
          {hojas.map((h, i) => (
            <Hoja key={i} bloques={h} revisado={revisado} />
          ))}
        </div>
        {hojas.length === 0 && (
          <p className="text-sm text-slate-500">No hay tarifa de verano {year} en Precios.</p>
        )}
        {hojas.map((h, i) => (
          <div key={i}>
            <p className="text-xs text-slate-500 mb-1">Cara {i + 1} de {caras}</p>
            <div className="shadow-md border border-slate-300 overflow-hidden"
              style={{ width: 297 * 96 / 25.4 * escala, height: altoHoja * escala }}>
              <div style={{ transform: `scale(${escala})`, transformOrigin: 'top left' }}>
                <Hoja bloques={h} revisado={revisado} />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
