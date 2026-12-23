'use strict';
const path = require('node:path');
require('./env').loadEnv(path.join(__dirname, '..', '.env'));
const { createApp } = require('./app');
const port = Number(process.env.PORT) || 3000;
const { server } = createApp();
server.listen(port, () => {
  console.log(`WebMarket Pro running at http://localhost:${port}`);
  console.log(process.env.STRIPE_SECRET_KEY ? 'Payments: Stripe enabled' : 'Payments: DISABLED (no STRIPE_SECRET_KEY) – orders stay "awaiting payment"');
});
