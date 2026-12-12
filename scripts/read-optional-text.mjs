import { readFile } from "node:fs/promises";

// Empty files are valid input. Only a missing path represents absent output.
export async function readOptionalText(file) {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}
