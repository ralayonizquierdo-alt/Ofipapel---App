"""Copia a las carpetas de la oficina lo que E-milio ha cogido del correo (Rober, 28/11/2026).

Hoy: las TARIFAS (carpeta de Compras «TARIFAS Proveedores») y las FACTURAS de proveedor («FACTURAS ORIGINALES del PROVEEDOR»).
La nube no llega a la red de la oficina: este programa corre en un PC de la oficina (tarea programada de Windows, cada 15 min)
y llama a la función «correo-copias» del ERP.

Configuración: copiar_correo.json, junto a este fichero (NO se sube al repositorio):

    {
      "url": "https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/correo-copias",
      "clave": "…la clave de este PC…",
      "carpetas": {
        "tarifa": ["\\\\\\\\SERVER-OFIPAPEL\\\\Aplicaciones\\\\…\\\\TARIFAS Proveedores"],
        "factura": ["\\\\\\\\SERVER-OFIPAPEL\\\\Aplicaciones\\\\…\\\\FACTURAS ORIGINALES del PROVEEDOR ¡¡¡¡"],
        "pedido_gw": ["P:\\\\ARCHIVOS OFIPAPEL\\\\COMPRAS PROVEEDORES (GENERAL)\\\\PEDIDOS ERP PARA GEMINISWIN"]
      },
      "archivo_compras": "P:\\\\ARCHIVOS OFIPAPEL\\\\COMPRAS PROVEEDORES (GENERAL)\\\\ARCHIVO COMPRAS"
    }

«pedido_gw» (4/12/2026): los Excel de GeminisWin de los pedidos del ERP; Gemma los importa desde esa carpeta
(docs/GEMMA_SUBIR_PEDIDOS_GEMINISWIN.md). «archivo_compras» (opcional): una carpeta con TODO lo de compras (facturas,
plantillas, tarifas, desgloses, propuestas, albaranes y pedidos), ordenado en «PROVEEDOR\\TIPO\\AAAA-MM\\fichero». Con ella,
cada tipo tiene destino aunque no tenga carpeta propia. Si esa carpeta no existe (o no se llega), se hace como si no
estuviera puesta: el resto se sigue copiando.

Tarifas (4/12/2026): van a la subcarpeta del AÑO de la tarifa dentro de la carpeta de tarifas (la que ya exista con ese año
en el nombre, p. ej. «TARIFAS 2026»; si no hay ninguna, crea «TARIFAS 2027»). El año es el primero que sale en el nombre.

Reglas:
- Nunca sobrescribe: si ya existe uno con ese nombre y es distinto, lo guarda como «NOMBRE (2).xlsx».
- Solo borra copias que hizo él y que el ERP marca como sobrantes («retirar»), y SOLO si el fichero es idéntico al del ERP.
  Si alguien lo ha cambiado, no lo toca.
- Un documento solo se da por copiado si llegó a TODAS sus carpetas. Si una no está (la red caída), se reintenta en la
  siguiente pasada.
- Solo usa la biblioteca estándar de Python 3.

Uso:  python copiar_correo.py            (una pasada)
      python copiar_correo.py --probar   (comprueba la clave y las carpetas, sin copiar nada)
"""

import hashlib
import json
import os
import re
import sys
import urllib.request
from datetime import datetime

AQUI = os.path.dirname(os.path.abspath(__file__))
CONFIG = os.path.join(AQUI, 'copiar_correo.json')
REGISTRO = os.path.join(AQUI, 'copiar_correo.log')


def apunta(texto):
    linea = f'{datetime.now():%Y-%m-%d %H:%M:%S}  {texto}'
    print(linea)
    try:
        with open(REGISTRO, 'a', encoding='utf-8') as f:
            f.write(linea + '\n')
    except OSError:
        pass


