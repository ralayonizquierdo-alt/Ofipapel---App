"""Sube al ERP una tarifa de proveedor ya normalizada (Gemma, PC de Rober). Solo biblioteca estándar de Python 3.

Fichero CSV UTF-8, separador «;», punto decimal, cabecera:
  referencia;ean;descripcion;precio;unidad_precio;unidades_embalaje;tipo_precio;fichero_origen[;precio_neto]
  (precio_neto es opcional: si la tarifa trae bruto y neto, «precio» = bruto y «precio_neto» = neto)
Nombre: CODIGOPROV_AAAA-MM-DD.csv (p. ej. 05520_2027-01-01.csv; con «_CANARIAS» al final si lo es).

Configuración: tarifas.json junto a este programa:
  {"url": "https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/tarifas-ingesta", "clave": "…"}

FACTURAS (para aprender los descuentos reales): CSV UTF-8, «;», punto o coma decimal, cabecera:
  referencia;descripcion;cantidad;precio_tarifa;descuento_pct;descuento_adic_pct;precio_neto;importe
  (descuento_pct = el descuento de la línea; descuento_adic_pct = un segundo descuento en cascada si lo hay)
Nombre: FACT_CODIGOPROV_NUMEROFACTURA_AAAA-MM-DD.csv (p. ej. FACT_05520_1743160_2026-06-03.csv).
  python subir_tarifa.py --factura fichero.csv --base 6148.69    (--base = base imponible de la factura, para comprobar el total;
                                                                  con --probar solo valida y suma, sin enviar)

Uso:
  python subir_tarifa.py --nueva-clave          crea la clave (se guarda en tarifas.json, NO se enseña) y muestra su HUELLA
  python subir_tarifa.py --probar fichero.csv   lee y valida el fichero y enseña el resumen, SIN enviar nada
  python subir_tarifa.py fichero.csv            lo envía al ERP (la tarifa queda INACTIVA; Claude Code la revisa y activa)
Volver a enviar el mismo fichero reemplaza el envío anterior mientras no esté activo.
"""

import csv
import hashlib
import json
import os
import re
import secrets
import sys
import urllib.error
import urllib.request

AQUI = os.path.dirname(os.path.abspath(__file__))
CONFIG = os.path.join(AQUI, 'tarifas.json')
TIPOS = ('bruto', 'neto', 'dudoso')


def numero(t):
    t = (t or '').strip().replace(' ', '')
    if not t:
        return None
    if ',' in t:  # coma decimal (PILOT, PLICO): «1.234,56» → 1234.56
        t = t.replace('.', '').replace(',', '.')
    return float(t)


def leer_csv(ruta):
    nombre = os.path.basename(ruta)
    m = re.match(r'^(\d{5})_(\d{4}-\d{2}-\d{2})', nombre)
    if not m:
        raise SystemExit('El nombre debe empezar por CODIGOPROV_AAAA-MM-DD (p. ej. 05520_2027-01-01.csv).')
    lineas, descartadas, motivos = [], 0, {}
    with open(ruta, encoding='utf-8-sig', newline='') as f:
        for n, fila in enumerate(csv.DictReader(f, delimiter=';'), start=1):
            try:
                p = numero(fila.get('precio'))
                u = numero(fila.get('unidad_precio')) or 1
                emb = numero(fila.get('unidades_embalaje'))
                pn = numero(fila.get('precio_neto'))
            except ValueError:
                p = None
            t = (fila.get('tipo_precio') or '').strip().lower()
            motivo = None
            if p is None or p < 0:
                motivo = 'sin precio válido'
            elif t not in TIPOS:
                motivo = 'tipo_precio no es bruto/neto/dudoso'
            elif not (fila.get('referencia') or '').strip() and not (fila.get('ean') or '').strip():
                motivo = 'sin referencia ni código de barras'
            if motivo:
                descartadas += 1
                motivos[motivo] = motivos.get(motivo, 0) + 1
                continue
            lineas.append({'n': n, 'r': (fila.get('referencia') or '').strip(), 'e': (fila.get('ean') or '').strip(),
                           'd': (fila.get('descripcion') or '').strip(), 'p': p, 'u': u, 'emb': emb, 't': t, 'pn': pn})
    return m.group(1), m.group(2), nombre, lineas, descartadas, motivos


