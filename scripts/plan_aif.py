"""Genera el calendario de estudio del AIF-C01 en data/plan.json (fases "aif-ruta" y "aif-simulacros").

Lee la ruta guiada AIF-C01 de AI Trainer (../ai-trainer/data/rutas.json: fichas en orden temático y, tras
cada una, los servicios de AWS Trainer de "aws") y la reparte por fechas: cada día de estudio tiene
exactamente MINUTOS_DIA de AIF-C01 (bloque "aif"), en orden y sin partir un paso. Al cerrar las fichas de un
dominio se añade su práctica; si sobra tiempo en un día, se completa con el repaso de fallos (o, si sobran
45 min o más, antes con un simulacro medio). Después vienen los días de simulacros (MINUTOS_FINAL). Los días de
LIBRES (diciembre, Año Nuevo y los fines de semana) no tienen nada. Fuera del bloque AIF-C01 se añaden los
idiomas y el entrenamiento de lunes y jueves (también el día del examen), que no cuentan en el bloque.

Uso:  python scripts/plan_aif.py            (comprueba y enseña el reparto)
      python scripts/plan_aif.py --escribir (además reescribe esas dos fases en data/plan.json)
Necesita ../ai-trainer y ../aws-trainer al lado (como en kopi/).
"""
import json
import sys
from datetime import date, timedelta
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
KOPI = RAIZ.parent
PLAN = RAIZ / 'data' / 'plan.json'

INICIO = date(2026, 12, 21)
EXAMEN = date(2027, 2, 22)  # lunes (decisión del usuario, 2026-12-26: antes era el 11 de enero)
MINUTOS_DIA = 60            # días de ruta: la ruta cabe de sobra en una hora entre semana
MINUTOS_FINAL = 120         # días de simulacros
# Libres (decisión del usuario, 2026-12-26): todo diciembre, todos los fines de semana y Año Nuevo.
FESTIVOS = {'2027-01-01': 'Año Nuevo'}


def libres():
    out, d = {}, INICIO
    while d < EXAMEN:
        k = d.isoformat()
        if d.month == 12:
            out[k] = 'Diciembre libre'
        elif k in FESTIVOS:
            out[k] = FESTIVOS[k]
        elif d.isoweekday() >= 6:
            out[k] = 'Fin de semana'
        d += timedelta(days=1)
    return out


LIBRES = libres()
# Minutos por paso: una ficha de AI Trainer (leer + evaluación) y una guía de AWS Trainer (leer + preguntas).
MIN_FICHA = 25
MIN_SERVICIO = 15
MIN_SERVICIO_CLAVE = 30  # servicios clave del examen, con guías más largas
CLAVE = {'bedrock', 'sagemaker-ai'}
MIN_PRACTICA_DOMINIO = 20
# Entrenamiento de Gym Trainer hasta el día del examen (incluido): lunes y jueves, media hora, salvo los días
# libres (decisión del usuario, 2026-12-20). Fuera del bloque de estudio.
ENTRENO_DIAS = (1, 4)  # ISO: 1 = lunes, 4 = jueves
ENTRENO_MIN = 30
def entreno(d):
    return {'tipo': 'gym', 'texto': 'Entrenamiento', 'minutos': ENTRENO_MIN} if d.isoweekday() in ENTRENO_DIAS else None
# Días finales (desde el último, el viernes antes del examen): simulacros y repaso, MINUTOS_FINAL cada uno.
FINALES = [
    [  # víspera: nada pesado
        {'tipo': 'aws-simulacro', 'cert': 'AIF-C01', 'longitud': 'medio', 'minutos': 45},
        {'tipo': 'manual', 'trainer': 'aws', 'texto': 'Repasa los fallos del simulacro', 'url': '../aws-trainer/simulacro.html?repaso=1&cert=AIF-C01', 'minutos': 30},
        {'tipo': 'manual', 'trainer': 'aws', 'texto': 'Repaso final: las 24 fichas en una página', 'detalle': 'Conceptos › AIF-C01 de AWS Trainer: lee la frase de cada ficha y vuelve a las que dudes', 'url': '../aws-trainer/conceptos-aif-c01.html', 'minutos': 45},
    ],
    [
        {'tipo': 'aws-simulacro', 'cert': 'AIF-C01', 'longitud': 'completo', 'minutos': 90},
        {'tipo': 'ai-practica', 'cert': 'AIF-C01', 'texto': 'Practica tu dominio más flojo', 'detalle': 'El de peor resultado en el simulacro', 'minutos': 30},
    ],
    [
        {'tipo': 'aws-simulacro', 'cert': 'AIF-C01', 'longitud': 'completo', 'minutos': 90},
        {'tipo': 'manual', 'trainer': 'aws', 'texto': 'Repasa los fallos del simulacro', 'url': '../aws-trainer/simulacro.html?repaso=1&cert=AIF-C01', 'minutos': 30},
    ],
]
FINALES.reverse()  # en orden de fechas


