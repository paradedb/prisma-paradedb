import { defineIndexTypes } from "@prisma/orm-family-sql/contract/index-types";
import { type } from "arktype";

export const paradedbIndexTypes = defineIndexTypes().add("paradedb", {
  options: type({
    "+": "reject",
    "search_tokenizer?": "string",
    "partition_by?": "string",
    "layer_sizes?": "string",
    "background_layer_sizes?": "string",
    "mutable_segment_rows?": "number.integer",
    "target_segment_count?": "number.integer",
    "target_leaf_size?": "number.integer",
    "training_sample_ratio?": "number",
    "quantization?": "string",
  }),
});
export type IndexTypes = typeof paradedbIndexTypes.IndexTypes;
export type ParadedbIndexOptions = IndexTypes["paradedb"]["options"];
