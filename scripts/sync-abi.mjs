// Copy the compiled HushDice ABI into the frontend after `npm run compile`.
import { readFileSync, writeFileSync } from "fs";

const artifact = JSON.parse(readFileSync("artifacts/contracts/HushDice.sol/HushDice.json", "utf8"));
writeFileSync("frontend/src/HushDice.abi.json", JSON.stringify(artifact.abi, null, 2) + "\n");
console.log(`synced ${artifact.abi.length} ABI entries to frontend/src/HushDice.abi.json`);
