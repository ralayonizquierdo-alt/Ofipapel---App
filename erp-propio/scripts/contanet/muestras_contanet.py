"""Muestras de ContaNet para sacar el formato de sus ficheros (notas 614, 623 y 628, 17/12/2026).

La contabilidad de ContaNet no está en SQL Server, sino en ficheros propios (pares .NSd de datos + .NSC de
índice, registros de longitud fija). Para mapear cada campo hace falta comparar los bytes con los CSV que se
exportaron de ContaNet en noviembre. Este programa:
  1. Lee, SOLO LECTURA, el principio de los ficheros de la empresa indicada (por defecto la 22, Ofipapel 2026),
     las fichas .NST y el principio de los CSV exportados.
  2. Los manda al ERP (tabla privada cn_muestra, solo la lee un administrador) por la función espejo-cn-ingesta,
     con la clave del puente. No escribe nada en el disco ni en ContaNet y no abre ContaNet.

Uso (doble clic en muestras_contanet.bat, o):
  python muestras_contanet.py               mandar las muestras
  python muestras_contanet.py --ver         NO manda nada: dice qué mandaría (nombres y tamaños)
  python muestras_contanet.py --ping        comprobar la clave

Necesita junto a este fichero (o en la carpeta de arriba) puente_reparto.clave. Solo Python estándar.
"""
import base64
import datetime
import glob
import json
import os
import socket
import sys
import urllib.error
import urllib.request

URL = 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/espejo-cn-ingesta'
CARPETA_DATOS = r'C:\Users\Usuario\Documents\ContaNet\DATOS\DATOS'
CARPETAS_CSV = [r'P:\ARCHIVOS OFIPAPEL\LISTADOS AUTOMATIZADOS', r'\\SERVER-OFIPAPEL\ARCHIVOS OFIPAPEL\LISTADOS AUTOMATIZADOS']
EMPRESA = '22'
# Ficheros de la empresa: nombre sin número → cuánto leer del principio de cada .NSd y .NSC.
FICHEROS = ['EXTRA{e}', 'IVA01{e}', 'NsTra{e}', 'PLANC{e}', 'DATOS{e}', 'PLCAN{e}', 'CPTDA{e}', 'RET01{e}']
TOPE_FICHERO = 1_000_000      # bytes del principio de cada fichero
TOPE_CSV = 2_000_000
PARTE = 700_000               # bytes por envío (en base64, ~930 KB)
PALABRAS_CSV = ('DIARIO', 'PLAN', 'IVA', 'IGIC', 'SUPLEMENT')


def aqui(*p):
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), *p)


def leer_clave():
    for ruta in (aqui('puente_reparto.clave'), aqui('..', 'puente_reparto.clave')):
        if os.path.exists(ruta):
            with open(ruta, encoding='utf-8') as f:
                return f.read().strip()
    sys.exit('No encuentro puente_reparto.clave junto a este programa ni en la carpeta de arriba.')


