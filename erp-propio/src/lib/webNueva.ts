import { supabase } from './supabase'

// Web nueva (en pruebas): contenidos que la web lee de la base (tablas web_bloque, web_pagina,
// web_ajuste, web_articulo y bucket «web»). La web es un sitio aparte (carpeta web-nueva/ del
// repositorio) y solo lee lo publicado a través de las funciones web_publica_*.
// Nada de esto escribe en WooCommerce ni en ofipapel.net.

/** Sitio de pruebas de la web nueva (Netlify, con noindex). Se puede cambiar con VITE_WEB_NUEVA_URL. */
export const WEB_NUEVA_URL: string =
  (import.meta.env.VITE_WEB_NUEVA_URL as string | undefined)?.replace(/\/$/, '') || 'https://ofipapel-web-nueva-pruebas.netlify.app'

export const BUCKET_WEB = 'web'

export type TipoBloque = 'hero' | 'banner' | 'destacados' | 'categorias' | 'marcas' | 'testimonio' | 'faq' | 'texto' | 'cta' | 'estadistica' | 'novedades' | 'catalogo'

/** Tipos que la plantilla actual sabe pintar, con lo que significa cada campo para ese tipo. */
export const TIPOS_BLOQUE: { tipo: TipoBloque; nombre: string; ayuda: string; titulo: string; subtitulo?: string; texto?: string; imagen?: string; enlace?: boolean; pdf?: boolean; extras?: { clave: string; etiqueta: string }[] }[] = [
  {
    tipo: 'hero',
    nombre: 'Hero (cabecera de portada)',
    ayuda: 'La gran frase de arriba. Pon *entre asteriscos* la parte que va resaltada en verde. Solo se usa el primero publicado.',
    titulo: 'Frase grande',
    subtitulo: 'Texto de debajo',
    imagen: 'Foto de fondo (opcional)',
    enlace: true,
    extras: [
      { clave: 'boton2_texto', etiqueta: 'Botón 2: texto' },
      { clave: 'boton2_url', etiqueta: 'Botón 2: enlace' },
      { clave: 'variante', etiqueta: 'Diseño (v8, comando-central-v2…)' },
    ],
  },
  { tipo: 'banner', nombre: 'Banner de promoción', ayuda: 'Imagen ancha del carrusel de arriba (1600×400 aprox.). Si hay alguno publicado, sustituye a los de la plantilla.', titulo: 'Texto alternativo (para ciegos y Google)', imagen: 'Imagen del banner', enlace: true },
  { tipo: 'faq', nombre: 'Pregunta frecuente', ayuda: 'Se agrupan por «Sección» en el orden indicado. Si hay alguna publicada, sustituyen a las de la plantilla.', titulo: 'Pregunta', texto: 'Respuesta', extras: [{ clave: 'seccion', etiqueta: 'Sección (p. ej. 📦 Pedidos y envíos)' }] },
  { tipo: 'catalogo', nombre: 'Catálogo (PDF)', ayuda: 'Sale en «Nuestros catálogos», por el orden indicado. Sube el PDF con el botón (hasta 20 MB) o pega la dirección de un catálogo que esté en otra web. El PDF solo se descarga cuando el cliente pulsa: no hace más lenta la web. Si hay alguno publicado, sustituyen a los de la plantilla.', titulo: 'Nombre del catálogo', subtitulo: 'Línea de debajo (marca · edición)', imagen: 'Portada (foto vertical)', enlace: true, pdf: true, extras: [{ clave: 'etiqueta', etiqueta: 'Etiqueta (Oficina, Escolar, Hostelería…)' }] },
  { tipo: 'testimonio', nombre: 'Opinión de cliente', ayuda: 'Solo opiniones REALES y con permiso del cliente. Sin ninguna publicada, la sección no sale.', titulo: 'Nombre', subtitulo: 'Cargo · empresa', texto: 'Opinión', extras: [{ clave: 'estrellas', etiqueta: 'Estrellas (1 a 5)' }] },
]

export interface WebBloque {
  id: number
  zona: string
  tipo: TipoBloque
  orden: number
  titulo: string | null
  subtitulo: string | null
  texto: string | null
  imagen_url: string | null
  enlace_url: string | null
  enlace_texto: string | null
  datos: Record<string, unknown>
  publicado: boolean
  fecha_desde: string | null
  fecha_hasta: string | null
  actualizado_por?: string | null
  actualizado_en?: string
}

export interface WebPagina {
  slug: string
  titulo: string
  contenido_html: string
  descripcion_seo: string | null
  en_pie: boolean
  orden: number
  publicado: boolean
  actualizado_por?: string | null
  actualizado_en?: string
}

export interface WebArticulo {
  articulo_codigo: string
  nombre: string | null
  descripcion_corta: string | null
  descripcion_larga: string | null
  imagen_principal: string | null
  imagenes: string[]
  imagen_origen: 'geminiswin' | 'woocommerce' | 'manual' | null
  seo_titulo: string | null
  seo_descripcion: string | null
  oculto: boolean
}

/** Sube una foto al bucket público «web» y devuelve su dirección pública. */
export async function subirFotoWeb(carpeta: 'bloques' | 'articulos' | 'paginas', fichero: File, nombreBase?: string): Promise<string> {
  if (!fichero.type.startsWith('image/')) throw new Error('Solo se pueden subir imágenes (JPG, PNG, WebP…).')
  if (fichero.size > 5 * 1024 * 1024) throw new Error('La imagen pasa de 5 MB: redúcela antes de subirla.')
  const ext = (fichero.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')
  const base = (nombreBase || 'foto').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'foto'
  const ruta = `${carpeta}/${base}-${Date.now().toString(36)}.${ext}`
  const { error } = await supabase.storage.from(BUCKET_WEB).upload(ruta, fichero, { contentType: fichero.type, upsert: false, cacheControl: '604800' })
  if (error) throw new Error(`No se ha podido subir la foto: ${error.message}`)
  return supabase.storage.from(BUCKET_WEB).getPublicUrl(ruta).data.publicUrl
}

/** Sube un catálogo en PDF al bucket público de la web y devuelve su dirección. */
export async function subirPdfWeb(fichero: File, nombreBase?: string): Promise<string> {
  if (fichero.type !== 'application/pdf') throw new Error('Solo se puede subir un PDF.')
  if (fichero.size > 20 * 1024 * 1024) throw new Error('El PDF pasa de 20 MB: redúcelo antes de subirlo.')
  const base = (nombreBase || fichero.name.replace(/\.pdf$/i, '') || 'catalogo').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'catalogo'
  const ruta = `catalogos/${base}-${Date.now().toString(36)}.pdf`
  const { error } = await supabase.storage.from(BUCKET_WEB).upload(ruta, fichero, { contentType: 'application/pdf', upsert: false, cacheControl: '86400' })
  if (error) throw new Error(`No se ha podido subir el PDF: ${error.message}`)
  return supabase.storage.from(BUCKET_WEB).getPublicUrl(ruta).data.publicUrl
}

export function errorTexto(e: unknown): string {
  if (!e) return ''
  if (e instanceof Error) return e.message
  if (typeof e === 'object' && e && 'message' in e) return String((e as { message: unknown }).message)
  return String(e)
}
