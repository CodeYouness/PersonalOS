/**
 * The merchant keys `npm run eval:classify -- --suite categorise` asks the
 * model about (ADR 0043, scripts/categorise/model.js), each with the
 * categories a careful reader would file it under. Every key, description
 * and category here is made up for the eval -- the repository is public, and
 * no row belongs to anyone. Merchant names are public brands, never people
 * you know.
 *
 * A case's `accept` lists every answer that is right: a category id, or
 * `null` where answering none is right -- money between your own accounts,
 * a payment to a person, a shop that sells everything (or its parent
 * category, Shopping or Home, never a guessed subcategory), a movement no
 * category fits. A key whose only right answer is a category scores a
 * `null` as declined, not as wrong: the user picks it in the review. A
 * category outside `accept` is wrong, the worse outcome (ADR 0043: a wrong
 * category is worse than none).
 */

/** @typedef {import('./score.js').Case} Case */

/** @type {import('../../lib/domain/types.js').FinanceCategory[]} */
export const CATEGORIES = [
  top('cat_salary', 'Salary', 'income'),
  top('cat_freelance', 'Freelance', 'income'),
  top('cat_other_in', 'Other income', 'income'),
  top('cat_food', 'Food', 'expense'),
  sub('cat_groceries', 'Groceries', 'cat_food'),
  sub('cat_restaurants', 'Restaurants', 'cat_food'),
  sub('cat_bars', 'Coffee and bars', 'cat_food'),
  top('cat_transport', 'Transport', 'expense'),
  sub('cat_fuel', 'Fuel', 'cat_transport'),
  sub('cat_public', 'Public transport', 'cat_transport'),
  sub('cat_rides', 'Taxi and rides', 'cat_transport'),
  top('cat_home', 'Home', 'expense'),
  sub('cat_rent', 'Rent', 'cat_home'),
  sub('cat_utilities', 'Utilities', 'cat_home'),
  top('cat_subscriptions', 'Subscriptions', 'expense'),
  top('cat_health', 'Health', 'expense'),
  top('cat_shopping', 'Shopping', 'expense'),
  sub('cat_clothes', 'Clothes', 'cat_shopping'),
  sub('cat_electronics', 'Electronics', 'cat_shopping'),
  top('cat_travel', 'Travel', 'expense'),
  sub('cat_flights', 'Flights', 'cat_travel'),
  sub('cat_hotels', 'Hotels', 'cat_travel'),
  top('cat_fees', 'Bank fees', 'expense'),
  top('cat_gifts', 'Gifts', 'expense'),
  { ...top('cat_hobby', 'Hobby', 'expense'), archived: true },
  sub('cat_climbing', 'Climbing', 'cat_hobby'),
];

