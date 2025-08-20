// main.js
const { app, BrowserWindow, session } = require("electron");
const { dispatchPrintJob } = require("./print/dispatcher");
const printers = require("./config/printers.json");
const rules = require("./config/rules.json");
const { createNodeConsumer } = require("./cable-node");

// === Fonctions impression ===
async function sendJob(jobType, targetKey, payload) {
  const targetConf = printers[targetKey];
  if (!targetConf) throw new Error(`Printer target not found: ${targetKey}`);
  await dispatchPrintJob({ jobType, targetConf, payload });
}

async function dispatchOrder(orderPayload) {
  const orderRules = rules["ORDER_TICKET"] || [];
  for (const r of orderRules) {
    const filteredItems = (orderPayload.items || []).filter(i =>
      !r.filter || Object.keys(r.filter).every(k => i[k] === r.filter[k])
    );
    if (filteredItems.length > 0) {
      await sendJob("ORDER_TICKET", r.to, { ...orderPayload, items: filteredItems });
    }
  }

  for (const r of (rules["FINAL_RECEIPT"] || [])) {
    await sendJob("FINAL_RECEIPT", r.to, orderPayload.receipt || {
      order_id: orderPayload.order_id,
      total: orderPayload.items?.reduce((sum, it) => sum + (it.qty * (it.unit_price_cents || 0)), 0),
      currency: orderPayload.currency || "TND",
      lines: orderPayload.items?.map(it => ({
        name: it.name,
        qty: it.qty,
        unit_price_cents: it.unit_price_cents || 0
      }))
    });
  }
}

// === Création de la fenêtre ===
let mainWindow;
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 900,
    webPreferences: { nodeIntegration: false, contextIsolation: true }
  });
  mainWindow.loadURL("http://localhost:3000/admin/login");
}

// === Vérification connexion admin via cookies ===
async function checkAdminLogin() {
  try {
    // Vérifier directement les cookies au lieu d'une requête HTTP
    const cookies = await session.defaultSession.cookies.get({ url: "http://localhost:3000" });
    
    // Chercher un cookie de session qui indique une connexion
    const sessionCookie = cookies.find(c => c.name === '_smart_order_session');
    const sessionIdCookie = cookies.find(c => c.name === '_session_id');
    
    console.log(`🔍 Cookies trouvés: ${cookies.map(c => c.name).join(', ')}`);
    console.log(`🔍 Session cookie présent: ${!!sessionCookie}, Session ID: ${!!sessionIdCookie}`);
    
    // Si on a au moins un cookie de session, on considère que l'admin peut être connecté
    if (sessionCookie || sessionIdCookie) {
      console.log("🍪 Cookies de session détectés, tentative de connexion ActionCable...");
      return true;
    }
    
    return false;
    
  } catch (err) {
    console.log(`❌ Erreur vérification cookies: ${err.message}`);
    return false;
  }
}

// === Abonnement Action Cable avec authentification Devise ===
async function subscribeOrders() {
  try {
    // Vérifier si l'admin est connecté
    const isLoggedIn = await checkAdminLogin();
    if (!isLoggedIn) {
      console.log("⏳ Admin non connecté, nouvelle tentative dans 3 secondes...");
      setTimeout(subscribeOrders, 3000);
      return;
    }

    // Récupérer TOUS les cookies de la session Devise
    const cookies = await session.defaultSession.cookies.get({ url: "http://localhost:3000" });
    
    if (cookies.length === 0) {
      console.log("⚠️ Aucun cookie trouvé après connexion, retry...");
      setTimeout(subscribeOrders, 3000);
      return;
    }

    // Construire header Cookie complet
    const cookieHeader = cookies.map(c => `${c.name}=${c.value}`).join("; ");
    console.log("🍪 Admin connecté ! Cookies:", cookies.map(c => c.name).join(", "));

    // Créer le consumer WebSocket Rails
    const cable = createNodeConsumer("ws://localhost:3000/cable", cookieHeader);

    // Abonnement au channel Orders
    cable.subscriptions.create("OrdersChannel", {
      connected() {
        console.log("✅ [ActionCable] Connecté à OrdersChannel avec succès!");
      },
      
      disconnected() {
        console.log("⚠️ [ActionCable] Déconnecté de OrdersChannel");
        // Réessayer après vérification de l'auth
        setTimeout(subscribeOrders, 5000);
      },
      
      async received(data) {
        try {
          console.log("📩 [ActionCable] Commande reçue:", JSON.stringify(data, null, 2));
          await dispatchOrder(data);
          console.log("✅ [ActionCable] Commande envoyée aux imprimantes");
        } catch (err) {
          console.error("❌ [Dispatch] Erreur lors du traitement de la commande:", err);
        }
      },
      
      rejected() {
        console.error("❌ [ActionCable] Connexion rejetée - L'admin s'est peut-être déconnecté");
        setTimeout(subscribeOrders, 5000);
      }
    });
    
  } catch (err) {
    console.error("❌ Impossible de créer consumer Action Cable:", err);
    setTimeout(subscribeOrders, 5000);
  }
}

// === Lancement Electron ===
app.whenReady().then(() => {
  createWindow();

  // Démarrer la vérification de connexion admin immédiatement
  console.log("🔄 Attente de la connexion admin...");
  setTimeout(() => {
    subscribeOrders();
  }, 2000); // Réduit à 2 secondes
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});