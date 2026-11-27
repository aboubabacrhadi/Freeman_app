// === BASE DE DONNÉES LOCALE PERSISTANTE (IndexedDB) ===
const DB_NAME = "FreemanShopDB";
const DB_VERSION = 1;
let db;

function initDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (e) => {
      const database = e.target.result;
      if (!database.objectStoreNames.contains("products")) {
        database.createObjectStore("products", { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains("orders")) {
        database.createObjectStore("orders", { keyPath: "id" });
      }
    };
    request.onsuccess = (e) => {
      db = e.target.result;
      resolve(db);
    };
    request.onerror = (e) => reject(e.target.error);
  });
}

function dbGetAll(storeName) {
  return new Promise((resolve) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
  });
}

function dbPut(storeName, item) {
  return new Promise((resolve) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(item);
    tx.oncomplete = () => resolve();
  });
}

function dbDelete(storeName, id) {
  return new Promise((resolve) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => resolve();
  });
}

// === CONFIGURATION & ÉTAT ===
let products = [];
let orders = [];
let cart = JSON.parse(localStorage.getItem("freeman_cart") || "[]");
let selectedCategory = "Tout";
let searchQuery = "";

const getSettings = () => ({
  pin: localStorage.getItem("freeman_pin") || "1234",
  whatsapp: localStorage.getItem("freeman_whatsapp") || "22790000000"
});

const formatFCFA = (amount) => Number(amount).toLocaleString("fr-FR") + " FCFA";

// Compression d'image pour un stockage léger et rapide sur mobile
function compressImage(file, maxWidth = 700, quality = 0.75) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, maxWidth / img.width);
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

// === RENDU DE LA BOUTIQUE ===
function renderCategories() {
  const container = document.getElementById("categoryTabs");
  const categories = ["Tout", ...new Set(products.map((p) => p.category.trim()).filter(Boolean))];
  container.innerHTML = categories
    .map(
      (cat) =>
        `<button class="tab ${cat === selectedCategory ? "active" : ""}" data-cat="${cat}">${cat}</button>`
    )
    .join("");

  container.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedCategory = btn.dataset.cat;
      renderCategories();
      renderProducts();
    });
  });
}

function renderProducts() {
  const grid = document.getElementById("productGrid");
  const emptyMsg = document.getElementById("emptyCatalogMsg");

  const filtered = products.filter((p) => {
    const matchCat = selectedCategory === "Tout" || p.category.trim() === selectedCategory;
    const matchSearch = p.name.toLowerCase().includes(searchQuery.toLowerCase());
    return matchCat && matchSearch;
  });

  if (filtered.length === 0) {
    grid.innerHTML = "";
    emptyMsg.classList.remove("hidden");
    return;
  }

  emptyMsg.classList.add("hidden");
  grid.innerHTML = filtered
    .map(
      (p) => `
      <div class="product-card">
        <img src="${p.image}" alt="${p.name}" loading="lazy" />
        <div class="product-info">
          <span class="product-cat">${p.category}</span>
          <h3 class="product-title">${p.name}</h3>
          ${p.desc ? `<p class="product-desc">${p.desc}</p>` : ""}
          <div class="product-price">${formatFCFA(p.price)}</div>
          <button class="btn-primary" ${!p.inStock ? "disabled" : ""} onclick="addToCart('${p.id}')">
            ${p.inStock ? "+ Ajouter" : "Épuisé"}
          </button>
        </div>
      </div>
    `
    )
    .join("");
}

// === PANIER & COMMANDE ===
function saveCart() {
  localStorage.setItem("freeman_cart", JSON.stringify(cart));
  const totalQty = cart.reduce((sum, item) => sum + item.qty, 0);
  document.getElementById("cartCount").textContent = totalQty;
}

window.addToCart = (id) => {
  const prod = products.find((p) => p.id === id);
  if (!prod || !prod.inStock) return;
  const existing = cart.find((item) => item.id === id);
  if (existing) {
    existing.qty += 1;
  } else {
    cart.push({ id: prod.id, name: prod.name, price: Number(prod.price), qty: 1 });
  }
  saveCart();
};

window.updateCartQty = (id, delta) => {
  const idx = cart.findIndex((item) => item.id === id);
  if (idx === -1) return;
  cart[idx].qty += delta;
  if (cart[idx].qty <= 0) cart.splice(idx, 1);
  saveCart();
  renderCart();
};

