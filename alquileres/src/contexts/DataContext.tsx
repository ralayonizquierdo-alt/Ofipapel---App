import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { collection, doc, setDoc, updateDoc, deleteDoc, onSnapshot, getDoc, writeBatch } from 'firebase/firestore'
import { db, stripUndef } from '../lib/firebase'
import { ordenaApartamentos } from '../lib/apartamentos'
import { esSesionReal, observarSesion, rolDe, usuarioActual, usuarioDe, type Rol } from '../lib/auth'
import { nanoid } from '../lib/nanoid'
import { DEFAULT_PRICES_2026 } from '../lib/priceCalc'
import type { Apartment, PriceEntry, Reservation, Payment, Repair, Expense, OfferPrice, DeletedRepair, IngresoMensual, OcupacionMensual, ReparacionMensual, ImportLog } from '../types'

// ─── Default seed data ────────────────────────────────────────────────────────

const DEFAULT_APARTMENTS: Apartment[] = [
  { id: '104',   name: 'Apartamento 104', bedrooms: 1, type: '1BR',       active: true },
  { id: '105',   name: 'Apartamento 105', bedrooms: 1, type: '1BR',       active: true },
  { id: '106',   name: 'Apartamento 106', bedrooms: 2, type: '2BR',       active: true },
  { id: '203',   name: 'Apartamento 203', bedrooms: 2, type: '2BR',       active: true },
  { id: '204',   name: 'Apartamento 204', bedrooms: 2, type: '2BR',       active: true },
  { id: '402',   name: 'Ático 402',       bedrooms: 2, type: '2BR_ATICO', active: true },
  { id: 'P3',    name: 'Piso 3',          bedrooms: 3, type: '3BR',       active: true },
  { id: 'AP2B',  name: 'Arenal 2B',       bedrooms: 1, type: '1BR',       active: true },
  { id: 'JXXIII',name: 'Juan XXIII',      bedrooms: 2, type: '2BR',       active: true },
]

const DEFAULT_PRICE_ENTRIES: PriceEntry[] = DEFAULT_PRICES_2026.map((p, i) => ({ ...p, id: `price_${i}` }))

// ─── Context types ────────────────────────────────────────────────────────────

interface DataContextValue {
  loading: boolean
  /** Colecciones que no se han podido leer. Si no está vacío, lo que se ve está incompleto. */
  erroresCarga: string[]
  /** Aviso del último guardado que ha fallado, o null. */
  errorGuardado: string | null
  cierraErrorGuardado: () => void
  apartments: Apartment[]
  prices: PriceEntry[]
  reservations: Reservation[]
  payments: Payment[]
  repairs: Repair[]
  expenses: Expense[]
  offerPrices: OfferPrice[]
  /** Ingresos brutos declarados (del Excel), por inmueble y mes. */
  incomes: IngresoMensual[]
  /** Ocupación declarada (del Excel), por inmueble y mes. */
  occupancies: OcupacionMensual[]
  /** Reparaciones declaradas en el Excel. Solo para comparar; el gasto real
   *  está en `repairs`, con proveedor y factura. */
  repairTotals: ReparacionMensual[]
  /** Registro de volcados de Excel: qué fichero, cuándo y quién lo subió. */
  importLogs: ImportLog[]

  addApartment:    (data: Omit<Apartment, 'id'> & { id?: string }) => Apartment
  updateApartment: (id: string, data: Partial<Apartment>) => void
  deleteApartment: (id: string) => void

  addPrice:    (data: Omit<PriceEntry, 'id'>) => PriceEntry
  updatePrice: (id: string, data: Partial<PriceEntry>) => void
  deletePrice: (id: string) => void

  addReservation:    (data: Omit<Reservation, 'id' | 'createdAt'>) => Reservation
  updateReservation: (id: string, data: Partial<Reservation>) => void
  deleteReservation: (id: string, currentPayments: Payment[]) => void

  addPayment:    (data: Omit<Payment, 'id' | 'createdAt'>) => Payment
  updatePayment: (id: string, data: Partial<Payment>) => void
  deletePayment: (id: string) => void

