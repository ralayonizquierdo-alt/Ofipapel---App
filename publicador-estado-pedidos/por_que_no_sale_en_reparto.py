# ¿POR QUÉ ESTE PEDIDO NO SALE «EN REPARTO»? (7/12/2026)
#
#   py publicador-estado-pedidos\por_que_no_sale_en_reparto.py 708316
#
# De dónde viene: el pedido 708316 estaba HOY en reparto y el bot le dijo al
# cliente, tres veces en cinco días, «ya está facturado; lo recibirás el
# siguiente día laborable». En Supabase figuraba `facturado`, con `fecha_reparto`
# vacía y actualizado esa misma tarde — o sea que el publicador corrió y NO
# encontró ninguna línea de reparto para ese pedido.
#
# La regla del publicador es correcta (línea de reparto abierta → `en_reparto`),
# así que lo que falla es el CRUCE, y el cruce solo se puede mirar con los .dbf
# delante. Esto no cambia nada ni sube nada: solo lee y cuenta en voz alta cada
# paso del cruce, para ver en cuál se cae.
#
# Las dos sospechas, por orden:
#
#   1. El cruce es por (IDOFIVTA, IDVENTA). Si la línea de reparto no trae ese
#      par igual que el pedido, no hay cruce y el pedido sale «facturado».
#   2. `lineas_por_venta` se queda con la línea de ULTMOD MAYOR. Si la línea del
#      reparto de hoy viene con ULTMOD vacío, `_ultmod` le da el año 1900 y gana
#      una línea vieja — y si esa vieja trae un código que no conocemos, el
#      pedido no se publica y en la tabla se queda el estado de antes.

import sys
import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import dbf                                              # noqa: E402
from estados import clave, entero, estado_del_pedido     # noqa: E402
from filas import _par, _ultmod, lineas_por_venta        # noqa: E402
from publicar_estado_pedidos import (                    # noqa: E402
    CAMPOS_PEDIDOS, CAMPOS_REPARLIN, CAMPOS_REPARTOS, COLA_PEDIDOS, hay_unidad, ruta,
)

ABIERTO = (2, 3)
NOMBRE_ESTADO = {
    1: 'QUITADO del reparto', 2: 'ABIERTO (en la calle)', 3: 'ABIERTO (en la calle)',
    4: 'ENTREGADO', 5: 'LIQUIDADO (entregado y cobrado)', 6: 'DEVUELTO',
    7: 'NO ENTREGADO (pasa al siguiente)',
}


def main():
    if len(sys.argv) < 2:
        print('Dime el nº de pedido web. Ej.:  py por_que_no_sale_en_reparto.py 708316')
        return 2
    buscado = str(int(sys.argv[1]))

    if not hay_unidad():
        print('No veo la carpeta de GeminisWin. Esto hay que correrlo en el PC de Rober.')
        return 1

    print(f'\nBuscando el pedido web {buscado}.\n')

    pedidos = list(dbf.Tabla(ruta('pedidos.dbf')).cola(COLA_PEDIDOS, campos=CAMPOS_PEDIDOS))
    mios = [p for p in pedidos if str(entero(p.get('WEBIDPED')) or '') == buscado]
    if not mios:
        print(f'No aparece en los últimos {COLA_PEDIDOS} pedidos. Si es viejo, esa cola es el motivo.')
        return 1
    if len(mios) > 1:
        print(f'OJO: {len(mios)} pedidos con ese WEBIDPED. Se mira el último.')
    pedido = mios[-1]

    par = _par(pedido)
    print('EL PEDIDO EN GEMINISWIN')
    for campo in ('FECHA', 'HORA', 'ANULADO', 'LIQUIDADO', 'IDOFIVTA', 'IDVENTA', 'ULTMOD'):
        print(f'   {campo:<10} {pedido.get(campo)!r}')
    print(f'   → clave de cruce (IDOFIVTA, IDVENTA): {par!r}')
    if par is None:
        print('   → SIN CLAVE: el pedido no está convertido en venta, así que no puede cruzar.')
        print('     Eso es correcto y el estado sería «recibido», no «facturado».')

    reparlin = list(dbf.Tabla(ruta('reparlin.dbf')).leer(campos=CAMPOS_REPARLIN))
    repartos = {(clave(r.get('IDOFICINA')), clave(r.get('IDREPARTO'))): r
                for r in list(dbf.Tabla(ruta('repartos.dbf')).leer(campos=CAMPOS_REPARTOS))}
    print(f'\nLeídas {len(reparlin)} líneas de reparto y {len(repartos)} repartos.')

    # TODAS las líneas con esa clave, no solo la que gana: es lo que hay que ver.
    candidatas = [l for l in reparlin if _par(l) == par] if par else []
    print(f'\nLÍNEAS DE REPARTO CON ESA CLAVE: {len(candidatas)}')
    if not candidatas:
        print('   NINGUNA. Aquí está el fallo: el pedido está en un reparto en GeminisWin')
        print('   pero su línea no trae el mismo (IDOFIVTA, IDVENTA) que el pedido.')
        print('   Para verlo, busca la línea a mano en reparlin.dbf y compara esos dos campos.')
    for linea in candidatas:
        est = entero(linea.get('ESTADO'))
        cab = repartos.get((clave(linea.get('IDOFICINA')), clave(linea.get('IDREPARTO'))))
        print(f'   reparto {linea.get("IDOFICINA")!r}/{linea.get("IDREPARTO")!r}'
              f'  ESTADO={est!r} ({NOMBRE_ESTADO.get(est, "CÓDIGO QUE NO CONOCEMOS")})'
              f'  fecha={cab.get("FECHA") if cab else "(sin cabecera)"!r}'
              f'  ULTMOD={linea.get("ULTMOD")!r} → {_ultmod(linea)}')
        if est not in NOMBRE_ESTADO:
            print('      ↑ ESTE es el problema: un código que no conocemos no se publica,')
            print('        así que en la tabla se queda el estado anterior. Habría que añadirlo')
            print('        a estados.py (REPARTO_* / REPARTO_ABIERTO).')
        if cab is None:
            print('      ↑ sin cabecera en repartos.dbf: se publicaría sin fecha de reparto.')

    gana = lineas_por_venta(reparlin).get(par) if par else None
    print('\nLA LÍNEA QUE GANA (la de ULTMOD mayor)')
    if gana is None:
        print('   ninguna.')
    else:
        est = entero(gana.get('ESTADO'))
        print(f'   reparto {gana.get("IDREPARTO")!r}  ESTADO={est!r} '
              f'({NOMBRE_ESTADO.get(est, "CÓDIGO QUE NO CONOCEMOS")})  ULTMOD={gana.get("ULTMOD")!r}')
        if len(candidatas) > 1 and est not in ABIERTO:
            print('   ↑ OJO: hay varias líneas y gana una que NO está abierta. Si la del reparto')
            print('     de hoy viene con ULTMOD vacío, pierde contra una vieja — y entonces el')
            print('     cruce elige mal. Mira los ULTMOD de arriba.')

    cab = repartos.get((clave(gana.get('IDOFICINA')), clave(gana.get('IDREPARTO')))) if gana else None
    estado, fecha = estado_del_pedido(pedido, gana, cab)
    print('\nLO QUE SE PUBLICARÍA')
    print(f'   estado = {estado!r}   fecha_reparto = {fecha!r}')
    if estado is None:
        print('   None = no se publica, y en Supabase se queda el estado ANTERIOR.')
        print('   Eso explica un «facturado» viejo que no se mueve.')
    print()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