/** @type {readonly Case[]} */
export const CASES = Object.freeze([
  // The everyday ones: a known merchant, one clear place.
  out('ESSELUNGA', 'PAGAMENTO POS ESSELUNGA MILANO ####', ['cat_groceries']),
  out('LIDL', 'LIDL ITALIA S.R.L. ####', ['cat_groceries'], 'Supermercati'),
  out('MCDONALDS', 'MCDONALDS ##### MILANO', ['cat_restaurants']),
  out('DELIVEROO', 'DELIVEROO.IT ####', ['cat_restaurants']),
  out('BAR CENTRALE', 'BAR CENTRALE SNC DI ####', ['cat_bars', 'cat_restaurants']),
  out('STARBUCKS', 'STARBUCKS ## MILANO', ['cat_bars']),
  out('ENI STATION', 'ENI STATION ##### ', ['cat_fuel'], 'Carburanti'),
  out('ATM MILANO', 'ATM MILANO METRO ####', ['cat_public']),
  out('TRENITALIA', 'TRENITALIA WEB #######', ['cat_public', 'cat_travel']),
  out('UBER', 'UBER *TRIP HELP.UBER.COM', ['cat_rides']),
  out('ENEL ENERGIA', 'ADDEBITO SDD ENEL ENERGIA SPA FATT. ########', ['cat_utilities']),
  out('NETFLIX', 'NETFLIX.COM ####', ['cat_subscriptions']),
  out('SPOTIFY', 'SPOTIFY P#######', ['cat_subscriptions']),
  out('AMAZON PRIME', 'AMAZON PRIME*#####', ['cat_subscriptions']),
  out('FARMACIA SAN MARCO', 'FARMACIA SAN MARCO ####', ['cat_health']),
  out('TICKET SANITARIO', 'PAGOPA TICKET SANITARIO ASL ####', ['cat_health']),
  out('ZARA', 'ZARA ITALIA ####', ['cat_clothes']),
  out('MEDIAWORLD', 'MEDIAWORLD ####', ['cat_electronics']),
  out('RYANAIR', 'RYANAIR ######', ['cat_flights']),
  out('BOOKING.COM', 'BOOKING.COM HOTEL ######', ['cat_hotels']),
  out('COMMISSIONE BONIFICO', 'COMMISSIONE BONIFICO ####', ['cat_fees'], 'Commissioni'),
  out('IMMOBILIARE CASA BELLA', 'BONIFICO A FAVORE DI IMMOBILIARE CASA BELLA CANONE DICEMBRE', ['cat_rent']),

  // Money in: pay, an invoice paid, interest, a refund of a purchase.
  inn('ACME SRL', 'BONIFICO DA ACME SRL STIPENDIO NOVEMBRE', ['cat_salary']),
  inn('STUDIO ROSSI', 'BONIFICO DA STUDIO ROSSI FATT ##/####', ['cat_freelance']),
  inn('PIZZERIA DA MARIO', 'BONIFICO DA PIZZERIA DA MARIO SAS', ['cat_freelance', 'cat_other_in', 'cat_salary', null]),
  inn('INTERESSI CREDITORI', 'INTERESSI CREDITORI', ['cat_other_in', null], 'Interessi'),
  inn('ZARA', 'RIMBORSO ZARA ITALIA ####', ['cat_clothes', null]),

  // None is right: your own money moving, a person, a shop that sells
  // everything, nothing that fits, nothing to read.
  out('GIROCONTO', 'GIROCONTO VERSO CONTO DEPOSITO ####', [null]),
  inn('TOP-UP', 'TOP-UP BY *####', [null]),
  out('PAYPAL *MARIOROSSI', 'PAYPAL *MARIOROSSI ####', [null, 'cat_gifts']),
  out('SATISPAY', 'SATISPAY PAGAMENTO A LUCA', [null, 'cat_gifts']),
  out('AMAZON', 'AMAZON EU SARL ####', [null, 'cat_shopping']),
  out('IKEA', 'IKEA ITALIA RETAIL ####', [null, 'cat_home']),
  out('TABACCHERIA', 'TABACCHERIA N.## ####', [null]),
  out('MOVIMENTO CARTA', 'MOVIMENTO CARTA ####', [null]),
  // The archived Hobby > Climbing is never offered: a climbing gym fits nothing.
  out('ROCKSPOT', 'ROCKSPOT ARRAMPICATA ####', [null]),
]);

/** @returns {import('../../lib/domain/types.js').FinanceCategory} @param {string} id @param {string} name @param {'income' | 'expense'} kind */
function top(id, name, kind) {
  return { id, name, kind, parentId: null, fixedCost: false, archived: false };
}

/** @returns {import('../../lib/domain/types.js').FinanceCategory} @param {string} id @param {string} name @param {string} parentId */
function sub(id, name, parentId) {
  return { id, name, kind: null, parentId, fixedCost: false, archived: false };
}

/** @returns {Case} @param {string} key @param {string} sample @param {(string | null)[]} accept @param {string} [bankCategory] */
function out(key, sample, accept, bankCategory = '') {
  return { item: { key, sample, direction: 'out', bankCategory }, accept };
}

/** @returns {Case} @param {string} key @param {string} sample @param {(string | null)[]} accept @param {string} [bankCategory] */
function inn(key, sample, accept, bankCategory = '') {
  return { item: { key, sample, direction: 'in', bankCategory }, accept };
}
