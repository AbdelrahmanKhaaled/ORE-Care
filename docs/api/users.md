# ORÈ CARE — Users Module API Specification

**Document Version:** 1.0.0  
**Status:** Approved & Implemented  
**Date:** 2026-09-28  
**Base Path:** `/api/users` (also mounted under `/api/v1/users`)  
**Security:** Bearer JWT Access Token (`authenticate` middleware required on all endpoints)  

---

## 1. Overview & Security Architecture

The **Users Module** provides secure management of customer and staff profiles along with user shipping addresses in full compliance with the Feature-Based Modular Architecture.

### Security Guarantees:
- **Strict Data Isolation:** Users are constrained to their own records. Operations on addresses verify ownership (`userId === req.user.id`) and reject cross-account access attempts with standard `403 Forbidden` (`FORBIDDEN`).
- **No Sensitive Credential Leakage:** Sensitive fields (`passwordHash`, refresh token hashes, OTP verification codes) are strictly excluded from all API outputs.
- **Default Address Management:** If a user creates their first address, it is automatically marked as default (`isDefault: true`). When an address is marked as default, all other addresses for the user are immediately updated to non-default. If a default address is deleted, the latest remaining address is automatically promoted to default.
- **Area Deliverability Verification:** Address creation and updates validate that the target area exists, is active, and is marked as deliverable (`isDeliverable: true`).

---

## 2. Endpoints Summary

| Method | Endpoint | Description | Access |
|---|---|---|---|
| `GET` | `/api/users/me` | Retrieve profile of the current authenticated user | Authenticated |
| `PATCH` | `/api/users/me` | Update profile fields (name, email, avatar, gender, birth date, preferred area) | Authenticated |
| `DELETE` | `/api/users/me` (alias `/api/auth/me`) | Delete the account, or record a deletion request (202) while orders are active | Authenticated |
| `POST` / `GET` | `/api/users/me/account-deletion` | Request deletion / view its status | Authenticated |
| `POST` | `/api/users/me/account-deletion/cancel` | Withdraw the open deletion request | Authenticated |
| `GET` | `/api/users/addresses` | List all saved shipping addresses for current user (default first) | Authenticated |
| `POST` | `/api/users/addresses` | Create a new shipping address | Authenticated |
| `PATCH` | `/api/users/addresses/:id` | Update an existing shipping address (ownership enforced) | Authenticated |
| `DELETE` | `/api/users/addresses/:id` | Delete a shipping address (ownership enforced) | Authenticated |
| `PATCH` | `/api/users/addresses/:id/default` | Set an address as the default shipping address | Authenticated |

Account deletion workflow, admin endpoints and state machine: [account-deletion.md](account-deletion.md).

---

## 3. Endpoint Specifications

### 3.1 Get Profile (`GET /api/users/me`)

Retrieves profile data for the authenticated session user.

#### Request Headers
```http
Authorization: Bearer <jwt-access-token>
```

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "User profile retrieved successfully",
  "data": {
    "id": "01923e38-1234-7abc-8901-abcdef012345",
    "fullName": "Sarah Nour",
    "phoneE164": "+201011112222",
    "phoneCountryCode": "+20",
    "phoneNumber": "1011112222",
    "email": "sarah@example.com",
    "role": "CUSTOMER",
    "status": "ACTIVE",
    "phoneVerifiedAt": "2026-09-28T09:00:00.000Z",
    "avatarUrl": "https://cdn.orecare.com/avatars/sarah.jpg",
    "gender": "FEMALE",
    "dateOfBirth": "1995-05-15",
    "preferredAreaId": "01923e38-5678-7def-8901-abcdef056789",
    "preferredLanguage": "en",
    "preferredArea": {
      "id": "01923e38-5678-7def-8901-abcdef056789",
      "name": "New Cairo - Fifth Settlement",
      "cityId": "01923e38-9999-7abc-8901-abcdef000001",
      "cityName": "Cairo"
    },
    "createdAt": "2026-09-28T09:00:00.000Z",
    "updatedAt": "2026-09-28T09:30:00.000Z"
  }
}
```

---

### 3.2 Update Profile (`PATCH /api/users/me`)

Updates editable fields on the user and profile entities.

#### Request Body
```json
{
  "fullName": "Sarah Mohamed Nour",
  "email": "sarah.nour@example.com",
  "gender": "FEMALE",
  "dateOfBirth": "1995-05-15",
  "preferredAreaId": "01923e38-5678-7def-8901-abcdef056789",
  "preferredLanguage": "ar"
}
```

`preferredLanguage` is the app language (`"en"` or `"ar"`, case-insensitive) used for notification titles and bodies. The app should send it after sign-in and whenever the user changes the app language. A profile that never set it reports `"en"`, and English is used for any missing or unsupported value.

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "User profile updated successfully",
  "data": {
    "id": "01923e38-1234-7abc-8901-abcdef012345",
    "fullName": "Sarah Mohamed Nour",
    "phoneE164": "+201011112222",
    "email": "sarah.nour@example.com",
    "role": "CUSTOMER",
    "status": "ACTIVE",
    "gender": "FEMALE",
    "dateOfBirth": "1995-05-15",
    "preferredAreaId": "01923e38-5678-7def-8901-abcdef056789",
    "preferredLanguage": "ar",
    "updatedAt": "2026-09-28T10:00:00.000Z"
  }
}
```

