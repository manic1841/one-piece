# Monthly close reopen and cascade demotion

**日期：** 2026-09-24
**狀態：** 已被 [ADR-0070](0070-pause-forces-sequential-walk.md) 部分取代（cascade reopen 段）
**規範來源：** [monthly-close.md](../monthly-close.md) §2（`重新開啟`、`連鎖降級` 段）

Reopening a closed monthly close was requested: a user may need to correct
history after the period was finalized. We decided reopening withdraws only
the finalize decision — the period returns to `IN_PROGRESS` with Financial
Reports and Close Period reset to `PENDING` (reports regenerate and the period
is re-closed through normal confirmation), while earlier completed stages are
kept. Because a later closed period may rest on pre-correction history,
reopening a period also demotes every later `CLOSED` period to `NEEDS_REVIEW`
with `reviewSourceStageId = null`; those periods never auto-restore and are
recovered by manually reopening them through the same confirm-dialog flow.

**修訂（ADR-0070）：** cascade-demoted 期間的重開不再沿用「只撤回定案、保留
已完成階段」——降級代表定案可能基於修正前的歷史，重開後全部階段重設為
`PENDING` 且狀態維持 `NEEDS_REVIEW`，恢復必須走強制的順序行走（見 ADR-0070）。
`CLOSED` 期間的重開維持本 ADR 的原始行為。

Considered options: a new `REOPENED` status value (rejected — indistinguishable
from `IN_PROGRESS` in every consumer), resetting all eight stages to `PENDING`
(rejected — loses confirmation history and risks duplicate ledger entries from
re-running transaction stages; the cascade-reopen revision supersedes this for
demoted periods, where a full walk is the point), and cascading to all later
periods regardless of status (rejected — `IN_PROGRESS`/`OPEN` periods have no
finalized output to invalidate; their Financial Reports confirmation computes
from corrected data).

Consequences: the reopen guard accepts both `CLOSED` and paused (`NEEDS_REVIEW`)
periods; the reopened period and its cascade demotions commit in a single
Firestore batch, so the reopen is all-or-nothing; the Dashboard's "latest closed
month" anchor temporarily falls back to the previous closed period until the
reopened month is re-closed.

**修訂（ADR-0080）：** 就緒檢查不再是暫停來源後，原本的 guard 只接受 `CLOSED`
與連鎖降級，帶 `reviewSourceStageId = COMPLETENESS_CHECK` 的 legacy 暫停反而
不能重開，走錯沒有退路。現在任何 `NEEDS_REVIEW` 都可重開，legacy 暫停走與
`CLOSED` 相同的分支（回到 `IN_PROGRESS`、只重設報表與關帳）。`reviewSourceStageId`
降級為只讀的 legacy 標記，不再用來區分暫停種類。
