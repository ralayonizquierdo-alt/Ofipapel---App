// Operativa del Gestor de Devoluciones 2.0, en español sencillo.

const BLOQUES: { titulo: string; pasos: string[] }[] = [
  {
    titulo: 'Almacén: pedir un abono',
    pasos: [
      'Entra en «Petición de Abono», busca el artículo y pon la cantidad, el motivo, de dónde viene, el nº de traspaso y quién lo entrega.',
      'Puedes añadir fotos. Al guardar sale el número de expediente y puedes imprimir el resguardo y la etiqueta.',
      'Si la mercancía llegó rota del transporte, usa «Rotura de transporte»: pide el nº de pedido, la factura y el parte, y va directa a reclamar.',
      'Si un artículo viene en la factura pero no ha llegado (o llegaron menos unidades), usa «Falta de artículos»: igual que la rotura de transporte, pero sin traspaso, sin etiquetas y sin fotos obligatorias. Al cuadrarla con el abono (o cuando el proveedor envía lo que faltaba) queda cerrada; su Excel de abono va contra el almacén 04.',
      'Si han llegado más unidades de las facturadas, usa «Unidades de más»: no se reclama ni se traspasa nada. A Compras le llega un correo con el pedido, la factura y las unidades que sobran, para ponerlas como bonificación en la liquidación.',
    ],
  },
  {
    titulo: 'Compras: decidir, reclamar y cuadrar',
    pasos: [
      'En «Gestión de Roturas», la bandeja enseña lo que espera decisión: reclamar al proveedor, separar para que se lo lleve o destruir por obsoleto.',
      '«Reclamar a proveedor» junta los artículos de un proveedor y le manda el correo con el PDF.',
      '«Cuadrar abonos»: cuando llega el abono o el género, marca cada artículo como abonado o compensado y sube el documento.',
      'Si el abono llega por correo, sale solo en Gestor de Pedidos 2.0 → «Propuestas de proveedor» con su reclamación ya marcada: se cuadra desde allí.',
      'Al cuadrar un abono, Gemma recibe el encargo de meter la compra negativa en GeminisWin. En «Lotes cuadrados» se ve si ya está registrado.',
    ],
  },
  {
    titulo: 'Almacén: destruir',
    pasos: [
      'En «Mis tareas» aparece lo que ya se puede destruir o lo que está separado para el proveedor.',
      'Imprime el listado, destruye y confírmalo. Queda apuntado quién y cuándo.',
    ],
  },
  {
    titulo: 'Qué hay que saber',
    pasos: [
      'El stock no se mueve desde aquí: manda GeminisWin. Los traspasos se hacen allí y aquí solo se apunta su número.',
      'Un expediente no se borra: se anula, con el motivo, y queda en el historial.',
      'Sin cobertura en el almacén: pulsa «Modo sin conexión» en Petición de Abono. La petición y sus fotos se guardan en el móvil y se envían solas al volver la red. Tiene que estar el ERP ya abierto en ese móvil: sin red no se puede abrir desde cero.',
      'Arriba: el buscador (Ctrl+K) encuentra cualquier expediente por número, artículo o proveedor; las campanas avisan de peticiones nuevas (roja), reclamaciones esperando al proveedor (naranja) y artículos por destruir (gris).',
      'Compras recibe un correo cuando Almacén registra una rotura de transporte y cuando se cuadra un documento con abonos. El correo de destino se pone en Administración.',
    ],
  },
]

export function OperativaDevoluciones() {
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <h1 className="text-2xl font-semibold tracking-tight">Operativa</h1>
      {BLOQUES.map((b) => (
        <section key={b.titulo} className="bg-card rounded-lg border p-4">
          <h2 className="mb-2 text-base font-semibold">{b.titulo}</h2>
          <ol className="text-muted-foreground ml-5 list-decimal space-y-1 text-sm">
            {b.pasos.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  )
}
