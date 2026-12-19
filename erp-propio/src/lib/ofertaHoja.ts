// Hoja de oferta a demanda: HTML A4 listo para imprimir o guardar como PDF desde el navegador.
// Copia el estilo de los catálogos de Ofipapel de 2026 (Montserrat + Sacramento, fondo crema, marrón y verde).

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
  /** Nombre propio para la hoja. Vacío = el del artículo. */
  nombre?: string | null
}

export interface DatosOferta {
  titulo: string
  subtitulo?: string | null
  valida_hasta?: string | null
  por_hoja: number
  nota?: string | null
  lineas: LineaOferta[]
}

export type ContactoOferta = Partial<Record<'telefono' | 'whatsapp' | 'correo' | 'web' | 'direccion' | 'lema', string>>

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** «DESTRUCTORA PAPEL Fellowes 99Ci» → «Destructora Papel Fellowes 99Ci» (como en los catálogos). */
export function nombreBonito(n: string | null | undefined): string {
  return (n ?? '')
    .split(/\s+/)
    .map((p) => (/^[A-ZÁÉÍÓÚÜÑ]{4,}$/.test(p) ? p[0] + p.slice(1).toLowerCase() : p))
    .join(' ')
    .trim()
}

function precioHtml(v: number): string {
  const [ent, dec] = v.toFixed(2).split('.')
  return `<span class="ent">${Number(ent).toLocaleString('es-ES')}</span><span class="dec">,${dec} €</span>`
}

