import { doc, getDocFromServer, setDoc, updateDoc, deleteDoc } from 'firebase/firestore'
import { auth, db, stripUndef } from './firebase'
import { borraJustificante, subeJustificante } from './justificantes'
import {
  analizaAirbnb, analizaAnulaciones, analizaCobro, analizaEfectivo, analizaPegado, analizaProlongacion,
} from './pegarReservas'
import { nanoid } from './nanoid'

/**
 * Lo pegado en la Entrada rápida y sin grabar (Luis, 30/12/2026).
 *
 * El aviso de cuatro entradas (104, 203, 204 y 402) se pegó o no se pegó, nadie
 * lo sabe: la caja solo vivía en la pantalla y al salir de ella se perdía sin
 * avisar. Ahora lo pegado se guarda en el momento, sale en rojo y no se quita
 * hasta que se graba o se descarta. Si a las dos horas sigue ahí, llega un
 * correo (netlify/functions/alquileres-sin-grabar.js).
 */
export const COL_SIN_GRABAR = 'sinGrabar'

export interface SinGrabar {
  id: string
  texto: string
  /** Cuándo se pegó, en ISO. */
  at: string
  by: string
  /** El PDF o la foto del justificante, para poder archivarlo al grabar otro día. */
  fichero?: { url: string; nombre: string }
  /** El correo programado, para poder cancelarlo al grabar. */
  correoId?: string
}

/** Código corto de un piso: «104», «Piso 3», «Arenal 2B». */
const corto = (id: string | null) => !id ? '¿?' : id === 'P3' ? 'Piso 3' : id === 'AP2B' ? 'Arenal 2B' : id

/** «104, 203, 204 y 402». */
function enLista(xs: string[]): string {
  return xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`
}

/** Qué hay en lo pegado: «4 reservas (104, 203, 204 y 402)». Vacío si no se reconoce nada. */
export function queHay(texto: string): string {
  const uno = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`
  const ef = analizaEfectivo(texto)
  if (ef) return `1 cobro en efectivo (${corto(ef.apartmentId)})`
  const an = analizaAnulaciones(texto)
  if (an.length) return `${uno(an.length, 'anulación', 'anulaciones')} (${enLista(an.map(a => corto(a.apartmentId)))})`
  const pr = analizaProlongacion(texto)
  if (pr) return `1 prolongación (${corto(pr.apartmentId)})`
  const co = analizaCobro(texto)
  if (co) return `1 cobro (${corto(co.apartmentId)})`
  const ai = analizaAirbnb(texto)
  if (ai) return `1 reserva (${corto(ai.apartmentId)})`
  const li = analizaPegado(texto)
  return li.length ? `${uno(li.length, 'reserva', 'reservas')} (${enLista(li.map(l => corto(l.apartmentId)))})` : ''
}

