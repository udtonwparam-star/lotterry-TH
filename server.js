require("dotenv").config();
const express = require("express");
const { Pool } = require("pg");
const { parseSlipText, processSlipCalculation, checkWinningItem } = require("./src/engine/lotteryEngine");
const { createFullFeaturesRouter } = require("./src/routes/fullFeaturesRoutes");

const app = express();
app.use(express.json());

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

async function loadDrawRulesAndTotals(client, drawId) {
  const rulesRes = await client.query(
    `SELECT bet_type_code, number, rule_type, custom_payout, no_discount, max_amount
     FROM number_rules WHERE draw_id = $1`,
    [drawId]
  );

  const numberRules = {};
  for (const r of rulesRes.rows) {
    numberRules[`${r.bet_type_code}:${r.number}`] = {
      ruleType: r.rule_type,
      customPayout: r.custom_payout !== null ? Number(r.custom_payout) : null,
      noDiscount: Boolean(r.no_discount),
      maxAmount: r.max_amount !== null ? Number(r.max_amount) : null,
    };
  }

  const totalsRes = await client.query(
    `SELECT si.bet_type_code, si.number, COALESCE(SUM(si.amount), 0) AS total_amount
     FROM slip_items si JOIN slips s ON s.id = si.slip_id
     WHERE si.draw_id = $1 AND s.status = 'active'
     GROUP BY si.bet_type_code, si.number`,
    [drawId]
  );

  const existingTotals = {};
  for (const t of totalsRes.rows) {
    existingTotals[`${t.bet_type_code}:${t.number}`] = Number(t.total_amount);
  }

  return { numberRules, existingTotals };
}


app.post("/api/slips", async (req, res) => {
  const { drawId, userId, rawText, customerNote = null } = req.body;

  if (!drawId || !userId || !rawText || !String(rawText).trim()) {
    return res.status(400).json({ message: "ข้อมูลไม่ครบถ้วน (ต้องระบุ drawId, userId, rawText)" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const drawRes = await client.query(
      `SELECT id, status, close_at FROM draws WHERE id = $1 FOR UPDATE`,
      [drawId]
    );
    if (drawRes.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "ไม่พบงวดที่ระบุ" });
    }

    const draw = drawRes.rows[0];
    if (draw.status === "open" && new Date() >= new Date(draw.close_at)) {
      await client.query(`UPDATE draws SET status = 'closed' WHERE id = $1`, [drawId]);
      draw.status = "closed";
    }

    if (draw.status !== "open") {
      await client.query("ROLLBACK");
      return res.status(400).json({ message: `งวดนี้อยู่ในสถานะ "${draw.status}" ไม่สามารถรับคีย์เพิ่มได้` });
    }

    const userRes = await client.query(
      `SELECT id, discount_percent, is_active FROM users WHERE id = $1`,
      [userId]
    );
    if (userRes.rowCount === 0 || !userRes.rows[0].is_active) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "ไม่พบผู้ใช้งานหรือบัญชีถูกปิดใช้งาน" });
    }
    const userDiscountPercent = Number(userRes.rows[0].discount_percent);

    const betTypesRes = await client.query(`SELECT code, default_payout, allow_discount FROM bet_types`);
    const baseRates = {};
    const allowDiscountMap = {};
    for (const bt of betTypesRes.rows) {
      baseRates[bt.code] = Number(bt.default_payout);
      allowDiscountMap[bt.code] = Boolean(bt.allow_discount);
    }

    const parsed = parseSlipText(rawText);
    const { numberRules, existingTotals } = await loadDrawRulesAndTotals(client, drawId);

    const calc = processSlipCalculation(parsed.items, {
      userDiscountPercent,
      baseRates,
      allowDiscountMap,
      numberRules,
      existingTotals,
    });

    if (calc.acceptedItems.length === 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        message: "ไม่มีรายการที่ผ่านเงื่อนไขสำหรับบันทึก",
        syntaxErrors: parsed.errors,
        rejectedItems: calc.rejectedItems,
      });
    }

    const slipNo = `SLIP-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;
    const slipInsert = await client.query(
      `INSERT INTO slips (
         slip_no, draw_id, user_id, customer_note, raw_text,
         total_amount, total_discount, net_amount, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active')
       RETURNING *`,
      [slipNo, drawId, userId, customerNote, rawText, calc.totalAmount, calc.totalDiscount, calc.netAmount]
    );
    const slip = slipInsert.rows[0];

    const insertedItems = [];
    for (const item of calc.acceptedItems) {
      const itemRes = await client.query(
        `INSERT INTO slip_items (
           slip_id, draw_id, bet_type_code, number, amount,
           discount_percent, discount_amount, net_amount, payout_rate, is_blocked_rate
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          slip.id,
          drawId,
          item.betType,
          item.number,
          item.amount,
          item.discountPercent,
          item.discountAmount,
          item.netAmount,
          item.payoutRate,
          item.isBlockedRate,
        ]
      );
      insertedItems.push(itemRes.rows[0]);
    }

    await client.query("COMMIT");

    return res.status(201).json({
      slip,
      items: insertedItems,
      syntaxErrors: parsed.errors,
      rejectedItems: calc.rejectedItems,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("POST /api/slips error:", err);
    return res.status(500).json({ message: "เกิดข้อผิดพลาดระหว่างบันทึกบิล" });
  } finally {
    client.release();
  }
});

