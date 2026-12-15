import type { SqlStorage } from "@prisma/orm-family-sql/contract/types";
import type { SqlControlExtensionDescriptor } from "@prisma/orm-family-sql/family/control";
import type { Contract } from "@prisma/orm-framework/contract/types";
import { contractSpaceFromJson } from "@prisma/orm-toolchain/migration-tools/spaces";
import { operations } from "./operations.ts";
import pack from "./pack.ts";
import contractJson from "./migrations/contract.json" with { type: "json" };
import headRef from "./migrations/head.json" with { type: "json" };
import baselineMetadata from "./migrations/20260601T0000_install_pg_search_extension/migration.json" with { type: "json" };
import baselineOps from "./migrations/20260601T0000_install_pg_search_extension/ops.json" with { type: "json" };
import createMetadata from "./migrations/20261029T1342_create_pg_search_extension/migration.json" with { type: "json" };
import createOps from "./migrations/20261029T1342_create_pg_search_extension/ops.json" with { type: "json" };
import declareMetadata from "./migrations/20261029T1342_declare_pg_search_extension/migration.json" with { type: "json" };
import declareOps from "./migrations/20261029T1342_declare_pg_search_extension/ops.json" with { type: "json" };
import searchPathMetadata from "./migrations/20261106T1036_find_pg_search_on_search_path/migration.json" with { type: "json" };
import searchPathOps from "./migrations/20261106T1036_find_pg_search_on_search_path/ops.json" with { type: "json" };
import installMetadata from "./migrations/20261106T1401_install_pg_search_on_search_path/migration.json" with { type: "json" };
import installOps from "./migrations/20261106T1401_install_pg_search_on_search_path/ops.json" with { type: "json" };
import upgradeMetadata from "./migrations/20261129T0117_install_pg_search_from_first_head/migration.json" with { type: "json" };
import upgradeOps from "./migrations/20261129T0117_install_pg_search_from_first_head/ops.json" with { type: "json" };

// Preserve the original migration hashes for databases already signed by Prisma.
const descriptor: SqlControlExtensionDescriptor<"postgres"> = {
  ...pack,
  contractSpace: contractSpaceFromJson<Contract<SqlStorage>>({
    spaceId: pack.id,
    contractJson,
    headRef,
    migrations: [
      {
        dirName: "20260601T0000_install_pg_search_extension",
        metadata: baselineMetadata,
        ops: baselineOps,
      },
      {
        dirName: "20261029T1342_create_pg_search_extension",
        metadata: createMetadata,
        ops: createOps,
      },
      {
        dirName: "20261029T1342_declare_pg_search_extension",
        metadata: declareMetadata,
        ops: declareOps,
      },
      {
        dirName: "20261106T1036_find_pg_search_on_search_path",
        metadata: searchPathMetadata,
        ops: searchPathOps,
      },
      {
        dirName: "20261106T1401_install_pg_search_on_search_path",
        metadata: installMetadata,
        ops: installOps,
      },
      {
        dirName: "20261129T0117_install_pg_search_from_first_head",
        metadata: upgradeMetadata,
        ops: upgradeOps,
      },
    ],
  }),
  queryOperations: () => operations,
  create: () => ({ familyId: pack.familyId, targetId: pack.targetId }),
};
export default descriptor;
