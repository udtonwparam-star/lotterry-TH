const express = require("express");
const { parseSlipText, processSlipCalculation } = require("../engine/lotteryEngine");
const { signToken, requireAuth, requireRole, verifyPassword } = require("../engine/authAndRisk");

function createFullFeaturesRouter(pool) {
  const router = express.Router();

  router.post("/api/auth/login", async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ message: "กรุณากรอกชื่อผู้ใช้และรหัสผ่าน" });
    }

    const userRes = await pool.query(
      `SELECT id, username, password_hash, display_name, role, discount_percent, credit_limit, current_balance, is_active
       FROM users WHERE username = $1`,
      [String(username).trim()]
    );

    if (userRes.rowCount === 0 || !userRes.rows[0].is_active) {
      return res.status(401).json({ message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" });
    }

    const user = userRes.rows[0];
    const ok = await verifyPassword(password, user.password_hash);
    if (!ok) {
      return res.status(401).json({ message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" });
    }

    const token = signToken(user);
    return res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.display_name,
        role: user.role,
        discountPercent: Number(user.discount_percent),
        creditLimit: Number(user.credit_limit),
        currentBalance: Number(user.current_balance),
      },
    });
  });

  router.get("/api/draws/:id/risk", requireAuth, requireRole("admin"), async (req, res) => {
    const drawId = Number(req.params.id);

    const riskRes = await pool.query(
      `SELECT
         si.bet_type_code,
         si.number,
         COALESCE(SUM(si.amount), 0)::NUMERIC(12,2) AS total_bet_amount,
         COALESCE(SUM(si.amount * si.payout_rate), 0)::NUMERIC(12,2) AS potential_payout,
         nr.max_amount,
         nr.rule_type
       FROM slip_items si
       JOIN slips s ON s.id = si.slip_id
       LEFT JOIN number_rules nr
         ON nr.draw_id = si.draw_id
        AND nr.number = si.number
        AND (nr.bet_type_code = si.bet_type_code OR nr.bet_type_code = 'ALL')
       WHERE si.draw_id = $1 AND s.status = 'active'
       GROUP BY si.bet_type_code, si.number, nr.max_amount, nr.rule_type
       ORDER BY potential_payout DESC, total_bet_amount DESC
       LIMIT 50`,
      [drawId]
    );

    const overflowRes = await pool.query(
      `SELECT oi.*, u.display_name
       FROM overflow_items oi
       JOIN users u ON u.id = oi.user_id
       WHERE oi.draw_id = $1
       ORDER BY oi.created_at DESC`,
      [drawId]
    );

    return res.json({
      highRiskNumbers: riskRes.rows,
      overflowItems: overflowRes.rows,
    });
  });

  router.post("/api/draws/:id/fetch-result", requireAuth, requireRole("admin"), async (req, res) => {
    const drawId = Number(req.params.id);
    const resultApiUrl = process.env.LOTTERY_RESULT_API_URL;

    if (!resultApiUrl) {
      return res.status(200).json({
        autoFetched: false,
        message: "ยังไม่ได้ตั้งค่า LOTTERY_RESULT_API_URL ในไฟล์ .env สามารถกรอกผลรางวัลและกดตรวจผลได้โดยตรง",
        suggestedResult: {
          result3Top: "",
          result2Down: "",
          result3Front: "",
          result3Back: "",
        },
      });
    }

    try {
      const apiRes = await fetch(`${resultApiUrl}?drawId=${drawId}`);
      const payload = await apiRes.json();
      return res.json({ autoFetched: true, drawId, result: payload });
    } catch {
      return res.status(502).json({ message: "ไม่สามารถดึงผลรางวัลจากแหล่งข้อมูลภายนอกได้" });
    }
  });

  router.post("/api/ledger/settle-payment", requireAuth, requireRole("admin"), async (req, res) => {
    const { userId, drawId = null, paidAmount, note = "โอนเคลียร์ยอด" } = req.body;
    const amt = Number(paidAmount);
    if (!userId || !amt || amt <= 0) {
      return res.status(400).json({ message: "กรุณาระบุ userId และยอดเงินที่โอนเคลียร์ให้ถูกต้อง" });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const delta = -Math.abs(amt);
      const txRes = await client.query(
        `INSERT INTO ledger_transactions (user_id, draw_id, tx_type, amount, note)
         VALUES ($1, $2, 'settlement_pay', $3, $4)
         RETURNING *`,
        [Number(userId), drawId ? Number(drawId) : null, delta, note]
      );

      const userRes = await client.query(
        `UPDATE users
         SET current_balance = current_balance + $1
         WHERE id = $2
         RETURNING id, display_name, credit_limit, current_balance`,
        [delta, Number(userId)]
      );

      await client.query("COMMIT");
      return res.status(201).json({ transaction: txRes.rows[0], user: userRes.rows[0] });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("settle-payment error:", err);
      return res.status(500).json({ message: "บันทึกการเคลียร์ยอดไม่สำเร็จ" });
    } finally {
      client.release();
    }
  });

  router.get("/api/ledger/:userId", requireAuth, async (req, res) => {
    const targetUserId = Number(req.params.userId);
    if (req.user.role !== "admin" && req.user.userId !== targetUserId) {
      return res.status(403).json({ message: "ไม่มีสิทธิ์ดูบัญชีเคลียร์ยอดของผู้อื่น" });
    }

    const userRes = await pool.query(
      `SELECT id, display_name, discount_percent, credit_limit, current_balance
       FROM users WHERE id = $1`,
      [targetUserId]
    );
    if (userRes.rowCount === 0) {
      return res.status(404).json({ message: "ไม่พบผู้ใช้งาน" });
    }

    const txRes = await pool.query(
      `SELECT lt.*, d.draw_name
       FROM ledger_transactions lt
       LEFT JOIN draws d ON d.id = lt.draw_id
       WHERE lt.user_id = $1
       ORDER BY lt.created_at DESC
       LIMIT 100`,
      [targetUserId]
    );

    return res.json({ user: userRes.rows[0], transactions: txRes.rows });
  });

  async function handleIncomingChatMessage({ platform, chatId, text, activeDrawId }) {
    const cleanText = String(text || "").trim();
    if (!cleanText) return "ส่งข้อความตัวเลขโพย หรือพิมพ์ 'ยอด' / 'ยกเลิก' ได้เลยครับ";

    const bindRes = await pool.query(
      `SELECT cb.user_id, u.display_name, u.discount_percent, u.credit_limit, u.current_balance
       FROM chat_bindings cb
       JOIN users u ON u.id = cb.user_id
       WHERE cb.platform = $1 AND cb.chat_id = $2 AND cb.is_active = TRUE AND u.is_active = TRUE`,
      [platform, String(chatId)]
    );

    if (bindRes.rowCount === 0) {
      return `บัญชีแชทนี้ยังไม่ได้ผูกกับระบบ (Platform: ${platform}, Chat ID: ${chatId}) กรุณาติดต่อผู้ดูแลครับ`;
    }

    const user = bindRes.rows[0];

    if (cleanText === "ยอด" || cleanText === "/ยอด") {
      const sumRes = await pool.query(
        `SELECT COUNT(*)::INT AS cnt, COALESCE(SUM(net_amount), 0)::NUMERIC(12,2) AS net_sum
         FROM slips WHERE draw_id = $1 AND user_id = $2 AND status = 'active'`,
        [activeDrawId, user.user_id]
      );
      const s = sumRes.rows[0];
      return [
        `📊 สรุปยอดของคุณ (${user.display_name})`,
        `• จำนวนบิลที่ใช้งาน: ${s.cnt} บิล`,
        `• ยอดสุทธิในงวดนี้: ${Number(s.net_sum).toLocaleString()} บาท`,
        `• ยอดบัญชีคงค้างรวม: ${Number(user.current_balance).toLocaleString()} บาท`,
      ].join("\n");
    }

    if (cleanText === "ยกเลิก" || cleanText === "/ยกเลิก") {
      const lastSlipRes = await pool.query(
        `SELECT s.id, s.slip_no, s.net_amount, d.status AS draw_status
         FROM slips s JOIN draws d ON d.id = s.draw_id
         WHERE s.draw_id = $1 AND s.user_id = $2 AND s.status = 'active'
         ORDER BY s.id DESC LIMIT 1`,
        [activeDrawId, user.user_id]
      );
      if (lastSlipRes.rowCount === 0) {
        return "ไม่พบบิลที่สามารถยกเลิกได้ในงวดนี้ครับ";
      }
      const lastSlip = lastSlipRes.rows[0];
      if (lastSlip.draw_status === "settled") {
        return "งวดนี้ตรวจผลแล้ว ไม่สามารถยกเลิกบิลได้ครับ";
      }

      await pool.query(`UPDATE slips SET status = 'cancelled' WHERE id = $1`, [lastSlip.id]);
      return `✅ ยกเลิกบิลล่าสุด ${lastSlip.slip_no} (ยอดสุทธิ ${Number(lastSlip.net_amount).toLocaleString()} บาท) เรียบร้อยแล้ว`;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const drawRes = await client.query(
        `SELECT id, draw_name, status, close_at FROM draws WHERE id = $1 FOR UPDATE`,
        [activeDrawId]
      );
      if (drawRes.rowCount === 0 || drawRes.rows[0].status !== "open" || new Date() >= new Date(drawRes.rows[0].close_at)) {
        await client.query("ROLLBACK");
        return "⛔ งวดนี้ปิดรับคีย์แล้วครับ";
      }

      const rulesRes = await client.query(
        `SELECT bet_type_code, number, rule_type, custom_payout, no_discount, max_amount
         FROM number_rules WHERE draw_id = $1`,
        [activeDrawId]
      );
      const totalsRes = await client.query(
        `SELECT si.bet_type_code, si.number, COALESCE(SUM(si.amount), 0) AS total_amount
         FROM slip_items si JOIN slips s ON s.id = si.slip_id
         WHERE si.draw_id = $1 AND s.status = 'active'
         GROUP BY si.bet_type_code, si.number`,
        [activeDrawId]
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

      const existingTotals = {};
      for (const t of totalsRes.rows) {
        existingTotals[`${t.bet_type_code}:${t.number}`] = Number(t.total_amount);
      }

      const parsed = parseSlipText(cleanText);
      const adjustedItems = [];
      const overflowToSave = [];
      const closedNotes = [];

      for (const item of parsed.items) {
        const rule = numberRules[`${item.betType}:${item.number}`] || numberRules[`ALL:${item.number}`];
        if (rule?.ruleType === "closed") {
          closedNotes.push(`${item.number} ปิดรับ`);
          continue;
        }

        const key = `${item.betType}:${item.number}`;
        const acc = existingTotals[key] || 0;
        if (rule?.maxAmount != null) {
          const remaining = Math.max(0, Number(rule.maxAmount) - acc);
          if (item.amount > remaining) {
            if (remaining > 0) {
              adjustedItems.push({ ...item, amount: remaining });
            }
            const excess = Number((item.amount - remaining).toFixed(2));
            if (excess > 0) {
              overflowToSave.push({ ...item, overflowAmount: excess });
            }
            existingTotals[key] = acc + remaining;
            continue;
          }
        }

        existingTotals[key] = acc + item.amount;
        adjustedItems.push(item);
      }

      const calc = processSlipCalculation(adjustedItems, {
        userDiscountPercent: Number(user.discount_percent),
        numberRules,
        existingTotals: {},
      });

      if (calc.acceptedItems.length === 0) {
        await client.query("ROLLBACK");
        return `⚠️ ไม่มีรายการที่รับเข้าได้ (${closedNotes.join(", ") || "ตรวจสอบรูปแบบข้อความ"})`;
      }

      if (Number(user.current_balance) + calc.netAmount > Number(user.credit_limit)) {
        await client.query("ROLLBACK");
        return `⛔ ยอดสุทธิ ${calc.netAmount.toLocaleString()} บาท เกินวงเงินเครดิตคงเหลือครับ`;
      }

      const slipNo = `BOT-${Date.now().toString().slice(-7)}`;
      const slipIns = await client.query(
        `INSERT INTO slips (slip_no, draw_id, user_id, raw_text, total_amount, total_discount, net_amount, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'active') RETURNING id, slip_no`,
        [slipNo, activeDrawId, user.user_id, cleanText, calc.totalAmount, calc.totalDiscount, calc.netAmount]
      );
      const slipId = slipIns.rows[0].id;

      for (const it of calc.acceptedItems) {
        await client.query(
          `INSERT INTO slip_items (slip_id, draw_id, bet_type_code, number, amount, discount_percent, discount_amount, net_amount, payout_rate, is_blocked_rate)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [slipId, activeDrawId, it.betType, it.number, it.amount, it.discountPercent, it.discountAmount, it.netAmount, it.payoutRate, it.isBlockedRate]
        );
      }

      for (const ov of overflowToSave) {
        await client.query(
          `INSERT INTO overflow_items (draw_id, user_id, bet_type_code, number, overflow_amount)
           VALUES ($1, $2, $3, $4, $5)`,
          [activeDrawId, user.user_id, ov.betType, ov.number, ov.overflowAmount]
        );
      }

      await client.query(
        `INSERT INTO ledger_transactions (user_id, draw_id, tx_type, amount, note)
         VALUES ($1, $2, 'bet_net', $3, $4)`,
        [user.user_id, activeDrawId, calc.netAmount, `บิล ${slipNo}`]
      );
      await client.query(
        `UPDATE users SET current_balance = current_balance + $1 WHERE id = $2`,
        [calc.netAmount, user.user_id]
      );

      await client.query("COMMIT");

      const lines = [
        `🧾 รับบิลสำเร็จ: ${slipNo} (${drawRes.rows[0].draw_name})`,
        `• ยอดตั้งต้น: ${calc.totalAmount.toLocaleString()} ฿`,
        `• ส่วนลด: -${calc.totalDiscount.toLocaleString()} ฿`,
        `• ยอดสุทธิ: ${calc.netAmount.toLocaleString()} ฿`,
      ];
      if (overflowToSave.length > 0) {
        lines.push(
          `• ตีออก/เกินเพดาน: ${overflowToSave.map((o) => `${o.number}=${o.overflowAmount}`).join(", ")}`
        );
      }
      if (closedNotes.length > 0) {
        lines.push(`• ปิดรับ: ${closedNotes.join(", ")}`);
      }
      return lines.join("\n");
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("Chat message processing error:", err);
      return "❌ ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง";
    } finally {
      client.release();
    }
  }

  router.post("/api/webhooks/telegram", async (req, res) => {
    const msg = req.body?.message;
    const chatId = msg?.chat?.id;
    const text = msg?.text;
    const activeDrawId = Number(req.body?.activeDrawId || process.env.DEFAULT_ACTIVE_DRAW_ID || 1);

    if (!chatId || !text) return res.sendStatus(200);

    const replyText = await handleIncomingChatMessage({
      platform: "telegram",
      chatId,
      text,
      activeDrawId,
    });

    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    if (botToken) {
      await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text: replyText }),
      }).catch(() => {});
    }

    return res.json({ ok: true, replyText });
  });

  router.post("/api/webhooks/line", async (req, res) => {
    const events = req.body?.events || [];
    const activeDrawId = Number(process.env.DEFAULT_ACTIVE_DRAW_ID || 1);
    const channelToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;

    for (const ev of events) {
      if (ev.type === "message" && ev.message?.type === "text") {
        const chatId = ev.source?.userId || ev.source?.groupId || ev.source?.roomId;
        const replyText = await handleIncomingChatMessage({
          platform: "line",
          chatId,
          text: ev.message.text,
          activeDrawId,
        });

        if (channelToken && ev.replyToken) {
          await fetch("https://api.line.me/v2/bot/message/reply", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${channelToken}`,
            },
            body: JSON.stringify({
              replyToken: ev.replyToken,
              messages: [{ type: "text", text: replyText }],
            }),
          }).catch(() => {});
        }
      }
    }

    return res.json({ ok: true });
  });

  return router;
}

module.exports = { createFullFeaturesRouter };
