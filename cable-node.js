const { createConsumer } = require("@rails/actioncable");
const WebSocket = require("ws");
const { JSDOM } = require("jsdom");

// Simuler un DOM minimal pour ActionCable
if (typeof window === "undefined") {
  const dom = new JSDOM("", { url: "http://localhost:3000" });
  global.window = dom.window;
  global.document = dom.window.document;
  global.navigator = { userAgent: "node.js" };
  
  // Mock des fonctions EventTarget nécessaires pour ActionCable
  global.addEventListener = () => {};
  global.removeEventListener = () => {};
  global.dispatchEvent = () => {};
  
  // Mock de location pour ActionCable
  global.location = {
    protocol: "http:",
    hostname: "localhost",
    port: "3000",
    pathname: "/",
    search: "",
    hash: "",
    href: "http://localhost:3000/"
  };
}

// Utiliser WebSocket de Node.js au lieu du WebSocket du navigateur
global.WebSocket = WebSocket;

/**
 * Crée un consumer ActionCable avec en-têtes d'authentification.
 * @param {string} url - URL WebSocket Rails (ex: "ws://localhost:3000/cable")
 * @param {string} cookieHeader - Cookies d'authentification Devise
 */
function createNodeConsumer(url, cookieHeader = "") {
  console.log(`🔌 [ActionCable] Création consumer: ${url}`);
  console.log(`🍪 [ActionCable] Cookies: ${cookieHeader}`);
  
  return createConsumer(url, {
    connectionOptions: {
      headers: cookieHeader ? { Cookie: cookieHeader } : {}
    }
  });
}

module.exports = { createNodeConsumer };