app.patch("/api/slips/:id/cancel", async (req, res) => {
  const slipId = Number(req.params.id);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const slipRes = await client.query(
      `SELECT s.id, s.slip_no, s.draw_id, s.status, d.status AS draw_status
       FROM slips s JOIN draws d ON d.id = s.draw_id
       WHERE s.id = $1 FOR UPDATE`,
      [slipId]
    );

    if (slipRes.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "ไม่พบบิลที่ต้องการยกเลิก" });
    }

    const slip = slipRes.rows[0];
    if (slip.status === "cancelled") {
      await client.query("ROLLBACK");
      return res.status(400).json({ message: "บิลนี้ถูกยกเลิกไปแล้ว" });
    }

    if (slip.draw_status === "settled") {
      await client.query("ROLLBACK");
      return res.status(400).json({ message: "งวดนี้ตรวจผลรางวัลเรียบร้อยแล้ว ไม่สามารถยกเลิกบิลได้" });
    }

    const updated = await client.query(
      `UPDATE slips SET status = 'cancelled' WHERE id = $1 RETURNING *`,
      [slipId]
    );

    await client.query("COMMIT");

    return res.json({ message: `ยกเลิกบิล ${slip.slip_no} สำเร็จแล้ว`, slip: updated.rows[0] });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("PATCH /api/slips/:id/cancel error:", err);
    return res.status(500).json({ message: "เกิดข้อผิดพลาดระหว่างยกเลิกบิล" });
  } finally {
    client.release();
  }
});

app.post("/api/draws/:id/settle", async (req, res) => {
  const drawId = Number(req.params.id);
  const { result3Top, result2Down, result3Front = [], result3Back = [] } = req.body;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const drawCheck = await client.query(`SELECT id FROM draws WHERE id = $1 FOR UPDATE`, [drawId]);
    if (drawCheck.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "ไม่พบงวดที่ต้องการตรวจผล" });
    }

    const frontList = Array.isArray(result3Front)
      ? result3Front.map((s) => String(s).trim()).filter(Boolean)
      : String(result3Front || "").split(",").map((s) => s.trim()).filter(Boolean);

    const backList = Array.isArray(result3Back)
      ? result3Back.map((s) => String(s).trim()).filter(Boolean)
      : String(result3Back || "").split(",").map((s) => s.trim()).filter(Boolean);

    await client.query(
      `UPDATE draws
       SET result_3_top = $1,
           result_2_down = $2,
           result_3_front = $3,
           result_3_back = $4,
           status = 'settled',
           settled_at = NOW()
       WHERE id = $5`,
      [
        result3Top ? String(result3Top).trim() : null,
        result2Down ? String(result2Down).trim() : null,
        frontList.join(","),
        backList.join(","),
        drawId,
      ]
    );

    const itemsRes = await client.query(
      `SELECT si.id, si.slip_id, si.bet_type_code, si.number, si.amount, si.payout_rate
       FROM slip_items si JOIN slips s ON s.id = si.slip_id
       WHERE si.draw_id = $1 AND s.status = 'active'`,
      [drawId]
    );

    const slipWinTotals = {};
    let drawTotalWin = 0;

    for (const row of itemsRes.rows) {
      const checked = checkWinningItem(
        {
          betType: row.bet_type_code,
          number: row.number,
          amount: Number(row.amount),
          payoutRate: Number(row.payout_rate),
        },
        {
          result3Top: result3Top ? String(result3Top).trim() : "",
          result2Down: result2Down ? String(result2Down).trim() : "",
          result3Front: frontList,
          result3Back: backList,
        }
      );

      await client.query(
        `UPDATE slip_items SET is_win = $1, win_amount = $2 WHERE id = $3`,
        [checked.isWin, checked.winAmount, row.id]
      );

      slipWinTotals[row.slip_id] = Number(((slipWinTotals[row.slip_id] || 0) + checked.winAmount).toFixed(2));
      drawTotalWin = Number((drawTotalWin + checked.winAmount).toFixed(2));
    }

    const slipsRes = await client.query(`SELECT id FROM slips WHERE draw_id = $1 AND status = 'active'`, [drawId]);
    for (const s of slipsRes.rows) {
      await client.query(`UPDATE slips SET total_win = $1 WHERE id = $2`, [slipWinTotals[s.id] || 0, s.id]);
    }

    await client.query("COMMIT");

    return res.json({
      drawId,
      status: "settled",
      totalItemsChecked: itemsRes.rowCount,
      drawTotalWin,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("POST /api/draws/:id/settle error:", err);
    return res.status(500).json({ message: "เกิดข้อผิดพลาดระหว่างตรวจผลรางวัล" });
  } finally {
    client.release();
  }
});

