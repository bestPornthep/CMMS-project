# Inventory API support requested by CMMS (spare part link)

**From:** CMMS team (AssetIntel CMMS) **To:** Inventory team (`EN_INVENTORY_MANAGEMENT_SYSTEM`)

## Why
CMMS will let engineers pick real spare parts from Inventory when creating a PM, and let technicians see those parts with live stock and storage locations while doing the task. Phase 1 is **read-only**: CMMS never writes to Inventory and never deducts stock.

CMMS calls Inventory **server-to-server** from its backend. The browser never calls Inventory, so no CORS change is needed.

## 1. API key authentication (required)
- New middleware reads header `X-API-Key` and compares it, in constant time, with env var `CMMS_API_KEY`.
- If `CMMS_API_KEY` is not set, reject every request that uses a key. Never fall open.
- A request authenticated by key may only call the **GET** endpoints whitelisted in section 2. Any other route or method (users, auth, transactions, POST/PUT/DELETE, ...) must return `403`.
- Missing or wrong key returns `401`.
- The header name is negotiable. Tell CMMS if the team prefers another one.

## 2. Endpoints open to the key
| Endpoint | Status | Used for |
|---|---|---|
| `GET /api/parts?search=&limit=` | exists | Search parts when creating a PM |
| `GET /api/health` | exists (public) | CMMS checks that Inventory is reachable |
| `GET /api/parts/stock?ids=1,2,3` | **new** | Live stock and storage locations for several parts in one call |

Why the new endpoint: the technician view shows several parts at once. Without a batch call CMMS has to call `GET /api/parts/{id}/locations` once per part, which is slower and needs more routes opened to the key. If you do not want a new endpoint, open `GET /api/parts/{id}` and `GET /api/parts/{id}/locations` to the key instead and CMMS will call them per part.

### `GET /api/parts/stock?ids=1,2,3`
Response, one item per requested id:
```json
{
  "parts": [
    {
      "part_id": 123,
      "found": true,
      "current_stock": 12,
      "unit": "pcs",
      "locations": [
        { "location_name": "WH-A", "storage_detail": "Shelf 3", "quantity": 8 }
      ]
    },
    { "part_id": 999, "found": false }
  ]
}
```
- Unknown or inactive ids return `found: false`. Do not fail the whole request with 404.
- Cap `ids` (for example 100) and return `400` above the cap.
- Locations come from `PartLocations` (joined to `Locations` for `location_name`). SAP rows are not needed.

## 3. Fields CMMS reads from `GET /api/parts`
`part_id`, `part_number`, `description`, `unit`, `current_stock`. All already exist on `Part`. SAP fields (`sap_*`) are not used.

By default the list should exclude inactive parts (the existing `include_inactive` option already covers this).

## 4. Deployment notes
- The CMMS backend host must be able to reach the Inventory backend (host and port per environment).
- WebSocket is not needed.
- To rotate the key, change `CMMS_API_KEY` on Inventory and the matching env var on CMMS, then restart both.

## 5. What CMMS needs back
1. Final header name (if not `X-API-Key`).
2. Inventory base URL for dev and production.
3. Whether `GET /api/parts/stock` will be built, or the per-part fallback in section 2.
4. Confirm that `current_stock` is the number to show as "stock on hand". CMMS plans to use `current_stock`, not `local_stock`, which looks like a trigger-maintained sum of the Local location rows.

*(Items 1–4 are answered: `X-API-Key`, `http://10.144.15.76/api`, `/api/parts/stock` built and working.)*

## 6. Phase 2: withdrawals for PM tasks (no double deduction)
Rule: **stock is reduced once, by Inventory, when a part is issued.** CMMS never writes to Inventory and never deducts. When a person issues a part for a PM, they enter the CMMS task id (for example `PM-THC-P1-01-1m-01`) as the transaction `reference_number`. At open/complete time CMMS reads those issues and only marks them as used.

Requested from Inventory:
1. Open `GET /api/transactions` to the API key (read-only, exact path), with a new filter `reference_number=<task id>` (exact match, case-insensitive). Combine with the existing `transaction_type` and `part_id` filters.
2. Each item must include `transaction_id`, `part_id`, `part_number`, `transaction_type` (Issue / Return / Adjust), `quantity`, `reference_number`, `transaction_date`, `employee_name`.
3. Return rows that reference the same task must also be readable, so CMMS can work out the net quantity (issued minus returned).
4. Optional but recommended: make the reference easier to get right (for example a prefix check or a "PM task" reference field), because `reference_number` is free text today and a typo breaks the match.

---

## Reply from the Inventory team (2026-12-07)

Deployed to production on 2026-12-07 (key handed over privately).

### Answers to section 5
1. **Header name:** `X-API-Key` (unchanged).
2. **Base URL:** production `http://10.144.15.76:8092` (direct, preferred for server-to-server calls); the same API is proxied at `http://10.144.15.76/api/...`, which CMMS uses. Dev: `http://localhost:5003` (`cargo run`) or `http://localhost:5001` (docker-compose).
3. **`GET /api/parts/stock` is built.** `GET /api/parts/{id}` and `/api/parts/{id}/locations` stay closed to the key.
4. **Show `current_stock`.** It is the stock on hand (sum of Local location rows, or the value on the part when it has no location rows). SAP stock is never included.

