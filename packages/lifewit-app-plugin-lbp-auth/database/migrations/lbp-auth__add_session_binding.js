import { defineMigration } from '@nocobase/db';
const migration = defineMigration({
    name: 'lbp-auth__add_session_binding',
    async up({ builder }) {
        await builder.alterCollection('session', (collection) => {
            collection.text('lbpSessionBinding').nullable();
        });
    },
    async down({ builder }) {
        await builder.alterCollection('session', (collection) => {
            collection.dropField('lbpSessionBinding');
        });
    },
});
export default migration;
//# sourceMappingURL=lbp-auth__add_session_binding.js.map