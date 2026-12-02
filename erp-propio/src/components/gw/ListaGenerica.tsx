import { useEffect } from 'react'
import { useListaOrdenada, type GwListaOrdenadaDef } from './GwListaOrdenada'
import { defTercero } from './listasTerceros'

// Ctrl+Intro en un campo de texto SIN lista propia (Rober, 2/12/2026: «en todos los campos»): si por su etiqueta es un
// cliente, un proveedor o un artículo, abre la lista ordenada y pone el código elegido en el campo. Lo avisa instalarCtrlIntroLista
// (teclado.ts) con el evento «gw-lista-generica»; si aquí no se reconoce el campo, se queda el aviso de siempre.

const DEF_ARTICULO: GwListaOrdenadaDef = {
  fuente: 'articulo',
  campo: 'descripcion',
  etiqueta: 'Descripción',
  que: 'Artículos',
  columnas: [
    { key: 'codigo_interno', label: 'Código Interno', width: 120 },
    { key: 'descripcion', label: 'Descripción' },
  ],
}

const sinAcentos = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Texto que rotula el campo: etiqueta enlazada, etiqueta que lo envuelve, texto anterior, placeholder o título. */
function rotulo(c: HTMLInputElement): string {
  const partes: string[] = [c.getAttribute('aria-label') ?? '', c.placeholder, c.title]
  if (c.id) partes.push(document.querySelector(`label[for="${CSS.escape(c.id)}"]`)?.textContent ?? '')
  partes.push(c.closest('label')?.textContent ?? '')
  const prev = c.previousElementSibling
  if (prev && !['INPUT', 'SELECT', 'TEXTAREA'].includes(prev.tagName)) partes.push(prev.textContent ?? '')
  const padre = c.parentElement?.previousElementSibling
  if (padre && padre.children.length === 0) partes.push(padre.textContent ?? '')
  return sinAcentos(partes.join(' ')).slice(0, 200)
}

function definicion(r: string): { def: GwListaOrdenadaDef; campo: string } | null {
  if (/\bcliente\b/.test(r)) return { def: defTercero('cliente', 'nombre'), campo: 'codigo' }
  if (/\bproveedor\b/.test(r)) return { def: defTercero('proveedor', 'nombre'), campo: 'codigo' }
  if (/\barticulo\b|\bcodigo interno\b/.test(r)) return { def: DEF_ARTICULO, campo: 'codigo_interno' }
  return null
}

function poner(c: HTMLInputElement, valor: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  set?.call(c, valor)
  c.dispatchEvent(new Event('input', { bubbles: true }))
  c.dispatchEvent(new Event('change', { bubbles: true }))
}

export function ListaGenerica() {
  const { abrir, dialogo } = useListaOrdenada()
  useEffect(() => {
    const alAbrir = (e: Event) => {
      const campo = (e as CustomEvent<{ campo?: HTMLElement }>).detail?.campo
      if (!(campo instanceof HTMLInputElement) || campo.type === 'number' || campo.type === 'password') return
      const d = definicion(rotulo(campo))
      if (!d) return
      e.preventDefault()
      abrir(d.def, {
        texto: campo.value.trim() || null,
        onPick: (f) => {
          const v = f[d.campo]
          if (v != null) poner(campo, String(v))
        },
      })
    }
    window.addEventListener('gw-lista-generica', alAbrir)
    return () => window.removeEventListener('gw-lista-generica', alAbrir)
  }, [abrir])
  return <>{dialogo}</>
}
