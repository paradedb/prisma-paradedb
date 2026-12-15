import base from "@prisma/orm-extension-paradedb/runtime";
import { operations } from "./operations.ts";

const descriptor: typeof base = {
  ...base,
  queryOperations: () => ({ ...base.queryOperations?.(), ...operations }),
};
export default descriptor;
