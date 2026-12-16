import { collectionMethods } from "./collection-methods.ts";
import type { SqlRuntimeExtensionDescriptor } from "@prisma/orm-family-sql/runtime";
import { operations } from "./operation-types.ts";
import pack from "./pack.ts";

// Keep the collection registry augmentation in the published declarations.
export type { ParadeDbMethods } from "./collection-methods.ts";

const descriptor: SqlRuntimeExtensionDescriptor<"postgres"> = {
  ...pack,
  codecs: () => pack.types.codecTypes.codecDescriptors,
  queryOperations: () => operations,
  collectionMethods: () => [collectionMethods],
  create: () => ({ familyId: pack.familyId, targetId: pack.targetId }),
};
export default descriptor;
