/**
 * The check-in form (ADR 0111): one screen, sent once. The page holds nothing
 * of anybody's: what it asks arrives with the button that opened it, and what
 * it is told leaves through Telegram. It makes no request of its own.
 */

import { daysAt, fits, messageOf, questionsOn, readPayload } from './answers.js';

/** What Telegram's script puts on the page. */
const telegram = /** @type {any} */ (window).Telegram?.WebApp;
const root = /** @type {HTMLElement} */ (document.getElementById('form'));

/** What an area may be given, in minutes: every half hour up to sixteen hours. */
const CHOICES = Array.from({ length: 33 }, (_, index) => index * 30);

/**
 * An element, its attributes and what is in it. Text goes in as text, never
 * as markup.
 *
 * @param {string} tag
 * @param {Record<string, any>} [attributes] `on...` is a listener
 * @param {...(Node | string)} children
 * @returns {HTMLElement}
 */
function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value);
  }
  node.append(...children);
  return node;
}

/**
 * Buttons of which at most one is chosen; a second tap takes it back.
 *
 * @template T
 * @param {string} label
 * @param {[value: T, name: string][]} choices
 * @param {T | null} chosen
 * @param {(value: T | null) => void} choose
 * @param {{ keep?: boolean }} [options] `keep`: one is always chosen
 */
function chips(label, choices, chosen, choose, { keep = false } = {}) {
  const buttons = choices.map(([value, name]) => el('button', {
    type: 'button',
    'aria-pressed': String(value === chosen),
    onclick: () => {
      chosen = value === chosen && !keep ? null : value;
      buttons.forEach((button, index) => button.setAttribute('aria-pressed', String(choices[index][0] === chosen)));
      choose(chosen);
    },
  }, name));
  return el('div', { class: 'chips', role: 'group', 'aria-label': label }, ...buttons);
}

/** @param {number} minutes */
const spoken = (minutes) => minutes === 0 ? 'Niente' : [Math.floor(minutes / 60) > 0 ? Math.floor(minutes / 60) + 'h' : '', minutes % 60 > 0 ? (minutes % 60) + 'm' : ''].filter(Boolean).join(' ');

/** @param {string} title @param {...(Node | string)} children */
const section = (title, ...children) => el('section', {}, el('h2', {}, title), ...children);

/** @param {string} day */
const dated = (day) => day.slice(8) + '/' + day.slice(5, 7);

