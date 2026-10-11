# ORÈ CARE — Authentication Module API Specification

**Document Version:** 2.0.0  
**Status:** Approved & Implemented  
**Date:** 2026-10-05  
**Base Path:** `/api/auth` (and `/api/v1/auth`)  
**Security:** Stateless JWT Access Token (Bearer) + Cryptographic Refresh Token Rotation  

---

## 1. Authentication Architecture & Decisions

### 1.1 Customer Authentication (Phone + Password, WhatsApp-verified)
- **Sign-up** takes full name, mobile number and password. The number must be an Egyptian or GCC mobile
  (EG `+20`, SA `+966`, AE `+971`, KW `+965`, QA `+974`, BH `+973`, OM `+968`) and is stored as E.164.
  Local Egyptian numbers (`01012345678`) and `00`-prefixed numbers are accepted too.
- **Unique phone numbers:** a registered number gets `409 Conflict` at sign-up; the database also enforces
  `uq_users_phone_e164`, and a race on create is mapped to the same `409`.
- **No account before verification:** the name and the scrypt password hash are parked on the REGISTRATION
  code (`otp_verifications.registration_data`). The account is created only when that code is verified, and
  the parked data is cleared whenever a code is consumed or replaced.
- **Sign-in** is phone + password. Wrong password, unknown number, malformed number and staff accounts all get
  the same `401 Incorrect phone number or password.`; a suspended customer gets `403` only after the right password.
- **Forgot password** sends a PASSWORD_RESET code; the response is identical whether or not the number is
  registered. Resetting sets the new password, revokes every refresh token of the account and signs in.
  Customers created before passwords existed (empty password hash) use this once to choose a password.
- **Codes:** 6 digits, SHA-256 hashed, 5 minute expiry, 5 attempts each, one active code per phone. Codes are
  checked against their purpose, so a reset code can never finish a sign-up and vice versa.
- **Throttling (per phone and per IP, 15 minute window):** 5 / 30 code requests, 10 / 50 failed code checks,
  10 / 50 failed sign-ins. `OTP_RATE_LIMIT_ENABLED=false` is for local E2E runs only and is refused in production.

### 1.2 OTP delivery providers
| `OTP_PROVIDER` | Behaviour |
|---|---|
| `mock` (default) | No message is sent; the code is `MOCK_OTP_CODE` and is returned as `mockOtp`. Development only, refused in production. |
| `whatsapp_cloud` | A random code is sent with an approved WhatsApp **Authentication** template through the Meta Cloud API (`POST https://graph.facebook.com/{WHATSAPP_CLOUD_API_VERSION}/{WHATSAPP_CLOUD_PHONE_NUMBER_ID}/messages`). The code is the body parameter and the copy-code button parameter. Never returned by the API. |

`whatsapp_cloud` requires `WHATSAPP_CLOUD_ACCESS_TOKEN` and `WHATSAPP_CLOUD_PHONE_NUMBER_ID`; the template name
and language default to `otp_code` / `en`. If Meta refuses the message the code is retired and the API answers
`503 We couldn't send the verification code right now. Please try again.`

### 1.3 Administrative Authentication (Email + Password)
- System administrators (`role: ADMIN` or `SUPER_ADMIN`) authenticate via email and password credentials.
- Passwords are verified against the cryptographic `scrypt` hash (`scrypt:<salt>:<hash>`).
- Every successful administrator login records an immutable entry in `admin_audit_logs`.

### 1.4 Token Lifecycle & Rotation Security
- **Access Token:** Short-lived JWT (`15m` by default) containing `userId`, `phoneE164`, `email`, and `role`.
- **Refresh Token:** Long-lived JWT (`30d` by default) with an embedded unique `tokenId` (UUID v7 nonce) to ensure per-second uniqueness.
- **SHA-256 Token Hashing:** The database only stores a 64-character SHA-256 hash of the refresh token (`tokenHash`), preventing token exposure in the event of a database leak.
- **Token Reuse Detection:** If an already-revoked refresh token is presented (potential token theft/replay attack), the system immediately revokes **all** active sessions for that user and denies authentication.

---

## 2. API Endpoints Summary

| Method | Endpoint | Description | Access |
|---|---|---|---|
| `POST` | `/api/auth/register/request-otp` | Start sign-up (name, phone, password) and send a WhatsApp code | Public |
| `POST` | `/api/auth/register/resend-otp` | Resend the sign-up code from the pending sign-up (30 minutes) | Public |
| `POST` | `/api/auth/register/verify` | Verify the sign-up code, create the customer and sign in | Public |
| `POST` | `/api/auth/login` | Customer sign-in with phone and password | Public |
| `POST` | `/api/auth/password/forgot` | Send a password reset code over WhatsApp | Public |
| `POST` | `/api/auth/password/reset` | Set a new password with the reset code and sign in | Public |
| `POST` | `/api/auth/admin/login` | Sign in as an administrator using email & password | Public |
| `POST` | `/api/auth/refresh` | Rotate refresh token and obtain a fresh access token | Public |
| `POST` | `/api/auth/logout` | Revoke the active refresh token and end session | Public / Authenticated |

