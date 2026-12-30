
"use strict";

const $ = (id) => document.getElementById(id);

const state = {
  mode: "login",
  account: null,
  plans: []
};

const money = (kobo) =>
  new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN"
  }).format((Number(kobo) || 0) / 100);

const naira = (amount) =>
  new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN"
  }).format(Number(amount) || 0);

function status(id, message, type = "") {
  const element = $(id);
  if (!element) return;
  element.textContent = message || "";
  element.className = `status ${type}`;
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || "GET",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: options.body ? JSON.stringify(options.body) : undefined
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(result.error || result.message || `Request failed (${response.status})`);
  }

  return result;
}

function cell(row, value) {
  const td = document.createElement("td");
  td.textContent = String(value ?? "—");
  row.appendChild(td);
  return td;
}

function emptyRow(body, columns, message) {
  body.innerHTML = "";
  const row = document.createElement("tr");
  const td = document.createElement("td");
  td.colSpan = columns;
  td.textContent = message;
  row.appendChild(td);
  body.appendChild(row);
}

function setAuthMode(mode) {
  state.mode = mode;
  $("authTitle").textContent =
    mode === "login" ? "Login to your account" : "Create your account";
  $("authSubmit").textContent =
    mode === "login" ? "Login" : "Create Account";
  $("nameField").classList.toggle("hidden", mode !== "register");
  $("loginTab").classList.toggle("secondary", mode !== "login");
  $("registerTab").classList.toggle("secondary", mode !== "register");
  status("authStatus", "");
}

function renderAccount(account) {
  state.account = account;
  const customer = account.customer || account.user || account;

  const name = customer.name || customer.full_name || "Customer";
  const balance = customer.wallet_balance ?? customer.wallet ?? customer.balance ?? 0;

  $("greeting").textContent = name;
  $("accountName").textContent = name;
  $("accountEmail").textContent = customer.email || "";
  $("balance").textContent = money(balance);

  $("auth").classList.add("hidden");
  $("dashboard").classList.remove("hidden");

  const isAdmin = Boolean(account.admin || customer.admin);
  $("adminPanel").classList.toggle("hidden", !isAdmin);

  state.plans = Array.isArray(account.plans) ? account.plans : [];
  renderCustomerPlans();
  renderHistory(account.history || account.transactions || []);

  if (isAdmin) loadAdmin();
}

function renderCustomerPlans() {
  const select = $("plan");
  select.innerHTML = "";

  const first = document.createElement("option");
  first.value = "";
  first.textContent = "Select a data plan";
  select.appendChild(first);

  state.plans.forEach((plan) => {
    const option = document.createElement("option");
    option.value = plan.id;
    option.textContent =
      `${plan.label || plan.name || "Data plan"} — ${money(plan.price)}`;
    select.appendChild(option);
  });
}

function renderHistory(items) {
  const history = $("history");
  history.innerHTML = "";

  if (!Array.isArray(items) || !items.length) {
    const message = document.createElement("p");
    message.className = "muted";
    message.textContent = "No transactions yet.";
    history.appendChild(message);
    return;
  }

  const table = document.createElement("table");
  const head = document.createElement("thead");
  const header = document.createElement("tr");

  ["Date", "Description", "Amount", "Status"].forEach((name) => {
    const th = document.createElement("th");
    th.textContent = name;
    header.appendChild(th);
  });

  head.appendChild(header);
  table.appendChild(head);

  const body = document.createElement("tbody");

  items.forEach((item) => {
    const row = document.createElement("tr");
    const date = item.created_at || item.createdAt || item.date;

    cell(row, date ? new Date(date).toLocaleString() : "—");
    cell(row, item.description || item.type || "Transaction");
    cell(row, money(item.amount));
    cell(row, item.status || "Pending");
    body.appendChild(row);
  });

  table.appendChild(body);
  const wrapper = document.createElement("div");
  wrapper.className = "table-wrap";
  wrapper.appendChild(table);
  history.appendChild(wrapper);
}

async function refreshAccount() {
  try {
    const account = await api("/api/account");
    renderAccount(account);
  } catch (error) {
    $("dashboard").classList.add("hidden");
    $("auth").classList.remove("hidden");
    status("authStatus", error.message, "error");
  }
}