def leer(ruta):
    return json.loads(Path(ruta).read_text(encoding='utf-8'))


def pasos_ruta():
    rutas = leer(KOPI / 'ai-trainer' / 'data' / 'rutas.json')
    certs = leer(KOPI / 'ai-trainer' / 'data' / 'certificaciones.json')
    nodos = {n['id']: n for n in leer(KOPI / 'ai-trainer' / 'data' / 'nodos.json')}
    svs = leer(KOPI / 'aws-trainer' / 'data' / 'servicios.json')
    svs = {s['id']: s for s in (svs if isinstance(svs, list) else svs['servicios'])}
    cert = next(c for c in certs['certificaciones'] if c['codigo'] == 'AIF-C01')
    ruta = next(r for r in rutas['rutas'] if r['id'] == 'AIF-C01')
    temas = {t for d in cert['dominios'] for t in d['temas']}
    orden = [t for t in rutas['orden'] if t in temas]
    # Un dominio se cierra tras la última de sus fichas en el orden de la ruta (y sus servicios).
    cierre = {}
    for i, d in enumerate(cert['dominios'], 1):
        cierre.setdefault(max(orden.index(t) for t in d['temas']), []).append((i, d['nombre']))
    pasos = []
    for k, t in enumerate(orden):
        n = nodos[t]
        if n.get('estado') != 'publicado':
            sys.exit(f'La ficha {t} de la ruta AIF-C01 no está publicada en AI Trainer')
        pasos.append({'tipo': 'ai-ficha', 'id': t, 'minutos': MIN_FICHA})
        for s in ruta.get('aws', {}).get(t, []):
            if s not in svs:
                sys.exit(f'El servicio {s} no existe en AWS Trainer')
            pasos.append({'tipo': 'aws-servicio', 'id': s, 'minutos': MIN_SERVICIO_CLAVE if s in CLAVE else MIN_SERVICIO})
        for i, nombre in cierre.get(k, []):
            pasos.append({'tipo': 'ai-practica', 'cert': 'AIF-C01', 'dominio': i,
                          'texto': f'Práctica del dominio {i}: {nombre}', 'minutos': MIN_PRACTICA_DOMINIO})
    return pasos


def constancia(d, simulacros):
    """Idiomas y gimnasio de un día de estudio (fuera del bloque AIF-C01). Los fines de semana son libres."""
    idiomas = 10 if simulacros else 15
    t = [{'tipo': 'leccion', 'trainer': 'english', 'minutos': idiomas},
         {'tipo': 'leccion', 'trainer': 'italian', 'minutos': idiomas}]
    if entreno(d):
        t.append(entreno(d))
    return t


def repaso(minutos):
    return {'tipo': 'manual', 'trainer': 'aws', 'texto': 'Repasa tus fallos de AIF-C01',
            'detalle': 'Las preguntas que fallaste en AWS Trainer', 'url': '../aws-trainer/simulacro.html?repaso=1&cert=AIF-C01',
            'minutos': minutos}


