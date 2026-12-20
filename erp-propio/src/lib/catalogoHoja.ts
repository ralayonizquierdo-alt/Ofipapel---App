// Catálogo impreso (el Escolar): HTML A4 de muchas páginas, listo para imprimir o guardar como PDF.
// Mismo diseño que las hojas de oferta. Los artículos salen exactamente en el orden del Excel.
import { esc, fuentesCss, lemaHtml, nombreBonito, TREBOL, type ContactoOferta } from './ofertaHoja'

export interface LineaCatalogo {
  orden: number
  codigo: string
  precio: number | null
  nombre: string | null
  encontrado: boolean
  de_baja: boolean
  imagen: string | null
  /** Precio de oferta puesto a mano. Vacío = el del Excel. */
  precio_oferta?: number | null
  /** Catálogo por familia: nombre de la subfamilia, que hace de título de sección. */
  seccion?: string | null
}
export interface DatosCatalogo { titulo: string; subtitulo?: string | null; llamada?: string | null; valida_hasta?: string | null; portada_url?: string | null; por_fila: number }
export interface SeccionCatalogo { codigo: string; nombre: string; lineas: LineaCatalogo[] }

// El Excel de gerencia ya viene en el orden del catálogo (rotuladores, lápices, ceras, bolígrafos…) y ese orden
// NO se toca. Las secciones salen de la primera palabra de la descripción («ROTULADOR Carioca…» → «Rotuladores»):
// cada vez que cambia empieza una sección. Los grupos de menos de 4 artículos seguidos se juntan en una sola
// sección con los nombres unidos («Punzones · Palillos · Rodillos»), para no llenar la página de títulos.
const ACENTOS: Record<string, string> = {
  boligrafos: 'bolígrafos', lapices: 'lápices', temperas: 'témperas', compas: 'compases', liquidos: 'líquidos', plasticos: 'plásticos',
  dossieres: 'dossiers', cutteres: 'cúteres', laminas: 'láminas', indices: 'índices', marcapaginas: 'marcapáginas', portatodos: 'portatodos',
}
function plural(palabra: string): string {
  let p = palabra.toLowerCase().replace(/[^a-záéíóúüñ]/g, '')
  if (!p) return 'Otros'
  if (p.endsWith('z')) p = p.slice(0, -1) + 'ces'
  else if (!p.endsWith('s')) p += /[aeiouáéíóú]$/.test(p) ? 's' : 'es'
  p = ACENTOS[p] ?? p
  return p[0].toUpperCase() + p.slice(1)
}
const MIN_SECCION = 4

/** Parte las líneas en secciones sin perder ni mover ninguna. */
export function seccionesCatalogo(lineas: LineaCatalogo[]): SeccionCatalogo[] {
  const tramos: { nombre: string; lineas: LineaCatalogo[] }[] = []
  for (const l of [...lineas].sort((a, b) => a.orden - b.orden)) {
    const propia = (l.seccion ?? '').trim()
    const nombre = propia ? propia[0].toUpperCase() + propia.slice(1).toLowerCase() : plural((l.nombre ?? '').trim().split(/\s+/)[0] ?? '')
    const ultimo = tramos[tramos.length - 1]
    if (ultimo && ultimo.nombre === nombre) ultimo.lineas.push(l)
    else tramos.push({ nombre, lineas: [l] })
  }
  const secciones: SeccionCatalogo[] = []
  let cortos: typeof tramos = []
  const cerrarCortos = () => {
    if (!cortos.length) return
    const nombres = [...new Set(cortos.map((t) => t.nombre))]
    secciones.push({ codigo: String(secciones.length), nombre: nombres.slice(0, 4).join(' · ') + (nombres.length > 4 ? ' y más' : ''), lineas: cortos.flatMap((t) => t.lineas) })
    cortos = []
  }
  for (const t of tramos) {
    if (t.lineas.length < MIN_SECCION) { cortos.push(t); continue }
    cerrarCortos()
    secciones.push({ codigo: String(secciones.length), nombre: t.nombre, lineas: t.lineas })
  }
  cerrarCortos()
  return secciones
}

