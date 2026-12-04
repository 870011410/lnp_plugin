import path from 'node:path';
import { defineServerPlugin } from '@nocobase/app-server/plugins';
/**
 * Server plugin entry for @lifewit/app-plugin-lbp-auth.
 *
 * Registers the database migration that extends the `user` table with
 * LBP-specific columns (lbpUserId, dingId), making the plugin
 * portable to any NocoBase application without manual schema setup.
 */
const lbpAuthServerPlugin = defineServerPlugin({
    baseDir: path.resolve(import.meta.dirname, '..'),
    packageName: '@lifewit/app-plugin-lbp-auth',
    database: {
        migrations: './database/migrations',
    },
});
export default lbpAuthServerPlugin;
//# sourceMappingURL=plugin.js.map