const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");

const JWT_SECRET = process.env.JWT_SECRET || "change-this-secret-in-production";

function signToken(user) {
  return jwt.sign(
    {
      userId: user.id,
      username: user.username,
      displayName: user.display_name,
      role: user.role,
      discountPercent: Number(user.discount_percent),
    },
    JWT_SECRET,
    { expiresIn: "24h" }
  );
}

function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!token) {
    return res.status(401).json({ message: "กรุณาล็อกอินก่อนใช้งาน" });
  }
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    return next();
  } catch {
    return res.status(401).json({ message: "Token ไม่ถูกต้องหรือหมดอายุ" });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ message: "ไม่มีสิทธิ์เข้าถึงส่วนนี้" });
    }
    return next();
  };
}

async function verifyPassword(plainPassword, passwordHash) {
  return bcrypt.compare(plainPassword, passwordHash);
}

async function hashPassword(plainPassword) {
  return bcrypt.hash(plainPassword, 10);
}

module.exports = {
  signToken,
  requireAuth,
  requireRole,
  verifyPassword,
  hashPassword,
};
