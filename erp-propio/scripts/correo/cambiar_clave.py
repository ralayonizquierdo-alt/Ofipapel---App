"""Cambia la clave de copiar_correo.py sin que nadie la vea (Rober, 29/11/2026).

La clave nunca sale en pantalla, ni en la orden (historial de PowerShell), ni en el portapapeles: este programa la crea
y la escribe directamente en copiar_correo.json. Solo enseña su HUELLA (SHA-256), que es lo único que necesita el ERP.

Pasos:
  1. python cambiar_clave.py --nueva
       Crea una clave nueva y la guarda en copiar_correo.json como «clave_nueva» (la de uso, «clave», no se toca).
       Enseña la huella: se manda en una nota a Claude Code, que la da de alta en el ERP.
  2. (Claude Code avisa de que la huella está dada de alta.)
  3. python cambiar_clave.py --activar
       Comprueba con el ERP que la clave nueva funciona y, solo si funciona, la pasa a «clave» y borra la antigua del
       fichero. Si no funciona, no cambia nada.
  4. Se avisa a Claude Code, que borra del ERP la huella antigua.

Solo biblioteca estándar de Python 3.
"""

import hashlib
import json
import os
import secrets
import sys
import urllib.error
import urllib.request

AQUI = os.path.dirname(os.path.abspath(__file__))
CONFIG = os.path.join(AQUI, 'copiar_correo.json')


def leer():
    with open(CONFIG, encoding='utf-8') as f:
        return json.load(f)


def guardar(cfg):
    temporal = CONFIG + '.nuevo'
    with open(temporal, 'w', encoding='utf-8') as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)
    os.replace(temporal, CONFIG)


def huella(clave):
    return hashlib.sha256(clave.encode('utf-8')).hexdigest()


def probar(url, clave):
    req = urllib.request.Request(url, data=b'{"pendientes": true}', method='POST',
                                 headers={'Content-Type': 'application/json', 'x-copias-clave': clave})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode('utf-8')).get('ok') is True
    except urllib.error.HTTPError:
        return False


def main():
    cfg = leer()
    if '--nueva' in sys.argv:
        if cfg.get('clave_nueva'):
            print('Ya hay una clave nueva preparada. Su huella es:')
        else:
            cfg['clave_nueva'] = secrets.token_urlsafe(36)
            guardar(cfg)
            print('Clave nueva creada y guardada en copiar_correo.json (no se enseña). Su huella es:')
        print(huella(cfg['clave_nueva']))
        print('Manda SOLO esta huella a Claude Code en una nota.')
        return 0
    if '--activar' in sys.argv:
        nueva = cfg.get('clave_nueva')
        if not nueva:
            print('No hay clave nueva preparada: primero «python cambiar_clave.py --nueva».')
            return 1
        if not probar(cfg['url'], nueva):
            print('El ERP todavía no acepta la clave nueva. No se ha cambiado nada (sigue la antigua).')
            return 1
        cfg['clave'] = nueva
        del cfg['clave_nueva']
        guardar(cfg)
        print('Hecho: la clave nueva ya es la de uso y la antigua se ha quitado del fichero.')
        print('Avisa a Claude Code para que borre del ERP la huella antigua.')
        return 0
    print(__doc__)
    return 0


if __name__ == '__main__':
    sys.exit(main())
