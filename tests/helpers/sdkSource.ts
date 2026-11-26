import { readdirSync, readFileSync } from "node:fs";

const SDK_SRC_DIR = new URL("../../node_modules/@91/client/src/", import.meta.url);

export function readAdminSDKSource(): string {
  const adminDir = new URL("admin/", SDK_SRC_DIR);
  const parts = [
    readFileSync(new URL("admin.ts", SDK_SRC_DIR), "utf8"),
    ...readdirSync(adminDir)
      .filter((name) => name.endsWith(".ts"))
      .sort()
      .map((name) => readFileSync(new URL(name, adminDir), "utf8")),
    readFileSync(new URL("contract.ts", SDK_SRC_DIR), "utf8"),
  ];
  return parts.join("\n");
}
