require("dotenv").config();

const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = Number(process.env.PORT || 4000);
const JWT_SECRET = process.env.JWT_SECRET || "intern-assignment-secret";
const TOKEN_TTL = process.env.JWT_EXPIRES_IN || "8h";
const MONGODB_URI = process.env.MONGODB_URI;

const memoryDb = {
  users: [],
  tasks: [],
};

let persistenceMode = "memory";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ["user", "admin"], default: "user" },
  },
  { timestamps: true }
);

const taskSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, default: "", trim: true },
    status: { type: String, enum: ["todo", "in_progress", "done"], default: "todo" },
    priority: { type: String, enum: ["low", "medium", "high"], default: "medium" },
    dueDate: { type: String, default: "" },
    ownerId: { type: String, required: true },
  },
  { timestamps: true }
);

const UserModel = mongoose.models.User || mongoose.model("User", userSchema);
const TaskModel = mongoose.models.Task || mongoose.model("Task", taskSchema);

app.use(
  cors({
    origin: true,
    credentials: true,
  })
);
app.use(express.json({ limit: "1mb" }));
app.use((req, _res, next) => {
  if (req.body && typeof req.body === "object") {
    req.body = sanitizeValue(req.body);
  }
  next();
});

function sanitizeValue(value) {
  if (Array.isArray(value)) {
    return value.map(sanitizeValue);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, sanitizeValue(entry)]));
  }
  if (typeof value === "string") {
    return value.trim().replace(/[<>]/g, "");
  }
  return value;
}

function createError(status, message, details) {
  const error = new Error(message);
  error.status = status;
  error.details = details;
  return error;
}

function isEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function makeId() {
  return crypto.randomUUID();
}

function serializeUser(user) {
  return {
    id: String(user._id || user.id),
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function serializeTask(task) {
  return {
    id: String(task._id || task.id),
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate || "",
    ownerId: String(task.ownerId),
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
}

function signToken(user) {
  return jwt.sign(
    {
      sub: String(user._id || user.id),
      email: user.email,
      role: user.role,
      name: user.name,
    },
    JWT_SECRET,
    { expiresIn: TOKEN_TTL }
  );
}

async function connectDatabase() {
  if (!MONGODB_URI) {
    return;
  }

  try {
    await mongoose.connect(MONGODB_URI, {
      serverSelectionTimeoutMS: 1500,
    });
    persistenceMode = "mongodb";
  } catch (_error) {
    persistenceMode = "memory";
    console.warn("MongoDB unavailable. Falling back to in-memory mode.");
  }
}

const userStore = {
  async findByEmail(email) {
    if (persistenceMode === "mongodb") {
      return UserModel.findOne({ email }).lean();
    }
    return memoryDb.users.find((user) => user.email === email) || null;
  },
  async findById(id) {
    if (persistenceMode === "mongodb") {
      return UserModel.findById(id).lean();
    }
    return memoryDb.users.find((user) => user.id === id) || null;
  },
  async create(payload) {
    if (persistenceMode === "mongodb") {
      const created = await UserModel.create(payload);
      return created.toObject();
    }
    const now = new Date().toISOString();
    const record = { id: makeId(), ...payload, createdAt: now, updatedAt: now };
    memoryDb.users.push(record);
    return record;
  },
  async list() {
    if (persistenceMode === "mongodb") {
      return UserModel.find().sort({ createdAt: -1 }).lean();
    }
    return [...memoryDb.users].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  },
};

const taskStore = {
  async list({ userId, role, search, status } = {}) {
    if (persistenceMode === "mongodb") {
      const filter = {};
      if (role !== "admin" && userId) {
        filter.ownerId = userId;
      }
      if (status) {
        filter.status = status;
      }
      if (search) {
        filter.$or = [
          { title: { $regex: search, $options: "i" } },
          { description: { $regex: search, $options: "i" } },
        ];
      }
      return TaskModel.find(filter).sort({ createdAt: -1 }).lean();
    }

    return memoryDb.tasks
      .filter((task) => role === "admin" || !userId || task.ownerId === userId)
      .filter((task) => !status || task.status === status)
      .filter((task) => {
        if (!search) {
          return true;
        }
        const haystack = `${task.title} ${task.description}`.toLowerCase();
        return haystack.includes(String(search).toLowerCase());
      })
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  },
  async findById(id) {
    if (persistenceMode === "mongodb") {
      return TaskModel.findById(id).lean();
    }
    return memoryDb.tasks.find((task) => task.id === id) || null;
  },
  async create(payload) {
    if (persistenceMode === "mongodb") {
      const created = await TaskModel.create(payload);
      return created.toObject();
    }
    const now = new Date().toISOString();
    const record = { id: makeId(), ...payload, createdAt: now, updatedAt: now };
    memoryDb.tasks.push(record);
    return record;
  },
  async update(id, payload) {
    if (persistenceMode === "mongodb") {
      return TaskModel.findByIdAndUpdate(id, payload, { new: true }).lean();
    }
    const index = memoryDb.tasks.findIndex((task) => task.id === id);
    if (index === -1) {
      return null;
    }
    memoryDb.tasks[index] = {
      ...memoryDb.tasks[index],
      ...payload,
      updatedAt: new Date().toISOString(),
    };
    return memoryDb.tasks[index];
  },
  async remove(id) {
    if (persistenceMode === "mongodb") {
      return TaskModel.findByIdAndDelete(id).lean();
    }
    const index = memoryDb.tasks.findIndex((task) => task.id === id);
    if (index === -1) {
      return null;
    }
    const [deleted] = memoryDb.tasks.splice(index, 1);
    return deleted;
  },
};

async function seedDefaults() {
  const seeds = [
    { name: "Admin Scout", email: "admin@scaleboard.dev", password: "Admin@123", role: "admin" },
    { name: "Demo User", email: "user@scaleboard.dev", password: "User@1234", role: "user" },
  ];

  for (const seed of seeds) {
    const existing = await userStore.findByEmail(seed.email);
    if (!existing) {
      const passwordHash = await bcrypt.hash(seed.password, 10);
      await userStore.create({
        name: seed.name,
        email: seed.email,
        passwordHash,
        role: seed.role,
      });
    }
  }
}

function authRequired(req, _res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) {
      throw createError(401, "Authorization token is required.");
    }

    req.auth = jwt.verify(token, JWT_SECRET);
    next();
  } catch (_error) {
    next(createError(401, "Invalid or expired token."));
  }
}

function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      return next(createError(403, "You do not have permission to access this resource."));
    }
    next();
  };
}

