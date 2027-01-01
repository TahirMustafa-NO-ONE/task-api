# Frontend integration

Base URL: `http://localhost:3000`. Routes keep their existing paths, with no `/api` prefix.
Start with PostgreSQL running, then `npm.cmd run migration:run` and `npm.cmd run start:dev`.
Both existing migrations were already applied when this implementation was checked.
No new schema migration is needed: the explicit Task.userId property maps the existing user_id column.

## Permissions

| Feature | SUPER_ADMIN | ADMIN | USER |
| --- | --- | --- | --- |
| Read/update own profile | Yes | Yes | Yes |
| List, read, edit, disable or delete admins | Yes | No | No |
| Create admins | Yes | No | No |
| List, read, edit, disable or delete regular users | No | Yes | No |
| List, search and read tasks | No | All tasks | Assigned tasks only |
| Create, edit, complete, reassign or delete tasks | No | Yes | No |

Public registration always creates USER accounts. Roles cannot be supplied through registration or profile updates.
Super admins create admins through POST /users/admins. Admins can create regular users through POST /users.
Managed accounts outside your role scope return 404. Users cannot access other users by ID.
A disabled account's existing token stops working on the next request.
Deleting an account also deletes tasks assigned to it (the existing foreign key uses ON DELETE CASCADE).

## Browser setup

Set CORS_ORIGINS in .env to a comma-separated list of exact frontend origins and restart the API:

```dotenv
CORS_ORIGINS=http://localhost:5173,http://localhost:3001
```

These are also the development defaults. List your deployed frontend origin explicitly for deployment.
Authorization uses bearer tokens, so no cookie credentials are required.

## Authentication and profile

1. POST /auth/login with email and password.
2. Read accessToken and tokenType from the response.
3. GET /auth/me or GET /users/me with Authorization: Bearer <accessToken>.
4. Use the returned role to display the appropriate frontend pages.
5. On 401, clear the token and return to login. On 403, show an access-denied message.
6. Logout clears the token in the frontend. Tokens expire according to JWT_EXPIRES_IN_SECONDS; there is no refresh-token endpoint.

```js
const API_URL = 'http://localhost:3000';
let accessToken = null; // Keep in memory; a page refresh requires another login.

async function api(path, { method = 'GET', body } = {}) {
  const response = await fetch(API_URL + path, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  if (response.status === 204) return null;
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401) accessToken = null;
    const message = Array.isArray(result.message)
      ? result.message.join(', ')
      : result.message;
    throw Object.assign(new Error(message), { status: response.status });
  }
  return result;
}

// Use actual account credentials from your login form.
const session = await api('/auth/login', {
  method: 'POST',
  body: { email, password },
});
accessToken = session.accessToken;
const profile = await api('/auth/me');
```

The .env super admin can still log in during a database outage in development.
It has profile ID 0, manages real admin accounts when PostgreSQL is available, and cannot access tasks.
Its profile is edited in .env, followed by a restart. Production uses the seeded database super admin.
All database operations require PostgreSQL. GET /health checks the process, while GET /ready checks PostgreSQL.

## Endpoints

| Method | Path | Request / behavior |
| --- | --- | --- |
| POST | /users | Public registration: name, email, password |
| POST | /auth/login | email, password -> accessToken, tokenType |
| GET | /auth/me | Current profile |
| GET | /users/me | Current profile |
| PATCH | /users/me | name, email and/or password |
| POST | /users/admins | Super admin: name, email, password -> ADMIN |
| GET | /users | Managed accounts; pagination/search/filtering |
| GET | /users/:id | Managed account |
| PATCH | /users/:id | name, email, password and/or isActive |
| DELETE | /users/:id | Delete managed account; 204 |
| POST | /tasks | Admin: title, userId, optional description |
| GET | /tasks | Admin: all tasks. User: assigned tasks only. Supports pagination/search/filtering. |
| QUERY | /tasks | Admin/user: search accessible tasks using JSON body filters (RFC 10008) |
| GET | /tasks/:id | Admin: any task. User: assigned task only. |
| PATCH | /tasks/:id | Admin: title, description, completed and/or userId |
| DELETE | /tasks/:id | Admin: delete task; 204 |
| GET | /health | Public: process health |
| GET | /ready | Public: database readiness |
| GET | /docs | Public: OpenAPI JSON; import this URL into Postman |

