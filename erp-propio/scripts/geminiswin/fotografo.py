"""La «mano» del Fotógrafo: deja en la carpeta de imágenes del servidor las fotos que el Fotógrafo ya ha aprobado
(fase 3, 6/12/2026; docs/AGENTE_FOTOGRAFO.md, migración 20261214_fotografo_mano.sql, Edge Function fotografo-mano).

Qué hace en cada pasada (se lanza justo detrás del espejo, en su misma tarea programada: cuando el espejo trae un
artículo recién dado de alta en GeminisWin, su foto sale en esa misma vuelta):
  1. Pide al ERP las fotos aprobadas que ya tienen código de GeminisWin.
  2. Descarga cada una y la encuadra igual que la web nueva (cuadrado blanco de 800 px, producto centrado).
  3. La escribe en la carpeta de imágenes con su nombre de siempre (<código>.jpg o el que ya tenía), SUSTITUYENDO la
     anterior (Rober, 6/12/2026: «sustituir las anteriores y ya está»). En la carpeta no queda ningún fichero más.
     Antes, la foto vieja se sube al ERP (copia privada): si una foto sale mal, se puede recuperar. Si esa copia no se
     puede subir, la foto NO se sustituye y se reintenta en la siguiente pasada.
  4. Hace una copia en WebP en otra carpeta (para la web nueva), con el mismo nombre y extensión .webp.
  5. Apunta en el ERP cada foto escrita y el resumen de la pasada (se ve en la ficha del Fotógrafo).
  El espejo de fotos (espejo_geminiswin.py --fotos) ve después el fichero cambiado y lo sube a la web nueva solo.

Uso:
  python fotografo.py            una pasada
  python fotografo.py --prueba   NO escribe en el servidor ni avisa al ERP: deja las fotos encuadradas en la carpeta
                                 «fotografo_prueba» junto a este fichero, para mirarlas antes de activarlo
  python fotografo.py --ping     comprobar la clave y cuántas fotos hay esperando

Junto a este fichero (la misma carpeta que el espejo):
  espejo_geminiswin.py   de él se usa el encuadre (necesita Pillow: pip install pillow)
  puente_reparto.clave   la clave del puente, la misma del espejo y del reparto. NO va en el repositorio.
  fotografo.json         configuración (se crea sola la primera vez con los valores por defecto)
  fotografo.log          registro de cada pasada

Reglas que NO se tocan:
  · Solo escribe en la carpeta de imágenes (y en la de WebP). Solo ficheros de foto que el ERP le dice, con su
    nombre; nunca fuera de esas carpetas, nunca borra nada. No toca los ficheros de GeminisWin.
  · Escribe primero un fichero temporal en la misma carpeta y lo cambia por el bueno de una vez: si se corta a
    medias, la foto anterior sigue entera.
  · Solo biblioteca estándar de Python más Pillow (el mismo que ya usa el espejo para encuadrar).
"""
import base64
import datetime as dt
import io
import json
import os
import socket
import sys
import urllib.error
import urllib.request

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import espejo_geminiswin as espejo  # noqa: E402  (encuadrar_foto: el mismo encuadre que la web nueva)

CFG_DEF = {
    'url': 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/fotografo-mano',
    'carpeta_imagenes': '\\\\Server-ofipapel\\e\\Imagenes',
    'carpeta_webp': '\\\\Server-ofipapel\\e\\Imagenes_webp',   # vacío = sin copia WebP
    'por_pasada': 40,
    'foto_max_bytes': 10_000_000,
}
FORMATOS = {'.jpg': 'JPEG', '.jpeg': 'JPEG', '.png': 'PNG', '.webp': 'WEBP'}


def ruta_local(nombre):
    return os.path.join(AQUI, nombre)


def registrar(texto):
    linea = f"{dt.datetime.now():%Y-%m-%d %H:%M:%S}  {texto}"
    print(linea)
    try:
        f = ruta_local('fotografo.log')
        if os.path.exists(f) and os.path.getsize(f) > 2_000_000:
            os.replace(f, f + '.anterior')
        with open(f, 'a', encoding='utf-8') as h:
            h.write(linea + '\n')
    except OSError:
        pass


