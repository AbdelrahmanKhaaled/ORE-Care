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
- **Biometric sign-in (§5)** issues sessions through the same token issuance: the same access token, and a refresh token stored in the same table with the same rotation and reuse detection. It is not a separate token system.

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
| `POST` | `/api/auth/biometric/register` | Register this device's public key for biometric sign-in (§5) | Authenticated (customer) |
| `POST` | `/api/auth/biometric/challenge` | One-time challenge for a biometric sign-in (§5) | Public |
| `POST` | `/api/auth/biometric/verify` | Verify the device signature and sign in (§5) | Public |
| `DELETE` | `/api/auth/biometric/{deviceId}` | Disable biometric sign-in for one of your devices (§5) | Authenticated |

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

---

## 5. Biometric sign-in (device-bound keys)

Face ID / Touch ID / fingerprint sign-in for the customer app. **The biometric check happens only on the device.**
The backend never receives, stores or processes a face image, fingerprint, biometric template or any other
biometric data, and never sees the private key. It stores the device's **public key** and accepts a signature over a
one-time challenge it issued as proof that the device's biometric-protected private key was used. It cannot tell
(and does not care) which biometric unlocked the key.

### 5.1 Flow

```
First time (after a normal sign-in)                 Later (no session, e.g. after logout)
-----------------------------------                 -------------------------------------
POST /auth/login            -> tokens               POST /auth/biometric/challenge {deviceId}
create P-256 key in Secure Enclave /                   -> {challengeId, signedMessage, ...}
  Android Keystore (biometric required)             biometric prompt unlocks the key; sign signedMessage
POST /auth/biometric/register (Bearer)              POST /auth/biometric/verify {deviceId, challengeId, signature}
  {deviceId, publicKey, algorithm: "ES256"}            -> {user, tokens}   (same as POST /auth/login)
```

### 5.2 Cryptographic contract

| Item | Value |
|---|---|
| Algorithm | `ES256`: ECDSA on NIST P-256 (secp256r1 / prime256v1) with SHA-256. The only value accepted. |
| Key storage | iOS: Secure Enclave key (`kSecAttrTokenIDSecureEnclave`, `kSecAttrKeyTypeECSECPrimeRandom`, 256 bits) with an access control requiring `.biometryCurrentSet` (or `.biometryAny`). Android: Keystore `KeyPairGenerator` `EC` / `secp256r1`, `PURPOSE_SIGN`, `DIGEST_SHA256`, `setUserAuthenticationRequired(true)` (StrongBox when available), used through `BiometricPrompt` with a `CryptoObject(Signature)`. |
| `publicKey` encoding | Base64 of **either** the DER SubjectPublicKeyInfo (91 bytes; Android `publicKey.encoded`) **or** the raw uncompressed point `0x04 ‖ X ‖ Y` (65 bytes; iOS `SecKeyCopyExternalRepresentation`). Both are stored as the same SPKI. |
| `challenge` encoding | 32 random bytes, base64url without padding (43 ASCII characters). Treat it as an opaque string. |
| What is signed | The UTF-8 bytes of **`signedMessage`**, returned by the challenge endpoint, exactly as received. It is always `ore-care-biometric-login:v1:<challengeId>:<challenge>` (all ASCII). Do not sign the challenge alone, do not decode it, do not add a newline. |
| Hashing | SHA-256, done by the platform signing call: iOS `SecKeyCreateSignature(key, .ecdsaSignatureMessageX962SHA256, data)`; Android `Signature.getInstance("SHA256withECDSA")`. Do not pre-hash. |
| `signature` encoding | Base64 of the **DER** (ASN.1 `SEQUENCE { r, s }`, X9.62) signature, usually 70–72 bytes, which is what both calls above return. The raw 64-byte `r ‖ s` form is refused. |
| Base64 | Standard alphabet (RFC 4648 §4) expected; the URL-safe alphabet and missing padding are also accepted. No line breaks (Android: `Base64.NO_WRAP`). |
| What is submitted | `deviceId`, `challengeId` and `signature`. The raw challenge and the message are **not** sent back: the server rebuilds the message from what it stored. |

**Test vector** (public data only; the private key was discarded). The server accepts this signature for this key
and message; use it to check message construction and encodings:

