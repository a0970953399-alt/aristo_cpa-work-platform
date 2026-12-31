# Attendance regression checks

Run from the repository root:

```powershell
node --test tests/attendance-handlers.test.cjs
node tests/run-attendance-rules.cjs
```

The handler tests use the existing TypeScript dependency and stub Firestore writes.
The rules tests require a logged-in Firebase CLI and call the Firebase Rules test API.
All document lookups are mocked; the suite does not write production documents or deploy rules.
It covers normal clock-in/out, legacy users without `isActive`, disabled users,
manual entries, identity boundaries, and settled records.

The runner defaults to the Windows global Firebase CLI installation. For another
installation, set `FIREBASE_TOOLS_LIB` to its `firebase-tools/lib` directory.
An optional first argument selects another rules file for before/after comparisons.
The API may coerce ISO strings to timestamps, so mock string timestamps use a
non-ISO placeholder to preserve the type actually written by the client SDK.

# Permission regression checks

Run from the repository root:

```powershell
node --test tests/permission-regression.test.cjs tests/attendance-handlers.test.cjs
node tests/run-permission-rules.cjs
```

Permission tests execute the actual handlers, service methods and profile synchronization helpers with mocked storage. They cover targeted writes, legacy list saves, color maintenance, revocation, stale events, disabled/deleted/rebound users, offline/failing submissions and role-specific tabs. The Rules tests use mocked documents only, including payroll grants/revocations, privileged role access, avatar updates and denial of self-escalation. They do not send mail, write production records or deploy rules.


# Customer payroll / rehire regression checks

Run from the repository root:

```powershell
node --test tests/payroll-regression.test.cjs tests/permission-regression.test.cjs tests/attendance-handlers.test.cjs
node tests/run-payroll-rules.cjs
node tests/run-permission-rules.cjs
node tests/run-attendance-rules.cjs
node tests/payroll-ui.test.cjs
```

The payroll suite executes the shared calculation module and actual callable handler with an in-memory transaction substitute. It checks employment gaps/overlap, same-month rehire, contract versus payable amounts, manual meal preservation, legacy ambiguity, versioning/corrections/voiding, source authorization, cross-client IDs, retries and version-bound email dispatch. No production data or mail is written.

The 27 payroll Rules scenarios call the Rules test API with mocked documents. Legacy salaries, employee mutations, new slips, versions and mail creation cannot be written directly by the browser. Validated writes use payrollCommand.

The browser suite uses esbuild and Playwright with synthetic employee and salary fixtures; Firebase imports are replaced at bundle time. It exercises the production PayrollView employee rehire form: employment and pay history rows, rehire validation and the saved employee shape. Its synthetic Firebase substitute is shared by the other payroll browser suites. The retired PayrollLedger screen and its walkthrough were removed in stage 7 (2026-11-10); payslip saving, previews and Excel are covered by payroll-workflow-ui, payroll-fixes-ui and payroll-layout. Set PLAYWRIGHT_MODULE to a Playwright package path if it is not installed locally; PLAYWRIGHT_CHANNEL defaults to msedge. It uses an ephemeral localhost port and writes synthetic screenshots/exports under the OS temp directory. Production credentials are not used. Browser callable/storage are mocked; server transaction logic is covered separately, not by an actual deployed integration run.

## Original payroll layout regression

Run `node tests/payroll-layout.test.cjs` with the same Playwright environment variables. This tests the actual restored PayrollView against the pre-rehire `6f25821` component using identical synthetic data. It compares monthly/yearly header widths, positions, original tabs and expanded groups, additional desktop viewport sizes, and exercises independent periods, saved-value previews, the original formatted Excel workbook, draft edits before confirmation, readonly legacy/confirmed records, and loading failures. Screenshots and geometry JSON stay in the OS temporary directory. Firebase is mocked; no real salary or email is created. The payroll-ui suite now covers only the employee rehire editor; PayrollLedger.tsx was removed.

## Payroll display and unsaved-edit fixes (2026-10-12)

Run `node --test tests/payroll-display.test.cjs` for Taiwan employment-date boundaries, insurance combinations and read-only snapshot behavior. It also compares the JSX element structure, CSS classes, inline styles, dimensions and table spans with the approved `19426ce` baseline, and verifies that the deferred import and legacy-concurrency write code is unchanged.

