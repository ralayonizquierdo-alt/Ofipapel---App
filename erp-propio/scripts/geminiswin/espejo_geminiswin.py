"""Espejo de GeminisWin → ERP propio: maestros, pedidos, ventas, cobros y caja (docs/PLAN_ESPEJO_GEMINISWIN.md).

Qué hace en cada pasada (pensado para lanzarse cada pocos minutos con el Programador de tareas):
  1. Mira, SOLO LECTURA, los ficheros de maestros de GeminisWin (artículos, clientes, proveedores…).
  2. Si un fichero no ha cambiado desde la pasada anterior (mismo tamaño y fecha), no lo lee.
  3. Si ha cambiado, lo lee entero, compara cada registro con lo que mandó la última vez y envía al ERP
     solo los nuevos o cambiados.
  4. Pide al ERP que pase lo recibido a sus tablas.

Uso:
  python espejo_geminiswin.py            una pasada: leer y enviar lo que ha cambiado
  python espejo_geminiswin.py --medir    NO envía nada: escribe espejo_medida.txt con qué ficheros hay,
                                         cuántos registros tienen y qué campos (sin ningún dato)
  python espejo_geminiswin.py --ping     comprobar la clave y ver qué tablas admite el ERP
  python espejo_geminiswin.py --todo     como una pasada, pero leyendo todos los ficheros aunque no hayan cambiado
  python espejo_geminiswin.py --solo ARTICULO,CLIENTES    solo esas tablas
  python espejo_geminiswin.py --peticiones  ~1 minuto atendiendo el botón «Actualizar desde GeminisWin» del ERP
                                         (relee solo la factura o el albarán pedido). Tarea del Programador cada minuto.
  python espejo_geminiswin.py --fotos        solo las fotos de los artículos publicados en la web (ver 'carpetas_fotos')
  python espejo_geminiswin.py --medir-fotos  NO envía nada: escribe espejo_fotos.txt con cuántas fotos hay en
                                         'carpetas_fotos', de qué tipo y 10 nombres de ejemplo

Junto a este fichero:
  espejo_geminiswin.json    configuración (se crea sola la primera vez con los valores por defecto)
  puente_reparto.clave      la clave del puente (la misma del puente de reparto). NO va en el repositorio.
  espejo_geminiswin.estado  memoria entre pasadas (huella de cada registro enviado). Si se borra, la
                            siguiente pasada lo vuelve a comparar todo: no pasa nada, solo tarda más.
  espejo_geminiswin.log     registro de cada pasada.

Reglas que NO se tocan:
  · Los ficheros de GeminisWin se abren en binario, solo lectura y compartidos. Nunca se escribe en ellos,
    no se usan los índices (.CDX) y no se instala nada en el servidor. Los .FPT (textos largos) solo se leen.
  · Solo usa la biblioteca estándar de Python (no hay nada que instalar). Única excepción, opcional: si el PC tiene
    Pillow (pip install pillow), las fotos de la web se encuadran antes de mandarlas; sin él van tal cual.
    Con Pillow van en WebP (Rober, 6/12/2026; 'fotos_formato' en el .json para volver a JPEG).
  · Fotos (web nueva, 4/12/2026): la carpeta de imágenes de GeminisWin también se abre SOLO LECTURA. Solo se
    mandan las fotos de los artículos publicados en la web, y solo si el fichero ha cambiado (huella SHA-1).
  · Los registros borrados (primer byte «*») y los que salen a medias se ignoran.
  · Formato de lo que se envía, igual que el volcado que ya había en el ERP (carga_dbf): nombres de campo
    en MAYÚSCULAS; un campo vacío, 0 o falso NO se manda; fechas «AAAA-MM-DD».
"""
import base64
import datetime as dt
import hashlib
import json
import math
import os
import re
import socket
import sqlite3
import struct
import sys
import time
import urllib.error
import urllib.request

AQUI = os.path.dirname(os.path.abspath(__file__))

# Tablas en las que, tras leer el fichero ENTERO sin fallos, se borran de la copia del ERP las claves que ya no
# están en GeminisWin (27/11/2026). Al editar un pedido a proveedor, GeminisWin marca como borradas las líneas
# viejas de PEDIDLIN y añade las nuevas al final: sin esto, las viejas se quedaban para siempre en el ERP.
# PETICION (4/12/2026): una petición borrada en GeminisWin seguía saliendo en el Gestor 2.0 del ERP.
# PEDIDCAB (9/12/2026): un pedido a proveedor borrado en GeminisWin se quedaba en el ERP con su importe y sin líneas.
RECONCILIAR = {'PEDIDCAB', 'PEDIDLIN', 'PETICION'}

# Tabla del ERP (carga_dbf.tabla) → fichero de GeminisWin y campos que forman la clave.
# El orden es el de dependencias: primero lo que otros necesitan.
TABLAS = [
    ('PAISES', 'PAISES', ['CODIGO']),
    ('PROVINCIAS', 'PROVINCIAS', ['CODIGO']),
    ('FOMA', 'FOMA', ['FORMA_COD']),
    ('ALMACEN', 'ALMACEN', ['CODALMAC']),
    ('OFICINA', 'OFICINA', ['OFICINA']),
    ('ZONATERR', 'ZONATERR', ['ZONATERRIT']),
    ('RUTAS', 'RUTAS', ['IDRUTA']),
    ('RUTAZONA', 'RUTAZONA', ['IDRUTA', 'IDZONA']),
    ('REPARTIDOR', 'REPARTIDOR', ['IDREPARTID']),
    ('RUTAREPA', 'RUTAREPA', ['IDRUTA', 'IDREPARTID']),
    ('VENDEDOR', 'VENDEDOR', ['IDVENDEDOR']),
    ('TRANSPOR', 'TRANSPOR', ['CODIGO']),
    ('PLANTTAR', 'PLANTTAR', ['CODTAR']),
    ('FAMILIAS', 'FAMILIAS', ['COD_FAM']),
    ('MARCAS', 'MARCAS', ['MARCA']),
    ('PROVEEDO', 'PROVEEDO', ['CODIGO']),
    ('TIPOCLIE', 'TIPOCLIE', ['TIPOCLIENT']),
    ('CLIENTES', 'CLIENTES', ['IDCLIENTE']),
    ('ARTICULO', 'ARTICULO', ['COD_INTERN']),
    ('ARTBARRA', 'ARTBARRA', ['COD_INTERN', 'COD_BARRAS']),
    ('ARTDPROV', 'ARTDPROV', ['COD_PROV', 'COD_INTERN']),
    ('ARTPROV', 'ARTPROV', ['COD_PROV', 'COD_INTERN', 'COD_COMPRA']),
    ('ARTICALM', 'ARTICALM', ['CODALMAC', 'COD_INTERN']),
    ('CLIENART', 'CLIENART', ['IDCLIENTE', 'COD_INTERN']),
    # Pedidos a proveedor y peticiones de clientes (18/11/2026): para que el Gestor de Pedidos del ERP sepa lo que
    # ya está pedido en GeminisWin y lo que han pedido los clientes. Todos (espejo completo; 'ventana_dias' los
    # limitaría; RECIBIDO está vacío y no sirve para filtrar).
    ('PEDIDCAB', 'PEDIDCAB', ['IDOFICINA', 'NUMERO']),
    ('PEDIDLIN', 'PEDIDLIN', ['IDOFICINA', 'NUMERO', 'LINEA', 'COD_INTERN']),
    ('PETICION', 'PETICION', ['IDOFICINA', 'NUMERO']),
    ('PETIDETA', 'PETIDETA', ['IDOFICINA', 'NUMERO', 'IDOFICPED', 'NUMEROPED', 'NUMLINPED', 'FECHAHORA']),
    # Tanda 2 y lo que faltaba de la 3 (22/11/2026), con todo su histórico. Las tablas grandes se leen como dice
    # 'grandes' (lo reciente en cada pasada; enteras en el repaso de cada noche).
    ('CLISUCUR', 'CLISUCUR', ['IDCLIENTE', 'IDCLISUCUR']),
    ('VENTAS', 'VENTAS', ['IDOFICINA', 'IDVENTA']),
    ('VENTDETA', 'VENTDETA', ['IDOFICINA', 'IDVENTA', 'NUMLINEA']),
    ('FACTURAS', 'FACTURAS', ['IDOFICINA', 'IDFACTURA']),
    ('PAGOS', 'PAGOS', ['IDOFICINA', 'COD_PAGO', 'IDPAGO']),
    ('PAGOSGST', 'PAGOSGST', ['IDOFICINA', 'COD_PAGO', 'IDPAGO']),
    ('CAJA', 'CAJA', ['IDOFICINA', 'IDMOV']),
    ('CAJAAYC', 'CAJAAYC', ['IDOFICINA', 'N_EJERC']),
    ('PEDIDOS', 'PEDIDOS', ['IDOFICINA', 'IDPEDIDO']),
    ('PEDIDETA', 'PEDIDETA', ['IDOFICINA', 'IDPEDIDO', 'NUMLINEA']),
    ('FACTPROV', 'FACTPROV', ['IDOFICINA', 'IDFACTPROV']),
]