  addRepair:    (data: Omit<Repair, 'id' | 'createdAt'>) => Repair
  updateRepair: (id: string, data: Partial<Repair>) => void
  deleteRepair: (id: string) => void
  deleteRepairWithAudit: (repair: Repair, reason: string, deletedBy: string) => void

  deletedRepairs: DeletedRepair[]

  addExpense:    (data: Omit<Expense, 'id' | 'createdAt'>) => Expense
  updateExpense: (id: string, data: Partial<Expense>) => void
  deleteExpense: (id: string) => void
  importExpenses: (items: Expense[]) => Promise<number>
  importIncomes: (items: IngresoMensual[]) => Promise<number>
  importOccupancies: (items: OcupacionMensual[]) => Promise<number>
  importRepairTotals: (items: ReparacionMensual[]) => Promise<number>
  /** Borra lo importado de un Excel anterior de ese año que ya no está en el nuevo. */
  purgeImported: (year: number, conservar: {
    expenses: string[]; incomes: string[]; occupancies: string[]; repairTotals: string[]
  }) => Promise<number>
  /** Deja constancia de un volcado de Excel. */
  anotaVolcado: (datos: Omit<ImportLog, 'id' | 'at' | 'by'>) => void
  /** Sustituye las reservas de esos años (y sus cobros) por las nuevas. */
  reemplazaReservas: (
    nuevas: Omit<Reservation, 'id' | 'createdAt'>[], anios: string[],
  ) => Promise<{ borradas: number; creadas: number }>

  addOfferPrice:    (data: Omit<OfferPrice, 'id'>) => OfferPrice
  updateOfferPrice: (id: string, data: Partial<OfferPrice>) => void
  deleteOfferPrice: (id: string) => void
}

const DataContext = createContext<DataContextValue | null>(null)

// eslint-disable-next-line react-refresh/only-export-components -- patrón estándar de Context: hook + Provider en el mismo fichero
export function useData(): DataContextValue {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useData must be used inside DataProvider')
  return ctx
}

// ─── Provider ─────────────────────────────────────────────────────────────────

