/**
 * Ce qui compte comme « données » d'une boutique pour l'écran « Une boutique existe déjà sur ce compte »
 * (décision A du 14/12/2026) : tout ce que la vendeuse a importé, saisi ou connecté. Les réglages du démarrage
 * (nom, canaux cochés, TVA), le secret de pseudonymisation, la file de tâches, le journal d'audit et
 * l'abonnement n'en sont pas. Un test vérifie que chaque table publique est rangée d'un côté ou de l'autre.
 */
export const DATA_TABLES = [
  'ads_entries',
  'api_keys',
  'article_variants',
  'articles',
  'channel_connections',
  'connector_links',
  'external_mappings',
  'imports',
  'listings',
  'live_sessions',
  'order_lines',
  'payouts',
  'settlement_lines',
  'stock_movements',
  'sync_runs',
  'variant_costs',
  'webhook_deliveries',
  'webhook_endpoints',
] as const;

export const NOT_DATA_TABLES = [
  'audit_log',
  'jobs',
  'profiles',
  'sales_channels',
  'subscriptions',
  'workspace_members',
  'workspace_secrets',
  'workspaces',
] as const;
