/**
 * Dernière migration attendue par ce code. La route de santé compare la version appliquée à celle-ci : une base en
 * retard (migrations non lancées) répond « pas prêt ». Un test vérifie qu'elle suit le dossier migrations/.
 */
export const LATEST_MIGRATION = 9;
