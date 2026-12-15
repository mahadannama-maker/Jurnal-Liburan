# Security Specification — Jurnal Liburan Ma'had An-Nama'

## 1. Data Invariants
1. Every document ID across all collections must match `^[a-zA-Z0-9_\-]+$` with length 1–128.
2. Only verified authenticated Admins (`request.auth.token.email_verified == true` and bootstrapped email `mahad.annama2627@gmail.com` or existing `admin_profiles/{uid}`) can mutate admin profiles, app settings, classes, students, holiday periods, tasks, assignments, or verification statuses.
3. Timestamps (`createdAt`, `updatedAt`, `submittedAt`) are validated on write to prevent fabricated backdating.
4. No unauthenticated blanket reads or writes on PII or submission collections (`students`, `task_submissions`, `submission_history`, `admin_profiles`).
5. No client-supplied final scores (`baseScore`, `bonusScore`, `totalScore`) may bypass admin/server recalculation.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read on `/admin_profiles/x` -> `PERMISSION_DENIED`.
2. Unauthenticated write on `/app_settings/global` -> `PERMISSION_DENIED`.
3. Non-admin authenticated user creating `/admin_profiles/{uid}` with `role: 'super_admin'` -> `PERMISSION_DENIED`.
4. Unverified email admin attempting write on `/classes/c1` -> `PERMISSION_DENIED`.
5. Admin write on `/classes/bad$id` with invalid ID characters -> `PERMISSION_DENIED`.
6. Write on `/classes/c1` containing an extra shadow field `isAdmin: true` -> `PERMISSION_DENIED`.
7. Write on `/students/s1` with 20KB `fullName` string -> `PERMISSION_DENIED`.
8. Non-admin attempting `list` on `/task_submissions` without ownership -> `PERMISSION_DENIED`.
9. Non-admin attempting `update` on `/task_submissions/sub1` changing `verificationStatus` to `'approved'` -> `PERMISSION_DENIED`.
10. Write on `/holiday_tasks/t1` with negative `minTarget` -> `PERMISSION_DENIED`.
11. Write on `/task_submissions/sub1` with `submittedAt` spoofed outside `request.time` -> `PERMISSION_DENIED`.
12. Delete on `/submission_history/h1` by any non-admin -> `PERMISSION_DENIED`.
