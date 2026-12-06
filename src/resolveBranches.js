import resolveRef from './resolveRef';

/**
 * The branches of a `oneOf` or an `anyOf` as they are asked.
 *
 * A branch written as a `$ref` is the schema it points to, with what is written next to the
 * `$ref` on top. Without this the branch has no properties to ask for and no title to show.
 * A `$ref` that cannot be found is left as it is written.
 *
 * @param {Array<Object>} branches - The branches as the schema has them.
 * @param {Object} rootSchema - The root schema to resolve $refs.
 * @returns {Promise<Array<Object>>} The branches, in the same order.
 */
export default async function resolveBranches(branches, rootSchema) {
  return Promise.all(branches.map(async (branch) => {
    if (branch === null || typeof branch !== 'object' || !branch.$ref) return branch;

    try {
      const { $ref, ...own } = branch;
      return { ...(await resolveRef($ref, rootSchema)), ...own };
    } catch (error) {
      return branch;
    }
  }));
}
