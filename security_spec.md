# Security Specification — 전주신동초 학급편성 자동화

## 1. Data Invariants
1. **Master Gate (Relational Sync)**: Access to `/rooms/{roomId}/classes/{classId}` (which stores student PII including parent phone numbers and home addresses) is strictly gated by `exists(/databases/$(database)/documents/rooms/$(roomId)/members/$(request.auth.uid))`.
2. **Passcode-Verified Membership**: A teacher can create `/rooms/{roomId}/members/{memberId}` ONLY if `memberId == request.auth.uid`, `exists(/databases/$(database)/documents/rooms/$(roomId))`, and `incoming().passcodeAttempt == get(/databases/$(database)/documents/rooms/$(roomId)).data.passcode` (or during atomic room creation where `getAfter(room).data.ownerId == request.auth.uid`).
3. **Immutable Ownership & Timestamps**: `ownerId`, `createdAt`, `roomId`, `academicYear`, and `grade` are immutable after creation; `createdAt` / `updatedAt` / `joinedAt` MUST equal `request.time`.
4. **Zero-Blanket List Queries**: No `allow list` rule calls `get()` or `exists()`. Student class sheets and emergency assignment plans disallow `list` completely (`allow list: if false;`) and are fetched strictly by deterministic document IDs (`class_1`..`class_12`, `plan_1`..`plan_3`) via `allow get`.
5. **Strict Key & Size Enforcement**: Every entity validates exact allowed/required keys via `hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update, and `.size()` limits on all strings, arrays, and maps.
6. **Emergency Multi-Plan Access & Isolation**: `/rooms/{roomId}/plans/{planId}` restricts `planId` strictly to `['plan_1', 'plan_2', 'plan_3']`, gates `get, create, update, delete` on `isRoomMember(roomId)`, locks immutable `roomId`/`planId`, bounds `label` (<= 40), `nextClassCount` (1..12), `maxStudentsPerClass` (1..45), and `assignments` map (<= 540 entries), and verifies `updatedBy == request.auth.uid` and `updatedAt == request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Email Spoof**: Write attempt with `email_verified: false` → `PERMISSION_DENIED`.
2. **Shadow Field Injection on Room**: Create `/rooms/y2025_g5_2025` with extra field `isAdmin: true` → `PERMISSION_DENIED`.
3. **Wrong Passcode Join**: Create `/rooms/y2025_g5_2025/members/{uid}` with `passcodeAttempt: "9999"` when room passcode is `"2025"` → `PERMISSION_DENIED`.
4. **Role Self-Escalation on Join**: Non-owner creates member doc with `role: "owner"` → `PERMISSION_DENIED`.
5. **Non-Member PII Read**: Authenticated non-member attempts `get` on `/rooms/y2025_g5_2025/classes/class_1` or `/plans/plan_1` → `PERMISSION_DENIED`.
6. **Student Class & Plan Collection Scraping**: Any user attempts `list` on `/rooms/y2025_g5_2025/classes` or `/plans` → `PERMISSION_DENIED`.
7. **OwnerId Hijack on Room Update**: Non-owner or owner attempts to alter `ownerId` or `createdAt` → `PERMISSION_DENIED`.
8. **Resource Poisoning via Oversized ID / Invalid Plan Slot**: Access path with 200-char invalid ID containing special characters or `plan_99` → `PERMISSION_DENIED`.
9. **Oversized Array/Map Injection**: Update `class_1` with 50 students (`students.size() > 45`) or `plan_1` with `assignments.size() > 540` / `label.size() > 40` → `PERMISSION_DENIED`.
10. **Client Timestamp Forgery**: Create room, update class sheet, or save plan with a forged client timestamp != `request.time` → `PERMISSION_DENIED`.
11. **Cross-User RoomList Read**: User A attempts to read or list `/userRooms/{userB}/joined` → `PERMISSION_DENIED`.
12. **Value Poisoning on Update**: Room member attempts to update `status` to `"hacked"` or `nextClassCount` to `99` on `plan_1` → `PERMISSION_DENIED`.
