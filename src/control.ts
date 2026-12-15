import { operations } from "./operations.ts";
import base from "@prisma/orm-extension-paradedb/control";
import pack from "./pack.ts";

// Keep Prisma's pg_search contract space and migration history intact.
const descriptor: typeof base = {
  ...base,
  ...pack,
  queryOperations: () => ({ ...base.queryOperations?.(), ...operations }),
};
export default descriptor;
