import pino from 'pino';

// Logs techniques : aucune donnée médicale ni secret. Les champs sensibles sont masqués par précaution.
export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  redact: {
    paths: [
      'req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]',
      '*.password', '*.notes', '*.conclusion', '*.body', '*.value', '*.code', '*.otp',
    ],
    censor: '[masqué]',
  },
});
