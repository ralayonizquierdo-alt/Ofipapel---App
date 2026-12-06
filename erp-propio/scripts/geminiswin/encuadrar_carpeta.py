"""Copia encuadrada de la carpeta de imágenes de GeminisWin (5/12/2026, pedido por Rober).

Lee la carpeta de imágenes SOLO LECTURA y crea al lado otra con EXACTAMENTE la misma estructura (mismas
subcarpetas, mismos nombres de fichero, mismo formato), pero con cada foto encuadrada igual que en la web nueva:
cuadrado blanco de 800 px, producto centrado ocupando el 84 % del lado, ampliado si hace falta y con enfoque suave.
Luego basta con cambiar una carpeta por la otra.

  python encuadrar_carpeta.py ORIGEN DESTINO              hace la copia (si se corta, al relanzarlo sigue donde iba)
  python encuadrar_carpeta.py ORIGEN DESTINO --prueba 50  solo las 50 primeras fotos, para mirarlas antes

Reglas:
  · ORIGEN no se toca nunca: solo se lee. DESTINO no puede estar dentro de ORIGEN ni ser la misma carpeta.
  · Cada fichero sale con su mismo nombre y su mismo formato (.jpg sigue siendo JPEG, .png sigue siendo PNG).
  · Lo que no se puede o no se debe encuadrar se copia tal cual: GIF, fotos de menos de 60 px (las hay de 1×1),
    fotos ya encuadradas (800 × 800), ficheros que no son imagen y fotos que no se pueden leer.
  · Thumbs.db y desktop.ini (ficheros de Windows) no se copian.
  · Al terminar deja en DESTINO el informe «_informe_encuadre.csv» (no es una foto: se puede borrar), con cada
    fichero, qué se hizo y la calidad. «mala» = el producto se ha ampliado más de 3 veces: conviene otra foto.

Necesita Pillow (el mismo que usa el espejo) y espejo_geminiswin.py en la misma carpeta.
"""
import csv
import datetime as dt
import os
import shutil
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import espejo_geminiswin as espejo  # noqa: E402  (encuadrar_foto: el mismo encuadre que el espejo)

FORMATO = {'.jpg': 'JPEG', '.jpeg': 'JPEG', '.png': 'PNG', '.webp': 'WEBP'}
NO_COPIAR = {'thumbs.db', 'desktop.ini'}


def main():
    argv = sys.argv[1:]
    prueba = None
    if '--prueba' in argv:
        # El número va justo detrás de --prueba: se quita antes de contar ORIGEN y DESTINO (fallaba con «--prueba 50»).
        i = argv.index('--prueba')
        if i + 1 < len(argv) and argv[i + 1].isdigit():
            prueba = int(argv.pop(i + 1))
        else:
            prueba = 50
    args = [a for a in argv if not a.startswith('--')]
    if len(args) != 2:
        print(__doc__)
        return 2
    origen, destino = (os.path.abspath(a) for a in args[:2])
    if espejo._PIL is None:
        print('Falta Pillow: python -m pip install pillow')
        return 1
    if not os.path.isdir(origen):
        print(f'No encuentro la carpeta de origen: {origen}')
        return 1
    o, d = os.path.normcase(origen).rstrip('\\/'), os.path.normcase(destino).rstrip('\\/')
    if d == o or d.startswith(o + os.sep):
        print('El destino no puede ser la carpeta de origen ni estar dentro de ella.')
        return 1

    filas, cuenta, hechas = [], {}, 0
    inicio = dt.datetime.now()
    for raiz, carpetas, ficheros in os.walk(origen):
        carpetas.sort()
        rel = os.path.relpath(raiz, origen)
        sal = destino if rel == '.' else os.path.join(destino, rel)
        os.makedirs(sal, exist_ok=True)
        for n in sorted(ficheros):
            if n.lower() in NO_COPIAR:
                continue
            src, dst = os.path.join(raiz, n), os.path.join(sal, n)
            relf = os.path.normpath(os.path.join(rel, n))
            # Si se cortó, sigue donde iba: lo ya hecho y más nuevo que el original no se repite.
            if os.path.exists(dst) and os.path.getmtime(dst) >= os.path.getmtime(src):
                cuenta['ya estaba'] = cuenta.get('ya estaba', 0) + 1
                continue
            fmt = FORMATO.get(os.path.splitext(n)[1].lower())
            que, calidad = 'copiada tal cual', ''
            try:
                if fmt:
                    with open(src, 'rb') as h:
                        datos = h.read()
                    nuevo, motivo = espejo.encuadrar_foto(datos, fmt)
                    if nuevo:
                        with open(dst, 'wb') as h:
                            h.write(nuevo)
                        que, calidad = 'encuadrada', motivo
                    else:
                        shutil.copy2(src, dst)
                        que = {'vacia': 'copiada tal cual (vacía, menos de 60 px)', 'ya': 'copiada tal cual (ya encuadrada)'}.get(
                            motivo, 'copiada tal cual (no se pudo leer)')
                        calidad = 'vacia' if motivo == 'vacia' else ''
                else:
                    shutil.copy2(src, dst)
            except OSError as e:
                que = f'ERROR: {e}'
            filas.append({'fichero': relf, 'que': que, 'calidad': calidad})
            cuenta[que] = cuenta.get(que, 0) + 1
            if calidad:
                cuenta[f'calidad {calidad}'] = cuenta.get(f'calidad {calidad}', 0) + 1
            if fmt:
                hechas += 1
                if hechas % 500 == 0:
                    print(f'{hechas} fotos · {dt.datetime.now() - inicio}', flush=True)
                if prueba and hechas >= prueba:
                    break
        if prueba and hechas >= prueba:
            break

    nombre = os.path.join(destino, '_informe_encuadre.csv')
    nuevo_informe = not os.path.exists(nombre)
    with open(nombre, 'a', newline='', encoding='utf-8-sig') as h:
        w = csv.DictWriter(h, fieldnames=['fichero', 'que', 'calidad'], delimiter=';')
        if nuevo_informe:
            w.writeheader()
        w.writerows(filas)
    print(f'Terminado en {dt.datetime.now() - inicio}.')
    for k, v in sorted(cuenta.items()):
        print(f'  {k}: {v}')
    print(f'Informe: {nombre}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
