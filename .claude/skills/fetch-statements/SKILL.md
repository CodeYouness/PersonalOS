---
name: fetch-statements
description: Fetch the movements of chosen months from the Bybit card, Mediolanum, Crédit Agricole, Revolut and Findomestic web apps in the user's signed-in browser, save them as dumps and convert them for the import (ADR 0061). Use when the user asks for the movements of a month or months, or to pull movements from those sites; then continue with update-finances.
---

# Fetch statements

The user names the months; you fetch each source's movements from its own
web app, save them untouched, convert them with `npm run data:convert-dump`,
and hand over to `update-finances` at its step 2. Revolut's own CSV export
(`--format revolut`), downloaded by the user from the app, still works; its
web app is a source here too.

This repository is public. Account numbers, client ids and anything the
pages show stay out of this file, commits and PRs; the user's accounts and
the command each takes are in `<DATA_DIR>/finance/agent-notes.md`.

## Before you start

`<DATA_DIR>` is the directory `DATA_DIR` names in the main checkout's
`.env.local` -- outside the repository once `npm run data:move` has run
(ADR 0085), `data/` until then. Scripts read it from `.env.local` themselves.

- **Months**: `--from YYYY-MM --to YYYY-MM`, both included. "This month" is
  the month of `today()` in `USER_TIMEZONE`. Ask only if the user named none.
- **Browser**: the user's own browser with their sign-ins (Claude in Chrome),
  in a tab you open. **The user signs in; you never type a code, a password
  or a one-time code.** A bank's session may belong to one tab (Mediolanum):
  open the login page in your tab and ask the user to sign in there.
- **Nothing secret leaves the page.** You capture the page's own request
  headers into a page variable and reuse them in the page. Never print a
  header, a token, a cookie or an account id into the conversation; a tool
  that refuses to return such data is right, do not work around it.
- **Saving**: the dump is downloaded by the page (a blob link) to the
  browser's download folder (the notes say which folder that is); downloading
  the user's own data is what they asked for. Then copy it into
  `<DATA_DIR>/finance/` of the main checkout, unchanged.
- **Reading a result**: the page-script tool may return `{}` for an
  `async` expression. Start the work, keep its result in a page variable
  (`window.__dump`, `window.__res`), and read that variable in a second call.

## The recipe, for every source

1. Open the source's movements page and let it load.
2. Install a hook on `XMLHttpRequest` and `fetch` that keeps, for the list
   endpoint below, the URL, the request headers and the body in a page
   variable. Trigger the page's own list call (a filter, "Cerca", "Apply",
   or leaving the movements page and opening it again: the hook survives a
   change of route inside the app, not a reload).
3. Call the same endpoint from the page with those headers, paging as below,
   and collect the API's records as they are. A bank that refuses a replay
   (a one-time request id or code in the headers) is read differently: the
   hook also keeps the response the page itself received, on the XHR's
   `load`, and that response is the dump.
4. Return to the conversation only counts and dates: how many records, the
   first and last day, the months covered.
5. Download `{ "source": "<source>", "fetchedAt": "<ISO now>", "records": [...] }`
   as `<source>_<from>_<to>.json`.
6. `npm run data:convert-dump -- <DATA_DIR>/finance/<dump> --from <m> --to <m>`:
   read the dry run, then again with `--out <DATA_DIR>/finance/<name>`. A problem
   writes nothing: report it, do not edit the dump.
7. Continue with `update-finances` from step 2 (find where the data stops),
   with the account's command from the notes.

## Sources

### Bybit card -- `bybit-card-api`

- Page: `https://www.bybit.eu/en-EU/cards/dashboard/transactions`.
- Endpoint: `POST /x-api/fiat/card/transaction/api/queryUserAssetRecordsV3`,
  body `{ "page": n, "limit": 100 }`, cookies (`credentials: 'include'`),
  headers `Accept` and `Content-Type: application/json`, `platform: pc` (no
  hook needed). Records: `result.data`, newest first; `result.total` is the
  count. Page until every record is read or a page's oldest record
  (`txnTime`, ms) is before the first month.
- Convert gives the card JSON; then `npm run data:convert-bybit -- <it>
  --known <every earlier Bybit CSV>` as `update-finances` step 3 says.
- **Fuel holds**: a pump's pre-authorisation (the merchant and the held
  amount are in the notes) stays pending in the list, which never shows what was finally booked. The card's
  rules skip it and list it: ask the user the booked amount and add
  `"importo_contabilizzato_eur": -<amount>` to that movement in the card JSON
  before `data:convert-bybit --out`. Look first in the data and in the
  earlier card files: a hold already imported at its booked amount is not
  asked again, and its "pending, no booked amount" line is expected.
