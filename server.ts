import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { IS_PROD, PORT } from './server/config.ts';
import { registerApiRoutes } from './server/routes.ts';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '4mb' }));

  registerApiRoutes(app);

  const httpServer = http.createServer(app);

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
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Le port ${PORT} est déjà utilisé. Lance avec PORT=3001 npm run dev.`);
    } else {
      console.error('Erreur serveur HTTP :', err);
    }
    process.exit(1);
  });

  // Listen on dual-stack (IPv4 + IPv6) so http://localhost:3000 and http://127.0.0.1:3000 both work on Windows, macOS, Linux & Docker
  httpServer.listen(PORT, () => {
    console.log(`Monority Hub prêt sur http://localhost:${PORT} (et http://127.0.0.1:${PORT})`);
  });
}

startServer().catch((err) => {
  console.error('Échec du démarrage de Monority Hub :', err);
  process.exit(1);
});
