// Barra de stock de cada línea propuesta (Rober, 6/12/2026: «que se entienda mejor el gráfico del mínimo, el máximo y dónde
// estamos»). De izquierda a derecha: lo que hay hoy (color según cómo va), lo que ya viene en camino (rayado) y lo que se va a
// pedir (borde discontinuo). Debajo de la barra, las marcas de mínimo y máximo con su número, y una frase que lo resume.
// Las peticiones de clientes que aún no se han pedido (Rober, 10/12/2026: «si el máximo es 30 y vienen 10, ¿cuántas
// pedirías?») se descuentan: esas unidades salen para el cliente, así que lo que QUEDA es lo que se compara con el máximo.
// Antes la barra no las restaba y decía «pasa del máximo» cuando la propuesta estaba bien.

const uds = (n: number) => Number(n).toLocaleString('de-DE', { maximumFractionDigits: 2 })

interface Props {
  stock: number
  minimo: number
  maximo: number
  camino: number
  pedir: number
  /** Unidades pedidas por clientes que aún no se han pedido al proveedor (salen al llegar). */
  clientes?: number
}

export default function BarraStock({ stock, minimo, maximo, camino, pedir, clientes = 0 }: Props) {
  const hoy = Math.max(0, stock)
  const conCamino = hoy + Math.max(0, camino)
  const reservado = Math.max(0, clientes)
  // Lo que queda en la tienda cuando llega todo y se entrega lo de los clientes.
  const final = Math.max(0, conCamino + Math.max(0, pedir) - reservado)
  const tope = Math.max(maximo * 1.15, final * 1.05, minimo * 1.3, 1)
  const pct = (v: number) => `${Math.max(0, Math.min(100, (v / tope) * 100))}%`

  const estado =
    stock <= 0 ? { color: '#c42b1c', texto: 'Sin stock' }
    : stock < minimo ? { color: '#d97706', texto: 'Por debajo del mínimo' }
    : maximo > 0 && stock > maximo ? { color: '#2563eb', texto: 'Por encima del máximo' }
    : { color: '#15803d', texto: 'Entre mínimo y máximo' }

  const despues =
    pedir <= 0 ? null
    : maximo > 0 && final > maximo ? `con el pedido quedan ${uds(final)} (pasa del máximo)`
    : final < minimo ? `con el pedido quedan ${uds(final)} (sigue bajo mínimo)`
    : `con el pedido quedan ${uds(final)}`

  return (
    <div className="min-w-[170px]" role="img" aria-label={`${estado.texto}: hay ${uds(stock)}, mínimo ${uds(minimo)}, máximo ${uds(maximo)}${camino > 0 ? `, ${uds(camino)} en camino` : ''}${reservado > 0 ? `, ${uds(reservado)} para clientes` : ''}${pedir > 0 ? `, se piden ${uds(pedir)}` : ''}`}>
      <div className="mb-1 flex items-baseline gap-1.5 text-[12px]">
        <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: estado.color }} />
        <b className="tabular-nums" style={{ color: estado.color }}>Hay {uds(stock)}</b>
        <span className="truncate text-[#5b6680]">{estado.texto.toLowerCase()}</span>
      </div>
      <div className="relative h-3.5 overflow-hidden rounded-md bg-[#f1f4fa]">
        {/* zona buena: entre mínimo y máximo */}
        {maximo > minimo && (
          <div className="absolute inset-y-0 bg-[#dcf2e3]" style={{ left: pct(minimo), width: `calc(${pct(maximo)} - ${pct(minimo)})` }} />
        )}
        {/* lo que se va a pedir */}
        {pedir > 0 && (
          <div className="absolute inset-y-[2px] rounded-sm border-2 border-dashed border-[#1d3a8a] bg-[#1d3a8a]/10" style={{ left: pct(Math.max(0, conCamino - reservado)), width: `calc(${pct(final)} - ${pct(Math.max(0, conCamino - reservado))})` }} />
        )}
        {/* en camino */}
        {camino > 0 && (
          <div className="absolute inset-y-0" style={{ left: pct(hoy), width: `calc(${pct(conCamino)} - ${pct(hoy)})`, background: `repeating-linear-gradient(135deg, ${estado.color}66 0 4px, transparent 4px 7px)` }} />
        )}
        {/* stock de hoy */}
        <div className="absolute inset-y-0 left-0 rounded-l-md" style={{ width: pct(hoy), background: estado.color }} />
      </div>
      {/* marcas de mínimo y máximo */}
      <div className="relative h-4 text-[11px] font-semibold tabular-nums text-[#33415f]">
        <span className="absolute top-0 -translate-x-1/2 whitespace-nowrap" style={{ left: pct(minimo) }}>
          <span className="mx-auto block h-1.5 w-px bg-[#33415f]" />mín {uds(minimo)}
        </span>
        {maximo > 0 && (
          <span className="absolute top-0 -translate-x-1/2 whitespace-nowrap" style={{ left: pct(maximo) }}>
            <span className="mx-auto block h-1.5 w-px bg-[#33415f]" />máx {uds(maximo)}
          </span>
        )}
      </div>
      {(camino > 0 || reservado > 0 || despues) && (
        <div className="mt-0.5 text-[11px] leading-tight text-[#5b6680]">
          {camino > 0 && <span>+{uds(camino)} en camino</span>}
          {camino > 0 && reservado > 0 && ' · '}
          {reservado > 0 && <span>−{uds(reservado)} para clientes</span>}
          {(camino > 0 || reservado > 0) && despues && ' · '}
          {despues && <span className="font-semibold text-[#1d3a8a]">{despues}</span>}
        </div>
      )}
    </div>
  )
}
