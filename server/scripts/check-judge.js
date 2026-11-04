/**
 * Checks that the code runner works for every language.
 *
 *   node scripts/check-judge.js
 *
 * Reads JUDGE0_URL / JUDGE0_KEY / JUDGE0_AUTH_TOKEN from server/.env (or the
 * environment), then runs one tiny program per language: it reads 21 from the
 * input and must print 42. Prints OK or the reason for each language.
 */
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const judge0 = require("../services/judge0");
const codeRunner = require("../services/codeRunner");
const { LANGUAGES } = require("../utils/codeLanguages");

const PROGRAMS = {
  javascript: "console.log(Number(input) * 2)",
  python: "print(int(input()) * 2)",
  java: "import java.util.*;\npublic class Main {\n  public static void main(String[] a) {\n    Scanner s = new Scanner(System.in);\n    System.out.println(s.nextInt() * 2);\n  }\n}",
  cpp: '#include <iostream>\nint main() { int n; std::cin >> n; std::cout << n * 2 << "\\n"; return 0; }',
  c: '#include <stdio.h>\nint main() { int n; scanf("%d", &n); printf("%d\\n", n * 2); return 0; }',
  csharp: "using System;\nclass Program {\n  static void Main() { Console.WriteLine(int.Parse(Console.ReadLine().Trim()) * 2); }\n}",
  typescript: 'declare var require: any;\nconst fs = require("fs");\nconsole.log(parseInt(fs.readFileSync(0, "utf8")) * 2);',
  go: 'package main\nimport "fmt"\nfunc main() { var n int; fmt.Scan(&n); fmt.Println(n * 2) }',
  rust: 'use std::io;\nfn main() { let mut s = String::new(); io::stdin().read_line(&mut s).unwrap(); let n: i32 = s.trim().parse().unwrap(); println!("{}", n * 2); }',
  kotlin: "fun main() {\n  val n = readLine()!!.trim().toInt()\n  println(n * 2)\n}",
  swift: "import Foundation\nif let line = readLine(), let n = Int(line.trimmingCharacters(in: .whitespaces)) { print(n * 2) }",
  php: '<?php\n$n = intval(trim(fgets(STDIN)));\necho $n * 2, "\\n";',
  ruby: "puts gets.to_i * 2",
  scala: "object Main {\n  def main(args: Array[String]): Unit = println(scala.io.StdIn.readInt() * 2)\n}",
  dart: "import 'dart:io';\nvoid main() {\n  var n = int.parse(stdin.readLineSync()!.trim());\n  print(n * 2);\n}",
  r: 'n <- as.integer(readLines("stdin", n = 1))\ncat(n * 2, "\\n")',
  sql: "SELECT 21 * 2;",
  shell: "read n\necho $((n * 2))",
};

(async () => {
  console.log(judge0.isConfigured() ? `Judge0: ${process.env.JUDGE0_URL}` : "Judge0 is not set up (JUDGE0_URL is empty). Only JavaScript can run.");
  const runnable = new Set(await codeRunner.runnableLanguages());
  let failed = 0;
  for (const lang of LANGUAGES) {
    const program = PROGRAMS[lang.id];
    if (!program) continue; // "Pseudocode / other" is never run
    const label = lang.label.padEnd(18);
    if (!runnable.has(lang.id)) {
      console.log(`${label} not available on this server`);
      if (lang.id !== "javascript") failed += judge0.isConfigured() ? 1 : 0;
      continue;
    }
    const started = Date.now();
    const r = await codeRunner.execute(program, lang.id, "21", 3000, Date.now() + 40000);
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    if (r.ok && String(r.stdout).trim() === "42") console.log(`${label} OK (${secs}s)`);
    else {
      failed += 1;
      const why = r.ok ? `printed "${String(r.stdout).trim().slice(0, 40)}" instead of 42` : `${r.reason}${r.message ? ": " + String(r.message).split("\n").find((l) => l.trim()) : ""}`;
      console.log(`${label} FAIL - ${why}`);
    }
  }
  console.log(failed === 0 ? "\nAll good." : `\n${failed} language(s) need attention.`);
  process.exit(failed === 0 ? 0 : 1);
})();
