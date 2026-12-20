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
  First plan: AIF-C01 on 2027-01-11 (sprint → simulacros week → exam day) then "Constancia" from 2027-01-12.
- `assets/plan.js` (window.PersonalPlan): today, the week, streak, progress per Trainer and the phases. Task types
  and how each is auto-detected are documented at its top. `?fecha=AAAA-MM-DD` shows another day.
- It **reads sibling sites' data files** (same origin): `../ai-trainer/data/{rutas,nodos,certificaciones}.json`
  and `../{english,italian}-trainer/data/lecciones.json`. If those change shape, update `plan.js`. Serve the parent
  folder to test (`python -m http.server 8765` in `kopi/`, open `/personal-trainer/`).
- Styles: `styles.css` = the base of English/Italian Trainer (up to the "Tema" block, copied) + its own theme.

## Kopi account (shared `assets/cuenta.js`)

Same rules as every study site (policy "Progreso solo con cuenta Kopi" in `../kopi-docs/politicas.md`):
`assets/cuenta.js` and `assets/pagina-cuenta.js` are **identical in every study site**, never edit them here only.
`assets/config.js` declares `KOPI_SITIO`: site `personal-trainer`, own key `personal.hechas` (manual ticks,
`{ "AAAA-MM-DD": { "<task id>": true } }`, last 120 days) and **`ajenas`** (read-only) for the other sites'
progress: `tech-spider` (`leidas`, `progreso`), `aws-cert-study` (`simulacros`), `english-trainer`,
`italian-trainer` (`progreso`) and `gym-trainer` (`sesiones`). Without a session the plan can be read, but nothing
can be ticked. Needs `personal-trainer` in `STUDY_SITES` of the three `kopi-study` Lambdas and its `cuenta.html`
in the Cognito App Client `kopi-study-client` callback/logout URLs
(`../kopi-media-admin/documentation/scripts/bootstrap-study-progress.ps1`).

Same nav pattern and closing `.footer-sitios` line as the other sites (policy "Mismo menú y pie").
`aviso-legal.html` must cover anything stored.