async function loadAdmin() {
  try {
    const result = await api("/api/admin/overview");
    renderAdminPlans(result.plans || []);
    renderAdminCustomers(result.accounts || result.customers || []);
    status("adminStatus", "Admin information loaded.", "ok");
    loadRcardsBalance();
  } catch (error) {
    status("adminStatus", error.message, "error");
  }
}

function renderAdminPlans(plans) {
  const body = $("adminPlans");

  if (!Array.isArray(plans) || !plans.length) {
    emptyRow(body, 5, "No data plans have been added.");
    return;
  }

  body.innerHTML = "";

  plans.forEach((plan) => {
    const row = document.createElement("tr");
    cell(row, String(plan.network || "").toUpperCase());
    cell(row, plan.label || plan.name || "Data plan");
    cell(row, plan.validity || "—");
    cell(row, money(plan.price));
    cell(row, plan.active === false ? "Inactive" : "Active");
    body.appendChild(row);
  });
}

function renderAdminCustomers(customers) {
  const body = $("adminCustomers");

  if (!Array.isArray(customers) || !customers.length) {
    emptyRow(body, 4, "No customers found.");
    return;
  }

  body.innerHTML = "";

  customers.forEach((customer) => {
    const row = document.createElement("tr");
    cell(row, customer.name || customer.full_name || "Customer");
    cell(row, customer.email || "—");
    cell(row, money(customer.wallet_balance ?? customer.wallet ?? 0));
    cell(row, customer.status || "Active");
    body.appendChild(row);
  });
}

/* Rcards supplier balance */

async function loadRcardsBalance() {
  const button = $("rcardsBalanceBtn");
  button.disabled = true;
  status("rcardsBalanceStatus", "Checking Rcards balance...");

  try {
    const result = await api("/api/admin/providers/rcards/balance");
    const data = result.data ?? result.balance ?? result;

    $("rcardsConnection").textContent = "Connected";
    $("rcardsBalance").textContent =
      typeof data === "object" ? JSON.stringify(data) : String(data);

    status("rcardsBalanceStatus", "Rcards balance request successful.", "ok");
  } catch (error) {
    $("rcardsConnection").textContent = "Check failed";
    $("rcardsBalance").textContent = "Unavailable";
    status("rcardsBalanceStatus", error.message, "error");
  } finally {
    button.disabled = false;
  }
}

/* Rcards live plans */

function planValue(plan, names) {
  for (const name of names) {
    if (plan[name] !== undefined && plan[name] !== null) {
      return plan[name];
    }
  }
  return "—";
}

async function loadRcardsPlans() {
  const button = $("rcardsPlansBtn");
  const body = $("rcardsPlans");

  button.disabled = true;
  emptyRow(body, 4, "Loading Rcards plans...");
  status("rcardsPlansStatus", "Connecting to Rcards...");

  try {
    const query = new URLSearchParams();
    query.set("data_type", $("rcardsDataType").value);

    const network = $("rcardsNetwork").value;
    if (network) query.set("network", network);

    const result = await api(
      `/api/admin/providers/rcards/plans?${query.toString()}`
    );

    const plans = Array.isArray(result)
      ? result
      : Array.isArray(result.plans)
        ? result.plans
        : Array.isArray(result.data)
          ? result.data
          : [];

    body.innerHTML = "";

    if (!plans.length) {
      emptyRow(body, 4, "Rcards returned no plans.");
      status("rcardsPlansStatus", "No plans were returned.", "error");
      return;
    }

    plans.forEach((plan) => {
      const row = document.createElement("tr");

      cell(row, planValue(plan, ["network", "network_name", "operator"]));
      cell(row, planValue(plan, ["name", "plan", "bundle", "title", "size", "package"]));

      const price = planValue(plan, [
        "user", "user_price", "price", "amount", "selling_price"
      ]);

      cell(row, price === "—" ? "—" : naira(price));
      cell(row, planValue(plan, ["id", "plan_id", "package_id"]));

      body.appendChild(row);
    });

    status(
      "rcardsPlansStatus",
      `${plans.length} Rcards plans loaded. Customer purchases are still disabled.`,
      "ok"
    );
  } catch (error) {
    emptyRow(body, 4, "Could not load Rcards plans.");
    status("rcardsPlansStatus", error.message, "error");
  } finally {
    button.disabled = false;
  }
}

/* Login and registration */

$("loginTab").addEventListener("click", () => setAuthMode("login"));
$("registerTab").addEventListener("click", () => setAuthMode("register"));

