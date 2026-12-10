// Erzeugt die eingefrorene Vergleichsdatei aus dem historischen Quellstand.
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stringsAtCommit } from "./lib/german-literals.ts";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const values = stringsAtCommit(root, "a7b766d");
writeFileSync(join(root, "test/fixtures/de-texts-0.4.2.json"), `${JSON.stringify(values, null, 2)}\n`);
console.log(`Vergleichsdatei 0.4.2: ${values.length} eindeutige Literale`);
