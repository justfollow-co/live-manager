// API /api/v1 : liste fermée de routes dans packages/services (handleApiV1), origine vérifiée sur les écritures.
import { apiV1Route } from '@/server/services';

export const dynamic = 'force-dynamic';

export const GET = apiV1Route;
export const POST = apiV1Route;
export const PUT = apiV1Route;
export const PATCH = apiV1Route;
export const DELETE = apiV1Route;
