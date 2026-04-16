const state = {
  apiBase: window.location.origin,
  token: sessionStorage.getItem("scaleboard_token") || "",
  user: null,
  tasks: [],
};

const tabButtons = document.querySelectorAll(".tab");
const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");
const taskForm = document.getElementById("taskForm");
const profileCard = document.getElementById("profileCard");
const insightsCard = document.getElementById("insightsCard");
const taskList = document.getElementById("taskList");
const toast = document.getElementById("toast");
const searchInput = document.getElementById("searchInput");
const statusFilter = document.getElementById("statusFilter");

tabButtons.forEach((button) => {
  button.addEventListener("click", () => {
    tabButtons.forEach((tab) => tab.classList.remove("active"));
    document.querySelectorAll(".form").forEach((form) => form.classList.remove("active"));
    button.classList.add("active");
    document.getElementById(`${button.dataset.tab}Form`).classList.add("active");
  });
});

function showToast(message, isError = false) {
  toast.textContent = message;
  toast.classList.remove("hidden");
  toast.style.borderColor = isError ? "rgba(255, 102, 125, 0.35)" : "rgba(100, 240, 200, 0.25)";
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.add("hidden"), 3200);
}

async function api(path, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };

  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }

  const response = await fetch(`${state.apiBase}${path}`, { ...options, headers });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error?.message || "Request failed.");
  }
  return payload;
}

function persistToken(token) {
  state.token = token;
  if (token) {
    sessionStorage.setItem("scaleboard_token", token);
  } else {
    sessionStorage.removeItem("scaleboard_token");
  }
}

function renderProfile() {
  if (!state.user) {
    profileCard.innerHTML = "<p>Log in to load the protected dashboard.</p>";
    return;
  }

  profileCard.innerHTML = `
    <div class="profile-badge"><strong>${state.user.name}</strong><div>${state.user.email}</div></div>
    <div class="profile-badge"><strong>Role</strong><div>${state.user.role}</div></div>
    <div class="profile-badge"><strong>Storage</strong><div>JWT stored in sessionStorage for demo safety</div></div>
  `;
}

function renderInsights(data) {
  if (!state.user || state.user.role !== "admin") {
    insightsCard.innerHTML = "<p>Sign in as the seeded admin to unlock platform-wide metrics.</p>";
    return;
  }

  insightsCard.innerHTML = `
    <div class="stat"><strong>Total users</strong><div>${data.totalUsers}</div></div>
    <div class="stat"><strong>Admins</strong><div>${data.admins}</div></div>
    <div class="stat"><strong>Total tasks</strong><div>${data.totalTasks}</div></div>
    <div class="stat"><strong>Status mix</strong><div>Todo ${data.statusBreakdown.todo} | In Progress ${data.statusBreakdown.in_progress} | Done ${data.statusBreakdown.done}</div></div>
    <div class="stat"><strong>Persistence mode</strong><div>${data.persistenceMode}</div></div>
  `;
}

function fillTaskForm(task = null) {
  taskForm.taskId.value = task?.id || "";
  taskForm.title.value = task?.title || "";
  taskForm.description.value = task?.description || "";
  taskForm.status.value = task?.status || "todo";
  taskForm.priority.value = task?.priority || "medium";
  taskForm.dueDate.value = task?.dueDate || "";
}

function renderTasks() {
  if (!state.user) {
    taskList.innerHTML = "<div class='task-card'><p>Authenticate to create and manage tasks.</p></div>";
    return;
  }

  if (!state.tasks.length) {
    taskList.innerHTML = "<div class='task-card'><p>No tasks yet. Create one from the command center above.</p></div>";
    return;
  }

  taskList.innerHTML = state.tasks
    .map(
      (task) => `
      <article class="task-card">
        <h3>${task.title}</h3>
        <p>${task.description || "No description provided."}</p>
        <div class="task-meta">
          <span class="pill">${task.status.replace("_", " ")}</span>
          <span class="pill">${task.priority} priority</span>
          <span class="pill">${task.dueDate || "No due date"}</span>
        </div>
        <div class="task-footer">
          <button class="edit-btn" data-action="edit" data-id="${task.id}">Edit</button>
          <button class="delete-btn" data-action="delete" data-id="${task.id}">Delete</button>
        </div>
      </article>`
    )
    .join("");
}

