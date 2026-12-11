# lottery-system

โฟลเดอร์โปรเจกต์รวมทุกไฟล์ที่สร้างไว้สำหรับระบบคีย์โพย สรุปยอด ตรวจผลรางวัล จัดการงวด/เลขอั้น บัญชีเคลียร์ยอด และ Webhook บอทแชท (Telegram / LINE OA)

## โครงสร้างโฟลเดอร์

```text
lottery-system/
├── .env.example
├── package.json
├── server.js
├── README.md
├── db/
│   ├── schema.sql
│   └── upgrade_full.sql
└── src/
    ├── engine/
    │   ├── lotteryEngine.js
    │   └── authAndRisk.js
    ├── routes/
    │   └── fullFeaturesRoutes.js
    └── ui/
        ├── ConnectedKeyInApp.jsx
        ├── AdminDrawsAndRulesPage.jsx
        └── RiskAndLedgerPage.jsx
```

## วิธีเริ่มต้นใช้งาน

1. คัดลอกไฟล์ `.env.example` เป็น `.env` แล้วตั้งค่า `DATABASE_URL` และ `JWT_SECRET`
2. ติดตั้งแพ็กเกจ:
   ```bash
   npm install
   ```
3. สร้างตารางฐานข้อมูล PostgreSQL:
   ```bash
   psql "$DATABASE_URL" -f db/schema.sql
   psql "$DATABASE_URL" -f db/upgrade_full.sql
   ```
4. รันเซิร์ฟเวอร์:
   ```bash
   npm start
   ```
"# lottery-system" 
