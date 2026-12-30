// «Correo de proveedores» y «Propuestas de proveedor» enseñan los mismos documentos: al atender uno, la cuenta de las dos
// pestañas se refresca al momento, sin esperar al minuto (Rober, 30/12/2026).
export const EVENTO_DOCUMENTOS = 'erp:documentos-atendidos'
export const avisarDocumentos = () => window.dispatchEvent(new Event(EVENTO_DOCUMENTOS))
