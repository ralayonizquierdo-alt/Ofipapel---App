// Hoja de oferta a demanda: HTML A4 listo para imprimir o guardar como PDF desde el navegador.
// Copia el estilo de los catálogos de Ofipapel de 2026 (Montserrat + Sacramento) con los verdes de la marca y el trébol del logo.

export interface ArticuloOferta {
  codigo: string
  nombre: string | null
  descripcion: string | null
  familia: string | null
  referencia: string | null
  imagen: string | null
  precio: number | null
  de_baja?: boolean
}

export interface LineaOferta {
  codigo: string
  /** Precio de oferta puesto a mano (sin IGIC). Vacío = el de la tarifa. */
  precio_oferta?: number | null
  /** Descuento en % solo para este artículo. Vacío = el descuento general de la oferta. */
  descuento?: number | null
  /** Nombre propio para la hoja. Vacío = el del artículo. */
  nombre?: string | null
}

export interface DatosOferta {
  titulo: string
  subtitulo?: string | null
  /** Llamada a la acción: «Pídelo por WhatsApp», «Reserva ya el tuyo»… */
  llamada?: string | null
  valida_hasta?: string | null
  /** Descuento general en % sobre la tarifa, para los artículos sin precio ni descuento propio. */
  descuento_pct?: number | null
  por_hoja: number
  nota?: string | null
  lineas: LineaOferta[]
}

export type ContactoOferta = Partial<Record<'telefono' | 'whatsapp' | 'correo' | 'web' | 'direccion' | 'lema', string>>

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** «DESTRUCTORA PAPEL Fellowes 99Ci» → «Destructora Papel Fellowes 99Ci» (como en los catálogos). */
export function nombreBonito(n: string | null | undefined): string {
  return (n ?? '')
    .split(/\s+/)
    .map((p) => (/^[A-ZÁÉÍÓÚÜÑ]{4,}$/.test(p) ? p[0] + p.slice(1).toLowerCase() : p))
    .join(' ')
    .trim()
}

/** Precio de oferta de una línea: el puesto a mano, o la tarifa menos su descuento (el suyo o el general). Null = sin oferta. */
export function precioOfertaLinea(l: LineaOferta, tarifa: number | null | undefined, descuentoGeneral?: number | null): number | null {
  if (l.precio_oferta != null && l.precio_oferta > 0) return l.precio_oferta
  const pct = l.descuento != null && l.descuento > 0 ? l.descuento : descuentoGeneral ?? 0
  if (!(pct > 0 && pct < 100) || !tarifa || !(tarifa > 0)) return null
  return Math.round(tarifa * (100 - pct)) / 100
}

function precioHtml(v: number): string {
  const [ent, dec] = v.toFixed(2).split('.')
  return `<span class="ent">${Number(ent).toLocaleString('es-ES')}</span><span class="dec">,${dec} €</span>`
}

