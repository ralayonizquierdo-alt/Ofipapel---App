# App Android de reparto (Rober, 4/12/2026)

APK que abre `/repartidor` del ERP (`capacitor.config.json` → `server.url`). La web es la misma: los cambios del ERP llegan
solos, sin reinstalar. Lo que añade la app:

- **Permiso de ubicación de Android** (como Google Maps). En la web, un «No permitir» del navegador bloqueaba la ubicación
  para siempre y sin que nadie supiera dónde quitarlo (4/12/2026: 6 de 7 móviles).
- **Ubicación con la pantalla apagada**: `@capacitor-community/background-geolocation` (servicio con aviso fijo) mientras
  la ruta está abierta. El envío va por `CapacitorHttp`, el HTTP nativo, porque Android frena la WebView en segundo plano.
  El código web está en `src/reparto-app/nativo.ts`; fuera de la app no hace nada.

## Descarga
`https://ofipapel-erp-propio-preview.netlify.app/descargas/reparto-ofipapel.apk`. Para instalarla, el móvil pide permitir
«instalar apps de origen desconocido» para Chrome o WhatsApp.

## Compilar
Hace falta Node 24, Java 21 y el SDK de Android (plataforma 37, build-tools 36).

```bash
npm install                    # el postinstall corrige el build.gradle del plugin (arreglar-plugin.cjs)
npx cap sync android
cd android && ./gradlew assembleRelease
cp app/build/outputs/apk/release/app-release.apk ../../public/descargas/reparto-ofipapel.apk
```

**Firma**: `android/keystore.properties` (NO se sube) apunta al `.jks`. El keystore y su contraseña están en Supabase Vault
(`reparto_android_keystore` en base64 y `reparto_android_keystore_clave`). Se firma siempre con la misma clave: con otra,
Android no deja actualizar y hay que desinstalar. Sube `versionCode` en `android/app/build.gradle` en cada APK nuevo.
