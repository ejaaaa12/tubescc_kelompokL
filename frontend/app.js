const API_BASE = "";

let menuItems = [];
let allOrders = [];
let currentFilter = "";

const elMenuSelect = document.getElementById("menu_id");
const elMenuList = document.getElementById("menu-list");
const elMenuCount = document.getElementById("menu-count");
const elQuantity = document.getElementById("quantity");
const elEstimatedTotal = document.getElementById("estimated-total");
const elOrdersList = document.getElementById("orders-list");
const elContainerId = document.getElementById("container-id");
const elToast = document.getElementById("toast");

const elCountReceived = document.getElementById("count-received");
const elCountCooking = document.getElementById("count-cooking");
const elCountReady = document.getElementById("count-ready");

function formatRupiah(amount) {
  return "Rp" + Number(amount || 0).toLocaleString("id-ID");
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showToast(message, isError = false) {
  elToast.textContent = message;
  elToast.className = "toast show" + (isError ? " error" : "");
  setTimeout(() => {
    elToast.className = "toast";
  }, 2600);
}

async function apiFetch(url, options = {}) {
  const res = await fetch(API_BASE + url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });

  const handledBy = res.headers.get("X-Handled-By");
  if (handledBy) {
    elContainerId.textContent = handledBy;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request gagal (${res.status})`);
  }
  if (data.container_id && !handledBy) {
    elContainerId.textContent = data.container_id;
  }
  return data;
}

function updateEstimatedTotal() {
  const selectedId = Number(elMenuSelect.value);
  const qty = Number(elQuantity.value) || 0;
  const item = menuItems.find((m) => m.id === selectedId);
  elEstimatedTotal.textContent = formatRupiah(item ? item.price * qty : 0);
}

function renderMenu() {
  elMenuCount.textContent = `${menuItems.length} item`;
  elMenuSelect.innerHTML = menuItems
    .map(
      (item) =>
        `<option value="${item.id}">${escapeHtml(item.name)} — ${formatRupiah(item.price)}</option>`
    )
    .join("");

  elMenuList.innerHTML = menuItems
    .map(
      (item) => `
      <div class="menu-item">
        <div>
          <div class="menu-item-name">${escapeHtml(item.name)}</div>
          <div class="menu-item-cat">${escapeHtml(item.category)}</div>
        </div>
        <div class="mono">${formatRupiah(item.price)}</div>
      </div>`
    )
    .join("");

  updateEstimatedTotal();
}

function getBadgeClass(status) {
  if (status === "Dimasak") return "badge-dimasak";
  if (status === "Siap Diambil") return "badge-siap";
  return "badge-diterima";
}

function renderOrders() {
  elCountReceived.textContent = allOrders.filter((o) => o.status === "Diterima").length;
  elCountCooking.textContent = allOrders.filter((o) => o.status === "Dimasak").length;
  elCountReady.textContent = allOrders.filter((o) => o.status === "Siap Diambil").length;

  const filtered = currentFilter
    ? allOrders.filter((o) => o.status === currentFilter)
    : allOrders;

  if (filtered.length === 0) {
    elOrdersList.innerHTML = `<div class="empty-state">Belum ada pesanan pada kategori ini.</div>`;
    return;
  }

  elOrdersList.innerHTML = filtered
    .map((order) => {
      const code = `#PO-${String(order.id).padStart(3, "0")}`;
      const nextActions = [];

      if (order.status === "Diterima") {
        nextActions.push(
          `<button type="button" class="btn-step" onclick="changeStatus(${order.id}, 'Dimasak')">Mulai Masak</button>`
        );
      } else if (order.status === "Dimasak") {
        nextActions.push(
          `<button type="button" class="btn-step" onclick="changeStatus(${order.id}, 'Siap Diambil')">Tandai Siap</button>`
        );
      } else if (order.status === "Siap Diambil") {
        nextActions.push(
          `<button type="button" class="btn-step" onclick="changeStatus(${order.id}, 'Diterima')">Reset ke Diterima</button>`
        );
      }

      return `
        <article class="order-card">
          <div class="order-top">
            <div>
              <div class="order-code">${code} &middot; Ambil ${escapeHtml(order.pickup_time)}</div>
              <div class="order-customer">${escapeHtml(order.customer_name)}</div>
              <div class="order-meta">NIM ${escapeHtml(order.nim)}</div>
            </div>
            <span class="badge ${getBadgeClass(order.status)}">${escapeHtml(order.status)}</span>
          </div>

          <div class="order-detail">
            <span><strong>${order.quantity}x</strong> ${escapeHtml(order.menu_name)}</span>
            <strong class="mono">${formatRupiah(order.total_price)}</strong>
          </div>

          ${order.notes ? `<div class="order-notes">Catatan: ${escapeHtml(order.notes)}</div>` : ""}

          <div class="order-actions">
            <div class="status-buttons">${nextActions.join("")}</div>
            <button type="button" class="btn-delete" onclick="removeOrder(${order.id})">Hapus</button>
          </div>
        </article>`;
    })
    .join("");
}

async function loadMenu() {
  try {
    const res = await apiFetch("/menu");
    menuItems = res.data || [];
    renderMenu();
  } catch (err) {
    showToast("Gagal memuat menu: " + err.message, true);
  }
}

async function loadOrders() {
  try {
    const res = await apiFetch("/orders");
    allOrders = res.data || [];
    renderOrders();
  } catch (err) {
    showToast("Gagal memuat pesanan: " + err.message, true);
  }
}

async function changeStatus(orderId, status) {
  try {
    await apiFetch(`/orders/${orderId}/status`, {
      method: "PUT",
      body: JSON.stringify({ status }),
    });
    showToast(`Pesanan #PO-${String(orderId).padStart(3, "0")} -> ${status}`);
    await loadOrders();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function removeOrder(orderId) {
  try {
    await apiFetch(`/orders/${orderId}`, { method: "DELETE" });
    showToast(`Pesanan #PO-${String(orderId).padStart(3, "0")} dihapus`);
    await loadOrders();
  } catch (err) {
    showToast(err.message, true);
  }
}

document.getElementById("order-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {
    customer_name: document.getElementById("customer_name").value.trim(),
    nim: document.getElementById("nim").value.trim(),
    pickup_time: document.getElementById("pickup_time").value,
    menu_id: Number(elMenuSelect.value),
    quantity: Number(elQuantity.value),
    notes: document.getElementById("notes").value.trim(),
  };

  try {
    await apiFetch("/orders", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    e.target.reset();
    document.getElementById("pickup_time").value = "12:00";
    elQuantity.value = 1;
    updateEstimatedTotal();
    showToast("Pre-order berhasil dikirim.");
    await loadOrders();
  } catch (err) {
    showToast(err.message, true);
  }
});

document.getElementById("refresh-btn").addEventListener("click", loadOrders);
elMenuSelect.addEventListener("change", updateEstimatedTotal);
elQuantity.addEventListener("input", updateEstimatedTotal);

document.querySelectorAll(".filter-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".filter-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentFilter = btn.dataset.filter;
    renderOrders();
  });
});

(async function init() {
  await loadMenu();
  await loadOrders();
})();