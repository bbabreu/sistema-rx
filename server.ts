import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createDatabase } from './server/db';
import { createApiRouter } from './server/routes';
import { runAutomatedBillingAndBlockingEngine } from './server/automation';

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '6mb' }));

  const db = createDatabase();

  // Execute autonomous backend billing & blocking rules immediately at boot
  runAutomatedBillingAndBlockingEngine(db, 'BOOT');

  // Schedule autonomous background automation every 60 seconds (works with zero active users)
  setInterval(() => {
    try {
      runAutomatedBillingAndBlockingEngine(db, 'CRON_60S');
    } catch (err) {
      console.error('[Automation] Error running scheduled engine:', err);
    }
  }, 60_000);

  app.use('/api', createApiRouter(db));

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RadioControl server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
