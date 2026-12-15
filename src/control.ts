import type { SqlControlExtensionDescriptor } from "@prisma/orm-family-sql/family/control";
import { operations } from "./operations.ts";
import pack from "./pack.ts";

const descriptor: SqlControlExtensionDescriptor<"postgres"> = {
  ...pack,
  queryOperations: () => operations,
  create: () => ({ familyId: pack.familyId, targetId: pack.targetId }),
};
export default descriptor;
