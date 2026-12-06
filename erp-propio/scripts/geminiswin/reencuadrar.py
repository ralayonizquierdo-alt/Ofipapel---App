"""Corrige el encuadre de la carpeta de imágenes (6/12/2026, Rober: «veo que aún no están bien»).

El encuadre del 5/12 (v1) dejó sin margen las fotos en las que el producto toca un borde en la foto del proveedor
(las tomaba por fotos de ambiente) y no tocó las que ya venían en 800 × 800 aunque no tuvieran margen. Son ~7 %.
Este programa vuelve a encuadrar SOLO esas, desde la foto ORIGINAL, con el encuadre corregido (v3, el mismo que usan
ya el espejo y la mano del Fotógrafo), y las deja en la carpeta de imágenes con su mismo nombre y formato.

  python reencuadrar.py ORIGINAL V1 ACTUAL --prueba 40   deja 40 corregidas en .\\reencuadre_prueba para mirarlas; no toca ACTUAL
  python reencuadrar.py ORIGINAL V1 ACTUAL --aplicar     sustituye en ACTUAL las que hay que corregir

  ORIGINAL = \\\\Server-ofipapel\\e\\Imagenes_original_2026-12   (las fotos antes del 5/12: solo se leen)
  V1       = C:\\Ofipapel\\Imagenes_encuadradas                 (lo que se puso el 5/12: solo se lee)
  ACTUAL   = \\\\Server-ofipapel\\e\\Imagenes                     (la carpeta de verdad)

Reglas:
  · Solo se toca una foto de ACTUAL si sigue siendo EXACTAMENTE la del 5/12 (misma huella que en V1). Si alguien la ha
    cambiado después (GeminisWin, la mano del Fotógrafo, a mano), se deja como está.
  · Solo se escribe si el encuadre corregido sale distinto del del 5/12. Las que ya estaban bien no se reescriben.
  · Se escribe de una vez (fichero temporal y cambio de nombre): nunca queda una foto a medias.
  · No se borra nada. ORIGINAL y V1 siguen intactas: con ellas se puede volver atrás.
  · Al terminar deja _informe_reencuadre.csv junto al programa.
"""
import csv
import datetime as dt
import hashlib
import os
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import espejo_geminiswin as espejo  # noqa: E402  (encuadrar_foto: el mismo encuadre que el espejo)

FORMATO = {'.jpg': 'JPEG', '.jpeg': 'JPEG', '.png': 'PNG', '.webp': 'WEBP'}


def leer(ruta):
    with open(ruta, 'rb') as h:
        return h.read()


def huella(datos):
    return hashlib.sha1(datos).hexdigest()


def main():
    argv = sys.argv[1:]
    prueba = None
    if '--prueba' in argv:
        i = argv.index('--prueba')
        prueba = int(argv.pop(i + 1)) if i + 1 < len(argv) and argv[i + 1].isdigit() else 40
    aplicar = '--aplicar' in argv
    args = [a for a in argv if not a.startswith('--')]
    if len(args) != 3 or (aplicar and prueba):
        print(__doc__)
        return 2
    original, v1, actual = (os.path.abspath(a) for a in args)
    if not aplicar and not prueba:
        print('Falta --prueba N o --aplicar.')
        return 2
    if espejo._PIL is None:
        print('Falta Pillow: python -m pip install pillow')
        return 1
    for c in (original, v1, actual):
        if not os.path.isdir(c):
            print(f'No encuentro la carpeta: {c}')
            return 1
    salida_prueba = os.path.join(AQUI, 'reencuadre_prueba')

    filas, cuenta, vistas, corregidas = [], {}, 0, 0
    inicio = dt.datetime.now()
    for raiz, carpetas, ficheros in os.walk(v1):
        carpetas.sort()
        rel = os.path.relpath(raiz, v1)
        for n in sorted(ficheros):
            fmt = FORMATO.get(os.path.splitext(n)[1].lower())
            if not fmt:
                continue
            relf = os.path.normpath(os.path.join(rel, n))
            p_orig, p_v1, p_act = (os.path.join(c, relf) for c in (original, v1, actual))
            vistas += 1
            if vistas % 1000 == 0:
                print(f'{vistas} fotos vistas · {corregidas} corregidas · {dt.datetime.now() - inicio}', flush=True)
            que = ''
            try:
                if not os.path.exists(p_act) or not os.path.exists(p_orig):
                    que = 'no está en ACTUAL u ORIGINAL: se deja'
                else:
                    d_v1 = leer(p_v1)
                    if huella(leer(p_act)) != huella(d_v1):
                        que = 'cambiada después del 5/12: se deja'
                    else:
                        d_orig = leer(p_orig)
                        nuevo, motivo = espejo.encuadrar_foto(d_orig, fmt)
                        datos = nuevo if nuevo else d_orig
                        if datos == d_v1:
                            que = ''          # ya estaba bien: ni se cuenta en el informe
                        else:
                            que = 'corregida'
                            corregidas += 1
                            destino = os.path.join(salida_prueba, relf) if prueba else p_act
                            os.makedirs(os.path.dirname(destino), exist_ok=True)
                            tmp = destino + '.reencuadre.tmp'
                            with open(tmp, 'wb') as h:
                                h.write(datos)
                            os.replace(tmp, destino)
            except OSError as e:
                que = f'ERROR: {e}'
            if que:
                filas.append({'fichero': relf, 'que': que})
                k = 'ERROR' if que.startswith('ERROR') else que
                cuenta[k] = cuenta.get(k, 0) + 1
            if prueba and corregidas >= prueba:
                break
        if prueba and corregidas >= prueba:
            break

    nombre = os.path.join(AQUI, '_informe_reencuadre.csv')
    with open(nombre, 'w', newline='', encoding='utf-8-sig') as h:
        w = csv.DictWriter(h, fieldnames=['fichero', 'que'], delimiter=';')
        w.writeheader()
        w.writerows(filas)
    print(f'Terminado en {dt.datetime.now() - inicio}. Fotos vistas: {vistas}.')
    for k, v in sorted(cuenta.items()):
        print(f'  {k}: {v}')
    print(f'Informe: {nombre}')
    if prueba:
        print(f'Prueba: las corregidas están en {salida_prueba} (ACTUAL no se ha tocado).')
    return 0


if __name__ == '__main__':
    sys.exit(main())
