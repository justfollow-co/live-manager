// Route de santé (docs/04 §8, docs/08) : pour la surveillance extérieure et le contrôle de docker-compose.
import { healthRoute } from '@/server/services';

export const dynamic = 'force-dynamic';

export const GET = healthRoute;
