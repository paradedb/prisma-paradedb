import type { SqlRuntimeExtensionDescriptor } from "@prisma/orm-family-sql/runtime";
import { operations } from "./operations.ts";
import pack from "./pack.ts";

const descriptor: SqlRuntimeExtensionDescriptor<"postgres"> = {
  kind: pack.kind,
  id: pack.id,
  version: pack.version,
  familyId: pack.familyId,
  targetId: pack.targetId,
  codecs: () => [],
  queryOperations: () => operations,
  create: () => ({ familyId: pack.familyId, targetId: pack.targetId }),
};
export default descriptor;
