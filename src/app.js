
const $ = id => document.getElementById(id);

const state = {
  mode: "login",
  account: null,
  plans: [],
  adminData: null
};

const money = kobo =>
  new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN"
  }).format((Number(kobo) || 0) / 100);

const uuid = () => crypto.randomUUID();

const status = (id, message, kind = "") => {
  const el = $(id);
  if (el) {
    el.textContent = message || "";
    el.className = `status ${kind}`;
  }
};

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      data.error || data.message || `Request failed (${response.status})`
    );
  }

  return data;
}

function setMode(mode) {
  state.mode = mode;

  $("loginTab").classList.toggle("active", mode === "login");
  $("registerTab").classList.toggle("active", mode === "register");
  $("nameField").classList.toggle("hidden", mode !== "register");

  $("authTitle").textContent =
    mode === "login" ? "Welcome back" : "Create your account";

  $("authSubmit").textContent =
    mode === "login" ? "Sign in" : "Create account";

  $("password").autocomplete =
    mode === "login" ? "current-password" : "new-password";

  status("authStatus", "");
}

function createAdminPanel() {
  let panel = $("adminPanel");

  if (panel) return panel;

  panel = document.createElement("section");
  panel.id = "adminPanel";

  panel.style.cssText = `
    margin:25px 0;
    padding:20px;
    background:#ffffff;
    color:#172033;
    border:1px solid #dce3ed;
    border-radius:14px;
    width:100%;
    box-sizing:border-box;
  `;

  panel.innerHTML = `
    <h2 style="margin-top:0;color:#102a56">
      Administrator Dashboard
    </h2>

    <p>Manage customers, data plans and transactions.</p>

    <div style="display:flex;gap:10px;flex-wrap:wrap;margin:15px 0">
      <button type="button" id="adminRefreshBtn">Refresh Admin Data</button>
      <button type="button" id="adminRcardsBalance">Check Rcards Balance</button>
      <button type="button" id="adminRcardsPlans">Check Rcards Plans</button>
    </div>

    <p id="adminStatus" class="status"></p>
    <pre id="adminRcardsResult"
      style="white-space:pre-wrap;overflow-wrap:anywhere;background:#f3f5f8;padding:12px;border-radius:8px"></pre>

    <hr>

    <h3>Customer Accounts</h3>
    <div style="overflow-x:auto">
      <table style="width:100%;border-collapse:collapse">
        <thead>
          <tr>
            <th align="left">Name</th>
            <th align="left">Email</th>
            <th align="left">Balance</th>
            <th align="left">Status</th>
            <th align="left">Action</th>
          </tr>
        </thead>
        <tbody id="adminCustomers">
          <tr><td colspan="5">Load admin data.</td></tr>
        </tbody>
      </table>
    </div>

    <hr>

    <h3>Manage Data Plans</h3>

    <form id="adminPlanForm">
      <input type="hidden" id="adminPlanId">

      <p>
        <label>Network</label><br>
        <select id="adminNetwork" required>
          <option value="mtn">MTN</option>
          <option value="airtel">Airtel</option>
          <option value="glo">Glo</option>
          <option value="9mobile">9mobile</option>
        </select>
      </p>

      <p>
        <label>Plan Name</label><br>
        <input id="adminLabel" maxlength="80"
          placeholder="Example: 1GB" required>
      </p>

      <p>
        <label>Validity</label><br>
        <input id="adminValidity" maxlength="48"
          placeholder="Example: 30 days" required>
      </p>

      <p>
        <label>Price in Naira</label><br>
        <input id="adminPrice" type="number"
          min="0.01" step="0.01" required>
      </p>

      <p>
        <label>
          <input id="adminActive" type="checkbox" checked>
          Active plan
        </label>
      </p>

      <button type="submit" id="adminSavePlan">Save Plan</button>
      <button type="button" id="adminClearPlan">Clear Form</button>
    </form>

    <p id="adminPlanStatus" class="status"></p>

    <div style="overflow-x:auto">
      <table style="width:100%;border-collapse:collapse">
        <thead>
          <tr>
            <th align="left">Network</th>
            <th align="left">Plan</th>
            <th align="left">Validity</th>
            <th align="left">Price</th>
            <th align="left">Active</th>
            <th align="left">Action</th>
          </tr>
        </thead>
        <tbody id="adminPlans">
          <tr><td colspan="6">No plans loaded.</td></tr>
        </tbody>
      </table>
    </div>

    <hr>

    <h3>All Transactions</h3>

    <div style="overflow-x:auto">
      <table style="width:100%;border-collapse:collapse">
        <thead>
          <tr>
            <th align="left">Transaction</th>
            <th align="left">Customer</th>
            <th align="left">Amount</th>
            <th align="left">Status</th>
          </tr>
        </thead>
        <tbody id="adminTransactions">
          <tr><td colspan="4">No transactions loaded.</td></tr>
        </tbody>
      </table>
    </div>
  `;

  $("dashboard").appendChild(panel);

  $("adminRefreshBtn").addEventListener("click", loadAdmin);

  $("adminRcardsBalance").addEventListener("click", () =>
    adminRcards("/api/admin/providers/rcards/balance")
  );

  $("adminRcardsPlans").addEventListener("click", () =>
    adminRcards(
      "/api/admin/providers/rcards/plans?data_type=corporate&network=MTN"
    )
  );

  $("adminPlanForm").addEventListener("submit", saveAdminPlan);

  $("adminClearPlan").addEventListener("click", clearAdminPlan);

  $("adminCustomers").addEventListener("click", async event => {
    const button = event.target.closest("[data-customer-id]");
    if (!button) return;

    const id = button.dataset.customerId;
    const suspended = button.dataset.suspended === "true";

    if (!confirm(
      suspended
        ? "Reactivate this customer?"
        : "Suspend this customer?"
    )) return;

    try {
      await api("/api/admin/customer", {
        method: "POST",
        body: JSON.stringify({
          id,
          suspended: !suspended
        })
      });

      await loadAdmin();
    } catch (error) {
      alert(error.message);
    }
  });

  $("adminPlans").addEventListener("click", event => {
    const button = event.target.closest("[data-plan-id]");
    if (!button) return;

    const plan = state.adminData?.plans.find(
      p => p.id === button.dataset.planId
    );

    if (plan) editAdminPlan(plan);
  });

  return panel;
}

