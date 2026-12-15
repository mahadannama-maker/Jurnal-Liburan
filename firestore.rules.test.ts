/**
 * Security rules specification test cases corresponding to security_spec.md.
 * Run against Firebase Emulator Suite when testing locally.
 */
export const dirtyDozenSecurityCases = [
  { id: 1, description: 'Unauthenticated read on /admin_profiles/x', expected: 'PERMISSION_DENIED' },
  { id: 2, description: 'Unauthenticated write on /app_settings/global', expected: 'PERMISSION_DENIED' },
  { id: 3, description: 'Non-admin creating /admin_profiles/{uid} with super_admin', expected: 'PERMISSION_DENIED' },
  { id: 4, description: 'Unverified email admin write on /classes/c1', expected: 'PERMISSION_DENIED' },
  { id: 5, description: 'Invalid document ID characters (/classes/bad$id)', expected: 'PERMISSION_DENIED' },
  { id: 6, description: 'Shadow extra field injection (isAdmin: true)', expected: 'PERMISSION_DENIED' },
  { id: 7, description: 'Oversized string (20KB fullName on /students/s1)', expected: 'PERMISSION_DENIED' },
  { id: 8, description: 'Non-admin list on /task_submissions', expected: 'PERMISSION_DENIED' },
  { id: 9, description: 'Non-admin updating verificationStatus to approved', expected: 'PERMISSION_DENIED' },
  { id: 10, description: 'Negative minTarget on /holiday_tasks/t1', expected: 'PERMISSION_DENIED' },
  { id: 11, description: 'Client-spoofed submittedAt timestamp', expected: 'PERMISSION_DENIED' },
  { id: 12, description: 'Delete attempt on immutable /submission_history/h1', expected: 'PERMISSION_DENIED' },
];
