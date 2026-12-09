# HR Attendance, Leave & Payroll System

React + Vite + Tailwind (client/)  |  Express + Prisma (server/, prisma/)  |  SQLite by default (switch to PostgreSQL in prisma/schema.prisma)

## Run
    npm install
    npm run setup      # generates Prisma client, creates DB, loads demo data
    npm run dev        # API :3001 + web :5173

Open http://localhost:5173
Reset demo data any time: `npm run reset`

## Use PostgreSQL
1. In prisma/schema.prisma change `provider = "sqlite"` to `"postgresql"`
2. In .env set DATABASE_URL="postgresql://user:password@localhost:5432/hrpayroll"
3. `npm run setup`
