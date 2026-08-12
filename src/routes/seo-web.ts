import { Router } from 'express';
import { authMiddleware, superadminOnly } from '../middleware/auth';
import { getSeoWebHealthStatus } from '../services/seo-web-health';

const router = Router();

// This surface is deliberately read-only and restricted to the operator. It
// accepts no URL or site input; the service owns the fixed Sonder target list.
router.use(authMiddleware);
router.use(superadminOnly);

router.get('/status', async (_req, res) => {
  try {
    const status = await getSeoWebHealthStatus();
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(status);
  } catch (error: any) {
    console.error('[seo-web] health check failed:', error?.message || error);
    res.status(503).json({
      error: 'SEO website health check is temporarily unavailable',
    });
  }
});

export default router;
