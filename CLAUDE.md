# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

**Personal Trainer** (`personal-trainer`, one of the independent repos of the `kopi/` workspace, see `../CLAUDE.md`):
a personal training plan that spreads the study and exercise of **every Trainer** (AI, AWS, Tech, English, Italian,
Gym) day by day. Static site on **GitHub Pages** from `main` / root at
`https://arquitechthor.github.io/personal-trainer/` (no workflow, `.nojekyll`; commit straight to `main`). Plain
HTML/CSS/JS, no build. Spanish UI. Created 2026-12-20 (plan in `../kopi-docs/mejoras/plan-gym-ai-personal-trainer.md`).

- `data/plan.json`: the plan. `fases` with `desde`/`hasta` (ISO dates, `hasta` optional for the last one); each
  has `semana` (tasks per ISO weekday `"1"`…`"7"`, or `"*"`), optional `dias` (specific dates that replace the
  week) and optional `progresion` (`cadaSemanas`, `incremento`, `maximo`: minutes × 1 + incremento × (nivel − 1)).
  `trainers` gives name, url (relative, same origin) and colour. `examen` drives the countdown.
  `hitos` draws the horizontal milestone route of the hero (`conseguidos` in green, then today → each certification in order; only the next exam
  has `fecha`, the rest show "Sin fecha"; `url` to its route/catalog). `nombre` is the page title; `descripcion` is
  only documentation (not shown since 2026-12-20).
  First plan: AIF-C01 on Monday 2027-02-22 (moved from 2027-01-11, user's decision 2026-12-26), then "Constancia" from 2027-02-23. A phase can also have `libres` (date →
  reason: rest day, no tasks) and tasks with `"bloque": "aif"` (counted as exam study time).
- **The AIF-C01 phases (`aif-ruta`, `aif-simulacros`) are GENERATED** by `scripts/plan_aif.py` (dry run; `--escribir`
  rewrites them): it walks AI Trainer's AIF-C01 guided route (24 fichas + the 50 AWS Trainer services of `"aws"` in
  `../ai-trainer/data/rutas.json`) and puts every step on a date, exactly 1 h (`MINUTOS_DIA`) of AIF-C01 per study
  day, a domain practice when a domain's fichas are done, half simulacro/repaso to fill a day, then three 2-h
  simulacro days (`MINUTOS_FINAL`, the last weekdays before the exam); free days (`LIBRES`, user's decision
  2026-12-26: all of December, 1 Jan and every weekend) have nothing; English, Italian and a 30-min Gym Trainer
  workout every Monday and Thursday (`ENTRENO_*`, user's decision; also on exam day, which the script writes into
  the `examen` phase's `dias`) are added outside that block. Never edit those phases by hand: change the script and rerun it (also after
  the route changes). Task types `ai-ficha` / `aws-servicio` carry the step `id`.
- **The certifications after AIF-C01 are GENERATED** into the `constancia` phase by `scripts/plan_certs.py`
  (dry run prints sessions and exam date per cert; `--escribir`): from 2027-02-23 (`DESDE`), three 2-h sessions a
  week on **Tue/Wed/Fri** (`DIAS_ESTUDIO`; the days without gym), in the order of `ORDEN` (SAP-C03, CCAO-F, CCDV-F,
  CCAR-F, DVA-C03, CLF-C02; user's decision 2026-12-29: SAP first, then the three Claude ones; `--escribir` also sorts `hitos`). Per cert: new fichas/services, a grouped review of what earlier certs already covered,
  domain practice and practice exams/simulacros that fit 2 h; then **a week of margin** (`MARGEN_SEMANAS`, two for
  SAP-C03; a "ponte al día" task on its study days), the **exam** on the next study day (written into the hito's
  `fecha`) and the next cert from the following study day (user's decision 2026-12-26: "fechas con holgura"). It
  also writes the phase's `semana` (Mon–Fri one English and one Italian lesson, gym Mon/Thu) and `libresSemana`
  (weekends always free, user's decision 2026-12-26); no Tech Trainer/AI route extras and no `progresion` any
  more. Task `bloque` = cert code; `ruta` on `ai-ficha` picks the AI Trainer route; unwritten fichas link to their
  "Próximamente" page. Rerun after AI/AWS Trainer change those certs' content.
- `assets/plan.js` (window.PersonalPlan): calendar with **day / week / month views** navigable back and forward
  (`?vista=dia|semana|mes&fecha=AAAA-MM-DD`; the `data-ir` links change the URL with `history.pushState`, no reload;
  "Hoy" and "Examen" jump there), the AIF-C01 syllabus by date (`#temario`), streak, progress per Trainer and the
  phases. Task types and how each is auto-detected are documented at its top.
- It **reads sibling sites' data files** (same origin): `../ai-trainer/data/{rutas,nodos,certificaciones}.json`,
  `../{english,italian}-trainer/data/lecciones.json`, `../aws-trainer/data/servicios.json` and `../tech-trainer/data/nodos.json` ("Mi progreso en cada Trainer": AWS = guides of the AIF-C01 route passed; Tech = published, evaluable non-AI fichas with their evaluation finished). If those change shape, update `plan.js`. Serve the parent
  folder to test (`python -m http.server 8765` in `kopi/`, open `/personal-trainer/`).
- Styles: `styles.css` = the base of English/Italian Trainer (up to the "Tema" block, copied) + its own theme.

## Kopi account (shared `assets/cuenta.js`)

Same rules as every study site (policy "Progreso solo con cuenta Kopi" in `../kopi-docs/politicas.md`):
`assets/cuenta.js` and `assets/pagina-cuenta.js` are **identical in every study site**, never edit them here only.
`assets/config.js` declares `KOPI_SITIO`: site `personal-trainer`, own key `personal.hechas` (manual ticks,
`{ "AAAA-MM-DD": { "<task id>": true } }`, last 120 days) and **`ajenas`** (read-only) for the other sites'
progress: `tech-spider` (`leidas`, `progreso`), `aws-cert-study` (`simulacros`, `progreso`), `english-trainer`,
`italian-trainer` (`progreso`) and `gym-trainer` (`sesiones`). Without a session the plan can be read, but nothing
can be ticked. Needs `personal-trainer` in `STUDY_SITES` of the three `kopi-study` Lambdas and its `cuenta.html`
in the Cognito App Client `kopi-study-client` callback/logout URLs
(`../kopi-media-admin/documentation/scripts/bootstrap-study-progress.ps1`).

Same nav pattern and closing `.footer-sitios` line as the other sites (policy "Mismo menú y pie").
`aviso-legal.html` must cover anything stored.
"Trainers" dropdown (`.nav-menu`, opened by `assets/nav.js`) just before "Arquitechthor" on every page, with
links to the other six trainers in footer order; when a trainer is added or renamed, update it in all seven
repos.
