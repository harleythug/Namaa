# Security Specification — Namaa Portfolio Firestore Rules

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every document under `/users/{userId}`, `/users/{userId}/assets/{assetId}`, and `/users/{userId}/transactions/{transactionId}` is strictly private to `request.auth.uid == userId` with `request.auth.token.email_verified == true`.
2. **Master Gate Consistency**: Subcollection `assets` and `transactions` documents can only be created, read (`get`), updated, or deleted if the parent `/users/{userId}` document exists and its `ownerId == request.auth.uid`.
3. **Immutable Ownership & Timestamps**: `ownerId` and `createdAt` can never be modified after creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
4. **No Shadow Fields / Bounded Inputs**: Every `create` validates both `hasAll` and `hasOnly`. Every `update` validates `isValid[Entity](incoming())` and `incoming().diff(existing()).affectedKeys().hasOnly(...)`. Every string has a `.size()` limit, and `dividendMonths` is bounded to `size() <= 12`.
5. **No PII Stored in Firestore**: Email, display name, and avatar stay in Firebase Auth memory and are never persisted into Firestore documents.

## 2. The Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Cross-user read**: Authenticated user `uid_B` attempts `get` on `/users/uid_A/assets/2222_SR`.
2. **Cross-user list**: Authenticated user `uid_B` attempts `list` on `/users/uid_A/transactions`.
3. **Unverified email write**: Authenticated user with `email_verified: false` attempts `create` on `/users/uid_A`.
4. **Identity spoofing on create**: User `uid_A` creates `/users/uid_A` with `{ ownerId: "uid_B", ... }`.
5. **Shadow field injection on create**: User `uid_A` creates `/users/uid_A` with extra ghost key `{ isAdmin: true }`.
6. **Shadow field injection on update**: User `uid_A` updates `/users/uid_A` adding `{ role: "admin" }`.
7. **Immutable ownerId mutation**: User `uid_A` updates `/users/uid_A/assets/2222_SR` changing `ownerId` to `"uid_B"`.
8. **Immutable createdAt mutation**: User `uid_A` updates `/users/uid_A/transactions/tx_1` changing `createdAt`.
9. **Client-forged timestamp**: User `uid_A` creates `/users/uid_A` with client timestamp instead of `request.time`.
10. **ID poisoning**: User `uid_A` creates `/users/uid_A/assets/bad$id..with..slashes` or a 200-char ID.
11. **Value/Array poisoning**: User `uid_A` creates an asset with `dividendMonths` of length 15 or `zakatNote` of length 1000 chars.
12. **Orphaned subcollection write**: User `uid_A` creates `/users/uid_A/assets/2222_SR` before `/users/uid_A` parent document exists.
