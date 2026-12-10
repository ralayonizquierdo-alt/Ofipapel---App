"""Reenvía a cada comercial los PDF de presupuestos que GeminisWin guarda en la carpeta del servidor. Solo biblioteca estándar de Python 3.

GeminisWin («Guardar impresión como») deja el PDF en  \\\\SERVER-OFIPAPEL\\Aplicaciones\\PDF_PRESUPUESTOS\\<código del comercial>\\
(p. ej. ...\\PDF_PRESUPUESTOS\\063\\presupuesto123.pdf; el nombre SIN guiones bajos ni espacios, GeminisWin no los admite).
Este programa mira esas carpetas, sube cada PDF nuevo al ERP (que se lo manda por correo al comercial, al correo de su ficha de empleado,
departamento «Comerciales» de Fichajes) y mueve el PDF a la subcarpeta «enviados» de ese comercial. Lo que falle se queda donde está y se
reintenta en la siguiente pasada. Los PDF de más de 2,8 MB no caben en un correo: se dejan donde están y se avisa en el registro.

Configuración: presupuestos.json junto a este programa:
  {"url": "https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/presupuestos-pdf-ingesta",
   "carpeta": "\\\\\\\\SERVER-OFIPAPEL\\\\Aplicaciones\\\\PDF_PRESUPUESTOS", "clave": "…"}

Uso:
  python enviar_presupuestos.py --nueva-clave   crea la clave (se guarda en presupuestos.json, NO se enseña) y muestra su HUELLA
  python enviar_presupuestos.py --probar        enseña qué enviaría, SIN enviar ni mover nada
  python enviar_presupuestos.py                 vigila 50 s (mira cada 5 s): envía y mueve (la tarea de Windows lo arranca cada minuto)
Registro: enviar_presupuestos.log junto al programa.

ALBARANES EN PDF (Rober, 10/12/2026): además vigila \\\\SERVER-OFIPAPEL\\Aplicaciones\\PDF_ALBARANES\\<código cliente>\\
(otra carpeta con "carpeta_albaranes" en presupuestos.json). Cuando la carpeta de un cliente lleva 60 s sin cambios, sube TODOS sus
PDF a la función albaranes-pdf-ingesta (misma clave) y el ERP deja UN borrador en compras@ con todos ellos; Rober lo envía desde su
correo. Después los mueve a ENVIADOS\\<aaaa-mm>\\ de ese cliente. Si algo falla, no se mueve nada y se reintenta en el siguiente
arranque con el mismo lote (_lote.txt en la carpeta del cliente), sin duplicar.
"""

import base64
import hashlib
import json
import os
import re
import secrets
import shutil
import sys
import time
import urllib.error
import urllib.request

AQUI = os.path.dirname(os.path.abspath(__file__))
CONFIG = os.path.join(AQUI, 'presupuestos.json')
LOG = os.path.join(AQUI, 'enviar_presupuestos.log')
MAX_BYTES = 2_800_000
ALB_QUIETA_S = 60  # albaranes: la carpeta del cliente tiene que llevar 60 s sin cambios (Cowork guarda varios seguidos)
ALB_MAX_PDF = 10 * 1024 * 1024
ALB_MAX_LOTE = 18 * 1024 * 1024
ESPERA_S = 8  # un PDF recién guardado puede estar aún escribiéndose: se espera a que lleve 8 s sin tocarse
VIGILAR_S = 50  # cada arranque (la tarea de Windows corre cada minuto) mira la carpeta durante 50 s
CADA_S = 5  # cada 5 s


def log(texto):
    linea = time.strftime('%Y-%m-%d %H:%M:%S ') + texto
    print(linea)
    try:
        with open(LOG, 'a', encoding='utf-8') as f:
            f.write(linea + '\n')
    except OSError:
        pass


def pendientes(carpeta):
    """[(codigo_comercial, ruta_pdf)] de los PDF que aún no se han enviado."""
    salida = []
    for cod in sorted(os.listdir(carpeta)):
        d = os.path.join(carpeta, cod)
        if not os.path.isdir(d) or not re.match(r'^(\d{3}|ROBER|DAVID|LUIS)$', cod):
            continue
        for nombre in sorted(os.listdir(d)):
            ruta = os.path.join(d, nombre)
            if os.path.isfile(ruta) and nombre.lower().endswith('.pdf'):
                salida.append((cod, ruta))
    return salida