---

## 3. Endpoint Specifications

### 3.1 Start Sign-up (`POST /api/auth/register/request-otp`)

#### Request Body
```json
{
  "fullName": "Sara Ahmed",
  "phone": "+966501234567",
  "password": "Glow2026",
  "acceptTerms": true
}
```
`password`: 8-64 characters with at least one letter and one number. `fullName`: 2-120 characters.

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Verification code sent successfully",
  "data": {
    "phoneE164": "+966501234567",
    "channel": "WHATSAPP",
    "expiresInSeconds": 300,
    "mockOtp": "123456"
  }
}
```
*(`mockOtp` only exists with `OTP_PROVIDER=mock` outside production.)*

Errors: `400` unsupported number, `409` number already registered, `422` validation, `429` throttled, `503` delivery failed.

`POST /api/auth/register/resend-otp` takes `{ "phone": "+966501234567" }` and answers the same way; it reuses the
parked name and password, so the browser never keeps the password. `400` when there is no sign-up from the last
30 minutes, `409` when the number has been registered meanwhile.

---

### 3.2 Verify Sign-up (`POST /api/auth/register/verify`)

#### Request Body
```json
{
  "phone": "+966501234567",
  "otpCode": "123456"
}
```

#### Response (`201 Created`)
```json
{
  "success": true,
  "message": "Account registered successfully",
  "data": {
    "user": {
      "id": "01a0e734-ec7e-7560-a94e-0560bc36a255",
      "fullName": "Sara Ahmed",
      "phoneE164": "+966501234567",
      "email": null,
      "role": "CUSTOMER",
      "status": "ACTIVE",
      "avatarUrl": null
    },
    "tokens": {
      "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
      "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
    },
    "isNewUser": true
  }
}
```
Errors: `400` invalid / expired / used code, `409` number registered meanwhile, `429` throttled.

---

### 3.3 Customer Sign-in (`POST /api/auth/login`)

```json
{ "phone": "+201012345678", "password": "Glow2026" }
```
`200` with `{ user, tokens }` (same shape as above, without `isNewUser`). `401` for any credential failure,
`403` suspended, `429` after 10 failures for the phone (or 50 for the IP) in 15 minutes.

---

### 3.4 Forgot / Reset Password

`POST /api/auth/password/forgot` with `{ "phone": "+201012345678" }` always answers `200` with
`{ phoneE164, channel, expiresInSeconds }`; a code is only created and sent when a customer owns the number.

`POST /api/auth/password/reset`:
```json
{ "phone": "+201012345678", "otpCode": "123456", "password": "NewGlow2027" }
```
`200` with `{ user, tokens }`. All earlier refresh tokens of the account are revoked. `400` invalid code,
`403` suspended, `422` weak password.

---

### 3.5 Admin Login (`POST /api/auth/admin/login`)

Authenticates system administrators and logs audit entry.

#### Request Body
```json
{
  "email": "admin@orecare.com",
  "password": "Admin@OreCare2026!"
}
```

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Administrator authenticated successfully",
  "data": {
    "user": {
      "id": "01a0e734-ec7e-7560-a94e-0560bc36a255",
      "fullName": "ORÈ CARE Administrator",
      "phoneE164": "+201000000000",
      "email": "admin@orecare.com",
      "role": "SUPER_ADMIN",
      "status": "ACTIVE",
      "avatarUrl": null
    },
    "tokens": {
      "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
      "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
    }
  }
}
```

---

### 3.6 Refresh Token (`POST /api/auth/refresh`)

Rotates the refresh token and returns a newly minted access token and refresh token.

#### Request Body
```json
{
  "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Token refreshed successfully",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
}
```

---

### 3.7 Logout (`POST /api/auth/logout`)

Revokes the active refresh token and invalidates the session.

#### Request Body
```json
{
  "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Logged out successfully",
  "data": {
    "loggedOut": true
  }
}
```

---

## 4. Error Responses

All error scenarios return standardized envelopes:

### Invalid OTP / Exceeded Attempts (`400 Bad Request`)
```json
{
  "success": false,
  "message": "Invalid verification code.",
  "code": "BAD_REQUEST"
}
```

### Invalid Credentials (`401 Unauthorized`)
```json
{
  "success": false,
  "message": "Invalid email or password.",
  "code": "UNAUTHORIZED"
}
```

### Compromised / Replayed Token (`401 Unauthorized`)
```json
{
  "success": false,
  "message": "Compromised refresh token detected. All sessions revoked. Please log in again.",
  "code": "UNAUTHORIZED"
}
```

### Account Suspended (`403 Forbidden`)
```json
{
  "success": false,
  "message": "Your account has been suspended. Please contact customer support.",
  "code": "FORBIDDEN"
}
```
