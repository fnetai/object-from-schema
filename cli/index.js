import Node from "../src";

export default async (args) => {
  return await Node({ schema:args.schema });
};