async function attachCurrentUser(req, _res, next) {
  if (!req.auth?.sub) {
    return next(createError(401, "Authentication is required."));
  }
  const user = await userStore.findById(req.auth.sub);
  if (!user) {
    return next(createError(401, "User no longer exists."));
  }
  req.currentUser = user;
  next();
}

function validateRegistration(body) {
  if (!body.name || body.name.length < 2) {
    throw createError(400, "Name must be at least 2 characters long.");
  }
  if (!body.email || !isEmail(body.email)) {
    throw createError(400, "A valid email address is required.");
  }
  if (!body.password || body.password.length < 8) {
    throw createError(400, "Password must be at least 8 characters long.");
  }
}

function validateTaskPayload(body, partial = false) {
  const statuses = ["todo", "in_progress", "done"];
  const priorities = ["low", "medium", "high"];

  if (!partial || Object.hasOwn(body, "title")) {
    if (!body.title || body.title.length < 3) {
      throw createError(400, "Task title must be at least 3 characters long.");
    }
  }
  if (Object.hasOwn(body, "status") && !statuses.includes(body.status)) {
    throw createError(400, "Status must be one of todo, in_progress, or done.");
  }
  if (Object.hasOwn(body, "priority") && !priorities.includes(body.priority)) {
    throw createError(400, "Priority must be one of low, medium, or high.");
  }
  if (Object.hasOwn(body, "description") && body.description.length > 500) {
    throw createError(400, "Description cannot exceed 500 characters.");
  }
}

function canAccessTask(user, task) {
  return user.role === "admin" || String(task.ownerId) === String(user._id || user.id);
}

app.get("/api/v1/health", (_req, res) => {
  res.json({
    success: true,
    service: "ScaleBoard API",
    version: "v1",
    persistenceMode,
    timestamp: new Date().toISOString(),
  });
});

