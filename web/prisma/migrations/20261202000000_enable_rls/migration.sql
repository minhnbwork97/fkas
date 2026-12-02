-- Supabase exposes the public schema through its REST API (PostgREST).
-- The app only talks to Postgres through Prisma as the table owner, which
-- RLS does not restrict, so enabling RLS with no policies closes the REST
-- API to these tables without affecting the app. Enabling twice is a no-op.
ALTER TABLE "_prisma_migrations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Player" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Match" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AttendanceIntent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AttendanceActual" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Transaction" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Settlement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CustomAttendee" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PendingRosterRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "KitOrder" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "KitOrderItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "KitOrderImage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ZaloAccount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ZaloTurn" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ZaloPendingAction" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ZaloGroup" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ZaloNotification" ENABLE ROW LEVEL SECURITY;
