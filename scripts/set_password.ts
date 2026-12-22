/**
 * Set the admin or team password from the command line (first setup, or when it was forgotten).
 *   npm run set-password -- admin
 *   npm run set-password -- team
 * The password is read from the NEW_PASSWORD env var or prompted (input hidden).
 */
import "dotenv/config";
import readline from "node:readline";
import { prisma } from "../src/lib/db";
import { matchPassword, passwordProblem, setPassword } from "../src/lib/auth/accounts";

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    // Mute echo while the password is typed.
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
      if (s.includes(question)) process.stdout.write(question);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

async function main() {
  const which = process.argv[2];
  if (which !== "admin" && which !== "team") throw new Error("Usage: npm run set-password -- admin|team");
  const password = process.env.NEW_PASSWORD ?? (await askHidden(`New ${which} password (12+ characters): `));
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  if (await matchPassword(password)) throw new Error("That password is already in use here. The team and admin passwords must be different.");
  await setPassword(which === "admin" ? "ADMIN" : "ANALYST", password);
  console.log(`The ${which} password was set. Anyone using the previous one has been signed out.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
