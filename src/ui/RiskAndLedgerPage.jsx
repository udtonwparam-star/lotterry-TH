import React, { useCallback, useEffect, useState } from "react";

const API_BASE = import.meta.env?.VITE_API_URL || "http://localhost:4000";

export default function RiskAndLedgerPage() {
  const [token, setToken] = useState("");
  const [drawId, setDrawId] = useState(1);
  const [targetUserId, setTargetUserId] = useState(1);
  const [paidAmount, setPaidAmount] = useState("");
  const [ledgerNote, setLedgerNote] = useState("โอนเคลียร์ยอดประจำงวด");
  const [riskData, setRiskData] = useState({ highRiskNumbers: [], overflowItems: [] });
  const [ledgerData, setLedgerData] = useState({ user: null, transactions: [] });
  const [statusMsg, setStatusMsg] = useState("");

  const authHeaders = token
    ? { "Content-Type": "application/json", Authorization: `Bearer ${token}` }
    : { "Content-Type": "application/json" };

  const loadRiskAndLedger = useCallback(async () => {
    try {
      const [rRes, lRes] = await Promise.all([
        fetch(`${API_BASE}/api/draws/${drawId}/risk`, { headers: authHeaders }),
        fetch(`${API_BASE}/api/ledger/${targetUserId}`, { headers: authHeaders }),
      ]);
      if (rRes.ok) setRiskData(await rRes.json());
      if (lRes.ok) setLedgerData(await lRes.json());
    } catch {
      setStatusMsg("โหลดข้อมูลความเสี่ยงหรือบัญชีเคลียร์ยอดไม่สำเร็จ");
    }
  }, [drawId, targetUserId, token]);

  useEffect(() => {
    loadRiskAndLedger();
  }, [loadRiskAndLedger]);

  async function handleSettlePayment(e) {
    e.preventDefault();
    if (!paidAmount || Number(paidAmount) <= 0) return;

    const res = await fetch(`${API_BASE}/api/ledger/settle-payment`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        userId: Number(targetUserId),
        drawId: Number(drawId),
        paidAmount: Number(paidAmount),
        note: ledgerNote,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg(data.message || "บันทึกการเคลียร์ยอดไม่สำเร็จ");
      return;
    }
    setPaidAmount("");
    setStatusMsg(`บันทึกการโอนเคลียร์ยอดเรียบร้อยแล้ว (คงค้างใหม่: ${Number(data.user.current_balance).toLocaleString()} ฿)`);
    await loadRiskAndLedger();
  }

  return (
    <div className="min-h-screen bg-[#0E0F12] text-zinc-100 p-4 md:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        <div className="bg-[#15171C] border border-amber-500/25 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="text-xs font-semibold text-amber-300">RISK · OVERFLOW · LEDGER</div>
            <h1 className="text-xl md:text-2xl font-bold text-white">ตารางเลขความเสี่ยง ยอดตีออก และบัญชีเคลียร์ยอด</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
            <input
              type="text"
              placeholder="JWT Token (ถ้าเปิดใช้ Auth)"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="w-48 rounded-xl bg-[#0B0C0F] border border-zinc-700 px-3 py-2 text-white"
            />
            <label className="bg-[#0E0F12] border border-zinc-800 rounded-xl px-3 py-2 flex items-center gap-1">
              <span className="text-zinc-400">งวด:</span>
              <input
                type="number"
                value={drawId}
                onChange={(e) => setDrawId(Number(e.target.value) || 1)}
                className="w-14 bg-transparent text-amber-300 font-bold"
              />
            </label>
            <label className="bg-[#0E0F12] border border-zinc-800 rounded-xl px-3 py-2 flex items-center gap-1">
              <span className="text-zinc-400">สาย ID:</span>
              <input
                type="number"
                value={targetUserId}
                onChange={(e) => setTargetUserId(Number(e.target.value) || 1)}
                className="w-14 bg-transparent text-cyan-300 font-bold"
              />
            </label>
          </div>
        </div>

        {statusMsg && (
          <div className="rounded-xl bg-amber-950/50 border border-amber-500/40 px-4 py-2.5 text-xs text-amber-200">
            {statusMsg}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 space-y-4">
            <div className="bg-[#15171C] border border-zinc-800 rounded-2xl p-4">
              <h2 className="text-sm font-bold text-rose-400 mb-3">เลขที่มียอดจ่ายเสี่ยงสูงสุด (Top Risk)</h2>
              <div className="overflow-x-auto max-h-72">
                <table className="w-full text-xs text-left tabular-nums">
                  <thead className="text-zinc-400 border-b border-zinc-800">
                    <tr>
                      <th className="py-2 pr-2">ประเภท</th>
                      <th className="py-2 px-2">เลข</th>
                      <th className="py-2 px-2 text-right">ยอดรับ</th>
                      <th className="py-2 pl-2 text-right">ภาระจ่ายหากถูก</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {riskData.highRiskNumbers.map((r, i) => (
                      <tr key={i}>
                        <td className="py-2 pr-2 text-zinc-300">{r.bet_type_code}</td>
                        <td className="py-2 px-2 font-mono font-bold text-amber-300">{r.number}</td>
                        <td className="py-2 px-2 text-right text-white">{Number(r.total_bet_amount).toLocaleString()} ฿</td>
                        <td className="py-2 pl-2 text-right font-bold text-rose-400">
                          {Number(r.potential_payout).toLocaleString()} ฿
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-[#15171C] border border-zinc-800 rounded-2xl p-4">
              <h2 className="text-sm font-bold text-amber-300 mb-3">
                รายการยอดตีออก / เกินเพดาน ({riskData.overflowItems.length})
              </h2>
              <div className="space-y-2 max-h-56 overflow-y-auto tabular-nums text-xs">
                {riskData.overflowItems.map((o) => (
                  <div
                    key={o.id}
                    className="flex items-center justify-between bg-[#0E0F12] border border-zinc-800 rounded-xl px-3.5 py-2"
                  >
                    <span className="text-zinc-200">
                      <strong className="font-mono text-amber-300">{o.number}</strong> ({o.bet_type_code}) ·{" "}
                      <span className="text-zinc-400">{o.display_name}</span>
                    </span>
                    <span className="font-bold text-cyan-300">{Number(o.overflow_amount).toLocaleString()} ฿</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-4">
            <form onSubmit={handleSettlePayment} className="bg-[#15171C] border border-zinc-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-cyan-300">
                  บันทึกโอนเคลียร์ยอด — {ledgerData.user?.display_name || `สาย #${targetUserId}`}
                </h2>
                <span className="text-xs font-bold text-amber-300 tabular-nums">
                  คงค้าง: {Number(ledgerData.user?.current_balance || 0).toLocaleString()} ฿
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 tabular-nums">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">ยอดเงินที่โอนเคลียร์ (บาท)</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    placeholder="เช่น 5000"
                    className="w-full rounded-xl bg-[#0B0C0F] border border-zinc-700 px-3 py-2 text-xs text-emerald-300 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">หมายเหตุ</label>
                  <input
                    type="text"
                    value={ledgerNote}
                    onChange={(e) => setLedgerNote(e.target.value)}
                    className="w-full rounded-xl bg-[#0B0C0F] border border-zinc-700 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl text-xs font-bold bg-emerald-400 text-zinc-950 hover:bg-emerald-300 cursor-pointer"
              >
                ยืนยันบันทึกการเคลียร์ยอด
              </button>
            </form>

            <div className="bg-[#15171C] border border-zinc-800 rounded-2xl p-4 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">ประวัติเดินบัญชีเคลียร์ยอด</h3>
              <div className="space-y-2 max-h-72 overflow-y-auto tabular-nums text-xs">
                {ledgerData.transactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between bg-[#0E0F12] border border-zinc-800 rounded-xl px-3.5 py-2"
                  >
                    <div>
                      <div className="font-semibold text-white">{tx.note || tx.tx_type}</div>
                      <div className="text-[11px] text-zinc-400">
                        {tx.draw_name ? `${tx.draw_name} · ` : ""}
                        {new Date(tx.created_at).toLocaleString("th-TH")}
                      </div>
                    </div>
                    <span
                      className={`font-bold ${Number(tx.amount) >= 0 ? "text-amber-300" : "text-emerald-400"}`}
                    >
                      {Number(tx.amount) >= 0 ? "+" : ""}
                      {Number(tx.amount).toLocaleString()} ฿
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
