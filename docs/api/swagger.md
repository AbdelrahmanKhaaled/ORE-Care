# ORÈ CARE — API Documentation Specification (Swagger / OpenAPI 3.0)

**Document Version:** 1.0.0  
**Specification Version:** OpenAPI 3.0.3  
**Status:** Active  
**Base Path:** `/api/v1` (configurable via `API_PREFIX`)  
**Swagger UI:** `/api/docs`  
**OpenAPI JSON:** `/api/docs.json`  

---

## 1. Overview

The ORÈ CARE backend utilizes **OpenAPI 3.0.3** via `swagger-jsdoc` and `swagger-ui-express`. Route-level documentation is declared inline using `@openapi` JSDoc annotations directly alongside route handlers in `backend/src/modules/**/*.routes.ts`.

During development (`NODE_ENV=development`), Swagger UI is served automatically at:
- **Interactive Documentation:** `http://localhost:4000/api/docs`
- **Raw OpenAPI Spec:** `http://localhost:4000/api/docs.json`

Swagger UI is toggleable via the environment variable:
```env
SWAGGER_ENABLED=true
```

---

## 2. Global Security Schemes

All authenticated endpoints adhere to the standard JWT Bearer authentication scheme:

```yaml
components:
  securitySchemes:
    bearerAuth:
      type: http
      scheme: bearer
      bearerFormat: JWT
      description: Enter JWT access token in the format "Bearer <token>"
```

---

## 3. Standard Response Schemas

All API endpoints follow a unified response structure:

### 3.1 Standard Success Schema (`ApiSuccessResponse`)
```json
{
  "success": true,
  "message": "Operation completed successfully",
  "data": {}
}
```

### 3.2 Standard Error Schema (`ApiErrorResponse`)
```json
{
  "success": false,
  "message": "Error message description",
  "code": "ERROR_CODE",
  "error": {
    "code": "ERROR_CODE",
    "message": "Error message description",
    "details": {}
  }
}
```

### 3.3 Common Error Codes
| HTTP Status | Error Code | Description |
|---|---|---|
| `400` | `BAD_REQUEST` | Malformed JSON or invalid request syntax |
| `401` | `UNAUTHORIZED` | Missing or invalid authentication token |
| `403` | `FORBIDDEN` | Authenticated user lacks required permissions |
| `404` | `NOT_FOUND` | Requested route or database record does not exist |
| `409` | `CONFLICT` | Resource already exists (e.g. duplicate phone/email) |
| `422` | `VALIDATION_ERROR` | Request body, query, or params failed Zod schema validation |
| `429` | `TOO_MANY_REQUESTS` | Rate limit exceeded |
| `500` | `INTERNAL_ERROR` | Unhandled server exception (sanitized in production) |
| `503` | `SERVICE_UNAVAILABLE` | Database or upstream service connection failed |

---

## 4. Current Core Endpoints

### 4.1 Root Health Check
- **Path:** `GET /api/health`
- **Access:** Public
- **Description:** Verifies process liveness and MySQL database connectivity.
- **Success Response (200 OK):**
```json
{
  "success": true,
  "message": "Health check passed",
  "data": {
    "status": "ok",
    "database": "connected"
  }
}
```

### 4.2 Module Readiness Check
- **Path:** `GET /api/v1/health/ready`
- **Access:** Public
- **Description:** Comprehensive readiness probe for container orchestration.
