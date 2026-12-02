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
  const partes: string[] = [c.getAttribute('aria-label') ?? '', c.placeholder, c.title, c.name, c.id, c.dataset.campo ?? '']
  if (c.id) partes.push(document.querySelector(`label[for="${CSS.escape(c.id)}"]`)?.textContent ?? '')
  partes.push(c.closest('label')?.textContent ?? '')
  const prev = c.previousElementSibling
  if (prev && !['INPUT', 'SELECT', 'TEXTAREA'].includes(prev.tagName)) partes.push(prev.textContent ?? '')
  const padre = c.parentElement?.previousElementSibling
  if (padre && padre.children.length === 0) partes.push(padre.textContent ?? '')
  const celda = c.closest('td')?.previousElementSibling
  if (celda && celda.children.length === 0) partes.push(celda.textContent ?? '')
  return sinAcentos(partes.join(' ').replace(/[_-]+/g, ' ')).slice(0, 240)
}

const cod = (key = 'codigo'): { key: string; label: string; width?: number } => ({ key, label: 'Código', width: 110 })
const lista = (fuente: string, que: string, columnas: GwListaOrdenadaDef['columnas'], rpc?: string, campo = 'codigo'): GwListaOrdenadaDef => ({ fuente, campo, etiqueta: 'Código', que, columnas, rpc })
const A = 'gw_lista_ordenada_archivo'
const M = 'gw_lista_ordenada_maestros'
const nombre = { key: 'nombre', label: 'Nombre' }
const descripcion = { key: 'descripcion', label: 'Descripción' }

// Orden importa: lo más específico primero («tipo de cliente» antes que «cliente»).
const ti = { key: 'tienda_terminal_codigo', label: 'Ti.', width: 44 }
const fecha = { key: 'fecha', label: 'Fecha', width: 100 }
const total = (d = 2) => ({ key: 'total', label: 'Total', width: 110, decimales: d })
const ceros12 = (t: string) => (/^\d+$/.test(t) ? t.padStart(12, '0') : t)
const numeros = (fuente: string, que: string, campo: string, columnas: GwListaOrdenadaDef['columnas']): GwListaOrdenadaDef => ({ fuente, campo, etiqueta: 'Número', que, columnas })