### Behaviour as built
- Wrong, empty or unconfigured key → `401`. With a valid key only `GET` on `/api/health`, `/api/parts` and `/api/parts/stock` is allowed; everything else → `403`.
- `GET /api/parts` returns `{ "parts": [...], "total": n }`. `search` matches `part_number`, `description`, `category` (case-insensitive). `limit` default 100, max 500. Inactive parts are excluded.
- `GET /api/parts/stock?ids=`: one item per unique id in request order; unknown or inactive id → `{ "part_id", "found": false }`; missing ids, a non-integer id or more than 100 ids → `400`.
- **Locations fallback:** when a part has no Local `PartLocations` rows (all 27 in-stock parts on 2026-12-07), `locations` holds one entry built from the part's own `location` / `storage_detail` with `quantity = current_stock`. `location_name` and `storage_detail` can be `null`.

---

## Reply from the Inventory team (2026-12-08), Phase 2

Live in production since 2026-12-08 at `http://10.144.15.76/api/transactions`. No transaction with a reference exists yet.

### `GET /api/transactions` as built
Call: `GET /api/transactions?reference_number=PM-THC-P1-01-1m-01` with header `X-API-Key`.

| Query parameter | Rule |
|---|---|
| `reference_number` | **Required with the key** (missing or blank → `400`). Exact match, ignores case and leading/trailing spaces. |
| `transaction_type` | Optional, case-insensitive; unknown value → `400`. |
| `part_id` | Optional integer. |
| `limit` | Optional. Default 100, max 500. Newest first. |

- Only the exact path `/api/transactions` is open to the key. `/api/transactions/{id}`, `/api/transactions/stats/summary` and any write → `403`.
- Response: a bare JSON array, `[]` when nothing matches. Items carry `transaction_id`, `part_id`, `part_number`, `transaction_type`, `quantity`, `reference_number`, `transaction_date`, `employee_name` plus extra fields to ignore.
- `transaction_date` is Asia/Bangkok (+07:00) local time **without** an offset, e.g. `"2026-12-08T09:15:30.123"`.
- `employee_name` falls back to the employee record and can be `null` only if neither exists.

### `transaction_type` values
There is no "Adjust" type. Compare case-insensitively (a few old rows are capitalised).

| Value | Meaning | For CMMS |
|---|---|---|
| `issue` | Part taken out of stock | Counts as used (+) |
| `return` | Part brought back to stock | Subtract (−) |
| `receive` | Goods received | Ignore |
| `return_out` | Returned to the supplier | Ignore |
| `adjustment` | Stock-count correction | Ignore |

**Net used per task and part = sum(`issue` quantity) − sum(`return` quantity).** Quantities are always positive. One query per task returns both kinds.

### Getting the reference right
- Matching ignores case and surrounding spaces; new references are stored trimmed.
- The Scanner field "Work Order / PM Task ID (Optional)" is now saved as `reference_number`, and the issue forms show the hint "For a CMMS PM task, enter the exact task ID".
- Not done: a `PM-` prefix check (the field also holds free-text references such as PO numbers) and a dedicated PM-task field validated against CMMS. The latter needs a read-only CMMS lookup (for example `GET /api/pm-tasks/{id}` → exists / title); it is on the Inventory backlog.

## 7. CMMS → Inventory: PM task lookup (built on the CMMS side)
Read-only check so Inventory can validate a task id before saving it as `reference_number`.

`GET {CMMS base}/api/v1/pm-tasks/lookup/{taskId}` with header `X-API-Key: <inbound key>`.

| Case | Response |
|---|---|
| Task exists | `200 { "exists": true, "taskId": "PM-THC-P1-01-1m-01", "title": "Monthly check", "status": "Pending" }` |
| Unknown id (typo) | `200 { "exists": false }` |
| Blank or longer than 100 characters | `200 { "exists": false }` |
| Missing, empty or wrong key, or key not configured in CMMS | `401` |

- Surrounding spaces in `{taskId}` are trimmed. Use the returned `taskId` as the canonical spelling.
- Case sensitivity follows the CMMS database collation, so do not rely on it; compare with the returned `taskId`.
- Only the exact path above accepts this key. Every other CMMS route still needs a user JWT.
- The key is a **separate** secret from the one CMMS uses to call Inventory. CMMS keeps it in env `INVENTORY_INBOUND_API_KEY`; generate a long random value (for example `openssl rand -hex 32`), hand it to the Inventory team privately, and never commit it. Rotation: change it on both sides.
- Status: live on the CMMS dev server (`http://10.144.15.76:3000`) and merged to `main`.

### Task statuses
`Pending`, `In Progress`, `Pending Approval`, `Overdue` can still take parts. `Done` and `Cancelled` are closed. A task id never changes after the task is created; the only way it disappears is an admin deleting the task, after which the lookup answers `exists: false`.

### Search (for a picker)
`GET {CMMS base}/api/v1/pm-tasks/search?q=<text>&limit=<n>` with the same `X-API-Key`.

- `q`: contains match on task id and title, spaces trimmed. Fewer than 2 or more than 100 characters → `200 { "tasks": [] }`.
- `limit`: default 20, max 50 (larger values are capped).
- Only open tasks (not `Done` or `Cancelled`), nearest due date first.
- `machine` is the asset name (the asset id when the asset is unknown); `dueDate` is `YYYY-MM-DD`.
- Missing, empty or wrong key → `401`.

```json
{ "tasks": [ { "taskId": "PM-THC-P1-01-1m-01", "title": "Thermal Chamber TC-1", "status": "Pending", "machine": "TC-1", "dueDate": "2026-12-10" } ] }
```
