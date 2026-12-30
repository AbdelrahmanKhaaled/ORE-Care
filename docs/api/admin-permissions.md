# Admin permissions and audit

Extends the existing `UserRole` enum. Roles are not dynamic.

| Role | Access |
| --- | --- |
| `SUPER_ADMIN` | Every admin route. No rows in `admin_permissions`. |
| `ADMIN` | Only permission codes assigned in `admin_permissions`. |
| `CUSTOMER` | No admin routes. |

`requirePermission(code)` runs after authentication and before Zod validation.

## Catalog

Seeded by `prisma/seeds/permissions.seed.ts` (idempotent upsert by `code`). Modules: Dashboard, Users, Products, Categories, Brands, Orders, Inventory, Reviews, Analytics, Notifications, Audit, Skin Profiles.

Clients send permission **codes**. The API resolves them to ids. Unknown codes are rejected with `422`.

## Routes

All paths are also available under `/api/v1`.

| Method | Path | Who |
| --- | --- | --- |
| `GET` | `/api/admin/permissions` | `USERS_VIEW` (super admin bypasses) |
| `POST` | `/api/admin/users/admins` | `SUPER_ADMIN` only |
| `GET` | `/api/admin/users/:id/permissions` | `USERS_VIEW` |
| `PATCH` | `/api/admin/users/:id/permissions` | `SUPER_ADMIN` only. Replaces the set. Cannot target yourself, a customer, or a super admin. |
| `GET` | `/api/admin/audit-logs` | `AUDIT_VIEW` |

`POST /api/admin/users/admins` body: `fullName`, `email`, `password`, `phone`, `permissions[]`. The response never includes `password` or `passwordHash`.

Sensitive admin writes call `AuditService.log()` after the business operation succeeds: product create/update/delete, category create/update/delete, order status change, user status change, stock adjustment, review moderation, admin creation, and permission replacement.

`AdminAuditLog.adminId` is stored in the existing `actor_user_id` column. Admin login still writes `ADMIN_LOGIN` into `changes`. Newer actions use `oldValue` and `newValue`.

## Skin data

| Code | Allows |
| --- | --- |
| `SKIN_QUESTIONNAIRE_MANAGE` | Edit and publish the skin questionnaire |
| `SKIN_PROFILES_VIEW` | Read a customer's skin answers |
| `ROUTINE_TEMPLATE_PUBLISH` | Publish a routine structure. `PRODUCT_INTELLIGENCE_APPROVE` still allows it too |
| `SKIN_OPERATIONS_MANAGE` | Refresh recommendation totals and retry failed background tasks. `SETTINGS_UPDATE` still allows it too |

None is granted automatically. Opening a customer's answers writes `SKIN_PROFILE_VIEWED` **before** the data is returned, without any answer in the record; if the record cannot be written, the request fails.