const REGLAS: { re: RegExp; def: () => GwListaOrdenadaDef; campo: string; texto?: (t: string) => string }[] = [
  // Números de documento (Rober, 2/12/2026: «si tiene un campo con número se puede desplegar»).
  { re: /factura.*proveedor|proveedor.*factura|factura de compra|factura compra/, def: () => numeros('factura_proveedor', 'Facturas de proveedor', 'numero_factura', [ti, { key: 'numero_factura', label: 'Nº de factura', width: 130 }, fecha, { key: 'proveedor_codigo', label: 'Proveedor', width: 90 }, { key: 'proveedor_nombre', label: 'Nombre' }, total()]), campo: 'numero_factura' },
  { re: /pedido.*proveedor|proveedor.*pedido|pedido de compra|pedido compra/, def: () => numeros('pedido_proveedor', 'Pedidos a proveedor', 'numero_ord', [ti, { key: 'numero', label: 'Número', width: 90 }, fecha, { key: 'proveedor_codigo', label: 'Proveedor', width: 90 }, { key: 'proveedor_nombre', label: 'Nombre' }]), campo: 'numero', texto: ceros12 },
  { re: /presupuesto/, def: () => ({ ...numeros('presupuesto', 'Presupuestos', 'numero_ord', [ti, { key: 'numero', label: 'Número', width: 90 }, fecha, { key: 'cliente_codigo', label: 'Cliente', width: 90 }, { key: 'nombre_cliente', label: 'Nombre' }, total(), { key: 'estado', label: 'Estado', width: 90 }]), rpc: 'gw_lista_ordenada_pedido_cliente' }), campo: 'numero', texto: ceros12 },
  { re: /pedido/, def: () => ({ ...numeros('pedido_cliente', 'Pedidos de cliente', 'numero_ord', [ti, { key: 'numero', label: 'Número', width: 90 }, fecha, { key: 'cliente_codigo', label: 'Cliente', width: 90 }, { key: 'nombre_cliente', label: 'Nombre' }, total(), { key: 'estado', label: 'Estado', width: 90 }]), rpc: 'gw_lista_ordenada_pedido_cliente' }), campo: 'numero', texto: ceros12 },
  { re: /\bfactura\b|\bfacturas\b|n factura|nº factura/, def: () => numeros('factura', 'Facturas', 'n_factura_ord', [ti, { key: 'n_factura', label: 'Nº de Factura', width: 120 }, fecha.key === 'fecha' ? { key: 'fecha_factura', label: 'Fecha', width: 100 } : fecha, { key: 'cliente_codigo', label: 'Cliente', width: 80 }, { key: 'cliente_nombre', label: 'Nombre' }, total(3)]), campo: 'n_factura', texto: ceros12 },
  { re: /\bventa\b|\bventas\b|albaran|n venta|nº venta/, def: () => numeros('venta', 'Ventas', 'numero_ord', [ti, { key: 'numero', label: 'Número', width: 90 }, fecha, { key: 'cliente_codigo', label: 'Cliente', width: 80 }, { key: 'cliente_nombre', label: 'Nombre' }, total()]), campo: 'numero', texto: ceros12 },
  { re: /tipo de cliente|tipo cliente/, def: () => lista('tipo_cliente', 'Tipos de cliente', [cod(), descripcion], A), campo: 'codigo' },
  { re: /forma de pago|forma pago/, def: () => lista('forma_pago', 'Formas de pago', [cod(), descripcion], M), campo: 'codigo' },
  { re: /codigo postal|c\. ?postal|cod\. ?postal/, def: () => lista('codigo_postal', 'Códigos postales', [{ key: 'codigo_postal', label: 'C. Postal', width: 90 }, { key: 'poblacion', label: 'Población' }], A, 'codigo_postal'), campo: 'codigo_postal' },
  { re: /\bcliente\b/, def: () => defTercero('cliente', 'nombre'), campo: 'codigo' },
  { re: /\bproveedor\b/, def: () => defTercero('proveedor', 'nombre'), campo: 'codigo' },
  { re: /\barticulo\b|\bcodigo interno\b/, def: () => DEF_ARTICULO, campo: 'codigo_interno' },
  { re: /\bfamilia\b/, def: () => lista('familia', 'Familias', [cod(), descripcion]), campo: 'codigo' },
  { re: /\bmarca\b/, def: () => lista('marca', 'Marcas', [{ key: 'codigo', label: 'Marca' }]), campo: 'codigo' },
  { re: /\bvendedor\b|\bcomercial\b/, def: () => lista('vendedor', 'Vendedores', [cod(), nombre, { key: 'poblacion', label: 'Población', width: 140 }]), campo: 'codigo' },
  { re: /\brepartidor\b/, def: () => lista('repartidor', 'Repartidores', [cod(), nombre]), campo: 'codigo' },
  { re: /\bruta\b/, def: () => lista('ruta_reparto', 'Rutas de reparto', [cod(), descripcion]), campo: 'codigo' },
  { re: /transportista|agencia de transporte/, def: () => lista('transportista', 'Transportistas', [cod(), nombre, { key: 'nif', label: 'NIF', width: 110 }]), campo: 'codigo' },
  { re: /zona territorial|\bzona\b/, def: () => lista('zona_territorial', 'Zonas territoriales', [cod(), descripcion]), campo: 'codigo' },
  { re: /\bbanco\b/, def: () => lista('banco', 'Bancos', [cod(), nombre], A), campo: 'codigo' },
  { re: /\bmoneda\b/, def: () => lista('moneda', 'Monedas', [cod(), descripcion], A), campo: 'codigo' },
  { re: /\btienda\b|\bterminal\b|\boficina\b|\bsucursal\b/, def: () => lista('tienda_terminal', 'Tiendas', [cod(), descripcion, { key: 'poblacion', label: 'Población', width: 140 }], M), campo: 'codigo' },
  { re: /\bempleado\b|\bpersonal\b|\bcajero\b/, def: () => lista('empleado', 'Empleados', [cod(), nombre], M), campo: 'codigo' },
]

function definicion(r: string): { def: GwListaOrdenadaDef; campo: string; texto?: (t: string) => string } | null {
  const regla = REGLAS.find((x) => x.re.test(r))
  return regla ? { def: regla.def(), campo: regla.campo, texto: regla.texto } : null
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
      if (!(campo instanceof HTMLInputElement) || campo.type === 'password') return
      const d = definicion(rotulo(campo))
      if (!d) return
      e.preventDefault()
      abrir(d.def, {
        texto: campo.value.trim() ? (d.texto ? d.texto(campo.value.trim()) : campo.value.trim()) : null,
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
