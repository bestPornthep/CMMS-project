# Spec — Spare part link (Inventory → CMMS PM)

## Goal
Let engineers pick real spare parts from the Inventory system (`C:\workspace\EN_INVENTORY_MANAGEMENT_SYSTEM`) when creating a PM, and let technicians see those parts with live stock and storage locations while doing the task. Phase 1 is **read-only**: CMMS never writes to Inventory and never deducts stock.

## Decisions (from grilling)
| # | Topic | Decision |
|---|---|---|
| 1 | Scope | Read-only. Pick parts at PM creation; show stock and locations. No stock deduction. |
| 2 | Integration | CMMS backend calls the Inventory API and relays to the frontend. The frontend never calls Inventory directly. |
| 3 | Auth | Inventory adds an API key (Inventory side, owned by the user, out of this repo). CMMS sends it from an env var. Header name and exposed endpoints are TBD from the user. |
| 4 | Stored data | `partId` + snapshot (`partNumber`, `description`) + `quantity`. Stock and locations are fetched live. |
| 5 | Legacy data | `partsRequired` accepts both free-text strings (shown as "not linked") and linked objects. No DB migration. |
| 6 | UI | Create PM (picker), Approvals (display), technician work view (display with live stock). Out of scope: editing parts of an existing PM, Master Plan diff/audit of part changes. |
| 7 | Search | Always searches the whole Inventory catalog. No asset ↔ machine mapping. |
| 8 | Inventory down | Create PM falls back to free-text entry. Live stock/location shows "unavailable" for that part only; the page keeps working. |
| 9 | Permissions | Part search endpoint: `admin/manager/engineer` only (technician gets 403). Live stock for parts on a task the user can already see: all roles. |
| 10 | Stock shown | Inventory `current_stock` and storage locations only. No SAP stock. No link out to Inventory. |

## Data shape
`partsRequired` item (union, stored as JSON in `cmms_pm_schedules.parts_required` / `cmms_pm_tasks.parts_required`):
- legacy: `string`
- linked: `{ partId, partNumber, description, quantity }`

`partsUsed` is unchanged in this phase.

## Backend (CMMS)
- Inventory client service: base URL and API key from env; timeout; maps Inventory failures to a clear "unavailable" result instead of a 500.
- `GET /parts/search?q=` — roles `admin/manager/engineer`; proxies Inventory `GET /api/parts` (search, limit).
- `GET /parts/stock?ids=` — any authenticated role; returns live `current_stock` and locations for the given part ids, per-part "unavailable" on failure.
- DTOs (`create-pm-task.dto.ts`, `masterplan.util.ts`, `draft-pm-types.controller.ts`, `pm-tasks.controller.ts`) accept the union and validate linked items (`partId` present, `quantity` positive integer).
- Docs in `.github/instructions/backend.instructions.md`.

## Frontend
- `pm.model.ts`: `PartRef` type; `partsRequired` becomes `(string | PartRef)[]`.
- `api.service.ts`: `searchParts()`, `getPartsStock()`.
- Create PM: part picker (debounced search, quantity, stock hint); on Inventory failure show a notice and allow free-text entry.
- Approvals: render linked and legacy parts (replace `.join(', ')`).
- Technician work view: list parts with quantity, live stock, locations; "not linked" label for legacy items; "unavailable" when stock fetch fails.
- i18n keys in `translation.service.ts`.

## Testing
- Backend: unit specs with a mocked Inventory client (search, stock, failure, role 403, DTO validation).
- Frontend: specs against a fake Inventory API (same pattern as `master-plan-api.fake.ts`). No spec calls a live system.

## Phase 2 decisions (withdrawals for PM tasks)
- Stock is reduced **once, by Inventory, at issue time**. The Issue transaction carries the CMMS task id in `reference_number`. CMMS never deducts and never writes to Inventory.
- CMMS **pulls**: it reads transactions filtered by `reference_number` when a task is opened (PM Record page). No webhook.
- CMMS only displays used vs planned (display only, no warning or blocking). Usage is computed live from Inventory on every read and never stored, so no `transaction_id` bookkeeping is needed; `computePartUsage` still skips a repeated `transaction_id`.
- Inventory `transaction_type` values are lowercase `issue`, `return`, `receive`, `return_out`, `adjustment` (compare case-insensitively). Only `issue` (+) and `return` (−) count; there is no "Adjust" type.
- Net used per part = sum(issue) − sum(return). Parts issued for a task but not in its plan are listed separately.
- Built: a read-only CMMS lookup `GET /api/v1/pm-tasks/lookup/:id` → `{ exists, taskId?, title?, status? }` and a picker search `GET /api/v1/pm-tasks/search?q=&limit=` → `{ tasks: [{ taskId, title, status, machine, dueDate }] }` (open tasks only), behind a separate inbound `X-API-Key` guard (`InboundApiKeyGuard`, env `INVENTORY_INBOUND_API_KEY`, constant-time compare; no key configured → always 401). Unknown id is `200 { exists: false }`. See `docs/inventory_api_for_cmms.md` section 7.
- Not decided yet: UI for the confirmation step, what to do when issued quantity differs from the plan, reference format validation.

## Step–part photo rule
- A checklist step may link to Inventory-linked parts of the plan (`partIds`). Free text cannot be linked.
- A linked step always requires a photo and its camera toggle is locked; the stored `requiresPhoto` is not overwritten, so unlinking restores it.
- Backend: `partIds` must be in the plan's linked parts (400 otherwise); at technician submit (`Pending Approval`) a part step without a photo is a 400. A step counts as a part step if the submitted or the stored step has `partIds`, so dropping `partIds` does not bypass the rule. The manual flag stays frontend-only.
- Removing a part from the plan clears its links (frontend warns which steps); the series cascade strips stale links on in-flight tasks.
- Templates store no links.

## Out of scope (phase 1)
Stock deduction / `partsUsed` integration, editing parts of an existing PM, Master Plan diff/audit of part changes, asset ↔ machine mapping, SAP stock, link to Inventory, migrating legacy free-text.

## Open items
- Inventory API key: header name and which endpoints it unlocks (user will provide).
- Inventory base URL per environment.
