/**
 * Personal Trainer: el plan del día y de la semana (index.html).
 * data/plan.json define fases con fechas; cada fase tiene una "semana" (tareas por día ISO 1 = lunes … 7 =
 * domingo, o "*" para todos) y, si hace falta, "dias" con fechas concretas que la sustituyen. Una fase con
 * "progresion" multiplica los minutos por 1 + incremento × (nivel − 1), con nivel = 1 + semanas / cadaSemanas.
 *
 * Tipos de tarea y cómo se sabe que está hecha (lo lee de la cuenta Kopi de cada web, solo lectura):
 *   ai-ruta       siguiente ficha de una ruta de AI Trainer (data/rutas.json allí); hecha si ese día se marcó
 *                 como leída una ficha de la ruta (spider.leidas guarda la fecha).
 *   ai-practica   práctica por certificación en AI Trainer; se marca a mano.
 *   aws-simulacro simulacro de AWS Trainer; hecho si hay un intento de esa certificación ese día.
 *   aws-servicios conceptos de la certificación en AWS Trainer; a mano.
 *   leccion       siguiente lección disponible de English/Italian Trainer; hecha si ese día se superó una.
 *   tech-ficha    una ficha de Tech Trainer; hecha si ese día se leyó una ficha que no es de IA.
 *   gym           sesión de Gym Trainer; hecha si hay sesión registrada ese día (gym-trainer.sesiones).
 *   manual        texto libre (y url opcional); a mano.
 * Cualquier tarea se puede marcar a mano: personal.hechas = { "AAAA-MM-DD": { "<id tarea>": true } }.
 * ?fecha=AAAA-MM-DD enseña otro día (para revisar el plan).
 */
