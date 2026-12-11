import React, { useCallback, useEffect, useMemo, useState } from "react";
import { parseSlipText, processSlipCalculation } from "../engine/lotteryEngine";

const API_BASE = import.meta.env?.VITE_API_URL || "http://localhost:4000";

export default function ConnectedKeyInApp() {
  const [drawId, setDrawId] = useState(1);
  const [userId, setUserId] = useState(1);
  const [discountPercent, setDiscountPercent] = useState(30);
  const [rawText, setRawText] = useState("598x50/50\n24 ล่าง 100\nกลับ 89x20\nวิ่งบน 200");

  const [summaryData, setSummaryData] = useState({
    draw: null,
    totals: {
      slipCount: 0,
      grossAmount: 0,
      discountAmount: 0,
      netAmount: 0,
      winAmount: 0,
      netProfitLoss: 0,
    },
    byUser: [],
    byBetType: [],
    slips: [],
  });

  const [resultForm, setResultForm] = useState({
    result3Top: "",
    result2Down: "",
    result3Front: "",
    result3Back: "",
  });

  const [banner, setBanner] = useState(null);
  const [isLoadingSummary, setIsLoadingSummary] = useState(false);
  const [isSavingSlip, setIsSavingSlip] = useState(false);
  const [isSettling, setIsSettling] = useState(false);
  const [cancellingSlipId, setCancellingSlipId] = useState(null);

  const notify = (type, text) => setBanner({ type, text });

  const preview = useMemo(() => {
    const parsed = parseSlipText(rawText);
    const calc = processSlipCalculation(parsed.items, {
      userDiscountPercent: Number(discountPercent),
    });
    return { syntaxErrors: parsed.errors, ...calc };
  }, [rawText, discountPercent]);

  const fetchSummary = useCallback(async () => {
    if (!drawId) return;
    setIsLoadingSummary(true);
    try {
      const res = await fetch(`${API_BASE}/api/draws/${drawId}/summary`);
      const data = await res.json();
      if (!res.ok) {
        notify("error", data.message || "โหลดข้อมูลสรุปงวดไม่สำเร็จ");
        return;
      }
      setSummaryData(data);
      if (data.draw) {
        setResultForm((prev) => ({
          result3Top: prev.result3Top || data.draw.result_3_top || "",
          result2Down: prev.result2Down || data.draw.result_2_down || "",
          result3Front: prev.result3Front || data.draw.result_3_front || "",
          result3Back: prev.result3Back || data.draw.result_3_back || "",
        }));
      }
    } catch {
      notify("error", "ไม่สามารถเชื่อมต่อ API สรุปยอดได้");
    } finally {
      setIsLoadingSummary(false);
    }
  }, [drawId]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  async function handleSaveSlip() {
    if (!rawText.trim() || isSavingSlip) return;
    setIsSavingSlip(true);
    setBanner(null);

    try {
      const res = await fetch(`${API_BASE}/api/slips`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ drawId: Number(drawId), userId: Number(userId), rawText }),
      });
      const data = await res.json();

      if (!res.ok) {
        notify("error", data.message || "บันทึกบิลไม่สำเร็จ");
        return;
      }

      if (data.rejectedItems?.length > 0 || data.syntaxErrors?.length > 0) {
        notify(
          "warn",
          `บันทึกบิล ${data.slip.slip_no} แล้ว แต่มีบางรายการที่ติดเงื่อนไขหรือพิมพ์ผิด (${
            (data.rejectedItems?.length || 0) + (data.syntaxErrors?.length || 0)
          } รายการ)`
        );
      } else {
        notify("success", `บันทึกบิล ${data.slip.slip_no} สำเร็จ (สุทธิ ${Number(data.slip.net_amount).toLocaleString()} ฿)`);
      }

      setRawText("");
      await fetchSummary();
    } catch {
      notify("error", "เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์ตอนบันทึกบิล");
    } finally {
      setIsSavingSlip(false);
    }
  }

  async function handleCancelSlip(slipId, slipNo) {
    if (cancellingSlipId) return;
    setCancellingSlipId(slipId);
    setBanner(null);

    try {
      const res = await fetch(`${API_BASE}/api/slips/${slipId}/cancel`, { method: "PATCH" });
      const data = await res.json();
      if (!res.ok) {
        notify("error", data.message || `ยกเลิกบิล ${slipNo} ไม่สำเร็จ`);
        return;
      }
      notify("success", data.message || `ยกเลิกบิล ${slipNo} เรียบร้อยแล้ว`);
      await fetchSummary();
    } catch {
      notify("error", "เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์ตอนยกเลิกบิล");
    } finally {
      setCancellingSlipId(null);
    }
  }

  async function handleSettleDraw(e) {
    e.preventDefault();
    if (isSettling) return;
    setIsSettling(true);
    setBanner(null);

    try {
      const res = await fetch(`${API_BASE}/api/draws/${drawId}/settle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          result3Top: resultForm.result3Top.trim(),
          result2Down: resultForm.result2Down.trim(),
          result3Front: resultForm.result3Front.trim(),
          result3Back: resultForm.result3Back.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify("error", data.message || "ตรวจผลรางวัลไม่สำเร็จ");
        return;
      }
      notify(
        "success",
        `ตรวจผลงวดเรียบร้อยแล้ว (ตรวจ ${data.totalItemsChecked} รายการ · ยอดถูกรวม ${Number(
          data.drawTotalWin
        ).toLocaleString()} ฿)`
      );
      await fetchSummary();
    } catch {
      notify("error", "เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์ตอนตรวจผล");
    } finally {
      setIsSettling(false);
    }
  }

  const totals = summaryData.totals;

  return (
    <div className="min-h-screen bg-[#0E0F12] text-zinc-100 p-4 md:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {banner && (
          <div
            className={`rounded-xl px-4 py-3 text-xs font-semibold border flex items-center justify-between ${
              banner.type === "success"
                ? "bg-emerald-950/60 border-emerald-500/40 text-emerald-200"
                : banner.type === "warn"
                  ? "bg-amber-950/60 border-amber-500/40 text-amber-200"
                  : "bg-rose-950/60 border-rose-500/40 text-rose-200"
            }`}
          >
            <span>{banner.text}</span>
            <button type="button" onClick={() => setBanner(null)} className="text-xs opacity-75 hover:opacity-100 cursor-pointer ml-4">
              ปิด
            </button>
          </div>
        )}

        <div className="bg-[#15171C] border border-amber-500/25 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-amber-300">
                {summaryData.draw?.market_name || "LIVE DRAW"} · สถานะ:{" "}
                <span className="uppercase text-cyan-300">{summaryData.draw?.status || "-"}</span>
              </div>
              <h1 className="text-xl md:text-2xl font-bold text-white">
                {summaryData.draw?.draw_name || `ระบบคีย์โพยและสรุปยอด (งวด #${drawId})`}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <label className="bg-[#0E0F12] border border-zinc-800 rounded-xl px-3 py-2 flex items-center gap-1.5">
                <span className="text-zinc-400">งวด ID:</span>
                <input
                  type="number"
                  min="1"
                  value={drawId}
                  onChange={(e) => setDrawId(Number(e.target.value) || 1)}
                  className="w-16 bg-transparent text-amber-300 font-bold focus:outline-none"
                />
              </label>

              <label className="bg-[#0E0F12] border border-zinc-800 rounded-xl px-3 py-2 flex items-center gap-1.5">
                <span className="text-zinc-400">ผู้คีย์ ID:</span>
                <input
                  type="number"
                  min="1"
                  value={userId}
                  onChange={(e) => setUserId(Number(e.target.value) || 1)}
                  className="w-16 bg-transparent text-cyan-300 font-bold focus:outline-none"
                />
              </label>

              <button
                type="button"
                onClick={fetchSummary}
                disabled={isLoadingSummary}
                className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white font-semibold disabled:opacity-50 cursor-pointer"
              >
                {isLoadingSummary ? "กำลังโหลด..." : "รีเฟรชยอด"}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
            <div className="bg-[#0E0F12] border border-zinc-800 rounded-xl px-4 py-2.5">
              <div className="text-[11px] text-zinc-400">ยอดรวมรับ (Gross)</div>
              <div className="text-base font-bold text-white">{Number(totals.grossAmount).toLocaleString()} ฿</div>
            </div>
            <div className="bg-[#0E0F12] border border-amber-500/30 rounded-xl px-4 py-2.5">
              <div className="text-[11px] text-amber-300/80">ยอดสุทธิ (Net)</div>
              <div className="text-base font-bold text-amber-300">{Number(totals.netAmount).toLocaleString()} ฿</div>
            </div>
            <div className="bg-[#0E0F12] border border-rose-500/30 rounded-xl px-4 py-2.5">
              <div className="text-[11px] text-rose-300/80">ยอดถูกรางวัล</div>
              <div className="text-base font-bold text-rose-400">{Number(totals.winAmount).toLocaleString()} ฿</div>
            </div>
            <div className="bg-[#0E0F12] border border-cyan-500/30 rounded-xl px-4 py-2.5">
              <div className="text-[11px] text-cyan-300/80">ผลต่างสุทธิ</div>
              <div
                className={`text-base font-bold ${
                  Number(totals.netProfitLoss) >= 0 ? "text-emerald-400" : "text-rose-400"
                }`}
              >
                {Number(totals.netProfitLoss) >= 0 ? "+" : ""}
                {Number(totals.netProfitLoss).toLocaleString()} ฿
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 space-y-4">
            <div className="bg-[#15171C] border border-zinc-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-amber-300">คีย์โพยเข้าระบบจริง</h2>
                <label className="text-xs text-zinc-400 flex items-center gap-1.5">
                  <span>พรีวิวส่วนลด (%):</span>
                  <input
                    type="number"
                    min="0"
                    max="50"
                    value={discountPercent}
                    onChange={(e) => setDiscountPercent(e.target.value)}
                    className="w-14 bg-[#0B0C0F] border border-zinc-700 rounded-lg px-2 py-1 text-right text-amber-300 tabular-nums"
                  />
                </label>
              </div>

              <textarea
                rows={6}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="เช่น 598x50/50, 24 ล่าง 100, กลับ 89x20"
                className="w-full rounded-xl bg-[#0B0C0F] border border-zinc-800 p-3.5 text-sm text-white font-mono tabular-nums focus:outline-none focus:border-amber-400"
              />

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800/80 tabular-nums">
                <div className="text-xs text-zinc-300 space-x-3">
                  <span>พรีวิวยอด: <strong className="text-white">{preview.totalAmount.toLocaleString()}</strong></span>
                  <span>สุทธิโดยประมาณ: <strong className="text-amber-300">{preview.netAmount.toLocaleString()} ฿</strong></span>
                </div>

                <button
                  type="button"
                  onClick={handleSaveSlip}
                  disabled={isSavingSlip || !rawText.trim()}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-400 text-zinc-950 hover:bg-emerald-300 disabled:opacity-40 cursor-pointer"
                >
                  {isSavingSlip ? "กำลังบันทึก..." : "บันทึกบิลลงฐานข้อมูล"}
                </button>
              </div>
            </div>

            <div className="bg-[#15171C] border border-zinc-800 rounded-2xl p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                สรุปยอดแยกตามสายงาน ({summaryData.byUser.length})
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left tabular-nums">
                  <thead className="text-zinc-400 border-b border-zinc-800">
                    <tr>
                      <th className="py-2 pr-2">สายงาน</th>
                      <th className="py-2 px-2 text-right">บิล</th>
                      <th className="py-2 px-2 text-right">ยอดสุทธิ</th>
                      <th className="py-2 px-2 text-right">ถูก</th>
                      <th className="py-2 pl-2 text-right">ผลต่าง</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {summaryData.byUser.map((u) => (
                      <tr key={u.user_id}>
                        <td className="py-2 pr-2 font-semibold text-white">{u.display_name}</td>
                        <td className="py-2 px-2 text-right text-zinc-300">{u.slip_count}</td>
                        <td className="py-2 px-2 text-right text-amber-300 font-bold">
                          {Number(u.net_amount).toLocaleString()}
                        </td>
                        <td className="py-2 px-2 text-right text-rose-400">
                          {Number(u.win_amount).toLocaleString()}
                        </td>
                        <td
                          className={`py-2 pl-2 text-right font-bold ${
                            Number(u.net_profit_loss) >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {Number(u.net_profit_loss).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-4">
            <form onSubmit={handleSettleDraw} className="bg-[#15171C] border border-zinc-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-cyan-300">กรอกผลรางวัลและตรวจยอดทั้งงวด</h2>
                <button
                  type="submit"
                  disabled={isSettling}
                  className="px-4 py-1.5 rounded-xl text-xs font-bold bg-cyan-400 text-zinc-950 hover:bg-cyan-300 disabled:opacity-40 cursor-pointer"
                >
                  {isSettling ? "กำลังตรวจ..." : "ตรวจผลรางวัล"}
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">3 ตัวบน</label>
                  <input
                    type="text"
                    maxLength={3}
                    value={resultForm.result3Top}
                    onChange={(e) => setResultForm({ ...resultForm, result3Top: e.target.value })}
                    className="w-full rounded-xl bg-[#0B0C0F] border border-zinc-700 px-3 py-2 font-mono font-bold text-amber-300 text-center"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">2 ตัวล่าง</label>
                  <input
                    type="text"
                    maxLength={2}
                    value={resultForm.result2Down}
                    onChange={(e) => setResultForm({ ...resultForm, result2Down: e.target.value })}
                    className="w-full rounded-xl bg-[#0B0C0F] border border-zinc-700 px-3 py-2 font-mono font-bold text-amber-300 text-center"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">3 ตัวหน้า</label>
                  <input
                    type="text"
                    placeholder="123,456"
                    value={resultForm.result3Front}
                    onChange={(e) => setResultForm({ ...resultForm, result3Front: e.target.value })}
                    className="w-full rounded-xl bg-[#0B0C0F] border border-zinc-800 px-3 py-2 font-mono text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">3 ตัวล่าง (รัฐบาล)</label>
                  <input
                    type="text"
                    placeholder="789,012"
                    value={resultForm.result3Back}
                    onChange={(e) => setResultForm({ ...resultForm, result3Back: e.target.value })}
                    className="w-full rounded-xl bg-[#0B0C0F] border border-zinc-800 px-3 py-2 font-mono text-xs text-white"
                  />
                </div>
              </div>
            </form>

            <div className="bg-[#15171C] border border-zinc-800 rounded-2xl p-4 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                บิลในงวดนี้ ({summaryData.slips.length})
              </h3>
              <div className="space-y-2 max-h-80 overflow-y-auto tabular-nums">
                {summaryData.slips.map((s) => {
                  const isCancelled = s.status === "cancelled";
                  return (
                    <div
                      key={s.id}
                      className={`rounded-xl border p-3 text-xs flex items-start justify-between gap-3 ${
                        isCancelled
                          ? "bg-[#0B0C0E] border-zinc-800/50 opacity-55"
                          : "bg-[#0E0F12] border-zinc-800"
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-white">{s.slip_no}</span>
                          <span className="text-zinc-400">· {s.display_name}</span>
                          {isCancelled && (
                            <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                              ยกเลิกแล้ว
                            </span>
                          )}
                        </div>
                        <pre className="text-[11px] text-zinc-400 whitespace-pre-wrap font-mono">{s.raw_text}</pre>
                      </div>

                      <div className="text-right space-y-1.5 shrink-0">
                        <div className="font-bold text-amber-300">
                          สุทธิ {Number(s.net_amount).toLocaleString()} ฿
                        </div>
                        {Number(s.total_win) > 0 && !isCancelled && (
                          <div className="text-rose-400 font-bold">
                            ถูก {Number(s.total_win).toLocaleString()} ฿
                          </div>
                        )}
                        {!isCancelled && summaryData.draw?.status !== "settled" && (
                          <button
                            type="button"
                            disabled={cancellingSlipId === s.id}
                            onClick={() => handleCancelSlip(s.id, s.slip_no)}
                            className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-[11px] font-semibold cursor-pointer"
                          >
                            {cancellingSlipId === s.id ? "กำลังยกเลิก..." : "ยกเลิกบิล"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
