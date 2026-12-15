import type { SqlRuntimeExtensionDescriptor } from "@prisma/orm-family-sql/runtime";
import { operations } from "./operation-types.ts";
import pack from "./pack.ts";

const descriptor: SqlRuntimeExtensionDescriptor<"postgres"> = {
  ...pack,
  codecs: () => pack.types.codecTypes.codecDescriptors,
  queryOperations: () => operations,
  create: () => ({ familyId: pack.familyId, targetId: pack.targetId }),
};
export default descriptor;