type Bloque = { titulo: string; sigue: boolean } | { fila: LineaCatalogo[] }

// Medidas en mm: de ellas sale cuántas filas caben en cada página (no se deja al navegador).
const ALTO_CUERPO = 252
const ALTO_TITULO = 11
const HUECO = 3
const ALTO_FILA: Record<number, number> = { 3: 62, 4: 48.4, 5: 40 }

export function paginasCatalogo(secciones: SeccionCatalogo[], porFila: number): Bloque[][] {
  const altoFila = ALTO_FILA[porFila] ?? ALTO_FILA[4]
  const paginas: Bloque[][] = []
  let pag: Bloque[] = []
  let libre = ALTO_CUERPO
  const nueva = () => { if (pag.length) paginas.push(pag); pag = []; libre = ALTO_CUERPO }
  const cabe = (alto: number) => libre >= alto
  for (const s of secciones) {
    const filas: LineaCatalogo[][] = []
    for (let i = 0; i < s.lineas.length; i += porFila) filas.push(s.lineas.slice(i, i + porFila))
    // El título nunca se queda solo al pie de la página: va con su primera fila.
    if (!cabe(ALTO_TITULO + HUECO + altoFila + HUECO)) nueva()
    pag.push({ titulo: s.nombre, sigue: false }); libre -= ALTO_TITULO + HUECO
    for (const f of filas) {
      if (!cabe(altoFila)) {
        nueva()
        pag.push({ titulo: s.nombre, sigue: true }); libre -= ALTO_TITULO + HUECO
      }
      pag.push({ fila: f }); libre -= altoFila + HUECO
    }
  }
  nueva()
  return paginas
}

// Trébol de cuatro hojas en corazón, de trazo fino, como la filigrana de la cabecera.
const HOJA = 'M0 0C-14-10-22-22-14-30C-8-36 0-32 0-26C0-32 8-36 14-30C22-22 14-10 0 0Z'
const hojas = (extra: string, escala = 1) => [45, 135, 225, 315].map((g) => `<path transform="rotate(${g}) scale(${escala})" d="${HOJA}" ${extra}/>`).join('')
const ADORNO_SECCION = `<svg class="fsec" viewBox="-44 -44 130 88" aria-hidden="true">
<g transform="rotate(-12)">${hojas('fill="#EAF7D9" stroke="#3DAF3D" stroke-width="2.4" stroke-linejoin="round"')}${hojas('fill="none" stroke="#8DC41E" stroke-width="1.6"', 0.6)}</g>
<g transform="translate(60 -22) rotate(20) scale(.38)">${hojas('fill="#8DC41E"')}</g>
<g transform="translate(68 22) rotate(-8) scale(.26)">${hojas('fill="none" stroke="#3DAF3D" stroke-width="5"')}</g></svg>`
const ONDA_SECCION = `<svg class="osec" viewBox="0 0 200 20" preserveAspectRatio="none" aria-hidden="true">
<path d="M0 12C40 12 70 3 110 6S170 16 200 9" fill="none" stroke="#8DC41E" stroke-width="1.6" vector-effect="non-scaling-stroke"/>
<path d="M0 14C45 15 80 7 120 10S175 17 200 13" fill="none" stroke="#3DAF3D" stroke-width=".8" vector-effect="non-scaling-stroke" opacity=".7"/>
<path d="M0 12C40 12 70 3 110 6S170 16 200 9V20H0Z" fill="#8DC41E" opacity=".08"/></svg>`

function precioHtml(v: number | null): string {
  if (v == null || !(v > 0)) return '<span class="dec">Consultar</span>'
  const [ent, dec] = v.toFixed(2).split('.')
  return `<span class="ent">${Number(ent).toLocaleString('es-ES')}</span><span class="dec">,${dec} €</span>`
}

