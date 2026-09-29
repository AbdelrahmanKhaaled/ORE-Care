# ORÈ CARE — Authentication Module API Specification

**Document Version:** 1.0.0  
**Status:** Approved & Implemented  
**Date:** 2026-09-28  
**Base Path:** `/api/auth` (and `/api/v1/auth`)  
**Security:** Stateless JWT Access Token (Bearer) + Cryptographic Refresh Token Rotation  

---

## 1. Authentication Architecture & Decisions

### 1.1 Customer Authentication (Passwordless Phone + OTP)
- Customers authenticate via their mobile phone number (supports local Egyptian numbers e.g. `01012345678` or international E.164 e.g. `+201012345678`).
- **Development / MVP Strategy:** Operates via a Mock OTP code (`env.MOCK_OTP_CODE ?? '123456'`), securely hashed via SHA-256 in the `otp_verifications` ledger. The plain OTP code is exposed only in development environments (`NODE_ENV !== 'production'`).
- **Registration on First Login:** If the phone number is not registered, entering the valid OTP creates the customer record (`role: CUSTOMER`), generates an initial `UserProfile`, and issues tokens (`201 Created`).

### 1.2 Administrative Authentication (Email + Password)
- System administrators (`role: ADMIN` or `SUPER_ADMIN`) authenticate via email and password credentials.
- Passwords are verified against the cryptographic `scrypt` hash (`scrypt:<salt>:<hash>`).
- Every successful administrator login records an immutable entry in `admin_audit_logs`.

### 1.3 Token Lifecycle & Rotation Security
- **Access Token:** Short-lived JWT (`15m` by default) containing `userId`, `phoneE164`, `email`, and `role`.
- **Refresh Token:** Long-lived JWT (`30d` by default) with an embedded unique `tokenId` (UUID v7 nonce) to ensure per-second uniqueness.
- **SHA-256 Token Hashing:** The database only stores a 64-character SHA-256 hash of the refresh token (`tokenHash`), preventing token exposure in the event of a database leak.
- **Token Reuse Detection:** If an already-revoked refresh token is presented (potential token theft/replay attack), the system immediately revokes **all** active sessions for that user and denies authentication.

---

## 2. API Endpoints Summary

| Method | Endpoint | Description | Access |
|---|---|---|---|
| `POST` | `/api/auth/request-otp` | Request a 6-digit OTP code for customer authentication | Public |
| `POST` | `/api/auth/verify-otp` | Submit OTP to sign in or register as a new customer | Public |
| `POST` | `/api/auth/admin/login` | Sign in as an administrator using email & password | Public |
| `POST` | `/api/auth/refresh` | Rotate refresh token and obtain a fresh access token | Public |
| `POST` | `/api/auth/logout` | Revoke the active refresh token and end session | Public / Authenticated |

---

## 3. Endpoint Specifications

### 3.1 Request OTP (`POST /api/auth/request-otp`)

Generates an active OTP verification record and dispatches it via the selected channel.

#### Request Body
```json
{
  "phone": "01012345678",
  "channel": "WHATSAPP"
}
```

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Verification code sent successfully",
  "data": {
    "phoneE164": "+201012345678",
    "channel": "WHATSAPP",
    "expiresInSeconds": 300,
    "mockOtp": "123456"
  }
}
```
*(Note: `mockOtp` is omitted when `NODE_ENV === 'production'`)*

---

### 3.2 Verify OTP (`POST /api/auth/verify-otp`)

Submits the OTP code to log in an existing customer or register a new user.

#### Request Body
```json
{
  "phone": "01012345678",
  "otpCode": "123456"
}
```

#### Response for New Customer (`201 Created`)
```json
{
  "success": true,
  "message": "Account registered successfully",
  "data": {
    "user": {
      "id": "01a0e734-ec7e-7560-a94e-0560bc36a255",
      "fullName": "Valued Customer",
      "phoneE164": "+201012345678",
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

#### Response for Existing Customer (`200 OK`)
```json
{
  "success": true,
  "message": "Signed in successfully",
  "data": {
    "user": {
      "id": "01a0e734-ec7e-7560-a94e-0560bc36a255",
      "fullName": "Sara Ahmed",
      "phoneE164": "+201012345678",
      "email": "sara@example.com",
      "role": "CUSTOMER",
      "status": "ACTIVE",
      "avatarUrl": "/avatars/sara.jpg"
    },
    "tokens": {
      "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
      "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
    },
    "isNewUser": false
  }
}
```

---

### 3.3 Admin Login (`POST /api/auth/admin/login`)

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

### 3.4 Refresh Token (`POST /api/auth/refresh`)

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

### 3.5 Logout (`POST /api/auth/logout`)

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