def generar():
    pasos = pasos_ruta()
    estudio = []
    d = INICIO
    while d < EXAMEN:
        if d.isoformat() not in LIBRES:
            estudio.append(d)
        d += timedelta(days=1)
    dias_ruta = estudio[:-len(FINALES)]
    dias_fin = estudio[-len(FINALES):]
    reparto = [[] for _ in dias_ruta]
    k = 0
    for p in pasos:
        while k < len(reparto) and sum(x['minutos'] for x in reparto[k]) + p['minutos'] > MINUTOS_DIA:
            k += 1
        if k == len(reparto):
            sys.exit(f'No cabe la ruta en {len(dias_ruta)} días de {MINUTOS_DIA} min: sube MINUTOS_DIA o baja los minutos por paso')
        reparto[k].append(p)
    dias = {}
    for d, aif in zip(dias_ruta, reparto):
        resto = MINUTOS_DIA - sum(x['minutos'] for x in aif)
        if resto >= 45:  # día casi vacío (al acabar la ruta): simulacro medio
            aif.append({'tipo': 'aws-simulacro', 'cert': 'AIF-C01', 'longitud': 'medio', 'minutos': 45})
            resto -= 45
        if resto >= 10:
            aif.append(repaso(resto))
        elif resto:
            aif[-1] = {**aif[-1], 'minutos': aif[-1]['minutos'] + resto}
        dias[d.isoformat()] = [{**x, 'bloque': 'aif'} for x in aif] + constancia(d, False)
    for d, aif in zip(dias_fin, FINALES):
        assert sum(x['minutos'] for x in aif) == MINUTOS_FINAL
        dias[d.isoformat()] = [{**x, 'bloque': 'aif'} for x in aif] + constancia(d, True)
    for f in LIBRES:
        dias[f] = []
    fin_ruta = dias_ruta[-1]
    fases = [
        {
            'id': 'aif-ruta',
            'nombre': 'Ruta AIF-C01',
            'desde': INICIO.isoformat(),
            'hasta': fin_ruta.isoformat(),
            'objetivo': (f'Una hora de AIF-C01 cada día entre semana: las {sum(p["tipo"] == "ai-ficha" for p in pasos)} fichas de la ruta de '
                         f'AI Trainer en orden y, tras cada una, las guías de AWS Trainer de sus servicios '
                         f'({sum(p["tipo"] == "aws-servicio" for p in pasos)}), con una práctica al cerrar cada dominio. '
                         'Inglés, italiano y gimnasio aparte. Libres: diciembre, el 1 de enero y los fines de semana.'),
            'libres': {k: v for k, v in LIBRES.items() if k <= fin_ruta.isoformat()},
            'semana': {},
            'dias': {k: v for k, v in sorted(dias.items()) if k <= fin_ruta.isoformat()},
        },
        {
            'id': 'aif-simulacros',
            'nombre': 'Simulacros AIF-C01',
            'desde': dias_fin[0].isoformat(),
            'hasta': (EXAMEN - timedelta(days=1)).isoformat(),  # incluye el fin de semana libre
            'objetivo': ('Los tres últimos días entre semana, dos horas: dos simulacros completos y uno medio, repaso de los '
                         'fallos y del dominio más flojo. El viernes, solo repaso ligero; el fin de semana antes del examen es libre.'),
            'libres': {k: v for k, v in LIBRES.items() if k >= dias_fin[0].isoformat()},
            'semana': {},
            'dias': {k: v for k, v in sorted(dias.items()) if k >= dias_fin[0].isoformat()},
        },
    ]
    return fases, pasos, dias_ruta, reparto


def main():
    fases, pasos, dias_ruta, reparto = generar()
    for d, aif in zip(dias_ruta, reparto):
        print(d.isoformat(), sum(x['minutos'] for x in aif), 'min ·', ', '.join(x.get('id') or x.get('texto', '')[:28] for x in aif))
    print(f'{len(pasos)} pasos en {len(dias_ruta)} días de ruta + {len(FINALES)} de simulacros; {len(LIBRES)} días libres')
    if '--escribir' in sys.argv:
        plan = leer(PLAN)
        resto = [f for f in plan['fases'] if f['id'] not in ('sprint', 'simulacros', 'aif-ruta', 'aif-simulacros')]
        # Día del examen: sus tareas ("*"), los idiomas y, si toca, el entrenamiento.
        for f in resto:
            if f['id'] == 'examen':
                base = [t for t in f['semana']['*']]
                f.pop('dias', None)
                f['dias'] = {EXAMEN.isoformat(): base + constancia(EXAMEN, True)}
        plan['fases'] = fases + resto
        PLAN.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
        print('data/plan.json actualizado')


if __name__ == '__main__':
    main()
