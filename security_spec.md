# Brotherhood'S Security Specification

## Data Invariants
1. **Default Deny**: All Firestore documents are denied unless matched by an explicit rule.
2. **RBAC Isolation**: Only verified administrators (`admins/{uid}` or verified runtime owner email `shareyourthoughtssendmail@gmail.com`) can approve members, mutate roles/designations, approve payments, issue receipts, edit organization/payment settings, manage ledger, or publish app releases.
3. **Applicant Self-Escalation Guard**: On account creation in `users/{uid}`, non-admin users are strictly locked to `role == 'applicant'`, `status == 'pending'`, and `designation == null`.
4. **PII Isolation**: Full member profiles (`users/{uid}`) containing mobile numbers, emails, and addresses are readable strictly by the profile owner or an admin. Public directory/committee/blood donor cards live in `public_members/{uid}` without email or permanent address.
5. **Verified-Member-Only Chat**: Reading or posting inside `groups/{groupId}/messages` requires membership in `groups/{groupId}/members/{uid}` (or admin).
6. **Payment Integrity**: Members can only create `payments` with `status == 'pending'` and `uid == request.auth.uid`. Only admins can transition a payment to `approved` or `rejected` or create `receipts`.
7. **Sequential Integrity & Strict Keys**: Every document enforces `isValidId()` on single-doc operations, bounded string/array sizes, and explicit `hasOnly` / `affectedKeys` guards.
8. **Secure List Queries**: Collection `list` rules on private collections (`users`, `payments`, `installments`, `receipts`, `notifications`) strictly enforce ownership (`resource.data.uid == request.auth.uid`) or `isAdmin()`.

## Dirty Dozen Test Payloads (Must Return PERMISSION_DENIED)
1. Applicant creates `users/{uid}` with `role: "super_admin"` or `status: "active"`.
2. Non-admin updates own `users/{uid}` with `affectedKeys: ["designation", "role"]`.
3. Signed-in user reads another member's `users/{otherUid}` PII document.
4. Non-admin submits `payments` doc with `status: "approved"`.
5. Non-admin updates a pending `payments` doc to `status: "approved"`.
6. Non-admin creates a `receipts` doc directly.
7. Non-admin updates `settings/organization` or `settings/payment_methods`.
8. Non-admin updates `app_config/latest_release` to push a malicious APK URL.
9. Pending applicant (not in `groups/brotherhoods-official/members`) reads or writes messages in the official group.
10. Member posts a message with spoofed `senderId` belonging to another user.
11. Unverified email spoofing the admin email attempts admin write.
12. Attacker attempts to inject a shadow field (`isVerified: true`) or 100KB string into a notice or blood request.
