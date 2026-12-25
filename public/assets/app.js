const $ = (id) => document.getElementById(id);
const state = { mode: "login", account: null, plans: [] };
const money = (kobo) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" }).format((Number(kobo) || 0) / 100);
const uuid = () => crypto.randomUUID();
const status = (id, message, kind = "") => { const el = $(id); el.textContent = message || ""; el.className = `status ${kind}`; };
async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    credentials: "same-origin",
    headers: { ...(options.headers || {}), ...(options.body ? { "Content-Type": "application/json" } : {}) },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || data.message || `Request failed (${response.status})`);
  return data;
}
function setMode(mode) {
  state.mode = mode;
  $("loginTab").classList.toggle("active", mode === "login");
  $("registerTab").classList.toggle("active", mode === "register");
  $("nameField").classList.toggle("hidden", mode !== "register");
  $("authTitle").textContent = mode === "login" ? "Welcome back" : "Create your account";
  $("authSubmit").textContent = mode === "login" ? "Sign in" : "Create account";
  $("password").autocomplete = mode === "login" ? "current-password" : "new-password";
  status("authStatus", "");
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
  const balance = customer.walletBalance ?? customer.wallet_balance ?? customer.balance ?? customer.wallet ?? 0;
  $("balance").textContent = money(balance);
  state.plans = Array.isArray(account.plans) ? account.plans : [];
  renderPlans();
  renderHistory(account.history || account.transactions || []);
  $("adminPanel").classList.toggle("hidden", account.admin !== true);
  if (account.admin === true) loadAdmin();
}
function renderPlans() {
  const network = $("network").value;
  const plans = state.plans.filter(p => String(p.network || "").toLowerCase() === network && p.active !== false);
  $("plan").innerHTML = "";
  if (!plans.length) {
    const opt = document.createElement("option");
    opt.value = ""; opt.textContent = "No active plans available"; $("plan").append(opt);
    return;
  }
  const placeholder = document.createElement("option");
  placeholder.value = ""; placeholder.textContent = "Select a plan"; $("plan").append(placeholder);
  for (const p of plans) {
    const opt = document.createElement("option");
    opt.value = p.id;
    opt.textContent = `${p.label || "Data plan"} · ${p.validity || "Validity not stated"} · ${money(p.price)}`;
    opt.dataset.price = String(p.price);
    $("plan").append(opt);
  }
}
function renderHistory(items) {
  const body = $("history"); body.innerHTML = "";
  if (!Array.isArray(items) || !items.length) {
    body.innerHTML = '<tr><td colspan="3" class="empty">No transactions yet</td></tr>'; return;
  }
  for (const item of items.slice(0, 10)) {
    const tr = document.createElement("tr");
    const details = document.createElement("td");
    const title = item.label || item.description || item.type || item.reference || "Transaction";
    const meta = [item.network ? String(item.network).toUpperCase() : "", item.phoneLast4 ? `•••• ${item.phoneLast4}` : ""].filter(Boolean).join(" · ");
    details.textContent = meta ? `${title} · ${meta}` : title;
    const amount = document.createElement("td");
    amount.textContent = money(item.amount);
    const stateCell = document.createElement("td");
    stateCell.textContent = item.status || "—";
    tr.append(details, amount, stateCell); body.append(tr);
  }
}
async function loadAccount() {
  const account = await api("/api/account");
  showDashboard(account);
}
$("loginTab").addEventListener("click", () => setMode("login"));
$("registerTab").addEventListener("click", () => setMode("register"));
$("authForm").addEventListener("submit", async (event) => {
  event.preventDefault(); $("authSubmit").disabled = true; status("authStatus", "Please wait…");
  try {
    const payload = { email: $("email").value.trim(), password: $("password").value };
    let result;
    if (state.mode === "register") {
      payload.name = $("name").value.trim();
      if (!payload.name) throw new Error("Enter your full name.");
      result = await api("/api/auth/register", { method: "POST", body: JSON.stringify(payload) });
    } else {
      result = await api("/api/auth/login", { method: "POST", body: JSON.stringify(payload) });
    }
    if (result.account) showDashboard(result.account); else await loadAccount();
  } catch (error) { status("authStatus", error.message, "error"); }
  finally { $("authSubmit").disabled = false; }
});
$("logoutBtn").addEventListener("click", async () => {
  try { await api("/api/auth/logout", { method: "POST", body: "{}" }); }
  catch (_) {}
  state.account = null; $("dashboard").classList.add("hidden"); $("auth").classList.remove("hidden");
  $("greeting").textContent = "Welcome"; $("authForm").reset(); setMode("login");
});
$("refreshBtn").addEventListener("click", async () => {
  try { await loadAccount(); status("orderStatus", "Account refreshed.", "ok"); }
  catch (error) { status("orderStatus", error.message, "error"); }
});
$("network").addEventListener("change", renderPlans);
$("fundBtn").addEventListener("click", async () => {
  const raw = prompt("Enter wallet funding amount in naira (minimum ₦100):", "100");
  if (raw === null) return;
  const naira = Number(raw);
  if (!Number.isFinite(naira) || naira < 100 || naira > 100000) { alert("Enter an amount from ₦100 to ₦100,000."); return; }
  try {
    const result = await api("/api/fund", { method: "POST", body: JSON.stringify({ amount: Math.round(naira * 100), id: uuid() }) });
    if (!result.checkoutUrl || typeof result.checkoutUrl !== "string") {
      throw new Error("Paystack did not return a checkout link. Your wallet has not been credited.");
    }
    location.href = result.checkoutUrl;
  } catch (error) { alert(error.message); }
});
$("orderForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const selected = $("plan").selectedOptions[0];
  const planId = $("plan").value;
  const phone = $("phone").value.trim();
  if (!planId) { status("orderStatus", "Select an available plan first.", "error"); return; }
  if (!/^0\d{10}$/.test(phone)) { status("orderStatus", "Enter a valid 11-digit Nigerian phone number.", "error"); return; }
  const price = Number(selected.dataset.price);
  if (!Number.isFinite(price) || price <= 0) { status("orderStatus", "This plan has no valid price.", "error"); return; }
  $("orderBtn").disabled = true; status("orderStatus", "Checking purchase availability…");
  try {
    await api("/api/orders", { method: "POST", body: JSON.stringify({ id: uuid(), planId, phone, price }) });
    await loadAccount();
    status("orderStatus", "Order request sent.", "ok");
  } catch (error) { status("orderStatus", error.message, "error"); }
  finally { $("orderBtn").disabled = false; }
});

