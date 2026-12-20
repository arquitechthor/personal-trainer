"""Genera el estudio de las certificaciones siguientes al AIF-C01 en la fase "constancia" de data/plan.json.

Orden (el de los hitos de plan.json): CCAO-F → CCDV-F → CCAR-F (AI Trainer) → DVA-C03 → CLF-C02 → SAP-C03
(AWS Trainer). Desde DESDE, tres sesiones de MINUTOS_SESION por semana (DIAS_ESTUDIO), con "bloque" = código de
la certificación. Cada certificación tiene, en este orden:
  1. Lo nuevo: las fichas de su ruta de AI Trainer que no salen en las anteriores (orden temático), o los
     servicios de AWS Trainer de la certificación aún no vistos (agrupados por categoría de AWS).
  2. Repaso de lo ya visto para certificaciones anteriores que también entra en esta (agrupado en una tarea
     por sesión, con la lista de nombres).
  3. Práctica por dominio (AI Trainer) y sesiones de simulacro o práctica tipo examen que caben en 2 h.
No pone fechas de examen (el usuario las decide); los hitos de la cabecera siguen "Sin fecha".
Los días de estudio llevan además los idiomas del día; el resto de días usan la semana de la fase.

Uso:  python scripts/plan_certs.py            (enseña el reparto y la última sesión de cada certificación)
      python scripts/plan_certs.py --escribir (reescribe "dias" de la fase constancia)
Necesita ../ai-trainer y ../aws-trainer al lado.
"""
import json
import sys
from datetime import date, timedelta
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
KOPI = RAIZ.parent
PLAN = RAIZ / 'data' / 'plan.json'

DESDE = date(2027, 1, 12)        # el día siguiente al examen AIF-C01
DIAS_ESTUDIO = (2, 4, 6)         # ISO: martes, jueves, sábado (lunes, miércoles y viernes son de gimnasio)
MINUTOS_SESION = 120
LIBRES = {}                      # fecha ISO → motivo, si hay días sin estudio en ese periodo
ORDEN_AI = ['CCAO-F', 'CCDV-F', 'CCAR-F']
ORDEN_AWS = ['DVA-C03', 'CLF-C02', 'SAP-C03']
# Minutos por paso: ficha nueva, ficha ya vista (repaso); servicio nuevo y ya visto, según el nivel del examen.
MIN_FICHA, MIN_FICHA_REPASO = 25, 10
MIN_SERVICIO = {'DVA-C03': 20, 'CLF-C02': 10, 'SAP-C03': 25}
MIN_SERVICIO_REPASO = {'DVA-C03': 5, 'CLF-C02': 3, 'SAP-C03': 8}
MIN_PRACTICA_DOMINIO = 20


def leer(ruta):
    return json.loads(Path(ruta).read_text(encoding='utf-8'))


def repaso(cert, nombres, minutos, url):
    return {'tipo': 'manual', 'trainer': 'ai' if cert in ORDEN_AI else 'aws',
            'texto': f'Repaso para {cert}: {len(nombres)} ' + ('fichas ya vistas' if cert in ORDEN_AI else 'servicios ya vistos'),
            'detalle': ', '.join(nombres), 'url': url, 'minutos': minutos, 'repaso': True}


