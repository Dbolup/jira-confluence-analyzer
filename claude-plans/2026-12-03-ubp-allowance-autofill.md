# Usage panel: fill allowances from plan and user count

- **Date:** 2026-12-03
- **Status:** Implemented
- **Trigger:** The user asked what to enter in "Automation allowance" and "Rovo allowance", then asked for plan + user-count auto-fill.

## Goal
In the Run step's "Usage-based pricing" panel, choosing a plan and entering the licensed user count fills the automation-steps, Rovo-credits and Assets allowance boxes. Values stay editable: the customer's Usage page remains the authority, since allowances pool across every product subscription.

## Allowances used
| Plan | Automation steps / month | Rovo credits / user / month (Jira / Confluence) | (Teamwork / Service Collection) | Assets objects (org) |
|---|---|---|---|---|
| Free | 150 per subscription | — (left blank) | — | — (left blank) |
| Standard | 400 × users | 25 × users | 250 × users | 5,000 |
| Premium | 750 × users | 70 × users | 700 × users | 50,000 |
| Enterprise | 1,000 × users | 150 × users | 1,500 × users | 500,000 |

Sources: Atlassian's Jira pricing page (automation steps); consistent third-party sources for the Rovo per-user credits (Atlassian's allowance page couldn't be read directly); the existing Assets figures.

## Proposed changes
| File | Change |
|---|---|
| `public/js/usageExports.js` | New pure `allowancesFor(plan, users, collection)`, returning `{ steps, credits, objects }` (null where not applicable), with the table above as a commented constant. |
| `public/discovery.html` | New row above the allowance boxes: **Plan** (Free / Standard / Premium / Enterprise), **Licensed users**, and a **"Includes a Teamwork or Service Collection"** checkbox (10× Rovo credits). Any change fills the three allowance boxes and the Assets plan select. The boxes stay editable, with a hint: "Pooled across all product subscriptions: if the organisation has several, add their users or use the figures on its Usage page." |
| `public/js/usageExports.test.js` | Tests for `allowancesFor`: each plan, Free's flat steps, Collection ×10, missing/zero users. |

## Risks
- The figures can change. They live in one constant with a comment naming the source and date, and the boxes stay editable.
- Several subscriptions with different plans or user counts can't be represented by one plan + count. The hint says so, and the Usage page figure remains the recommended input.

## Verification
`npm test`; drive the panel in headless Chrome (choose plan, enter users, check the boxes fill and stay editable).

## Verification results
- `npm test`: 158 pass (new `allowancesFor` test: each plan, Free's flat 150 steps, Collection ×10, missing users, no plan).
- Panel driven in headless Chrome: Standard + 71 users fills 28,400 steps / 1,775 credits / 5,000 objects (and sets the Assets plan); ticking the Collection box gives 17,750 credits; a manual edit afterwards (30,000 steps) is what gets sent.
