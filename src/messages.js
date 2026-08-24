'use strict';

/**
 * Mensajes motivacionales (se muestran grandes mientras suena la alarma y cada
 * vez que el usuario intenta salir) y frases que hay que escribir a mano para
 * poder cerrar la alarma en modo kiosco.
 */

const MESSAGES = [
  '¡Arriba! Tus objetivos no se van a cumplir solos.',
  'Cada mañana que ganas es un paso más cerca de tu meta.',
  'El que madruga, construye el futuro que quiere.',
  'No naciste para quedarte en la cama. Levántate y demuéstralo.',
  'Disciplina es hacer lo que hay que hacer, aunque no apetezca.',
  'Hoy es el día. Mañana es la excusa de los que no llegan.',
  'Tu yo del futuro te está mirando. No le falles.',
  'El dolor de levantarse dura un minuto. El de rendirse, toda la vida.',
  'Los sueños se persiguen despiertos, no dormidos.',
  'Un pequeño esfuerzo ahora, una gran diferencia después.',
  'La comodidad es el enemigo del progreso. ¡Muévete!',
  'Nadie recuerda a quien se quedó durmiendo. Levántate y lucha.',
  'La motivación te arranca, la disciplina te mantiene. Empieza YA.',
  'Cada segundo que dudas es un segundo que regalas a tu competencia.',
  'Hazlo por la persona en la que quieres convertirte.',
  'El éxito ama a los que se levantan cuando cuesta.'
];

// Frases que el usuario debe escribir a mano para desbloquear la salida.
// Deben ser lo bastante largas como para obligarte a espabilar.
const EXIT_PHRASES = [
  'Hoy me levanto y lucho por mis objetivos',
  'Soy más fuerte que mi cansancio',
  'La disciplina me acerca a mis sueños',
  'No me rindo, hoy doy lo mejor de mi',
  'Cada dia construyo la vida que quiero',
  'Me levanto ahora porque mi futuro importa',
  'El esfuerzo de hoy es la victoria de mañana',
  'Elijo la accion antes que la comodidad'
];

function pick(list) {
  // Sin Math.random en el índice fijo: mezclamos con el reloj para variar.
  const i = Math.floor(Math.random() * list.length);
  return list[i];
}

module.exports = { MESSAGES, EXIT_PHRASES, pick };