def enviar(cfg, cod, ruta):
    with open(ruta, 'rb') as f:
        datos = f.read()
    cuerpo = json.dumps({'comercial': cod, 'archivo': os.path.basename(ruta), 'pdf_base64': base64.b64encode(datos).decode('ascii')}).encode('utf-8')
    req = urllib.request.Request(cfg['url'], data=cuerpo, method='POST',
                                 headers={'Content-Type': 'application/json', 'x-presupuestos-clave': cfg['clave']})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read().decode('utf-8'))


def latido(cfg, pendientes_n):
    cuerpo = json.dumps({'latido': True, 'pendientes': pendientes_n, 'equipo': os.environ.get('COMPUTERNAME', '')}).encode('utf-8')
    req = urllib.request.Request(cfg['url'], data=cuerpo, method='POST',
                                 headers={'Content-Type': 'application/json', 'x-presupuestos-clave': cfg['clave']})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            r.read()
    except Exception as e:  # el latido nunca para el envío de PDF
        log(f'Latido: no ha llegado al ERP ({e}).')


def pasada(cfg, carpeta, fallidos):
    """Envía y mueve los PDF pendientes. Devuelve cuántos han fallado."""
    errores = 0
    for cod, ruta in pendientes(carpeta):
        if ruta in fallidos:
            continue  # ya falló en este arranque: se reintenta en el siguiente (cada minuto), sin llenar el registro
        nombre = os.path.basename(ruta)
        if time.time() - os.path.getmtime(ruta) < ESPERA_S:
            continue  # se está escribiendo: en la próxima pasada
        if os.path.getsize(ruta) > MAX_BYTES:
            log(f'{cod}/{nombre}: pesa más de 2,8 MB y no cabe en un correo; se deja donde está.')
            errores += 1
            fallidos.add(ruta)
            continue
        try:
            r = enviar(cfg, cod, ruta)
        except urllib.error.HTTPError as e:
            log(f'{cod}/{nombre}: el ERP lo ha rechazado ({e.code}): {e.read().decode("utf-8", "replace")[:300]}')
            errores += 1
            fallidos.add(ruta)
            continue
        except Exception as e:  # sin red, etc.: se reintenta
            log(f'{cod}/{nombre}: no se ha podido enviar ({e}).')
            errores += 1
            fallidos.add(ruta)
            continue
        destino = os.path.join(os.path.dirname(ruta), 'enviados')
        os.makedirs(destino, exist_ok=True)
        final = os.path.join(destino, time.strftime('%Y%m%d-%H%M%S-') + nombre)
        shutil.move(ruta, final)
        log(f'{cod}/{nombre}: enviado a {r.get("para")} (correo {r.get("correo_id")}) y movido a enviados.')
    return errores


def _post(url, clave, cuerpo, timeout=180):
    req = urllib.request.Request(url, data=json.dumps(cuerpo).encode('utf-8'), method='POST',
                                 headers={'Content-Type': 'application/json', 'x-presupuestos-clave': clave})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode('utf-8'))