There is no interactive Swagger UI. The OpenAPI document is maintained in src/api-document.ts.
Requests reject unknown properties, invalid IDs, and null for required fields.
Task descriptions can be set to null to clear them; empty update objects return 400.
Passwords need at least 12 characters and at most 72 UTF-8 bytes.

## Searching with HTTP QUERY

The API also supports the actual HTTP `QUERY` method at `/tasks`.
In NestJS this uses `@QueryMethod()`, while `@Query()` reads URL parameters.
Send an admin or user Bearer token and `Content-Type: application/json` with an object body:

```http
QUERY /tasks
Authorization: Bearer <admin-token>
Content-Type: application/json

{
  "search": "login",
  "completed": false,
  "userId": 12,
  "limit": 10
}
```

All filters are optional; `{}` lists the first page. A missing body or missing
Content-Type returns 400, and unsupported media types return 415. Only the body
supplies QUERY filters; URL query parameters are ignored. Use `before` in the
body for the next page. The response has the same data/meta shape as GET /tasks.
QUERY does not create or modify tasks. Although QUERY allows HTTP caching,
this API sends `Cache-Control: no-store` for authenticated search results.
It advertises `Accept-Query: application/json` and includes QUERY in CORS.

In Postman, enter `QUERY` as the custom method, then select Body -> raw -> JSON.
In frontend fetch calls use `method: 'QUERY'` and JSON.stringify(filters).
Your HTTP client and deployment proxy must allow the QUERY method.
The Node.js HTTP parser must also recognize QUERY; this was verified on Node.js
26.15.1. Check your deployment runtime with
`node -p "require('node:http').METHODS.includes('QUERY')"`.
The OpenAPI 3.0 contract describes it under the official
`x-oai-additionalOperations.QUERY` extension; older viewers may not show it.

## Creating a task as an admin

```json
{
  "title": "Build the login screen",
  "description": "Connect the form to the login endpoint",
  "userId": 12
}
```

The owner must be an active USER account. Assignments to admins, super admins, or missing/inactive accounts return 400.
Task responses contain id, title, description, completed, userId, createdAt and updatedAt.
Update completion with PATCH /tasks/:id and { "completed": true }.

## Cursor pagination and filtering

GET /tasks?limit=20&search=login&completed=false&userId=12
GET /users?limit=20&search=ali&isActive=true

Both return:

```json
{
  "data": [],
  "meta": {
    "limit": 20,
    "hasMore": false,
    "nextCursor": null
  }
}
```

Rows are ordered by descending ID. If hasMore is true, pass before=<nextCursor> with the same filters for the next page.
Limit defaults to 20 and must be between 1 and 100. Task filters: search, completed, userId.
Regular users can list/search/read only tasks assigned to their authenticated ID. They cannot create, edit, complete, reassign or delete tasks. Reading another user's task returns 404; filtering by another userId returns 403. Reassignment immediately changes who can read a task.
User filters: search, isActive, role. The requested role must match the caller's managed role.
Use the literal strings true/false in query parameters. Reset the cursor when changing filters.

## Error contract

```json
{
  "statusCode": 400,
  "message": ["title must be longer than or equal to 2 characters"],
  "path": "/tasks",
  "timestamp": "2027-01-01T12:00:00.000Z"
}
```

message is a string or an array of validation messages.
400: invalid input; 401: sign in again; 403: role denied; 404: missing/out-of-scope resource;
409: conflicting email or related account change; 503: database unavailable.

## Verification

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test -- --runInBand
npm.cmd run test:e2e -- --runInBand

# Optional PostgreSQL integration suite: requires migrated database.
# Fixture data is rolled back, including created accounts and tasks.
$env:RUN_DATABASE_E2E='true'
npm.cmd run test:e2e -- --runInBand
Remove-Item Env:RUN_DATABASE_E2E
```

PostgreSQL sequences can advance during rolled-back tests, so ID gaps are expected.

## Deployment

Use Node.js 22.12+ or 24+, install using the existing pnpm lockfile, run build and migrations,
set NODE_ENV=production and explicit CORS_ORIGINS, then run npm.cmd run start:prod.
Use HTTPS in front of the API, configure a strong unique JWT_SECRET, and keep .env out of version control.
The demo environment account is disabled in production.
Request rate limiting is still pending: the requested @nestjs/throttler package installation was declined.
For deployment, configure rate limiting at your ingress/reverse proxy or approve adding the package.
Production telemetry is optional; run npx @nestjs/observe link to configure NestJS Observe.
