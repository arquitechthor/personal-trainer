"""Genera el estudio de las certificaciones siguientes al AIF-C01 en la fase "constancia" de data/plan.json.

Orden (ORDEN; con --escribir también ordena los hitos de plan.json): SAP-C03 (AWS Trainer) → CCAO-F → CCDV-F →
CCAR-F (AI Trainer) → DVA-C03 → CLF-C02 (AWS Trainer). Desde DESDE, tres sesiones de MINUTOS_SESION por semana (DIAS_ESTUDIO), con "bloque" = código de
la certificación. Tras la última sesión de cada una viene un margen (MARGEN_SEMANAS, con una tarea de "ponte al
día" en sus días de estudio), luego el examen en el siguiente día de estudio, y la siguiente certificación empieza
en el día de estudio después del examen. Las fechas de examen van a los hitos de plan.json. Cada certificación tiene, en este orden:
  1. Lo nuevo: las fichas de su ruta de AI Trainer que no salen en las anteriores (orden temático), o los
     servicios de AWS Trainer de la certificación aún no vistos (agrupados por categoría de AWS).
  2. Repaso de lo ya visto para certificaciones anteriores que también entra en esta (agrupado en una tarea
     por sesión, con la lista de nombres).
  3. Práctica por dominio (AI Trainer) y sesiones de simulacro o práctica tipo examen que caben en 2 h.
También escribe la semana de la fase (SEMANA): de lunes a viernes una lección de inglés y una de italiano, el
entrenamiento los lunes y jueves; fines de semana libres siempre (decisión del usuario, 2026-12-26).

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

DESDE = date(2027, 2, 23)        # el día siguiente al examen AIF-C01 (lunes 22 de febrero)
DIAS_ESTUDIO = (2, 3, 5)         # ISO: martes, miércoles y viernes (lunes y jueves son de gimnasio; fin de semana libre)
MINUTOS_SESION = 120
LIBRES = {}                      # fecha ISO → motivo, si hay días sin estudio en ese periodo
MARGEN_SEMANAS = {'SAP-C03': 2}  # semanas de margen antes de cada examen; 1 si no está aquí
LECCION_MIN = 15
SEMANA = {str(d): [{'tipo': 'leccion', 'trainer': 'english', 'minutos': LECCION_MIN},
                   {'tipo': 'leccion', 'trainer': 'italian', 'minutos': LECCION_MIN}]
          + ([{'tipo': 'gym', 'texto': 'Entrenamiento', 'minutos': 30}] if d in (1, 4) else [])
          for d in range(1, 6)}
LIBRES_SEMANA = {'6': 'Fin de semana', '7': 'Fin de semana'}
# Decisión del usuario, 2026-12-29: tras el AIF-C01, primero SAP-C03 y luego las tres de Claude.
ORDEN = ['SAP-C03', 'CCAO-F', 'CCDV-F', 'CCAR-F', 'DVA-C03', 'CLF-C02']
ORDEN_AI = [c for c in ORDEN if c.startswith('CC')]   # las de Claude, con AI Trainer
ORDEN_AWS = [c for c in ORDEN if c not in ORDEN_AI]   # las de AWS, con AWS Trainer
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
    return sorted(salida, key=lambda c: ORDEN.index(c[0]))


def dias_estudio():
    d = DESDE
    while True:
        if d.isoweekday() in DIAS_ESTUDIO and d.isoformat() not in LIBRES:
            yield d
        d += timedelta(days=1)


def examenes():
    """código → (nombre, minutos) del examen."""
    out = {}
    for c in leer(KOPI / 'ai-trainer' / 'data' / 'certificaciones.json')['certificaciones']:
        out[c['codigo']] = (c['nombre'], c['examen']['minutos'])
    w = leer(KOPI / 'aws-trainer' / 'data' / 'certificaciones.json')
    for c in (w['certificaciones'] if isinstance(w, dict) else w):
        out[c['codigo']] = (c['nombre'], c['examen']['minutos'])
    return out


def repartir():
    """([(fecha, cert, [tareas])], {cert: fecha del examen}). Las sesiones de estudio suman MINUTOS_SESION."""
    fechas = dias_estudio()
    sesiones = []
    fechas_examen = {}
    exs = examenes()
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
        ultima = sesiones[-1][0]
        fin_margen = ultima + timedelta(weeks=MARGEN_SEMANAS.get(codigo, 1))
        while True:
            d = next(fechas)
            if d > fin_margen:
                break
            sesiones.append((d, codigo, [{'tipo': 'manual', 'trainer': 'ai' if codigo in ORDEN_AI else 'aws',
                                          'texto': f'Margen antes del examen {codigo}: ponte al día o repasa lo que dudes',
                                          'detalle': 'Holgura del plan: si vas al día, un repaso libre o descanso.',
                                          'url': url, 'minutos': MINUTOS_SESION, 'margen': True}]))
        nombre, minutos = exs[codigo]
        sesiones.append((d, codigo, [{'tipo': 'manual', 'trainer': 'plan', 'texto': f'Examen {nombre} ({codigo})',
                                      'minutos': minutos, 'examen': True}]))
        fechas_examen[codigo] = d
    return sesiones, fechas_examen


def main():
    sesiones, fechas_examen = repartir()
    plan = leer(PLAN)
    fase = next(f for f in plan['fases'] if f['id'] == 'constancia')
    fase['semana'] = SEMANA
    ultima = {}
    for d, cert, tareas in sesiones:
        if tareas[0].get('examen') or tareas[0].get('margen'):
            continue
        assert sum(t['minutos'] for t in tareas) == MINUTOS_SESION, (d, cert)
        ultima.setdefault(cert, [d, d])[1] = d
    for cert, (a, b) in ultima.items():
        n = sum(1 for _, c, t in sesiones if c == cert and not (t[0].get('examen') or t[0].get('margen')))
        print(f'{cert}: {n} sesiones, del {a.isoformat()} al {b.isoformat()}; examen el {fechas_examen[cert].isoformat()}')
    print(f'Último examen el {sesiones[-1][0].isoformat()}')
    if '--escribir' in sys.argv:
        fase.pop('progresion', None)
        fase['libresSemana'] = LIBRES_SEMANA
        fase['objetivo'] = ('Tres sesiones de dos horas por semana (martes, miércoles y viernes) para las siguientes '
                            'certificaciones, en el orden de los hitos: SAP-C03 con AWS Trainer, CCAO-F, CCDV-F y CCAR-F con AI '
                            'Trainer, y DVA-C03 y CLF-C02 con AWS Trainer; cada sesión dice qué fichas o servicios tocan. Tras cada una, '
                            'una semana de margen (dos antes de SAP-C03) y el examen. De lunes a viernes, una lección de '
                            'inglés y una de italiano; entrenamiento los lunes y jueves. Fines de semana libres.')
        for h in plan['hitos']:
            if h['codigo'] in fechas_examen:
                h['fecha'] = fechas_examen[h['codigo']].isoformat()
        plan['hitos'].sort(key=lambda h: ORDEN.index(h['codigo']) if h['codigo'] in ORDEN else -1)  # AIF-C01, primero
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
