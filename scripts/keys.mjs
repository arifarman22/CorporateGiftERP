// Prints fresh keys as .env lines: npm run keys (login keys and backup key),
// npm run keys -- backup (only the backup key, for an installation that already has login keys).
import { generateKeyPairSync, randomBytes } from "node:crypto";

if (process.argv[2] !== "backup") {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  const oneLine = (pem) => pem.trim().replace(/\n/g, "\\n");
  console.log(`JWT_PRIVATE_KEY="${oneLine(privateKey)}"`);
  console.log(`JWT_PUBLIC_KEY="${oneLine(publicKey)}"`);
}
console.log(`BACKUP_KEY="${randomBytes(32).toString("hex")}"`);