```
publicKey (raw point, iOS form)  BK9fQ98DW20FOuJeH+60RunPwgYYSKrocJXnLcpSG12piQ/MDVm3bfzWZxknmtqjEutGwBF7oIHnJX6ra83cFbg=
publicKey (SPKI, Android form)   MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEr19D3wNbbQU64l4f7rRG6c/CBhhIquhwlectylIbXamJD8wNWbdt/NZnGSea2qMS60bAEXuggeclfqtrzdwVuA==
challengeId                      0193b2f4-7c1e-7a3d-9f5b-2c8e4d6a1b90
challenge                        qUFCoDB1Mu4OPJn-c1zxfVHYXab7IMH6xV2qb85sGEg
signedMessage                    ore-care-biometric-login:v1:0193b2f4-7c1e-7a3d-9f5b-2c8e4d6a1b90:qUFCoDB1Mu4OPJn-c1zxfVHYXab7IMH6xV2qb85sGEg
signature (DER, base64)          MEUCIGmKNuZbEwggcF4ll1YxngJhMgLRl608Y7nOeY3EoI/wAiEAvIUsEFlIKYu1E+c7oL4gWDMN5aWO5NMPBIpD4FfZ0dc=
```

For manual tests without a phone, `backend/scripts/biometric-test-device.ts` creates a software test key
(`keygen`) and signs a `signedMessage` (`sign`).

### 5.3 `deviceId`

- A **UUID generated by the app** (`UUID().uuidString` / `UUID.randomUUID()`, v4 recommended) when biometric
  sign-in is turned on, stored next to the key reference in the Keychain / encrypted storage. Not a hardware
  identifier, not the FCM token. Any case is accepted; the server stores and returns it lowercase.
- **One credential per device.** Re-registering the same `deviceId` from the same account replaces the key
  (`200`). A `deviceId` whose credential belongs to **another account** is refused with `409` while that credential is
  active. When a different customer turns biometric sign-in on, the app should create a **new** key and a **new**
  `deviceId`, and discard the old ones.
- A customer can have several devices; each has its own `deviceId` and key.

### 5.4 Endpoints

#### `POST /api/v1/auth/biometric/register` (Bearer access token)
```json
{ "deviceId": "3f2b8c1e-9d4a-4f6b-8e2a-1c5d7e9f0a3b", "publicKey": "BK9fQ98DW20F...83cFbg=", "algorithm": "ES256" }
```
`201 Created` (new) or `200 OK` (this device was already registered by this customer; key replaced or unchanged):
```json
{
  "success": true,
  "message": "Biometric sign-in enabled for this device",
  "data": {
    "deviceId": "3f2b8c1e-9d4a-4f6b-8e2a-1c5d7e9f0a3b",
    "algorithm": "ES256",
    "createdAt": "2026-12-09T10:15:00.000Z",
    "updatedAt": "2026-12-09T10:15:00.000Z",
    "lastUsedAt": null
  }
}
```
Errors: `401` no/invalid access token · `403` not a customer account, or suspended · `409` device set up on another
account · `422` invalid `deviceId`, key or algorithm, **or any extra field** (bodies are strict: no `userId`, no
biometric data, no private key).

#### `POST /api/v1/auth/biometric/challenge` (public)
```json
{ "deviceId": "3f2b8c1e-9d4a-4f6b-8e2a-1c5d7e9f0a3b" }
```
`200 OK`:
```json
{
  "success": true,
  "message": "Biometric challenge created",
  "data": {
    "challengeId": "0193b2f4-7c1e-7a3d-9f5b-2c8e4d6a1b90",
    "challenge": "qUFCoDB1Mu4OPJn-c1zxfVHYXab7IMH6xV2qb85sGEg",
    "signedMessage": "ore-care-biometric-login:v1:0193b2f4-7c1e-7a3d-9f5b-2c8e4d6a1b90:qUFCoDB1Mu4OPJn-c1zxfVHYXab7IMH6xV2qb85sGEg",
    "algorithm": "ES256",
    "expiresAt": "2026-12-09T10:17:00.000Z",
    "expiresInSeconds": 120
  }
}
```
Errors: `401` "Biometric sign-in is not set up on this device. Please sign in with your password." (unknown or
revoked device: delete the local key and show password sign-in) · `422` invalid `deviceId` · `429` too many requests.
No tokens or account details are ever returned here.