def cargar_cfg():
    f = ruta_local('fotografo.json')
    cfg = dict(CFG_DEF)
    if os.path.exists(f):
        try:
            with open(f, encoding='utf-8') as h:
                cfg.update(json.load(h))
        except (OSError, ValueError) as e:
            registrar(f'No pude leer fotografo.json ({e}): uso los valores por defecto')
    else:
        with open(f, 'w', encoding='utf-8') as h:
            json.dump(CFG_DEF, h, indent=2, ensure_ascii=False)
    return cfg


def leer_clave():
    with open(ruta_local('puente_reparto.clave'), encoding='utf-8') as h:
        return h.read().strip()


def llamar(cfg, clave, cuerpo, espera=90):
    datos = json.dumps(cuerpo).encode('utf-8')
    pet = urllib.request.Request(cfg['url'], data=datos, method='POST',
                                 headers={'Content-Type': 'application/json; charset=utf-8', 'x-puente-clave': clave, 'User-Agent': 'fotografo-mano'})
    try:
        with urllib.request.urlopen(pet, timeout=espera) as r:
            return json.loads(r.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        try:
            return {'ok': False, 'error': json.loads(e.read().decode('utf-8')).get('error', f'HTTP {e.code}')}
        except ValueError:
            return {'ok': False, 'error': f'HTTP {e.code}'}
    except (urllib.error.URLError, OSError, ValueError) as e:
        return {'ok': False, 'error': str(e)[:200]}


def descargar(url, maximo):
    if not url.startswith('https://'):
        raise ValueError('la foto no va por https')
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'fotografo-mano'}), timeout=60) as r:
        datos = r.read(maximo + 1)
    if len(datos) > maximo:
        raise ValueError('la foto pesa demasiado')
    return datos


def destino_seguro(raiz, fichero):
    """Ruta completa dentro de la carpeta, o None si el nombre intenta salirse de ella."""
    partes = fichero.replace('\\', '/').split('/')
    if not fichero or len(partes) > 2 or any(p in ('', '.', '..') or ':' in p for p in partes):
        return None
    ruta = os.path.join(raiz, *partes)
    raiz_n = os.path.normcase(os.path.abspath(raiz))
    if os.path.commonpath([raiz_n, os.path.normcase(os.path.abspath(ruta))]) != raiz_n:
        return None
    return ruta


def preparar(datos, formato):
    """Bytes de la foto encuadrada en el formato pedido, o (None, motivo)."""
    if espejo._PIL is None:
        return None, 'falta Pillow en este PC (pip install pillow)'
    hecha, motivo = espejo.encuadrar_foto(datos, formato)
    if hecha:
        return hecha, None
    if motivo == 'ya':   # ya es un cuadrado de 800 px: solo se guarda en el formato del fichero
        im = espejo._PIL.open(io.BytesIO(datos)).convert('RGB')
        salida = io.BytesIO()
        im.save(salida, formato, **({'quality': 88} if formato in ('JPEG', 'WEBP') else {}))
        return salida.getvalue(), None
    return None, 'la foto no se puede leer o está vacía'


def escribir_de_una_vez(ruta, datos):
    tmp = os.path.join(os.path.dirname(ruta), '.' + os.path.basename(ruta) + '.fotografo.tmp')
    with open(tmp, 'wb') as h:
        h.write(datos)
    os.replace(tmp, ruta)


def a_webp(datos):
    im = espejo._PIL.open(io.BytesIO(datos)).convert('RGB')
    salida = io.BytesIO()
    im.save(salida, 'WEBP', quality=85)
    return salida.getvalue()


