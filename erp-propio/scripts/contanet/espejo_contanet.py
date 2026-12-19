"""Espejo de ContaNet → ERP (notas 614, 623, 628 y 644; 17/12/2026. Todos los años: segunda fase, 17/12/2026).

Lee, SOLO LECTURA, el diario (EXTRAnn.NSd) y el plan de cuentas (PLANCnn.NSd) de CADA empresa de ContaNet que haya
en la carpeta (en ContaNet cada empresa es un año de UN titular: hay varias series, ver README), los descifra y los manda enteros al ERP
(tablas privadas cn_apunte / cn_cuenta, solo las lee gerencia) por la función espejo-cn-ingesta. Cada empresa es una
carga completa: si no llega entera, el ERP la descarta y sigue valiendo la anterior de esa empresa. Una empresa cuyo
diario no ha cambiado desde la última carga buena no se vuelve a mandar (los años cerrados se mandan una vez).
No abre ContaNet, no escribe en su carpeta y no ejecuta ningún proceso suyo.

Formato (sacado de las muestras de la nota 644 y comprobado contra el CSV que exportó ContaNet en noviembre):
  diario, registro de 405 bytes:  0-5 fecha («C» + último dígito del año + MMDD) · 6-13 cuenta · 16-17 diario
     18 punteo · 19 tipo · 20-25 asiento · 26-60 concepto · 61 D/H · 62 importe (double, haber en negativo)
     78 importe en pesetas (double) · 126-131 fecha de alta
  plan, registro de 653 bytes:     0-9 código · 10-44 nombre · 45 nivel

Uso (doble clic en espejo_contanet.bat, o):
  python espejo_contanet.py               todas las empresas que hayan cambiado (la 22 primero)
  python espejo_contanet.py --empresa 21  solo esa empresa (se puede repetir)
  python espejo_contanet.py --todas       manda también las que no han cambiado
  python espejo_contanet.py --ver         NO manda nada: lee, valida y dice lo que mandaría (totales por año/mes)
  python espejo_contanet.py --ping        comprobar la clave

Necesita junto a este fichero (o en la carpeta de arriba) puente_reparto.clave. Solo Python estándar.
"""
import collections
import datetime
import json
import os
import re
import socket
import struct
import sys
import time
import urllib.error
import urllib.request

URL = 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/espejo-cn-ingesta'
CARPETA_DATOS = r'C:\Users\Usuario\Documents\ContaNet\DATOS\DATOS'
EMPRESA_ACTUAL = '22'   # Ofipapel 2026 en ContaNet: va siempre la primera
TOPE_RAROS = 0.02       # más de un 2 % de registros ilegibles = formato distinto: esa empresa NO se manda
LARGO_DIARIO = 405
LARGO_PLAN = 653
POR_ENVIO = 4000        # apuntes por envío (~0,9 MB de JSON)


def aqui(*p):
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), *p)


def leer_clave():
    for ruta in (aqui('puente_reparto.clave'), aqui('..', 'puente_reparto.clave')):
        if os.path.exists(ruta):
            with open(ruta, encoding='utf-8') as f:
                return f.read().strip()
    sys.exit('No encuentro puente_reparto.clave junto a este programa ni en la carpeta de arriba.')