app.post("/api/v1/auth/register", async (req, res, next) => {
  try {
    validateRegistration(req.body);
    const email = req.body.email.toLowerCase();
    const existing = await userStore.findByEmail(email);
    if (existing) {
      throw createError(409, "An account with this email already exists.");
    }

    const passwordHash = await bcrypt.hash(req.body.password, 10);
    const user = await userStore.create({
      name: req.body.name,
      email,
      passwordHash,
      role: "user",
    });

    res.status(201).json({
      success: true,
      message: "Registration successful.",
      data: {
        token: signToken(user),
        user: serializeUser(user),
      },
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/v1/auth/login", async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      throw createError(400, "Email and password are required.");
    }
    const user = await userStore.findByEmail(String(email).toLowerCase());
    if (!user) {
      throw createError(401, "Invalid email or password.");
    }
    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      throw createError(401, "Invalid email or password.");
    }

    res.json({
      success: true,
      message: "Login successful.",
      data: {
        token: signToken(user),
        user: serializeUser(user),
      },
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/auth/me", authRequired, attachCurrentUser, async (req, res) => {
  res.json({
    success: true,
    data: {
      user: serializeUser(req.currentUser),
    },
  });
});

app.get("/api/v1/tasks", authRequired, attachCurrentUser, async (req, res, next) => {
  try {
    const tasks = await taskStore.list({
      userId: String(req.currentUser._id || req.currentUser.id),
      role: req.currentUser.role,
      search: req.query.search || "",
      status: req.query.status || "",
    });

    res.json({
      success: true,
      count: tasks.length,
      data: tasks.map(serializeTask),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/v1/tasks", authRequired, attachCurrentUser, async (req, res, next) => {
  try {
    validateTaskPayload(req.body, false);
    const task = await taskStore.create({
      title: req.body.title,
      description: req.body.description || "",
      status: req.body.status || "todo",
      priority: req.body.priority || "medium",
      dueDate: req.body.dueDate || "",
      ownerId: String(req.currentUser._id || req.currentUser.id),
    });

    res.status(201).json({
      success: true,
      message: "Task created successfully.",
      data: serializeTask(task),
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/tasks/:id", authRequired, attachCurrentUser, async (req, res, next) => {
  try {
    const task = await taskStore.findById(req.params.id);
    if (!task) {
      throw createError(404, "Task not found.");
    }
    if (!canAccessTask(req.currentUser, task)) {
      throw createError(403, "You do not have permission to view this task.");
    }

    res.json({
      success: true,
      data: serializeTask(task),
    });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/v1/tasks/:id", authRequired, attachCurrentUser, async (req, res, next) => {
  try {
    validateTaskPayload(req.body, true);
    const existing = await taskStore.findById(req.params.id);
    if (!existing) {
      throw createError(404, "Task not found.");
    }
    if (!canAccessTask(req.currentUser, existing)) {
      throw createError(403, "You do not have permission to edit this task.");
    }

    const updated = await taskStore.update(req.params.id, { ...req.body });
    res.json({
      success: true,
      message: "Task updated successfully.",
      data: serializeTask(updated),
    });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/v1/tasks/:id", authRequired, attachCurrentUser, async (req, res, next) => {
  try {
    const existing = await taskStore.findById(req.params.id);
    if (!existing) {
      throw createError(404, "Task not found.");
    }
    if (!canAccessTask(req.currentUser, existing)) {
      throw createError(403, "You do not have permission to delete this task.");
    }

    await taskStore.remove(req.params.id);
    res.json({
      success: true,
      message: "Task deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/v1/admin/insights", authRequired, attachCurrentUser, requireRole("admin"), async (_req, res, next) => {
  try {
    const users = await userStore.list();
    const tasks = await taskStore.list({ role: "admin" });
    const statusBreakdown = tasks.reduce(
      (accumulator, task) => {
        accumulator[task.status] += 1;
        return accumulator;
      },
      { todo: 0, in_progress: 0, done: 0 }
    );

    res.json({
      success: true,
      data: {
        totalUsers: users.length,
        admins: users.filter((user) => user.role === "admin").length,
        totalTasks: tasks.length,
        statusBreakdown,
        persistenceMode,
      },
    });
  } catch (error) {
    next(error);
  }
});

const openApiDocument = {
  openapi: "3.0.3",
  info: {
    title: "ScaleBoard API",
    version: "1.0.0",
    description: "A role-based task management REST API built for the Backend Developer Intern assignment.",
  },
  servers: [{ url: "http://localhost:4000" }],
  tags: [{ name: "Health" }, { name: "Auth" }, { name: "Tasks" }, { name: "Admin" }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
      },
    },
  },
  paths: {
    "/api/v1/health": { get: { tags: ["Health"], summary: "Check service health", responses: { "200": { description: "Healthy service response" } } } },
    "/api/v1/auth/register": { post: { tags: ["Auth"], summary: "Register a new user", requestBody: { required: true }, responses: { "201": { description: "User registered" } } } },
    "/api/v1/auth/login": { post: { tags: ["Auth"], summary: "Authenticate a user", requestBody: { required: true }, responses: { "200": { description: "User authenticated" } } } },
    "/api/v1/auth/me": { get: { tags: ["Auth"], summary: "Fetch authenticated profile", security: [{ bearerAuth: [] }], responses: { "200": { description: "Current user" } } } },
    "/api/v1/tasks": {
      get: { tags: ["Tasks"], summary: "List tasks", security: [{ bearerAuth: [] }], responses: { "200": { description: "Task list" } } },
      post: { tags: ["Tasks"], summary: "Create a task", security: [{ bearerAuth: [] }], requestBody: { required: true }, responses: { "201": { description: "Task created" } } }
    },
    "/api/v1/tasks/{id}": {
      get: { tags: ["Tasks"], summary: "Get a single task", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true }], responses: { "200": { description: "Task detail" } } },
      patch: { tags: ["Tasks"], summary: "Update a task", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true }], requestBody: { required: true }, responses: { "200": { description: "Task updated" } } },
      delete: { tags: ["Tasks"], summary: "Delete a task", security: [{ bearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true }], responses: { "200": { description: "Task deleted" } } }
    },
    "/api/v1/admin/insights": { get: { tags: ["Admin"], summary: "Admin-only analytics", security: [{ bearerAuth: [] }], responses: { "200": { description: "Admin insights" } } } }
  }
};

app.get("/api/v1/docs/openapi.json", (_req, res) => {
  res.json(openApiDocument);
});

app.get("/docs", (_req, res) => {
  res.type("html").send(`<!DOCTYPE html>
  <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>ScaleBoard API Docs</title>
      <style>
        body { font-family: Segoe UI, sans-serif; background: #0b1320; color: #f3f7fb; margin: 0; padding: 40px; }
        .card { max-width: 960px; margin: 0 auto; background: rgba(16, 24, 40, 0.9); border: 1px solid rgba(148, 163, 184, 0.2); border-radius: 24px; padding: 32px; }
        h1, h2 { margin-top: 0; }
        code { background: rgba(15, 23, 42, 0.9); padding: 2px 8px; border-radius: 8px; }
        a { color: #7dd3fc; }
        .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; }
        .endpoint { padding: 16px; border-radius: 16px; background: #111c30; }
      </style>
    </head>
    <body>
      <div class="card">
        <h1>ScaleBoard API</h1>
        <p>Versioned REST API with JWT auth, RBAC, validation, error handling, and task CRUD.</p>
        <p><strong>Seeded admin:</strong> <code>admin@scaleboard.dev</code> / <code>Admin@123</code></p>
        <p><strong>Seeded user:</strong> <code>user@scaleboard.dev</code> / <code>User@1234</code></p>
        <p><strong>OpenAPI JSON:</strong> <a href="/api/v1/docs/openapi.json">/api/v1/docs/openapi.json</a></p>
        <div class="grid">
          <div class="endpoint"><h2>Auth</h2><p><code>POST /api/v1/auth/register</code></p><p><code>POST /api/v1/auth/login</code></p><p><code>GET /api/v1/auth/me</code></p></div>
          <div class="endpoint"><h2>Tasks</h2><p><code>GET /api/v1/tasks</code></p><p><code>POST /api/v1/tasks</code></p><p><code>PATCH /api/v1/tasks/:id</code></p><p><code>DELETE /api/v1/tasks/:id</code></p></div>
          <div class="endpoint"><h2>Admin</h2><p><code>GET /api/v1/admin/insights</code></p><p>Admin-only portfolio metrics route.</p></div>
        </div>
      </div>
    </body>
  </html>`);
});

app.get("/swagger", (_req, res) => {
  res.type("html").send(`<!DOCTYPE html>
  <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>ScaleBoard Swagger UI</title>
      <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
      <style>
        html { box-sizing: border-box; overflow-y: scroll; }
        *, *:before, *:after { box-sizing: inherit; }
        body { margin: 0; background: #f5f7fb; }
        .topbar { display: none; }
      </style>
    </head>
    <body>
      <div id="swagger-ui"></div>
      <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
      <script>
        window.ui = SwaggerUIBundle({
          url: "/api/v1/docs/openapi.json",
          dom_id: "#swagger-ui",
          deepLinking: true,
          presets: [SwaggerUIBundle.presets.apis],
          layout: "BaseLayout"
        });
      </script>
    </body>
  </html>`);
});

const frontendDir = path.join(__dirname, "..", "frontend");
app.use(express.static(frontendDir));

app.get(/^\/(?!api).*/, (_req, res) => {
  res.sendFile(path.join(frontendDir, "index.html"));
});

app.use((req, _res, next) => {
  next(createError(404, `Route ${req.method} ${req.originalUrl} was not found.`));
});

app.use((error, _req, res, _next) => {
  const status = error.status || 500;
  res.status(status).json({
    success: false,
    error: {
      message: error.message || "Internal server error",
      details: error.details || null,
      status,
    },
  });
});

async function start() {
  await connectDatabase();
  await seedDefaults();

  app.listen(PORT, () => {
    console.log(`ScaleBoard API listening on http://localhost:${PORT}`);
    console.log(`Docs available at http://localhost:${PORT}/docs`);
  });
}

start();
