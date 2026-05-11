// app/config/auth.config.js
export default {
  secret: process.env.JWT_SECRET || "your-secret-key",
  jwtExpiration: Number(process.env.JWT_EXPIRATION) || 60,
  jwtRefreshExpiration: Number(process.env.JWT_REFRESH_EXPIRATION) || 86400,
};