async function loadDashboard() {
  if (!state.token) {
    state.user = null;
    state.tasks = [];
    renderProfile();
    renderTasks();
    renderInsights({});
    return;
  }

  const me = await api("/api/v1/auth/me");
  state.user = me.data.user;
  renderProfile();
  await loadTasks();

  if (state.user.role === "admin") {
    const insights = await api("/api/v1/admin/insights");
    renderInsights(insights.data);
  } else {
    renderInsights({});
  }
}

async function loadTasks() {
  const query = new URLSearchParams();
  if (searchInput.value.trim()) {
    query.set("search", searchInput.value.trim());
  }
  if (statusFilter.value) {
    query.set("status", statusFilter.value);
  }

  const suffix = query.toString() ? `?${query.toString()}` : "";
  const response = await api(`/api/v1/tasks${suffix}`);
  state.tasks = response.data;
  renderTasks();
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const payload = Object.fromEntries(new FormData(loginForm).entries());
    const response = await api("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    persistToken(response.data.token);
    await loadDashboard();
    showToast("Login successful. Protected dashboard unlocked.");
  } catch (error) {
    showToast(error.message, true);
  }
});

registerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const payload = Object.fromEntries(new FormData(registerForm).entries());
    const response = await api("/api/v1/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    persistToken(response.data.token);
    registerForm.reset();
    await loadDashboard();
    showToast("Account created and signed in.");
  } catch (error) {
    showToast(error.message, true);
  }
});

taskForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const payload = Object.fromEntries(new FormData(taskForm).entries());
    const taskId = payload.taskId;
    delete payload.taskId;

    const response = await api(taskId ? `/api/v1/tasks/${taskId}` : "/api/v1/tasks", {
      method: taskId ? "PATCH" : "POST",
      body: JSON.stringify(payload),
    });

    fillTaskForm();
    await loadTasks();
    if (state.user?.role === "admin") {
      const insights = await api("/api/v1/admin/insights");
      renderInsights(insights.data);
    }
    showToast(response.message || "Task saved.");
  } catch (error) {
    showToast(error.message, true);
  }
});

taskList.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) {
    return;
  }

  const task = state.tasks.find((entry) => entry.id === button.dataset.id);
  if (!task) {
    return;
  }

  if (button.dataset.action === "edit") {
    fillTaskForm(task);
    showToast("Task loaded into the form for editing.");
    return;
  }

  if (button.dataset.action === "delete") {
    try {
      await api(`/api/v1/tasks/${task.id}`, { method: "DELETE" });
      await loadTasks();
      if (state.user?.role === "admin") {
        const insights = await api("/api/v1/admin/insights");
        renderInsights(insights.data);
      }
      showToast("Task deleted.");
    } catch (error) {
      showToast(error.message, true);
    }
  }
});

document.getElementById("clearTaskBtn").addEventListener("click", () => fillTaskForm());

document.getElementById("logoutBtn").addEventListener("click", () => {
  persistToken("");
  state.user = null;
  state.tasks = [];
  fillTaskForm();
  renderProfile();
  renderTasks();
  renderInsights({});
  showToast("Logged out.");
});

searchInput.addEventListener("input", () => {
  if (state.token) {
    loadTasks().catch((error) => showToast(error.message, true));
  }
});

statusFilter.addEventListener("change", () => {
  if (state.token) {
    loadTasks().catch((error) => showToast(error.message, true));
  }
});

loadDashboard().catch((error) => {
  persistToken("");
  showToast(error.message, true);
});
