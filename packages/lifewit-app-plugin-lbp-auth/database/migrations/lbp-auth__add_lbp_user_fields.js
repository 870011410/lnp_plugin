import { defineMigration } from '@nocobase/db';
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
const migration = defineMigration({
    name: 'lbp-auth__add_lbp_user_fields',
    async up({ builder }) {
        await builder.alterCollection('user', (collection) => {
            collection.string('lbpUserId', { length: 128 }).nullable();
            collection.string('dingId', { length: 128 }).nullable();
        });
    },
    async down({ builder }) {
        await builder.alterCollection('user', (collection) => {
            collection.dropField('lbpUserId');
            collection.dropField('dingId');
        });
    },
});
export default migration;
//# sourceMappingURL=lbp-auth__add_lbp_user_fields.js.map