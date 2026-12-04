import { type MigrationDefinition } from '@nocobase/db';
/**
 * Extends the Better Auth `user` table with LBP-specific fields so this plugin
 * is self-contained and portable to any NocoBase application.
 *
 * Column mapping:
 *   lbpUserId  — LBP system accountId (stable unique identifier)
 *   dingId     — DingTalk user ID from LBP
 *
 * The `image` column (Better Auth built-in) is reused for the LBP avatar URL.
 */
declare const migration: MigrationDefinition;
export default migration;
//# sourceMappingURL=lbp-auth__add_lbp_user_fields.d.ts.map