POR_DEFECTO = {
    # Rutas de red completas, no letras de unidad: desde el Programador de tareas la letra puede no existir.
    # Se busca cada fichero en estas carpetas, por orden.
    'carpetas': [r'\\SERVER-OFIPAPEL\GEMINISW\GW002024', r'\\SERVER-OFIPAPEL\GEMINISW'],
    'url': 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/espejo-gw-ingesta',
    'lote_filas': 3000,           # registros por envío, como mucho…
    'lote_bytes': 1200000,        # …y tope de tamaño de cada envío (manda el que se alcance antes)
    'cargar_cada': 4000,          # cada cuántos registros enviados se pide al ERP que los pase a sus tablas
    'max_registros': 600000,      # un maestro con más registros que esto no se lee (algo va mal)
    'ficheros': {},               # para corregir un nombre de fichero: {"PROVINCIAS": "PROVINCIAS"}
    'claves': {},                 # para corregir los campos de la clave: {"FOMA": ["FORMA_COD"]}
    # CLIENART (precios especiales por cliente y artículo) tiene 6,5 millones de registros: no se trae así.
    'saltar': [],                 # tablas que no se quieren traer
    # Pedidos a proveedor: solo los de los últimos N días, más los que siguen sin recibir y los que ya se habían
    # mandado alguna vez (para que el ERP se entere cuando se reciben). Las líneas siguen a su cabecera.
    'ventana_dias': {},           # p. ej. {"PEDIDCAB": 400}; vacío = todos los pedidos (espejo completo, 22/11/2026)
    # Espejo completo (Rober, 22/11/2026: «quiero ya un espejo completo»). Las tablas grandes (campo de fecha tipo D):
    #  · cada pasada (10 min) lee solo lo de los últimos 'vivo_dias' días, empezando por el primer registro de esa
    #    fecha (GeminisWin escribe al final): así no se lee entero un fichero de 1 GB cada 10 minutos;
    #  · una vez al día, de noche ('repaso_horas') o en domingo, el REPASO: se leen enteras, para traer todo el
    #    histórico la primera vez (se corta y sigue sola si no le da tiempo) y luego los cambios en registros viejos
    #    (una factura antigua que se cobra, por ejemplo).
    'grandes': {'VENTAS': 'FECHA', 'VENTDETA': 'FECHA', 'FACTURAS': 'FECH_FRA', 'PAGOS': 'FECHA', 'PAGOSGST': 'FECHA',
                'CAJA': 'FECHA', 'PEDIDOS': 'FECHA', 'PEDIDETA': 'FECHA'},
    'vivo_dias': 60,
    'repaso_horas': [21, 7],      # de 21:00 a 7:00…
    'repaso_domingo': True,       # …y todo el domingo
    'repaso_cada_horas': 20,
    # Precios especiales por cliente (CLIENART, 6,5 millones): solo los vigentes (FECHA_FIN vacía o de hoy en
    # adelante) y solo en horas de repaso.
    'vigentes': {'CLIENART': 'FECHA_FIN'},
    'solo_en_repaso': ['CLIENART'],
    # Fotos de los artículos (web nueva). Carpetas de red con las imágenes de GeminisWin (ruta completa, sin letra de
    # unidad). Vacío = no se mandan fotos. Principal: el nombre del campo IMAGEN o «<código>.jpg/.png/…»; galería:
    # las de la subcarpeta <código> y las «<código>_2.jpg…».
    'carpetas_fotos': ['\\\\Server-ofipapel\\e\\Imagenes'],   # dada por Gemma (4/12/2026)
    'url_fotos': 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/espejo-gw-fotos',
    'fotos_subcarpetas': True,    # los artículos con varias fotos las tienen en una subcarpeta
    # Velocidad (Rober, 6/12/2026: «aumentarla en todo lo que puedas»): fotos en CADA pasada del espejo (cada 10 min)
    # durante como mucho 'fotos_minutos'; así la siguiente pasada de datos no se pierde. Antes: 300 fotos por hora.
    'fotos_cada_minutos': 10,     # cada cuánto se repasa la carpeta de fotos (--fotos lo fuerza)
    'fotos_minutos': 8,           # tiempo máximo mandando fotos en una pasada
    'fotos_por_pasada': 5000,     # tope de fotos por pasada (en la práctica manda el tiempo)
    'foto_max_bytes': 2800000,    # una foto más grande no se manda (se apunta en el registro)
    'fotos_encuadre': True,       # encuadrar, ampliar a 800 px y enfocar (solo si el PC tiene Pillow; si no, va tal cual)
    'fotos_formato': 'WEBP',      # formato en la web nueva (Rober, 6/12/2026): WEBP pesa menos; 'JPEG' para volver atrás
    # «Actualizar desde GeminisWin» (20/12/2026, --peticiones): clave pública del ERP (la misma que lleva la web; no es
    # secreta) para preguntar por PostgREST si hay peticiones; sin la clave del puente no sirve de nada.
    'rest_apikey': 'sb_publishable_IArWyleDbhD_twn1W5-jHA_l9kECHap',
    'peticiones_segundos': 55,    # cuánto dura cada vuelta (la tarea se lanza cada minuto)
    'peticiones_cada_segundos': 4,
    'max_registros_tabla': {'VENTAS': 4000000, 'VENTDETA': 10000000, 'CAJA': 4000000, 'PEDIDOS': 2000000,
                            'PEDIDETA': 4000000, 'FACTURAS': 2000000, 'PAGOS': 2000000, 'CLIENART': 12000000},
}
CFG_VERSION = 4   # al subirla, la configuración del PC recupera los valores de por defecto de CFG_REPONER
CFG_REPONER = ['fotos_cada_minutos', 'fotos_minutos', 'fotos_por_pasada', 'saltar', 'ventana_dias', 'grandes', 'vivo_dias', 'repaso_horas', 'repaso_domingo', 'repaso_cada_horas',
               'vigentes', 'solo_en_repaso', 'max_registros_tabla']


def ruta_local(nombre):
    return os.path.join(AQUI, nombre)


def registrar(texto):
    linea = f"{dt.datetime.now():%Y-%m-%d %H:%M:%S}  {texto}"
    print(linea)
    try:
        f = ruta_local('espejo_geminiswin.log')
        if os.path.exists(f) and os.path.getsize(f) > 2_000_000:
            os.replace(f, f + '.anterior')
        with open(f, 'a', encoding='utf-8') as h:
            h.write(linea + '\n')
    except OSError:
        pass