const fechaEs = (iso: string) => {
  const [a, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}

// Trébol de cuatro hojas (el del logo), como adorno.
export const TREBOL = (clase: string) =>
  `<svg class="trebol ${clase}" viewBox="0 0 100 100" aria-hidden="true"><g transform="rotate(18 50 50)"><circle cx="33" cy="33" r="19"/><circle cx="67" cy="33" r="19"/><circle cx="33" cy="67" r="19"/><circle cx="67" cy="67" r="19"/><rect x="40" y="40" width="20" height="20"/></g></svg>`
// Borde inferior ondulado de la cabecera.
export const ONDA = `<svg class="onda" viewBox="0 0 210 12" preserveAspectRatio="none" aria-hidden="true"><path d="M0 12V7c28-7 52-7 82-2s62 8 90 2c16-3 28-5 38-4v9z"/></svg>`

/** El lema, moderno: todo en verde claro y fino, y la última palabra («papel») en lima y negrita. */
export function lemaHtml(lema: string | undefined, clase: string): string {
  const palabras = (lema ?? '').trim().split(/\s+/).filter(Boolean)
  if (!palabras.length) return ''
  const ultima = palabras.pop() as string
  return `<p class="${clase}">${palabras.length ? `<span>${esc(palabras.join(' '))}</span> ` : ''}<b>${esc(ultima)}</b></p>`
}

/** Las letras de los catálogos (Montserrat y Sacramento), servidas por el propio ERP. */
export function fuentesCss(base: string): string {
  const fuente = (peso: number) => `@font-face{font-family:Montserrat;font-weight:${peso};font-display:block;src:url(${base}/fuentes-oferta/montserrat-latin-${peso}-normal.woff2) format('woff2')}`
  return `${[300, 400, 500, 600, 700].map(fuente).join('\n')}
@font-face{font-family:Sacramento;font-weight:400;font-display:block;src:url(${base}/fuentes-oferta/sacramento-latin-400-normal.woff2) format('woff2')}`
}

export function htmlHojaOferta(o: DatosOferta, articulos: ArticuloOferta[], contacto: ContactoOferta, base: string): string {
  const porCodigo = new Map(articulos.map((a) => [a.codigo, a]))
  const filas = o.lineas.map((l) => ({ l, a: porCodigo.get(l.codigo) })).filter((x): x is { l: LineaOferta; a: ArticuloOferta } => !!x.a)
  const porHoja = [4, 6, 8, 10].includes(o.por_hoja) ? o.por_hoja : 8
  const paginas: (typeof filas)[] = []
  for (let i = 0; i < filas.length; i += porHoja) paginas.push(filas.slice(i, i + porHoja))
  if (!paginas.length) paginas.push([])
  const valida = o.valida_hasta ? `Válida hasta el ${fechaEs(o.valida_hasta)}` : ''

  const tarjeta = ({ l, a }: (typeof filas)[number]) => {
    const tarifa = a.precio ?? 0
    const oferta = precioOfertaLinea(l, tarifa, o.descuento_pct)
    const rebaja = oferta != null && tarifa > 0 && oferta < tarifa ? Math.round((1 - oferta / tarifa) * 100) : 0
    const final = oferta ?? tarifa
    const des = (a.descripcion ?? '').replace(/\s+/g, ' ').trim()
    return `<article class="art">
  <div class="foto">${a.imagen ? `<img src="${esc(a.imagen)}" alt="">` : '<span class="sinfoto">Sin foto</span>'}${rebaja > 0 ? `<span class="rebaja">-${rebaja}%</span>` : ''}</div>
  <div class="txt">
    ${a.familia ? `<p class="fam">${esc(a.familia)}</p>` : ''}
    <h3 class="nom">${esc(l.nombre?.trim() || nombreBonito(a.nombre))}</h3>
    ${des ? `<p class="des">${esc(des)}</p>` : ''}
    <div class="pieart">
      <span class="ref">REF. ${esc(a.codigo)}${a.referencia ? ` <i>|</i> <b>${esc(a.referencia)}</b>` : ''}</span>
      <span class="pre${rebaja > 0 ? ' of' : ''}">${rebaja > 0 ? `<s>${tarifa.toFixed(2).replace('.', ',')} €</s>` : ''}${final > 0 ? precioHtml(final) : '<span class="dec">Consultar</span>'}</span>
    </div>
  </div>
</article>`
  }

  const dato = (rotulo: string, v?: string) => (v?.trim() ? `<div><span>${rotulo}</span><b>${esc(v)}</b></div>` : '')
  const pie = (n: number) => `<footer class="pie">
  <div class="marca"><img src="${base}/marca/logo-ofipapel.png" alt="Ofipapel"></div>
  <div class="contacto">${dato('Teléfono', contacto.telefono)}${dato('WhatsApp', contacto.whatsapp)}${dato('Correo', contacto.correo)}${dato('Tienda', contacto.web)}${dato('Dirección', contacto.direccion)}</div>
</footer>
<p class="legal">Precios en euros. IGIC no incluido. Válidos salvo error tipográfico y hasta fin de existencias. Las fotografías son orientativas.${valida ? ` ${valida}.` : ''}${o.nota?.trim() ? ` ${esc(o.nota.trim())}` : ''}<span>${n} / ${paginas.length}</span></p>`

  const cuerpo = paginas
    .map((p, i) => {
      const filasRej = Math.max(2, Math.ceil(Math.max(p.length, 1) / 2))
      const cab = i === 0
        ? `<header class="cab"><img class="fondo" src="${base}/marca/cabecera-trebol.jpg" alt="">
  <div class="cabtxt"><p class="sobre"><b>Oferta</b>${valida ? `<span>${valida}</span>` : ''}</p><h1>${esc(o.titulo)}</h1>${o.subtitulo?.trim() ? `<p class="sub">${esc(o.subtitulo)}</p>` : ''}${o.llamada?.trim() ? `<p class="llamada">${esc(o.llamada)}</p>` : ''}</div>
  ${lemaHtml(contacto.lema, 'lema')}</header>`
        : `<header class="cab2"><b>${esc(o.titulo)}</b><span>${esc(valida)}</span></header>`
      return `<section class="pag h${porHoja}">${TREBOL('marca-agua')}${cab}<div class="rej" style="grid-template-rows:repeat(${filasRej},minmax(0,1fr))">${p.map(tarjeta).join('')}</div>${pie(i + 1)}</section>`
    })
    .join('')

  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(o.titulo)}</title><style>
${fuentesCss(base)}
@page{size:A4;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#cfd8cc;font-family:Montserrat,Arial,sans-serif;color:#17241a;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.pag{position:relative;width:210mm;height:297mm;margin:0 auto 6mm;background:#f4f9f1;display:flex;flex-direction:column;overflow:hidden;page-break-after:always;break-after:page}
.pag:last-child{page-break-after:auto;break-after:auto}
.trebol{position:absolute;pointer-events:none}
.marca-agua{width:150mm;height:150mm;right:-52mm;bottom:22mm;fill:#3DAF3D;opacity:.055}
.cab{position:relative;flex:none;overflow:hidden;color:#fff;height:66.7mm;padding:11mm 16mm 0;background:#1f6f22}
.cab .fondo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.cab .t1{width:62mm;height:62mm;right:-12mm;top:-20mm;fill:#8DC41E;opacity:.28}
.cab .t2{width:30mm;height:30mm;right:46mm;top:20mm;fill:#fff;opacity:.1}
.aro{position:absolute;border-radius:50%;border:.5mm solid rgba(214,240,74,.45)}
.a1{width:44mm;height:44mm;right:28mm;top:-22mm}
.a2{width:16mm;height:16mm;left:-6mm;bottom:6mm;border-color:rgba(255,255,255,.22)}
.cabtxt{position:relative;max-width:132mm}
.cab .sobre{display:flex;align-items:center;gap:3mm;font-size:7pt;letter-spacing:.2em;text-transform:uppercase}
.cab .sobre b{background:#D6F04A;color:#0d3d0d;font-weight:700;padding:1.3mm 3.6mm 1.2mm;border-radius:99mm;letter-spacing:.26em}
.cab .sobre span{font-weight:500;color:rgba(255,255,255,.85)}
.cab h1{font-size:27pt;font-weight:600;line-height:1.1;margin-top:4mm;letter-spacing:-.01em}
.cab .sub{font-size:10pt;font-weight:300;margin-top:2.2mm;color:rgba(255,255,255,.92)}
.cab .llamada{display:inline-block;margin-top:4mm;background:#fff;color:#0d3d0d;font-size:9.5pt;font-weight:700;padding:1.8mm 5mm;border-radius:99mm;box-shadow:0 .8mm 2.6mm rgba(0,0,0,.18)}
.cab .lema{position:absolute;left:16mm;bottom:7mm;font-size:10.5pt;line-height:1;white-space:nowrap;padding-left:4mm;border-left:.8mm solid #D6F04A}
.cab .lema span{font-weight:300;letter-spacing:.2em;text-transform:uppercase;color:#bfeeb0}
.cab .lema b{font-size:15pt;font-weight:700;letter-spacing:-.01em;color:#D6F04A;margin-left:.6mm}
.onda{position:absolute;left:0;right:0;bottom:-.2mm;width:100%;height:9mm;fill:#f4f9f1}
.cab2{position:relative;flex:none;display:flex;justify-content:space-between;align-items:center;margin:11mm 16mm 0;padding:2.6mm 5mm;border-radius:99mm;background:linear-gradient(100deg,#1A5C1A,#3DAF3D);color:#fff}
.cab2 b{font-size:8pt;font-weight:600;letter-spacing:.24em;text-transform:uppercase}
.cab2 span{font-size:7.5pt;font-weight:400;letter-spacing:.1em;color:#EAFB86}
.rej{position:relative;flex:1;min-height:0;display:grid;grid-template-columns:1fr 1fr;gap:4.5mm 5mm;padding:3mm 13mm 5mm}
.art{position:relative;display:flex;align-items:center;gap:3.5mm;min-height:0;min-width:0;background:#fff;border-radius:5mm 5mm 5mm 1.2mm;padding:2.5mm 4mm 2.5mm 2.5mm;box-shadow:0 .6mm 2.4mm rgba(13,61,13,.1);overflow:hidden}
.art::after{content:'';position:absolute;right:-7mm;bottom:-7mm;width:17mm;height:17mm;border-radius:50%;background:#EBF7EB}
.foto{position:relative;flex:none;height:100%;max-height:40mm;aspect-ratio:1/1;background:#fff;border-radius:3.5mm;display:flex;align-items:center;justify-content:center;padding:1mm}
.foto img{width:100%;height:100%;object-fit:contain}
.sinfoto{font-size:6.5pt;font-weight:400;letter-spacing:.18em;text-transform:uppercase;color:#a9b8a8;background:#f4f9f1;border-radius:3.5mm;width:100%;height:100%;display:flex;align-items:center;justify-content:center}
.rebaja{position:absolute;top:.5mm;left:.5mm;width:11.5mm;height:11.5mm;border-radius:50%;background:#F5A623;color:#fff;font-size:8.6pt;font-weight:700;display:flex;align-items:center;justify-content:center;transform:rotate(-10deg);box-shadow:0 .4mm 1.4mm rgba(0,0,0,.2)}
.txt{position:relative;z-index:1;flex:1;min-width:0;align-self:stretch;display:flex;flex-direction:column;padding:1mm 0}
.fam{flex:none;font-size:5.9pt;font-weight:600;letter-spacing:.2em;text-transform:uppercase;color:#3DAF3D;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nom{flex:none;margin-top:1mm;font-size:9.4pt;font-weight:600;line-height:1.25;color:#17241a;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.des{flex:none;margin-top:1.2mm;font-size:7pt;font-weight:400;line-height:1.45;color:#66736a;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.h10 .des{-webkit-line-clamp:2}
.h10 .rej{gap:3.5mm 5mm}
.h4 .nom,.h6 .nom{font-size:10.5pt;-webkit-line-clamp:3}.h4 .des,.h6 .des{-webkit-line-clamp:5}
.pieart{flex:none;margin-top:auto;display:flex;flex-direction:column;gap:.8mm}
.ref{font-size:5.9pt;letter-spacing:.1em;color:#8b978d;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ref i{font-style:normal;color:#c5d0c4;margin:0 .6mm}.ref b{font-weight:500;color:#55615a}
.pre{align-self:flex-end;white-space:nowrap;color:#1A5C1A;display:flex;align-items:baseline}
.pre s{font-size:7pt;font-weight:400;color:#9aa69c;margin-right:2mm}
.pre .ent{font-size:17pt;font-weight:700;letter-spacing:-.02em}
.pre .dec{font-size:8.6pt;font-weight:600;margin-left:.3mm}
.pre.of{background:#D6F04A;color:#0d3d0d;border-radius:99mm;padding:.4mm 3.2mm .2mm}
.pre.of s{color:#4c6b1f}
.pie{position:relative;flex:none;margin:0 13mm;padding:3.5mm 0 4mm;display:grid;grid-template-columns:auto 1fr;column-gap:8mm;align-items:center}
.pie::before{content:'';position:absolute;left:0;right:0;top:0;height:.6mm;border-radius:1mm;background:linear-gradient(90deg,#1A5C1A,#8DC41E 55%,rgba(141,196,30,0))}
.marca{display:flex;align-items:center;gap:4mm}
.marca img{height:13mm}
.contacto{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:1.5mm 6mm}
.contacto div{display:flex;flex-direction:column;gap:.5mm}
.contacto span{font-size:5.3pt;font-weight:600;letter-spacing:.22em;text-transform:uppercase;color:#3DAF3D}
.contacto b{font-size:7.8pt;font-weight:600;color:#17241a}
.legal{flex:none;background:#0d3d0d;color:rgba(255,255,255,.78);font-size:5.7pt;font-weight:400;line-height:1.5;padding:2.2mm 13mm;display:flex;justify-content:space-between;gap:8mm}
.legal span{flex:none;letter-spacing:.14em;color:#D6F04A;font-weight:600}
@media print{html,body{background:#f4f9f1}.pag{margin:0}}
</style></head><body>${cuerpo}</body></html>`
}
