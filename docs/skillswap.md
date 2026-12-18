# SkyllSwap

A peer-to-peer skill exchange platform. Members describe what they can offer and what they need, find compatible matches, and talk directly in private conversations.

## What it does

- Profiles with offered and requested skills.
- Matching based on skills, city, and availability.
- Real-time messaging over Socket.IO.
- Authentication with HTTP-only cookies and refresh tokens.
- Local demo mode with an in-memory API and a prefilled demo account, for presentations without a database.

## Scope

Full-stack application with a React frontend, an Express API, PostgreSQL, and Prisma. The production deployment uses Vercel for the frontend and Render with Neon PostgreSQL for the backend. Demo mode replaces the API and does not persist data.

## License

Copyright (c) 2026 Ronan Chenu. All rights reserved. See LICENSE.
