/**
 * Redimensiona y comprime una foto en el propio navegador antes de subirla.
 * Las fotos de móvil sin comprimir (a menudo 5-15 MB) superan el límite de
 * las Server Actions de Next.js (1 MB por defecto) y el límite de payload de
 * las funciones serverless de Vercel (~4,5 MB), así que hace falta reducirlas
 * de verdad, no solo subir el límite de configuración.
 */
export async function comprimirImagen(
  archivo: File,
  { maxDimension = 1600, calidad = 0.8 }: { maxDimension?: number; calidad?: number } = {}
): Promise<File> {
  if (!archivo.type.startsWith("image/")) return archivo;

  try {
    const bitmap = await createImageBitmap(archivo);
    const escala = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const ancho = Math.round(bitmap.width * escala);
    const alto = Math.round(bitmap.height * escala);

    const canvas = document.createElement("canvas");
    canvas.width = ancho;
    canvas.height = alto;
    const ctx = canvas.getContext("2d");
    if (!ctx) return archivo;
    ctx.drawImage(bitmap, 0, 0, ancho, alto);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", calidad)
    );
    if (!blob || blob.size >= archivo.size) return archivo;

    const nombre = archivo.name.replace(/\.\w+$/, "") + ".jpg";
    return new File([blob], nombre, { type: "image/jpeg" });
  } catch {
    return archivo;
  }
}