/** «2026-12-29» → «29/12/2026». */
const fecha = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`

export interface ReservaConforme { apartmentId: string; checkIn: string; checkOut: string }

/**
 * La respuesta al grupo de Reservas, como la escribió Luis (30/12/2026): solo
 * con lo que ha quedado registrado.
 */
export function textoConforme(reservas: ReservaConforme[], ahora = new Date()): string {
  const h = ahora.getHours()
  const saludo = h >= 6 && h < 14 ? 'Buenos días.' : h >= 14 && h < 21 ? 'Buenas tardes.' : 'Buenas noches.'
  const nombre = (id: string) => id === 'P3' ? 'PISO 3' : id === 'AP2B' ? 'ARENAL 2B' : `ALAYON ${id}`
  return [
    reservas.length === 1 ? 'RECIBIDA LA RESERVA' : 'RECIBIDAS LAS RESERVAS',
    saludo, '',
    ...reservas.map(r => `${nombre(r.apartmentId)}: entra ${fecha(r.checkIn)} y sale ${fecha(r.checkOut)}.`),
    '', reservas.length === 1 ? 'CONFORME REGISTRADA' : 'CONFORME REGISTRADAS',
  ].join('\n')
}

/**
 * Cuáles de estas reservas están de verdad en la base de datos, preguntando al
 * servidor y no a la copia de esta pantalla. Si en 8 segundos no contesta (sin
 * cobertura), no se da ninguna por buena.
 */
export async function grabadasDeVerdad(ids: string[]): Promise<Set<string>> {
  const pregunta = async (id: string): Promise<string | null> => {
    // El alta puede ir aún de camino: se pregunta hasta tres veces.
    for (let i = 0; i < 3; i++) {
      if ((await getDocFromServer(doc(db, 'reservations', id))).exists()) return id
      await new Promise(r => setTimeout(r, 400))
    }
    return null
  }
  const tope = new Promise<null>(r => setTimeout(() => r(null), 8000))
  const vistas = await Promise.all(ids.map(id => Promise.race([pregunta(id).catch(() => null), tope])))
  return new Set(vistas.filter((x): x is string => !!x))
}

// ─── Guardar, actualizar y quitar ────────────────────────────────────────────

/** Lo que aún está en marcha de cada mensaje, para deshacerlo si se graba enseguida. */
const enMarcha = new Map<string, { correo: Promise<string | null>; fichero: Promise<string | null> }>()
const terminados = new Set<string>()

const ref = (id: string) => doc(db, COL_SIN_GRABAR, id)

/** Guarda lo pegado y programa el correo. Devuelve el id al momento. */
export function guardaSinGrabar(texto: string, by: string, fichero: File | null, siFalla: () => void): string {
  const id = nanoid()
  const item: SinGrabar = { id, texto, at: new Date().toISOString(), by }
  const alta = setDoc(ref(id), stripUndef(item))
  alta.catch(e => { console.error('[sinGrabar] no se ha podido guardar', e); siFalla() })

  const apunta = (datos: Partial<SinGrabar>) =>
    alta.then(() => terminados.has(id) ? undefined : updateDoc(ref(id), stripUndef(datos))).catch(() => {})

  enMarcha.set(id, {
    correo: programaCorreo(queHay(texto)).then(c => { if (c) apunta({ correoId: c }); return c }),
    fichero: fichero
      ? subeJustificante(fichero).then(j => { apunta({ fichero: { url: j.url, nombre: j.nombre } }); return j.url }, () => null)
      : Promise.resolve(null),
  })
  return id
}

export function cambiaSinGrabar(id: string, texto: string) {
  updateDoc(ref(id), { texto }).catch(e => console.error('[sinGrabar] no se ha podido actualizar', e))
}

/** Ya está grabado o descartado: se quita, se cancela su correo y se borra la copia del papel. */
export async function quitaSinGrabar(id: string, item?: SinGrabar) {
  terminados.add(id)
  const m = enMarcha.get(id)
  enMarcha.delete(id)
  await deleteDoc(ref(id)).catch(e => console.error('[sinGrabar] no se ha podido quitar', e))
  const correo = (await m?.correo) ?? item?.correoId
  if (correo) await llama({ accion: 'cancelar', id: correo })
  const papel = (await m?.fichero) ?? item?.fichero?.url
  if (papel) await borraJustificante(papel)
}

// ─── El correo de las dos horas ──────────────────────────────────────────────

/**
 * La clave del correo solo está en este sitio de Netlify (el del bot), que sirve
 * este mismo repositorio y admite llamadas desde ofipapel.netlify.app.
 */
const RUTA = 'https://spontaneous-lebkuchen-60fa41.netlify.app/.netlify/functions/alquileres-sin-grabar'

async function llama(cuerpo: Record<string, string>): Promise<{ id?: string } | null> {
  if (import.meta.env.DEV) return null
  try {
    const token = await auth.currentUser?.getIdToken()
    if (!token) return null
    const r = await fetch(RUTA, {
      method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(cuerpo),
    })
    if (!r.ok) { console.error('[sinGrabar] correo:', r.status, await r.text()); return null }
    return await r.json()
  } catch (e) {
    // Sin correo, el aviso rojo sigue: es una red de más, no la única.
    console.error('[sinGrabar] correo:', e)
    return null
  }
}

async function programaCorreo(que: string): Promise<string | null> {
  return (await llama({ accion: 'programar', que }))?.id ?? null
}