export function htmlCatalogo(c: DatosCatalogo, lineas: LineaCatalogo[], contacto: ContactoOferta, base: string): string {
  const porFila = [3, 4, 5].includes(c.por_fila) ? c.por_fila : 4
  const paginas = paginasCatalogo(seccionesCatalogo(lineas), porFila)
  const total = paginas.length + 1

  const enOferta = (l: LineaCatalogo) => l.precio_oferta != null && l.precio_oferta > 0 && l.precio != null && l.precio_oferta < l.precio
  const valida = c.valida_hasta ? `Válido hasta el ${c.valida_hasta.slice(0, 10).split('-').reverse().join('/')}` : ''
  const tarjeta = (l: LineaCatalogo) => `<article class="art">
  <div class="foto">${l.imagen ? `<img src="${esc(l.imagen)}" alt="" loading="eager">` : `<div class="sinfoto">${TREBOL('ts')}</div>`}</div>
  <h3 class="nom">${esc(nombreBonito(l.nombre) || l.codigo)}</h3>
  <div class="pieart"><span class="ref">${esc(l.codigo)}</span>${enOferta(l) ? `<s>${(l.precio as number).toFixed(2).replace('.', ',')}</s><span class="pre of">${precioHtml(l.precio_oferta as number)}</span>` : `<span class="pre">${precioHtml(l.precio_oferta && l.precio_oferta > 0 ? l.precio_oferta : l.precio)}</span>`}</div>
  ${enOferta(l) ? '<span class="cinta">Oferta</span>' : ''}
</article>`

  const dato = (r: string, v?: string) => (v?.trim() ? `<div><span>${r}</span><b>${esc(v)}</b></div>` : '')
  const portada = c.portada_url?.trim() ? `<section class="pag portada-img"><img src="${esc(c.portada_url.trim().startsWith('/') ? base + c.portada_url.trim() : c.portada_url.trim())}" alt="Portada"></section>` : `<section class="pag portada">${TREBOL('marca-agua')}
  <div class="pbanda"><img class="fondo" src="${base}/marca/cabecera-trebol.jpg" alt=""><div class="plogo"><img src="${base}/marca/logo-ofipapel.png" alt="Ofipapel"></div></div>
  <div class="ptit"><p class="psobre">Catálogo</p><h1>${esc(c.titulo.replace(/^cat[aá]logo\s+/i, '') || c.titulo)}</h1>${c.subtitulo?.trim() ? `<p class="panio">${esc(c.subtitulo)}</p>` : ''}${lemaHtml(contacto.lema, 'plema')}${c.llamada?.trim() ? `<p class="pllamada">${esc(c.llamada)}</p>` : ''}${valida ? `<p class="pvalida">${valida}</p>` : ''}</div>
  <div class="pcontacto">${dato('Teléfono', contacto.telefono)}${dato('WhatsApp', contacto.whatsapp)}${dato('Correo', contacto.correo)}${dato('Tienda', contacto.web)}${dato('Dirección', contacto.direccion)}</div>
  <p class="pfranja"></p></section>`

  const cuerpo = paginas
    .map((p, i) => {
      const bloques = p
        .map((b) => ('titulo' in b
          ? `<h2 class="sec">${ADORNO_SECCION}<span>${esc(b.titulo)}</span>${b.sigue ? '<em>continúa</em>' : ''}${ONDA_SECCION}</h2>`
          : `<div class="fila">${b.fila.map(tarjeta).join('')}</div>`))
        .join('')
      return `<section class="pag f${porFila}">${TREBOL('marca-agua')}
  <header class="cab2"><img class="tira" src="${base}/marca/cabecera-trebol.jpg" alt=""><i class="funde"></i><b>${esc(c.titulo)}${c.subtitulo?.trim() ? ` · ${esc(c.subtitulo)}` : ''}</b><span>${esc(c.llamada?.trim() || contacto.web || '')}</span></header>
  <div class="cuerpo">${bloques}</div>
  <p class="legal">Precios en euros por unidad. IGIC no incluido. Válidos salvo error tipográfico y hasta fin de existencias. Las fotografías son orientativas.${valida ? ` ${valida}.` : ''}<span>${i + 2} / ${total}</span></p>
</section>`
    })
    .join('')

  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(c.titulo)}</title><style>