def certificaciones():
    """[(codigo, [paso…])] en orden. Un paso: tarea con minutos; los de repaso llevan 'nombre' y 'repaso'."""
    ai_certs = {c['codigo']: c for c in leer(KOPI / 'ai-trainer' / 'data' / 'certificaciones.json')['certificaciones']}
    nodos = {n['id']: n for n in leer(KOPI / 'ai-trainer' / 'data' / 'nodos.json')}
    orden = leer(KOPI / 'ai-trainer' / 'data' / 'rutas.json')['orden']
    aws_certs = leer(KOPI / 'aws-trainer' / 'data' / 'certificaciones.json')
    aws_certs = {c['codigo']: c for c in (aws_certs['certificaciones'] if isinstance(aws_certs, dict) else aws_certs)}
    svs = leer(KOPI / 'aws-trainer' / 'data' / 'servicios.json')
    svs = svs if isinstance(svs, list) else svs['servicios']
    cats = leer(KOPI / 'aws-trainer' / 'data' / 'categorias.json')
    cats = [c['id'] for c in (cats if isinstance(cats, list) else cats['categorias'])]

    vistas = {t for d in ai_certs['AIF-C01']['dominios'] for t in d['temas']}
    vistos = {s['id'] for s in svs if 'AIF-C01' in s.get('certificaciones', [])}
    salida = []
    for codigo in ORDEN_AI:
        c = ai_certs[codigo]
        temas = {t for d in c['dominios'] for t in d['temas']}
        ruta = [t for t in orden if t in temas]
        nuevos = [t for t in ruta if t not in vistas]
        pasos = [{'tipo': 'ai-ficha', 'id': t, 'ruta': codigo, 'minutos': MIN_FICHA} for t in nuevos]
        pasos += [{'repaso': True, 'nombre': nodos[t].get('nombreEs') or nodos[t]['nombre'], 'minutos': MIN_FICHA_REPASO}
                  for t in ruta if t in vistas]
        pasos += [{'tipo': 'ai-practica', 'cert': codigo, 'dominio': i, 'texto': f'Práctica {codigo}, dominio {i}: {d["nombre"]}',
                   'minutos': MIN_PRACTICA_DOMINIO} for i, d in enumerate(c['dominios'], 1)]
        examen = {'tipo': 'ai-practica', 'cert': codigo, 'texto': f'Práctica tipo examen {codigo}',
                  'detalle': f'Todas las preguntas de {codigo} mezcladas, a ritmo de examen', 'minutos': 60}
        fallos = {'tipo': 'manual', 'trainer': 'ai', 'texto': f'Repasa lo que fallaste en la práctica {codigo}',
                  'url': f'../ai-trainer/ruta.html?r={codigo}', 'minutos': 30}
        flojo = {'tipo': 'ai-practica', 'cert': codigo, 'texto': f'Practica tu dominio más flojo de {codigo}', 'minutos': 30}
        pasos += [{'sesion': [examen, fallos, flojo]}, {'sesion': [dict(examen), dict(fallos), dict(flojo)]}]
        salida.append((codigo, pasos, f'../ai-trainer/ruta.html?r={codigo}'))
        vistas |= temas
    for codigo in ORDEN_AWS:
        de_cert = [s for s in svs if codigo in s.get('certificaciones', []) and s.get('estado') == 'publicado']
        de_cert.sort(key=lambda s: (cats.index(s['categoria']) if s.get('categoria') in cats else 99, s['nombre']))
        url = f'../aws-trainer/index.html?cert={codigo}#catalogo'
        pasos = [{'tipo': 'aws-servicio', 'id': s['id'], 'ruta': codigo, 'minutos': MIN_SERVICIO[codigo]}
                 for s in de_cert if s['id'] not in vistos]
        pasos += [{'repaso': True, 'nombre': s['nombre'], 'minutos': MIN_SERVICIO_REPASO[codigo]}
                  for s in de_cert if s['id'] in vistos]
        medio = {'tipo': 'aws-simulacro', 'cert': codigo, 'longitud': 'medio',
                 'minutos': aws_certs[codigo]['examen']['minutos'] // 2}
        fallos = {'tipo': 'manual', 'trainer': 'aws', 'texto': f'Repasa los fallos del simulacro {codigo}',
                  'url': f'../aws-trainer/simulacro.html?repaso=1&cert={codigo}', 'minutos': 30}
        n_sim = 4 if codigo == 'SAP-C03' else 3
        for k in range(n_sim):
            s = [dict(medio), dict(fallos)]
            if codigo == 'SAP-C03' and k >= 2:
                s[0] = {**s[0], 'texto': f'Simulacro {codigo} medio, solo preguntas difíciles', 'dificiles': True}
            resto = MINUTOS_SESION - sum(x['minutos'] for x in s)
            if resto >= 10:
                s.append({'tipo': 'manual', 'trainer': 'aws', 'texto': f'Repaso libre de {codigo}: los servicios que dudes',
                          'url': url, 'minutos': resto})
            pasos.append({'sesion': s})
        salida.append((codigo, pasos, url))
        vistos |= {s['id'] for s in de_cert}
    return salida


def dias_estudio():
    d = DESDE
    while True:
        if d.isoweekday() in DIAS_ESTUDIO and d.isoformat() not in LIBRES:
            yield d
        d += timedelta(days=1)


def repartir():
    """[(fecha, cert, [tareas])] con exactamente MINUTOS_SESION por sesión."""
    fechas = dias_estudio()
    sesiones = []
    for codigo, pasos, url in certificaciones():
        actual, rep = [], []

        def cerrar():
            nonlocal actual, rep
            if rep:
                actual.append(repaso(codigo, [r['nombre'] for r in rep], sum(r['minutos'] for r in rep), url))
            usados = sum(x['minutos'] for x in actual)
            if usados < MINUTOS_SESION and actual and MINUTOS_SESION - usados < 10:
                actual[-1] = {**actual[-1], 'minutos': actual[-1]['minutos'] + MINUTOS_SESION - usados}
            elif usados < MINUTOS_SESION and actual:
                falta = MINUTOS_SESION - usados
                actual.append({'tipo': 'manual', 'trainer': 'ai' if codigo in ORDEN_AI else 'aws',
                               'texto': f'Repaso libre de {codigo}', 'url': url, 'minutos': falta})
            if actual:
                sesiones.append((next(fechas), codigo, actual))
            actual, rep = [], []

        for p in pasos:
            if 'sesion' in p:
                cerrar()
                sesiones.append((next(fechas), codigo, p['sesion']))
                continue
            usados = sum(x['minutos'] for x in actual) + sum(r['minutos'] for r in rep)
            if usados + p['minutos'] > MINUTOS_SESION:
                cerrar()
            (rep if p.get('repaso') else actual).append(p)
        cerrar()
    return sesiones


def main():
    sesiones = repartir()
    plan = leer(PLAN)
    fase = next(f for f in plan['fases'] if f['id'] == 'constancia')
    ultima = {}
    for d, cert, tareas in sesiones:
        assert sum(t['minutos'] for t in tareas) == MINUTOS_SESION, (d, cert)
        ultima.setdefault(cert, [d, d])[1] = d
    for cert, (a, b) in ultima.items():
        n = sum(1 for _, c, _ in sesiones if c == cert)
        print(f'{cert}: {n} sesiones, del {a.isoformat()} al {b.isoformat()}')
    print(f'Total: {len(sesiones)} sesiones de {MINUTOS_SESION} min; última el {sesiones[-1][0].isoformat()}')
    if '--escribir' in sys.argv:
        dias = {}
        for d, cert, tareas in sesiones:
            extra = [t for t in fase['semana'].get(str(d.isoweekday()), []) if t['tipo'] != 'ai-ruta']
            limpias = [{k: v for k, v in t.items() if k not in ('ruta',) or t['tipo'] in ('ai-ficha', 'aws-servicio')} for t in tareas]
            dias[d.isoformat()] = [{**t, 'bloque': cert} for t in limpias] + extra
        fase['dias'] = dias
        PLAN.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
        print('data/plan.json actualizado')


if __name__ == '__main__':
    main()
