// El plugin @capacitor-community/background-geolocation 1.3.2 trae un build.gradle de 2023 que el Gradle de Capacitor 9 ya
// no acepta (proguard-android.txt, lintOptions y su propio AGP 8.0.0). Se corrige tras cada «npm install» (postinstall).
const fs = require('fs')
const f = require.resolve('@capacitor-community/background-geolocation/package.json').replace(/package\.json$/, 'android/build.gradle')
let s = fs.readFileSync(f, 'utf8')
s = s
  .replace(/buildscript \{[\s\S]*?\n\}\n/, '')
  .replace("getDefaultProguardFile('proguard-android.txt')", "getDefaultProguardFile('proguard-android-optimize.txt')")
  .replace('lintOptions {', 'lint {')
fs.writeFileSync(f, s)
console.log('background-geolocation: build.gradle corregido')