- The dashboard's spending power is today's: it includes the movements
  after the months fetched, so it checks the account only at today.
- The available balance shows on the card's dashboard; ask or read it, and
  record it in `update-finances` step 6.

### Mediolanum -- `mediolanum-api`

- Login: `https://www.bmedonline.it/v3/app/ib_flutter_app_banca/index.html`
  (a Flutter app). In Brave the "Codice cliente" field may not take focus:
  ask the user to turn Shields off for the site or delete its site data.
  Once in, open the current account (`#/home/account`).
- Endpoint: `GET /v3/api/ib-bff-sb-conti/v1/private/soggetti/<client>/conti/<account>/movimenti`
  -- take the path as the page called it -- with
  `tipologia_movimento=SALDO_MOVIMENTI&flag_movimenti_futuri=false&flag_movimenti_contabillizati=true&flag_calcolo_saldi_totali=true&page=<n>&size=100`
  and the captured headers. Records: `data.elencoMovimenti`, newest first;
  stop at a short page. It returns the whole history: the months are chosen
  by the conversion.
- **Pages start at 1.** `page=0` and `page=1` return the same first 100
  records, so a loop from 0 repeats them and the conversion refuses the file
  ("the bank id ... is also on line N"). Start at 1; before saving, check
  that the count of distinct `idMovimento` equals the count of records.
- Check: over the whole history, the records' `importo` add up to the
  account's balance on the page.

### Crédit Agricole -- `credit-agricole-api`

- Page: `https://nowbanking.credit-agricole.it/#/accounts` (Lista
  movimenti). A promotional popup may cover it after login: close it.
- Endpoint: `POST /API/BankAccount/Activities/GetMovementsList`, body
  `{ "MaxRecords": 5000, "DateStart": "<first day>T00:00:00+01:00", "DateStop": "<last day>T00:00:00+01:00", "Cause": "" }`,
  the captured headers less `request-id`, `traceparent` and
  `x-correlation-id`. Records: `movements`, newest first, with the balance
  after each. The bank keeps about two years online.
- Check: the newest record's `finalBalance` is the account's balance
  (`GET /API/BankAccount/Balance/GetBalance`, as the page calls it).

### Revolut -- `revolut-api`

- Page: `https://app.revolut.com/home`, then "Visualizza tutto" under the
  transactions.
- Endpoint: `GET /api/retail/user/current/transactions/last?to=<ms>&count=100`
  with the page's own headers (no `internalPocketId`: every product at once).
  Records: the array itself, newest first, a page may hold a few more than
  `count`. Page by setting `to` to the oldest `startedDate` read, keeping
  each `id`+`legId` once, until a page's oldest is before the first month.
  Fetch a few days before the first month too: interest's tax is read from
  the balance before it.
- The conversion writes the rows of the app's export, which is what the
  movements already imported came from: their identity hashes the start,
  the amount, `Tipo` and `Descrizione`, so each is written as the export
  does. A record whose shape the export is not known to write (a currency
  exchange, a product other than the current account and the deposit) is a
  problem: download that month's CSV from the app instead, or add the shape
  with a test after comparing it with an export of the same movements.
- Then `npm run data:import-statement` with the account's command from the
  notes, as for the CSV export.

### Findomestic -- no converter yet

- Page: `https://secure.findomestic.it/banking/digitalbank/app/LoginNewSelection`,
  then the current account's "Lista movimenti" (the last three months).
- Endpoints the page calls: `GET /digitalbank/transaction/rest/transaction/V2/transactions`,
  with `.../V2/findPagination` and `.../V2/unaccountedTransactions` beside
  it, with opaque query parameters and per-call headers. A replay from the
  page answered 503, and after it the page's own calls answered 503 too
  ("disservizio") for a while: do not replay, read the page's own response
  (step 3).
- The records' fields are not known yet, so `findomestic-api` is not a
  source of `data:convert-dump`. Next time the page answers: save the
  response the page received as the dump, add the source to
  `scripts/statement-import/convert/api-dump.js` with a test, writing
  `bank-normalised-signed` rows whose `causale` and `descrizione` are the
  ones already imported (the notes list them), or every movement comes in a
  second time.
- Until then: a `bank-normalised-signed` CSV with the rows as the page
  lists them (day, signed amount, description, the balance after), imported
  with `--account "Findomestic"`.

## When a recipe breaks

The endpoints are the banks' own and undocumented. When one returns nothing
or an error, read the page's requests again (`read_network_requests`), find
the call that lists movements, and update this file in the same branch as
any converter change. If a record's fields changed, the converter reports a
problem per record: fix `scripts/statement-import/convert/api-dump.js` with a
test, never the dump.
