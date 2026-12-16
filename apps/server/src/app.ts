import express from 'express';
import cookieParser from 'cookie-parser';
import type { Deps } from './deps';
import { attachActor, requireRole } from './auth';
import { errorHandler } from './http';
import { authRoutes } from './routes/auth';
import { productRoutes } from './routes/products';
import { customerRoutes } from './routes/customers';
import { billRoutes, paymentRoutes } from './routes/bills';
import { agentRoutes, voiceRoutes } from './routes/agent';
import { homeRoutes, meRoutes, notificationRoutes } from './routes/notifications';
import { wireNotifications } from './notify/wire';
import { claimRoutes, transactionRoutes } from './routes/claims';
import { analyticsRoutes } from './routes/analytics';
import { assistantRoutes } from './routes/assistant';
import { copilotRoutes } from './routes/copilot';
import { reminderRoutes } from './routes/reminders';
import { catalogueRoutes, merchantPoolRoutes, nearbyRoutes, supplierRoutes } from './routes/pools';

export function createApp(deps: Deps) {
  wireNotifications(deps);
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(attachActor);

  app.get('/api/health', (_req, res) => { res.json({ ok: true }); });
  app.use('/api/auth', authRoutes(deps));
  const merchant = requireRole('merchant');
  app.use('/api/products', merchant, productRoutes(deps));
  app.use('/api/customers', merchant, customerRoutes(deps));
  app.use('/api/bills', merchant, billRoutes(deps));
  app.use('/api/payments', merchant, paymentRoutes(deps));
  app.use('/api/agent', merchant, agentRoutes(deps));
  app.use('/api/voice', merchant, voiceRoutes(deps));
  app.use('/api/pools', merchant, merchantPoolRoutes(deps));
  app.use('/api/nearby', merchant, nearbyRoutes(deps));
  app.use('/api/supplier-products', merchant, catalogueRoutes(deps));
  app.use('/api/notifications', merchant, notificationRoutes(deps));
  app.use('/api/me', merchant, meRoutes(deps));
  app.use('/api/home', merchant, homeRoutes(deps));
  app.use('/api/claims', merchant, claimRoutes(deps));
  app.use('/api/transactions', merchant, transactionRoutes(deps));
  app.use('/api/analytics', merchant, analyticsRoutes(deps));
  app.use('/api/assistant', merchant, assistantRoutes(deps));
  app.use('/api/copilot', merchant, copilotRoutes(deps));
  app.use('/api/reminders', merchant, reminderRoutes(deps));
  app.use('/api/supplier', requireRole('supplier'), supplierRoutes(deps));

  app.use('/api', (_req, res) => { res.status(404).json({ error: 'Not found' }); });
  app.use(errorHandler);
  return app;
}
