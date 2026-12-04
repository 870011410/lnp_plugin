/**
 * Server plugin entry for @lifewit/app-plugin-lbp-auth.
 *
 * Registers the database migration that extends the `user` table with
 * LBP-specific columns (lbpUserId, dingId), making the plugin
 * portable to any NocoBase application without manual schema setup.
 */
declare const lbpAuthServerPlugin: import("@nocobase/app-server/plugins").AppServerPlugin<object>;
export default lbpAuthServerPlugin;
//# sourceMappingURL=plugin.d.ts.map