# Puukie

Puukie is a lightweight university-only web app for campus food ordering and student ride booking. Students do not log in; they can order food or book rides immediately with only their name and phone number. Admins, approved riders, and restaurant owners use JWT authentication.

## Tech Stack

- React, Vite, React Router, plain CSS
- Node.js, Express.js
- SQLite with Prisma
- JWT authentication and bcryptjs password hashing
- Multer image uploads for student IDs and menu items

## Project Structure

```text
client/                 React frontend
server/                 Express API
server/prisma/          Prisma schema, migration, seed data
server/uploads/         Local uploaded files
```

## Local Setup

1. Install dependencies:

```bash
npm install
npm run install:all
```

2. Configure environment files:

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

3. Create the SQLite database and seed demo data:

```bash
cd server
npm run prisma:generate
npm run prisma:deploy
npm run prisma:seed
```

4. Start both apps from the project root:

```bash
npm run dev
```

Frontend: `http://localhost:5173`  
Backend: `http://localhost:5001`

## Demo Accounts

All seeded accounts use this password:

```text
password123
```

```text
Admin: admin@puukie.local
Restaurant Owner: owner@puukie.local
Approved Rider: rider@puukie.local
```

## Main Features

- Public student food ordering without registration
- Public ride booking without registration
- Available rider listing
- Rider registration with student ID upload and pending approval
- Approved rider login, availability toggle, ride acceptance, and ride history
- Restaurant owner login, restaurant profile, menu CRUD, image upload, stock status, order status updates
- Admin dashboard for rider approvals, restaurant overview, orders, rides, and dashboard statistics
- Role-based protected API routes
- Input validation, rate limiting, Helmet headers, CORS, Prisma query safety

## API Overview

Public:

- `POST /api/login`
- `POST /api/logout`
- `POST /api/riders/register`
- `GET /api/restaurants`
- `GET /api/restaurants/:id/menu`
- `POST /api/orders`
- `POST /api/rides`
- `GET /api/rides/:id`
- `DELETE /api/rides/:id`
- `GET /api/available-riders`

Restaurant owner:

- `GET /api/restaurant`
- `POST /api/restaurant`
- `PUT /api/restaurant/:id`
- `DELETE /api/restaurant/:id`
- `POST /api/restaurant/:id/menu`
- `PUT /api/restaurant/menu/:id`
- `DELETE /api/restaurant/menu/:id`
- `GET /api/restaurant/:id/orders`
- `PATCH /api/restaurant/orders/:id/status`

Rider:

- `GET /api/rider/me`
- `PUT /api/rider/availability`
- `GET /api/rider/ride-requests`
- `GET /api/rider/ride-history`
- `POST /api/rider/rides/:id/accept`
- `POST /api/rider/rides/:id/reject`
- `POST /api/rider/rides/:id/complete`

Admin:

- `GET /api/admin/stats`
- `POST /api/admin/users`
- `GET /api/admin/riders`
- `PATCH /api/admin/riders/:id/approve`
- `PATCH /api/admin/riders/:id/reject`
- `DELETE /api/admin/riders/:id`
- `GET /api/admin/restaurants`
- `GET /api/admin/orders`
- `DELETE /api/admin/orders/:id`
- `GET /api/admin/rides`
- `DELETE /api/admin/rides/:id`

## Deployment

### Frontend on Vercel

- Root directory: `client`
- Build command: `npm run build`
- Output directory: `dist`
- Environment variable:

```text
VITE_API_URL=https://your-render-service.onrender.com/api
```

### Backend on Render Free Tier

- Root directory: `server`
- Build command:

```bash
npm install && npm run prisma:generate && npm run prisma:deploy
```

- Start command:

```bash
npm start
```

- Environment variables:

```text
DATABASE_URL=file:./dev.db
JWT_SECRET=use-a-long-random-secret
JWT_EXPIRES_IN=7d
CLIENT_ORIGIN=https://your-vercel-app.vercel.app
```

SQLite on free hosting is best for learning and small experiments. Render’s filesystem can be ephemeral depending on the service configuration, so move to a managed database before using Puukie for real campus operations.

## Verification

This project was checked with:

```bash
npm audit --prefix server --omit=dev
npm audit --prefix client --omit=dev
npm run build --prefix client
```

The API was also smoke-tested locally against SQLite for health, restaurants, admin login/stats, and student order creation.