#### `POST /api/v1/auth/biometric/verify` (public)
```json
{
  "deviceId": "3f2b8c1e-9d4a-4f6b-8e2a-1c5d7e9f0a3b",
  "challengeId": "0193b2f4-7c1e-7a3d-9f5b-2c8e4d6a1b90",
  "signature": "MEUCIGmKNuZbEwggcF4ll1YxngJhMgLRl608Y7nOeY3EoI/wAiEAvIUsEFlIKYu1E+c7oL4gWDMN5aWO5NMPBIpD4FfZ0dc="
}
```
`200 OK`: exactly the `POST /auth/login` response.
```json
{
  "success": true,
  "message": "Signed in successfully",
  "data": {
    "user": { "id": "0193…", "fullName": "Sara Ahmed", "phoneE164": "+966501234567", "email": null,
              "role": "CUSTOMER", "status": "ACTIVE", "avatarUrl": null },
    "tokens": { "accessToken": "eyJhbGciOi…", "refreshToken": "eyJhbGciOi…" }
  }
}
```
The refresh token is an ordinary session: rotate it with `POST /auth/refresh`, end it with `POST /auth/logout`.

| Status | Message | App action |
|---|---|---|
| `401` | Biometric sign-in is not set up on this device. Please sign in with your password. | Device unknown/revoked, or account gone: delete the local key, password sign-in. |
| `401` | This biometric sign-in request is not valid. Please try again. | Unknown `challengeId`, or a challenge of another device / replaced by a newer one: request a new challenge. |
| `401` | This biometric sign-in request has expired. Please try again. | Older than 120 s: request a new challenge. |
| `401` | This biometric sign-in request has already been used. Please try again. | Request a new challenge. |
| `401` | Biometric verification failed. Please try again or sign in with your password. | Signature does not match the registered key (wrong bytes signed, wrong encoding, or the key was replaced). |
| `401` | Biometric sign-in could not be completed. Please sign in with your password. | The device was revoked, or the account suspended/deleted, while signing in. |
| `403` | Your account has been suspended. Please contact customer support. | Same as password sign-in. |
| `422` | Request validation failed | Malformed body or extra field. |
| `429` | Too many biometric sign-in attempts… | Wait (`details.retryAfterSeconds`). |

#### `DELETE /api/v1/auth/biometric/{deviceId}` (Bearer access token)
`200 OK`: `{ "success": true, "message": "Biometric sign-in disabled for this device", "data": { "deviceId": "3f2b8c1e-…", "revoked": true } }`.
Repeating it is harmless. `404` when the device has no biometric sign-in on **your** account (including another
customer's device) · `401` no/invalid token · `422` invalid `deviceId`. Sessions are **not** signed out and other
devices keep biometric sign-in. Delete the local key too.

### 5.5 Challenge lifecycle

1. Issued by `POST /challenge` for the device's active credential: 32 random bytes, valid **120 seconds**, stored
   with its credential. Issuing a new one deletes the device's earlier challenges (at most one outstanding).
2. Consumed by `POST /verify` with one conditional update
   (`UPDATE … SET used_at = now WHERE id = ? AND credential_id = ? AND used_at IS NULL AND expires_at > now`),
   **before** the signature is checked: each challenge allows exactly one attempt, whatever its outcome, and of any
   number of concurrent attempts exactly one can win.
3. Deleted when the credential is re-registered, revoked or removed (account deletion).

### 5.6 Security rules

- The account is always taken from the stored credential, never from the request; bodies are strict.
- Sign-in is completed in one transaction that stores the session only if, at that moment, the account is active and
  not deleted and the credential is not revoked (conditional updates on the user row, then the credential row, then
  the refresh-token insert). A revocation, suspension or deletion that commits first makes the sign-in fail with no
  session; one that commits later behaves like a sign-out policy event (see below).
- Account rules match password sign-in: deleted accounts get `401`; suspended accounts get `403`, and only after a
  valid signature. Biometric sign-in is for customer accounts only.
- **Logout does not remove the biometric registration.** `POST /auth/logout` revokes that session only;
  biometric sign-in keeps working until the device is revoked (`DELETE /auth/biometric/{deviceId}`), re-registered
  by another key, or the account is deleted.
- **Revoking a device does not sign out** existing sessions, matching the current logout policy.
- **Account deletion** removes every biometric credential and challenge of the account in the same transaction.
- Throttling (15 minute window): 20 challenges per device / 60 per IP; 10 failed verifications per device / 50 per IP.
- No public key is returned by any endpoint and no biometric endpoint exists for admins.