def pasada(cfg, clave, prueba=False):
    r = llamar(cfg, clave, {'pendientes': int(cfg.get('por_pasada', 40))})
    if not r.get('ok'):
        registrar(f"El ERP no me da la lista: {r.get('error')}")
        return
    fotos = r.get('fotos') or []
    if not fotos:
        registrar('Nada que escribir.')
        return
    raiz = os.path.join(AQUI, 'fotografo_prueba') if prueba else cfg['carpeta_imagenes']
    raiz_webp = os.path.join(AQUI, 'fotografo_prueba', '_webp') if prueba else (cfg.get('carpeta_webp') or '')
    if prueba:
        os.makedirs(raiz, exist_ok=True)
    elif not os.path.isdir(raiz):
        registrar(f'No veo la carpeta de imágenes {raiz}: no escribo nada.')
        llamar(cfg, clave, {'informe': {'resumen': f'No veo la carpeta de imágenes {raiz}', 'ok': False, 'equipo': socket.gethostname()}})
        return

    escritas, fallos, detalle = 0, 0, []
    for f in fotos:
        fid, fichero = f.get('id'), str(f.get('fichero') or '')

        def fallo(motivo):
            nonlocal fallos
            fallos += 1
            detalle.append(f'{fichero}: {motivo}')
            registrar(f'  {fichero}: NO ({motivo})')
            if not prueba:
                llamar(cfg, clave, {'escrita': {'id': fid, 'ok': False, 'aviso': motivo}})

        ruta = destino_seguro(raiz, fichero)
        ext = os.path.splitext(fichero)[1].lower()
        if not ruta or ext not in FORMATOS:
            fallo('nombre de fichero no válido')
            continue
        try:
            nueva, motivo = preparar(descargar(f['url'], int(cfg.get('foto_max_bytes', 10_000_000))), FORMATOS[ext])
        except (OSError, ValueError, urllib.error.URLError) as e:
            nueva, motivo = None, f'no pude descargarla ({str(e)[:80]})'
        if not nueva:
            fallo(motivo)
            continue

        copia = None
        try:
            if not os.path.isdir(os.path.dirname(ruta)):
                os.makedirs(os.path.dirname(ruta), exist_ok=True)   # subcarpeta de galería de un artículo
            if os.path.exists(ruta) and not prueba:
                with open(ruta, 'rb') as h:
                    vieja = h.read()
                ra = llamar(cfg, clave, {'anterior': {'id': fid, 'ext': ext.lstrip('.'), 'b64': base64.b64encode(vieja).decode('ascii')}}, espera=120)
                if not ra.get('ok'):
                    fallo(f"no pude guardar la copia de la anterior ({ra.get('error')}); no la sustituyo")
                    continue
                copia = ra.get('ruta')
            escribir_de_una_vez(ruta, nueva)
        except OSError as e:
            fallo(f'no pude escribir en la carpeta ({str(e)[:80]})')
            continue

        if raiz_webp:
            try:
                rw = destino_seguro(raiz_webp, os.path.splitext(fichero)[0] + '.webp')
                if rw:
                    os.makedirs(os.path.dirname(rw), exist_ok=True)
                    escribir_de_una_vez(rw, a_webp(nueva))
            except (OSError, ValueError) as e:
                detalle.append(f'{fichero}: sin copia WebP ({str(e)[:60]})')

        escritas += 1
        registrar(f'  {fichero}: escrita' + (' (anterior guardada en el ERP)' if copia else ''))
        if not prueba:
            llamar(cfg, clave, {'escrita': {'id': fid, 'ok': True, 'copia': copia}})

    resumen = f"{escritas} fotos escritas, {fallos} con problemas" + (' (PRUEBA: nada tocado en el servidor)' if prueba else '')
    registrar(resumen)
    if not prueba:
        llamar(cfg, clave, {'informe': {'resumen': resumen, 'ok': fallos == 0, 'detalle': '\n'.join(detalle), 'equipo': socket.gethostname()}})


def main():
    args = sys.argv[1:]
    cfg = cargar_cfg()
    try:
        clave = leer_clave()
    except OSError:
        registrar('Falta puente_reparto.clave junto a este programa (la misma del espejo).')
        sys.exit(1)
    if '--ping' in args:
        r = llamar(cfg, clave, {'pendientes': 100})
        registrar(f"Clave correcta. Fotos esperando: {len(r.get('fotos') or [])}" if r.get('ok') else f"No: {r.get('error')}")
        return
    pasada(cfg, clave, prueba='--prueba' in args)


if __name__ == '__main__':
    main()
