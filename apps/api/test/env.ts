// Environnement de test isolé (base hosco_test, stockage temporaire, aucune donnée réelle)
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/hosco_test';
process.env.AUTH_SECRET = 'test-secret-test-secret-test-secret-0123456789';
process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
process.env.STORAGE_LOCAL_DIR = '/tmp/hosco-test-storage';
process.env.DEMO_MODE = 'true';
process.env.AUTH_SIGNIN_MAX = process.env.AUTH_SIGNIN_MAX ?? '1000';
process.env.API_RATE_LIMIT = '100000';
process.env.AUTH_OTP_MAX = process.env.AUTH_OTP_MAX ?? '1000';
process.env.ACTIVATION_MAX = '1000';
process.env.PUBLIC_BOOKING_MAX = '1000';
process.env.APP_URL = 'http://localhost:4200';