(function () {
  const RAIZ = new URL('../', document.currentScript.src);
  const url = (ruta) => new URL(ruta, RAIZ).href;
  const K = () => window.KopiCuenta;
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

  async function json(ruta, opcional) {
    try {
      const r = await fetch(url(ruta), { cache: 'no-cache' });
      if (!r.ok) throw new Error(`${ruta}: HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      if (opcional) return null;
      throw e;
    }
  }

  // ── Fechas en hora local ──
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const deIso = (s) => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d); };
  const sumar = (s, n) => { const d = deIso(s); d.setDate(d.getDate() + n); return iso(d); };
  const diaSemana = (s) => ((deIso(s).getDay() + 6) % 7) + 1;
  const entre = (a, b) => Math.round((deIso(b) - deIso(a)) / 86400000);
  const bonita = (s) => { const d = deIso(s); return `${DIAS[diaSemana(s) - 1]} ${d.getDate()} ${MESES[d.getMonth()]}`; };
  const isoDeMarca = (t) => (t ? iso(new Date(t)) : null);

  const puede = () => Boolean(K() && K().puede());
  const leer = (clave, def) => (K() && K().leer(clave)) || def;

  let plan; let ext; // ext: datos de las otras webs (null si no se pudieron leer)

  function fase(dia) {
    return plan.fases.find((f) => f.desde <= dia && (!f.hasta || dia <= f.hasta)) || null;
  }

  function tareasDe(dia) {
    const f = fase(dia);
    if (!f) return [];
    const base = (f.dias && f.dias[dia]) || f.semana[diaSemana(dia)] || f.semana['*'] || [];
    let factor = 1;
    let nivel = 1;
    if (f.progresion) {
      nivel = 1 + Math.floor(entre(f.desde, dia) / 7 / f.progresion.cadaSemanas);
      factor = Math.min(1 + f.progresion.incremento * (nivel - 1), f.progresion.maximo);
    }
    return base.map((t, i) => ({ ...t, id: `${t.tipo}-${t.trainer || ''}-${i}`, minutos: Math.round((t.minutos * factor) / 5) * 5, nivel }));
  }

  // ── Datos de las otras webs ──
  function rutaAi(id) {
    if (!ext.ai) return null;
    const { rutas, certs } = ext.ai;
    const cert = certs.certificaciones.find((c) => c.codigo === id);
    const deCert = cert ? new Set(cert.dominios.flatMap((d) => d.temas)) : null;
    return rutas.orden.filter((t) => !deCert || deCert.has(t));
  }
  const leidas = () => leer('spider.leidas', {});
  const progAi = () => leer('spider.progreso', {});
  const hechaAi = (id) => Boolean(leidas()[id] || (progAi()[id] && progAi()[id].finalizado));
  function lecciones(trainer) {
    const c = ext.cursos[trainer];
    return c ? c.lecciones : null;
  }
  const progCurso = (trainer) => leer(`${plan.trainers[trainer].curso}.progreso`, {});
  function siguienteLeccion(trainer) {
    const ls = lecciones(trainer);
    if (!ls) return null;
    const p = progCurso(trainer);
    const sup = (id) => Boolean(p[id] && p[id].superada);
    return ls.find((l) => !sup(l.id) && (l.requiere || []).every(sup)) || null;
  }

  /** { texto, detalle, url, auto } de una tarea en un día; auto = true/false si se puede saber solo, null si no. */
  function resolver(t, dia) {
    const tr = plan.trainers[t.trainer] || {};
    switch (t.tipo) {
      case 'ai-ruta': {
        const ids = rutaAi(t.ruta);
        const nombre = t.ruta === 'ia-completa' ? 'Toda la IA' : t.ruta;
        const r = { trainer: 'ai', texto: t.texto || `Siguiente ficha de la ruta ${nombre}`, url: url(`../ai-trainer/ruta.html${t.ruta === 'ia-completa' ? '' : `?r=${t.ruta}`}`), auto: null };
        if (!ids) return r;
        const l = leidas();
        r.auto = ids.some((id) => l[id] === dia);
        const sig = ids.map((id) => ext.ai.porId.get(id)).find((n) => n && n.estado === 'publicado' && !hechaAi(n.id));
        if (sig) {
          r.detalle = sig.nombre;
          r.url = url(`../ai-trainer/temas/${sig.id}.html${t.ruta === 'ia-completa' ? '' : `?ruta=${t.ruta}`}`);
        } else r.detalle = 'Ruta al día: repasa o practica';
        return r;
      }
      case 'ai-practica':
        return { trainer: 'ai', texto: t.texto || `Práctica ${t.cert} en AI Trainer`, detalle: '20 preguntas repartidas por dominio', url: url(`../ai-trainer/practica.html?cert=${t.cert}`), auto: null };
      case 'aws-simulacro': {
        const intentos = (leer('aws.simulacros', {}).intentos) || [];
        const largo = { completo: 'completo', medio: 'medio examen', rapido: 'rápido' }[t.longitud] || '';
        return { trainer: 'aws', texto: t.texto || `Simulacro ${t.cert} ${largo}`, detalle: 'AWS Trainer', url: url(`../aws-trainer/simulacro.html?cert=${t.cert}${t.longitud && t.longitud !== 'completo' ? `&longitud=${t.longitud}` : ''}`), auto: intentos.some((x) => x.cert === t.cert && isoDeMarca(x.fecha) === dia) };
      }
      case 'aws-servicios':
        return { trainer: 'aws', texto: t.texto || `Conceptos y servicios de ${t.cert}`, detalle: 'Bedrock, SageMaker AI y los conceptos del examen', url: url('../aws-trainer/conceptos-aif-c01.html'), auto: null };
      case 'leccion': {
        const sig = siguienteLeccion(t.trainer);
        const p = progCurso(t.trainer);
        const ls = lecciones(t.trainer);
        return {
          trainer: t.trainer,
          texto: t.texto || `Lección de ${t.trainer === 'english' ? 'inglés' : 'italiano'}`,
          detalle: sig ? sig.titulo : ls ? 'Curso al día: repite tu lección más floja' : '',
          url: url(sig ? `${tr.url}leccion.html?id=${encodeURIComponent(sig.id)}` : tr.url),
          auto: ls ? Object.values(p).some((x) => x && x.superada === dia) : null,
        };
      }
      case 'tech-ficha': {
        const l = leidas();
        const ia = ext.ai ? ext.ai.porId : new Map();
        return { trainer: 'tech', texto: t.texto || 'Una ficha de Tech Trainer', detalle: 'La primera de tu cola o una nueva del mapa', url: url('../tech-trainer/cola.html'), auto: Object.entries(l).some(([id, f]) => f === dia && !ia.has(id)) };
      }
      case 'gym': {
        const s = leer('gym.sesiones', {});
        return { trainer: 'gym', texto: t.texto || 'Sesión de gimnasio', detalle: 'Tu programa en Gym Trainer', url: url('../gym-trainer/programa.html'), auto: Boolean(s && s[dia]) };
      }
      default:
        return { trainer: t.trainer || 'plan', texto: t.texto, detalle: t.detalle || '', url: t.url ? url(t.url) : '', auto: null };
    }
  }

  const hechasManual = () => leer('personal.hechas', {});
  function estaHecha(t, r, dia) {
    return Boolean(r.auto) || Boolean((hechasManual()[dia] || {})[t.id]);
  }
  function marcar(dia, id, si) {
    const h = { ...hechasManual() };
    const d = { ...(h[dia] || {}) };
    if (si) d[id] = true; else delete d[id];
    if (Object.keys(d).length) h[dia] = d; else delete h[dia];
    // Solo se guardan los últimos 120 días.
    const limite = sumar(iso(new Date()), -120);
    for (const k of Object.keys(h)) if (k < limite) delete h[k];
    K().escribir('personal.hechas', Object.keys(h).length ? h : null);
  }

  function resumenDia(dia) {
    const ts = tareasDe(dia);
    const hechas = ts.filter((t) => estaHecha(t, resolver(t, dia), dia)).length;
    return { total: ts.length, hechas, minutos: ts.reduce((s, t) => s + t.minutos, 0) };
  }

  // ── Pintar ──
  function chip(trainer) {
    const tr = plan.trainers[trainer] || plan.trainers.plan;
    return `<span class="chip-trainer" style="--c:${esc(tr.color)}">${esc(tr.nombre)}</span>`;
  }

  function pintarHoy(dia) {
    const f = fase(dia);
    const ts = tareasDe(dia);
    const cont = $('hoy');
    if (!f || !ts.length) {
      cont.innerHTML = '<p>Hoy no hay nada en el plan: descansa.</p>';
      return;
    }
    const filas = ts.map((t) => {
      const r = resolver(t, dia);
      const hecha = puede() && estaHecha(t, r, dia);
      const control = puede()
        ? `<label class="tarea-check"><input type="checkbox" data-tarea="${esc(t.id)}" ${hecha ? 'checked' : ''} ${r.auto ? 'disabled' : ''}>
            <span class="visually-hidden">Hecha</span></label>`
        : '';
      return `<li class="tarea${hecha ? ' tarea-hecha' : ''}">
        ${control}
        <div class="tarea-cuerpo">
          <div class="tarea-cab">${chip(r.trainer)}<span class="tarea-min">${t.minutos} min</span>${r.auto ? '<span class="tarea-auto" title="Se ha detectado solo con tu progreso">✓ automático</span>' : ''}</div>
          <p class="tarea-texto">${r.url ? `<a href="${esc(r.url)}">${esc(r.texto)}</a>` : esc(r.texto)}</p>
          ${r.detalle ? `<p class="tarea-detalle">${esc(r.detalle)}</p>` : ''}
        </div>
        ${r.url ? `<a class="btn btn-secundario btn-sm" href="${esc(r.url)}">Ir →</a>` : ''}
      </li>`;
    }).join('');
    const s = resumenDia(dia);
    const nivel = f.progresion ? ` · nivel ${ts[0].nivel}` : '';
    cont.innerHTML = `
      <p class="hoy-cab"><strong>${esc(bonita(dia))}</strong> · ${esc(f.nombre)}${nivel} · ${s.minutos} min
        ${puede() ? `· <span class="hoy-cuenta">${s.hechas} de ${s.total} hechas</span>` : ''}</p>
      ${puede() ? '' : K() ? K().aviso('marcar tus tareas y ver lo que ya has hecho en cada Trainer') : ''}
      <ol class="tareas">${filas}</ol>`;
    cont.querySelectorAll('input[data-tarea]').forEach((c) => c.addEventListener('change', () => {
      marcar(dia, c.dataset.tarea, c.checked);
      pintarTodo();
    }));
  }

  function pintarSemana(dia) {
    const lunes = sumar(dia, 1 - diaSemana(dia));
    const hoy = iso(new Date());
    const celdas = [...Array(7)].map((_, i) => {
      const d = sumar(lunes, i);
      const ts = tareasDe(d);
      const s = puede() && d <= hoy ? resumenDia(d) : null;
      const estado = s && s.total ? (s.hechas === s.total ? 'completo' : s.hechas ? 'parcial' : d < hoy ? 'nada' : '') : '';
      return `<li class="dia${d === dia ? ' dia-actual' : ''} ${estado ? `dia-${estado}` : ''}">
        <a class="dia-cab" href="?fecha=${d}">${esc(DIAS[i].slice(0, 3))} <span>${deIso(d).getDate()}</span></a>
        <ul>${ts.map((t) => { const r = resolver(t, d); return `<li style="--c:${esc((plan.trainers[r.trainer] || plan.trainers.plan).color)}">${esc(plan.trainers[r.trainer]?.nombre.replace(' Trainer', '') || 'Plan')} · ${t.minutos}′</li>`; }).join('')}</ul>
        ${s && s.total ? `<p class="dia-res">${s.hechas}/${s.total}</p>` : ''}
      </li>`;
    }).join('');
    $('semana').innerHTML = `<ol class="semana-rejilla">${celdas}</ol>`;
  }

  function racha() {
    if (!puede()) return null;
    let n = 0;
    let d = iso(new Date());
    const hoyRes = resumenDia(d);
    if (!(hoyRes.total && hoyRes.hechas === hoyRes.total)) d = sumar(d, -1);
    for (let i = 0; i < 120 && d >= plan.inicio; i += 1, d = sumar(d, -1)) {
      const s = resumenDia(d);
      if (!s.total) continue; // día sin tareas: no rompe la racha
      if (s.hechas < s.total) break;
      n += 1;
    }
    return n;
  }

  function pintarCabecera(dia) {
    const ex = plan.examen;
    const faltan = entre(dia, ex.fecha);
    const r = racha();
    const cuenta = faltan > 0 ? `Faltan <strong>${faltan}</strong> días para el examen ${esc(ex.nombre)} (${esc(bonita(ex.fecha))}).`
      : faltan === 0 ? `<strong>Hoy es el examen ${esc(ex.nombre)}.</strong> ¡A por ello!`
        : `El examen ${esc(ex.nombre)} fue el ${esc(bonita(ex.fecha))}. Sigue la constancia.`;
    $('cabecera').innerHTML = `<p class="cuenta-atras">${cuenta}</p>
      ${r !== null ? `<p class="racha">Racha: <strong>${r}</strong> ${r === 1 ? 'día completo' : 'días completos'} seguidos</p>` : ''}`;
  }

  function barra(ok, total) {
    const pct = total ? Math.round((ok / total) * 100) : 0;
    return `<div class="barra-p" aria-hidden="true"><span style="width:${pct}%"></span></div><p class="cifra">${ok} de ${total}</p>`;
  }

  function pintarProgreso() {
    const cont = $('progreso');
    if (!puede()) {
      cont.innerHTML = '<p class="text-faint">Entra con tu cuenta Kopi para ver aquí tu progreso en cada Trainer.</p>';
      return;
    }
    const tarjetas = [];
    const T = plan.trainers;
    const tarjeta = (k, titulo, cuerpo) => tarjetas.push(`<article class="tarjeta" style="--c:${esc(T[k].color)}">
      <h3><a href="${esc(url(T[k].url))}">${esc(titulo)}</a></h3>${cuerpo}</article>`);
    if (ext.ai) {
      const aif = rutaAi('AIF-C01');
      const todo = rutaAi('ia-completa');
      tarjeta('ai', 'AI Trainer · ruta AIF-C01', barra(aif.filter(hechaAi).length, aif.length));
      tarjeta('ai', 'AI Trainer · toda la IA', barra(todo.filter(hechaAi).length, todo.length));
    }
    const intentos = (leer('aws.simulacros', {}).intentos || []).filter((x) => x.cert === 'AIF-C01');
    const mejor = intentos.reduce((m, x) => Math.max(m, x.n ? Math.round((x.aciertos / x.n) * 100) : 0), 0);
    tarjeta('aws', 'AWS Trainer · simulacros AIF-C01', `<p class="cifra-grande">${intentos.length}</p><p class="cifra">${intentos.length ? `mejor resultado ${mejor} %` : 'ninguno todavía'}</p>`);
    for (const k of ['english', 'italian']) {
      const ls = lecciones(k);
      if (!ls) continue;
      const p = progCurso(k);
      tarjeta(k, T[k].nombre, barra(ls.filter((l) => p[l.id] && p[l.id].superada).length, ls.length));
    }
    const ia = ext.ai ? ext.ai.porId : new Map();
    const tech = Object.keys(leidas()).filter((id) => !ia.has(id)).length;
    tarjeta('tech', 'Tech Trainer', `<p class="cifra-grande">${tech}</p><p class="cifra">fichas leídas</p>`);
    const ses = leer('gym.sesiones', {}) || {};
    const mes = iso(new Date()).slice(0, 7);
    tarjeta('gym', 'Gym Trainer', `<p class="cifra-grande">${Object.keys(ses).filter((d) => d.startsWith(mes)).length}</p><p class="cifra">sesiones este mes</p>`);
    cont.innerHTML = `<div class="tarjetas">${tarjetas.join('')}</div>`;
  }

  function pintarFases(dia) {
    const actual = fase(dia);
    $('fases').innerHTML = `<ol class="fases">${plan.fases.map((f) => `
      <li class="${f === actual ? 'fase-actual' : ''}">
        <h3>${esc(f.nombre)} <span class="fase-fechas">${esc(bonita(f.desde))}${f.hasta && f.hasta !== f.desde ? ` – ${esc(bonita(f.hasta))}` : f.hasta ? '' : ' en adelante'}</span></h3>
        <p>${esc(f.objetivo)}</p>
      </li>`).join('')}</ol>`;
  }

  let diaVista;
  function pintarTodo() {
    pintarCabecera(iso(new Date()));
    pintarHoy(diaVista);
    pintarSemana(diaVista);
    pintarProgreso();
    pintarFases(diaVista);
  }

  async function iniciar() {
    const pedida = new URLSearchParams(location.search).get('fecha');
    diaVista = /^\d{4}-\d{2}-\d{2}$/.test(pedida || '') ? pedida : iso(new Date());
    const [p, rutas, nodos, certs, en, it] = await Promise.all([
      json('data/plan.json'),
      json('../ai-trainer/data/rutas.json', true), json('../ai-trainer/data/nodos.json', true),
      json('../ai-trainer/data/certificaciones.json', true),
      json('../english-trainer/data/lecciones.json', true), json('../italian-trainer/data/lecciones.json', true),
      K() ? K().listo : null,
    ]);
    plan = p;
    ext = {
      ai: rutas && nodos && certs ? { rutas, certs, porId: new Map(nodos.filter((n) => !n.sitio).map((n) => [n.id, n])) } : null,
      cursos: { english: en, italian: it },
    };
    $('plan-nombre').textContent = plan.nombre;
    $('plan-desc').textContent = plan.descripcion;
    if (diaVista !== iso(new Date())) $('hoy-titulo').textContent = 'Ese día';
    pintarTodo();
    document.addEventListener('personal:sincronizado', pintarTodo);
  }

  window.PersonalPlan = { tareasDe, resolver, fase, iso };
  document.addEventListener('DOMContentLoaded', () => iniciar().catch((e) => {
    console.error(e);
    $('hoy').innerHTML = '<p>No se pudo cargar el plan. Recarga la página.</p>';
  }));
})();
