import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { MINIMA } from './src/reparto-app/minima.ts'

// App de los repartidores (/repartidor) en su propia construcción: pesa una décima parte que el ERP y su fichero solo cambia
// cuando cambia Reparto, así los móviles no descargan nada cuando se publica otra cosa. Va DESPUÉS de la del ERP y en la misma
// carpeta (package.json → build). Aquí no puede entrar nada que cambie en cada publicación (fecha, commit…).
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'version-repartidor',
      generateBundle(_opciones, ficheros) {
        const entrada = Object.values(ficheros).find((f) => f.type === 'chunk' && f.isEntry)
        if (!entrada) throw new Error('Falta la entrada de la app de reparto')
        this.emitFile({ type: 'asset', fileName: 'version-repartidor.json', source: JSON.stringify({ entrada: entrada.fileName.split('/').pop(), minima: MINIMA }) })
      },
    },
  ],
  base: process.env.VITE_BASE_PATH ?? '/Ofipapel---App/erp-propio/',
  build: {
    emptyOutDir: false, // conserva lo que acaba de construir el ERP
    copyPublicDir: false,
    rollupOptions: { input: { repartidor: fileURLToPath(new URL('./repartidor.html', import.meta.url)) } },
  },
})
