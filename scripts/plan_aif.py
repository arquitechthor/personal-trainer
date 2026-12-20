"""Genera el calendario de estudio del AIF-C01 en data/plan.json (fases "aif-ruta" y "aif-simulacros").

Lee la ruta guiada AIF-C01 de AI Trainer (../ai-trainer/data/rutas.json: fichas en orden temático y, tras
cada una, los servicios de AWS Trainer de "aws") y la reparte por fechas: cada día de estudio tiene
exactamente MINUTOS_DIA de AIF-C01 (bloque "aif"), en orden y sin partir un paso. Al cerrar las fichas de un
dominio se añade su práctica; si sobra tiempo en un día, se completa con el repaso de fallos (o, si sobran
90 min o más, con un simulacro completo). Después vienen
los días de simulacros. Los días de LIBRES no tienen nada. Fuera del bloque AIF-C01 se añaden los idiomas, el
entrenamiento de lunes y jueves (también el día del examen) y la movilidad del domingo, que no cuentan en las
dos horas.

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
EXAMEN = date(2027, 1, 11)
MINUTOS_DIA = 120
LIBRES = {
    '2026-12-24': 'Nochebuena',
    '2026-12-25': 'Navidad',
    '2026-12-30': 'Día libre',
    '2026-12-31': 'Nochevieja',
    '2027-01-01': 'Año Nuevo',
}
# Minutos por paso: una ficha de AI Trainer (leer + evaluación) y una guía de AWS Trainer (leer + preguntas).
MIN_FICHA = 25
MIN_SERVICIO = 15
MIN_SERVICIO_CLAVE = 30  # servicios clave del examen, con guías más largas
CLAVE = {'bedrock', 'sagemaker-ai'}
MIN_PRACTICA_DOMINIO = 20
# Entrenamiento de Gym Trainer del 21 de diciembre al día del examen (incluido): lunes y jueves, media hora,
# salvo los días libres (decisión del usuario, 2026-12-20). Fuera de las dos horas de estudio.
ENTRENO_DIAS = (1, 4)  # ISO: 1 = lunes, 4 = jueves
ENTRENO_MIN = 30
def entreno(d):
    return {'tipo': 'gym', 'texto': 'Entrenamiento', 'minutos': ENTRENO_MIN} if d.isoweekday() in ENTRENO_DIAS else None
# Días finales (desde el último): simulacros y repaso, 120 min cada uno.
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
    """Idiomas y gimnasio de un día de estudio (fuera de las dos horas)."""
    idiomas = 10 if simulacros else 15
    t = [{'tipo': 'leccion', 'trainer': 'english', 'minutos': idiomas},
         {'tipo': 'leccion', 'trainer': 'italian', 'minutos': idiomas}]
    dia = d.isoweekday()
    if entreno(d):
        t.append(entreno(d))
    elif dia == 7:
        t.append({'tipo': 'gym', 'texto': 'Movilidad y estiramientos', 'minutos': 20})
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
        if resto >= 90:  # día casi vacío (el último de la ruta): primer simulacro completo
            aif.append({'tipo': 'aws-simulacro', 'cert': 'AIF-C01', 'longitud': 'completo', 'minutos': 90})
            resto -= 90
        if resto >= 10:
            aif.append(repaso(resto))
        elif resto:
            aif[-1] = {**aif[-1], 'minutos': aif[-1]['minutos'] + resto}
        dias[d.isoformat()] = [{**x, 'bloque': 'aif'} for x in aif] + constancia(d, False)
    for d, aif in zip(dias_fin, FINALES):
        assert sum(x['minutos'] for x in aif) == MINUTOS_DIA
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
            'objetivo': (f'Dos horas diarias de AIF-C01: las {sum(p["tipo"] == "ai-ficha" for p in pasos)} fichas de la ruta de '
                         f'AI Trainer en orden y, tras cada una, las guías de AWS Trainer de sus servicios '
                         f'({sum(p["tipo"] == "aws-servicio" for p in pasos)}), con una práctica al cerrar cada dominio. '
                         'Inglés, italiano y gimnasio aparte. Libres: 24, 25, 30 y 31 de diciembre y 1 de enero.'),
            'libres': {k: v for k, v in LIBRES.items() if k <= fin_ruta.isoformat()},
            'semana': {},
            'dias': {k: v for k, v in sorted(dias.items()) if k <= fin_ruta.isoformat()},
        },
        {
            'id': 'aif-simulacros',
            'nombre': 'Simulacros AIF-C01',
            'desde': dias_fin[0].isoformat(),
            'hasta': (EXAMEN - timedelta(days=1)).isoformat(),
            'objetivo': 'Dos simulacros completos y uno medio, repaso de los fallos y del dominio más flojo. La víspera, solo repaso ligero.',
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
    print(f'{len(pasos)} pasos en {len(dias_ruta)} días de ruta + {len(FINALES)} de simulacros; libres: {", ".join(LIBRES)}')
    if '--escribir' in sys.argv:
        plan = leer(PLAN)
        resto = [f for f in plan['fases'] if f['id'] not in ('sprint', 'simulacros', 'aif-ruta', 'aif-simulacros')]
        # Día del examen: sus tareas ("*") y, si toca, el entrenamiento.
        for f in resto:
            if f['id'] == 'examen':
                base = [t for t in f['semana']['*']]
                f.pop('dias', None)
                if entreno(EXAMEN):
                    f['dias'] = {EXAMEN.isoformat(): base + [entreno(EXAMEN)]}
        plan['fases'] = fases + resto
        PLAN.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
        print('data/plan.json actualizado')


if __name__ == '__main__':
    main()
