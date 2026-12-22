"use client";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getDeviceId } from "@/src/lib/deviceFingerprint";

type Debt = {
  settlementId: string;
  matchId: string;
  matchDate: string;
  amount: number;
  current: boolean;
};
type FormData = {
  debts: Debt[];
  currentMatch: { matchId: string; matchDate: string } | null;
  currentPaid: { amount: number } | null;
  total: number;
  qrCodeUrl: string | null;
};

/** Who to look up: the phone the page found them by, else this device */
function identityOf(phone: string): Record<string, string> | null {
  if (phone) return { phone };
  const deviceId = getDeviceId(); // localStorage: browser only
  return deviceId ? { deviceId } : null;
}

const vnd = (n: number) => `${n.toLocaleString("vi-VN")}đ`;
const day = (iso: string) =>
  new Date(iso).toLocaleDateString("vi-VN", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  });

/**
 * One form for everything the member still has to pay: this match's fee
 * and any older unpaid ones. Each row can be marked paid on its own (e.g.
 * paid earlier but never reported); a row marked paid turns green and can
 * be undone for a few minutes. The QR and the bottom button cover every
 * row still unpaid.
 */
export function PaymentForm({
  phone: rawPhone,
  currentMatchId,
}: {
  /** Set when the player was found by phone rather than by this device */
  phone?: string | null;
  currentMatchId: string;
}) {
  const phone = rawPhone?.trim() ?? "";
  /** Rows shown: unpaid on load, plus any marked paid while the page is open */
  const [rows, setRows] = useState<(Debt & { paid: boolean })[] | null>(null);
  const [currentPaid, setCurrentPaid] = useState<FormData["currentPaid"]>(null);
  const [currentMatch, setCurrentMatch] =
    useState<FormData["currentMatch"]>(null);
  const [qr, setQr] = useState<{ total: number; qrCodeUrl: string | null }>({
    total: 0,
    qrCodeUrl: null,
  });
  const [busy, setBusy] = useState<string | null>(null);

  const fetchForm = useCallback(
    async (unpaidIds?: string[]) => {
      const id = identityOf(phone);
      if (!id) return null;
      const qs = new URLSearchParams({ ...id, currentMatchId });
      if (unpaidIds) qs.set("ids", unpaidIds.join(","));
      const res = await fetch(`/api/my-debts?${qs}`);
      return res.ok ? ((await res.json()) as FormData) : null;
    },
    [phone, currentMatchId],
  );

  useEffect(() => {
    let cancelled = false;
    fetchForm().then((d) => {
      if (cancelled || !d) return;
      setRows(d.debts.map((x) => ({ ...x, paid: false })));
      setCurrentPaid(d.currentPaid);
      setCurrentMatch(d.currentMatch);
      setQr({ total: d.total, qrCodeUrl: d.qrCodeUrl });
    });
    return () => {
      cancelled = true;
    };
  }, [fetchForm]);

  /** Total and QR for whatever is still unpaid */
  const refreshQr = async (next: (Debt & { paid: boolean })[]) => {
    const unpaid = next.filter((r) => !r.paid).map((r) => r.settlementId);
    if (unpaid.length === 0) {
      setQr({ total: 0, qrCodeUrl: null });
      return;
    }
    const d = await fetchForm(unpaid);
    if (d) setQr({ total: d.total, qrCodeUrl: d.qrCodeUrl });
  };

  const setPaid = (ids: string[], paid: boolean) => {
    const next = (rows ?? []).map((r) =>
      ids.includes(r.settlementId) ? { ...r, paid } : r,
    );
    setRows(next);
    return next;
  };

  const markPaid = async (chosen: Debt[], key: string) => {
    const id = identityOf(phone);
    if (!id || chosen.length === 0) return;
    setBusy(key);
    try {
      const res = await fetch("/api/my-debts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...id,
          settlementIds: chosen.map((d) => d.settlementId),
          currentMatchId,
        }),
      });
      const r = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(r.error || `Lỗi ${res.status}`);
      toast.success(`Đã ghi nhận ${r.count} trận, ${vnd(r.total)}`);
      await refreshQr(
        setPaid(
          chosen.map((d) => d.settlementId),
          true,
        ),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Có lỗi xảy ra");
    } finally {
      setBusy(null);
    }
  };

  const undo = async (d: Debt) => {
    const id = identityOf(phone);
    if (!id) return;
    setBusy(d.settlementId);
    try {
      const res = await fetch("/api/my-debts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...id, settlementId: d.settlementId }),
      });
      const r = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(r.error || `Lỗi ${res.status}`);
      toast.success(
        r.refundedToFund
          ? `Đã hoàn tác, ${vnd(r.amount)} được trả lại vào quỹ`
          : "Đã hoàn tác, trận này lại là chưa thanh toán",
      );
      await refreshQr(setPaid([d.settlementId], false));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Có lỗi xảy ra");
    } finally {
      setBusy(null);
    }
  };

  if (!rows) {
    return <Skeleton className="h-72 w-full rounded-xl" />;
  }

  const unpaid = rows.filter((r) => !r.paid);
  const several = rows.length > 1;
  // This match always gets a row: its fee, or why there is nothing to pay
  const currentRow = rows.some((r) => r.current) ? null : currentMatch;

  if (rows.length === 0 && !currentRow) {
    return (
      <p className="text-sm text-gray-600">
        Bạn không có khoản cần thanh toán.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <section className="overflow-hidden rounded-xl border bg-white">
        <p className="border-b bg-gray-50 px-4 py-2.5 text-sm font-semibold text-gray-700">
          {unpaid.length > 0
            ? `Chưa thanh toán${several ? ` (${unpaid.length}/${rows.length} trận)` : ""}`
            : rows.length > 0
              ? "Đã thanh toán hết 🎉"
              : "Thanh toán"}
        </p>
        <ul className="divide-y">
          {currentRow && (
            <li
              className={`flex items-center gap-3 px-4 py-3 ${currentPaid ? "bg-green-50" : "bg-gray-50"}`}
            >
              <span
                className={`flex-1 text-sm ${currentPaid ? "text-green-800" : "text-gray-500"}`}
              >
                {currentPaid && "✓ "}
                {day(currentRow.matchDate)}
                <span className="ml-2 rounded bg-floodlight px-1.5 py-0.5 text-[10px] font-bold uppercase text-pitch-deep">
                  Trận này
                </span>
              </span>
              {currentPaid ? (
                <span className="text-sm font-semibold text-green-700">
                  Đã thanh toán {vnd(currentPaid.amount)}
                </span>
              ) : (
                <span className="text-sm text-gray-500">
                  Không cần thanh toán
                </span>
              )}
            </li>
          )}
          {rows.map((d) => (
            <li
              key={d.settlementId}
              className={`flex items-center gap-3 px-4 py-3 transition-colors ${
                d.paid ? "bg-green-50" : ""
              }`}
            >
              <span
                className={`flex-1 text-sm ${d.paid ? "text-green-800" : ""}`}
              >
                {d.paid && "✓ "}
                {day(d.matchDate)}
                {d.current && (
                  <span className="ml-2 rounded bg-floodlight px-1.5 py-0.5 text-[10px] font-bold uppercase text-pitch-deep">
                    Trận này
                  </span>
                )}
              </span>
              <span
                className={`scoreboard text-lg ${d.paid ? "text-green-700" : "text-gray-900"}`}
              >
                {vnd(d.amount)}
              </span>
              {d.paid ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-green-800"
                  disabled={busy !== null}
                  onClick={() => undo(d)}
                >
                  {busy === d.settlementId ? "..." : "Hoàn tác"}
                </Button>
              ) : (
                several && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() => markPaid([d], d.settlementId)}
                  >
                    {busy === d.settlementId ? "..." : "Đã trả"}
                  </Button>
                )
              )}
            </li>
          ))}
        </ul>

        {unpaid.length > 0 && (
          <>
            <div className="scoreboard-panel px-4 py-5 text-center">
              <p className="kit-label text-white/70">
                {unpaid.length > 1
                  ? `Tổng ${unpaid.length} trận`
                  : "Số tiền cần đóng"}
              </p>
              <p className="text-4xl sm:text-5xl font-bold text-white">
                {vnd(qr.total)}
              </p>
              {qr.qrCodeUrl && (
                <div className="mt-4 inline-block rounded-lg bg-white p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={qr.qrCodeUrl}
                    alt={`QR chuyển khoản ${vnd(qr.total)}`}
                    className="mx-auto h-64 w-64"
                  />
                </div>
              )}
            </div>

            <div className="p-4">
              <Button
                onClick={() => {
                  const list = unpaid
                    .map((d) => `- ${day(d.matchDate)}: ${vnd(d.amount)}`)
                    .join("\n");
                  if (
                    window.confirm(
                      `Xác nhận bạn đã thanh toán ${vnd(qr.total)}:\n${list}`,
                    )
                  ) {
                    markPaid(unpaid, "all");
                  }
                }}
                disabled={busy !== null}
                className="h-12 w-full bg-floodlight font-display text-lg uppercase tracking-wide text-pitch-deep shadow-[inset_0_-3px_0_rgb(0_0_0/0.12)] hover:bg-floodlight/90"
              >
                {busy === "all"
                  ? "Đang ghi nhận..."
                  : unpaid.length > 1
                    ? `Tôi đã chuyển ${vnd(qr.total)} (tất cả)`
                    : "Tôi đã thanh toán"}
              </Button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
