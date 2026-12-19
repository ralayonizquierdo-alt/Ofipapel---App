// PDF de una hoja de oferta: se «fotografía» cada página A4 de la vista previa y se mete en un PDF.
// Así el PDF que se manda por correo o WhatsApp es idéntico a lo que se ve en pantalla.

/** Espera a que la vista previa tenga las letras y las fotos cargadas (como mucho 15 s). */
async function esperarCarga(doc: Document) {
  await doc.fonts?.ready
  const fotos = [...doc.images].filter((i) => !i.complete)
  await Promise.race([
    Promise.all(fotos.map((i) => new Promise((ok) => { i.addEventListener('load', ok, { once: true }); i.addEventListener('error', ok, { once: true }) }))),
    new Promise((ok) => setTimeout(ok, 15000)),
  ])
}

/** Las letras de la hoja (Montserrat, Sacramento) viven en la vista previa: hay que cargarlas también en la página que hace la foto. */
async function traerLetras(doc: Document) {
  const reglas = [...doc.styleSheets].flatMap((h) => { try { return [...h.cssRules] } catch { return [] } })
  await Promise.all(reglas.filter((r): r is CSSFontFaceRule => r instanceof (doc.defaultView as Window & typeof globalThis).CSSFontFaceRule).map(async (r) => {
    const familia = r.style.getPropertyValue('font-family').replace(/["']/g, '').trim()
    const peso = r.style.getPropertyValue('font-weight') || '400'
    if ([...document.fonts].some((f) => f.family.replace(/["']/g, '') === familia && f.weight === peso)) return
    try {
      const letra = new FontFace(familia, r.style.getPropertyValue('src'), { weight: peso })
      await letra.load()
      document.fonts.add(letra)
    } catch { /* si una letra no carga, sale con la de reserva */ }
  }))
}

/** Los adornos (trébol, onda) son dibujos vectoriales con el color en la hoja de estilos: se pasan a imagen con su color ya puesto. */
async function adornoPng(svg: SVGSVGElement): Promise<string | null> {
  const caja = svg.getBoundingClientRect()
  if (!(caja.width > 0 && caja.height > 0)) return null
  const copia = svg.cloneNode(true) as SVGSVGElement
  const ancho = Math.ceil(caja.width * 3)
  const alto = Math.ceil(caja.height * 3)
  copia.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  copia.setAttribute('width', String(ancho))
  copia.setAttribute('height', String(alto))
  copia.setAttribute('fill', getComputedStyle(svg).fill)
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copia)], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    await new Promise((ok, mal) => { img.onload = ok; img.onerror = mal; img.src = url })
    const lienzo = document.createElement('canvas')
    lienzo.width = ancho
    lienzo.height = alto
    lienzo.getContext('2d')?.drawImage(img, 0, 0, ancho, alto)
    return lienzo.toDataURL('image/png')
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function pdfDeMarco(marco: HTMLIFrameElement | null): Promise<Blob> {
  const doc = marco?.contentDocument
  const paginas = doc ? [...doc.querySelectorAll<HTMLElement>('.pag')] : []
  if (!doc || !paginas.length) throw new Error('La vista previa todavía no está lista. Espera un momento y vuelve a pulsar.')
  await esperarCarga(doc)
  await traerLetras(doc)
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')])
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  for (const [i, pag] of paginas.entries()) {
    const adornos = await Promise.all([...pag.querySelectorAll('svg')].map((s) => adornoPng(s)))
    const lienzo = await html2canvas(pag, {
      scale: 2.5,
      useCORS: true,
      logging: false,
      backgroundColor: '#f4f9f1',
      onclone: (copia, el) => {
        el.querySelectorAll('svg').forEach((svg, n) => {
          const png = adornos[n]
          if (!png) return svg.remove()
          const img = copia.createElement('img')
          img.src = png
          img.setAttribute('class', svg.getAttribute('class') ?? '')
          svg.replaceWith(img)
        })
      },
    })
    if (i > 0) pdf.addPage()
    pdf.addImage(lienzo.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 210, 297)
  }
  return pdf.output('blob')
}

export function descargarBlob(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

/** ¿Este dispositivo puede compartir ficheros? (Android, iPhone/iPad, Windows con Chrome o Edge.) */
export function puedeCompartirPdf(): boolean {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  try {
    return !!nav.canShare?.({ files: [new File([new Uint8Array(1)], 'x.pdf', { type: 'application/pdf' })] })
  } catch {
    return false
  }
}
