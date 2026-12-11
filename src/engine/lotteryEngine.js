function getPermutations(numStr) {
  const chars = numStr.split("");
  const results = new Set();

  function permute(arr, current = "") {
    if (arr.length === 0) {
      results.add(current);
      return;
    }
    for (let i = 0; i < arr.length; i++) {
      const nextArr = arr.slice(0, i).concat(arr.slice(i + 1));
      permute(nextArr, current + arr[i]);
    }
  }

  permute(chars);
  return Array.from(results);
}

function parseSlipText(rawText) {
  const lines = rawText.split(/\r?\n/);
  const items = [];
  const errors = [];

  lines.forEach((rawLine, idx) => {
    const lineNo = idx + 1;
    const line = rawLine.trim().replace(/\s+/g, " ");
    if (!line) return;

    const reverseMatch = line.match(
      /^(?:กลับ\s+)?(\d{2,3})\s*(?:กลับ)?\s*(บน|ล่าง|เต็ง)?\s*[xX*]?\s*(\d+(?:\.\d+)?)$/
    );
    if (reverseMatch && line.includes("กลับ")) {
      const [, num, label, amtStr] = reverseMatch;
      const amount = Number(amtStr);
      const perms = getPermutations(num);
      const betType =
        label === "ล่าง"
          ? num.length === 3
            ? "3_back"
            : "2_down"
          : num.length === 3
            ? "3_top"
            : "2_top";

      perms.forEach((pNum) => {
        items.push({ betType, number: pNum, amount, lineNo, rawLine: line });
      });
      return;
    }

    const slashMatch = line.match(
      /^(\d{2,3})\s*[xX*]?\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/
    );
    if (slashMatch) {
      const [, num, firstAmt, secondAmt] = slashMatch;
      if (num.length === 3) {
        if (Number(firstAmt) > 0) {
          items.push({ betType: "3_top", number: num, amount: Number(firstAmt), lineNo, rawLine: line });
        }
        if (Number(secondAmt) > 0) {
          items.push({ betType: "3_tod", number: num, amount: Number(secondAmt), lineNo, rawLine: line });
        }
      } else if (num.length === 2) {
        if (Number(firstAmt) > 0) {
          items.push({ betType: "2_top", number: num, amount: Number(firstAmt), lineNo, rawLine: line });
        }
        if (Number(secondAmt) > 0) {
          items.push({ betType: "2_down", number: num, amount: Number(secondAmt), lineNo, rawLine: line });
        }
      }
      return;
    }

    const explicitMatch = line.match(
      /^(?:วิ่ง)?(\d{1,3})\s*(บน|ล่าง|โต๊ด|เต็ง|วิ่งบน|วิ่งล่าง)\s*[xX*]?\s*(\d+(?:\.\d+)?)$|^วิ่ง(บน|ล่าง)\s*(\d)\s*[xX*]?\s*(\d+(?:\.\d+)?)$/
    );
    if (explicitMatch) {
      const num = explicitMatch[1] || explicitMatch[5];
      const label = explicitMatch[2] || (explicitMatch[4] ? `วิ่ง${explicitMatch[4]}` : "");
      const amount = Number(explicitMatch[3] || explicitMatch[6]);

      let betType = null;
      if (label === "วิ่งบน" || (num.length === 1 && label === "บน")) {
        betType = "run_top";
      } else if (label === "วิ่งล่าง" || (num.length === 1 && label === "ล่าง")) {
        betType = "run_down";
      } else if (label === "โต๊ด") {
        betType = "3_tod";
      } else if (label === "เต็ง" || label === "บน") {
        betType = num.length === 3 ? "3_top" : "2_top";
      } else if (label === "ล่าง") {
        betType = "2_down";
      }

      if (!betType) {
        errors.push({ lineNo, line, reason: `ประเภท "${label}" ไม่ตรงกับจำนวนหลักของเลข ${num}` });
        return;
      }

      items.push({ betType, number: num, amount, lineNo, rawLine: line });
      return;
    }

    errors.push({ lineNo, line, reason: "รูปแบบการคีย์ไม่ถูกต้อง" });
  });

  return { items, errors };
}