# ── Lectura de DBF de Visual FoxPro: todos los campos, sin escribir y sin índices ────────────────────
class Dbf:
    def __init__(self, fichero):
        self.fichero = fichero
        self.f = open(fichero, 'rb')            # en Windows: lectura compartida, no bloquea a nadie
        cab = self.f.read(32)
        self.version = cab[0]
        self.n, self.lcab, self.lreg = struct.unpack('<IHH', cab[4:12])
        self.campos = []                        # (nombre, posición, longitud, tipo, decimales)
        pos = 1
        while True:
            d = self.f.read(32)
            if len(d) < 32 or d[0] == 0x0D:
                break
            nombre = d[:11].split(b'\0')[0].decode('ascii', 'replace').upper()
            self.campos.append((nombre, pos, d[16], chr(d[11]), d[17]))
            pos += d[16]
        tam = os.fstat(self.f.fileno())
        self.tamano, self.fecha = tam.st_size, int(tam.st_mtime)
        # El nº de registros de la cabecera puede ir por detrás de lo ya escrito: manda el tamaño real.
        if self.lreg:
            self.n = max(0, min(self.n, (self.tamano - self.lcab) // self.lreg))
        self.memo = None
        self.bloque = 512
        if any(c[3] in 'MGW' for c in self.campos):
            for ext in ('.FPT', '.fpt', '.DBT', '.dbt'):
                fm = os.path.splitext(fichero)[0] + ext
                if os.path.exists(fm):
                    try:
                        self.memo = open(fm, 'rb')
                        cm = self.memo.read(8)
                        self.bloque = struct.unpack('>H', cm[6:8])[0] or 512
                    except (OSError, struct.error):
                        self.memo = None
                    break

    def cerrar(self):
        self.f.close()
        if self.memo:
            self.memo.close()

    def _memo(self, b):
        if not self.memo:
            return None
        if len(b) == 4:
            n = struct.unpack('<I', b)[0]
        else:
            t = b.decode('ascii', 'replace').strip()
            n = int(t) if t.isdigit() else 0
        if not n:
            return None
        try:
            self.memo.seek(n * self.bloque)
            cab = self.memo.read(8)
            tipo, lon = struct.unpack('>II', cab)
            if tipo != 1 or lon <= 0 or lon > 200000:      # solo texto; ni imágenes ni objetos
                return None
            return self.memo.read(lon).decode('cp1252', 'replace').replace('\0', ' ').strip() or None
        except (OSError, struct.error):
            return None

    def _valor(self, reg, campo):
        _nombre, pos, lon, tipo, dec = campo
        b = reg[pos:pos + lon]
        if tipo == 'C':
            return b.decode('cp1252', 'replace').replace('\0', ' ').strip()
        if tipo in 'NF':
            t = b.decode('ascii', 'replace').strip()
            if not t or '*' in t:
                return None
            try:
                v = float(t) if (dec or '.' in t) else int(t)
            except ValueError:
                return None
            return v if not isinstance(v, float) or math.isfinite(v) else None
        if tipo == 'D':
            t = b.decode('ascii', 'replace').strip()
            return f'{t[:4]}-{t[4:6]}-{t[6:8]}' if len(t) == 8 and t.isdigit() else None
        if tipo == 'T':                          # fecha y hora: día juliano + milisegundos
            if len(b) != 8:
                return None
            dia, ms = struct.unpack('<ii', b)
            if dia <= 0:
                return None
            try:
                d = dt.datetime.fromordinal(dia - 1721425) + dt.timedelta(milliseconds=ms)
                return d.replace(microsecond=0).isoformat()
            except (ValueError, OverflowError):
                return None
        if tipo == 'I':
            return struct.unpack('<i', b)[0] if len(b) == 4 else None
        if tipo == 'Y':                          # moneda: entero de 8 bytes con 4 decimales
            return struct.unpack('<q', b)[0] / 10000 if len(b) == 8 else None
        if tipo == 'B':                          # doble: algunos registros traen basura (NaN, infinito), que no es JSON
            if len(b) != 8:
                return None
            v = struct.unpack('<d', b)[0]
            return v if math.isfinite(v) else None
        if tipo == 'L':
            return b in (b'T', b't', b'Y', b'y')
        if tipo == 'M':
            return self._memo(b)
        return None                              # G, W, P y otros: no se traen

    def _campo_fecha(self, nombre):
        c = next((c for c in self.campos if c[0] == nombre and c[3] == 'D'), None)
        if c is None:
            raise ValueError(f'no tiene el campo de fecha {nombre}')
        return c[1], c[1] + c[2]

    def registros(self, bloque=2000, desde_reg=0, filtro=None, marca=None, vigente=None):
        """Todos los registros vivos, como diccionarios sin los campos vacíos, 0 o falsos. Los filtros miran los
        bytes del registro antes de leer el resto (así va rápido):
          desde_reg  empezar en ese número de registro;
          filtro     (campo de fecha tipo D, 'AAAA-MM-DD'): solo los de esa fecha o después;
          marca      (campo, 'AAAA-MM-DD'): no filtra; deja en self.primero el nº del primer registro con esa fecha
                     o posterior (None si ninguno);
          vigente    campo de fecha tipo D: se saltan los que la tienen y es anterior a hoy."""
        prefiltro = mfiltro = pvig = None
        self.primero = None
        self.completo = False            # True solo si se llegó al último registro del fichero
        if filtro:
            prefiltro = self._campo_fecha(filtro[0]) + (filtro[1].replace('-', '').encode('ascii'),)
        if marca:
            mfiltro = self._campo_fecha(marca[0]) + (marca[1].replace('-', '').encode('ascii'),)
        if vigente:
            pvig = self._campo_fecha(vigente) + (dt.date.today().strftime('%Y%m%d').encode('ascii'),)
        desde_reg = max(0, min(int(desde_reg or 0), self.n))
        self.f.seek(self.lcab + desde_reg * self.lreg)
        quedan = self.n - desde_reg
        n_reg = desde_reg
        while quedan > 0:
            cuantos = min(bloque, quedan)
            trozo = self.f.read(cuantos * self.lreg)
            for i in range(len(trozo) // self.lreg):
                reg = trozo[i * self.lreg:(i + 1) * self.lreg]
                n_reg += 1
                if reg[:1] == b'*':
                    continue
                if mfiltro and self.primero is None and reg[mfiltro[0]:mfiltro[1]] >= mfiltro[2]:
                    self.primero = n_reg - 1
                if prefiltro and reg[prefiltro[0]:prefiltro[1]] < prefiltro[2]:
                    continue                     # fecha anterior a la ventana, vacía o mal escrita
                if pvig:
                    fv = reg[pvig[0]:pvig[1]]
                    if fv.strip() and fv < pvig[2]:
                        continue                 # ya no está vigente
                d = {}
                for c in self.campos:
                    v = self._valor(reg, c)
                    if v is None or v == '' or v is False or (v == 0 and v is not True):
                        continue
                    d[c[0]] = v
                yield d
            if len(trozo) < cuantos * self.lreg:
                break
            quedan -= cuantos
        self.completo = n_reg >= self.n


def buscar_fichero(cfg, nombre):
    for carpeta in cfg['carpetas']:
        for n in (nombre + '.DBF', nombre + '.dbf', nombre.lower() + '.dbf'):
            f = os.path.join(carpeta, n)
            if os.path.exists(f):
                return f
    return None


def tablas_de(cfg, solo=None):
    out = []
    for tabla, fichero, clave in TABLAS:
        if tabla in cfg.get('saltar', []) or (solo and tabla not in solo):
            continue
        out.append((tabla, cfg.get('ficheros', {}).get(tabla, fichero), cfg.get('claves', {}).get(tabla, clave)))
    return out


def clave_de(d, campos):
    partes = []
    for c in campos:
        v = d.get(c, '')
        if isinstance(v, float) and v == int(v):
            v = int(v)
        partes.append(str(v))
    return '|'.join(partes)


def llamar(cfg, clave, cuerpo, espera=120):
    datos = json.dumps(cuerpo, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode('utf-8')
    pet = urllib.request.Request(cfg['url'], data=datos, method='POST',
                                 headers={'Content-Type': 'application/json; charset=utf-8', 'x-puente-clave': clave, 'User-Agent': 'espejo-geminiswin'})
    try:
        with urllib.request.urlopen(pet, timeout=espera) as r:
            return json.loads(r.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        try:
            return {'ok': False, 'error': corto(json.loads(e.read().decode('utf-8')).get('error', f'HTTP {e.code}'))}
        except (ValueError, OSError, AttributeError):
            return {'ok': False, 'error': f'el ERP contestó con el error HTTP {e.code}'}
    except (urllib.error.URLError, OSError, ValueError) as e:
        return {'ok': False, 'error': corto(f'Sin conexión con el ERP: {e}')}


def corto(texto):
    """Un error en una línea y sin páginas web dentro: si el servidor devuelve HTML, no se copia al registro."""
    t = ' '.join(str(texto).split())
    if '<' in t and '>' in t:
        t = t.split('<', 1)[0].strip() or 'el servidor devolvió una página de error'
    return t[:200]


# ── Memoria entre pasadas ────────────────────────────────────────────────────────────────────────
def abrir_estado():
    con = sqlite3.connect(ruta_local('espejo_geminiswin.estado'))
    con.execute('create table if not exists fichero (tabla text primary key, tamano integer, fecha integer)')
    con.execute('create table if not exists registro (tabla text, clave text, huella text, primary key (tabla, clave)) without rowid')
    # Tablas ya enviadas que el ERP todavía no ha podido pasar a sus tablas: se reintenta en la pasada siguiente.
    con.execute('create table if not exists pendiente (tabla text primary key)')
    # Tablas grandes: nº del primer registro de los últimos 'vivo_dias' días (para no releer el fichero entero en
    # cada pasada) y con qué fecha se calculó.
    con.execute('create table if not exists inicio (tabla text primary key, desde text, reg integer)')
    # Último repaso completo de cada tabla grande.
    con.execute('create table if not exists repaso (tabla text primary key, en text)')
    return con


def en_horas_de_repaso(cfg, ahora=None):
    ahora = ahora or dt.datetime.now()
    h_ini, h_fin = cfg.get('repaso_horas', [21, 7])
    if cfg.get('repaso_domingo', True) and ahora.weekday() == 6:
        return True
    return ahora.hour >= h_ini or ahora.hour < h_fin


def medir(cfg):
    lineas = [f'Espejo de GeminisWin: medida del {dt.datetime.now():%d/%m/%Y %H:%M} en {socket.gethostname()}', '',
              'No lleva ningún dato: solo nombres de fichero, tamaños, número de registros y nombres de campo.', '']
    for tabla, fichero, clave in tablas_de(cfg):
        f = buscar_fichero(cfg, fichero)
        if not f:
            lineas.append(f'{tabla}: NO ENCUENTRO {fichero}.DBF en {cfg["carpetas"]}')
            continue
        try:
            d = Dbf(f)
        except (OSError, struct.error) as e:
            lineas.append(f'{tabla}: no pude abrir {f}: {e}')
            continue
        nombres = [c[0] for c in d.campos]
        faltan = [c for c in clave if c not in nombres]
        lineas.append(f'{tabla}: {f} · {d.n} registros · {d.tamano // 1024} KB · registro de {d.lreg} bytes · {len(nombres)} campos'
                      f'{" · con textos largos" if d.memo else ""}'
                      f'{" · FALTAN CAMPOS DE LA CLAVE: " + ", ".join(faltan) if faltan else ""}')
        lineas.append('   ' + ' '.join(f'{c[0]}:{c[3]}{c[2]}' for c in d.campos))
        d.cerrar()
    # De paso, qué más hay en esas carpetas (para las tandas siguientes: ventas, stock, compras).
    for carpeta in cfg['carpetas']:
        try:
            otros = sorted((os.path.getsize(os.path.join(carpeta, n)), n) for n in os.listdir(carpeta) if n.upper().endswith('.DBF'))
        except OSError as e:
            lineas.append(f'\nNo pude listar {carpeta}: {e}')
            continue
        lineas.append(f'\nFicheros .DBF en {carpeta} ({len(otros)}), de mayor a menor:')
        for tam, n in reversed(otros):
            lineas.append(f'   {n}  {tam // 1024} KB')
    with open(ruta_local('espejo_medida.txt'), 'w', encoding='utf-8') as h:
        h.write('\n'.join(lineas) + '\n')
    print('\n'.join(lineas[:40]))
    print('\nEscrito en espejo_medida.txt')


def _pedido_dentro(reg, limite, conocidas):
    """Cabecera de pedido a proveedor que interesa: reciente (ventana_dias) o ya mandada antes.
    RECIBIDO no sirve: está vacío en todos los pedidos (Cowork, 22/11/2026), y con él entraban todos."""
    fecha = str(reg.get('FECHAHORA') or reg.get('FECHA_L') or '')[:10]
    return fecha >= limite or clave_de(reg, ['IDOFICINA', 'NUMERO']) in conocidas


def pedidos_dentro(cfg, con):
    """Claves IDOFICINA|NUMERO de las cabeceras de pedido a proveedor que se traen (para filtrar sus líneas)."""
    dias = cfg.get('ventana_dias', {}).get('PEDIDCAB')
    f = buscar_fichero(cfg, cfg.get('ficheros', {}).get('PEDIDCAB', 'PEDIDCAB'))
    if not dias or not f:
        return None
    limite = (dt.date.today() - dt.timedelta(days=int(dias))).isoformat()
    conocidas = {k for (k,) in con.execute("select clave from registro where tabla = 'PEDIDCAB'")}
    d = Dbf(f)
    try:
        return {clave_de(r, ['IDOFICINA', 'NUMERO']) for r in d.registros() if _pedido_dentro(r, limite, conocidas)}
    finally:
        d.cerrar()


EXT_FOTO = ('.jpg', '.jpeg', '.png', '.webp', '.gif')
TIPO_FOTO = {'.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif'}
MAX_EXTRA = 12
_SUFIJO_NUM = re.compile(r'^(.+?)(?:_| ?\()(\d{1,2})\)?$')   # «código_2», «código (2)»; el guion no: va en códigos


def _orden_natural(ruta):
    return [int(t) if t.isdigit() else t for t in re.split(r'(\d+)', os.path.basename(ruta).lower())]


def indice_fotos(cfg):
    """Índice de las fotos de 'carpetas_fotos' (solo lectura):
       nombres  {nombre de fichero en minúsculas: ruta}   (manda la carpeta principal sobre las subcarpetas)
       carpetas {nombre de subcarpeta en minúsculas: [rutas]}   (artículos con varias fotos: subcarpeta <código>)
       sufijos  {código en minúsculas: [rutas]}   (ficheros «<código>_2.jpg», «<código> (2).jpg»)"""
    nombres, raiz_, carpetas, sufijos = {}, {}, {}, {}
    for carpeta in cfg.get('carpetas_fotos') or []:
        if not os.path.isdir(carpeta):
            registrar(f'Fotos: no puedo leer la carpeta {carpeta} (¿ruta mal escrita o sin permiso de lectura?)')
            continue
        if cfg.get('fotos_subcarpetas', True):
            recorrido = ((raiz, nombres_) for raiz, _d, nombres_ in os.walk(carpeta))
        else:
            recorrido = [(carpeta, os.listdir(carpeta))]
        for raiz, lista in recorrido:
            sub = '' if os.path.normcase(raiz) == os.path.normcase(carpeta) else os.path.basename(raiz).lower()
            for n in lista:
                base, ext = os.path.splitext(n)
                if ext.lower() not in EXT_FOTO:
                    continue
                ruta = os.path.join(raiz, n)
                nombres.setdefault(n.lower(), ruta)
                if not sub:
                    raiz_.setdefault(n.lower(), ruta)
                if sub:
                    carpetas.setdefault(sub, []).append(ruta)
                m = _SUFIJO_NUM.match(base.lower())
                if m:
                    sufijos.setdefault(m.group(1), []).append(ruta)
    for d in (carpetas, sufijos):
        for k in d:
            d[k].sort(key=_orden_natural)
    return {'nombres': nombres, 'raiz': raiz_, 'carpetas': carpetas, 'sufijos': sufijos}


def fotos_de(indice, codigo, nombre):
    """(principal, [extra]) de un artículo. Principal: la del campo IMAGEN o «<código>.ext»; si no hay, la primera
    de su subcarpeta. Extra: las de su subcarpeta y las «<código>_N», sin repetir la principal."""
    cod = codigo.lower()
    principal = indice['nombres'].get(nombre.lower()) if nombre else None
    if not principal:
        # «<código>.jpg» solo en la carpeta principal: en las subcarpetas hay «1.jpg», «2.jpg»… de otros artículos.
        principal = next((indice['raiz'][cod + e] for e in EXT_FOTO if cod + e in indice['raiz']), None)
    extra = []
    for ruta in indice['carpetas'].get(cod, []) + indice['sufijos'].get(cod, []):
        if ruta not in extra:
            extra.append(ruta)
    if not principal and extra:
        principal = extra.pop(0)
    extra = [r for r in extra if os.path.normcase(r) != os.path.normcase(principal or '')]
    return principal, extra[:MAX_EXTRA]


def medir_fotos(cfg):
    lineas = [f'Fotos de GeminisWin: medida del {dt.datetime.now():%d/%m/%Y %H:%M} en {socket.gethostname()}', '']
    if not cfg.get('carpetas_fotos'):
        lineas.append("Falta 'carpetas_fotos' en espejo_geminiswin.json: ruta completa de la carpeta de imágenes, "
                      "p. ej. \\\\Server-ofipapel\\e\\Imagenes (en el JSON cada barra \\ se escribe dos veces).")
    indice = indice_fotos(cfg)
    tipos, total = {}, 0
    for n, ruta in indice['nombres'].items():
        ext = os.path.splitext(n)[1]
        tipos[ext] = tipos.get(ext, 0) + 1
        try:
            total += os.path.getsize(ruta)
        except OSError:
            pass
    lineas.append(f'Carpetas: {cfg.get("carpetas_fotos")} · subcarpetas: {"sí" if cfg.get("fotos_subcarpetas", True) else "no"}')
    lineas.append(f'Fotos: {len(indice["nombres"])} · {total // (1024 * 1024)} MB · ' + ', '.join(f'{k} {v}' for k, v in sorted(tipos.items())))
    lineas.append(f'Ejemplos de nombre: ' + ', '.join(sorted(indice['nombres'])[:10]))
    lineas.append(f'Subcarpetas con fotos: {len(indice["carpetas"])}')
    for sub in sorted(indice['carpetas'])[:5]:
        lineas.append(f'  {sub}/: ' + ', '.join(os.path.basename(r) for r in indice['carpetas'][sub][:6]))
    lineas.append(f'Ficheros con número detrás (código_2.jpg…): {sum(len(v) for v in indice["sufijos"].values())}')
    with open(ruta_local('espejo_fotos.txt'), 'w', encoding='utf-8') as h:
        h.write('\n'.join(lineas) + '\n')
    print('\n'.join(lineas))


def _leer(ruta):
    with open(ruta, 'rb') as h:
        datos = h.read()
    return datos, hashlib.sha1(datos).hexdigest()


# ── Encuadre de fotos (5/12/2026, autorizado por Rober) ─────────────────────────────────────────────────────────
# Todas las fotos de la web salen iguales: cuadrado blanco de 800 px, el producto centrado y ocupando el 84 % del
# lado, ampliado si hace falta y con un enfoque suave. Necesita Pillow (pip install pillow). Si el PC no lo tiene,
# las fotos se mandan tal cual, como antes: nada se rompe. La huella lleva la versión del encuadre, así que al
# activarlo (o al cambiar ENCUADRE_VERSION) se vuelven a mandar todas, repartidas en varias pasadas.
ENCUADRE_VERSION = 'encuadre-v3-webp'   # v3 (6/12/2026, Rober): WebP y margen también a los productos que tocan el borde
ENC_LADO, ENC_MARGEN, ENC_BLANCO = 800, 0.08, 236
try:
    from PIL import Image as _PIL, ImageFilter as _PILF
except ImportError:
    _PIL = None


def _enc_calidad(ampliacion):
    """'mala' si el producto se ha tenido que ampliar más de 3 veces (se nota): conviene buscar otra foto.
    ('vacia' la pone encuadrar_foto: imagen de menos de 60 px, en la práctica sin foto.)"""
    return 'mala' if ampliacion > 3 else 'justa' if ampliacion > 2 else 'buena'


def encuadrar_foto(datos, formato='JPEG'):
    """(bytes, calidad) con la foto encuadrada, o (None, motivo) si no se toca: None (sin Pillow o foto ilegible),
    'vacia' (menos de 60 px) o 'ya' (cuadrado de 800 px ya encuadrado: con margen blanco alrededor, o foto de ambiente).
    formato: 'JPEG' (lo que manda el espejo), 'PNG' o 'WEBP' (encuadrar_carpeta.py guarda cada foto en su formato)."""
    if _PIL is None:
        return None, None
    import io
    try:
        im = _PIL.open(io.BytesIO(datos))
        if im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info):
            im = im.convert('RGBA')
            fondo = _PIL.new('RGB', im.size, (255, 255, 255))
            fondo.paste(im, mask=im.split()[-1])
            im = fondo
        else:
            im = im.convert('RGB')
        w, h = im.size
        if max(w, h) < 60:
            return None, 'vacia'      # «fotos» de 1×1 px que hay en GeminisWin: no hay nada que encuadrar
        # ¿Fondo blanco? Franja de 3 px en cada lado. v3 (6/12/2026, Rober vio los tóner TN-248 pegados al borde): basta
        # con que DOS lados sean blancos. Antes se pedía el 85 % de todo el marco, y un producto cortado en la foto del
        # proveedor (toca un borde) se tomaba por foto de ambiente y salía sin margen.
        g = im.convert('L')
        lados = [list(t.getdata()) for t in (g.crop((0, 0, w, 3)), g.crop((0, h - 3, w, h)), g.crop((0, 0, 3, h)), g.crop((w - 3, 0, w, h)))]
        claro = [sum(1 for p in l if p >= ENC_BLANCO) / max(1, len(l)) for l in lados]
        borde = sum(c * len(l) for c, l in zip(claro, lados)) / max(1, sum(len(l) for l in lados))
        caja = None
        if borde > 0.85 or sum(1 for c in claro if c > 0.9) >= 2:
            m = g.point(lambda p: 255 if p < ENC_BLANCO else 0).filter(_PILF.MinFilter(3)).filter(_PILF.MaxFilter(3))
            caja = m.getbbox()
        if (w, h) == (ENC_LADO, ENC_LADO):
            # ¿Ya encuadrada? Antes bastaba con medir 800 × 800, y muchas fotos de proveedor ya vienen así sin margen.
            # Ahora: con fondo blanco, solo si el producto deja margen por los cuatro lados y llega cerca del borde en uno.
            if not caja:
                return None, 'ya'     # foto de ambiente ya cuadrada
            mg = (caja[0], caja[1], w - caja[2], h - caja[3])
            if min(mg) >= ENC_LADO * 0.05 and min(min(mg[0], mg[2]), min(mg[1], mg[3])) <= ENC_LADO * 0.11:
                return None, 'ya'
        if caja:
            im = im.crop(caja)
        w, h = im.size
        f = (ENC_LADO * (1 - 2 * ENC_MARGEN) if caja else ENC_LADO) / max(w, h)
        nw, nh = max(1, round(w * f)), max(1, round(h * f))
        im = im.resize((nw, nh), _PIL.LANCZOS)
        if f > 1:
            im = im.filter(_PILF.UnsharpMask(radius=1.2, percent=70, threshold=2))
        lienzo = _PIL.new('RGB', (ENC_LADO, ENC_LADO), (255, 255, 255))
        lienzo.paste(im, ((ENC_LADO - nw) // 2, (ENC_LADO - nh) // 2))
        salida = io.BytesIO()
        if formato == 'PNG':
            lienzo.save(salida, 'PNG', optimize=True)
        elif formato == 'WEBP':
            lienzo.save(salida, 'WEBP', quality=88)
        else:
            lienzo.save(salida, 'JPEG', quality=88, optimize=True, progressive=True)
        return salida.getvalue(), _enc_calidad(f)
    except Exception:
        return None, None


EXT_FORMATO = {'WEBP': '.webp', 'JPEG': '.jpg', 'PNG': '.png'}


def convertir_foto(datos, formato='WEBP'):
    """La misma foto en otro formato, sin encuadrar (para las que ya son un cuadrado de 800 px). None si no se puede."""
    if _PIL is None:
        return None
    import io
    try:
        im = _PIL.open(io.BytesIO(datos))
        if im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info):
            im = im.convert('RGBA')
            fondo = _PIL.new('RGB', im.size, (255, 255, 255))
            fondo.paste(im, mask=im.split()[-1])
            im = fondo
        else:
            im = im.convert('RGB')
        salida = io.BytesIO()
        if formato == 'PNG':
            im.save(salida, 'PNG', optimize=True)
        elif formato == 'WEBP':
            im.save(salida, 'WEBP', quality=88)
        else:
            im.save(salida, 'JPEG', quality=88, optimize=True, progressive=True)
        return salida.getvalue()
    except Exception:
        return None


def fotos(cfg, clave, forzar=False):
    """Manda al ERP las fotos de los artículos publicados en la web que aún no tiene o que han cambiado:
    la principal y, si las hay, las extra de su subcarpeta (galería)."""
    if not cfg.get('carpetas_fotos'):
        return
    # Recorrer la carpeta de red cada 10 minutos sobra: las fotos cambian poco.
    marca = ruta_local('espejo_fotos.ultima')
    cada = int(cfg.get('fotos_cada_minutos', 60)) * 60
    if not forzar and os.path.exists(marca) and dt.datetime.now().timestamp() - os.path.getmtime(marca) < cada:
        return
    with open(marca, 'w') as h:
        h.write(dt.datetime.now().isoformat())
    cfg = dict(cfg, url=cfg.get('url_fotos') or cfg['url'].replace('espejo-gw-ingesta', 'espejo-gw-fotos'))
    equipo = socket.gethostname()

    def informar(resumen, ok, detalle):
        # Lo que ha pasado queda en el ERP (agente_actividad): así se ve sin abrir el registro del PC.
        try:
            llamar(cfg, clave, {'informe_fotos': {'resumen': resumen[:500], 'ok': ok, 'detalle': detalle}, 'equipo': equipo})
        except Exception:
            pass

    indice = indice_fotos(cfg)
    medida = {'carpetas': cfg.get('carpetas_fotos'), 'fotos': len(indice['nombres']),
              'subcarpetas': len(indice['carpetas']),
              'ejemplos': sorted(indice['raiz'])[:8],
              'ejemplos_subcarpetas': {k: [os.path.basename(r) for r in v[:5]] for k, v in sorted(indice['carpetas'].items())[:5]}}
    if not indice['nombres']:
        registrar('Fotos: no hay ninguna foto en las carpetas configuradas (¿ruta o permiso de lectura?).')
        informar('No veo ninguna foto en la carpeta: ruta mal o el PC no tiene permiso de lectura.', False, medida)
        return
    r = llamar(cfg, clave, {'fotos': 'pendientes', 'equipo': equipo})
    if not r.get('ok'):
        registrar(f'Fotos: el ERP no dio la lista de artículos: {r.get("error")}')
        return
    enviadas = galerias = sin_foto = grandes = fallos = 0
    ejemplos_sin = []
    tope = int(cfg.get('fotos_por_pasada', 300))
    hasta = dt.datetime.now().timestamp() + 60 * float(cfg.get('fotos_minutos', 8))
    sin_tiempo = False
    quedan = 0
    empiezo = dt.datetime.now()
    maximo = int(cfg.get('foto_max_bytes', 2800000))

    encuadre = bool(cfg.get('fotos_encuadre', True)) and _PIL is not None
    formato = str(cfg.get('fotos_formato') or 'WEBP').upper()
    if formato not in EXT_FORMATO:
        formato = 'WEBP'
    calidades = {}
    malas = []

    def preparar(ruta, datos, hu):
        """(ruta, datos, huella) listos para mandar: encuadrados si se puede. La huella cambia con la versión."""
        if not encuadre:
            return ruta, datos, hu
        hv = hashlib.sha1((hu + ENCUADRE_VERSION + formato).encode('ascii')).hexdigest()
        return ruta, datos, hv

    def mandar(codigo, ruta, datos, hu, n=0):
        if encuadre:
            jpg, cal = encuadrar_foto(datos, formato)
            if not jpg and cal == 'ya':
                jpg = convertir_foto(datos, formato)      # ya encuadrada (p. ej. la deja el Fotógrafo): solo el formato
            if jpg:
                datos, ruta = jpg, os.path.splitext(ruta)[0] + EXT_FORMATO[formato]
            if cal:
                calidades[cal] = calidades.get(cal, 0) + 1
                if cal in ('mala', 'vacia') and not n and len(malas) < 300:
                    malas.append(codigo)
        ext = os.path.splitext(ruta)[1].lower()
        foto = {'c': codigo, 'tipo': TIPO_FOTO[ext], 'ext': ext.lstrip('.'), 'h': hu,
                'b64': base64.b64encode(datos).decode('ascii')}
        if n:
            foto['n'] = n
        return llamar(cfg, clave, {'foto': foto, 'equipo': equipo})

    for art in r.get('articulos', []):
        codigo, nombre = str(art.get('c') or ''), (art.get('n') or '').strip()
        principal, extra = fotos_de(indice, codigo, nombre)
        if not principal:
            # Se cuentan TODOS (6/12/2026): antes se dejaba de contar al llegar al tope y la cifra salía corta.
            sin_foto += 1
            if len(ejemplos_sin) < 10:
                ejemplos_sin.append(codigo)
            continue
        if not sin_tiempo and dt.datetime.now().timestamp() > hasta:
            sin_tiempo = True
        if enviadas >= tope or fallos >= 5 or sin_tiempo:
            quedan += 1       # se mira en la próxima pasada
            continue          # tope alcanzado: ya no se manda nada, solo se sigue contando (mirar el índice es instantáneo)
        try:
            # Principal
            principal, datos, hu = preparar(principal, *_leer(principal))
            if hu != art.get('h'):
                if len(datos) > maximo:
                    grandes += 1
                else:
                    res = mandar(codigo, principal, datos, hu)
                    if res.get('ok'):
                        enviadas += 1
                    else:
                        fallos += 1
                        registrar(f'Fotos: {codigo}: {res.get("error")}')
            # Galería: huella del conjunto (orden incluido); si no cambia, no se manda nada.
            leidas = []
            for ruta in extra:
                ruta, d, h = preparar(ruta, *_leer(ruta))
                if len(d) <= maximo:
                    leidas.append((ruta, d, h))
            hg = hashlib.sha1(''.join(h for _r, _d, h in leidas).encode('ascii')).hexdigest()
            if hg == art.get('g') or (not leidas and not art.get('g')):
                continue
            urls = []
            for i, (ruta, d, h) in enumerate(leidas, 1):
                res = mandar(codigo, ruta, d, h, n=i)
                if not res.get('ok'):
                    fallos += 1
                    registrar(f'Fotos: {codigo} (extra {i}): {res.get("error")}')
                    break
                urls.append(res['url'])
                enviadas += 1
            else:
                res = llamar(cfg, clave, {'galeria': {'c': codigo, 'urls': urls, 'h': hg}, 'equipo': equipo})
                if res.get('ok'):
                    galerias += 1
                else:
                    fallos += 1
                    registrar(f'Fotos: {codigo} (galería): {res.get("error")}')
        except OSError as e:
            fallos += 1
            registrar(f'Fotos: {codigo}: no pude leer la foto ({e})')
    if fallos >= 5:
        registrar('Fotos: demasiados fallos, paro hasta la siguiente vez.')
    resumen = (f'Fotos: {enviadas} enviadas en {int((dt.datetime.now() - empiezo).total_seconds() // 60)} min'
               f'{f" · quedan {quedan} artículos por mirar" if quedan else " · todo al día"}'
               f' · {galerias} galerías al día · {sin_foto} artículos publicados sin foto en la carpeta'
               f'{f" · {grandes} demasiado grandes" if grandes else ""}{f" · {fallos} fallos" if fallos else ""}'
               f' · encuadre {"sí" if encuadre else "NO (falta Pillow en este PC)" if cfg.get("fotos_encuadre", True) else "desactivado"}'
               f'{f" · {len(malas)} de baja calidad" if malas else ""}')
    registrar(resumen)
    informar(resumen, fallos == 0, dict(medida, enviadas=enviadas, galerias=galerias, sin_foto=sin_foto,
                                         ejemplos_sin_foto=ejemplos_sin, grandes=grandes, fallos=fallos, quedan=quedan,
                                         encuadre=encuadre, calidades=calidades, baja_calidad=malas))


def pasada(cfg, clave, todo=False, solo=None):
    con = abrir_estado()
    equipo = socket.gethostname()
    resumen = []
    for tabla, fichero, campos_clave in tablas_de(cfg, solo):
        f = buscar_fichero(cfg, fichero)
        if not f:
            resumen.append(f'{tabla}: no encuentro {fichero}.DBF')
            continue
        try:
            d = Dbf(f)
        except (OSError, struct.error) as e:
            resumen.append(f'{tabla}: no pude abrirlo ({e})')
            continue
        try:
            visto = con.execute('select tamano, fecha from fichero where tabla = ?', (tabla,)).fetchone()
            por_cargar = con.execute('select 1 from pendiente where tabla = ?', (tabla,)).fetchone() is not None
            campo_fecha = cfg.get('grandes', {}).get(tabla)
            horas_repaso = en_horas_de_repaso(cfg)
            if tabla in cfg.get('solo_en_repaso', []) and not horas_repaso and not todo:
                continue
            toca_repaso = False
            if campo_fecha:
                ult = con.execute('select en from repaso where tabla = ?', (tabla,)).fetchone()
                hace = (dt.datetime.now() - dt.datetime.fromisoformat(ult[0])).total_seconds() / 3600 if ult else 1e9
                toca_repaso = todo or (horas_repaso and hace >= cfg.get('repaso_cada_horas', 20))
            if not toca_repaso and not todo and not por_cargar and visto == (d.tamano, d.fecha):
                continue                                         # no ha cambiado: ni se lee
            nombres = [c[0] for c in d.campos]
            faltan = [c for c in campos_clave if c not in nombres]
            if faltan:
                resumen.append(f'{tabla}: le faltan los campos de la clave {faltan}')
                continue
            if d.n > cfg.get('max_registros_tabla', {}).get(tabla, cfg['max_registros']):
                resumen.append(f'{tabla}: {d.n} registros, más de los esperados: no se lee')
                continue
            desde_reg, filtro, marca, fila = 0, None, None, None
            if campo_fecha:
                vivo = (dt.date.today() - dt.timedelta(days=int(cfg.get('vivo_dias', 60)))).isoformat()
                marca = (campo_fecha, vivo)
                if not toca_repaso:
                    filtro = (campo_fecha, vivo)
                    fila = con.execute('select desde, reg from inicio where tabla = ?', (tabla,)).fetchone()
                    if fila:
                        desde_reg = max(0, fila[1] - 5000)  # un margen, por si se intercaló algo
            # Las huellas de lo ya enviado se consultan una a una (una tabla grande no cabe entera en memoria).
            busca = con.cursor()

            def huella_de(k):
                r = busca.execute('select huella from registro where tabla = ? and clave = ?', (tabla, k)).fetchone()
                return r[0] if r else None
            conocidas = {}
            # Ventana de los pedidos a proveedor (si se configura; por defecto se traen todos).
            dentro = None
            if tabla in ('PEDIDCAB', 'PEDIDLIN') and cfg.get('ventana_dias', {}).get('PEDIDCAB'):
                conocidas = dict(con.execute('select clave, huella from registro where tabla = ?', (tabla,)))
            if tabla == 'PEDIDCAB' and cfg.get('ventana_dias', {}).get('PEDIDCAB'):
                limite = (dt.date.today() - dt.timedelta(days=int(cfg['ventana_dias']['PEDIDCAB']))).isoformat()
                dentro = lambda r: _pedido_dentro(r, limite, conocidas)  # noqa: E731
            elif tabla == 'PEDIDLIN':
                cabeceras = pedidos_dentro(cfg, con)
                if cabeceras is not None:
                    dentro = lambda r: clave_de(r, ['IDOFICINA', 'NUMERO']) in cabeceras or clave_de(r, campos_clave) in conocidas  # noqa: E731
            # Se va enviando según se lee (un fichero grande no cabe entero en memoria) y, cada cierto número
            # de registros, se pide al ERP que los pase a sus tablas: así ninguna carga es larga.
            vistos = enviados = sin_cargar = 0
            lote, huellas, peso, fallo = [], [], 0, None

            def cargar():
                con.execute('insert or ignore into pendiente (tabla) values (?)', (tabla,))
                con.commit()
                # El ERP carga por tandas cortas y avisa si le queda más: se repite hasta que termina.
                for _ in range(2000):
                    r = llamar(cfg, clave, {'procesar': tabla, 'equipo': equipo}, espera=120)
                    if not r.get('ok'):
                        return corto(r.get('error', 'error desconocido'))
                    if not r.get('quedan'):
                        break
                con.execute('delete from pendiente where tabla = ?', (tabla,))
                con.commit()
                return None

            def enviar():
                r = llamar(cfg, clave, {'tabla': tabla, 'filas': lote, 'equipo': equipo})
                if not r.get('ok'):
                    return r.get('error', 'error desconocido')
                # La huella se guarda solo de lo que el ERP ha confirmado: si se corta, se reenvía el resto.
                con.executemany('insert or replace into registro (tabla, clave, huella) values (?, ?, ?)', huellas)
                con.execute('insert or ignore into pendiente (tabla) values (?)', (tabla,))
                con.commit()
                return None

            try:
                lector = d.registros(desde_reg=desde_reg, filtro=filtro, marca=marca,
                                     vigente=cfg.get('vigentes', {}).get(tabla))
            except ValueError as e:
                resumen.append(f'{tabla}: {e}')
                continue
            reconciliar = tabla in RECONCILIAR and filtro is None and desde_reg == 0 and dentro is None
            leidas = set()
            for reg in lector:
                if dentro is not None and not dentro(reg):
                    continue
                vistos += 1
                k = clave_de(reg, campos_clave)
                if reconciliar:
                    leidas.add(k)
                texto = json.dumps(reg, sort_keys=True, ensure_ascii=False)
                h = hashlib.md5(texto.encode('utf-8')).hexdigest()
                if huella_de(k) == h:
                    continue
                lote.append({'c': k, 'd': reg})
                huellas.append((tabla, k, h))
                peso += len(texto)
                if len(lote) >= cfg['lote_filas'] or peso >= cfg['lote_bytes']:
                    fallo = enviar()
                    if fallo:
                        break
                    enviados += len(lote)
                    sin_cargar += len(lote)
                    lote, huellas, peso = [], [], 0
                    if sin_cargar >= cfg['cargar_cada']:
                        fallo = cargar()
                        if fallo:
                            break
                        sin_cargar = 0
            if not fallo and lote:
                fallo = enviar()
                if not fallo:
                    enviados += len(lote)
            if not fallo and (enviados or por_cargar):
                fallo = cargar()
            if reconciliar and not fallo and d.completo:
                # Lo que el ERP tiene de esta tabla (lo confirmado) y ya no está en el fichero.
                enviadas = [r[0] for r in con.execute('select clave from registro where tabla = ?', (tabla,))]
                faltan = [c for c in enviadas if c not in leidas]
                # Seguridad: si no se leyó nada, o faltaría más de la mitad, algo raro pasa: no se borra nada.
                if leidas and len(faltan) <= len(enviadas) // 2:
                    borradas = 0
                    for i in range(0, len(faltan), 5000):
                        trozo = faltan[i:i + 5000]
                        r = llamar(cfg, clave, {'tabla': tabla, 'borrar': trozo, 'equipo': equipo})
                        if not r.get('ok') or r.get('ignorada'):
                            resumen.append(f'{tabla}: no se pudo borrar ({corto(r.get("error", "") or "el ERP no la admite")})')
                            break
                        con.executemany('delete from registro where tabla = ? and clave = ?', [(tabla, c) for c in trozo])
                        con.commit()
                        borradas += len(trozo)
                    if borradas:
                        resumen.append(f'{tabla}: {borradas} registros que ya no existen, borrados de la copia')
                elif faltan:
                    resumen.append(f'{tabla}: faltarían {len(faltan)} de {len(enviadas)}; no se borra nada por seguridad')
            if marca and not fallo and d.primero is not None and (desde_reg == 0 or not fila or d.primero < fila[1]):
                con.execute('insert or replace into inicio (tabla, desde, reg) values (?, ?, ?)', (tabla, marca[1], d.primero))
                con.commit()
            if toca_repaso and not fallo:
                con.execute('insert or replace into repaso (tabla, en) values (?, ?)', (tabla, dt.datetime.now().isoformat(timespec='seconds')))
                con.commit()
                resumen.append(f'{tabla}: repaso completo hecho ({vistos} registros)')
            if fallo:
                resumen.append(f'{tabla}: {enviados} enviados de {vistos} leídos; se cortó (sigue en la siguiente pasada): {fallo}')
                continue
            if enviados:
                resumen.append(f'{tabla}: {vistos} registros, {enviados} nuevos o cambiados')
            con.execute('insert or replace into fichero (tabla, tamano, fecha) values (?, ?, ?)', (tabla, d.tamano, d.fecha))
            con.commit()
        finally:
            d.cerrar()
    con.close()
    registrar('Espejo: ' + ('; '.join(resumen) if resumen else 'sin cambios'))


# ── Peticiones del ERP: «Actualizar desde GeminisWin» (Rober, 20/12/2026) ───────────────────────────────
# El botón de Imprimir Facturas y Albaranes deja una petición en el ERP (gw_actualizar_peticion). Con
# «--peticiones» (tarea del Programador cada minuto) el programa mira cada pocos segundos durante ese minuto y, si
# hay alguna, relee SOLO ese documento: la factura, sus albaranes (VENTAS) y sus líneas (VENTDETA), o el albarán y
# sus líneas. No usa ni toca la memoria de las pasadas (.estado): la pasada normal sigue a lo suyo.
def _rpc(cfg, nombre, args, espera=30):
    base = cfg['url'].split('/functions/')[0]
    pet = urllib.request.Request(f'{base}/rest/v1/rpc/{nombre}', data=json.dumps(args).encode('utf-8'), method='POST',
                                 headers={'Content-Type': 'application/json', 'apikey': cfg['rest_apikey'],
                                          'User-Agent': 'espejo-geminiswin'})
    with urllib.request.urlopen(pet, timeout=espera) as r:
        t = r.read().decode('utf-8')
        return json.loads(t) if t else None


def _fila(d, reg):
    out = {}
    for c in d.campos:
        v = d._valor(reg, c)
        if v is None or v == '' or v is False or (v == 0 and v is not True):
            continue
        out[c[0]] = v
    return out


def _inicio_por_fecha(d, pos, fecha_b):
    """Nº de registro aproximado donde empiezan las fechas >= fecha_b (los ficheros crecen por el final, más o menos
    en orden de fecha): búsqueda binaria y un margen hacia atrás."""
    a, b = 0, d.n
    while a < b:
        m = (a + b) // 2
        d.f.seek(d.lcab + m * d.lreg + pos[0])
        v = d.f.read(pos[1] - pos[0])
        if not v.strip() or v < fecha_b:
            a = m + 1
        else:
            b = m
    return max(0, a - 5000)


def _buscar(d, campo_fecha, desde, hasta, quiere, cola=None):
    """Registros vivos con fecha entre desde y hasta (AAAA-MM-DD) que cumplen quiere(fila). Para cuando lleva 20.000
    registros seguidos con fecha posterior a hasta. Con cola=N, en cambio, mira solo los N últimos registros."""
    pos = d._campo_fecha(campo_fecha)
    lim_d, lim_h = desde.replace('-', '').encode('ascii'), hasta.replace('-', '').encode('ascii')
    i = max(0, d.n - cola) if cola else _inicio_por_fecha(d, pos, lim_d)
    d.f.seek(d.lcab + i * d.lreg)
    fuera, out = 0, []
    while i < d.n:
        trozo = d.f.read(min(4000, d.n - i) * d.lreg)
        if not trozo:
            break
        for k in range(len(trozo) // d.lreg):
            reg = trozo[k * d.lreg:(k + 1) * d.lreg]
            i += 1
            f = reg[pos[0]:pos[1]]
            if not cola:
                if f.strip() and f > lim_h:
                    fuera += 1
                    if fuera >= 20000:
                        return out
                    continue
                if f >= lim_d:
                    fuera = 0
                if not f.strip() or f < lim_d:
                    continue
            if reg[:1] == b'*':
                continue
            r = _fila(d, reg)
            if quiere(r):
                out.append(r)
    return out


def _mas_dias(fecha, n):
    return (dt.date.fromisoformat(fecha) + dt.timedelta(days=n)).isoformat()


def _num(v):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


def atender(cfg, clave, p, equipo):
    """Relee un documento. Devuelve un texto con lo hecho; lanza excepción si no se pudo."""
    hoy = dt.date.today().isoformat()
    abiertos = {}

    def abrir(tabla):
        if tabla not in abiertos:
            fichero = dict((t, f) for t, f, _c in tablas_de(cfg)).get(tabla, tabla)
            f = buscar_fichero(cfg, fichero)
            if not f:
                raise RuntimeError(f'no encuentro {fichero}.DBF')
            abiertos[tabla] = Dbf(f)
        return abiertos[tabla]

    claves = {t: c for t, _f, c in tablas_de(cfg)}

    def mandar(tabla, filas):
        for i in range(0, len(filas), 2000):
            r = llamar(cfg, clave, {'tabla': tabla, 'filas': [{'c': clave_de(x, claves[tabla]), 'd': x} for x in filas[i:i + 2000]],
                                    'equipo': equipo})
            if not r.get('ok'):
                raise RuntimeError(f'{tabla}: {corto(r.get("error", "error"))}')
        for _ in range(50):
            r = llamar(cfg, clave, {'procesar': tabla, 'equipo': equipo})
            if not r.get('ok'):
                raise RuntimeError(f'{tabla}: {corto(r.get("error", "error"))}')
            if not r.get('quedan'):
                break

    try:
        ofi, idd, numero = p.get('oficina'), _num(p.get('id_doc')), _num(p.get('numero'))
        fecha = p.get('fecha') or hoy
        factura = None
        if p['tipo'] == 'factura':
            fa = abrir('FACTURAS')
            if idd is not None:
                quiere = lambda r: str(r.get('IDOFICINA', '')) == str(ofi) and _num(r.get('IDFACTURA')) == idd  # noqa: E731
                hallado = _buscar(fa, 'FECH_FRA', _mas_dias(fecha, -10), _mas_dias(fecha, 10), quiere)
            else:                                    # aún no está en la copia: es nueva, está al final del fichero
                hallado = _buscar(fa, 'FECH_FRA', '', '', lambda r: _num(r.get('N_FACTURA')) == numero, cola=30000)
            if not hallado:
                raise RuntimeError('no encuentro la factura en GeminisWin')
            factura = hallado[-1]
            ofi, idd = str(factura.get('IDOFICINA', '')), _num(factura.get('IDFACTURA'))
            f_fra = factura.get('FECH_FRA') or fecha
            # Sus albaranes: desde la fecha «desde» de la factura (o 4 meses antes) hasta la de la factura, y los que el
            # ERP ya tiene como suyos (por si alguno se quitó de la factura).
            fechas = [v.get('fecha') for v in p.get('ventas') or [] if v.get('fecha')]
            desde_v = min([factura.get('FECH_DESDE') or p.get('desde') or _mas_dias(f_fra, -120)] + fechas)
            hasta_v = max([f_fra] + fechas)
            conocidas = {(str(v.get('oficina')), _num(v.get('id'))) for v in p.get('ventas') or []}
            quiere_v = lambda r: ((str(r.get('IDOFIFRA', '')) == ofi and _num(r.get('IDFACTURA')) == idd)  # noqa: E731
                                  or (str(r.get('IDOFICINA', '')) , _num(r.get('IDVENTA'))) in conocidas)
            ventas = _buscar(abrir('VENTAS'), 'FECHA', _mas_dias(desde_v, -5), _mas_dias(hasta_v, 5), quiere_v)
        else:
            ve = abrir('VENTAS')
            if idd is not None:
                quiere_v = lambda r: str(r.get('IDOFICINA', '')) == str(ofi) and _num(r.get('IDVENTA')) == idd  # noqa: E731
                ventas = _buscar(ve, 'FECHA', _mas_dias(fecha, -10), _mas_dias(fecha, 10), quiere_v)
            else:
                ventas = _buscar(ve, 'FECHA', '', '', lambda r: _num(r.get('IDVENTA')) == numero, cola=30000)
            if not ventas:
                raise RuntimeError('no encuentro el albarán en GeminisWin')
        # Líneas de esas ventas.
        lineas = []
        if ventas:
            ids = {(str(v.get('IDOFICINA', '')), _num(v.get('IDVENTA'))) for v in ventas}
            fv = [v['FECHA'] for v in ventas if v.get('FECHA')] or [fecha]
            lineas = _buscar(abrir('VENTDETA'), 'FECHA', _mas_dias(min(fv), -5), _mas_dias(max(fv), 30),
                             lambda r: (str(r.get('IDOFICINA', '')), _num(r.get('IDVENTA'))) in ids)
        if ventas:
            mandar('VENTAS', ventas)
        if lineas:
            mandar('VENTDETA', lineas)
        if factura:
            mandar('FACTURAS', [factura])
        # Líneas que el ERP tiene de estas ventas y ya no están en GeminisWin (se quitaron al corregir).
        borradas = 0
        leidas = {clave_de(x, claves['VENTDETA']) for x in lineas}
        con_lineas = {(k.split('|')[0], k.split('|')[1]) for k in leidas}
        sobran = [k for k in p.get('lineas') or [] if k not in leidas and (k.split('|')[0], k.split('|')[1]) in con_lineas]
        if sobran:
            r = llamar(cfg, clave, {'tabla': 'VENTDETA', 'borrar': sobran[:500], 'equipo': equipo})
            if r.get('ok'):
                borradas = r.get('borradas', 0)
        texto = f'{len(ventas)} albarán(es), {len(lineas)} líneas' + (f', {borradas} líneas quitadas' if borradas else '')
        return texto
    finally:
        for d in abiertos.values():
            d.cerrar()


def peticiones(cfg, clave):
    """Una vuelta de ~55 s mirando si el ERP ha pedido releer algún documento (tarea del Programador cada minuto)."""
    if not cfg.get('rest_apikey'):
        return 0
    cerrojo = ruta_local('espejo_peticiones.cerrojo')
    try:
        if os.path.exists(cerrojo) and dt.datetime.now().timestamp() - os.path.getmtime(cerrojo) < 300:
            return 0                                 # la vuelta anterior sigue
        with open(cerrojo, 'w') as h:
            h.write(str(os.getpid()))
    except OSError:
        pass
    equipo = socket.gethostname()
    fin = dt.datetime.now() + dt.timedelta(seconds=cfg.get('peticiones_segundos', 55))
    try:
        while dt.datetime.now() < fin:
            try:
                pend = _rpc(cfg, 'fn_gw_actualizar_pendientes', {'p_clave': clave, 'p_equipo': equipo}) or []
            except (urllib.error.URLError, OSError, ValueError) as e:
                registrar(f'Peticiones: sin conexión con el ERP ({corto(e)})')
                return 1
            for p in pend:
                t0 = dt.datetime.now()
                try:
                    texto = atender(cfg, clave, p, equipo)
                    ok = True
                except Exception as e:                   # una petición mala no para las demás
                    texto, ok = corto(f'{type(e).__name__}: {e}' if not isinstance(e, RuntimeError) else str(e)), False
                seg = (dt.datetime.now() - t0).total_seconds()
                registrar(f'Petición {p.get("id")} ({p.get("tipo")} {p.get("numero") or p.get("id_doc")}): '
                          f'{"hecha" if ok else "ERROR"} en {seg:.0f} s — {texto}')
                try:
                    _rpc(cfg, 'fn_gw_actualizar_terminar', {'p_clave': clave, 'p_id': p['id'], 'p_ok': ok, 'p_detalle': texto})
                except (urllib.error.URLError, OSError, ValueError) as e:
                    registrar(f'Peticiones: no pude dar por terminada la {p.get("id")} ({corto(e)})')
            if not pend:
                time.sleep(cfg.get('peticiones_cada_segundos', 4))
    finally:
        try:
            os.remove(cerrojo)
        except OSError:
            pass
    return 0


def principal():
    fcfg = ruta_local('espejo_geminiswin.json')
    cfg = dict(POR_DEFECTO)
    if os.path.exists(fcfg):
        try:
            with open(fcfg, encoding='utf-8') as h:
                del_pc = json.load(h)
            if del_pc.get('version', 0) < CFG_VERSION:
                # Configuración de una versión anterior: se reponen los valores nuevos por defecto (las rutas, la
                # url y lo demás que se haya cambiado a mano se respetan) y se guarda.
                for k in CFG_REPONER:
                    del_pc.pop(k, None)
                del_pc['version'] = CFG_VERSION
                guardar = dict(POR_DEFECTO)
                guardar.update(del_pc)
                with open(fcfg, 'w', encoding='utf-8') as h:
                    json.dump(guardar, h, indent=2, ensure_ascii=False)
                registrar(f'Configuración puesta al día a la versión {CFG_VERSION} (espejo completo).')
            cfg.update(del_pc)
        except (OSError, ValueError) as e:
            registrar(f'No pude leer espejo_geminiswin.json ({e}): uso los valores por defecto')
    else:
        with open(fcfg, 'w', encoding='utf-8') as h:
            json.dump(dict(POR_DEFECTO, version=CFG_VERSION), h, indent=2, ensure_ascii=False)

    args = sys.argv[1:]
    if '--medir-fotos' in args:
        return medir_fotos(cfg)
    if '--medir' in args:
        return medir(cfg)

    fclave = ruta_local('puente_reparto.clave')
    if not os.path.exists(fclave):
        registrar('Falta puente_reparto.clave junto a este programa.')
        return 2
    with open(fclave, encoding='utf-8') as h:
        clave = h.read().strip()

    if '--ping' in args:
        r = llamar(cfg, clave, {'ping': True})
        print('Conexión y clave correctas. Tablas que admite el ERP: ' + ', '.join(r.get('tablas', [])) if r.get('ok') else 'ERROR: ' + str(r.get('error')))
        return 0 if r.get('ok') else 1

    if '--peticiones' in args:
        return peticiones(cfg, clave)

    solo = None
    if '--solo' in args and args.index('--solo') + 1 < len(args):
        solo = [t.strip().upper() for t in args[args.index('--solo') + 1].split(',') if t.strip()]

    # Que no se pisen dos pasadas: si la anterior sigue (primera carga, ficheros grandes), esta no entra.
    cerrojo = ruta_local('espejo_geminiswin.cerrojo')
    try:
        # El primer repaso completo (todo el histórico) puede durar horas: el cerrojo vale 12 horas.
        if os.path.exists(cerrojo) and dt.datetime.now().timestamp() - os.path.getmtime(cerrojo) < 12 * 3600:
            registrar('Otra pasada sigue en marcha: esta no entra.')
            return 0
        with open(cerrojo, 'w') as h:
            h.write(str(os.getpid()))
    except OSError:
        pass
    try:
        if '--fotos' not in args:
            pasada(cfg, clave, todo='--todo' in args, solo=solo)
        if not solo:
            try:
                fotos(cfg, clave, forzar='--fotos' in args)
            except Exception as e:                           # las fotos nunca tumban el espejo
                registrar(f'Fotos: fallo inesperado: {type(e).__name__}: {e}')
    except Exception as e:                                   # que un fallo no deje la tarea colgada sin rastro
        registrar(f'Espejo: fallo inesperado: {type(e).__name__}: {e}')
        return 1
    finally:
        try:
            os.remove(cerrojo)
        except OSError:
            pass
    return 0


if __name__ == '__main__':
    sys.exit(principal() or 0)
