"use client";
import { PitchMarkings } from "@/components/PitchMarkings";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { PaymentForm } from "@/components/PaymentForm";
import { getDeviceId } from "@/src/lib/deviceFingerprint";

export default function MatchPaymentPage() {
  const params = useParams<{ matchId: string }>();
  const matchId = useMemo(
    () => (Array.isArray(params.matchId) ? params.matchId[0] : params.matchId),
    [params.matchId]
  );
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [matchInfo, setMatchInfo] = useState<{ dateTime: string } | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [playerBalance, setPlayerBalance] = useState<number | null>(null);
  const [hasTransactions, setHasTransactions] = useState(false);
  const [phone, setPhone] = useState("");
  const [phoneChecked, setPhoneChecked] = useState(false);
  const [isLookingUpPhone, setIsLookingUpPhone] = useState(false);
  const [identifiedViaPhone, setIdentifiedViaPhone] = useState(false);

  /** Fund balance matters only to members who keep a fund */
  const loadPlayerDetail = async (id: string) => {
    const res = await fetch(`/api/players/${id}`);
    if (!res.ok) return;
    const detail = await res.json();
    setPlayerBalance(detail.balance);
    setHasTransactions(detail.hasTransactions || false);
  };

  // Match info, and the player recognised from this device (best effort)
  useEffect(() => {
    const load = async () => {
      try {
        setIsLoading(true);
        setError("");
        const matchRes = await fetch(`/api/matches/${matchId}`);
        if (matchRes.ok) {
          const m = await matchRes.json();
          setMatchInfo({ dateTime: m.dateTime });
        }
        const deviceId = getDeviceId();
        if (deviceId) {
          const playerRes = await fetch(`/api/device/${deviceId}/player`);
          if (playerRes.ok) {
            const { playerId: found } = await playerRes.json();
            setPlayerId(found);
            setIdentifiedViaPhone(false);
            await loadPlayerDetail(found);
          }
        }
      } catch {
        setError("Lỗi tải dữ liệu.");
      } finally {
        setIsLoading(false);
      }
    };
    if (matchId) load();
  }, [matchId]);

  // Opened from a link that carries the phone: pre-fill it, so the lookup
  // below runs without typing it again
  useEffect(() => {
    const fromLink = new URLSearchParams(window.location.search).get("phone");
    if (fromLink) setPhone(fromLink);
  }, []);

  // Debounced phone lookup when the device didn't identify the player
  useEffect(() => {
    if (playerId) return;
    const trimmed = phone.trim();
    if (trimmed.length < 8) {
      setPhoneChecked(false);
      return;
    }
    const handler = setTimeout(async () => {
      try {
        setIsLookingUpPhone(true);
        const res = await fetch(`/api/players/by-phone?phone=${encodeURIComponent(trimmed)}`);
        const found = res.ok ? (await res.json())?.player?.id : null;
        setPhoneChecked(true);
        if (!found) return;
        setPlayerId(found);
        setIdentifiedViaPhone(true);
        await loadPlayerDetail(found);
      } catch {
      } finally {
        setIsLookingUpPhone(false);
      }
    }, 500);
    return () => clearTimeout(handler);
  }, [phone, playerId]);

  if (isLoading) {
    return (
      <main className="max-w-xl mx-auto p-4 sm:p-6 space-y-4">
        <Skeleton className="h-32 w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </main>
    );
  }

  return (
    <main className="max-w-xl mx-auto p-4 sm:p-6 space-y-4">
      <Card className="overflow-hidden pt-0 gap-5">
        <CardHeader className="pitch-surface relative overflow-hidden py-6 border-b-4 border-floodlight">
          <PitchMarkings className="text-white/20" />
          <p className="relative kit-label text-floodlight">FC Không Giải Tán</p>
          <CardTitle className="relative text-2xl sm:text-3xl uppercase text-white">
            Thanh Toán Sau Trận Đấu
          </CardTitle>
          {matchInfo && (
            <p className="relative scoreboard text-lg text-white/85">
              Trận: {new Date(matchInfo.dateTime).toLocaleString("vi-VN")}
            </p>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {error && <p className="text-sm text-red-600">{error}</p>}

          {!playerId ? (
            <div>
              <Input
                type="tel"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setPhoneChecked(false);
                }}
                placeholder="Nhập số điện thoại của bạn"
              />
              {isLookingUpPhone && (
                <p className="text-xs text-gray-600 mt-2">Đang kiểm tra số điện thoại...</p>
              )}
              {phoneChecked && !isLookingUpPhone && (
                <p className="text-xs text-gray-600 mt-2">
                  Không tìm thấy cầu thủ với số điện thoại này.
                </p>
              )}
            </div>
          ) : (
            <>
              {hasTransactions && typeof playerBalance === "number" && (
                <div className="px-4 py-3 bg-blue-50 rounded-xl border border-blue-100">
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-blue-900">Số dư quỹ hiện tại</span>
                    <span
                      className={`scoreboard text-xl ${
                        playerBalance >= 0 ? "text-blue-700" : "text-red-600"
                      }`}
                    >
                      {playerBalance.toLocaleString("vi-VN")} VND
                    </span>
                  </div>
                </div>
              )}
              <PaymentForm
                // Remount when the identity changes, so the form reloads for them
                key={identifiedViaPhone ? phone : "device"}
                phone={identifiedViaPhone ? phone : null}
                currentMatchId={matchId}
              />
            </>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
