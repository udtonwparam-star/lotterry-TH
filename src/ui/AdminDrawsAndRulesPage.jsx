import React, { useState } from "react";

const MARKET_OPTIONS = [
  { id: 1, name: "หวยรัฐบาลไทย", defaultClose: "15:20" },
  { id: 2, name: "หวยลาวพัฒนา", defaultClose: "20:10" },
  { id: 3, name: "หวยฮานอยพิเศษ", defaultClose: "17:10" },
  { id: 4, name: "หวยฮานอยปกติ", defaultClose: "18:10" },
  { id: 5, name: "หวยฮานอย VIP", defaultClose: "19:10" },
  { id: 6, name: "หุ้นไทยรอบเย็น", defaultClose: "16:25" },
];

const BET_TYPE_OPTIONS = [
  { code: "ALL", label: "ทุกประเภท (ALL)" },
  { code: "2_top", label: "2 ตัวบน" },
  { code: "2_down", label: "2 ตัวล่าง" },
  { code: "3_top", label: "3 ตัวบน" },
  { code: "3_tod", label: "3 ตัวโต๊ด" },
  { code: "run_top", label: "วิ่งบน" },
  { code: "run_down", label: "วิ่งล่าง" },
];

export default function AdminDrawsAndRulesPage() {
  const [draws, setDraws] = useState([
    {
      id: 101,
      marketName: "หวยฮานอยปกติ",
      drawName: "ฮานอยปกติ 11/12/2026",
      closeAt: "2026-12-11T18:10",
      status: "open",
    },
    {
      id: 102,
      marketName: "หวยรัฐบาลไทย",
      drawName: "รัฐบาลไทย 16/12/2026",
      closeAt: "2026-12-16T15:20",
      status: "open",
    },
  ]);

  const [selectedDrawId, setSelectedDrawId] = useState(101);

  const [newDraw, setNewDraw] = useState({
    marketId: 4,
    drawName: "",
    closeAt: "2026-12-11T18:10",
  });

  const [rulesByDraw, setRulesByDraw] = useState({
    101: [
      {
        id: 1,
        betTypeCode: "2_down",
        number: "89",
        ruleType: "half_pay",
        customPayout: 48,
        noDiscount: true,
        maxAmount: 5000,
      },
      {
        id: 2,
        betTypeCode: "2_top",
        number: "13",
        ruleType: "closed",
        customPayout: null,
        noDiscount: false,
        maxAmount: null,
      },
    ],
  });

  const [newRule, setNewRule] = useState({
    betTypeCode: "2_down",
    number: "",
    ruleType: "half_pay",
    customPayout: "47.5",
    noDiscount: true,
    maxAmount: "10000",
  });

  function handleCreateDraw(e) {
    e.preventDefault();
    const market = MARKET_OPTIONS.find((m) => m.id === Number(newDraw.marketId));
    const title = newDraw.drawName.trim() || `${market?.name || "งวดใหม่"} (${newDraw.closeAt.replace("T", " ")})`;
    const created = {
      id: Date.now(),
      marketName: market?.name || "ทั่วไป",
      drawName: title,
      closeAt: newDraw.closeAt,
      status: "open",
    };
    setDraws((prev) => [created, ...prev]);
    setSelectedDrawId(created.id);
    setNewDraw((prev) => ({ ...prev, drawName: "" }));
  }

  function toggleDrawStatus(drawId) {
    setDraws((prev) =>
      prev.map((d) => (d.id === drawId ? { ...d, status: d.status === "open" ? "closed" : "open" } : d))
    );
  }

  function handleAddRule(e) {
    e.preventDefault();
    const cleanNum = newRule.number.trim();
    if (!cleanNum) return;

    const createdRule = {
      id: Date.now(),
      betTypeCode: newRule.betTypeCode,
      number: cleanNum,
      ruleType: newRule.ruleType,
      customPayout: newRule.ruleType === "closed" ? null : Number(newRule.customPayout) || null,
      noDiscount: Boolean(newRule.noDiscount),
      maxAmount: newRule.maxAmount ? Number(newRule.maxAmount) : null,
    };

    setRulesByDraw((prev) => ({
      ...prev,
      [selectedDrawId]: [createdRule, ...(prev[selectedDrawId] || [])],
    }));

    setNewRule((prev) => ({ ...prev, number: "" }));
  }

  function deleteRule(ruleId) {
    setRulesByDraw((prev) => ({
      ...prev,
      [selectedDrawId]: (prev[selectedDrawId] || []).filter((r) => r.id !== ruleId),
    }));
  }

  const activeRules = rulesByDraw[selectedDrawId] || [];
  const activeDraw = draws.find((d) => d.id === selectedDrawId);

  return (
    <div className="min-h-screen bg-[#0E0F12] text-zinc-100 p-4 md:p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="border border-amber-500/25 bg-[#15171C] rounded-2xl p-5">
          <div className="text-xs font-semibold text-amber-300 mb-1">DRAW & RULE CONTROL</div>
          <h1 className="text-xl md:text-2xl font-bold text-white">จัดการรอบงวด เลขอั้น และเพดานยอดรับ</h1>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-4">
            <form onSubmit={handleCreateDraw} className="bg-[#15171C] border border-zinc-800 rounded-2xl p-4 space-y-3">
              <h2 className="text-sm font-bold text-amber-300">1. เปิดงวด / ตั้งเวลาปิดรับอัตโนมัติ</h2>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">หมวดหวย / รอบ</label>
                <select
                  value={newDraw.marketId}
                  onChange={(e) => {
                    const m = MARKET_OPTIONS.find((x) => x.id === Number(e.target.value));
                    const datePart = newDraw.closeAt.slice(0, 10);
                    setNewDraw({
                      ...newDraw,
                      marketId: Number(e.target.value),
                      closeAt: m ? `${datePart}T${m.defaultClose}` : newDraw.closeAt,
                    });
                  }}
                  className="w-full rounded-xl bg-[#0B0C0F] border border-zinc-700 px-3 py-2 text-xs text-white"
                >
                  {MARKET_OPTIONS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} (ปิดรับปกติ {m.defaultClose})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">ชื่องวด (ถ้าเว้นว่างจะตั้งให้อัตโนมัติ)</label>
                <input
                  type="text"
                  value={newDraw.drawName}
                  onChange={(e) => setNewDraw({ ...newDraw, drawName: e.target.value })}
                  placeholder="เช่น ฮานอยปกติ 11/12/2026"
                  className="w-full rounded-xl bg-[#0B0C0F] border border-zinc-700 px-3 py-2 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">เวลาปิดรับอัตโนมัติ</label>
                <input
                  type="datetime-local"
                  value={newDraw.closeAt}
                  onChange={(e) => setNewDraw({ ...newDraw, closeAt: e.target.value })}
                  className="w-full rounded-xl bg-[#0B0C0F] border border-zinc-700 px-3 py-2 text-xs text-amber-300 tabular-nums"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl text-xs font-bold bg-amber-400 text-zinc-950 hover:bg-amber-300 cursor-pointer"
              >
                เปิดงวดใหม่
              </button>
            </form>

            <div className="bg-[#15171C] border border-zinc-800 rounded-2xl p-4 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">รายการงวด ({draws.length})</h3>
              {draws.map((d) => {
                const isSelected = d.id === selectedDrawId;
                return (
                  <div
                    key={d.id}
                    onClick={() => setSelectedDrawId(d.id)}
                    className={`p-3 rounded-xl border cursor-pointer transition flex items-center justify-between gap-2 ${
                      isSelected ? "bg-[#1C1F27] border-amber-400/70" : "bg-[#0E0F12] border-zinc-800 hover:border-zinc-700"
                    }`}
                  >
                    <div>
                      <div className="text-xs font-bold text-white">{d.drawName}</div>
                      <div className="text-[11px] text-zinc-400 tabular-nums">ปิดรับ: {d.closeAt.replace("T", " ")}</div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleDrawStatus(d.id);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                        d.status === "open"
                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                          : "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                      }`}
                    >
                      {d.status === "open" ? "เปิดรับ" : "ปิดรับแล้ว"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-7 space-y-4">
            <form onSubmit={handleAddRule} className="bg-[#15171C] border border-zinc-800 rounded-2xl p-4 space-y-3">
              <h2 className="text-sm font-bold text-cyan-300">
                2. ตั้งเลขอั้น / จ่ายครึ่ง / เพดานยอด — {activeDraw?.drawName || "-"}
              </h2>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">ประเภทเลข</label>
                  <select
                    value={newRule.betTypeCode}
                    onChange={(e) => setNewRule({ ...newRule, betTypeCode: e.target.value })}
                    className="w-full rounded-xl bg-[#0B0C0F] border border-zinc-700 px-2.5 py-2 text-xs text-white"
                  >
                    {BET_TYPE_OPTIONS.map((b) => (
                      <option key={b.code} value={b.code}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">ตัวเลข</label>
                  <input
                    type="text"
                    maxLength={3}
                    value={newRule.number}
                    onChange={(e) => setNewRule({ ...newRule, number: e.target.value })}
                    placeholder="เช่น 89 หรือ 05"
                    className="w-full rounded-xl bg-[#0B0C0F] border border-zinc-700 px-3 py-2 font-mono text-xs text-amber-300"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">เงื่อนไข</label>
                  <select
                    value={newRule.ruleType}
                    onChange={(e) => setNewRule({ ...newRule, ruleType: e.target.value })}
                    className="w-full rounded-xl bg-[#0B0C0F] border border-zinc-700 px-2.5 py-2 text-xs text-white"
                  >
                    <option value="half_pay">จ่ายครึ่ง / ปรับเรท</option>
                    <option value="custom_rate">กำหนดเรทเอง</option>
                    <option value="closed">ปิดรับ (Closed)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">เรทจ่าย (บาทละ)</label>
                  <input
                    type="number"
                    step="0.1"
                    disabled={newRule.ruleType === "closed"}
                    value={newRule.customPayout}
                    onChange={(e) => setNewRule({ ...newRule, customPayout: e.target.value })}
                    className="w-full rounded-xl bg-[#0B0C0F] border border-zinc-700 px-3 py-2 text-xs text-cyan-300 disabled:opacity-40"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="flex items-center gap-2 text-zinc-300">
                    <span>เพดานยอดรับ (บาท):</span>
                    <input
                      type="number"
                      placeholder="ไม่จำกัด"
                      value={newRule.maxAmount}
                      onChange={(e) => setNewRule({ ...newRule, maxAmount: e.target.value })}
                      className="w-28 rounded-xl bg-[#0B0C0F] border border-zinc-700 px-2.5 py-1.5 text-white tabular-nums"
                    />
                  </label>

                  <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newRule.noDiscount}
                      onChange={(e) => setNewRule({ ...newRule, noDiscount: e.target.checked })}
                    />
                    <span>งดหักส่วนลดเมื่อติดอั้น</span>
                  </label>
                </div>

                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-400 text-zinc-950 hover:bg-cyan-300 cursor-pointer"
                >
                  เพิ่มกติกาเลข
                </button>
              </div>
            </form>

            <div className="bg-[#15171C] border border-zinc-800 rounded-2xl p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-3">
                รายการเลขอั้นและเพดานยอด ({activeRules.length} รายการ)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left tabular-nums">
                  <thead className="text-zinc-400 border-b border-zinc-800">
                    <tr>
                      <th className="py-2 pr-2">ประเภท</th>
                      <th className="py-2 px-2">เลข</th>
                      <th className="py-2 px-2">สถานะ/กฎ</th>
                      <th className="py-2 px-2 text-right">เรทพิเศษ</th>
                      <th className="py-2 px-2 text-right">เพดานยอด</th>
                      <th className="py-2 pl-2 text-right">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {activeRules.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2 pr-2 text-zinc-200">{r.betTypeCode}</td>
                        <td className="py-2 px-2 font-mono font-bold text-amber-300">{r.number}</td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              r.ruleType === "closed"
                                ? "bg-rose-500/20 text-rose-300"
                                : "bg-amber-500/20 text-amber-300"
                            }`}
                          >
                            {r.ruleType === "closed" ? "ปิดรับ" : `จ่ายพิเศษ${r.noDiscount ? " · งดลด%" : ""}`}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-right text-cyan-300">
                          {r.customPayout !== null ? `${r.customPayout}` : "-"}
                        </td>
                        <td className="py-2 px-2 text-right text-zinc-200">
                          {r.maxAmount !== null ? `${r.maxAmount.toLocaleString()} ฿` : "ไม่จำกัด"}
                        </td>
                        <td className="py-2 pl-2 text-right">
                          <button
                            type="button"
                            onClick={() => deleteRule(r.id)}
                            className="text-rose-400 hover:text-rose-300 font-semibold cursor-pointer"
                          >
                            ลบ
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
