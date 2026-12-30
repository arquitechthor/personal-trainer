/**
 * Personal Trainer: el plan por fechas (index.html), en vista de día, semana o mes, navegable hacia atrás y
 * hacia delante (?vista=dia|semana|mes&fecha=AAAA-MM-DD; los botones cambian la URL sin recargar).
 * data/plan.json define fases con fechas; cada fase tiene una "semana" (tareas por día ISO 1 = lunes … 7 =
 * domingo, o "*" para todos) y, si hace falta, "dias" con fechas concretas que la sustituyen ("libres": fecha →
 * motivo, para los días de descanso, y "libresSemana": día ISO → motivo, p. ej. los fines de semana; una tarea
 * con "bloque": "aif" cuenta en las horas de estudio del examen). Los exámenes son plan.examen (AIF-C01) y los
 * hitos con "fecha" (los pone scripts/plan_certs.py). Las fases del AIF-C01 las genera scripts/plan_aif.py: no se editan a mano. Una fase con
 * "progresion" multiplica los minutos por 1 + incremento × (nivel − 1), con nivel = 1 + semanas / cadaSemanas.
 *
 * Tipos de tarea y cómo se sabe que está hecha (lo lee de la cuenta Kopi de cada web, solo lectura):
 *   ai-ruta       siguiente ficha de una ruta de AI Trainer (data/rutas.json allí); hecha si ese día se marcó
 *                 como leída una ficha de la ruta (spider.leidas guarda la fecha).
 *   ai-ficha      una ficha concreta de AI Trainer ("id"); hecha si está leída o su evaluación terminada.
 *   aws-servicio  la guía de un servicio de AWS Trainer ("id"); hecha si está finalizado allí (todas sus
 *                 preguntas acertadas; apuntes-aws.progreso, ajena "aws.progreso").
 *   ai-practica   práctica por certificación en AI Trainer (y "dominio" 1…n opcional); se marca a mano.
 *   aws-simulacro simulacro de AWS Trainer; hecho si hay un intento de esa certificación ese día.
 *   aws-servicios conceptos de la certificación en AWS Trainer; a mano.
 *   leccion       siguiente lección disponible de English/Italian Trainer; hecha si ese día se superó una.
 *   tech-ficha    una ficha de Tech Trainer; hecha si ese día se leyó una ficha que no es de IA.
 *   gym           sesión de Gym Trainer; hecha si hay sesión registrada ese día (gym-trainer.sesiones).
 *   manual        texto libre (y url opcional); a mano.
 * Cualquier tarea se puede marcar a mano: personal.hechas = { "AAAA-MM-DD": { "<id tarea>": true } }.
 */