#### Error Responses:
- `409 Conflict`: If the email address is already registered to another user account.
- `400 Bad Request`: If `preferredAreaId` does not exist or is inactive.
- `422 Unprocessable Entity`: If body is empty or fails format constraints (including a `preferredLanguage` other than `en` / `ar`).

---

### 3.3 List Addresses (`GET /api/users/addresses`)

Returns all addresses belonging to the user, with the default address sorted first.

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Addresses retrieved successfully",
  "data": [
    {
      "id": "01923e38-aaaa-7abc-8901-abcdef111111",
      "userId": "01923e38-1234-7abc-8901-abcdef012345",
      "areaId": "01923e38-5678-7def-8901-abcdef056789",
      "label": "Home",
      "recipientName": "Sarah Nour",
      "recipientPhone": "01011112222",
      "street": "90th North Street",
      "building": "Building 12",
      "floor": "3",
      "apartment": "302",
      "landmark": "Beside Waterway Mall",
      "latitude": 30.0245,
      "longitude": 31.4981,
      "isDefault": true,
      "area": {
        "id": "01923e38-5678-7def-8901-abcdef056789",
        "name": "New Cairo - Fifth Settlement",
        "cityId": "01923e38-9999-7abc-8901-abcdef000001",
        "cityName": "Cairo",
        "isDeliverable": true,
        "deliveryFee": 30.0
      },
      "createdAt": "2026-09-28T09:10:00.000Z",
      "updatedAt": "2026-09-28T09:10:00.000Z"
    }
  ]
}
```

---

### 3.4 Create Address (`POST /api/users/addresses`)

Creates a shipping address for the user. If this is the user's first address, it automatically becomes the default.

#### Request Body
```json
{
  "areaId": "01923e38-5678-7def-8901-abcdef056789",
  "label": "Work",
  "recipientName": "Sarah Nour",
  "recipientPhone": "01011112222",
  "street": "Sector 1, Road 90",
  "building": "Tower B",
  "floor": "4",
  "apartment": "Office 401",
  "landmark": "Near Dusit Hotel",
  "isDefault": false
}
```

#### Response (`201 Created`)
```json
{
  "success": true,
  "message": "Address created successfully",
  "data": {
    "id": "01923e38-bbbb-7abc-8901-abcdef222222",
    "userId": "01923e38-1234-7abc-8901-abcdef012345",
    "areaId": "01923e38-5678-7def-8901-abcdef056789",
    "label": "Work",
    "recipientName": "Sarah Nour",
    "recipientPhone": "01011112222",
    "street": "Sector 1, Road 90",
    "building": "Tower B",
    "floor": "4",
    "apartment": "Office 401",
    "landmark": "Near Dusit Hotel",
    "latitude": null,
    "longitude": null,
    "isDefault": false,
    "createdAt": "2026-09-28T09:20:00.000Z",
    "updatedAt": "2026-09-28T09:20:00.000Z"
  }
}
```

---

### 3.5 Update Address (`PATCH /api/users/addresses/:id`)

Updates an address owned by the current user.

#### Path Parameter
- `id`: UUID of the address to update.

#### Request Body
```json
{
  "recipientPhone": "01099998888",
  "floor": "5",
  "apartment": "Office 501"
}
```

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Address updated successfully",
  "data": {
    "id": "01923e38-bbbb-7abc-8901-abcdef222222",
    "floor": "5",
    "apartment": "Office 501",
    "updatedAt": "2026-09-28T09:40:00.000Z"
  }
}
```

#### Ownership Rejection (`403 Forbidden`):
```json
{
  "success": false,
  "code": "FORBIDDEN",
  "message": "You do not have permission to access or modify this address"
}
```

---

### 3.6 Delete Address (`DELETE /api/users/addresses/:id`)

Deletes an address owned by the current user. If the deleted address was default, the latest remaining address becomes default.

#### Path Parameter
- `id`: UUID of the address to delete.

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Address deleted successfully",
  "data": {
    "id": "01923e38-bbbb-7abc-8901-abcdef222222",
    "message": "Address deleted successfully"
  }
}
```

---

### 3.7 Set Default Address (`PATCH /api/users/addresses/:id/default`)

Sets the designated address as default while clearing default flags on all other addresses of this user.

#### Path Parameter
- `id`: UUID of the address to set as default.

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Default address set successfully",
  "data": {
    "id": "01923e38-bbbb-7abc-8901-abcdef222222",
    "isDefault": true,
    "updatedAt": "2026-09-28T09:45:00.000Z"
  }
}
```