function addCell(row, value) {
  const cell = document.createElement("td");
  cell.textContent = value == null ? "" : String(value);
  row.append(cell);
  return cell;
}
async function loadAdmin() {
  try {
    const data = await api("/api/admin/overview");
    const plans = $("adminPlans"); plans.innerHTML = "";
    if (!data.plans?.length) plans.innerHTML = '<tr><td colspan="6" class="empty">No plans added yet.</td></tr>';
    for (const plan of data.plans) {
      const row = document.createElement("tr");
      addCell(row, String(plan.network).toUpperCase()); addCell(row, plan.label);
      addCell(row, plan.validity); addCell(row, money(plan.price));
      addCell(row, plan.active ? "Active" : "Inactive");
      const action = document.createElement("td"); const button = document.createElement("button");
      button.type = "button"; button.className = "btn secondary"; button.textContent = plan.active ? "Disable" : "Enable";
      button.addEventListener("click", async () => {
        try { await api("/api/admin/plan", {method:"POST", body:JSON.stringify({id:plan.id,network:plan.network,label:plan.label,validity:plan.validity,price:plan.price,active:!plan.active})}); await loadAdmin(); await loadAccount(); }
        catch (error) { status("adminStatus", error.message, "error"); }
      }); action.append(button); row.append(action); plans.append(row);
    }
    const customers = $("adminCustomers"); customers.innerHTML = "";
    if (!data.accounts?.length) customers.innerHTML = '<tr><td colspan="5" class="empty">No customer accounts yet.</td></tr>';
    for (const customer of data.accounts) {
      const row = document.createElement("tr");
      addCell(row, customer.name); addCell(row, customer.email); addCell(row, money(customer.balance));
      addCell(row, customer.suspended ? "Suspended" : "Active");
      const action = document.createElement("td"); const button = document.createElement("button");
      button.type = "button"; button.className = "btn secondary"; button.textContent = customer.suspended ? "Restore" : "Suspend";
      button.disabled = customer.id === state.account?.customer?.id;
      button.addEventListener("click", async () => {
        try { await api("/api/admin/customer", {method:"POST", body:JSON.stringify({id:customer.id,suspended:!customer.suspended})}); await loadAdmin(); }
        catch (error) { status("adminStatus", error.message, "error"); }
      }); action.append(button); row.append(action); customers.append(row);
    }
  } catch (error) { status("adminStatus", error.message, "error"); }
}
$("adminPlanForm").addEventListener("submit", async (event) => {
  event.preventDefault(); const naira = Number($("adminPrice").value);
  if (!Number.isFinite(naira) || naira <= 0 || naira > 100000) { status("adminStatus", "Enter a valid plan price in naira.", "error"); return; }
  $("adminPlanSubmit").disabled = true;
  try {
    await api("/api/admin/plan", {method:"POST", body:JSON.stringify({id:null,network:$("adminNetwork").value,label:$("adminLabel").value.trim(),validity:$("adminValidity").value.trim(),price:Math.round(naira*100),active:true})});
    $("adminPlanForm").reset(); status("adminStatus", "Plan added.", "ok"); await loadAdmin(); await loadAccount();
  } catch (error) { status("adminStatus", error.message, "error"); }
  finally { $("adminPlanSubmit").disabled = false; }
});

async function start() {
  const fundingId = new URLSearchParams(location.search).get("funding");
  if (fundingId) {
    try { await api("/api/fund/verify", { method: "POST", body: JSON.stringify({ id: fundingId }) }); }
    catch (error) { console.warn("Funding verification:", error.message); }
    history.replaceState({}, "", location.pathname);
  }
  try { await loadAccount(); }
  catch (error) {
    $("auth").classList.remove("hidden");
    $("dashboard").classList.add("hidden");
    if (error.message && !/sign in to continue|sign in again/i.test(error.message)) {
      status("authStatus", "Service connection problem. Please refresh in a moment.", "error");
    }
  }
}
start();
