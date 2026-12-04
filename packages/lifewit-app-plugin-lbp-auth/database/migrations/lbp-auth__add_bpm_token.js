import { defineMigration } from '@nocobase/db';
const migration = defineMigration({
    name: 'lbp-auth__add_bpm_token',
    async up({ builder }) {
        await builder.alterCollection('user', (collection) => {
            collection.string('lbpBpmToken', { length: 512 }).nullable();
        });
    },
    async down({ builder }) {
        await builder.alterCollection('user', (collection) => {
            collection.dropField('lbpBpmToken');
        });
    },
});
export default migration;
//# sourceMappingURL=lbp-auth__add_bpm_token.js.map