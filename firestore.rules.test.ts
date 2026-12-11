/**
 * Security Rules Specification Verification Suite (Dirty Dozen Payloads)
 * Covers all 12 adversarial cases defined in security_spec.md against firestore.rules.
 */

export interface AdversarialTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  enforcedByRule: string;
}

export const DIRTY_DOZEN_TESTS: AdversarialTestCase[] = [
  {
    id: 1,
    name: 'Unverified Email Spoof',
    operation: 'create',
    path: '/rooms/y2025_g5_p2025',
    auth: { uid: 'teacher_1', email_verified: false },
    payload: { roomId: 'y2025_g5_p2025', ownerId: 'teacher_1' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'isVerifiedUser() requires request.auth.token.email_verified == true',
  },
  {
    id: 2,
    name: 'Shadow Field Injection on Room',
    operation: 'create',
    path: '/rooms/y2025_g5_p2025',
    auth: { uid: 'teacher_1', email_verified: true },
    payload: { roomId: 'y2025_g5_p2025', isAdmin: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidGradeRoom() enforces data.keys().hasOnly([...])',
  },
  {
    id: 3,
    name: 'Wrong Passcode Join',
    operation: 'create',
    path: '/rooms/y2025_g5_p2025/members/teacher_2',
    auth: { uid: 'teacher_2', email_verified: true },
    payload: { uid: 'teacher_2', role: 'teacher', passcodeAttempt: '9999' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'incoming().passcodeAttempt == get(room).data.passcode',
  },
  {
    id: 4,
    name: 'Role Self-Escalation on Join',
    operation: 'create',
    path: '/rooms/y2025_g5_p2025/members/teacher_2',
    auth: { uid: 'teacher_2', email_verified: true },
    payload: { uid: 'teacher_2', role: 'owner', passcodeAttempt: '2025' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'owner role requires getAfter(room).data.ownerId == request.auth.uid',
  },
  {
    id: 5,
    name: 'Non-Member PII Read',
    operation: 'get',
    path: '/rooms/y2025_g5_p2025/classes/class_1',
    auth: { uid: 'outsider_9', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'Master Gate isRoomMember(roomId) on classes/{classId}',
  },
  {
    id: 6,
    name: 'Student Class Collection Scraping',
    operation: 'list',
    path: '/rooms/y2025_g5_p2025/classes',
    auth: { uid: 'teacher_1', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'allow list: if false on classes/{classId}',
  },
  {
    id: 7,
    name: 'OwnerId Hijack on Room Update',
    operation: 'update',
    path: '/rooms/y2025_g5_p2025',
    auth: { uid: 'teacher_2', email_verified: true },
    payload: { ownerId: 'teacher_2' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'incoming().ownerId == existing().ownerId and affectedKeys().hasOnly(...)',
  },
  {
    id: 8,
    name: 'Resource Poisoning via Oversized ID',
    operation: 'get',
    path: `/rooms/${'a'.repeat(200)}`,
    auth: { uid: 'teacher_1', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidId(roomId) enforces size() <= 128 and regex ^[a-zA-Z0-9_\\-]+$',
  },
  {
    id: 9,
    name: 'Oversized Array Injection',
    operation: 'update',
    path: '/rooms/y2025_g5_p2025/classes/class_1',
    auth: { uid: 'teacher_1', email_verified: true },
    payload: { students: Array.from({ length: 50 }, (_, i) => ({ id: `s_${i}` })) },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidClassSheet() enforces data.students.size() <= 45',
  },
  {
    id: 10,
    name: 'Client Timestamp Forgery',
    operation: 'create',
    path: '/rooms/y2025_g5_p2025',
    auth: { uid: 'teacher_1', email_verified: true },
    payload: { createdAt: '1999-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'incoming().createdAt == request.time',
  },
  {
    id: 11,
    name: 'Cross-User RoomList Read',
    operation: 'list',
    path: '/userRooms/teacher_1/joined',
    auth: { uid: 'teacher_2', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'userId == request.auth.uid on userRooms/{userId}/joined',
  },
  {
    id: 12,
    name: 'Value Poisoning on Status Update',
    operation: 'update',
    path: '/rooms/y2025_g5_p2025/classes/class_1',
    auth: { uid: 'teacher_1', email_verified: true },
    payload: { status: 'hacked_status' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidClassSheet() enforces data.status in [not_started, in_progress, completed]',
  },
  {
    id: 13,
    name: 'Plan Collection Scraping via List',
    operation: 'list',
    path: '/rooms/y2025_g5_p2025/plans',
    auth: { uid: 'teacher_1', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'allow list: if false on plans/{planId}',
  },
  {
    id: 14,
    name: 'Invalid Emergency Plan Slot Injection',
    operation: 'create',
    path: '/rooms/y2025_g5_p2025/plans/plan_99',
    auth: { uid: 'teacher_1', email_verified: true },
    payload: { planId: 'plan_99', roomId: 'y2025_g5_p2025', label: '비상 99안' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'planId in [plan_1, plan_2, plan_3] & isValidAssignmentPlan()',
  },
  {
    id: 15,
    name: 'Emergency Plan Out-of-Range ClassCount & Shadow Field',
    operation: 'update',
    path: '/rooms/y2025_g5_p2025/plans/plan_1',
    auth: { uid: 'teacher_1', email_verified: true },
    payload: { nextClassCount: 99, extraFlag: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidAssignmentPlan() enforces nextClassCount <= 12 and hasOnly([...])',
  },
  {
    id: 16,
    name: 'Non-Owner Teacher Cannot Toggle useAcademicLevel',
    operation: 'update',
    path: '/rooms/y2025_g5_p2025',
    auth: { uid: 'teacher_2', email_verified: true },
    payload: { useAcademicLevel: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'Action 2 teacher affectedKeys() excludes useAcademicLevel; only Action 1 owner may update it',
  },
];