def llamar(clave, cuerpo):
    datos = json.dumps(cuerpo, separators=(',', ':')).encode('utf-8')
    pet = urllib.request.Request(URL, data=datos, method='POST', headers={
        'Content-Type': 'application/json', 'x-puente-clave': clave, 'User-Agent': 'muestras-contanet'})
    try:
        with urllib.request.urlopen(pet, timeout=120) as r:
            return json.loads(r.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        try:
            return {'ok': False, 'error': json.loads(e.read().decode('utf-8')).get('error', f'HTTP {e.code}')}
        except (ValueError, OSError):
            return {'ok': False, 'error': f'HTTP {e.code}'}
    except (urllib.error.URLError, OSError, ValueError) as e:
        return {'ok': False, 'error': f'Sin conexión con el ERP: {e}'}


def buscar(nombre):
    """El fichero en CARPETA_DATOS sin distinguir mayúsculas (ContaNet mezcla .NSd/.NSD)."""
    try:
        for f in os.listdir(CARPETA_DATOS):
            if f.lower() == nombre.lower():
                return os.path.join(CARPETA_DATOS, f)
    except OSError:
        pass
    return None


def lista():
    """[(ruta, nombre_en_erp, tope)] de lo que se manda."""
    out = []
    for base in FICHEROS:
        for ext in ('.NSd', '.NSC'):
            ruta = buscar(base.format(e=EMPRESA) + ext)
            if ruta:
                out.append((ruta, os.path.basename(ruta), TOPE_FICHERO))
    for ruta in sorted(glob.glob(os.path.join(CARPETA_DATOS, '*.NST'))):
        out.append((ruta, os.path.basename(ruta), 200_000))
    for carpeta in CARPETAS_CSV:
        if not os.path.isdir(carpeta):
            continue
        for raiz, _, nombres in os.walk(carpeta):
            for n in nombres:
                if n.lower().endswith('.csv') and any(p in n.upper() for p in PALABRAS_CSV):
                    ruta = os.path.join(raiz, n)
                    relativo = os.path.relpath(ruta, carpeta).replace('\\', '__').replace('/', '__')
                    out.append((ruta, 'CSV__' + relativo, TOPE_CSV))
        break
    return out


def listado_carpeta():
    """Nombre, tamaño y fecha de todo lo que hay en la carpeta de datos (sin contenido)."""
    filas = []
    try:
        for f in sorted(os.listdir(CARPETA_DATOS)):
            st = os.stat(os.path.join(CARPETA_DATOS, f))
            filas.append(f'{f}\t{st.st_size}\t{datetime.datetime.fromtimestamp(st.st_mtime):%Y-%m-%d %H:%M}')
    except OSError as e:
        filas.append(f'ERROR: {e}')
    return '\n'.join(filas).encode('utf-8')


def mandar(clave, nombre, contenido, tamano, modificado, equipo):
    partes = max(1, -(-len(contenido) // PARTE))
    for i in range(partes):
        trozo = contenido[i * PARTE:(i + 1) * PARTE]
        r = llamar(clave, {'equipo': equipo, 'muestra': {
            'fichero': nombre, 'parte': i + 1, 'total_partes': partes, 'desde': i * PARTE,
            'tamano_fichero': tamano, 'modificado': modificado,
            'datos_base64': base64.b64encode(trozo).decode('ascii')}})
        if not r.get('ok'):
            return f'ERROR en la parte {i + 1}: {r.get("error")}'
    return f'ok ({len(contenido):,} bytes, {partes} parte(s))'


def main():
    ver = '--ver' in sys.argv
    clave = None if ver else leer_clave()
    if '--ping' in sys.argv:
        print(llamar(clave, {'ping': True}))
        return
    if not os.path.isdir(CARPETA_DATOS):
        sys.exit(f'No existe la carpeta de datos de ContaNet: {CARPETA_DATOS}')
    equipo = socket.gethostname()
    elementos = lista()
    print(f'{len(elementos)} ficheros{" (solo ver, no se manda nada)" if ver else ""}:')
    if not ver:
        print('  _listado_carpeta.txt:', mandar(clave, '_listado_carpeta.txt', listado_carpeta(), None, None, equipo))
    for ruta, nombre, tope in elementos:
        try:
            st = os.stat(ruta)
            modificado = f'{datetime.datetime.fromtimestamp(st.st_mtime):%Y-%m-%d %H:%M:%S}'
            if ver:
                print(f'  {nombre}: {st.st_size:,} bytes, se leerían {min(st.st_size, tope):,}')
                continue
            with open(ruta, 'rb') as f:   # solo lectura
                contenido = f.read(tope)
            print(f'  {nombre}:', mandar(clave, nombre, contenido, st.st_size, modificado, equipo))
        except OSError as e:
            print(f'  {nombre}: no se pudo leer ({e})')
    print('Hecho.')


if __name__ == '__main__':
    main()
