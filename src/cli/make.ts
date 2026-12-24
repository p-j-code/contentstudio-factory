// Makes one piece from start to finish, without Redis and without the service:
//
//   npm run make -- --format REEL --topic "Why does bread go stale faster in the fridge?"
import path from "node:path";
import { parseArgs } from "node:util";
import { getBrand, publishTargetFor } from "../brand/brands.ts";
import { config, loadEnvFile, PROJECT_ROOT, providerMode } from "../config.ts";
import { errorText } from "../log.ts";
import { runPiece } from "../pipeline/pipeline.ts";
import { openDb } from "../state/db.ts";
import { createPieceStore } from "../state/pieces.ts";
import { FORMATS } from "../types.ts";

const USAGE = `Usage: npm run make -- [options]

  --topic <text>     what the piece is about
  --format <format>  ${FORMATS.join(", ")} (default REEL)
  --brand <id>       a file in config/brands (default ${config.defaultBrandId()})
  --hand-over        also put the finished folder into CONTENT_ROOT/PENDING for the social poster
  --help             show this text`;

const show = (file: string) => {
  const relative = path.relative(PROJECT_ROOT, file);
  return relative.startsWith("..") ? file : relative;
};

async function main(): Promise<void> {
  loadEnvFile();
  const { values } = parseArgs({
    options: {
      topic: { type: "string", default: "Why does bread go stale faster in the fridge?" },
      format: { type: "string", default: "REEL" },
      brand: { type: "string" },
      "hand-over": { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) return console.log(USAGE);
  const format = FORMATS.find((name) => name === values.format.toUpperCase());
  if (!format) throw new Error(`--format must be one of: ${FORMATS.join(", ")}`);

  const brand = getBrand(values.brand);
  // In memory: a service that runs at the same time must not pick up this piece as well.
  const pieces = createPieceStore(openDb(":memory:"));
  const id = pieces.create({
    brandId: brand.id,
    format,
    topic: values.topic,
    // In review, so that the poster asks a person before it publishes anything.
    autonomy: values["hand-over"] ? "REVIEW" : "DRAFT",
    publish: publishTargetFor(brand, format),
  });
  console.log(`Making a ${format} for ${brand.name} (${providerMode()} mode), piece ${id}`);

  try {
    let piece = await runPiece(id, {}, { pieces });
    if (values["hand-over"] && pieces.approve(id)) piece = await runPiece(id, {}, { pieces });
    if (piece.status === "qa_fail") throw new Error(`the quality check failed: ${piece.qa?.issues.join("; ")}`);
    console.log("\nFinished:");
    for (const output of piece.outputs) console.log(`  ${output.kind.padEnd(12)} ${show(output.file)}`);
    if (piece.shippedZip) console.log(`  ${"handed over".padEnd(12)} ${show(piece.shippedZip)}`);
    for (const warning of piece.qa?.warnings ?? []) console.log(`  note: ${warning}`);
  } catch (err) {
    pieces.fail(id, errorText(err));
    throw err;
  }
}

main().catch((err: unknown) => {
  console.error(`\nFailed: ${errorText(err)}`);
  process.exitCode = 1;
});