${fuentesCss(base)}
@page{size:A4;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#cfd8cc;font-family:Montserrat,Arial,sans-serif;color:#17241a;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.pag{position:relative;width:210mm;height:297mm;margin:0 auto 6mm;background:#f4f9f1;display:flex;flex-direction:column;overflow:hidden;page-break-after:always;break-after:page}
.pag:last-child{page-break-after:auto;break-after:auto}
.trebol{position:absolute;pointer-events:none}
.marca-agua{width:150mm;height:150mm;right:-55mm;bottom:20mm;fill:#3DAF3D;opacity:.05}
.aro{position:absolute;border-radius:50%;border:.6mm solid rgba(214,240,74,.45)}
.fondo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.cab2{position:relative;flex:none;height:22mm;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;gap:1.6mm;padding:0 10mm;background:#1c6a21;border-bottom:.8mm solid #C5E84A;color:#fff;overflow:hidden}
.cab2 .tira{position:absolute;right:0;top:0;width:84mm;height:auto}
.cab2 .funde{position:absolute;top:0;bottom:0;right:44mm;width:41mm;background:linear-gradient(90deg,#1c6a21 0%,#1c6a21 12%,rgba(28,106,33,0))}
.cab2 b{position:relative;font-size:9.4pt;font-weight:600;letter-spacing:.22em;text-transform:uppercase}
.cab2 span{position:relative;font-size:7.8pt;font-weight:600;letter-spacing:.08em;color:#EAFB86}
.cuerpo{position:relative;flex:1;min-height:0;padding:4mm 10mm 0;display:flex;flex-direction:column;gap:${HUECO}mm}
.sec{position:relative;flex:none;height:${ALTO_TITULO}mm;display:flex;align-items:center;gap:2.5mm;font-size:13pt;font-weight:600;color:#1A5C1A;letter-spacing:-.005em}
.sec .fsec{flex:none;height:11mm;width:16.2mm;margin-right:-1mm}
.sec span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-bottom:.6mm;border-bottom:.7mm solid #D6F04A}
.sec em{flex:none;font-style:normal;font-size:6.4pt;font-weight:500;letter-spacing:.2em;text-transform:uppercase;color:#7c8a7e}
.sec .osec{flex:1;min-width:8mm;height:7mm;align-self:center}
.fila{flex:none;display:grid;grid-template-columns:repeat(${porFila},minmax(0,1fr));gap:${HUECO}mm;height:${ALTO_FILA[porFila]}mm}
.art{position:relative;display:flex;flex-direction:column;min-width:0;min-height:0;background:#fff;border-radius:4mm 4mm 4mm 1mm;padding:2mm 2.6mm 2mm;box-shadow:0 .5mm 2mm rgba(13,61,13,.1);overflow:hidden}
.foto{flex:1;min-height:0;display:flex;align-items:center;justify-content:center}
.foto img{max-width:100%;max-height:100%;width:100%;height:100%;object-fit:contain}
.sinfoto{position:relative;height:100%;aspect-ratio:1/1;border-radius:3mm;background:linear-gradient(135deg,#EBF7EB,#f7fbf5)}
.sinfoto .ts{left:22%;top:22%;width:56%;height:56%;fill:#3DAF3D;opacity:.22}
.nom{flex:none;margin-top:1.2mm;height:6.2mm;font-size:6.6pt;font-weight:600;line-height:3.1mm;color:#17241a;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.pieart{flex:none;margin-top:1mm;display:flex;justify-content:space-between;align-items:center;gap:1.5mm}
.ref{font-size:6pt;font-weight:600;letter-spacing:.03em;color:#55615a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pre{flex:none;white-space:nowrap;color:#0d3d0d;background:#EAFB86;border-radius:99mm;padding:.2mm 2.4mm 0;display:flex;align-items:baseline}
.pre.of{background:#F5A623;color:#fff}
.pieart s{margin-left:auto;font-size:5.8pt;color:#9aa69c}
.pieart .ref{flex:1;min-width:0}
.cinta{position:absolute;top:2.6mm;left:-7.5mm;width:26mm;text-align:center;transform:rotate(-45deg);background:#F5A623;color:#fff;font-size:5.6pt;font-weight:700;letter-spacing:.14em;text-transform:uppercase;padding:.6mm 0}
.pre .ent{font-size:11.5pt;font-weight:700;letter-spacing:-.02em}
.pre .dec{font-size:6.6pt;font-weight:600;margin-left:.2mm}
.f3 .nom{font-size:7.6pt;line-height:3.6mm;height:7.2mm}.f3 .pre .ent{font-size:13.5pt}.f3 .ref{font-size:6.6pt}
.f5 .nom{font-size:6pt;line-height:2.8mm;height:5.6mm}.f5 .pre .ent{font-size:10pt}.f5 .ref{font-size:5.4pt}
.legal{flex:none;margin-top:auto;background:#1c6a21;color:rgba(255,255,255,.9);font-size:5.7pt;font-weight:400;line-height:1.5;padding:2.2mm 10mm;display:flex;justify-content:space-between;gap:8mm}
.legal span{flex:none;letter-spacing:.14em;color:#D6F04A;font-weight:600}
.portada-img{background:#fff}.portada-img img{width:100%;height:100%;object-fit:fill;display:block}
.portada{background:#f4f9f1;color:#17241a}
.pbanda{position:relative;flex:none;height:112mm;overflow:hidden;background:#1f6f22;padding:20mm 18mm}
.plogo{position:relative;display:inline-block;background:#fff;border-radius:6mm 6mm 6mm 1.5mm;padding:5mm 7mm;box-shadow:0 2mm 8mm rgba(0,0,0,.18)}
.plogo img{display:block;height:24mm}
.ptit{position:relative;margin-top:auto;padding:0 18mm}
.psobre{display:inline-block;background:#D6F04A;color:#0d3d0d;font-size:10pt;font-weight:700;letter-spacing:.3em;text-transform:uppercase;padding:2mm 5.5mm 1.8mm;border-radius:99mm}
.ptit h1{font-size:64pt;font-weight:700;line-height:1;letter-spacing:-.025em;margin-top:6mm;color:#0d3d0d}
.panio{font-size:30pt;font-weight:300;margin-top:3mm;color:#3DAF3D}
.plema{margin-top:8mm;font-size:15pt;line-height:1;padding-left:5mm;border-left:1mm solid #8DC41E}
.plema span{font-weight:400;letter-spacing:.2em;text-transform:uppercase;color:#237523}
.plema b{font-size:22pt;font-weight:700;color:#8DC41E;margin-left:1mm}
.pllamada{display:inline-block;margin-top:9mm;background:#1A5C1A;color:#fff;font-size:13pt;font-weight:700;padding:3mm 7mm;border-radius:99mm;box-shadow:0 1.2mm 4mm rgba(13,61,13,.25)}
.pvalida{margin-top:4mm;font-size:9pt;font-weight:500;letter-spacing:.14em;text-transform:uppercase;color:#55615a}
.pcontacto{position:relative;margin:14mm 18mm 12mm;padding-top:5mm;border-top:.6mm solid #8DC41E;display:flex;flex-wrap:wrap;gap:3mm 9mm}
.pcontacto div{display:flex;flex-direction:column;gap:.8mm}
.pcontacto span{font-size:6pt;font-weight:600;letter-spacing:.24em;text-transform:uppercase;color:#3DAF3D}
.pcontacto b{font-size:9.5pt;font-weight:600}
.pfranja{flex:none;height:9mm;background:#1c6a21;border-top:.8mm solid #C5E84A}
@media print{html,body{background:#f4f9f1}.pag{margin:0}}
</style></head><body>${portada}${cuerpo}</body></html>`
}
