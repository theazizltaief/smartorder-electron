const { createNodeConsumer } = require('./cable-node');

window.addEventListener('DOMContentLoaded', () => {
  const cable = createNodeConsumer('ws://localhost:3000/cable');

  const subscription = cable.subscriptions.create(
    { channel: 'OrdersChannel' },
    {
      connected: () => console.log('✅ Electron connecté via ActionCable'),
      disconnected: () => console.log('🔴 Déconnecté de Rails, tentative de reconnexion…'),
      received: (data) => console.log('Message reçu:', data)
    }
  );

  // Expose subscription globally si besoin
  window.ordersSubscription = subscription;
});
