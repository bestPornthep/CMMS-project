# Handoff — Session 2026-12-08: spare part link (Inventory), step–part photo rule, PM task lookup, cycle-alerts merged

## Branch
`feature/spare-part-link` — merged to `main` (fast-forward) and pushed on 2026-12-08. **Deployed to dev the same day** (backend only, see below).

## What was done this session
- **Phase 1 — pick Inventory parts:** `partsRequired` holds free text and/or linked parts `{ partId, partNumber, description, quantity }`. Backend `inventory.service.ts` (read-only client), `parts.controller.ts` (`GET /parts/search`, `/parts/stock`), `parts.util.ts`. Frontend `core/services/parts.util.ts`, picker in `pm-create`, live stock in `pm-record`. If Inventory is down the API answers `200 { available: false }` and free text still works.
- **Phase 2 — parts used per task:** `GET /parts/usage?taskId=` reads Inventory `GET /transactions?reference_number=<taskId>`; `computePartUsage` = issue − return, computed live, never stored. PM Record shows Used / planned / Returned. Technicians are told to enter the task id (with a Copy button) as the Inventory reference. CMMS never deducts or writes to Inventory.
- **Step–part photo rule:** a checklist step can link to the plan's linked parts (`partIds`); a linked step always requires a photo and its camera toggle is locked (stored `requiresPhoto` is kept, so unlinking restores it). Backend `step-parts.util.ts`: `assertStepParts` (400 on ids not in the plan, all create/update/schedule paths), `assertStepPhotos` (400 at `Pending Approval` if a part step has no photo; judged by stored OR submitted `partIds`), `stripUnknownStepParts` (series cascade). Frontend: `stepRequiresPhoto` etc. in `parts.util.ts`; chips and lock in `pm-create`, edit-checklist dialog in `layout.component`, enforcement in `pm-record`, tags in `pm-approvals` / `pm-machines`. Removing a part from the plan clears its links and warns. Templates store no links.
- **PM task lookup for Inventory:** `GET /api/v1/pm-tasks/lookup/:id` → `{ exists, taskId?, title? }` (`pm-task-lookup.controller.ts`), guarded by `auth/inbound-api-key.guard.ts` (`X-API-Key` vs env `INVENTORY_INBOUND_API_KEY`, constant-time; unset → always 401).
- **Merged `feature/cycle-alerts`** (the team's branch). Conflicts were only in `app.module.ts` and `api.service.ts`.
- Docs: `docs/inventory_api_for_cmms.md` (Inventory replies + section 7 lookup), `.scratch/spare-part-link/spec.md`, `.github/instructions/backend.instructions.md`.

## In-flight / next steps
1. **Dev deploy: done on 2026-12-08** (this machine hosts `cmms-backend` on port 3000 and Inventory). Applied `create-cycle-counter-tables.sql` to `KETL_Tester` (verified: 4 tables + `cmms_users.email`); generated `INVENTORY_INBOUND_API_KEY` into `backend/.env` (gitignored; read it there when handing it to Inventory, it was never printed or committed); rebuilt with `docker compose up -d --build backend`. Verified live: lookup with no/wrong key → 401, valid key + real task `PM-THC-P1-01-1m-01` → `200 {exists:true, taskId, title}`, typo id → `200 {exists:false}`; JWT routes (`/pm-tasks/:id`, `/cycle-counters`, `/parts/stock`) still 401 without a token; the container reaches Inventory (`/parts/stock` 200, `/transactions?reference_number=` 200 `[]`). **The frontend is not deployed** (no host on this machine): `cd frontend && npm start` (port 4300) or `npm run build` and host `dist/`. Production is not touched.
2. **Try the UI in a browser** — nothing from this session has been exercised in one: link a step to a part in Create PM, remove the part and read the warning, submit as a technician without a photo, edit an existing series' checklist, PM Record part names and Used/Returned.
3. **Message the Inventory team** about the lookup (draft given in chat; points to `docs/inventory_api_for_cmms.md` section 7). The endpoint is live on dev, so the message can go now; send the key only through a private channel. Note the lookup base is `http://10.144.15.76:3000` (CMMS backend); confirm with the user whether Inventory should call that address.
4. Optional: `/code-review` against `main` was declined by the user as unnecessary.

## Known issues / deferred work
- Cycle Alerts review flags, not fixed: `mail.service.ts` uses `rejectUnauthorized:false`. (The manual SQL has been applied to dev; it must still be applied to any other database before the merged backend runs there.)
- Frontend suite has 109 failing tests, identical on `origin/main` (`api.service.spec`, `auth.service.spec`, `pm.service.spec`, `pm-assign.component.spec`, "Checklist" block of `pm-create.component.spec`): they call the live backend at `10.144.15.76:3000` and get 401. Not fixed on purpose (logging in would create data in the shared dev DB); they need rewriting against a fake API like `master-plan-api.fake.ts`. Run only targeted specs and compare with that baseline.
- A PUT that removes a part from `partsRequired` without sending a checklist is validated against the stored checklist and 400s if a step still links that part, so the frontend must send both.
- Series updates reach in-flight tasks' checklists but `partsRequired` reaches only Pending tasks; `stripUnknownStepParts` covers the gap.
- Inventory `transaction_date` has no offset (Asia/Bangkok); usage does not depend on it. A mistyped reference still means no usage shown until the lookup validation exists on the Inventory side.
- Undecided: whether technicians with a `pm.create.submit` delegation may search parts (currently admin/manager/engineer only), and whether free text should stay allowed while Inventory is up (currently yes).
- Carried over, still true: Master Plan submit/merge is a read-modify-write without locking; a paused deactivated asset's PM-type claim remains; `Rolling Due Dates on Approval` e2e fails by 1 day on some dates (`calculateDatesFromAnchor()` in `cmms.service.ts`); `isLocalOnly` on `Asset` is orphaned. Don't run e2e specs casually (shared dev DB). Test accounts `ADM001` / `ENG-TST-1` / `TECH-TST-1` (see `backend/test/*.e2e-spec.ts`).

## Anti-patterns to avoid
- The `edit` tool replaces exactly `old_str`: if `old_str` ends with a line that `new_str` omits, that line is deleted. Re-include every original line, then run `tsc` and `git diff`.
- `tsc` does not check Angular templates; run `npx ng build --configuration development` after template edits.
- Use a separate controller for key-authenticated routes: `PmTasksController` has a class-level `JwtAuthGuard`.
- Never reuse `INVENTORY_API_KEY` (CMMS → Inventory) for inbound calls; the inbound key is its own secret.
- Do not store usage or stock in CMMS tables; it is always read live (a stored copy could double count).

## TypeScript / build status
`cd backend && npx tsc --noEmit` — 0 errors; `npx jest` — 17 suites, 190 tests passing.
`cd frontend && npx tsc --noEmit -p tsconfig.app.json` and `-p tsconfig.spec.json` — 0 errors (plain `npx tsc --noEmit` checks nothing).
`npx ng build --configuration development` — builds clean. Targeted specs (`parts.util`, `pm-record`, `pm-create`): 45 pass, 12 fail from the pre-existing 401 problem above; all new specs pass.