def albaranes_pasada(cfg, fallidos):
    """Un borrador por cliente con todos sus PDF de PDF_ALBARANES. Devuelve cuántos clientes han fallado."""
    carpeta = cfg.get('carpeta_albaranes') or r'\\SERVER-OFIPAPEL\Aplicaciones\PDF_ALBARANES'
    url = cfg.get('url_albaranes') or cfg['url'].replace('presupuestos-pdf-ingesta', 'albaranes-pdf-ingesta')
    if not os.path.isdir(carpeta):
        return 0  # aún no existe la carpeta: no es un error
    errores = 0
    for cod in sorted(os.listdir(carpeta)):
        d = os.path.join(carpeta, cod)
        if cod in fallidos or not os.path.isdir(d) or not re.match(r'^\d{1,10}$', cod):
            continue
        pdfs = sorted(n for n in os.listdir(d) if n.lower().endswith('.pdf') and os.path.isfile(os.path.join(d, n)))
        if not pdfs:
            continue
        rutas = [os.path.join(d, n) for n in pdfs]
        if time.time() - max(os.path.getmtime(r) for r in rutas) < ALB_QUIETA_S:
            continue  # Cowork aún está guardando albaranes de este cliente
        pesos = [os.path.getsize(r) for r in rutas]
        if max(pesos) > ALB_MAX_PDF or sum(pesos) > ALB_MAX_LOTE:
            log(f'Albaranes {cod}: {len(pdfs)} PDF, {sum(pesos) // 1024} KB: pasan de 10 MB uno o de 18 MB en total y no caben en un correo; se dejan donde están.')
            errores += 1
            fallidos.add(cod)
            continue
        fich_lote = os.path.join(d, '_lote.txt')
        if os.path.exists(fich_lote):
            lote = open(fich_lote, encoding='utf-8').read().strip()
        else:
            lote = f'{cod}-{time.strftime("%Y%m%d-%H%M%S")}'
            with open(fich_lote, 'w', encoding='utf-8') as f:
                f.write(lote)
        try:
            for r, n in zip(rutas, pdfs):
                with open(r, 'rb') as f:
                    datos = f.read()
                _post(url, cfg['clave'], {'cliente': cod, 'lote': lote, 'archivo': n, 'pdf_base64': base64.b64encode(datos).decode('ascii')})
            res = _post(url, cfg['clave'], {'cliente': cod, 'lote': lote, 'cerrar': True}, timeout=300)
        except urllib.error.HTTPError as e:
            log(f'Albaranes {cod}: el ERP lo ha rechazado ({e.code}): {e.read().decode("utf-8", "replace")[:300]}')
            errores += 1
            fallidos.add(cod)
            continue
        except Exception as e:  # sin red, etc.: se reintenta con el mismo lote
            log(f'Albaranes {cod}: no se ha podido subir ({e}).')
            errores += 1
            fallidos.add(cod)
            continue
        destino = os.path.join(d, 'ENVIADOS', time.strftime('%Y-%m'))
        os.makedirs(destino, exist_ok=True)
        for r, n in zip(rutas, pdfs):
            final = os.path.join(destino, n)
            if os.path.exists(final):
                final = os.path.join(destino, time.strftime('%Y%m%d-%H%M%S-') + n)
            shutil.move(r, final)
        os.remove(fich_lote)
        para = res.get('para') or 'SIN DESTINATARIO (ponlo en el borrador)'
        log(f'Albaranes {cod}: borrador en compras@ con {len(pdfs)} PDF para {para}; movidos a {destino}.')
    return errores


def main():
    if '--nueva-clave' in sys.argv:
        cfg = json.load(open(CONFIG, encoding='utf-8')) if os.path.exists(CONFIG) else {}
        if not cfg.get('clave'):
            cfg['clave'] = secrets.token_urlsafe(36)
            cfg.setdefault('url', 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/presupuestos-pdf-ingesta')
            cfg.setdefault('carpeta', r'\\SERVER-OFIPAPEL\Aplicaciones\PDF_PRESUPUESTOS')
            json.dump(cfg, open(CONFIG, 'w', encoding='utf-8'), indent=2)
            print('Clave creada y guardada en presupuestos.json (no se enseña). Su huella es:')
        else:
            print('Ya hay una clave. Su huella es:')
        print(hashlib.sha256(cfg['clave'].encode('utf-8')).hexdigest())
        print('Manda SOLO esta huella a Claude Code en una nota.')
        return 0
    cfg = json.load(open(CONFIG, encoding='utf-8'))
    carpeta = cfg['carpeta']
    if not os.path.isdir(carpeta):
        log(f'No llego a la carpeta {carpeta}.')
        return 1
    lista = pendientes(carpeta)
    if '--probar' in sys.argv:
        print(f'{len(lista)} PDF pendientes en {carpeta}:')
        for cod, ruta in lista:
            print(f'  comercial {cod}: {os.path.basename(ruta)} ({os.path.getsize(ruta)} bytes)')
        print('Prueba: no se ha enviado ni movido nada.')
        return 0
    # Cada arranque vigila VIGILAR_S segundos mirando cada CADA_S: así el correo sale en segundos aunque Windows no deje
    # programar la tarea más a menudo que cada minuto. Con la tarea cada minuto, no se pisan (Windows no arranca otra mientras
    # siga esta en marcha).
    # Latido para Virgilio (2/12/2026): cada 10 minutos le dice al ERP que el programa sigue vivo y cuántos PDF esperan.
    # Si en horario de oficina deja de llegar, Virgilio avisa (PC apagado, sesión cerrada, tarea parada…).
    if time.localtime().tm_min % 10 == 0:
        latido(cfg, len(lista))
    fallidos = set()
    errores = 0
    fin = time.time() + VIGILAR_S
    fallidos_alb = set()
    while True:
        errores += pasada(cfg, carpeta, fallidos)
        errores += albaranes_pasada(cfg, fallidos_alb)
        if time.time() + CADA_S > fin:
            break
        time.sleep(CADA_S)
    return 1 if errores else 0


if __name__ == '__main__':
    sys.exit(main())