function showDashboard(account) {
  state.account = account;

  const customer = account.customer || {};

  $("auth").classList.add("hidden");
  $("dashboard").classList.remove("hidden");

  const name = customer.name || customer.fullName || "Customer";

  $("greeting").textContent = `Hello, ${name.split(" ")[0]}`;
  $("accountName").textContent = name;
  $("accountEmail").textContent = customer.email || "";

  const balance =
    customer.walletBalance ??
    customer.wallet_balance ??
    customer.balance ??
    customer.wallet ??
    0;

  $("balance").textContent = money(balance);

  state.plans = Array.isArray(account.plans)
    ? account.plans
    : [];

  renderPlans();

  renderHistory(account.history || account.transactions || []);

  const isAdmin = account.admin === true;

  $("adminRcards")?.classList.toggle("hidden", !isAdmin);

  if (isAdmin) {
    createAdminPanel();
    loadAdmin();
  } else {
    $("adminPanel")?.remove();
  }
}

function renderPlans() {
  const network = $("network").value;

  const plans = state.plans.filter(p =>
    String(p.network || "").toLowerCase() === network &&
    p.active !== false
  );

  $("plan").innerHTML = "";

  if (!plans.length) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "No active plans available";
    $("plan").append(opt);
    return;
  }

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Select a plan";
  $("plan").append(placeholder);

  for (const p of plans) {
    const opt = document.createElement("option");

    opt.value = p.id;
    opt.textContent =
      `${p.label} · ${p.validity} · ${money(p.price)}`;

    opt.dataset.price = String(p.price);

    $("plan").append(opt);
  }
}

function renderHistory(items) {
  const body = $("history");
  body.innerHTML = "";

  if (!Array.isArray(items) || !items.length) {
    body.innerHTML =
      '<tr><td colspan="3" class="empty">No transactions yet</td></tr>';
    return;
  }

  for (const item of items.slice(0, 10)) {
    const tr = document.createElement("tr");

    const details = document.createElement("td");

    const title =
      item.label ||
      item.description ||
      item.type ||
      item.reference ||
      "Transaction";

    details.textContent = title;

    const amount = document.createElement("td");
    amount.textContent = money(item.amount);

    const stateCell = document.createElement("td");
    stateCell.textContent = item.status || "—";

    tr.append(details, amount, stateCell);
    body.append(tr);
  }
}

