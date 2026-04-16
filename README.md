# ScaleBoard

ScaleBoard is a full-stack internship assignment project with JWT authentication, role-based access control, versioned REST APIs, task CRUD, OpenAPI docs, Postman collection, Docker support, and a polished frontend dashboard.

## Why This Stands Out

- Secure backend-first architecture with JWT auth, hashed passwords, and role-aware authorization
- Clean API versioning and consistent error contracts for easier future scaling
- Interactive API documentation through Swagger UI plus raw OpenAPI JSON and Postman collection
- One-command local demo with zero mandatory database setup, while still being MongoDB-ready for production-style runs
- Polished frontend that helps evaluators test protected flows quickly instead of manually assembling requests

## Stack

- Backend: Node.js, Express, JWT, bcrypt, Mongoose
- Frontend: Vanilla HTML, CSS, JavaScript
- Database: MongoDB-ready with automatic in-memory fallback for zero-setup demo runs

## Features

- `POST /api/v1/auth/register` and `POST /api/v1/auth/login`
- Password hashing with `bcryptjs`
- JWT-protected routes with `user` and `admin` roles
- Task CRUD with ownership checks
- API versioning under `/api/v1`
- Input sanitization, validation, and consistent JSON error responses
- OpenAPI JSON at `/api/v1/docs/openapi.json`
- Human-friendly docs page at `/docs`
- Interactive Swagger UI at `/swagger`
- Postman collection at `backend/docs/postman_collection.json`
- Admin analytics endpoint at `GET /api/v1/admin/insights`
- Docker support through `backend/Dockerfile` and `docker-compose.yml`

## Project Structure

```text
backend/
  docs/
  .env.example
  Dockerfile
  package.json
  server.js
frontend/
  app.js
  index.html
  styles.css
docker-compose.yml
README.md
```

## Run Locally

```bash
cd backend
npm start
```

Then open `http://localhost:4000`.

Useful routes:

- App UI: `http://localhost:4000`
- Lightweight docs page: `http://localhost:4000/docs`
- Swagger UI: `http://localhost:4000/swagger`
- OpenAPI JSON: `http://localhost:4000/api/v1/docs/openapi.json`

## Demo Credentials

- Admin: `admin@scaleboard.dev` / `Admin@123`
- User: `user@scaleboard.dev` / `User@1234`

## Environment

Create `backend/.env` from `backend/.env.example` if you want to override defaults.

## Docker Run

```bash
docker compose up --build
```

This starts the API plus MongoDB. The application will connect to Mongo automatically through `MONGODB_URI`.

## API Coverage

- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `GET /api/v1/auth/me`
- `GET /api/v1/tasks`
- `POST /api/v1/tasks`
- `GET /api/v1/tasks/:id`
- `PATCH /api/v1/tasks/:id`
- `DELETE /api/v1/tasks/:id`
- `GET /api/v1/admin/insights`

## Security Notes

- Passwords are hashed with `bcryptjs`
- JWT is required for protected routes
- Admin insights are protected by role-based middleware
- Request payloads are sanitized and validated before persistence
- The frontend stores the token in `sessionStorage` for demo convenience and reduced persistence risk

## Scalability Note

The project uses a modular API shape with versioned endpoints and clear auth boundaries so it can be split into services later. The current design can scale by moving auth, task management, and analytics into separate services, adding Redis for token/session revocation or hot-query caching, placing the API behind a load balancer, and switching the in-memory fallback to managed MongoDB in production.