(function () {
  const RAIZ = new URL('../', document.currentScript.src);
  const url = (ruta) => new URL(ruta, RAIZ).href;
  const K = () => window.KopiCuenta;
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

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

  /** Motivo si el día es libre (descanso del plan), o null. */
  function libre(dia) {
    const f = fase(dia);
    return (f && ((f.libres && f.libres[dia]) || (f.libresSemana && f.libresSemana[diaSemana(dia)]))) || null;
  }

  function tareasDe(dia) {
    const f = fase(dia);
    if (!f || libre(dia)) return [];
    const base = (f.dias && f.dias[dia]) || f.semana[diaSemana(dia)] || f.semana['*'] || [];
    let factor = 1;
    let nivel = 1;
    if (f.progresion) {
      nivel = 1 + Math.floor(entre(f.desde, dia) / 7 / f.progresion.cadaSemanas);
      factor = Math.min(1 + f.progresion.incremento * (nivel - 1), f.progresion.maximo);
    }
    return base.map((t, i) => ({ ...t, paso: t.id, id: `${t.tipo}-${t.trainer || t.id || ''}-${i}`, minutos: t.bloque ? t.minutos : Math.round((t.minutos * factor) / 5) * 5, nivel }));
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
      case 'ai-ficha': {
        const n = ext.ai && ext.ai.porId.get(t.paso);
        const nombre = n ? n.nombreEs || n.nombre : t.paso;
        const ruta = t.ruta || 'AIF-C01';
        const escrita = n && n.estado === 'publicado';
        return { trainer: 'ai', corto: nombre, texto: `Ficha: ${nombre}`,
          detalle: escrita ? `${n.frase ? `${n.frase} ` : ''}Léela y haz su evaluación.` : 'Ficha aún sin escribir en AI Trainer (próximamente).',
          url: url(escrita ? `../ai-trainer/temas/${t.paso}.html?ruta=${encodeURIComponent(ruta)}` : `../ai-trainer/tema.html?id=${encodeURIComponent(t.paso)}`),
          auto: ext.ai ? hechaAi(t.paso) : null };
      }
      case 'aws-servicio': {
        const sv = ext.aws && ext.aws.get(t.paso);
        const nombre = sv ? sv.nombre : t.paso;
        const p = leer('aws.progreso', {})[t.paso];
        const avance = p && p.total && !p.finalizado ? ` Llevas ${new Set(p.aciertos || []).size} de ${p.total} preguntas.` : '';
        return { trainer: 'aws', corto: nombre, texto: `Servicio: ${nombre}`, detalle: `${sv && sv.frase ? `${sv.frase}. ` : ''}Lee la guía y acierta todas sus preguntas.${avance}`, url: url(`../aws-trainer/servicios/${t.paso}.html${!t.ruta || t.ruta === 'AIF-C01' ? '?ruta=AIF-C01' : ''}`), auto: Boolean(p && p.finalizado) };
      }
      case 'ai-practica':
        return { trainer: 'ai', corto: t.dominio ? `Práctica D${t.dominio}` : 'Práctica', texto: t.texto || `Práctica ${t.cert} en AI Trainer`, detalle: t.detalle || (t.dominio ? 'Preguntas de ese dominio en AI Trainer' : '20 preguntas repartidas por dominio'), url: url(`../ai-trainer/practica.html?cert=${t.cert}${t.dominio ? `&dominio=${t.dominio}` : ''}`), auto: null };
      case 'aws-simulacro': {
        const intentos = (leer('aws.simulacros', {}).intentos) || [];
        const largo = { completo: 'completo', medio: 'medio examen', rapido: 'rápido' }[t.longitud] || '';
        return { trainer: 'aws', corto: `Simulacro ${largo}${t.dificiles ? ' (difíciles)' : ''}`, texto: t.texto || `Simulacro ${t.cert} ${largo}`, detalle: 'AWS Trainer', url: url(`../aws-trainer/simulacro.html?cert=${t.cert}${t.longitud && t.longitud !== 'completo' ? `&longitud=${t.longitud}` : ''}${t.dificiles ? '&dificiles=1' : ''}`), auto: intentos.some((x) => x.cert === t.cert && isoDeMarca(x.fecha) === dia) };
      }
      case 'aws-servicios':
        return { trainer: 'aws', corto: 'Conceptos', texto: t.texto || `Conceptos y servicios de ${t.cert}`, detalle: 'Bedrock, SageMaker AI y los conceptos del examen', url: url('../aws-trainer/conceptos-aif-c01.html'), auto: null };
      case 'leccion': {
        const sig = siguienteLeccion(t.trainer);
        const p = progCurso(t.trainer);
        const ls = lecciones(t.trainer);
        return {
          trainer: t.trainer,
          corto: t.trainer === 'english' ? 'Inglés' : 'Italiano',
          texto: t.texto || `Lección de ${t.trainer === 'english' ? 'inglés' : 'italiano'}`,
          detalle: sig ? sig.titulo : ls ? 'Curso al día: repite tu lección más floja' : '',
          url: url(sig ? `${tr.url}leccion.html?id=${encodeURIComponent(sig.id)}` : tr.url),
          auto: ls ? Object.values(p).some((x) => x && x.superada === dia) : null,
        };
      }
      case 'tech-ficha': {
        const l = leidas();
        const ia = ext.ai ? ext.ai.porId : new Map();
        return { trainer: 'tech', corto: 'Tech', texto: t.texto || 'Una ficha de Tech Trainer', detalle: 'La primera de tu cola o una nueva del mapa', url: url('../tech-trainer/cola.html'), auto: Object.entries(l).some(([id, f]) => f === dia && !ia.has(id)) };
      }
      case 'gym': {
        const s = leer('gym.sesiones', {});
        return { trainer: 'gym', corto: t.texto ? (/movilidad/i.test(t.texto) ? 'Movilidad' : t.texto) : 'Gimnasio', texto: t.texto || 'Sesión de gimnasio', detalle: 'Tu programa en Gym Trainer', url: url('../gym-trainer/programa.html'), auto: Boolean(s && s[dia]) };
      }
      default:
        return { trainer: t.trainer || 'plan', corto: t.repaso ? 'Repaso de lo ya visto' : /fallos/i.test(t.texto || '') ? 'Repaso de fallos' : /^Repaso libre/.test(t.texto || '') ? 'Repaso libre' : t.texto, texto: t.texto, detalle: t.detalle || '', url: t.url ? url(t.url) : '', auto: null };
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

  const colorDe = (trainer) => (plan.trainers[trainer] || plan.trainers.plan).color;
  const minutosAif = (ts) => ts.filter((t) => t.bloque).reduce((n, t) => n + t.minutos, 0);
  /** Certificación de un bloque de estudio ("aif" es el AIF-C01). */
  const certBloque = (b) => (b === 'aif' ? plan.examen.codigo || 'AIF-C01' : b);
  const horas = (m) => (m % 60 ? `${Math.floor(m / 60) ? `${Math.floor(m / 60)} h ` : ''}${m % 60} min` : `${m / 60} h`);
  /** Exámenes con fecha, en orden: el AIF-C01 (plan.examen) y los hitos fechados. */
  const examenes = () => {
    const out = [{ fecha: plan.examen.fecha, codigo: plan.examen.codigo, nombre: plan.examen.nombre }];
    for (const h of plan.hitos || []) if (h.fecha && h.codigo !== plan.examen.codigo) out.push({ fecha: h.fecha, codigo: h.codigo, nombre: `${h.nombre} (${h.codigo})` });
    return out.sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  };
  /** El próximo examen desde un día (o el último, si ya pasaron todos). */
  const proximoExamen = (d) => examenes().find((e) => e.fecha >= d) || examenes().at(-1);
  const esExamen = (d) => examenes().some((e) => e.fecha === d);

  /** Estado de cumplimiento de un día ya pasado (o de hoy) para colorear semana y mes. */
  function estadoDia(d) {
    const hoy = iso(new Date());
    if (!puede() || d > hoy) return '';
    const s = resumenDia(d);
    if (!s.total) return '';
    return s.hechas === s.total ? 'completo' : s.hechas ? 'parcial' : d < hoy ? 'nada' : '';
  }

  function filaTarea(t, dia) {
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
  }

  function vistaDia(dia) {
    const f = fase(dia);
    const ts = tareasDe(dia);
    const motivo = libre(dia);
    if (motivo) return `<p class="dia-libre-aviso"><strong>${esc(bonita(dia))}: ${esc(motivo)}.</strong> Día libre en el plan: descansa.</p>`;
    if (!f || !ts.length) return `<p><strong>${esc(bonita(dia))}</strong>: no hay nada en el plan.</p>`;
    const aif = ts.filter((t) => t.bloque);
    const resto = ts.filter((t) => !t.bloque);
    const s = resumenDia(dia);
    const nivel = f.progresion ? ` · nivel ${ts[0].nivel}` : '';
    const grupo = (titulo, lista) => (lista.length ? `<h3 class="grupo-tit">${titulo}</h3><ol class="tareas">${lista.map((t) => filaTarea(t, dia)).join('')}</ol>` : '');
    return `
      <p class="hoy-cab"><strong>${esc(bonita(dia))}</strong> · ${esc(f.nombre)}${nivel} · ${horas(s.minutos)} en total
        ${puede() ? `· <span class="hoy-cuenta">${s.hechas} de ${s.total} hechas</span>` : ''}</p>
      ${puede() ? '' : K() ? K().aviso('marcar tus tareas y ver lo que ya has hecho en cada Trainer') : ''}
      ${aif.length ? grupo(`Estudio ${esc(certBloque(aif[0].bloque))} · ${horas(minutosAif(ts))}`, aif) + grupo('Constancia: idiomas y gimnasio', resto) : `<ol class="tareas">${ts.map((t) => filaTarea(t, dia)).join('')}</ol>`}`;
  }

  /** Lista corta de un día para semana y mes. */
  function itemsCortos(d, max) {
    const ts = tareasDe(d);
    const lista = ts.map((t) => { const r = resolver(t, d); return { t, r }; });
    const vis = max ? lista.slice(0, max) : lista;
    return `<ul>${vis.map(({ t, r }) => `<li class="${t.bloque === 'aif' ? 'item-aif' : ''}" style="--c:${esc(colorDe(r.trainer))}" title="${esc(`${r.texto} · ${t.minutos} min`)}">${esc(r.corto || r.texto)}</li>`).join('')}${max && lista.length > max ? `<li class="item-mas">+${lista.length - max} más</li>` : ''}</ul>`;
  }

  function vistaSemana(dia) {
    const lunes = sumar(dia, 1 - diaSemana(dia));
    const celdas = [...Array(7)].map((_, i) => {
      const d = sumar(lunes, i);
      const motivo = libre(d);
      const ts = tareasDe(d);
      const est = estadoDia(d);
      const s = est ? resumenDia(d) : null;
      const m = minutosAif(ts);
      return `<li class="dia${d === iso(new Date()) ? ' dia-hoy' : ''}${est ? ` dia-${est}` : ''}${motivo ? ' dia-libre' : ''}${esExamen(d) ? ' dia-examen' : ''}">
        <a class="dia-cab" href="${esc(enlace('dia', d))}" data-ir>${esc(DIAS[i].slice(0, 3))} <span>${deIso(d).getDate()} ${esc(MESES[deIso(d).getMonth()])}</span></a>
        ${motivo ? `<p class="dia-motivo">${esc(motivo)}</p>` : ''}
        ${esExamen(d) ? '<p class="dia-motivo">★ Examen</p>' : ''}
        ${m ? `<p class="dia-aif">${horas(m)} de estudio</p>` : ''}
        ${ts.length ? itemsCortos(d) : ''}
        ${s && s.total ? `<p class="dia-res">${s.hechas}/${s.total} hechas</p>` : ''}
      </li>`;
    }).join('');
    const total = [...Array(7)].reduce((n, _, i) => n + minutosAif(tareasDe(sumar(lunes, i))), 0);
    return `${total ? `<p class="hoy-cab">Esta semana: <strong>${horas(total)}</strong> de estudio de certificaciones.</p>` : ''}<ol class="semana-rejilla">${celdas}</ol>`;
  }

  function vistaMes(dia) {
    const d0 = deIso(dia);
    const primero = iso(new Date(d0.getFullYear(), d0.getMonth(), 1));
    const ultimo = iso(new Date(d0.getFullYear(), d0.getMonth() + 1, 0));
    const desde = sumar(primero, 1 - diaSemana(primero));
    const hasta = sumar(ultimo, 7 - diaSemana(ultimo));
    const celdas = [];
    let totalAif = 0;
    for (let d = desde; d <= hasta; d = sumar(d, 1)) {
      const fuera = d < primero || d > ultimo;
      const motivo = libre(d);
      const ts = tareasDe(d);
      const m = minutosAif(ts);
      if (!fuera) totalAif += m;
      const est = estadoDia(d);
      celdas.push(`<li class="mes-dia${fuera ? ' mes-fuera' : ''}${d === iso(new Date()) ? ' dia-hoy' : ''}${d === dia ? ' dia-actual' : ''}${est ? ` dia-${est}` : ''}${motivo ? ' dia-libre' : ''}${esExamen(d) ? ' dia-examen' : ''}">
        <a class="mes-num" href="${esc(enlace('dia', d))}" data-ir aria-label="${esc(bonita(d))}">${deIso(d).getDate()}</a>
        ${motivo ? `<p class="dia-motivo">${esc(motivo)}</p>` : esExamen(d) ? '<p class="dia-motivo">★ Examen</p>' : m ? `<p class="dia-aif">${horas(m)}</p>` : ''}
        ${!fuera && ts.length ? itemsCortos(d, 4) : ''}
      </li>`);
    }
    const cab = DIAS.map((x) => `<li class="mes-cab">${esc(x.slice(0, 3))}</li>`).join('');
    return `${totalAif ? `<p class="hoy-cab">Este mes: <strong>${horas(totalAif)}</strong> de estudio de certificaciones.</p>` : ''}
      <ol class="mes-rejilla">${cab}${celdas.join('')}</ol>`;
  }

  // ── Navegación por fechas ──
  let vista = 'dia';
  let diaVista;
  function enlace(v, d) {
    const q = new URLSearchParams();
    if (v !== 'dia') q.set('vista', v);
    if (d !== iso(new Date())) q.set('fecha', d);
    const s = q.toString();
    return `${location.pathname}${s ? `?${s}` : ''}#calendario-seccion`;
  }
  function mover(n) {
    if (vista === 'dia') return sumar(diaVista, n);
    if (vista === 'semana') return sumar(diaVista, 7 * n);
    const d = deIso(diaVista);
    return iso(new Date(d.getFullYear(), d.getMonth() + n, 1));
  }
  function tituloVista() {
    if (vista === 'dia') return bonita(diaVista);
    if (vista === 'semana') {
      const l = sumar(diaVista, 1 - diaSemana(diaVista));
      const dom = sumar(l, 6);
      const a = deIso(l); const b = deIso(dom);
      return `Semana del ${a.getDate()} ${MESES[a.getMonth()]} al ${b.getDate()} ${MESES[b.getMonth()]} ${b.getFullYear()}`;
    }
    const d = deIso(diaVista);
    return `${MESES_LARGOS[d.getMonth()]} ${d.getFullYear()}`;
  }
  function pintarCalendario() {
    const hoy = iso(new Date());
    const nombres = { dia: 'Día', semana: 'Semana', mes: 'Mes' };
    const ant = { dia: 'Día anterior', semana: 'Semana anterior', mes: 'Mes anterior' };
    const sig = { dia: 'Día siguiente', semana: 'Semana siguiente', mes: 'Mes siguiente' };
    $('navegador').innerHTML = `
      <div class="vistas" role="group" aria-label="Vista">${Object.keys(nombres).map((v) =>
        `<a class="btn btn-sm ${v === vista ? 'btn-primario' : 'btn-secundario'}" href="${esc(enlace(v, diaVista))}" data-ir${v === vista ? ' aria-current="true"' : ''}>${nombres[v]}</a>`).join('')}</div>
      <div class="pasos-fecha">
        <a class="btn btn-secundario btn-sm" href="${esc(enlace(vista, mover(-1)))}" data-ir aria-label="${ant[vista]}">‹</a>
        <h3 class="titulo-vista">${esc(tituloVista())}</h3>
        <a class="btn btn-secundario btn-sm" href="${esc(enlace(vista, mover(1)))}" data-ir aria-label="${sig[vista]}">›</a>
        ${diaVista !== hoy ? `<a class="btn btn-secundario btn-sm" href="${esc(enlace(vista, hoy))}" data-ir>Hoy</a>` : ''}
        <a class="btn btn-secundario btn-sm" href="${esc(enlace('dia', proximoExamen(hoy).fecha))}" data-ir>Próximo examen</a>
      </div>`;
    const cont = $('vista');
    cont.innerHTML = vista === 'semana' ? vistaSemana(diaVista) : vista === 'mes' ? vistaMes(diaVista) : vistaDia(diaVista);
    cont.querySelectorAll('input[data-tarea]').forEach((c) => c.addEventListener('change', () => {
      marcar(diaVista, c.dataset.tarea, c.checked);
      pintarTodo();
    }));
  }
  function leerUrl() {
    const q = new URLSearchParams(location.search);
    const f = q.get('fecha');
    diaVista = /^\d{4}-\d{2}-\d{2}$/.test(f || '') ? f : iso(new Date());
    vista = ['dia', 'semana', 'mes'].includes(q.get('vista')) ? q.get('vista') : 'dia';
  }
  function irA(href) {
    history.pushState(null, '', href);
    leerUrl();
    pintarCalendario();
    pintarFases(diaVista);
  }

  /** Ruta horizontal de hitos: las certificaciones ya conseguidas (plan.conseguidos, en verde), hoy y, en orden (plan.hitos), las certificaciones con su fecha de examen ("Sin fecha" si no la tienen). */
  function pintarHitos() {
    const hoy = iso(new Date());
    const d = deIso(hoy);
    const nodos = (plan.conseguidos || []).map((h) => `<li class="hito hito-pasado hito-conseguido">
      <span class="hito-punto" aria-hidden="true"></span>
      <span class="hito-fecha">✓ Conseguida</span>
      ${h.url ? `<a class="hito-cod" href="${esc(url(h.url))}">${esc(h.codigo)}</a>` : `<strong class="hito-cod">${esc(h.codigo)}</strong>`}
      <span class="hito-nombre">${esc(h.nombre)}</span></li>`);
    nodos.push(`<li class="hito hito-hoy"><span class="hito-punto" aria-hidden="true"></span>
      <span class="hito-fecha">Hoy</span><strong class="hito-cod">${d.getDate()} ${esc(MESES[d.getMonth()])}</strong>
      <span class="hito-nombre">${d.getFullYear()}</span></li>`);
    for (const h of plan.hitos || []) {
      const pasado = h.fecha && h.fecha < hoy;
      const faltan = h.fecha ? entre(hoy, h.fecha) : null;
      const cuando = h.fecha ? `${deIso(h.fecha).getDate()} ${MESES[deIso(h.fecha).getMonth()]}` : 'Sin fecha';
      const plazo = faltan > 0 ? `en ${faltan} ${faltan === 1 ? 'día' : 'días'}` : faltan === 0 ? 'hoy' : '';
      nodos.push(`<li class="hito${h.fecha ? ' hito-fechado' : ''}${pasado ? ' hito-pasado' : ''}">
        <span class="hito-punto" aria-hidden="true"></span>
        <span class="hito-fecha">${esc(cuando)}${plazo ? `<span class="hito-plazo">${esc(plazo)}</span>` : ''}</span>
        ${h.url ? `<a class="hito-cod" href="${esc(url(h.url))}">${esc(h.codigo)}</a>` : `<strong class="hito-cod">${esc(h.codigo)}</strong>`}
        <span class="hito-nombre">${esc(h.nombre)}</span></li>`);
    }
    $('hitos').innerHTML = `<ol class="hitos-ruta">${nodos.join('')}</ol>`;
  }

  /** Temario del examen por fechas: cada día de las fases con bloque "aif", con sus pasos. */
  function pintarTemario() {
    const filas = [];
    for (const f of plan.fases) {
      if (!f.dias || !f.hasta) continue;
      for (let d = f.desde; d <= f.hasta; d = sumar(d, 1)) {
        const motivo = f.libres && f.libres[d];
        const ts = tareasDe(d).filter((t) => t.bloque === 'aif');
        if (!motivo && !ts.length) continue;
        const est = estadoDia(d);
        filas.push(`<tr class="${motivo ? 'fila-libre' : ''}${est ? ` fila-${est}` : ''}">
          <th scope="row"><a href="${esc(enlace('dia', d))}" data-ir>${esc(bonita(d))}</a></th>
          <td>${motivo ? `<em>${esc(motivo)}: libre</em>` : ts.map((t) => { const r = resolver(t, d); const h = puede() && estaHecha(t, r, d); return `<span class="paso-temario${h ? ' paso-hecho' : ''}" style="--c:${esc(colorDe(r.trainer))}">${h ? '✓ ' : ''}${esc(r.corto || r.texto)}</span>`; }).join(' ')}</td>
          <td class="num">${motivo ? '' : horas(minutosAif(ts))}</td>
        </tr>`);
      }
    }
    const ex = plan.examen;
    filas.push(`<tr class="fila-examen"><th scope="row"><a href="${esc(enlace('dia', ex.fecha))}" data-ir>${esc(bonita(ex.fecha))}</a></th><td><strong>★ ${esc(ex.nombre)}</strong></td><td></td></tr>`);
    $('temario').innerHTML = filas.length > 1
      ? `<div class="tabla-scroll"><table class="temario"><thead><tr><th>Fecha</th><th>Qué se estudia</th><th class="num">Tiempo</th></tr></thead><tbody>${filas.join('')}</tbody></table></div>`
      : '';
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
    const ex = proximoExamen(dia);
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
    if (ext.ai) {
      // Guías de AWS Trainer de la ruta AIF-C01 (los servicios de "aws" en rutas.json de AI Trainer), superadas allí.
      const ruta = ext.ai.rutas.rutas.find((r) => r.id === 'AIF-C01');
      const svs = [...new Set(Object.values((ruta && ruta.aws) || {}).flat())];
      const prog = leer('aws.progreso', {});
      if (svs.length) tarjeta('aws', 'AWS Trainer · ruta AIF-C01', barra(svs.filter((id) => prog[id] && prog[id].finalizado).length, svs.length));
    }
    for (const k of ['english', 'italian']) {
      const ls = lecciones(k);
      if (!ls) continue;
      const p = progCurso(k);
      tarjeta(k, T[k].nombre, barra(ls.filter((l) => p[l.id] && p[l.id].superada).length, ls.length));
    }
    if (ext.tech) {
      // Fichas publicadas y evaluables de Tech Trainer (sin las de IA, que viven en AI Trainer) con la evaluación terminada.
      const fichas = ext.tech.filter((n) => n.estado === 'publicado' && !n.sitio && n.area !== 'ai' && n.evaluable);
      const prog = progAi();
      if (fichas.length) tarjeta('tech', 'Tech Trainer · fichas evaluadas', barra(fichas.filter((n) => prog[n.id] && prog[n.id].finalizado).length, fichas.length));
    }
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

  function pintarTodo() {
    pintarCabecera(iso(new Date()));
    pintarHitos();
    pintarCalendario();
    pintarProgreso();
    pintarFases(diaVista);
    pintarTemario();
  }

  async function iniciar() {
    leerUrl();
    const [p, rutas, nodos, certs, en, it, svs, tech] = await Promise.all([
      json('data/plan.json'),
      json('../ai-trainer/data/rutas.json', true), json('../ai-trainer/data/nodos.json', true),
      json('../ai-trainer/data/certificaciones.json', true),
      json('../english-trainer/data/lecciones.json', true), json('../italian-trainer/data/lecciones.json', true),
      json('../aws-trainer/data/servicios.json', true),
      json('../tech-trainer/data/nodos.json', true),
      K() ? K().listo : null,
    ]);
    plan = p;
    ext = {
      ai: rutas && nodos && certs ? { rutas, certs, porId: new Map(nodos.filter((n) => !n.sitio).map((n) => [n.id, n])) } : null,
      cursos: { english: en, italian: it },
      tech: tech ? (Array.isArray(tech) ? tech : tech.nodos) : null,
      aws: svs ? new Map((Array.isArray(svs) ? svs : svs.servicios).map((x) => [x.id, x])) : null,
    };
    $('plan-nombre').textContent = plan.nombre;
    pintarTodo();
    document.addEventListener('personal:sincronizado', pintarTodo);
    // Los enlaces de navegación (data-ir) cambian la URL sin recargar; atrás/adelante del navegador también.
    document.addEventListener('click', (ev) => {
      const a = ev.target.closest('a[data-ir]');
      if (!a || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button) return;
      ev.preventDefault();
      irA(a.getAttribute('href'));
      $('calendario-seccion').scrollIntoView({ block: 'start' });
    });
    window.addEventListener('popstate', () => { leerUrl(); pintarCalendario(); pintarFases(diaVista); });
  }

  window.PersonalPlan = { tareasDe, resolver, fase, iso, libre };
  document.addEventListener('DOMContentLoaded', () => iniciar().catch((e) => {
    console.error(e);
    $('vista').innerHTML = '<p>No se pudo cargar el plan. Recarga la página.</p>';
  }));
})();