$("authForm").addEventListener("submit", async (event) => {
  event.preventDefault();

  const button = $("authSubmit");
  button.disabled = true;
  status("authStatus", "Please wait...");

  try {
    const body = {
      email: $("email").value.trim(),
      password: $("password").value
    };

    let result;

    if (state.mode === "register") {
      body.name = $("name").value.trim();
      result = await api("/api/register", {
        method: "POST",
        body
      });
    } else {
      result = await api("/api/login", {
        method: "POST",
        body
      });
    }

    if (result.account || result.customer) {
      renderAccount(result);
    } else {
      await refreshAccount();
    }
  } catch (error) {
    status("authStatus", error.message, "error");
  } finally {
    button.disabled = false;
  }
});

/* Logout */

$("logoutBtn").addEventListener("click", async () => {
  try {
    await api("/api/logout", {
      method: "POST",
      body: {}
    });
  } catch (_) {
    // Return to login even if logout request fails.
  }

  state.account = null;
  $("dashboard").classList.add("hidden");
  $("auth").classList.remove("hidden");
  setAuthMode("login");
});

/* Refresh dashboard */

$("refreshBtn").addEventListener("click", refreshAccount);

/* Paystack test wallet funding */

$("fundBtn").addEventListener("click", async () => {
  const input = prompt("Enter the amount to fund in Naira:");
  if (input === null) return;

  const amount = Number(input);

  if (!Number.isFinite(amount) || amount < 100) {
    alert("Enter a valid amount of at least ₦100.");
    return;
  }

  const button = $("fundBtn");
  button.disabled = true;

  try {
    const result = await api("/api/fund", {
      method: "POST",
      body: {
        amount: Math.round(amount * 100)
      }
    });

    if (!result.authorization_url) {
      throw new Error("Paystack did not return a checkout link.");
    }

    window.location.href = result.authorization_url;
  } catch (error) {
    alert(error.message);
    button.disabled = false;
  }
});

/* Verify Paystack payment after checkout */

async function verifyFundingReturn() {
  const params = new URLSearchParams(window.location.search);
  const fundingId = params.get("funding");

  if (!fundingId) return;

  try {
    status("authStatus", "Verifying your Paystack payment...");

    await api("/api/fund/verify", {
      method: "POST",
      body: { id: fundingId }
    });

    window.history.replaceState({}, "", window.location.pathname);
    await refreshAccount();

    alert("Payment verification completed. Check your wallet balance.");
  } catch (error) {
    status("authStatus", `Payment verification: ${error.message}`, "error");
  }
}

/* Customer data purchase */

$("orderForm").addEventListener("submit", async (event) => {
  event.preventDefault();

  const button = $("orderBtn");
  button.disabled = true;

  status("orderStatus", "Checking purchase request...");

  try {
    await api("/api/orders", {
      method: "POST",
      body: {
        network: $("network").value,
        plan_id: $("plan").value,
        phone: $("phone").value.trim()
      }
    });

    status("orderStatus", "Purchase request submitted.", "ok");
    await refreshAccount();
  } catch (error) {
    status("orderStatus", error.message, "error");
  } finally {
    button.disabled = false;
  }
});

/* Admin: add a local data plan */

$("adminPlanForm").addEventListener("submit", async (event) => {
  event.preventDefault();

  const button = $("adminPlanSubmit");
  button.disabled = true;

  try {
    const price = Number($("adminPrice").value);

    if (!Number.isFinite(price) || price <= 0) {
      throw new Error("Enter a valid plan price.");
    }

    await api("/api/admin/plan", {
      method: "POST",
      body: {
        network: $("adminNetwork").value,
        label: $("adminLabel").value.trim(),
        validity: $("adminValidity").value.trim(),
        price: Math.round(price * 100)
      }
    });

    $("adminPlanForm").reset();
    status("adminStatus", "Data plan saved.", "ok");
    await loadAdmin();
    await refreshAccount();
  } catch (error) {
    status("adminStatus", error.message, "error");
  } finally {
    button.disabled = false;
  }
});

/* Rcards buttons */

$("rcardsBalanceBtn").addEventListener("click", loadRcardsBalance);
$("rcardsPlansBtn").addEventListener("click", loadRcardsPlans);

/* Start application */

async function startApp() {
  setAuthMode("login");
  await refreshAccount();
  await verifyFundingReturn();
}

startApp();
