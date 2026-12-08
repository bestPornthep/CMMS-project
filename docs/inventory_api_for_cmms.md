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