app.get("/api/draws/:id/summary", async (req, res) => {
  const drawId = Number(req.params.id);

  try {
    const drawRes = await pool.query(
      `SELECT d.*, m.name AS market_name, m.category
       FROM draws d JOIN lottery_markets m ON m.id = d.market_id
       WHERE d.id = $1`,
      [drawId]
    );

    if (drawRes.rowCount === 0) {
      return res.status(404).json({ message: "ไม่พบข้อมูลงวด" });
    }

    const byUserRes = await pool.query(
      `SELECT
         u.id AS user_id,
         u.display_name,
         u.discount_percent,
         COUNT(s.id)::INT AS slip_count,
         COALESCE(SUM(s.total_amount), 0)::NUMERIC(12,2) AS gross_amount,
         COALESCE(SUM(s.total_discount), 0)::NUMERIC(12,2) AS discount_amount,
         COALESCE(SUM(s.net_amount), 0)::NUMERIC(12,2) AS net_amount,
         COALESCE(SUM(s.total_win), 0)::NUMERIC(12,2) AS win_amount,
         (COALESCE(SUM(s.net_amount), 0) - COALESCE(SUM(s.total_win), 0))::NUMERIC(12,2) AS net_profit_loss
       FROM slips s JOIN users u ON u.id = s.user_id
       WHERE s.draw_id = $1 AND s.status = 'active'
       GROUP BY u.id, u.display_name, u.discount_percent
       ORDER BY net_amount DESC`,
      [drawId]
    );

    const byBetTypeRes = await pool.query(
      `SELECT
         bt.code AS bet_type_code,
         bt.name AS bet_type_name,
         COUNT(si.id)::INT AS item_count,
         COALESCE(SUM(si.amount), 0)::NUMERIC(12,2) AS amount,
         COALESCE(SUM(si.net_amount), 0)::NUMERIC(12,2) AS net_amount,
         COALESCE(SUM(si.win_amount), 0)::NUMERIC(12,2) AS win_amount
       FROM slip_items si
       JOIN slips s ON s.id = si.slip_id
       JOIN bet_types bt ON bt.code = si.bet_type_code
       WHERE si.draw_id = $1 AND s.status = 'active'
       GROUP BY bt.code, bt.name, bt.id
       ORDER BY bt.id ASC`,
      [drawId]
    );

    const slipsRes = await pool.query(
      `SELECT s.*, u.display_name
       FROM slips s JOIN users u ON u.id = s.user_id
       WHERE s.draw_id = $1
       ORDER BY s.created_at DESC
       LIMIT 100`,
      [drawId]
    );

    const totals = byUserRes.rows.reduce(
      (acc, row) => {
        acc.slipCount += Number(row.slip_count);
        acc.grossAmount = Number((acc.grossAmount + Number(row.gross_amount)).toFixed(2));
        acc.discountAmount = Number((acc.discountAmount + Number(row.discount_amount)).toFixed(2));
        acc.netAmount = Number((acc.netAmount + Number(row.net_amount)).toFixed(2));
        acc.winAmount = Number((acc.winAmount + Number(row.win_amount)).toFixed(2));
        acc.netProfitLoss = Number((acc.netProfitLoss + Number(row.net_profit_loss)).toFixed(2));
        return acc;
      },
      { slipCount: 0, grossAmount: 0, discountAmount: 0, netAmount: 0, winAmount: 0, netProfitLoss: 0 }
    );

    return res.json({
      draw: drawRes.rows[0],
      totals,
      byUser: byUserRes.rows,
      byBetType: byBetTypeRes.rows,
      slips: slipsRes.rows,
    });
  } catch (err) {
    console.error("GET /api/draws/:id/summary error:", err);
    return res.status(500).json({ message: "เกิดข้อผิดพลาดระหว่างดึงข้อมูลสรุปงวด" });
  }
});

app.use(createFullFeaturesRouter(pool));

setInterval(async () => {
  try {
    await pool.query(`UPDATE draws SET status = 'closed' WHERE status = 'open' AND close_at <= NOW()`);
  } catch (err) {
    console.error("Auto-close draw error:", err);
  }
}, 30000);

const path = require("path");

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Lottery API running on port ${PORT}`));
