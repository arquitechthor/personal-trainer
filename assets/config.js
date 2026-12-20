/** Cuenta Kopi de Personal Trainer (assets/cuenta.js, común a las webs de estudio). Se declara antes de cargar cuenta.js. */
window.KOPI_SITIO = {
  site: 'personal-trainer',            // {site} de la API (STUDY_SITES en kopi-media-admin)
  nombre: 'Personal Trainer',
  claves: { hechas: 'personal.hechas' },
  // Progreso de los otros Trainers, solo lectura (nombre en la API de cada web).
  ajenas: {
    'spider.leidas': { site: 'tech-spider', clave: 'leidas' },
    'spider.progreso': { site: 'tech-spider', clave: 'progreso' },
    'aws.simulacros': { site: 'aws-cert-study', clave: 'simulacros' },
    'aws.progreso': { site: 'aws-cert-study', clave: 'progreso' },
    'english-trainer.progreso': { site: 'english-trainer', clave: 'progreso' },
    'italian-trainer.progreso': { site: 'italian-trainer', clave: 'progreso' },
    'gym.sesiones': { site: 'gym-trainer', clave: 'sesiones' },
  },
  eventoSincronizado: 'personal:sincronizado',
};
