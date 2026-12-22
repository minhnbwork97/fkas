import { prisma } from "./prisma";
import { setSettlementPaid } from "./settlement-payment";
import { executeTransaction } from "./transaction";

/**
 * Fees a player can pay from a match's payment page: every unpaid fee of a
 * settled match, plus the open match's own fee (shown there even before the
 * match is marked settled). The open match comes first, then newest first.
 */
export async function payableDebts(playerId: string, currentMatchId?: string) {
  const rows = await prisma.settlement.findMany({
    where: {
      playerId,
      paid: false,
      OR: [
        { match: { status: "Settled" } },
        ...(currentMatchId ? [{ matchId: currentMatchId }] : []),
      ],
    },
    include: { match: { select: { id: true, dateTime: true } } },
    orderBy: { match: { dateTime: "desc" } },
  });
  const debts = rows.map((s) => ({
    settlementId: s.id,
    matchId: s.match.id,
    matchDate: s.match.dateTime.toISOString(),
    amount: s.amount,
    current: s.match.id === currentMatchId,
  }));
  return [...debts.filter((d) => d.current), ...debts.filter((d) => !d.current)];
}

/**
 * The player says they paid these fees (one transfer or several): each is
 * marked paid exactly as the per-match "Tôi đã thanh toán" does. Only the
 * player's own payable fees are touched.
 */
export async function selfReportDebts(
  playerId: string,
  settlementIds: string[],
  currentMatchId?: string
) {
  const payable = await payableDebts(playerId, currentMatchId);
  const chosen = payable.filter((d) => settlementIds.includes(d.settlementId));
  for (const d of chosen) {
    await setSettlementPaid({ id: d.settlementId, playerId }, d.matchId, true);
  }
  return { count: chosen.length, total: chosen.reduce((sum, d) => sum + d.amount, 0) };
}

/** How long after marking a fee paid the player may still take it back */
export const UNDO_WINDOW_MS = 10 * 60 * 1000;

/**
 * Take back a "paid" the player marked by mistake, shortly after. If that
 * charged their fund, the charge is refunded. Older ones (or ones an
 * organizer may have confirmed since) are left to the organizers.
 */
export async function undoSelfReport(playerId: string, settlementId: string) {
  const s = await prisma.settlement.findFirst({
    where: { id: settlementId, playerId, paid: true },
    include: { match: { select: { dateTime: true } } },
  });
  if (!s) throw new Error("Không tìm thấy khoản đã trả này");
  if (Date.now() - s.updatedAt.getTime() > UNDO_WINDOW_MS) {
    throw new Error("Đã quá thời gian hoàn tác, liên hệ BTC để sửa");
  }

  return executeTransaction(async (tx) => {
    await tx.settlement.update({ where: { id: s.id }, data: { paid: false } });

    // The fund charge made when it was marked paid, if any
    const charge = await tx.transaction.findFirst({
      where: {
        playerId,
        matchId: s.matchId,
        type: "Charge",
        amount: -s.amount,
        createdAt: { gte: new Date(s.updatedAt.getTime() - 60_000) },
      },
      orderBy: { createdAt: "desc" },
    });
    if (charge) {
      const d = s.match.dateTime;
      const date = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
      await tx.transaction.create({
        data: {
          playerId,
          matchId: s.matchId,
          type: "Refund",
          amount: s.amount,
          note: `Hoàn tác trừ tiền sân ${date}`,
        },
      });
      await tx.player.update({
        where: { id: playerId },
        data: { balance: { increment: s.amount } },
      });
    }
    return { refundedToFund: Boolean(charge), amount: s.amount };
  });
}