async function loadAccount() {
  const account = await api("/api/account");
  showDashboard(account);
}

async function loadAdmin() {
  status("adminStatus", "Loading administrator information...");

  try {
    const data = await api("/api/admin/overview");

    state.adminData = data;

    renderAdminCustomers(data.accounts || []);
    renderAdminPlans(data.plans || []);
    renderAdminTransactions(data.history || []);

    status("adminStatus", "Administrator dashboard loaded.", "ok");
  } catch (error) {
    status("adminStatus", error.message, "error");
  }
}

function cell(row, value) {
  const td = document.createElement("td");
  td.textContent = value ?? "";
  row.appendChild(td);
  return td;
}

function renderAdminCustomers(accounts) {
  const target = $("adminCustomers");
  target.innerHTML = "";

  if (!accounts.length) {
    const row = target.insertRow();
    cell(row, "No customers registered.");
    return;
  }

  for (const customer of accounts) {
    const row = target.insertRow();

    cell(row, customer.name);
    cell(row, customer.email);
    cell(row, money(customer.balance));

    cell(row, customer.suspended ? "Suspended" : "Active");

    const td = document.createElement("td");
    const button = document.createElement("button");

    button.type = "button";
    button.dataset.customerId = customer.id;
    button.dataset.suspended = String(customer.suspended);

    button.textContent = customer.suspended
      ? "Reactivate"
      : "Suspend";

    td.append(button);
    row.append(td);
  }
}

function renderAdminPlans(plans) {
  const target = $("adminPlans");
  target.innerHTML = "";

  if (!plans.length) {
    const row = target.insertRow();
    cell(row, "No data plans available.");
    return;
  }

  for (const plan of plans) {
    const row = target.insertRow();

    cell(row, String(plan.network).toUpperCase());
    cell(row, plan.label);
    cell(row, plan.validity);
    cell(row, money(plan.price));
    cell(row, plan.active ? "Yes" : "No");

    const td = document.createElement("td");
    const button = document.createElement("button");

    button.type = "button";
    button.dataset.planId = plan.id;
    button.textContent = "Edit";

    td.append(button);
    row.append(td);
  }
}

function renderAdminTransactions(items) {
  const target = $("adminTransactions");
  target.innerHTML = "";

  if (!items.length) {
    const row = target.insertRow();
    cell(row, "No transactions yet.");
    return;
  }

  for (const item of items) {
    const row = target.insertRow();

    cell(row, item.label || item.kind || "Transaction");
    cell(row, item.customerId || "—");
    cell(row, money(item.amount));
    cell(row, item.status || "—");
  }
}

function clearAdminPlan() {
  $("adminPlanId").value = "";
  $("adminNetwork").value = "mtn";
  $("adminLabel").value = "";
  $("adminValidity").value = "";
  $("adminPrice").value = "";
  $("adminActive").checked = true;

  $("adminSavePlan").textContent = "Save Plan";
  status("adminPlanStatus", "");
}

function editAdminPlan(plan) {
  $("adminPlanId").value = plan.id;
  $("adminNetwork").value = plan.network;
  $("adminLabel").value = plan.label;
  $("adminValidity").value = plan.validity;
  $("adminPrice").value = (Number(plan.price) / 100).toFixed(2);
  $("adminActive").checked = plan.active;

  $("adminSavePlan").textContent = "Update Plan";

  $("adminPlanForm").scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}

async function saveAdminPlan(event) {
  event.preventDefault();

  const naira = Number($("adminPrice").value);

  if (!Number.isFinite(naira) || naira <= 0) {
    status("adminPlanStatus", "Enter a valid plan price.", "error");
    return;
  }

  const payload = {
    id: $("adminPlanId").value || null,
    network: $("adminNetwork").value,
    label: $("adminLabel").value.trim(),
    validity: $("adminValidity").value.trim(),
    price: Math.round(naira * 100),
    active: $("adminActive").checked
  };

  $("adminSavePlan").disabled = true;

  try {
    await api("/api/admin/plan", {
      method: "POST",
      body: JSON.stringify(payload)
    });

    clearAdminPlan();
    await loadAdmin();
    await loadAccount();

    status("adminPlanStatus", "Data plan saved successfully.", "ok");
  } catch (error) {
    status("adminPlanStatus", error.message, "error");
  } finally {
    $("adminSavePlan").disabled = false;
  }
}

