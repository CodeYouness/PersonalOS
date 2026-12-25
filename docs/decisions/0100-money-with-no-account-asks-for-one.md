# 0100. Money with no account asks for one

- **Status** accepted
- **Date** 2026-12-25
- **Builds on** [0080](0080-money-read-off-a-sentence-is-proposed-not-spent.md), [0026](0026-a-finance-capture-files-a-transaction.md)

## Context

A sentence that names an amount and no account lands on the default account
(ADR 0026). With no default account the action refused it, and because a
proposal was checked as if it were being made (ADR 0080), the proposal was
refused too. The capture and its memory stayed, but Finances never heard of
the amount. Someone who uses several accounts has no reason to choose a
default one.

## Decision

- **A proposal may be kept with no account.** An action may define
  `parseProposal`, looser than `parse`; the two money actions
  (`capture.expense`, `expense.record`) leave out only the account. An
  amount is still required.
- **The row on Home asks which account**, among those that are open and
  valued by balance, and Accept waits for it. The choice is sent as
  `{ accountId }` to `POST /api/actions/[id]/accept` and checked by the
  action. Whether to ask is derived on each read: a default account chosen
  since answers it.
- **What the rules read is proposed too when there is no account.** With one,
  it is filed at once, as before.

## Alternatives considered

- **Filing it on the account used most.** It would be a guess, and a wrong
  balance looks as sure as a right one. ADR 0018's posture is not to invent.
- **Requiring a default account.** It asks for a setting before the first
  sentence, and files on the wrong account whenever another one was used.

## Consequences

- Accepting from the check-in's receipt, which has no picker, is refused with
  the reason, and the proposal stays on Home.
- Refile into `finance` with no account still files no transaction.
- Captures filed before this are not read again.