/** @param {import('./answers.js').Payload} payload */
function start(payload) {
  const now = daysAt(payload.z);
  let day = now.opensOn;
  /** @type {Set<string>} */
  let done = new Set();
  /** @type {string | null} */
  let reason = null;
  /** @type {Record<string, string | null>} */
  let appointments = {};
  /** @type {number | null} */
  let mood = null;
  /** @type {number | null} */
  let energy = null;
  /** @type {Record<string, number>} */
  const time = {};
  let noTime = false;

  const note = /** @type {HTMLTextAreaElement} */ (el('textarea', { id: 'note', rows: '3', 'aria-label': 'Note' }));
  const problem = el('p', { class: 'problem', role: 'alert' });
  const byDay = el('div', {});

  /** The part that depends on the day: a habit for Mondays is asked on Mondays. */
  function drawDay() {
    const asked = questionsOn(payload, day, now);
    done = new Set();
    reason = null;
    appointments = {};
    const reasons = el('div', {},
      el('p', { class: 'hint' }, 'Perché le altre no? Il motivo vale per tutte.'),
      chips('Motivo', payload.r, reason, (value) => { reason = value; }));
    const showReasons = () => { reasons.hidden = done.size === asked.habits.length; };

    byDay.replaceChildren(
      ...(asked.habits.length === 0 ? [] : [section('Cosa hai fatto?',
        ...asked.habits.map(([key, label, , target]) => el('label', { class: 'row' },
          el('input', {
            type: 'checkbox',
            onchange: (/** @type {any} */ event) => {
              if (event.target.checked) done.add(key);
              else done.delete(key);
              showReasons();
            },
          }),
          el('span', {}, label + (target === null ? '' : ' (' + target + ')')))),
        reasons)]),
      ...(asked.appointments.length === 0 ? [] : [section("Com'è andata?",
        ...asked.appointments.map(([key, , begins, title]) => {
          const text = /** @type {HTMLInputElement} */ (el('input', {
            type: 'text',
            'aria-label': 'Nota su ' + title,
            placeholder: 'Scrivi una nota',
            oninput: () => {
              if (text.value.trim() === '') delete appointments[key];
              else appointments[key] = text.value;
              nothing.replaceChildren(...none());
            },
          }));
          const none = () => [chips('Niente da annotare su ' + title, /** @type {[true, string][]} */ ([[true, 'Niente da annotare']]), key in appointments && appointments[key] === null ? true : null, (value) => {
            text.value = '';
            if (value === null) delete appointments[key];
            else appointments[key] = null;
          })];
          const nothing = el('div', {}, ...none());
          return el('div', { class: 'appointment' }, el('p', {}, begins + ' ' + title), text, nothing);
        }))])
    );
    showReasons();
  }

  const scale = /** @type {[number, string][]} */ ([1, 2, 3, 4, 5].map((value) => [value, String(value)]));

  const declareNone = el('div', {});
  const drawNone = () => declareNone.replaceChildren(chips('Nessun tempo', /** @type {[true, string][]} */ ([[true, 'Niente da dichiarare']]), noTime ? true : null, (value) => {
    noTime = value === true;
    if (noTime) for (const empty of clear) empty();
  }));
  /** @type {(() => void)[]} */
  const clear = [];
  const rows = payload.t.map(([area, name]) => {
    const select = /** @type {HTMLSelectElement} */ (el('select', {
      onchange: () => {
        time[area] = Number(select.value);
        if (noTime && time[area] > 0) { noTime = false; drawNone(); }
      },
    }, ...CHOICES.map((minutes) => el('option', { value: String(minutes) }, spoken(minutes)))));
    clear.push(() => { select.value = '0'; time[area] = 0; });
    return el('label', { class: 'row' }, el('span', {}, name), select);
  });

  function send() {
    const { habits } = questionsOn(payload, day, now);
    const message = messageOf({
      day, done: [...done], left: habits.map(([key]) => key).filter((key) => !done.has(key)), reason, appointments, mood, energy, time, noTime, note: note.value,
    });
    if (message === null) { problem.textContent = 'Non hai ancora risposto a niente.'; return; }
    if (!fits(message)) { problem.textContent = 'Il testo è troppo lungo. Accorcialo e riprova.'; return; }
    problem.textContent = '';
    telegram.sendData(message);
  }

  drawDay();
  drawNone();
  root.replaceChildren(
    el('h1', {}, 'Check-in'),
    chips('Giorno', /** @type {[string, string][]} */ ([[now.yesterday, 'Ieri ' + dated(now.yesterday)], [now.today, 'Oggi ' + dated(now.today)]]), day, (value) => {
      day = value ?? now.today;
      drawDay();
    }, { keep: true }),
    byDay,
    section("Com'è andata la giornata?", chips('Umore da 1 a 5', scale, mood, (value) => { mood = value; })),
    section('Quanta energia avevi?', el('p', { class: 'hint' }, 'Facoltativa.'), chips('Energia da 1 a 5', scale, energy, (value) => { energy = value; })),
    section('Dove è andato il tempo?', ...rows, declareNone),
    section('Vuoi aggiungere qualcosa?', note),
    problem,
    el('button', { type: 'button', class: 'send', onclick: send }, 'Invia'),
    el('p', { class: 'hint' }, 'Quello che lasci vuoto non cambia niente. Il bot conferma quando il Mac ha salvato.')
  );
}

const payload = readPayload(location.hash);
if (payload === null || telegram === undefined) {
  root.replaceChildren(el('h1', {}, 'Check-in'), el('p', {}, 'Apri il modulo dal pulsante Check-in nella chat. Se lo hai già fatto, scrivi /checkin al bot per avere un pulsante nuovo.'));
} else {
  telegram.ready();
  telegram.expand();
  start(payload);
}
