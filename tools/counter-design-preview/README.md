# Counter design preview

This is a standalone, sample-data preview of the **actual** `CounterManagerApp` and its child components. It is not a second implementation of the dashboard. It imports the production TSX/CSS while a preview-only Vite plugin substitutes an in-memory Firebase adapter. No production source, authentication rule, package script or deployment configuration is changed.

## Build and run

From the repository root after `npm install`:

```sh
npx vite build --config tools/counter-design-preview/vite.config.ts
```

The deployable static files are in `tools/counter-design-preview/dist/`. Serve that directory with the workspace's supported static preview service. An ordinary local environment can use:

```sh
npx vite preview --config tools/counter-design-preview/vite.config.ts
```

Use the built preview for QA. The strict CSP deliberately disables connections, including development hot reload.

## Fixture and behavior

- The sample clock starts at **2026-11-14 13:42 JST** and advances with elapsed time.
- The initial day has **860 entries, 740 exits and 120 people inside**. Entries count passages, including repeat visits; the fixture makes no claim about unique visitors.
- Counts and charts are calculated by the original ledger `analyze()` function. The preview checks the initial counts and ledger issues before rendering.
- One approved entrance iPad and one approved exit iPad report normal operation. A pending spare iPad can be looked up with pairing code **123456**. Existing role-allocation checks remain active.
- A prepared 2026-11-13 setup day and two completed 2025 days exercise event setup and historical comparison. The live 2026-11-14 sample remains the most recent day, preserving the production application's existing initial-selection behavior.
- The event forms, record editor, lifecycle transitions, device controls, export, comparison, restore UI and Luxnora use the application components directly. Mutations update memory and trigger subscription callbacks. Remote commands return simulated results. Reloading resets the in-memory sample records. The preview's **リセット** control also clears its unsaved event draft and Luxnora display preference.
- Luxnora uses its existing deterministic interpreter and answers using the sample data. The optional model loader returns `null` so it cannot load model assets or workers.
- CSV, PNG, JSON and print/PDF operate on the sample data. Restoring a user-selected backup only affects preview memory and still uses the original validation.

## Optional feedback QA scenarios

Append one of these URL parameters to the built preview URL, then reload. An omitted or unknown `scenario` preserves the default sample. The active scenario is identified only inside the top bar's **説明** section.

| URL parameter | Steps | Expected behavior |
| --- | --- | --- |
| `?scenario=save-error` | On the initial **2026 文化祭 / 2026-11-14 / 本番** day, choose **記録を追加**, retain the default 入場 and timestamp, enter a reason, then submit **記録を追加する**. | After about 700 ms, the adapter rejects the write with an explicit preview error. The input remains available for correction, the editor stays open, and the 860 entries / 740 exits / 120 occupancy sample is unchanged. Repeating the save repeats the error. |
| `?scenario=slow-save` | Use the same add-record flow. | The save stays pending for about 1.8 seconds, allowing the busy text and disabled controls to be checked. It then succeeds once; the editor closes and the result becomes 861 entries / 740 exits / 121 occupancy. |
| `?scenario=stale` | Open the initial dashboard and wait at least one second; then open **入退場の記録** from the sidebar. | The initial 1,600 records and their totals are retained, but the configuration, devices and records subscriptions report an `unavailable` error after about 600 ms. The dashboard shows **取得済みの滞在** and data-connection attention; record-add and row-edit actions are disabled. Browsing and sample exports remain available. |

The save scenarios affect only manual record additions and corrections. Event/day operations, device commands and backup restores are not delayed or rejected by these hooks. The stale scenario leaves authentication, catalog reads and one-off memory reads available; it simulates failed subscriptions without making a network request. Subsequent fixture heartbeats do not turn those failed subscriptions back into a successful source. Re-reading creates fresh subscriptions that reproduce the same failure.

**リセット** restores the sample but preserves the current URL and scenario. Remove the `scenario` parameter and reload to return to ordinary behavior. These hooks are QA aids for the application feedback; they do not emulate production Firestore retries, permissions or transport behavior.

## Isolation

The standalone `vite.config.ts` redirects `firebase/firestore`, `firebase/auth` and imports of `firebaseClient` to `fixtures/`. Unknown Firebase imports fail the build. The bundle-generation check also rejects any real Firebase SDK/client or semantic worker module. A `preview-isolation.json` receipt is emitted with the static output.

The HTML CSP has `connect-src 'none'`, `worker-src 'none'` and `form-action 'none'`. There are no Firebase credentials or HTTP clients in the adapter. The preview does not register a service worker. Links from the application into the production management or measuring apps are intercepted; downloads and the accessibility skip link remain usable.

The slim, persistent top bar clearly states **「サンプルデータ」** and provides **説明** and **リセット** controls. The expanded explanation shows the sample clock and **「本番データには接続していません。」**. The preview follows the application's sidebar and responsive navigation without adding a second feature menu. Production builds do not reference this directory. Keep `dist/` untracked and deploy the preview separately from the production application.

## Scope

This adapter covers only the Firestore methods currently imported by the counter application. It is intentionally not a Firestore emulator or a replacement for permission, multi-device, network-failure or backend integration testing. Validate production integration independently before merging a UI change.
