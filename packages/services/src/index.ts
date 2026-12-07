/**
 * Couche de service : les cas d'usage appelés par l'interface et par l'API /api/v1 (docs/04 §7).
 * Les écrans et les routes passent par ici, jamais par la base directement (CLAUDE.md, règle 10).
 */
import { CORE_PACKAGE } from '@live-manager/core';

export const SERVICES_PACKAGE = '@live-manager/services';
export const ENGINE_PACKAGE = CORE_PACKAGE;
