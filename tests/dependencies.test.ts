import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const IMPORTED =
  /\bfrom\s*["']([^"']+)|^\s*import\s*["']([^"']+)|\b(?:import|url)\(\s*["']([^"']+)|@import\s*["']([^"']+)|\bsrc=["']([^"']+)/gm;

it("ships nothing from a package", () => {
  const { dependencies } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  ) as { dependencies?: object };
  expect(dependencies).toBeUndefined();
  const packages = ["src", "site"].flatMap((folder) =>
    readdirSync(join(root, folder), { encoding: "utf8", recursive: true })
      .filter((file) => /\.(css|html|ts)$/.test(file))
      .flatMap((file) =>
        [...readFileSync(join(root, folder, file), "utf8").matchAll(IMPORTED)]
          .map((match) => match.slice(1).find(Boolean)!)
          .filter(
            (name) =>
              !/^(\.|\/(?!\/)|node:|data:|virtual:recorded$)/.test(name) ||
              name.includes("node_modules"),
          )
          .map((name) => `${folder}/${file}: ${name}`),
      ),
  );
  expect(packages).toEqual([]);
});