const fechaEs = (iso: string) => {
  const [a, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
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
    const oferta = l.precio_oferta != null && l.precio_oferta > 0 ? l.precio_oferta : null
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
      <span class="pre">${rebaja > 0 ? `<s>${tarifa.toFixed(2).replace('.', ',')} €</s>` : ''}${final > 0 ? precioHtml(final) : '<span class="dec">Consultar</span>'}</span>
    </div>
  </div>
</article>`
  }

  const dato = (rotulo: string, v?: string) => (v?.trim() ? `<div><span>${rotulo}</span><b>${esc(v)}</b></div>` : '')
  const pie = (n: number) => `<footer class="pie">
  <div class="marca"><img src="${base}/marca/logo-ofipapel.png" alt="Ofipapel">${contacto.lema?.trim() ? `<em>${esc(contacto.lema)}</em>` : ''}</div>
  <div class="contacto">${dato('Teléfono', contacto.telefono)}${dato('WhatsApp', contacto.whatsapp)}${dato('Correo', contacto.correo)}${dato('Tienda', contacto.web)}${dato('Dirección', contacto.direccion)}</div>
  <p class="legal">Precios en euros. IGIC no incluido. Válidos salvo error tipográfico y hasta fin de existencias. Las fotografías son orientativas.${valida ? ` ${valida}.` : ''}${o.nota?.trim() ? ` ${esc(o.nota.trim())}` : ''}<span>${n} / ${paginas.length}</span></p>
</footer>`

  const cuerpo = paginas
    .map((p, i) => {
      const filasRej = Math.max(2, Math.ceil(Math.max(p.length, 1) / 2))
      const cab = i === 0
        ? `<header class="cab"><div><p class="sobre">Oferta${valida ? ` · ${valida}` : ''}</p><h1>${esc(o.titulo)}</h1>${o.subtitulo?.trim() ? `<p class="sub">${esc(o.subtitulo)}</p>` : ''}</div></header>`
        : `<header class="cab2"><b>${esc(o.titulo)}</b><span>${esc(valida)}</span></header>`
      return `<section class="pag h${porHoja}">${cab}<div class="rej" style="grid-template-rows:repeat(${filasRej},minmax(0,1fr))">${p.map(tarjeta).join('')}</div>${pie(i + 1)}</section>`
    })
    .join('')

  const fuente = (peso: number) => `@font-face{font-family:Montserrat;font-weight:${peso};font-display:block;src:url(${base}/fuentes-oferta/montserrat-latin-${peso}-normal.woff2) format('woff2')}`
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(o.titulo)}</title><style>
${[300, 400, 500, 600].map(fuente).join('\n')}
@font-face{font-family:Sacramento;font-weight:400;font-display:block;src:url(${base}/fuentes-oferta/sacramento-latin-400-normal.woff2) format('woff2')}
@page{size:A4;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#d9dad5;font-family:Montserrat,Arial,sans-serif;color:#1a1a1a;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.pag{width:210mm;height:297mm;margin:0 auto 6mm;background:#f5f5f2;display:flex;flex-direction:column;overflow:hidden;page-break-after:always;break-after:page}
.pag:last-child{page-break-after:auto;break-after:auto}
.cab{flex:none;background:#8a5410;color:#fff;padding:13mm 16mm 11mm}
.cab .sobre{font-size:7pt;font-weight:500;letter-spacing:.34em;text-transform:uppercase;color:rgba(255,255,255,.78)}
.cab h1{font-size:23pt;font-weight:300;line-height:1.15;margin-top:4.5mm}
.cab .sub{font-size:9.5pt;font-weight:300;margin-top:2.5mm;color:rgba(255,255,255,.88)}
.cab2{flex:none;display:flex;justify-content:space-between;align-items:baseline;margin:13mm 16mm 0;padding-bottom:4mm;border-bottom:.25mm solid #d9dad5}
.cab2 b{font-size:7.5pt;font-weight:600;letter-spacing:.34em;text-transform:uppercase;color:#8a5410}
.cab2 span{font-size:7.5pt;font-weight:300;letter-spacing:.16em;color:#9b9e9c}
.rej{flex:1;min-height:0;display:grid;grid-template-columns:1fr 1fr;gap:6mm 9mm;padding:8mm 16mm 6mm}
.art{display:flex;align-items:flex-start;gap:4.5mm;min-height:0;min-width:0}
.foto{position:relative;flex:none;height:100%;max-height:40mm;aspect-ratio:1/1;background:#fff;border-radius:1.2mm;display:flex;align-items:center;justify-content:center;padding:2mm;overflow:hidden}
.foto img{width:100%;height:100%;object-fit:contain}
.txt{flex:1;min-width:0;align-self:stretch;display:flex;flex-direction:column}
.sinfoto{font-size:7pt;font-weight:300;letter-spacing:.2em;text-transform:uppercase;color:#b9bcb9}
.rebaja{position:absolute;top:1.6mm;left:1.6mm;background:#8a5410;color:#fff;font-size:8pt;font-weight:600;padding:.9mm 2.2mm;border-radius:1mm}
.fam{flex:none;font-size:6.2pt;font-weight:600;letter-spacing:.27em;text-transform:uppercase;color:#2f7d32;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nom{flex:none;margin-top:1.1mm;font-size:9.6pt;font-weight:500;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.des{flex:none;margin-top:1.4mm;font-size:7.3pt;font-weight:300;line-height:1.5;color:#6f7372;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.h10 .des{-webkit-line-clamp:2}
.h10 .rej{gap:4.5mm 9mm;padding-top:6mm}
.h4 .nom,.h6 .nom{font-size:10.5pt;-webkit-line-clamp:3}.h4 .des,.h6 .des{-webkit-line-clamp:5}
.pieart{flex:none;margin-top:auto;display:flex;flex-direction:column;gap:1.2mm}
.pre{align-self:flex-end;padding-top:1.2mm;border-top:.25mm solid #d9dad5;width:100%;text-align:right}
.ref{font-size:6.2pt;letter-spacing:.13em;color:#8d908e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ref i{font-style:normal;color:#c9cbc7;margin:0 .6mm}.ref b{font-weight:500;color:#55585a}
.pre{white-space:nowrap;color:#8a5410}
.pre s{font-size:7pt;font-weight:400;color:#9b9e9c;margin-right:2mm}
.pre .ent{font-size:15pt;font-weight:600}
.pre .dec{font-size:8.6pt;font-weight:400;margin-left:.3mm}
.pie{flex:none;margin:0 16mm;padding:4.5mm 0 8mm;border-top:.25mm solid #d9dad5;display:grid;grid-template-columns:auto 1fr;column-gap:9mm;align-items:center}
.marca{display:flex;align-items:center;gap:4mm}
.marca img{height:13mm}
.marca em{font-family:Sacramento,cursive;font-style:normal;font-size:15pt;color:#2f7d32;white-space:nowrap}
.contacto{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:1.5mm 7mm}
.contacto div{display:flex;flex-direction:column;gap:.6mm}
.contacto span{font-size:5.4pt;font-weight:500;letter-spacing:.26em;text-transform:uppercase;color:#9b9e9c}
.contacto b{font-size:7.8pt;font-weight:500}
.legal{grid-column:1/-1;margin-top:4mm;font-size:5.8pt;font-weight:300;line-height:1.5;color:#8d908e;display:flex;justify-content:space-between;gap:8mm}
.legal span{flex:none;letter-spacing:.14em}
@media print{html,body{background:#f5f5f2}.pag{margin:0}}
</style></head><body>${cuerpo}</body></html>`
}