def llamar(clave, cuerpo, intentos=4):
    datos = json.dumps(cuerpo, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
    for i in range(intentos):
        pet = urllib.request.Request(URL, data=datos, method='POST', headers={
            'Content-Type': 'application/json', 'x-puente-clave': clave, 'User-Agent': 'espejo-contanet'})
        try:
            with urllib.request.urlopen(pet, timeout=180) as r:
                return json.loads(r.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            try:
                error = json.loads(e.read().decode('utf-8')).get('error', f'HTTP {e.code}')
            except (ValueError, OSError):
                error = f'HTTP {e.code}'
            if e.code < 500:
                return {'ok': False, 'error': error}
        except (urllib.error.URLError, OSError, ValueError) as e:
            error = f'Sin conexión con el ERP: {e}'
        time.sleep(5 * (i + 1))
    return {'ok': False, 'error': error}


def buscar(nombre):
    """El fichero en CARPETA_DATOS sin distinguir mayúsculas (ContaNet mezcla .NSd/.NSD)."""
    try:
        for f in os.listdir(CARPETA_DATOS):
            if f.lower() == nombre.lower():
                return os.path.join(CARPETA_DATOS, f)
    except OSError:
        pass
    return None


def fecha(b):
    """b'C60112' → '2026-01-12' («C» = década 2020). None si no es una fecha válida."""
    try:
        t = b.decode('ascii')
        if len(t) != 6 or not t[0].isalpha() or not t[1:].isdigit():
            return None
        anio = 2000 + (ord(t[0].upper()) - 65) * 10 + int(t[1])
        return datetime.date(anio, int(t[2:4]), int(t[4:6])).isoformat()
    except (UnicodeDecodeError, ValueError):
        return None


def texto(b):
    return b.decode('latin-1').rstrip(' \x00')


def doble(b):
    return struct.unpack('<d', b)[0]


def apunte(n, r):
    """Un registro del diario → fila para el ERP, o None si no pasa la validación."""
    f = fecha(r[0:6])
    cuenta = r[6:14].decode('latin-1')
    asiento = r[20:26].decode('latin-1')
    dh = r[61:62]
    if not cuenta.strip():   # ContaNet deja apuntes SIN CUENTA (8 espacios): se copian con cuenta '' para que se vean
        cuenta = ''
    if not f or not (cuenta == '' or cuenta.isdigit()) or not asiento.isdigit() or dh not in (b'1', b'2'):
        return None
    importe = doble(r[62:70])
    pesetas = doble(r[78:86])
    if importe != importe or abs(importe) > 1e11:   # NaN o disparatado
        return None
    return [n, f, cuenta, texto(r[16:18]), texto(r[18:19]).strip(), texto(r[19:20]).strip(), int(asiento), texto(r[26:61]),
            round(importe, 2), round(pesetas, 2) if pesetas == pesetas and abs(pesetas) < 1e13 else None, fecha(r[126:132])]


def cuenta(r):
    codigo = texto(r[0:10]).strip()
    if not codigo or not codigo.isdigit():
        return None
    nivel = texto(r[45:46]).strip()
    return [codigo, texto(r[10:45]).strip(), int(nivel) if nivel.isdigit() else None]


ANULADOS = [0]


def modificado_de(ruta):
    return f'{datetime.datetime.fromtimestamp(os.stat(ruta).st_mtime):%Y-%m-%d %H:%M:%S}'


def empresas_en_carpeta():
    """Códigos de empresa que tienen diario (EXTRAnn.NSd), la actual primero y luego de la más nueva a la más vieja."""
    try:
        nombres = os.listdir(CARPETA_DATOS)
    except OSError as e:
        sys.exit(f'No puedo leer {CARPETA_DATOS}: {e}')
    codigos = {m.group(1) for f in nombres for m in [re.fullmatch(r'EXTRA(\d{2})\.NSD', f, re.I)] if m}
    return sorted(codigos, key=lambda c: (c != EMPRESA_ACTUAL, -int(c)))


def leer(nombre, largo, convertir):
    ruta = buscar(nombre)
    if not ruta:
        return None
    ANULADOS[0] = 0
    with open(ruta, 'rb') as fh:   # solo lectura
        datos = fh.read()
    filas, raros = [], 0
    for n in range(len(datos) // largo):
        r = datos[n * largo:(n + 1) * largo]
        fila = convertir(n, r) if convertir is apunte else convertir(r)
        if fila is None:
            if convertir is apunte and r[:1] == b'A':   # registro ANULADO por ContaNet: no es un error
                ANULADOS[0] += 1
                continue
            raros += 1
        else:
            filas.append(fila)
    sobra = len(datos) % largo
    return filas, raros, len(datos) // largo, sobra, modificado_de(ruta)


def mandar_empresa(clave, equipo, empresa, ejercicio, apuntes, cuentas, leidos, raros, modificado):
    r = llamar(clave, {'equipo': equipo, 'cn': {'inicio': {'empresa': empresa, 'ejercicio': ejercicio, 'fichero_modificado': modificado,
                                                           'registros_leidos': leidos, 'registros_raros': raros}}})
    if not r.get('ok'):
        return f'ERROR al empezar: {r.get("error")}'
    carga = r['carga']
    for i in range(0, len(apuntes), POR_ENVIO):
        r = llamar(clave, {'equipo': equipo, 'cn': {'apuntes': {'carga': carga, 'filas': apuntes[i:i + POR_ENVIO]}}})
        if not r.get('ok'):
            return f'ERROR mandando apuntes ({i:,}): {r.get("error")}. La carga {carga} se descartará.'
    for i in range(0, len(cuentas), POR_ENVIO):
        r = llamar(clave, {'equipo': equipo, 'cn': {'cuentas': {'carga': carga, 'filas': cuentas[i:i + POR_ENVIO]}}})
        if not r.get('ok'):
            return f'ERROR mandando cuentas: {r.get("error")}. La carga {carga} se descartará.'
    r = llamar(clave, {'equipo': equipo, 'cn': {'fin': {'carga': carga, 'apuntes': len(apuntes), 'cuentas': len(cuentas)}}})
    if not r.get('ok'):
        return f'ERROR al cerrar la carga {carga}: {r.get("error")}'
    print(f'    Carga {carga} COMPLETA:', {k: v for k, v in r.items() if k != 'ok'})
    return None


def main():
    try:   # el .log de Windows va en cp1252 y no admite «−» (nota 651)
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    except AttributeError:
        pass
    args = sys.argv[1:]
    ver, todas = '--ver' in args, '--todas' in args
    pedidas = [args[i + 1].zfill(2) for i, a in enumerate(args) if a == '--empresa' and i + 1 < len(args)]
    clave = None if ver else leer_clave()
    if '--ping' in args:
        print(llamar(clave, {'ping': True}))
        return
    equipo = socket.gethostname()
    empresas = pedidas or empresas_en_carpeta()
    print(f'{datetime.datetime.now():%d/%m/%Y %H:%M} · ContaNet · empresas: {", ".join(empresas) or "ninguna"}')

    # Lo que ya tiene el ERP: empresa → fecha del fichero de su última carga buena (para no remandar años cerrados).
    ya = {}
    if not ver and not todas:
        r = llamar(clave, {'equipo': equipo, 'cn': {'estado': True}})
        if r.get('ok'):
            ya = r.get('empresas') or {}
        else:
            print(f'  AVISO no sé qué tiene ya el ERP ({r.get("error")}): se manda todo.')

    errores = []
    for empresa in empresas:
        ruta = buscar(f'EXTRA{empresa}.NSd')
        if not ruta:
            errores.append(f'{empresa}: no encuentro EXTRA{empresa}.NSd')
            print(f'  Empresa {empresa}: NO encuentro el diario.')
            continue
        if not pedidas and empresa in ya and ya[empresa] == modificado_de(ruta):
            print(f'  Empresa {empresa}: sin cambios desde la última carga ({ya[empresa]}).')
            continue
        apuntes, raros, leidos, sobra, modificado = leer(f'EXTRA{empresa}.NSd', LARGO_DIARIO, apunte)
        anulados = ANULADOS[0]
        plan = leer(f'PLANC{empresa}.NSd', LARGO_PLAN, cuenta)
        cuentas, raras_c = (plan[0], plan[1]) if plan else ([], 0)
        anios = collections.Counter(a[1][:4] for a in apuntes)
        ejercicio = int(anios.most_common(1)[0][0]) if anios else None
        suma = round(sum(a[8] for a in apuntes), 2)
        print(f'  Empresa {empresa} (ejercicio {ejercicio}): {leidos:,} registros, {len(apuntes):,} apuntes, {anulados:,} anulados, '
              f'{raros:,} raros, {sobra} bytes sueltos; debe − haber = {suma:,.2f}; {len(cuentas):,} cuentas'
              f'{"" if plan else " (NO hay plan)"}; fichero del {modificado}')
        if len(anios) > 1:
            print(f'    años en las fechas: {dict(sorted(anios.items()))}')
        for a in apuntes:
            if a[2] == '':
                print(f'    AVISO apunte SIN CUENTA: {a[1]} asiento {a[6]} «{a[7]}» {a[8]:,.2f}')
        if abs(suma) >= 0.01:
            print(f'    AVISO el diario no cuadra (debe − haber = {suma:,.2f}): se manda igual, tal cual está en ContaNet.')
        if not apuntes or raros > TOPE_RAROS * max(leidos - anulados, 1):
            errores.append(f'{empresa}: {raros:,} registros ilegibles de {leidos:,}; formato distinto, no se manda')
            print('    NO SE MANDA: demasiados registros que no se entienden (formato distinto). Avisa a Claude.')
            continue
        if ver:
            meses = collections.OrderedDict()
            for a in sorted(apuntes, key=lambda a: a[1]):
                m = meses.setdefault(a[1][:7], [0, 0.0, 0.0])
                m[0] += 1
                m[1 if a[8] > 0 else 2] += abs(a[8])
            for mes, (n, d, h) in meses.items():
                print(f'      {mes}: {n:>7,} apuntes · debe {d:>15,.2f} · haber {h:>15,.2f}')
            continue
        error = mandar_empresa(clave, equipo, empresa, ejercicio, apuntes, cuentas, leidos, raros, modificado)
        if error:
            errores.append(f'{empresa}: {error}')
            print(f'    {error}')

    if ver:
        print('No se ha mandado nada (--ver).')
    if errores:
        print('TERMINADO CON ERRORES:')
        for e in errores:
            print(f'  - {e}')
        sys.exit(1)
    print('Hecho.')


if __name__ == '__main__':
    main()