async function adminRcards(path) {
  status("adminStatus", "Checking Rcards...");
  $("adminRcardsResult").textContent = "";

  try {
    const result = await api(path);

    $("adminRcardsResult").textContent =
      JSON.stringify(result, null, 2);

    status("adminStatus", "Rcards request successful.", "ok");
  } catch (error) {
    status("adminStatus", error.message, "error");
  }
}

$("loginTab").addEventListener("click", () => setMode("login"));
$("registerTab").addEventListener("click", () => setMode("register"));

$("authForm").addEventListener("submit", async event => {
  event.preventDefault();

  $("authSubmit").disabled = true;
  status("authStatus", "Please wait...");

  try {
    const payload = {
      email: $("email").value.trim(),
      password: $("password").value
    };

    if (state.mode === "register") {
      payload.name = $("name").value.trim();

      if (!payload.name) throw new Error("Enter your full name.");

      await api("/api/auth/register", {
        method: "POST",
        body: JSON.stringify(payload)
      });
    } else {
      await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify(payload)
      });
    }

    await loadAccount();
  } catch (error) {
    status("authStatus", error.message, "error");
  } finally {
    $("authSubmit").disabled = false;
  }
});

$("logoutBtn").addEventListener("click", async () => {
  try {
    await api("/api/auth/logout", {
      method: "POST",
      body: "{}"
    });
  } catch (_) {}

  state.account = null;
  state.adminData = null;

  $("dashboard").classList.add("hidden");
  $("auth").classList.remove("hidden");

  $("greeting").textContent = "Welcome";
  $("authForm").reset();

  setMode("login");
});

$("refreshBtn").addEventListener("click", async () => {
  try {
    await loadAccount();
    status("orderStatus", "Account refreshed.", "ok");
  } catch (error) {
    status("orderStatus", error.message, "error");
  }
});

$("network").addEventListener("change", renderPlans);

$("fundBtn").addEventListener("click", async () => {
  const raw = prompt(
    "Enter wallet funding amount in naira (minimum ₦100):",
    "100"
  );

  if (raw === null) return;

  const naira = Number(raw);

  if (!Number.isFinite(naira) || naira < 100 || naira > 100000) {
    alert("Enter an amount from ₦100 to ₦100,000.");
    return;
  }

  try {
    const result = await api("/api/fund", {
      method: "POST",
      body: JSON.stringify({
        amount: Math.round(naira * 100),
        id: uuid()
      })
    });

    if (!result.checkoutUrl) {
      throw new Error("Paystack did not return a checkout link.");
    }

    location.href = result.checkoutUrl;
  } catch (error) {
    alert(error.message);
  }
});

$("orderForm").addEventListener("submit", async event => {
  event.preventDefault();

  const selected = $("plan").selectedOptions[0];
  const planId = $("plan").value;
  const phone = $("phone").value.trim();

  if (!planId) {
    status("orderStatus", "Select an available plan first.", "error");
    return;
  }

  if (!/^0\d{10}$/.test(phone)) {
    status("orderStatus", "Enter a valid 11-digit Nigerian phone number.", "error");
    return;
  }

  const price = Number(selected.dataset.price);

  $("orderBtn").disabled = true;

  try {
    await api("/api/orders", {
      method: "POST",
      body: JSON.stringify({
        id: uuid(),
        planId,
        phone,
        price
      })
    });

    await loadAccount();

    status("orderStatus", "Order request sent.", "ok");
  } catch (error) {
    status("orderStatus", error.message, "error");
  } finally {
    $("orderBtn").disabled = false;
  }
});

async function start() {
  const fundingId =
    new URLSearchParams(location.search).get("funding");

  if (fundingId) {
    try {
      await api("/api/fund/verify", {
        method: "POST",
        body: JSON.stringify({ id: fundingId })
      });
    } catch (error) {
      console.warn("Funding verification:", error.message);
    }

    history.replaceState({}, "", location.pathname);
  }

  try {
    await loadAccount();
  } catch (_) {
    $("auth").classList.remove("hidden");
    $("dashboard").classList.add("hidden");
  }
}

start();
