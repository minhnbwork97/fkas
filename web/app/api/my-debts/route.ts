import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/src/lib/prisma";
import { resolvePlayer } from "@/src/lib/player-identity";
import { payableDebts, selfReportDebts, undoSelfReport } from "@/src/lib/debts";
import {
  formatDebtsPaymentDescription,
  formatMatchPaymentDescription,
  generatePaymentQR,
  getBankInfo,
} from "@/src/lib/qr-payment";

/**
 * The payment page's form: every fee the player can pay from this page
 * (the open match's first, then older unpaid ones), whether the open
 * match is already paid, and one QR for the fees picked in `ids`
 * (comma-separated settlement ids; all of them when omitted).
 * The player is identified like the rest of the page: deviceId or phone.
 */
export async function GET(req: NextRequest) {
  try {
    const params = req.nextUrl.searchParams;
    const player = await resolvePlayer({
      deviceId: params.get("deviceId"),
      phone: params.get("phone"),
    });
    if (!player) {
      return NextResponse.json({ error: "Không tìm thấy cầu thủ" }, { status: 404 });
    }

    const currentMatchId = params.get("currentMatchId") ?? undefined;
    const debts = await payableDebts(player.id, currentMatchId);
    const idsParam = params.get("ids");
    const picked =
      idsParam === null ? debts : debts.filter((d) => idsParam.split(",").includes(d.settlementId));
    const total = picked.reduce((sum, d) => sum + d.amount, 0);

    // The open match itself, and its fee if already paid, so the form can
    // show a row for it even when there's nothing to pay
    const [currentMatch, currentPaid] = currentMatchId
      ? await Promise.all([
          prisma.match.findUnique({
            where: { id: currentMatchId },
            select: { dateTime: true },
          }),
          prisma.settlement.findFirst({
            where: { matchId: currentMatchId, playerId: player.id, paid: true },
            select: { amount: true },
          }),
        ])
      : [null, null];

    let qrCodeUrl: string | null = null;
    const bankInfo = total > 0 ? getBankInfo() : null;
    const [only] = picked;
    if (bankInfo) {
      qrCodeUrl = await generatePaymentQR({
        bankInfo,
        amount: total,
        // One match: same content as that match's own QR has always had
        description:
          picked.length === 1 && only
            ? formatMatchPaymentDescription(new Date(only.matchDate), only.matchId, player.name)
            : formatDebtsPaymentDescription(picked.length, player.name),
      });
    }

    return NextResponse.json({
      player,
      debts,
      currentMatch: currentMatch
        ? { matchId: currentMatchId, matchDate: currentMatch.dateTime.toISOString() }
        : null,
      currentPaid: currentPaid ? { amount: currentPaid.amount } : null,
      total,
      qrCodeUrl,
    });
  } catch (e: unknown) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Lỗi hệ thống" },
      { status: 500 }
    );
  }
}

/** { deviceId?, phone?, settlementIds, currentMatchId? }: the player paid these fees */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const player = await resolvePlayer({ deviceId: body?.deviceId, phone: body?.phone });
    if (!player) {
      return NextResponse.json({ error: "Không tìm thấy cầu thủ" }, { status: 404 });
    }
    const ids: unknown = body?.settlementIds;
    if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => typeof id === "string")) {
      return NextResponse.json({ error: "Chưa chọn trận nào" }, { status: 400 });
    }
    const result = await selfReportDebts(player.id, ids, body?.currentMatchId);
    if (result.count === 0) {
      return NextResponse.json({ error: "Các trận này đã được thanh toán rồi" }, { status: 409 });
    }
    return NextResponse.json({ success: true, ...result });
  } catch (e: unknown) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Lỗi hệ thống" },
      { status: 500 }
    );
  }
}

/** { deviceId?, phone?, settlementId }: undo a "paid" marked moments ago */
export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const player = await resolvePlayer({ deviceId: body?.deviceId, phone: body?.phone });
    if (!player) {
      return NextResponse.json({ error: "Không tìm thấy cầu thủ" }, { status: 404 });
    }
    if (typeof body?.settlementId !== "string") {
      return NextResponse.json({ error: "Thiếu trận cần hoàn tác" }, { status: 400 });
    }
    const result = await undoSelfReport(player.id, body.settlementId);
    return NextResponse.json({ success: true, ...result });
  } catch (e: unknown) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Lỗi hệ thống" },
      { status: 400 }
    );
  }
}