function renderCart() {
  const list = document.getElementById("cartItemsList");
  const totalEl = document.getElementById("cartTotal");

  if (cart.length === 0) {
    list.innerHTML = `<p class="hint">Votre panier est vide.</p>`;
    totalEl.textContent = "0 FCFA";
    return;
  }

  let total = 0;
  list.innerHTML = cart
    .map((item) => {
      const sub = item.price * item.qty;
      total += sub;
      return `
        <div class="cart-item">
          <div>
            <strong>${item.name}</strong>
            <div class="hint">${formatFCFA(item.price)} x ${item.qty}</div>
          </div>
          <div class="qty-controls">
            <button class="qty-btn" onclick="updateCartQty('${item.id}', -1)">-</button>
            <span>${item.qty}</span>
            <button class="qty-btn" onclick="updateCartQty('${item.id}', 1)">+</button>
          </div>
        </div>
      `;
    })
    .join("");

  totalEl.textContent = formatFCFA(total);
}

document.getElementById("checkoutForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (cart.length === 0) return alert("Votre panier est vide.");

  const name = document.getElementById("custName").value.trim();
  const phone = document.getElementById("custPhone").value.trim();
  const address = document.getElementById("custAddress").value.trim();
  const note = document.getElementById("custNote").value.trim();
  const total = cart.reduce((s, i) => s + i.price * i.qty, 0);

  const order = {
    id: "CMD-" + Date.now().toString().slice(-6),
    date: new Date().toLocaleString("fr-FR"),
    customer: { name, phone, address, note },
    items: [...cart],
    total,
    status: "En attente"
  };

  // 1. Sauvegarde interne dans l'espace admin
  await dbPut("orders", order);
  orders.unshift(order);

  // 2. Préparation du message WhatsApp
  const settings = getSettings();
  const lines = order.items.map((i) => `- ${i.qty}x ${i.name} (${formatFCFA(i.price * i.qty)})`).join("\n");
  const message =
    `*NOUVELLE COMMANDE FREEMAN (${order.id})*\n\n` +
    `*Client :* ${name}\n` +
    `*Tél :* ${phone}\n` +
    `*Livraison :* ${address}\n` +
    (note ? `*Note :* ${note}\n` : "") +
    `\n*Articles :*\n${lines}\n\n` +
    `*TOTAL : ${formatFCFA(total)}*`;

  cart = [];
  saveCart();
  e.target.reset();
  document.getElementById("cartModal").classList.add("hidden");

  const waUrl = `https://wa.me/${settings.whatsapp}?text=${encodeURIComponent(message)}`;
  window.open(waUrl, "_blank");
});

// === ACCÈS & GESTION ADMINISTRATEUR ===
// Triple clic rapide sur le logo FREEMAN pour ouvrir la connexion admin
let tapCount = 0;
let tapTimer;
document.getElementById("brandTrigger").addEventListener("click", () => {
  tapCount++;
  clearTimeout(tapTimer);
  tapTimer = setTimeout(() => (tapCount = 0), 600);
  if (tapCount === 3) {
    tapCount = 0;
    document.getElementById("adminLoginModal").classList.remove("hidden");
  }
});

document.getElementById("adminLoginForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const entered = document.getElementById("adminPinInput").value.trim();
  if (entered === getSettings().pin) {
    document.getElementById("adminPinInput").value = "";
    document.getElementById("adminLoginModal").classList.add("hidden");
    openAdminPanel();
  } else {
    alert("Code PIN incorrect.");
  }
});

function openAdminPanel() {
  const s = getSettings();
  document.getElementById("setWhatsapp").value = s.whatsapp;
  document.getElementById("setPin").value = s.pin;
  renderAdminData();
  document.getElementById("adminPanelModal").classList.remove("hidden");
}