Run `node tests/payroll-fixes-ui.test.cjs` with the same Playwright environment as the existing payroll suites. This exercises the actual PayrollView using synthetic Firebase substitutes: effective monthly settlement versus subtotal, repeated legacy selection, half-hour leave and fractional part-time pay saving, preview/table/Excel net consistency, annual insurance, future departure dates, untouched drafts and unsaved-change cancellation/confirmation for month, slip and modal navigation. It writes only synthetic screenshots and exports to the OS temporary directory. It sends no real mail and does not access production Firebase.

The existing `payroll-layout.test.cjs` remains the geometry and original-workflow regression suite. A passing build or isolated browser test does not verify authenticated production behavior.

## Recurring payroll and month controls (2026-10-13)

Run `node --test tests/payroll-regression.test.cjs tests/payroll-display.test.cjs tests/permission-regression.test.cjs tests/attendance-handlers.test.cjs` and `node tests/payroll-workflow-ui.test.cjs` (same PLAYWRIGHT_MODULE / PLAYWRIGHT_CHANNEL setup as above). The transaction tests cover persisted first enrollment, backdated hires, existing staff, unsent edits, correction chains, October legacy preservation, authorized non-manager writes and revoked/disabled access. The new browser suite exercises the production PayrollView and MatrixView with synthetic storage: recurring saves, first enrollment then next month, unsaved navigation, field-level history, send review and locking, October edits, Excel download, triangle orientation/toggle and stable header height. No production Firestore or mail is used.

payroll-display still compares the unchanged monthly/yearly table markup and layout against the prior baseline, with the deliberately changed editor excluded.

## Enrollment continuity correction (2026-10-13)

The workflow suite now checks payroll amounts before opening an editor or saving: recurring fixed salaries are available directly, established employee drafts keep their stored values and can be sent after one content review, and a first-enrolled hire can directly send the following month. Display preparation is read-only. Only an explicit save or reviewed send materializes a new slip; first-enrollment requirements persist for new/backdated employment. Automatic rows are identified in the monthly table, annual tooltips and Excel audit sheet. Hourly/partial months and ambiguous records require monthly data, never a repeated enrollment confirmation.

## Carry-over and send safeguards (2026-11-05)

`payroll-regression` covers fixed-deduction carry-over, the month limit, cases that require review, labor-only employees, zero-base partial months, send blockers, restoring an original after voiding its correction, and delivery state across revisions. `payroll-workflow-ui` adds the `?batch` scenario: review table with changed amounts, skipped employees, result notice, blank new slips and future months. `payroll-fixes-ui` and `payroll-layout` were updated from the former monthly-confirmation workflow to the current one; the layout geometry fixture is an enrolled employee so its net amount renders like the baseline.

## Stuck-workflow fixes (2026-11-05)

`payroll-regression` covers the not-filled reasons, old records without attendance fields, correcting sent old records, void slips releasing employment dates, old-format employee saves and sending to the current address. `payroll-display` covers Excel import validation. `payroll-workflow-ui` adds hidden-record months, the editor reason, the fullscreen editor and the old-record correction flow.

## Status overview and editing flow (2026-11-05)

`payroll-regression` covers `monthMailStatus`, labelled and masked mail, and old-record recalculation. `payroll-display` covers employee ordering. `payroll-workflow-ui` adds per-row mail state, previous/next employee, yearly export and the fullscreen editor. Row mail state and the smaller insurance label are the approved table changes; `payroll-layout` still checks column geometry.

## Keyboard, audit and data loading (2026-11-05)

`payroll-regression` covers unchanged saves keeping their version and masked employee change history. `payroll-display` checks the page no longer subscribes to all employees. `payroll-workflow-ui` adds Enter saving through the shared save rule and Esc closing only the preview. The add/remove client failure messages have no browser test.

# Payroll month data scenarios

Run from the repository root:

```powershell
node --test tests/payroll-rows.test.cjs
```

Covers the shared month rows in `payrollRows.ts`: new hires, leavers, rehires, mid-month pay changes, supplements, old records, missing pay data, and that totals equal the counted rows. Uses synthetic data only.

# Login flow and staff directory

```powershell
node tests/login-flow-ui.test.cjs
node tests/run-permission-rules.cjs
```

The browser suite needs the same Playwright setup as the payroll suites. It runs the real App, session hook,
login screen and data layer with synthetic Firebase substitutes: sign-in per role, reload, wrong account,
shared computers, binding approval, disabled accounts and connection loss. The dashboard itself is stubbed.
The rules runner checks both the current rules and the closed version of the `users` transition line.