function processSlipCalculation(items, options) {
  const {
    userDiscountPercent = 0,
    baseRates = {
      "3_top": 900,
      "3_tod": 150,
      "3_front": 450,
      "3_back": 450,
      "2_top": 95,
      "2_down": 95,
      "run_top": 3.2,
      "run_down": 4.2,
    },
    allowDiscountMap = {
      "3_top": true,
      "3_tod": true,
      "3_front": true,
      "3_back": true,
      "2_top": true,
      "2_down": true,
      "run_top": true,
      "run_down": true,
    },
    numberRules = {},
    existingTotals = {},
  } = options;

  const acceptedItems = [];
  const rejectedItems = [];

  let totalAmount = 0;
  let totalDiscount = 0;
  let netAmount = 0;

  for (const item of items) {
    const rule = numberRules[`${item.betType}:${item.number}`] || numberRules[`ALL:${item.number}`];

    if (rule?.ruleType === "closed") {
      rejectedItems.push({ ...item, reason: `เลข ${item.number} ปิดรับแล้ว` });
      continue;
    }

    const currentKey = `${item.betType}:${item.number}`;
    const currentAccumulated = existingTotals[currentKey] || 0;
    if (rule?.maxAmount != null && currentAccumulated + item.amount > Number(rule.maxAmount)) {
      rejectedItems.push({
        ...item,
        reason: `เลข ${item.number} เกินเพดานยอดรับ (คงเหลือ ${Math.max(0, Number(rule.maxAmount) - currentAccumulated)} บาท)`,
      });
      continue;
    }

    existingTotals[currentKey] = currentAccumulated + item.amount;

    const hasCustomRate =
      rule && (rule.ruleType === "half_pay" || rule.ruleType === "custom_rate") && rule.customPayout != null;
    const payoutRate = hasCustomRate ? Number(rule.customPayout) : Number(baseRates[item.betType] ?? 0);

    const canDiscount = allowDiscountMap[item.betType] !== false && !(hasCustomRate && rule.noDiscount);
    const appliedDiscountPercent = canDiscount ? Number(userDiscountPercent) : 0;

    const discountAmount = Number(((item.amount * appliedDiscountPercent) / 100).toFixed(2));
    const itemNetAmount = Number((item.amount - discountAmount).toFixed(2));

    totalAmount = Number((totalAmount + item.amount).toFixed(2));
    totalDiscount = Number((totalDiscount + discountAmount).toFixed(2));
    netAmount = Number((netAmount + itemNetAmount).toFixed(2));

    acceptedItems.push({
      ...item,
      payoutRate,
      isBlockedRate: Boolean(hasCustomRate),
      discountPercent: appliedDiscountPercent,
      discountAmount,
      netAmount: itemNetAmount,
    });
  }

  return {
    totalAmount,
    totalDiscount,
    netAmount,
    acceptedItems,
    rejectedItems,
  };
}

function checkWinningItem(item, drawResult) {
  const r3Top = drawResult.result3Top || "";
  const r2Down = drawResult.result2Down || "";
  const r2Top = r3Top.length === 3 ? r3Top.slice(-2) : "";
  const r3Front = drawResult.result3Front || [];
  const r3Back = drawResult.result3Back || [];

  const sortedTop = r3Top.length === 3 ? r3Top.split("").sort().join("") : "";
  const sortedItem = item.number.split("").sort().join("");

  let isWin = false;

  switch (item.betType) {
    case "3_top":
      isWin = Boolean(r3Top && item.number === r3Top);
      break;
    case "3_tod":
      isWin = Boolean(r3Top && item.number !== r3Top && sortedItem === sortedTop);
      break;
    case "3_front":
      isWin = r3Front.includes(item.number);
      break;
    case "3_back":
      isWin = r3Back.includes(item.number);
      break;
    case "2_top":
      isWin = Boolean(r2Top && item.number === r2Top);
      break;
    case "2_down":
      isWin = Boolean(r2Down && item.number === r2Down);
      break;
    case "run_top":
      isWin = Boolean(r3Top && r3Top.includes(item.number));
      break;
    case "run_down":
      isWin = Boolean(r2Down && r2Down.includes(item.number));
      break;
    default:
      isWin = false;
  }

  const winAmount = isWin ? Number((Number(item.amount) * Number(item.payoutRate)).toFixed(2)) : 0;
  return { isWin, winAmount };
}

module.exports = {
  getPermutations,
  parseSlipText,
  processSlipCalculation,
  checkWinningItem,
};
