# UI Layer Architecture Guide

This project follows a strict separation of concerns using Domain-Driven Design (DDD) and Clean Architecture principles. The UI layer focuses solely on **presentation** and **interaction orchestration**. If you find business logic here, you've failed.

> **涵蓋範圍**:本文件是 UI 分層與表面契約的唯一真相來源——分層結構與依賴方向、ViewModel/Hook 職責、導航／Header 契約、RWD 斷點,以及 List / Detail / Workflow 的責任切分與動作位置。設計 token 與元件表面屬 [`design-system.md`](design-system.md);頁面層級佈局與互動標準屬 [`visual-standards.md`](visual-standards.md);狀態義務與無障礙契約屬 [`states-and-a11y.md`](states-and-a11y.md)。四份文件權威不重疊。

## 1. Directory Structure

The `src/ui` directory is organized by **Feature/Page** to reflect user workflows, not just data models.

```text
ui
├─ app/                # Global initialization (Router, Providers, Layout)
├─ contexts/           # UI-owned React contexts and their providers (Controller tier)
├─ features/           # Core UI logic organized by user workflow
│   └─ [feature-name]/
│       ├─ pages/      # Route entry points
│       ├─ components/ # Feature-specific UI components
│       ├─ hooks/      # Controllers, Queries and Commands
│       ├─ stages/     # Step-grouped files: stages/<step>/{hooks,components,…} counts as the tier it holds
│       ├─ contexts/   # Feature-local React contexts (Controller tier)
│       ├─ viewmodels/ # UI-specific data representations
│       ├─ types/      # Feature-local UI types (ViewModel tier)
│       ├─ mappers/    # Domain/Application -> ViewModel transformation
│       ├─ utils/      # Feature-local presentation helpers
│       └─ assets/     # Feature-local static assets (e.g. the pet export)
├─ components/         # Shared Design System components (Stateless, Pure)
├─ hooks/              # Shared UI hooks (application controllers and mechanisms)
├─ constants/          # Display labels: the only source of data-value display text
├─ test/               # Test-only seams (viewport stubbing and similar helpers)
├─ utils/              # Presentation helpers (Formatting, etc.)
└─ assets/             # Static UI assets
```

**Stage 專屬檔案歸 `stages/<step>/`，`components/` 只放跨 stage 共用。** 一個 feature 的關帳步驟自有 hook 與元件放在 `features/<feature>/stages/<step>/{hooks,components}/`；只有被多個 step（或 page 層）共用的元件才留在 `components/`。`stages/<step>/` 內的 `hooks`／`components` 仍分別計入 Controller／Surface tier（見 §2），`<step>` 資料夾本身不是 tier。

---

## 2. UI Tiers and Dependency Rules

The five tiers and the direction they may call. A tier may not import what is not listed.
Decision record: [ADR-0062](../adr/0062-ui-tier-separation-and-surface-import-ban.md).

| Tier                    | Directories                                                       | May import                                                                                   | Must never import                                             |
| ----------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| **Surface**             | everything under `src/ui` not listed in another tier              | UI components, Controllers, ViewModels, `constants`, `utils`                                 | `@/domains`, `@/application`, `@/infra` — **including types** |
| **ViewModel**           | `features/*/viewmodels`, `features/*/mappers`, `features/*/types` | domain types/values/pure functions, application **types**, `utils`                           | application behavior (use cases, workflows), `@/infra`        |
| **Controller**          | `features/*/hooks`, `hooks`, `contexts`, `features/*/contexts`    | use cases / workflows, domain, ViewModels, `constants`, `utils`, other Controller mechanisms | repositories, Firestore, API clients, storage, `@/infra`      |
| **Display Labels**      | `constants`                                                       | same import scope as ViewModel                                                               | `@/application`, `@/infra`, domain behavior                   |
| **Presentation Helper** | `utils`, `features/*/utils`                                       | pure formatting/styling functions, other `utils`                                             | anything with business or data semantics                      |

**Surface is the fail-closed default.** Membership in a tier is decided by directory, not by file role: any file under
`src/ui` that is not inside one of the directories listed for a non-Surface tier is Surface. A new directory is therefore
Surface until the tier table names it — never silently exempt. A tier segment may sit one level deeper inside a
`stages/<step>/` group (`features/<feature>/stages/<step>/hooks/…` is Controller tier); the group folder itself is
not a tier, so a file directly inside it stays Surface.

**Display Labels is a ViewModel-tier import scope.** Its _responsibility_ is unique (the only source of data-value
display text, see rule 7 and [`ui-labeling-guideline.md`](ui-labeling-guideline.md)), but what it may import is deliberately identical to ViewModel: label maps
consume domain values and types as mapping input, and reuse a shared glyph constant instead of respelling it (e.g. the
missing-value dash from `utils`). It must not acquire domain behavior.

**`utils` is allowed downward, never upward.** ViewModel and Display Labels may call Presentation Helpers — a ViewModel
pre-formats every value it emits, so it must be able to reach the formatters. The reverse does not hold: a helper may not
import a ViewModel, a Controller, domain or application code.

Call direction is one-way: `Surface → Controller → (Query | Command) → Use Case`. ViewModel is the **only bridge**
between domain/application shapes and components.

1.  **Surface -> Controller**: a component/page talks only to Controllers. Never call a Use Case or Repository from a
    component. Pages are Surface, so the same rule applies to them.
2.  **Surface -X-> Domain / Application**: Surface must not import `@/domains` or `@/application`, **not even for a
    type**. When a component needs a domain-shaped value, the feature's ViewModel maps it or re-exports the type
    (`export type { Holding }`); the component imports from the ViewModel.
3.  **ViewModel -> Domain**: ViewModels may import domain types, domain values (enums, option sets) and domain pure
    functions — that mapping _is_ their job.