def leer_factura(ruta):
    nombre = os.path.basename(ruta)
    m = re.match(r'^FACT_(\d{5})_(.+)_(\d{4}-\d{2}-\d{2})\.csv$', nombre, re.I)
    if not m:
        raise SystemExit('El nombre debe ser FACT_CODIGOPROV_NUMEROFACTURA_AAAA-MM-DD.csv')
    lineas, malas = [], 0
    with open(ruta, encoding='utf-8-sig', newline='') as f:
        for n, fila in enumerate(csv.DictReader(f, delimiter=';'), start=1):
            try:
                lineas.append({'n': n, 'r': (fila.get('referencia') or '').strip(), 'd': (fila.get('descripcion') or '').strip(),
                               'q': numero(fila.get('cantidad')), 'pt': numero(fila.get('precio_tarifa')),
                               'dto': numero(fila.get('descuento_pct')), 'dto2': numero(fila.get('descuento_adic_pct')),
                               'pn': numero(fila.get('precio_neto')), 'imp': numero(fila.get('importe'))})
            except ValueError:
                malas += 1
    return m.group(1), m.group(2), m.group(3), lineas, malas


def factura(args):
    proveedor, numero_f, fecha, lineas, malas = leer_factura(args[0])
    base = None
    if '--base' in sys.argv:
        base = numero(sys.argv[sys.argv.index('--base') + 1])
    suma = round(sum(l['imp'] or 0 for l in lineas), 2)
    print(f'Factura {numero_f} de {proveedor} ({fecha}): {len(lineas)} líneas, {malas} ilegibles · suma de importes {suma}' + (f' · base declarada {base} · diferencia {round(suma - base, 2)}' if base is not None else ''))
    for l in lineas[:3]:
        print('  ', l)
    if '--probar' in sys.argv:
        print('Prueba: no se ha enviado nada.')
        return 0
    if base is not None and abs(suma - base) > 0.05:
        print('El total no cuadra con la base declarada: revisa el fichero antes de enviar. No se ha enviado nada.')
        return 1
    cfg = json.load(open(CONFIG, encoding='utf-8'))
    cuerpo = json.dumps({'tipo': 'factura', 'proveedor': proveedor, 'factura': numero_f, 'fecha': fecha, 'base': base, 'lineas': lineas}).encode('utf-8')
    return enviar(cfg, cuerpo)


def enviar(cfg, cuerpo):
    req = urllib.request.Request(cfg['url'], data=cuerpo, method='POST',
                                 headers={'Content-Type': 'application/json', 'x-tarifas-clave': cfg['clave']})
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            print(json.dumps(json.loads(r.read().decode('utf-8')), ensure_ascii=False, indent=2))
    except urllib.error.HTTPError as e:
        print('El ERP ha rechazado el envío:', e.code, e.read().decode('utf-8', 'replace'))
        return 1
    return 0


def main():
    if '--nueva-clave' in sys.argv:
        cfg = json.load(open(CONFIG, encoding='utf-8')) if os.path.exists(CONFIG) else {}
        if not cfg.get('clave'):
            cfg['clave'] = secrets.token_urlsafe(36)
            cfg.setdefault('url', 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/tarifas-ingesta')
            json.dump(cfg, open(CONFIG, 'w', encoding='utf-8'), indent=2)
            print('Clave creada y guardada en tarifas.json (no se enseña). Su huella es:')
        else:
            print('Ya hay una clave. Su huella es:')
        print(hashlib.sha256(cfg['clave'].encode('utf-8')).hexdigest())
        print('Manda SOLO esta huella a Claude Code en una nota.')
        return 0
    args = [a for a in sys.argv[1:] if not a.startswith('--') and not re.match(r'^-?[\d.,]+$', a)]
    if '--factura' in sys.argv and args:
        return factura(args)
    if not args:
        print(__doc__)
        return 0
    proveedor, fecha, nombre, lineas, descartadas, motivos = leer_csv(args[0])
    tipos = {}
    for l in lineas:
        tipos[l['t']] = tipos.get(l['t'], 0) + 1
    print(f'Proveedor {proveedor} · fecha {fecha} · {len(lineas)} filas válidas · {descartadas} descartadas {motivos or ""} · tipos {tipos}')
    for l in lineas[:5]:
        print('  ', l)
    if '--probar' in sys.argv:
        print('Prueba: no se ha enviado nada.')
        return 0
    if not lineas or len(lineas) > 20000:
        raise SystemExit('Hay que enviar entre 1 y 20.000 filas.')
    cfg = json.load(open(CONFIG, encoding='utf-8'))
    cuerpo = json.dumps({'proveedor': proveedor, 'archivo': nombre, 'fecha': fecha, 'lineas': lineas}).encode('utf-8')
    return enviar(cfg, cuerpo)


if __name__ == '__main__':
    sys.exit(main())
