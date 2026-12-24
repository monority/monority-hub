import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { IS_PROD, PORT } from './server/config.ts';
import { registerApiRoutes } from './server/routes.ts';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '4mb' }));

  registerApiRoutes(app);

  // Frontend serving: static dist/ in production, Vite middleware in development
  const distDir = path.resolve(process.cwd(), 'dist');
  if (IS_PROD && fs.existsSync(path.join(distDir, 'index.html'))) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Monority Hub server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