export function DataProvider({ children }: { children: ReactNode }) {
  const [apartments,  setApartments]  = useState<Apartment[]>([])
  const [prices,      setPrices]      = useState<PriceEntry[]>([])
  const [reservations,setReservations]= useState<Reservation[]>([])
  const [payments,    setPayments]    = useState<Payment[]>([])
  const [repairs,     setRepairs]     = useState<Repair[]>([])
  const [expenses,    setExpenses]    = useState<Expense[]>([])
  const [offerPrices, setOfferPrices] = useState<OfferPrice[]>([])
  const [deletedRepairs, setDeletedRepairs] = useState<DeletedRepair[]>([])
  const [incomes, setIncomes] = useState<IngresoMensual[]>([])
  const [occupancies, setOccupancies] = useState<OcupacionMensual[]>([])
  const [repairTotals, setRepairTotals] = useState<ReparacionMensual[]>([])
  const [importLogs, setImportLogs] = useState<ImportLog[]>([])
  const [ready, setReady] = useState({ apartments:false, prices:false, reservations:false, payments:false, repairs:false, expenses:false, offerPrices:false, deletedRepairs:false, incomes:false, occupancies:false, repairTotals:false, importLogs:false })

  const loading = !Object.values(ready).every(Boolean)
  /** Colecciones que no se han podido leer (permisos, red, cuota). Vacío si todo bien. */
  const [erroresCarga, setErroresCarga] = useState<string[]>([])
  /** Último guardado que Firestore ha rechazado, para avisar en pantalla. */
  const [errorGuardado, setErrorGuardado] = useState<string | null>(null)

  /**
   * Los altas, cambios y borrados de una sola ficha se lanzan sin esperar
   * (las pantallas cuentan con que devuelvan al momento), así que antes un
   * rechazo de Firestore —sin red, sin permiso, cuota— se perdía en silencio y
   * la pantalla daba el dato por guardado. Ahora cada escritura queda vigilada:
   * si falla, se registra y sale un aviso rojo que no se va solo.
   */
  function vigila(p: Promise<unknown>, que: string) {
    p.catch(err => {
      console.error(`[DataContext] No se ha podido ${que}`, err)
      const codigo = typeof err === 'object' && err && 'code' in err ? String((err as { code: unknown }).code) : ''
      setErrorGuardado(`No se ha podido ${que}${codigo ? ` (${codigo})` : ''}. Lo último que hiciste puede no haberse guardado.`)
    })
  }

  // ── Sesión ───────────────────────────────────────────────────────────────────
  // Los datos solo se piden con una sesión de persona Y que esté en CUENTAS:
  // una cuenta que no es de nadie de la casa no abre ninguna suscripción. El
  // rol decide además qué se pide, porque las reglas de Firestore no dejan a
  // «gastos» leer reparaciones y pedirlas solo daría errores.
  const [rol, setRol] = useState<Rol | null>(null)
  useEffect(() => observarSesion(u => setRol(esSesionReal(u) ? rolDe(usuarioDe(u)) : null)), [])

  // ── Real-time subscriptions ──────────────────────────────────────────────────
  useEffect(() => {
    if (!rol) return
    const mark = (k: keyof typeof ready) => setReady(r => ({ ...r, [k]: true }))
    // Un error de lectura ya no se convierte en «cargado y vacío» en silencio:
    // se deja la colección vacía para que la app arranque, pero se apunta y se
    // enseña un aviso rojo, porque una base que parece vacía invita a volver a
    // meter datos que ya estaban.
    const fallo = (k: keyof typeof ready) => (err: unknown) => {
      console.error(`[DataContext] No se ha podido leer «${k}»`, err)
      setErroresCarga(e => e.includes(k) ? e : [...e, k])
      mark(k)
    }
    const soloGestion: (keyof typeof ready)[] = ['repairs', 'deletedRepairs']
    if (rol !== 'gestion') soloGestion.forEach(mark)

    const subs = [
      // Se ordenan aquí una sola vez, con el orden de la casa: así sale igual en
      // todas las pantallas sin que cada una tenga que acordarse.
      onSnapshot(collection(db, 'apartments'),     s => { setApartments(ordenaApartamentos(s.docs.map(d => d.data() as Apartment))); mark('apartments') },    fallo('apartments')),
      onSnapshot(collection(db, 'prices'),         s => { setPrices(s.docs.map(d => d.data() as PriceEntry));          mark('prices') },         fallo('prices')),
      onSnapshot(collection(db, 'reservations'),   s => { setReservations(s.docs.map(d => d.data() as Reservation));   mark('reservations') },   fallo('reservations')),
      onSnapshot(collection(db, 'payments'),       s => { setPayments(s.docs.map(d => d.data() as Payment));           mark('payments') },       fallo('payments')),
      ...(rol === 'gestion' ? [onSnapshot(collection(db, 'repairs'),        s => { setRepairs(s.docs.map(d => d.data() as Repair));             mark('repairs') },        fallo('repairs')),] : []),
      onSnapshot(collection(db, 'expenses'),       s => { setExpenses(s.docs.map(d => d.data() as Expense));           mark('expenses') },       fallo('expenses')),
      onSnapshot(collection(db, 'offerPrices'),    s => { setOfferPrices(s.docs.map(d => d.data() as OfferPrice));     mark('offerPrices') },    fallo('offerPrices')),
      ...(rol === 'gestion' ? [onSnapshot(collection(db, 'deletedRepairs'), s => { setDeletedRepairs(s.docs.map(d => d.data() as DeletedRepair)); mark('deletedRepairs') }, fallo('deletedRepairs')),] : []),
      onSnapshot(collection(db, 'incomes'),        s => { setIncomes(s.docs.map(d => d.data() as IngresoMensual));      mark('incomes') },        fallo('incomes')),
      onSnapshot(collection(db, 'occupancies'),    s => { setOccupancies(s.docs.map(d => d.data() as OcupacionMensual)); mark('occupancies') },   fallo('occupancies')),
      onSnapshot(collection(db, 'repairTotals'),   s => { setRepairTotals(s.docs.map(d => d.data() as ReparacionMensual)); mark('repairTotals') },  fallo('repairTotals')),
      onSnapshot(collection(db, 'importLogs'),     s => { setImportLogs(s.docs.map(d => d.data() as ImportLog));           mark('importLogs') },    fallo('importLogs')),
    ]

    return () => subs.forEach(u => u())
  }, [rol])

  // ── Seed defaults on first run ───────────────────────────────────────────────
  useEffect(() => {
    // Sembrar escribe en apartments/prices/meta, que solo puede tocar gestión.
    if (rol !== 'gestion') return
    async function seed() {
      const metaRef = doc(db, 'meta', 'config')
      const snap = await getDoc(metaRef)
      if (snap.exists() && snap.data().seeded) return

      const batch = writeBatch(db)
      DEFAULT_APARTMENTS.forEach(a => batch.set(doc(db, 'apartments', a.id), stripUndef(a)))
      DEFAULT_PRICE_ENTRIES.forEach(p => batch.set(doc(db, 'prices', p.id), stripUndef(p)))
      batch.set(metaRef, { seeded: true, seededAt: new Date().toISOString() })
      await batch.commit()
    }
    seed().catch(err => console.error('[DataContext] No se ha podido sembrar la configuración inicial', err))
  }, [rol])

  // ── Apartments ───────────────────────────────────────────────────────────────
  function addApartment(data: Omit<Apartment, 'id'> & { id?: string }): Apartment {
    const id = data.id || nanoid()
    const item: Apartment = { ...data, id }
    vigila(setDoc(doc(db, 'apartments', id), stripUndef(item)), 'guardar en apartments')
    return item
  }
  function updateApartment(id: string, data: Partial<Apartment>) {
    vigila(updateDoc(doc(db, 'apartments', id), stripUndef(data)), 'actualizar en apartments')
  }
  function deleteApartment(id: string) {
    vigila(deleteDoc(doc(db, 'apartments', id)), 'borrar en apartments')
  }

  // ── Prices ───────────────────────────────────────────────────────────────────
  function addPrice(data: Omit<PriceEntry, 'id'>): PriceEntry {
    const id = nanoid()
    const item: PriceEntry = { ...data, id }
    vigila(setDoc(doc(db, 'prices', id), stripUndef(item)), 'guardar en prices')
    return item
  }
  function updatePrice(id: string, data: Partial<PriceEntry>) {
    vigila(updateDoc(doc(db, 'prices', id), stripUndef(data)), 'actualizar en prices')
  }
  function deletePrice(id: string) {
    vigila(deleteDoc(doc(db, 'prices', id)), 'borrar en prices')
  }

  // ── Reservations ─────────────────────────────────────────────────────────────
  function addReservation(data: Omit<Reservation, 'id' | 'createdAt'>): Reservation {
    const id = nanoid()
    const item: Reservation = { ...data, id, createdAt: new Date().toISOString() }
    vigila(setDoc(doc(db, 'reservations', id), stripUndef(item)), 'guardar en reservations')
    return item
  }
  function updateReservation(id: string, data: Partial<Reservation>) {
    vigila(updateDoc(doc(db, 'reservations', id), stripUndef(data)), 'actualizar en reservations')
  }
  function deleteReservation(id: string, currentPayments: Payment[]) {
    vigila(deleteDoc(doc(db, 'reservations', id)), 'borrar en reservations')
    currentPayments
      .filter(p => p.reservationId === id)
      .forEach(p => vigila(deleteDoc(doc(db, 'payments', p.id)), 'borrar en payments'))
  }

  // ── Payments ─────────────────────────────────────────────────────────────────
  function addPayment(data: Omit<Payment, 'id' | 'createdAt'>): Payment {
    const id = nanoid()
    const item: Payment = { ...data, id, createdAt: new Date().toISOString() }
    vigila(setDoc(doc(db, 'payments', id), stripUndef(item)), 'guardar en payments')
    return item
  }
  function updatePayment(id: string, data: Partial<Payment>) {
    vigila(updateDoc(doc(db, 'payments', id), stripUndef(data)), 'actualizar en payments')
  }
  function deletePayment(id: string) {
    vigila(deleteDoc(doc(db, 'payments', id)), 'borrar en payments')
  }

  // ── Repairs ──────────────────────────────────────────────────────────────────
  function addRepair(data: Omit<Repair, 'id' | 'createdAt'>): Repair {
    const id = nanoid()
    const item: Repair = { ...data, id, createdAt: new Date().toISOString() }
    vigila(setDoc(doc(db, 'repairs', id), stripUndef(item)), 'guardar en repairs')
    return item
  }
  function updateRepair(id: string, data: Partial<Repair>) {
    vigila(updateDoc(doc(db, 'repairs', id), stripUndef(data)), 'actualizar en repairs')
  }
  function deleteRepair(id: string) {
    vigila(deleteDoc(doc(db, 'repairs', id)), 'borrar en repairs')
  }
  function deleteRepairWithAudit(repair: Repair, reason: string, deletedBy: string) {
    const entry: DeletedRepair = {
      id: nanoid(),
      originalId: repair.id,
      reason,
      deletedAt: new Date().toISOString(),
      deletedBy,
      apartmentId: repair.apartmentId,
      repairDate: repair.repairDate,
      item: repair.item,
      supplier: repair.supplier,
      document: repair.document,
      amount: repair.amount,
      entryNumber: repair.entryNumber,
    }
    const batch = writeBatch(db)
    batch.set(doc(db, 'deletedRepairs', entry.id), stripUndef(entry))
    batch.delete(doc(db, 'repairs', repair.id))
    vigila(batch.commit(), 'borrar la reparación')
  }

  // ── Expenses ─────────────────────────────────────────────────────────────────
  function addExpense(data: Omit<Expense, 'id' | 'createdAt'>): Expense {
    const id = nanoid()
    const item: Expense = { ...data, id, createdAt: new Date().toISOString() }
    vigila(setDoc(doc(db, 'expenses', id), stripUndef(item)), 'guardar en expenses')
    return item
  }
  function updateExpense(id: string, data: Partial<Expense>) {
    vigila(updateDoc(doc(db, 'expenses', id), stripUndef(data)), 'actualizar en expenses')
  }
  function deleteExpense(id: string) {
    vigila(deleteDoc(doc(db, 'expenses', id)), 'borrar en expenses')
  }
  /**
   * Alta masiva desde el Excel. Cada apunte trae un id estable
   * (inmueble+mes+concepto), así que reimportar el mismo fichero actualiza los
   * apuntes en lugar de duplicarlos. Firestore limita el lote a 500 escrituras.
   */
  async function importOccupancies(items: OcupacionMensual[]): Promise<number> {
    for (let i = 0; i < items.length; i += 400) {
      const batch = writeBatch(db)
      for (const item of items.slice(i, i + 400)) {
        batch.set(doc(db, 'occupancies', item.id), stripUndef(item))
      }
      await batch.commit()
    }
    return items.length
  }
  /** Mismo criterio que los gastos: id estable, reimportar actualiza. */
  async function importIncomes(items: IngresoMensual[]): Promise<number> {
    for (let i = 0; i < items.length; i += 400) {
      const batch = writeBatch(db)
      for (const item of items.slice(i, i + 400)) {
        batch.set(doc(db, 'incomes', item.id), stripUndef(item))
      }
      await batch.commit()
    }
    return items.length
  }
  /**
   * Reparaciones declaradas en el Excel. No se dan de alta como gasto: solo se
   * guardan para poder compararlas con las de la pantalla de Reparaciones.
   */
  async function importRepairTotals(items: ReparacionMensual[]): Promise<number> {
    for (let i = 0; i < items.length; i += 400) {
      const batch = writeBatch(db)
      for (const item of items.slice(i, i + 400)) {
        batch.set(doc(db, 'repairTotals', item.id), stripUndef(item))
      }
      await batch.commit()
    }
    return items.length
  }
  /**
   * Borra lo que vino de un Excel anterior de ese mismo ejercicio y ya no está
   * en el fichero nuevo.
   *
   * Sin esto, reimportar solo añade y actualiza: una línea que el propietario
   * quite del Excel seguiría viva en la app para siempre, y la app dejaría de
   * decir lo mismo que el fichero que manda.
   *
   * Solo toca documentos cuyo id empieza por `xls-<año>`, que es el que pone el
   * importador. Lo dado de alta a mano lleva un id aleatorio y no se toca nunca.
   */
  async function purgeImported(year: number, conservar: {
    expenses: string[]; incomes: string[]; occupancies: string[]; repairTotals: string[]
  }): Promise<number> {
    const prefijo = `xls-${year}`
    const objetivos: [string, { id: string }[], string[]][] = [
      ['expenses',     expenses,     conservar.expenses],
      ['incomes',      incomes,      conservar.incomes],
      ['occupancies',  occupancies,  conservar.occupancies],
      ['repairTotals', repairTotals, conservar.repairTotals],
    ]
    let borrados = 0
    for (const [nombre, actuales, mantener] of objetivos) {
      const vivos = new Set(mantener)
      const sobran = actuales.filter(d => d.id.startsWith(prefijo) && !vivos.has(d.id))
      for (let i = 0; i < sobran.length; i += 400) {
        const batch = writeBatch(db)
        for (const d of sobran.slice(i, i + 400)) batch.delete(doc(db, nombre, d.id))
        await batch.commit()
      }
      borrados += sobran.length
    }
    return borrados
  }
  /**
   * Deja constancia de cada volcado de Excel. No participa en ningún cálculo:
   * es el histórico que permite saber, meses después, qué fichero trajo cada
   * cifra, cuándo entró y quién lo subió.
   */
  function anotaVolcado(datos: Omit<ImportLog, 'id' | 'at' | 'by'>) {
    const id = nanoid()
    const item: ImportLog = {
      ...datos,
      id,
      at: new Date().toISOString(),
      by: usuarioActual() ?? '—',
    }
    vigila(setDoc(doc(db, 'importLogs', id), stripUndef(item)), 'guardar en importLogs')
  }
  /**
   * Cambia el juego de reservas de unos años concretos: borra las de esos años
   * con sus cobros y mete las nuevas, cada una con su cobro pendiente.
   *
   * Va por años y no de golpe porque los calendarios se suben de uno en uno:
   * subir el de 2026 no puede llevarse por delante lo de 2022 a 2025.
   *
   * Es la operación más destructiva de la app. Firestore no deja hacerla en
   * una sola transacción (son miles de escrituras), así que va en lotes y en
   * el orden que no deja nada a medias (auditoría 15/12/2026; antes se borraba
   * primero y, si fallaba un lote, el año quedaba vacío o a medias):
   *   1. Se escribe todo lo nuevo. Si falla, se quita lo poco que se llegó a
   *      escribir y lo viejo sigue intacto: es como si no se hubiera tocado.
   *   2. Solo con todo lo nuevo ya guardado se borra lo viejo. Si eso falla,
   *      lo que queda son reservas duplicadas (viejas + nuevas), que se ven y
   *      se pueden volver a sustituir, nunca un año perdido.
   * Quien la llama tiene que haber avisado antes; aquí ya no se pregunta.
   */
  async function reemplazaReservas(
    nuevas: Omit<Reservation, 'id' | 'createdAt'>[], anios: string[],
  ): Promise<{ borradas: number; creadas: number }> {
    const afectados = new Set(anios)
    const viejas = reservations.filter(r => afectados.has(r.checkIn.slice(0, 4))).map(r => r.id)
    const viejasSet = new Set(viejas)
    const cobrosViejos = payments.filter(p => viejasSet.has(p.reservationId)).map(p => p.id)

    type Escritura = { col: 'reservations' | 'payments'; id: string; datos?: object }
    const enLotes = async (trabajo: Escritura[], hecho?: (e: Escritura) => void) => {
      for (let i = 0; i < trabajo.length; i += 400) {
        const trozo = trabajo.slice(i, i + 400)
        const batch = writeBatch(db)
        for (const t of trozo) {
          if (t.datos) batch.set(doc(db, t.col, t.id), stripUndef(t.datos))
          else batch.delete(doc(db, t.col, t.id))
        }
        await batch.commit()
        trozo.forEach(t => hecho?.(t))
      }
    }

    // 1) Lo nuevo.
    const ahora = new Date().toISOString()
    const altas: Escritura[] = nuevas.flatMap(datos => {
      const id = nanoid()
      const reserva: Reservation = { ...datos, id, createdAt: ahora }
      const escrituras: Escritura[] = [{ col: 'reservations', id, datos: reserva }]
      // Una reserva anulada o sin importe no deja nada que cobrar.
      if (datos.total > 0 && datos.status !== 'cancelada') {
        const pago: Payment = {
          id: nanoid(), reservationId: id, amount: datos.total, received: false, createdAt: ahora,
        }
        escrituras.push({ col: 'payments', id: pago.id, datos: pago })
      }
      return escrituras
    })
    const escritas: Escritura[] = []
    try {
      await enLotes(altas, e => escritas.push(e))
    } catch (err) {
      // Deshacer lo que sí entró, para que lo viejo siga siendo lo único.
      await enLotes(escritas.map(e => ({ col: e.col, id: e.id }))).catch(e2 =>
        console.error('[reemplazaReservas] No se pudo deshacer el alta parcial', e2))
      throw err
    }

    // 2) Ahora sí, lo viejo.
    await enLotes([
      ...cobrosViejos.map(id => ({ col: 'payments' as const, id })),
      ...viejas.map(id => ({ col: 'reservations' as const, id })),
    ])

    return { borradas: viejas.length, creadas: nuevas.length }
  }
  async function importExpenses(items: Expense[]): Promise<number> {
    for (let i = 0; i < items.length; i += 400) {
      const batch = writeBatch(db)
      for (const item of items.slice(i, i + 400)) {
        batch.set(doc(db, 'expenses', item.id), stripUndef(item))
      }
      await batch.commit()
    }
    return items.length
  }

  // ── Offer prices ─────────────────────────────────────────────────────────────
  function addOfferPrice(data: Omit<OfferPrice, 'id'>): OfferPrice {
    const id = nanoid()
    const item: OfferPrice = { ...data, id }
    vigila(setDoc(doc(db, 'offerPrices', id), stripUndef(item)), 'guardar en offerPrices')
    return item
  }
  function updateOfferPrice(id: string, data: Partial<OfferPrice>) {
    vigila(updateDoc(doc(db, 'offerPrices', id), stripUndef(data)), 'actualizar en offerPrices')
  }
  function deleteOfferPrice(id: string) {
    vigila(deleteDoc(doc(db, 'offerPrices', id)), 'borrar en offerPrices')
  }

  return (
    <DataContext.Provider value={{
      loading, erroresCarga, errorGuardado, cierraErrorGuardado: () => setErrorGuardado(null), apartments, prices, reservations, payments, repairs, expenses, offerPrices, incomes, occupancies, repairTotals, importLogs,
      deletedRepairs,
      addApartment, updateApartment, deleteApartment,
      addPrice, updatePrice, deletePrice,
      addReservation, updateReservation, deleteReservation,
      addPayment, updatePayment, deletePayment,
      addRepair, updateRepair, deleteRepair, deleteRepairWithAudit,
      addExpense, updateExpense, deleteExpense, importExpenses, importIncomes, importOccupancies, importRepairTotals, purgeImported, anotaVolcado, reemplazaReservas,
      addOfferPrice, updateOfferPrice, deleteOfferPrice,
    }}>
      {children}
    </DataContext.Provider>
  )
}
