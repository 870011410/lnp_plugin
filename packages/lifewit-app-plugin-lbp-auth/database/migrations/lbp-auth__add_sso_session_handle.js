import { defineMigration } from '@nocobase/db';
const migration = defineMigration({
    name: 'lbp-auth__add_sso_session_handle',
    async up({ builder }) {
        await builder.alterCollection('user', (collection) => {
            collection.string('ssoSessionHandle', { length: 256 }).nullable();
        });
    },
    async down({ builder }) {
        await builder.alterCollection('user', (collection) => {
            collection.dropField('ssoSessionHandle');
        });
    },
});
export default migration;
//# sourceMappingURL=lbp-auth__add_sso_session_handle.js.map