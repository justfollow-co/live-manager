// Comptes (Better Auth) : seuls les chemins de AUTH_PATHS sont servis, les autres répondent 404.
import { authRoute } from '@/server/services';

export const dynamic = 'force-dynamic';

export const GET = authRoute;
export const POST = authRoute;