def llamar(cfg, cuerpo):
    req = urllib.request.Request(
        cfg['url'],
        data=json.dumps(cuerpo).encode('utf-8'),
        headers={'Content-Type': 'application/json', 'x-copias-clave': cfg['clave']},
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        try:
            return json.loads(e.read().decode('utf-8'))
        except Exception:
            return {'ok': False, 'error': f'HTTP {e.code}'}


def descargar(url):
    with urllib.request.urlopen(url, timeout=120) as r:
        return r.read()


def huella(datos):
    return hashlib.md5(datos).hexdigest()


def guardar(carpeta, nombre, datos):
    """Guarda sin sobrescribir. Devuelve la ruta final (la que ya había si el contenido es el mismo)."""
    base, ext = os.path.splitext(nombre)
    n = 1
    while True:
        ruta = os.path.join(carpeta, nombre if n == 1 else f'{base} ({n}){ext}')
        if not os.path.exists(ruta):
            temporal = ruta + '.copiando'
            with open(temporal, 'wb') as f:
                f.write(datos)
            os.replace(temporal, ruta)
            return ruta
        with open(ruta, 'rb') as f:
            if huella(f.read()) == huella(datos):
                return ruta
        n += 1


TIPOS_ARCHIVO = {
    'tarifa': 'TARIFAS', 'factura': 'FACTURAS', 'plantilla': 'PLANTILLAS', 'desglose': 'DESGLOSES EXPOSITORES',
    'propuesta': 'PROPUESTAS', 'albaran': 'ALBARANES', 'pedido_gw': 'PEDIDOS ERP', 'pedido_gw_repetido': 'PEDIDOS ERP',
}


def archivo_compras(cfg):
    """La carpeta del archivo de compras, solo si existe y se llega a ella. Si no, como si no estuviera puesta: antes una
    carpeta que no existía dejaba TODOS los documentos sin copiar, reintentando para siempre (Gemma, 7/12/2026)."""
    raiz = cfg.get('archivo_compras')
    return raiz if raiz and os.path.isdir(raiz) else None


def tipos_que_sabe(cfg):
    """Tipos que este PC sabe dónde dejar: los de sus carpetas y, con archivo de compras, todos."""
    tipos = set((cfg.get('carpetas') or {}).keys())
    if archivo_compras(cfg):
        tipos |= set(TIPOS_ARCHIVO)
    return sorted(tipos)


def carpeta_archivo(raiz, d):
    prov = ''.join(c if c not in '\\/:*?"<>|' else '-' for c in (d.get('proveedor') or 'SIN PROVEEDOR')).strip(' .')[:60]
    return os.path.join(raiz, prov or 'SIN PROVEEDOR', TIPOS_ARCHIVO.get(d['tipo'], d['tipo'].upper()), f'{datetime.now():%Y-%m}')


def carpeta_anio(raiz, nombre):
    """Subcarpeta del año de la tarifa dentro de su carpeta (la que ya hay con ese año en el nombre, o «TARIFAS AAAA»)."""
    m = re.search(r'(?<!\d)(20\d\d)(?!\d)', nombre)
    anio = m.group(1) if m else f'{datetime.now():%Y}'
    try:
        hay = [d for d in os.listdir(raiz) if os.path.isdir(os.path.join(raiz, d)) and re.search(rf'(?<!\d){anio}(?!\d)', d)]
    except OSError:
        return raiz  # sin red: falla luego al comprobar la carpeta y se reintenta
    return os.path.join(raiz, min(hay, key=len) if hay else f'TARIFAS {anio}')


def retirar(cfg, lista):
    """Borra las copias sobrantes que el ERP pide, solo si son idénticas al fichero del ERP."""
    raices = [os.path.normcase(os.path.abspath(c)) for l in (cfg.get('carpetas') or {}).values() for c in l]
    for r in lista:
        quedan = []
        try:
            original = huella(descargar(r['url']))
        except Exception as e:  # noqa: BLE001
            apunta(f'No puedo comprobar las copias a retirar del documento {r["id"]} ({e}); luego.')
            continue
        for ruta in r.get('rutas') or []:
            dentro = any(os.path.normcase(os.path.abspath(ruta)).startswith(x + os.sep) for x in raices)
            if not dentro:
                apunta(f'No borro {ruta}: está fuera de las carpetas configuradas.')
                continue
            if not os.path.exists(ruta):
                if not os.path.isdir(os.path.dirname(ruta)):
                    quedan.append(ruta)  # sin red: se reintenta
                continue
            try:
                with open(ruta, 'rb') as f:
                    igual = huella(f.read()) == original
                if igual:
                    os.remove(ruta)
                    apunta(f'Retirada la copia sobrante {ruta}')
                else:
                    apunta(f'No borro {ruta}: alguien lo ha cambiado.')
            except OSError as e:
                apunta(f'No he podido retirar {ruta}: {e}')
                quedan.append(ruta)
        m = llamar(cfg, {'retirado': r['id'], 'quedan': quedan})
        if not m.get('ok'):
            apunta(f'Retiradas las copias del documento {r["id"]}, pero el ERP no lo ha apuntado ({m.get("error")}).')


def main():
    try:
        with open(CONFIG, encoding='utf-8') as f:
            cfg = json.load(f)
    except (OSError, ValueError) as e:
        apunta(f'No puedo leer {CONFIG}: {e}')
        return 1
    carpetas = cfg.get('carpetas') or {}

    if '--probar' in sys.argv:
        for tipo, lista in carpetas.items():
            for c in lista:
                apunta(f'{tipo}: {c} -> {"existe" if os.path.isdir(c) else "NO EXISTE o no se llega"}')
        r = llamar(cfg, {'pendientes': True, 'tipos': tipos_que_sabe(cfg), 'capacidades': ['retirar']})
        apunta(f'ERP: {"clave correcta" if r.get("ok") else r.get("error")}; pendientes de copiar: {len(r.get("documentos") or [])}')
        return 0 if r.get('ok') else 1

    r = llamar(cfg, {'pendientes': True, 'tipos': tipos_que_sabe(cfg), 'capacidades': ['retirar']})
    if not r.get('ok'):
        apunta(f'El ERP no da la lista: {r.get("error")}')
        return 1
    copiados = 0
    for d in r.get('documentos') or []:
        destinos = list(carpetas.get(d['tipo']) or [])
        if d['tipo'] == 'tarifa':
            destinos = [carpeta_anio(c, d['nombre']) for c in destinos]
        archivo = archivo_compras(cfg)
        if archivo:
            destinos.append(carpeta_archivo(archivo, d))
        if not destinos:
            continue
        for c in destinos:  # carpeta nueva (p. ej. PLANTILLAS Dos Office): se crea solo si existe la carpeta de arriba
            if archivo and c.startswith(archivo):
                try:
                    os.makedirs(c, exist_ok=True)  # el archivo de compras crea sus subcarpetas (proveedor, tipo, mes)
                except OSError as e:
                    apunta(f'No he podido crear {c}: {e}')
            if not os.path.isdir(c) and os.path.isdir(os.path.dirname(c.rstrip('\\/'))):
                try:
                    os.mkdir(c)
                    apunta(f'Creada la carpeta {c}')
                except OSError as e:
                    apunta(f'No he podido crear {c}: {e}')
        faltan = [c for c in destinos if not os.path.isdir(c)]
        if faltan:
            apunta(f'{d["nombre"]}: no llego a {", ".join(faltan)}; se reintenta luego.')
            continue
        try:
            datos = descargar(d['url'])
            rutas = [guardar(c, d['nombre'], datos) for c in destinos]
        except Exception as e:  # noqa: BLE001 - se apunta y se reintenta en la siguiente pasada
            apunta(f'{d["nombre"]}: no se ha podido copiar ({e}); se reintenta luego.')
            continue
        m = llamar(cfg, {'copiado': d['id'], 'rutas': rutas})
        if m.get('ok'):
            copiados += 1
            apunta(f'Copiado {d["nombre"]} -> {" | ".join(rutas)}')
        else:
            apunta(f'{d["nombre"]}: copiado, pero el ERP no lo ha apuntado ({m.get("error")}).')
    if copiados:
        apunta(f'{copiados} documentos copiados.')
    retirar(cfg, r.get('retirar') or [])
    return 0


if __name__ == '__main__':
    sys.exit(main())