4.  **ViewModel -> Application (types only)**: ViewModels may import an application **type** as a mapper input
    (e.g. `mapDashboardOverviewToHeroVM(overview: DashboardOverview)`), but must never call an application use case or
    workflow.
5.  **Controller -> Application**: Controllers are the only tier that may call use cases and workflows. Non-persisting
    domain pure functions may also be called here for state derivation.
6.  **Controller -X-> Infrastructure**: controllers, like all UI code, must not import repositories, Firestore, API
    clients or storage details. **There is no exception.** The auth state context is UI-owned
    (`src/ui/contexts`, issue #177): `src/App.tsx` — the composition root — injects the infra gateway
    implementation into it, so no UI file needs `@/infra`. Controllers reach auth state through
    `useAuthState()`, or through `useAuthIdentity()` for the `{ uid, email, isGlobalAdmin }` shape.
7.  **Display Labels are the only source of labels**: data-value display text comes from `constants`. No `*_LABEL`
    map may be imported from `@/domains` by any UI tier.
8.  **Feature Isolation (components)**: shared components belong in `src/ui/components`; feature **components** must
    not be imported across features. ViewModels are exempt — a ViewModel may be imported by another feature when a
    second consumer genuinely needs the same projection. The one component exception is the gallery
    (`features/app/pages/Gallery*`): its job is to show other features' finished components, so it may import any
    feature's components; other pages under `app` stay bound by the rule.
9.  **Shared Component Reuse**: before creating a new shared component, extend an existing one in `src/ui/components`
    when it covers the use case. Create a new shared component only when nothing existing can be extended, and migrate
    existing duplicate implementations in the same task.
10. **Infrastructure -X-> UI**: infra must never import from `src/ui`. Failure states that must gate the whole app are
    surfaced as **data** by the gateway, and the UI decides how to render them (`AuthGate` renders `AppFallback` from
    `initError`/`loading`, see §5.1).
11. **Composition Root**: `src/App.tsx` is the only file outside `src/ui` allowed to straddle layers — it injects the
    infra auth gateway into the UI provider. Everything else at the top of `src/` is subject to the same bans as
    Surface.

**The Surface import ban has no exception.** `src/ui/layer-boundary.test.ts` scans `src/ui/**` and top-level `src/`
imports, resolves each specifier to a path, and validates the rules above. Surface violations were graduated down
through an allowlist that only ever shrank; it reached zero in issue #179 and the allowlist was deleted with it, so
the check is now absolute.

**What the test does not enforce.** The test covers the _import_ dimension only — which module a file may reach. The
rest of the tier contract (who owns state, where a `useForm` call site lives, whether a page orchestrates use cases)
is **enforced by review, not by a test**. A file with clean imports can still violate its tier; do not read a green
boundary test as a green tier contract. Static checks for these dimensions were deliberately rejected — they cannot be
expressed without false positives, and a rule that cannot be checked statically should not be faked into one.

### Tier vocabulary

這三個詞的定義只在此處；`CONTEXT.md` 只保留業務詞彙，不重述 UI 分層。

- **Surface**：UI 中直接 render 畫面的一層——feature 的 pages 與 components，以及共用 components。只消費
  Controller 與 ViewModel，不編排 use case；可持有純呈現狀態（dialog 開關、選取、view filter），但不持有
  資料的載入或寫入邏輯。避免詞：view、screen。
- **ViewModel**：UI 專屬的投影狀態，是 domain 或 application 形狀進入元件的唯一橋樑。只做映射與型別轉出，
  不含行為。避免詞：DTO、state。
- **Controller**：UI 中唯一可呼叫 use case 的層，負責彙整 Query 與 Command，並持有畫面區域狀態。
  避免詞：service、provider。

---

## 3. ViewModel Design Specification

ViewModels (VM) are the **Projected State** of the domain for a specific UI view.

### Why?

- **Stability**: Domain models change. UI shouldn't break because a database field was renamed.
- **Performance**: Formatting dates and numbers in the render loop is stupid. Do it once in a mapper.
- **Context-Specific**: A "User" in a list view needs different data than a "User" in a profile edit form.

### Rules:

- **Flat & Lean**: Avoid deeply nested objects if the UI doesn't need them.
- **UI-Ready**: Boolean flags (e.g., `isDeletable`) and formatted strings (e.g., `createdAtText`) belong here.
- **Immutable**: VMs are data containers. No methods.
- **Form First-Class**: Every form must define a dedicated Form VM schema (Zod) in `features/[feature]/viewmodels`.
- **Mapping Boundary**: Component and Hook must not construct domain payloads inline. Use `mapXxxVMToDomain` mapper functions.
- **No Domain Leakage in Render**: Do not parse numeric/date strings or derive accounting/business rules inside React render.
- **Sole Bridge**: ViewModel is the only path by which a component receives domain- or application-shaped data. When a
  component needs such a shape, the ViewModel maps it into a VM shape or re-exports the type (`export type { Holding }`),
  and the component imports it from the ViewModel — never from `@/domains` or `@/application`.
- **Types In, Behavior Out**: ViewModels may import application **types** as mapper inputs; calling a use case or
  workflow from a ViewModel is forbidden (that belongs to Controllers).
- **Throwaway Shapes**: Identity is by import path, not by shape. `Omit<DomainThing, 'id'>` and structurally identical
  shapes are legitimate; do not rewrite a domain type into a duplicate shape just to avoid the name.

---

## 4. Controller Design (Hooks)

Hooks in `features/*/hooks` (and shared `hooks/`) are **Controllers**. They bridge React's lifecycle and the pure logic
of Use Cases. Two responsibilities plus one mechanism — there is no third layer:

| Kind                  | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | May contain                                                       |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| **Controller**        | One per page/dialog. Owns data orchestration and the loading state that belongs to it, and composes Query and Command hooks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | use case calls via the hooks it composes, local state, form state |
| **Query**             | One per resource. Read-only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | read use cases                                                    |
| **Command**           | One per resource, named `*Cmds` when it exists as a distinct bundle. Write-only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | write use cases                                                   |
| **`useLoadingTask`**  | A **mechanism**, not a tier. Used _by_ Query/Command hooks, exactly like `useState`. It owns the loading state, the failure value, the write-back of a run's outcome, and the ability to abandon a run, so a hook that needs cancellation or a typed failure no longer has a reason to hand-roll either. **Superseding a previous run is the consumer's job _at this level_** — the mechanism only exposes the signal slot; a consumer that needs supersession owns the `AbortController` (or composes a mechanism that does, see below). Optional `initiallyLoading` seeds the loading state for a hook whose first paint precedes its first run. | —                                                                 |
| **Feature mechanism** | Also a **mechanism**, not a tier, but scoped to one feature and living beside the hooks that compose it (e.g. `features/monthly_close/hooks/useStageLoader.ts` — an abort-superseding load with a single `enabled` gate — and `useSeededDraft.ts` — a source that follows until the user takes ownership). Extracted only after the same hand-rolled shape repeats across several hooks; promoted to `src/ui/hooks/` only when a second feature needs it.                                                                                                                                                                                          | —                                                                 |

Rules:

- **Presentation State Stays Put**: a page or component may hold its own **presentation state** — dialog open/closed,
  selection, view filters — without moving it into a Controller. What must not live in Surface is _data_ orchestration:
  calling a use case, or owning the loading/error state of a fetch. Split on that line: orchestration goes to the
  Controller, presentation stays in the render layer.
- **No business logic**: if you're calculating interest rates in a hook, you're doing it wrong. Move it to a Domain Service.
- **Return Intent**: don't just return data; return actions (e.g., `onSave`, `onCancel`).
- **Atomic Operations**: each hook focuses on a specific interaction flow.
- **No Hidden Workflow**: a single user action must not orchestrate multiple use cases. Multi-step orchestration is a
  Workflow use case (e.g. the monthly-close workflow) and lives in the application layer. A hook _file_ may expose
  several use cases as a menu of operations; that is not orchestration.
- **Command Purity**: a `*Cmds` hook contains writes only. Reads live in a Query hook or the Controller, so that "calling
  Cmds means state changes" stays true.
- **Split on Demand**: keep read and write in one hook until a second consumer needs only one side. Do not split for
  symmetry.
- **Form State Is Controller State**: form state (`useForm`, hand-rolled field state, zod parsing) belongs in a hook,
  not in a page. `useForm` and `zodResolver` may be used, but the `useForm` call site is a Controller, not Surface.
- **One Form Convention**: every form uses react-hook-form as its state mechanism (ADR-0064). Hand-rolled field state
  is legacy and is being migrated feature-by-feature; no new form may hand-roll it.
- **Validation Gate**: Hook submit paths must validate Form VM via schema before calling Use Cases. The resolver is a
  field-level **display** mechanism, not the gate: the authoritative `Schema.parse` still runs in the submit handler.
- **Loading State**: `useLoadingTask` is the **default** for a hook's promise-driven loading and failure state — reach
  for it instead of hand-rolling the same counter, the same error slot and the same abandonment guard. It is the
  default, not a mandate: **it does not apply to state that is not a promise's loading or failure.** Those are not
  exceptions to the rule, they are outside its scope:
  - **Action flags** — `isSubmitting` / `saving` / `isStarting` say _which_ command is in flight, not "something is
    loading". Several commands may share one flag or each need its own, and a single counter cannot attribute a failure
    or a spinner to the right action.
  - **Route and boot gates** — the flag decides which route renders (or that we redirect) and its lifetime spans
    `navigate()`; it is a boot phase, not a task lifetime. A **first-paint gate** (`useState(true)`) is the same idea:
    the first render happens before any task exists, so there is nothing for the mechanism to be loading yet.
  - **Typed error channels** — field errors (`z.ZodError` → a per-field map), typed codes, or a failure raised
    _synchronously_ before any `await`. The mechanism carries one `unknown` value; it cannot be a field map or a code
    union the consumer switches on, and a value that never came from a promise is not its business.
  - **Non-promise sources** — a subscription drives the state; there is no task to wrap and no signal to abort.
  - **Controller-owned feedback** — a Controller may deliberately let its read and its writes share one loading/error
    channel, so the whole section reports as one unit. That is a Controller's prerogative; it is not a reason to split
    a surface's feedback in two.
  - **The hook must always initiate a run.** `useLoadingTask({ initiallyLoading: true })` starts in the loading state so
    a first paint can gate on it, and it releases that seed when a `run` is _initiated_. A hook that asks for the seed
    and then skips `run` strands `loading` at `true` forever, so the "nothing to fetch" branches belong _inside_ the
    task, not in front of it.
  - A hook that keeps its own loading or error state should be able to point at one of the above.
- **Abandonment Is Local**: abandoning a run discards **the mechanism's own write-back** — the failure value it would
  have stored and the result it would have returned. It never cancels the underlying request, because repositories
  (Firestore) are not cancellable; a run abandoned after the request was issued has an unknown outcome, and its
  consumers must not report it as a failure.
- **Write-Back Through `writeBack`**: state derived from a run is written by the run, not after it. Pass
  `run(task, { writeBack })`; the mechanism calls it with the run's non-abandoned outcome — `{ ok: true, value }` or
  `{ ok: false, error }` — and a consumer must **not** call `setState` in its own continuation after `await run(...)`.
  That trailing shape is indistinguishable, to a reader and to `react-hooks/set-state-in-effect`, from a synchronous
  write inside the effect. The callback's type omits the `aborted` arm, so an abandoned run cannot write back: the
  guarantee is in the type, not in the consumer's discipline. Two consequences follow. `writeBack` runs _after_
  `loading` drops, so a throwing `writeBack` cannot strand the loading state; and it sits outside the mechanism's
  failure handling, so its own throw propagates rather than being reported as the task's failure. `writeBack` is **not**
  a substitute for `signal`: without a signal an older run is never abandoned, so it completes and writes its stale
  value back — superseding still needs the signal (see Supersede On Rapid Deps).
- **Write-Back Is Lint-Invisible**: routing a write-back through `writeBack` moves it out of `set-state-in-effect`'s
  sight, because the analyzer cannot follow a callback reference. That is precisely why the correct cancellation shape
  used to be flagged while the racy one was not. The guarantee therefore lives in the mechanism's type and tests, not in
  the linter — so a write-back added to a task body _itself_ (rather than to `writeBack`) must be caught in review.
- **Supersede On Rapid Deps**: a hook whose dependencies change faster than a request completes (paging months, typing a
  filter) must hold the in-flight `AbortController` and abort it before starting the replacement run; otherwise the older
  response can land last and win. Pass its signal as `run`'s `signal` option. When the same shape repeats across many
  hooks of one feature, **the responsibility moves out of the consumers and into a composed mechanism** rather than
  being copy-pasted: the monthly-close stages share `useStageLoader`
  (`features/monthly_close/hooks/useStageLoader.ts`), which owns the in-flight controller, the write-back, the
  supersede-abort, the `enabled` gate and the failure semantics, leaving each stage hook only its payload mapping. A
  feature mechanism lives beside the hooks that compose it; it is not promoted to `src/ui/hooks/` until a second feature
  needs it. The one-shot read has since crossed that line and lives in `src/ui/hooks/useLoadOnce.ts`, with its picker
  shape in `src/ui/hooks/useSourceOptions.ts`; `usePlanResource` composes it per route param, so an A→B navigation is a
  dependency change like any other rather than a second hand-rolled controller.
- **Seed-Once Ownership**: a feature mechanism that seeds a draft from loaded data owns the ownership rule instead of
  leaving it to every consumer. `useSeededDraft(source)` returns `[value, setValue]`: `source === null` means
  **unknown** (do not seed, and never fabricate an empty draft), `[]`/`{}` means **known empty** (seed it), and the value
  follows the latest `source` until the consumer calls `setValue`, which takes ownership. Retirement is **the mount's,
  not the mechanism's**: a mechanism scoped to one period has no key to watch, so a consumer that must retire an owned
  value on a context change remounts instead (e.g. the close workspace is mounted with `key={yearMonth}`). The setter
  takes `SetStateAction`, so two sequential updates in one action compose instead of the second discarding the first.
- **Error Wording Stays With The Consumer**: the mechanism carries the failure value, not the copy. A hook that wants a
  specific user-facing message maps it from the failure value itself; the mechanism never invents wording.
- **Retry Identity**: For a financial command that requires an idempotency key,
  create one key for the user's action, keep it in the hook while retries are
  possible, and clear it only after a successful result. Build the retry
  signature from the same canonical operation inputs as the command fingerprint.
- **Auth Assembly**: Hooks must obtain the `AuthContext` passed to Use Cases via
  `useAuthIdentity()` (`@/ui/hooks/useAuthIdentity`), never by hand-assembling
  `{ uid, isGlobalAdmin }` literals from `useAuthState()`. Direct `useAuthState()` use is
  reserved for concerns the auth identity does not carry (e.g. `userProfile`,
  `refreshProfile`, sign-in UI). What is banned is **fabricating** an auth object: hand-rolling
  the literal, or faking one (empty uid, forced `isGlobalAdmin: true`) to bypass permission
  checks. Never do either, in any tier. Reading a read-only field (`userProfile`, `isAdmin`,
  `loading`) is not fabrication and is allowed in Surface as well — the ban targets the
  behaviour, not the file location.

### RHF Form Controller (Mandatory)

Every form's `useForm` call lives in a feature hook (the Controller); the Surface only renders. `FormItem` groups a
field, `FormControl` injects the RHF binding into an RHF-free input (see `design-system.md` §7), and the resolver runs
field-level validation for display only.

```ts
// features/[feature]/hooks/useXxxForm.ts  — Controller
const form = useForm<XxxFormVM>({
  resolver: zodResolver(XxxFormSchema),
  mode: 'onTouched', // field-level display; not the gate
  defaultValues,
});

const onSubmit = form.handleSubmit((vm) => {
  const parsed = XxxFormSchema.parse(vm); // authoritative gate
  const domain = mapXxxVMToDomain(parsed);
  return save(domain); // Use Case
});
```

- **`mode: 'onTouched'`**: a field reports its error after first blur, then updates on change; the form does not
  interrupt while the user is typing a field they have not left. Forms do not pick their own mode.
- **RHF Owns Editable State Only**: RHF owns the user-editable field state. **Derived and computed state stays in the
  Controller hook, outside RHF** — calculator output (e.g. a derived monthly payment), create/edit-mode synchronization,
  cross-field `superRefine` in the schema (a field valid alone + another valid alone does not mean the pair is valid),
  tab/navigation state, previews and projections. Do not push derived values into `watch()` + `setValue()` just to keep
  them in the form; the form holds what the user typed, the hook derives the rest. UI components never know these rules.
- **Values are strings at the field boundary**: inputs are native and RHF-free, so every field value is a string; the
  Form VM schema coerces to `number`/`Date` at the schema boundary. Do not blanket-replace `z.number()` with
  `z.coerce.number()` — empty input must mean "missing", not `0`; use the named coercion helpers where the empty/NaN
  semantics matter.
- **Forms are `noValidate`; required-ness is marked, not browser-enforced**: the `<form>` sets `noValidate` so the
  resolver and the explicit parse own validation — a native constraint bubble would preempt them and skip `FormMessage`.
  Required fields carry `FormLabel required` (the `*` marker) instead of a `required` attribute.
- **Non-editable provenance rides through the form values**: import-derived fields an edit must not destroy (e.g. a
  rule's `source` and its resolved baseline year) are seeded into the form values and validated by the gate, but are
  not bound to any input. They are carried data, not derived state, which is why they may sit in RHF.
- **Repeaters bind by indexed path**: a repeated row group keeps its array in RHF (`useFieldArray`); each row binds
  `FormField name={`rows.${index}.field`}` through the same glue as a top-level field, and the React key is the row's
  `id`. No extra array/repeater contract is needed in the suite.
- **One form per tab, never one form per dialog**: a dialog split into mutually exclusive panels (tabs) gives each panel
  its own `useForm` and its own provider, so no panel's schema can be poisoned by another's fields. The selected tab is
  Controller state (plain `useState`), never a form field — making it a field would force every panel into one schema.
  The active tab's schema is both that form's resolver and the source of the derived preview (`safeParse` of the tab's
  watched values), so the preview cannot drift from what submit accepts. Switching tabs must not remount the dialog, or
  the inactive panels lose their values.

### What is not a form (carve-outs)

A **form** is an editable surface group with a `useForm`, field-level validation, and a `Schema.parse` submit gate
(ADR-0064's motivation — field-level validation timing and the dirty/touched/field-error lifecycle). Two editable
surfaces are explicitly **not** forms, and must not be forced into RHF:

- **Keystroke-written draft grids** (the monthly-close stages): their state is a draft owned by the Controller hook
  (`useSeededDraft`) and patched on every keystroke. There is no field-level validation and no submit gate — the commit
  boundary is the stage Confirm / the workflow use case, guarded by the domain, not by `useForm`. They still use the
  `form` suite's RHF-free input components (`NumberInput`, `TextInput`, …).
- **Single-scalar inline row edits**: ADR-0065 already lists "表格內的 inline 編輯" as a case where an input component is
  used outside a form; one scalar with a Save/Cancel button is not a form. A row that edits more than one field, or that
  validates, does become one.

---

## 5. Typical Data Flow

```text
Repository (Infra)
 ↓
Domain Entity (Domain)
 ↓
Use Case (Application)
 ↓
Controller (UI Hook)
 ↓
Mapper (UI Conversion)
 ↓
ViewModel (UI State)
 ↓
React Component (Surface)
```

### Form Submit Data Flow (Mandatory)

```text
Form State (Controller hook; RHF)
 ↓
Form ViewModel (Zod Schema) — resolver for field display, explicit parse as the gate
 ↓
Mapper (mapXxxVMToDomain)
 ↓
Use Case
```

### 5.1 全 app 失敗畫面的資料方向

啟動期不可回復的失敗（如認證後端不可達）由 infra **以資料形式**回報，不自行 render UI。
資料分兩段，職責各在一層：

- **埠由 domain 宣告**：`AuthUser`（`{ uid, email }`）與 `AuthGateway` 契約住 `src/domains/auth`；infra 只實作
  gateway，Firebase 型別全部關在那一個檔內。UI 因此完全不必知道 Firebase 型別。
- **infra 只給錯誤碼**：`AuthInitErrorCode | null` 經 `AuthGateway` 的訂閱回呼送上來。值域是**單一宣告**
  （`src/domains/auth/authInitError.ts`），infra 與 UI 都由此 import；infra 不含任何顯示文字。
- **文案住 `constants`**：`ui/constants/app/startupFailure.ts` 的 `STARTUP_FAILURE_COPY` 是唯一的「錯誤碼 → 文字」
  來源（依規則 7）。鍵的完整性由 `Record<AuthInitErrorCode, …>` 在 `tsc` 時保證。
- **UI provider 聚合**：`ui/contexts/AuthStateProvider.tsx` 把 gateway 的觀測值組成 `AuthState`。
  失敗時 `loading` 保持 true（初始化從未落定），因此該狀態讀作「仍在初始化，而且失敗了」。
- **Controller 查表**：`features/app/hooks/useAuthGate.ts` 是 gate 唯一讀取 auth 的層（規則 6）。
- **Surface render**：`AuthGate`（`features/app`）依查表結果 render `AppFallback` 或放行 children。

`AuthGate` 掛在路由樹之外，`/login`、`/access-denied` 等不在 `ProtectedRoute` 底下的路由同樣受同一個失敗畫面保護。
`Toaster` 掛在 gate 外側，作為 system-level notification surface，載入期間仍可顯示通知。
infra 不得 import `src/ui/**`（見 §2 規則 10）。

### 5.2 gate 只擋失敗，等待屬於受保護路由

`AuthGate` **不因 `loading` 而擋住整個 app**。認證初始化期間路由樹照常 render：
`/login`、`/access-denied` 與認證回呼無關，立刻可見。

等待只發生在真的需要它的地方——`ProtectedRoute` 的 `pending` 分支。該分支 render
`GateSurface` ＋ Skeleton（`aria-busy`）而不是單行 `Loading...`，因為它撐的是整頁；
`LoadingLine` 只留給區塊內或非頁面的等待。

代價是未登入者直接開 `/` 會先看到一次骨架、再被導到 `/login`。這是刻意的：骨架比整頁
空白誠實，也比讓登入頁跟著等一個與它無關的 SDK 回呼好。`pending` 不導向，因此不會
在快取回呼抵達前後產生跳轉迴圈。

## 6. RWD 斷點契約

斷點決策見 [ADR-0044](../adr/0044-rwd-breakpoint-contract.md)。`md`(768px)是行動殼
與桌面殼的唯一切換點;兩殼皆為 sticky header + 置中最大寬度容器,無側欄。

## 6.1 導航所有權契約

主導航在所有斷點由 Pixel Pet 獨家擁有(見 [ADR-0055](../adr/0055-pixel-pet-single-navigator-ownership.md))。
行動 bottom nav 與 More sheet 已收編;行動版經 Pixel Pet 的 Navigator sheet 導航。
退場以「Pet + sheet 覆蓋 bottom nav 全部目的地與 More sheet 功能、不留斷點」為條件,已達成。
header 不含主導航;Navigator 清單即 `NAV_ITEMS` 扣除 Dashboard 與
Settings——Dashboard 由 header 品牌承擔、Settings 由 Avatar menu 承擔;Ctrl/Cmd+K 指
令面板為 Quick Access,涵蓋全部**頂層**路由,與 Navigator 清單互相獨立(見
[ADR-0055](../adr/0055-pixel-pet-single-navigator-ownership.md))。Settings 是全站
唯一帶子路由的表面:經 Avatar menu 進入後,區段以路由式頁籤切換,子路由不進
`NAV_ITEMS`。

四檔工作流視窗（Monthly Close、Portfolio Detail、Debt、Header）的視覺權重與操作
位置契約見 [ADR-0056](../adr/0056-workflow-first-surfaces.md):pipeline 為頁面主要層
級,mobile 步驟列去 Card,確認動作為繼續按鈕;Portfolio Detail 無快照管理入
口;Debt 列表列無常駐 Edit / Delete,動作在詳情 header;Header 無獨立 Settings 鈕
,Settings 在 Avatar menu。

## 6.2 Navigator 互動契約

Pixel Pet 是唯一主導航,不使用傳統 bottom nav 作為主 Navigator(所有權見 §6.1)。

- **定位**:桌機固定右下角;行動版為 bottom sheet。
- **命中區**:按鈕固定 44×44(觸控目標下限),底邊對齊 canvas 的 `anchor`(腳底),不是置中——置中會讓一半命中區落在腳下的空白。角色 96px 高、由按鈕上緣外溢,但外溢的美術是 `pointer-events-none`,**不會擴大命中區**;可點範圍就是那個 44×44 方框,外框無底色。
- **桌機**:click pet 展開 Navigator overlay(floating panel);hover 只做輕微反應,滑鼠移開 overlay **不**立即關閉(避免誤觸),由點擊外部或再點 pet 關閉。
- **行動版**:tap pet 開啟 Navigator bottom sheet;再 tap pet 或 Close 關閉;不使用 hover。
- **目的地**:清單內容、Dashboard 的 home 語意與 Quick Access 的獨立性見 §6.1 與 [ADR-0055](../adr/0055-pixel-pet-single-navigator-ownership.md);本節只定互動行為,不重述。
- **動畫**:panel／Sheet 進出場走 [`motion-system.md`](motion-system.md) 的動態 token。
- **美術素材**:遞交 sprite-forge 的 export,行為不動,契約見 §6.2.1。
- **寵物心情**:見 §6.2.2。Navigator 內目前的頁面以 accent 態高亮。

### 6.2.1 素材契約

素材只以 sprite-forge 的 export 形式進 repo:`assets/pet/manifest.json` 加 `assets/pet/clips/*.png`。App 只讀 manifest,frame 尺寸、frame 數、每格時長、是否循環、可播清單與繪製方向一律取自 manifest,不從圖片推斷。

選 manifest 而非沿用「一心情一資料夾、48px、由圖片長寬推斷格數、固定延遲、必定循環」:推斷邏輯會在 producer 每次改版時失效,而且 `loop: false`、facing、多變體、逐格時長四項演不出來。代價是 app 多一個要驗的格式與 facing 狀態;取捨選擇嚴格而非寬容——解析失敗整隻退回 placeholder,不做部分推斷,壞素材不會以扭曲比例留在畫面上。

- `PetMood` 就是 consumer 的 Situation,只出現在 manifest 的 `bindings`;`bindings` 出現 app 沒有行為的 key 不算版本不合,忽略即可(minor 可新增 situation),該 key 下的值仍必須合法。
- 每格時長取自 `timing`(格式 2.x):`timing.overrideMs[i] ?? timing.frameMs`。
- 動畫是否結束只由 `loop` 決定:`loop: true` 播完就回到 frame 0 繼續播,`loop: false` 播完停在最後一格。
- 情境分兩層(§6.2.2):常駐情境(`rest`、`sleep`)在 `loop: false` 的動畫播完時**重抽**同一情境的另一個 binding,且不重複當前那一支,因此會持續換動畫;事件情境播完一律回報結束落回底層,即使 manifest 標了 `loop: true` 也照樣回報,事件才不會卡住。
- 因此多重候選的常駐情境必須全為 `loop: false`(有 `loop: true` 就會被它釘住);`loop: true` 只留給單一候選的 `sleep`,其他底層情境即使只有一個候選也不得標 `loop: true`。binding 陣列重複 id 即權重,用來壓低短動畫的出現頻率。`idle-right` 是常駐錨點、權重最高,`turn` 這類短且會換邊的 clip 權重最低;權重在 repo 內的 `bindings` 調整,改動需回寫 sprite-forge,否則下次 export 會蓋掉。
- reduced-motion 不輪替:停在 frame 0,換心情才重抽。
- Facing 由 app 持有:**寵物全站預設朝左**,與 `authoredFacing` 相反時一律鏡像;`flipsFacing` 的動畫播畢時翻轉,該側只維持到下一個動畫,之後回到左(reduced-motion 時進場即翻、下次進場即回)。
- 未綁定的情境、或 manifest 解析失敗時退回 emoji placeholder;單一動畫缺 sheet 只淘汰該動畫。
- 以 `canvas` 尺寸 1:1 呈現、依 `canvas.anchor` 對位(`anchor` 必須落在 `canvas` 內,命中區懸在錨點的腳下);美術本身不接事件,`canvas` 超出 44px 的部分不可點。frame 0 為靜止姿勢,也是 reduced-motion 的落點。
- 單張 sheet 不能超過瀏覽器單邊點陣上限 16,384px:超過就整張被降採樣,1:1 的像素格會壞。長條以 `16,384 ÷ canvas.width` 為一頁切片繪製,維持 1:1;上限常數只在 `petManifest.ts`,不重複。
- 素材入 repo 前必須先由 sprite-forge 匯出,手寫的 png 目錄不再可讀;repo 內的 manifest 允許暫時不封閉(未綁定的情境走 placeholder),正式素材仍以 closed export 為準。`petManifest.contract.test.ts` 對實際出貨的 manifest 驗證上列規則。

### 6.2.2 心情契約

寵物是**吉祥物,不是狀態指示器**:它反映使用者正在做什麼,不代言財務資料,`usePetMood` 因此不讀任何 domain 資料。

- 心情分兩層:`rest`、`sleep` 是常駐底層;`move`、`nod`、`celebrate`、`alert` 是一次性事件,播畢落回底層。
- 優先序 `alert > celebrate > nod > move`;同級或更低的事件不打斷進行中的事件。事件不排隊,被打斷的動畫直接丟棄。
- 冷卻因心情而異(`petMood.ts`);`celebrate` 無冷卻,每次成功都領獎。
- 觸發:路由變更 → `move`;按下 pet → `nod`;一次成功的寫入命令(存檔、關帳工作流完成、還原、改名、啟停、刪除)→ `celebrate`;任何命令失敗或表單送出失敗 → `alert`。
- 寫入是否成功才算 `celebrate`:`alert` 與 `celebrate` 只在命令回報結果後發出,先跳頁再判斷結果會讓失敗的刪除看起來像成功。
- 無互動至 `SLEEP_AFTER_MS` 進 `sleep`;任何輸入醒回 `rest`;分頁隱藏時暫停計時,不累積,回到可見分頁直接醒回 `rest`。
- 底層與事件的動畫由 manifest 的 `loop` 決定;常駐情境播畢時由 `PetAvatar` 換播同情境的另一個 binding(只換素材,不換心情),事件播畢則回報 controller 決定下一個心情。
- reduced-motion 固定在 frame 0,事件立即結束回到底層;會換邊的動畫仍照樣在進場時換邊,只省略播放。
- 只買菜不喧嘩:初次載入、篩選、排序、換頁、背景重抓不觸發事件。
- 跨 feature 的觸發點不經過 React context,而是 `hooks/notify` 的模組級函式:只有心情時用 `celebrate` / `alert`,要連 Toast 一起出時用 `notifySaved` / `notifyFailed`,兩者不會各走各的。同時只掛一隻寵物,後掛的訂閱者覆蓋前者。

## 6.3 Header 責任

Global Header(sticky 系統狀態列)只負責:

- 品牌 ONE PIECE(點擊回 Dashboard)。
- Household switcher。
- Search / Command(Quick Access,見 §6.1)。
- System Status(靜態 `● SYSTEM ONLINE`)與今日日期。
- User(Avatar menu:Settings、Log out)。

不得放入:主導航(見 §6.1)、大量 shortcuts、Period selector、domain actions。Settings 收在 Avatar menu,header 無獨立 Settings 鈕(亦見 [ADR-0056](../adr/0056-workflow-first-surfaces.md))。Header 為 L1 浮動 chrome,材質契約見 [`design-system.md`](design-system.md)。

## 6.4 路由切分

`src/App.tsx` 靜態 import 的只有 shell 本身——provider、router、`AuthGate`、`Layout`——以及
`/login` 與 `/access-denied` 兩個入口頁;其餘每一條路由一律 `React.lazy()`,首屏因此不
下載任何 feature(Gallery 在 DEV 才存在,同樣是 lazy)。

- chunk 下載的等待一律用 `Suspense` 邊界,fallback 固定為 `PageSkeleton`
  (見 [`component-catalog.md`](component-catalog.md));不使用 `null`,也不使用整頁
  `LoadingLine`。
- `Layout` 的邊界掛在 `Outlet` 外側,因此 chunk 下載期間 header、footer 與 Pet 保持掛載,
  只有內容區換成骨架。
- 路由樹外的頁面(`/onboarding`、DEV 的 `/gallery`)各自帶自己的 `Suspense`,不得讓等待
  區塊冒泡到 `ErrorBoundary`。
- 會被 shell 恆常呼叫、且需要 Firestore 的 controller(`useHouseholdGuard`、
  `useHouseholdSwitcher`、`useDashboardCloseStatus`、`useRouteAuthorization` 的授權
  workflow、`AuthStateProvider` 的 profile 讀取)以動態 `import()` 取得 use case,讓啟動
  路徑只留 auth。新增同類 hook 時比照辦理。
- 閒置預取由 `features/app/prefetchRoutes.ts` 統一集中,只在 `Layout` 內觸發——那時
  使用者已登入,預取才不會把 Firestore 帶給登入頁訪客。預取用 `import()` 暖快取,
  不做 prerender。

以下為四檔視窗的手動 QA 清單,項目均為可觀察行為,作為版面變更的驗收面:

### 360px(手機直式)

- 頁面底部固定 Pixel Pet 按鈕;點擊展開 Navigator sheet,全部目的地完整可點。
- 無 bottom nav 與 More 按鈕;除固定 pet 按鈕外無其他浮動導航元素。
- 頂部列顯示 App 名稱與 household 切換器,不與 Logout 重疊。
- 交易列表呈現全寬度卡片式,日期篩選輸入與按鈕直向堆疊、各自佔滿列寬。
- 投影逐年明細為 compact rows(Year 與淨資產固定顯示,其餘欄位展開顯示),頁面與元件皆不出現水平捲軸。

### 768px(平板直式)

- 內容區為置中最大寬度容器,無側欄;無遮蓋、無異常留白。
- 主導航由 Pixel Pet Navigator 承擔,以 Navigator 清單呈現(`NAV_ITEMS` 扣除 Dashboard 與 Settings),完整可點、無換行截斷。
- 內容區無水平捲軸;交易列表日期篩選列允許折行,所有控制項完整可見。

### 1024px(平板橫式 / 小桌機)

- 版面與桌機一致,無平板專用元素。

### 1280px(桌機)

- 版面與 1024px 一致;內容容器置中,兩側留白對稱。
- 任何斷點皆不得出現整頁水平捲軸。

## 7. 動作位置與 List / Detail 責任切分

可查看 Detail 的資料以整列點擊進入 Detail,並依 List / Detail / Workflow 的責任邊界決定動作落點。**Action Hierarchy 只定義優先序;List / Detail 決定位置。**

### 7.1 責任切分

- **List** = Browse / Filter / Create / Reorder:檢視清單、內容區 filter(僅啟用中／含停用的狀態篩選屬 view filter,非資料變更)、create 入口、拖曳排序(見 [ADR-0059](../adr/0059-dnd-kit-shared-sortable.md))。view filter 與搜尋放在 List 內容區,不放 header。
- **List 是列的來源**:create 成功後 List 必須自行刷新,新列立刻出現,不得要求使用者手動重整。刷新是背景動作(首載後的 `loading` 不回到 Skeleton),也不進入表單的儲存中狀態。
- **Detail** = 該實體的管理動作:Edit(inline rename 或 Edit Form)、Activate/Deactivate、Danger Zone(刪除)。
- **Workflow** = 該工作流的主要動作:Confirm、Close Period。

### 7.2 List → Detail

可查看 Detail 的資料遵循 `Row → Click → Detail`,不在每列散落 `[View] [Edit] [Delete]`。

例外:無 Detail 頁的資料(如 Transaction)允許 row 端 ghost icon action(icon-only、muted 色、hover 才浮現語意),**不**適用於有 Detail 頁的資料。`data-table` 的列內動作與 pointer event priority 為權威,見 [`design-system.md`](design-system.md) 的 `data-table` 段。

### 7.3 Edit 表達方式

Detail 的編輯入口依欄位複雜度二選一:

- **單一 metadata 欄位**(名稱)→ `InlineEditableTitle` inline edit,掛在 PageHeader title slot。適用:Account / Project / Portfolio / Projection / Plan 名稱。
- **多欄位 configuration** → Edit Form(dialog 或 detail 區塊)。適用:Debt。

`PageHeader` 不知道「怎麼編輯名稱」——`title` 接受 `ReactNode`,由頁面自行傳入 `<InlineEditableTitle value={...} onSave={...} />`;儲存走既有 update command,成功後頁面自行 refetch／同步 state。

**詳細頁的 header 由 page 層擁有**:每個 detail 頁面自行渲染共用 `PageHeader`(title + 描述 + crumb + back 鈕 + header actions),detail 元件只渲染資料 sections。Account / Portfolio / Debt / Project 詳情頁皆屬此形:page 負責 header、loading/error/not-found 狀態與命令,資料 sections 抽成純 surface 元件(`AccountDetail` / `PortfolioDetail` / `DebtDetail` / `ProjectDetail`),後者只消費 VM 或已投影的資料,不自行取資料。四頁錯誤呈現一致:實體本身載入失敗→整頁 warning Alert + 重試;實體已在但某段資料(歷史／快照／彙總)載入失敗→header 下方 inline warning Alert + 重試,保留已載入的實體不清空(ADR-0072:載入失敗是 UNKNOWN,不是 EMPTY)。名稱編輯走 `InlineEditableTitle`(見上);`PortfolioForm` 只由列表頁的「新增組合」開啟(create)。取捨理由見 [ADR-0058](../adr/0058-portfolio-detail-header-migration.md)。

### 7.4 Lifecycle 控制

啟用／停用(activate/deactivate)屬 Detail 責任,不放在 List 列內:

- 掛在 PageHeader actions,緊鄰狀態顯示(badge/meta),讓狀態與改變狀態的動作成對。
- 標籤依狀態二選一:active 顯示「停用 {domain}」、inactive 顯示「啟用 {domain}」。
- 可逆動作用 outline variant;**lifecycle 停用是例外**:同一位置隨狀態換標籤的 activate/deactivate toggle,active 態的「停用 {domain}」用 destructive tone(inactive 態的「啟用 {domain}」仍用 outline)——停用把實體移出日常使用,紅色 tone 表達該後果。停用帳戶若當月有交易,先走 monthly-usage 檢查 + `useConfirm()`(DISABLE 標籤)。切換走既有 update command,成功後狀態即時反映。
- List 只呈現狀態(glyph/muted),不提供切換。

### 7.5 Action Hierarchy(優先序)

全站最多三層:

- **Primary**:主要完成動作(`SAVE` / `CONFIRM` / `CLOSE PERIOD` / domain create:`NEW`——新增帳戶／新增貸款／New Project／New Plan／新增交易／新增組合)。
- **Secondary**:次要動作(`EDIT` / `IMPORT` / `DEACTIVATE`,可逆,outline variant;惟 lifecycle deactivate 用 destructive tone,理由見 §7.4)。
- **Tertiary**:低干擾(`View details →` / `More`)。

一個 context 通常只需要一個 primary action;不要在同一區域堆疊多個 primary。

### 7.6 位置規則

- **List Header** = create action only(`New` / 新增 {domain});結算／設定等流程入口屬各自工作流頁面,不在 List header。
- **Detail Header** = 該實體的管理動作(Edit、Activate/Deactivate),緊鄰狀態顯示。
- **Workflow Header** = 該工作流的主要動作(Confirm、Close Period)。
- **Destructive**(Delete／移除)放頁面尾端 Danger Zone,永不升級到 header;Danger Zone 的刪除用 `button` 的 destructive variant。

> **Closing principle:Action Hierarchy defines priority; List / Detail defines placement.**

## 8. Linus's Final Word on UI

Don't over-engineer with 50 levels of abstraction just because some blog post told you so. If a component is simple, keep it simple. But if you start leaking business logic into a "Button Click" handler, I will find you.