function renderAdminData() {
  document.getElementById("adminProdCount").textContent = products.length;
  document.getElementById("adminOrderCount").textContent = orders.length;

  // Liste produits admin
  const pList = document.getElementById("adminProductList");
  pList.innerHTML = products.length
    ? products
        .map(
          (p) => `
        <div class="admin-card">
          <strong>${p.name} — ${formatFCFA(p.price)}</strong>
          <span class="hint">Catégorie : ${p.category} | Statut : ${p.inStock ? "En stock" : "Épuisé"}</span>
          <div class="admin-actions">
            <button class="btn-small btn-status" onclick="toggleStock('${p.id}')">
              ${p.inStock ? "Marquer Épuisé" : "Remettre en stock"}
            </button>
            <button class="btn-small btn-danger" onclick="deleteProduct('${p.id}')">Supprimer</button>
          </div>
        </div>
      `
        )
        .join("")
    : `<p class="hint">Aucun article enregistré.</p>`;

  // Liste commandes admin
  const oList = document.getElementById("adminOrdersList");
  oList.innerHTML = orders.length
    ? orders
        .map(
          (o) => `
        <div class="admin-card">
          <strong>${o.id} — ${formatFCFA(o.total)} (${o.status})</strong>
          <span class="hint">${o.date} | ${o.customer.name} (${o.customer.phone})</span>
          <span class="hint">Adresse : ${o.customer.address}</span>
          <div style="font-size:0.85rem;">
            ${o.items.map((i) => `${i.qty}x ${i.name}`).join(", ")}
          </div>
          <div class="admin-actions">
            <button class="btn-small btn-status" onclick="cycleOrderStatus('${o.id}')">Changer statut</button>
            <button class="btn-small btn-danger" onclick="deleteOrder('${o.id}')">Supprimer</button>
          </div>
        </div>
      `
        )
        .join("")
    : `<p class="hint">Aucune commande reçue pour l'instant.</p>`;
}

document.getElementById("addProductForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const file = document.getElementById("prodImage").files[0];
  if (!file) return;

  const compressedImage = await compressImage(file);
  const newProduct = {
    id: "PRD-" + Date.now(),
    name: document.getElementById("prodName").value.trim(),
    price: Number(document.getElementById("prodPrice").value),
    category: document.getElementById("prodCategory").value.trim(),
    desc: document.getElementById("prodDesc").value.trim(),
    image: compressedImage,
    inStock: true
  };

  await dbPut("products", newProduct);
  products.unshift(newProduct);
  e.target.reset();
  renderCategories();
  renderProducts();
  renderAdminData();
  alert("Article ajouté à Freeman !");
});

window.toggleStock = async (id) => {
  const prod = products.find((p) => p.id === id);
  if (!prod) return;
  prod.inStock = !prod.inStock;
  await dbPut("products", prod);
  renderProducts();
  renderAdminData();
};

window.deleteProduct = async (id) => {
  if (!confirm("Supprimer cet article ?")) return;
  await dbDelete("products", id);
  products = products.filter((p) => p.id !== id);
  renderCategories();
  renderProducts();
  renderAdminData();
};

window.cycleOrderStatus = async (id) => {
  const order = orders.find((o) => o.id === id);
  if (!order) return;
  const states = ["En attente", "Confirmée", "Livrée"];
  order.status = states[(states.indexOf(order.status) + 1) % states.length];
  await dbPut("orders", order);
  renderAdminData();
};

window.deleteOrder = async (id) => {
  if (!confirm("Supprimer cette commande ?")) return;
  await dbDelete("orders", id);
  orders = orders.filter((o) => o.id !== id);
  renderAdminData();
};

document.getElementById("settingsForm").addEventListener("submit", (e) => {
  e.preventDefault();
  localStorage.setItem("freeman_whatsapp", document.getElementById("setWhatsapp").value.trim());
  localStorage.setItem("freeman_pin", document.getElementById("setPin").value.trim());
  alert("Paramètres mis à jour !");
});

// === NAVIGATION UI ===
document.getElementById("searchInput").addEventListener("input", (e) => {
  searchQuery = e.target.value;
  renderProducts();
});

document.getElementById("openCartBtn").addEventListener("click", () => {
  renderCart();
  document.getElementById("cartModal").classList.remove("hidden");
});

document.querySelectorAll(".close-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.getElementById(btn.dataset.close).classList.add("hidden");
  });
});

document.querySelectorAll(".admin-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".admin-tab").forEach((t) => t.classList.remove("active"));
    document.querySelectorAll(".admin-section").forEach((s) => s.classList.add("hidden"));
    tab.classList.add("active");
    document.getElementById(tab.dataset.panel).classList.remove("hidden");
  });
});

// === DÉMARRAGE & SERVICE WORKER ===
(async function startApp() {
  await initDB();
  products = await dbGetAll("products");
  orders = await dbGetAll("orders");
  saveCart();
  renderCategories();
  renderProducts();
})();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
