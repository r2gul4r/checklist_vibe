#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const DEFAULT_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];
const WALK_SKIP = new Set([".git", "node_modules", "dist", "build", "coverage"]);

const args = parseArgs(process.argv.slice(2));
const root = path.resolve(args.root ?? process.cwd());
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

if (args.init) {
  initProject(root);
  process.exit(0);
}

const configPath = path.resolve(root, args.config ?? "harness.config.json");
const config = readConfig(configPath);
const issues = [];
const textCache = new Map();
const globCache = new Map();

const allFiles = walk(root).map((absolutePath) => ({
  absolutePath,
  relativePath: normalizePath(path.relative(root, absolutePath))
}));

const sourceFiles = selectFiles(allFiles, config.source.include, config.source.exclude);
const testFiles = selectFiles(allFiles, config.tests.include, config.tests.exclude ?? []);
const allFileSet = new Set(allFiles.map((file) => file.absolutePath));
const sourceByAbs = new Map(sourceFiles.map((file) => [file.absolutePath, file]));
const importGraph = new Map(sourceFiles.map((file) => [file.relativePath, []]));

checkTsConfig();
checkEslintConfig();
checkSourceFiles();
checkArchitecture();
checkTests();
report();

function parseArgs(argv) {
  const parsed = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--root") {
      parsed.root = argv[index + 1];
      index += 1;
    } else if (arg === "--config") {
      parsed.config = argv[index + 1];
      index += 1;
    } else if (arg === "--init") {
      parsed.init = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log("Usage: checklist-vibe [--root <path>] [--config <path>] [--init]");
      process.exit(0);
    }
  }
  return parsed;
}

function initProject(targetRoot) {
  ensureDirectory(targetRoot);
  const copied = [];
  const skipped = [];

  copyProjectConfig(path.join(packageRoot, "harness.config.json"), path.join(targetRoot, "harness.config.json"), copied, skipped);
  copyTreeIfMissing(path.join(packageRoot, "templates"), path.join(targetRoot, ".quality-harness", "templates"), copied, skipped);
  copyTreeIfMissing(path.join(packageRoot, "schema"), path.join(targetRoot, ".quality-harness", "schema"), copied, skipped);

  console.log(`[quality-harness] initialized root=${targetRoot}`);
  for (const file of copied) {
    console.log(`CREATED ${normalizePath(path.relative(targetRoot, file))}`);
  }
  for (const file of skipped) {
    console.log(`SKIPPED ${normalizePath(path.relative(targetRoot, file))} already exists`);
  }
}

function copyTreeIfMissing(sourceDirectory, targetDirectory, copied, skipped) {
  if (!fs.existsSync(sourceDirectory)) {
    return;
  }
  for (const entry of fs.readdirSync(sourceDirectory, { withFileTypes: true })) {
    const sourcePath = path.join(sourceDirectory, entry.name);
    const targetPath = path.join(targetDirectory, entry.name);
    if (entry.isDirectory()) {
      copyTreeIfMissing(sourcePath, targetPath, copied, skipped);
    } else if (entry.isFile()) {
      copyIfMissing(sourcePath, targetPath, copied, skipped);
    }
  }
}

function copyIfMissing(sourcePath, targetPath, copied, skipped) {
  if (fs.existsSync(targetPath)) {
    skipped.push(targetPath);
    return;
  }
  ensureDirectory(path.dirname(targetPath));
  fs.copyFileSync(sourcePath, targetPath);
  copied.push(targetPath);
}

function copyProjectConfig(sourcePath, targetPath, copied, skipped) {
  if (fs.existsSync(targetPath)) {
    skipped.push(targetPath);
    return;
  }
  ensureDirectory(path.dirname(targetPath));
  const text = fs.readFileSync(sourcePath, "utf8").replace(
    "\"$schema\": \"./schema/quality-harness.schema.json\"",
    "\"$schema\": \".quality-harness/schema/quality-harness.schema.json\""
  );
  fs.writeFileSync(targetPath, text);
  copied.push(targetPath);
}

function ensureDirectory(directory) {
  fs.mkdirSync(directory, { recursive: true });
}

function readConfig(filePath) {
  if (!fs.existsSync(filePath)) {
    fail("config.missing", normalizePath(filePath), `Config file not found: ${filePath}`);
    return {};
  }
  const raw = fs.readFileSync(filePath, "utf8");
  try {
    return JSON.parse(stripJsonComments(raw).replace(/,\s*([}\]])/g, "$1"));
  } catch (error) {
    fail("config.invalid", normalizePath(filePath), `Config JSON is invalid: ${error.message}`);
    return {};
  }
}

function walk(directory) {
  const entries = [];
  if (!fs.existsSync(directory)) {
    return entries;
  }
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && WALK_SKIP.has(entry.name)) {
      continue;
    }
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      entries.push(...walk(absolutePath));
    } else if (entry.isFile()) {
      entries.push(absolutePath);
    }
  }
  return entries;
}

function selectFiles(files, includePatterns = [], excludePatterns = []) {
  return files.filter((file) => {
    const included = includePatterns.length === 0 || matchesAny(file.relativePath, includePatterns);
    const excluded = excludePatterns.length > 0 && matchesAny(file.relativePath, excludePatterns);
    return included && !excluded;
  });
}

function checkTsConfig() {
  const tsconfigPath = path.resolve(root, config.typescript?.config ?? "tsconfig.json");
  if (!fs.existsSync(tsconfigPath)) {
    fail("strict.tsconfig-missing", normalizePath(path.relative(root, tsconfigPath)), "tsconfig is required so strict typing is auditable.");
    return;
  }

  const raw = fs.readFileSync(tsconfigPath, "utf8");
  let tsconfig;
  try {
    tsconfig = JSON.parse(stripJsonComments(raw).replace(/,\s*([}\]])/g, "$1"));
  } catch (error) {
    fail("strict.tsconfig-invalid", normalizePath(path.relative(root, tsconfigPath)), `tsconfig JSON is invalid: ${error.message}`);
    return;
  }

  const options = tsconfig.compilerOptions ?? {};
  if (config.typescript?.strictRequired !== false && options.strict !== true) {
    fail("strict.required", normalizePath(path.relative(root, tsconfigPath)), "compilerOptions.strict must be true.");
  }
  if (options.noImplicitAny === false) {
    fail("strict.no-implicit-any-disabled", normalizePath(path.relative(root, tsconfigPath)), "noImplicitAny must not be disabled.");
  }
  if (options.strictNullChecks === false) {
    fail("strict.null-checks-disabled", normalizePath(path.relative(root, tsconfigPath)), "strictNullChecks must not be disabled.");
  }
}

function checkEslintConfig() {
  const candidates = config.eslint?.configFiles ?? [];
  const found = candidates
    .map((candidate) => path.resolve(root, candidate))
    .find((candidate) => fs.existsSync(candidate));

  if (!found) {
    fail("lint.config-missing", ".", "ESLint config is required so complexity, depth, line, and error rules are machine-enforced.");
    return;
  }

  const text = fs.readFileSync(found, "utf8");
  for (const ruleKey of config.eslint?.requiredRuleKeys ?? []) {
    if (!text.includes(ruleKey)) {
      fail("lint.required-rule-missing", normalizePath(path.relative(root, found)), `Required ESLint rule is missing: ${ruleKey}`);
    }
  }
}

function checkSourceFiles() {
  for (const file of sourceFiles) {
    const text = readText(file.absolutePath);
    const lines = text.split(/\r?\n/);

    if (lines.length > config.limits.maxFileLines) {
      fail("size.file-lines", file.relativePath, `File has ${lines.length} lines, limit is ${config.limits.maxFileLines}.`);
    }

    checkForbiddenTypeEscapes(file, text);
    checkCatchBlocks(file, text);
    checkFunctionShape(file, text, lines);
    checkReExports(file, text);
    checkCommentedCode(file, lines);
    checkSsot(file, text);
    checkTopLevelState(file, lines);
  }
}

function checkForbiddenTypeEscapes(file, text) {
  const patterns = [
    {
      rule: "strict.as-any",
      regex: /\bas\s+any\b/g,
      message: "as any is forbidden. Make the implicit contract explicit in types."
    },
    {
      rule: "strict.double-cast",
      regex: /\bas\s+unknown\s+as\b/g,
      message: "as unknown as is forbidden. Use a typed parser, guard, or validated boundary."
    },
    {
      rule: "strict.ts-ignore",
      regex: /@ts-ignore/g,
      message: "@ts-ignore is forbidden. Fix the type or isolate the unsafe boundary with evidence."
    }
  ];

  for (const pattern of patterns) {
    for (const line of findRegexLines(text, pattern.regex)) {
      fail(pattern.rule, file.relativePath, pattern.message, line);
    }
  }
}

function checkCatchBlocks(file, text) {
  const catchRegex = /\bcatch\s*(?:\([^)]*\))?\s*\{/g;
  let match;
  while ((match = catchRegex.exec(text)) !== null) {
    const openBrace = text.indexOf("{", match.index);
    const block = extractBalancedBlock(text, openBrace);
    if (!block) {
      continue;
    }

    const inner = block.slice(1, -1).trim();
    const line = lineNumberAt(text, match.index);
    if (inner.length === 0) {
      fail("error.empty-catch", file.relativePath, "Empty catch block swallows errors.", line);
      continue;
    }

    const hasRealHandling = /\bthrow\b|console\.error\b|logger\.|logError\b|report(Error)?\b|captureException\b|handle[A-Z]\w*\b|onError\b/.test(inner);
    const hasFallbackOnly = /\breturn\s+(null|undefined|false|true|\[\]|\{\}|["'`])|Promise\.resolve\(|callback\(/.test(inner);
    if (!hasRealHandling && hasFallbackOnly) {
      fail("error.swallowed-catch", file.relativePath, "Catch block appears to return a fallback without boundary handling or rethrow.", line);
    }
  }
}

function checkFunctionShape(file, text, lines) {
  const spans = findFunctionSpans(lines);
  for (const span of spans) {
    const length = span.endLine - span.startLine + 1;
    if (length > config.limits.maxFunctionLines) {
      fail("size.function-lines", file.relativePath, `Function has ${length} lines, limit is ${config.limits.maxFunctionLines}.`, span.startLine);
    }

    const functionText = lines.slice(span.startLine - 1, span.endLine).join("\n");
    const complexity = approximateComplexity(functionText);
    if (complexity > config.limits.maxComplexity) {
      fail("size.function-complexity", file.relativePath, `Function complexity is ${complexity}, limit is ${config.limits.maxComplexity}.`, span.startLine);
    }
  }

  const maxDepth = maxControlDepth(text);
  if (maxDepth.depth > config.limits.maxDepth) {
    fail("size.max-depth", file.relativePath, `Control-flow depth is ${maxDepth.depth}, limit is ${config.limits.maxDepth}. Prefer guard clauses or extraction.`, maxDepth.line);
  }
}

function checkReExports(file, text) {
  for (const line of findRegexLines(text, /\bexport\s+\*\s+from\b/g)) {
    fail("review.wildcard-reexport", file.relativePath, "Wildcard re-export hides coupling. Use explicit named re-exports.", line);
  }
}

function checkCommentedCode(file, lines) {
  const codeLike = /^\s*\/\/\s*(import|export|const|let|var|function|class|if|for|while|switch|return|try|catch)\b/;
  for (let index = 0; index < lines.length; index += 1) {
    if (codeLike.test(lines[index])) {
      warn("review.commented-code", file.relativePath, "Commented-out code should be removed or restored with evidence.", index + 1);
    }
  }
}

function checkSsot(file, text) {
  const ssot = config.architecture?.ssot ?? {};
  const typePaths = ssot.typePaths ?? [];
  const utilityPaths = ssot.utilityPaths ?? [];
  const shapePaths = ssot.shapePaths ?? [];
  const pathText = file.relativePath.toLowerCase();

  if (/(^|\/)(helpers?|utils?)(\/|\.|$)/.test(pathText) && !matchesAny(file.relativePath, utilityPaths)) {
    fail("ssot.utility-path", file.relativePath, "Utility/helper files must live in the configured utility SSOT path.");
  }

  if (/(^|\/)(types?)(\/|\.|$)/.test(pathText) && !matchesAny(file.relativePath, typePaths)) {
    fail("ssot.type-path", file.relativePath, "Type files must live in the configured type SSOT path.");
  }

  if (/(^|\/)(shapes?|schemas?|contracts?)(\/|\.|$)/.test(pathText) && !matchesAny(file.relativePath, shapePaths)) {
    fail("ssot.shape-path", file.relativePath, "Shape/schema/contract files must live in the configured shape SSOT path.");
  }

  if (/^\s*export\s+(type|interface)\b/m.test(text) && !matchesAny(file.relativePath, [...typePaths, ...shapePaths])) {
    fail("ssot.exported-type", file.relativePath, "Exported public types must be declared in configured type or shape SSOT paths.");
  }
}

function checkTopLevelState(file, lines) {
  let braceDepth = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = stripStrings(lines[index].replace(/\/\/.*$/, ""));
    if (braceDepth === 0 && /^\s*(export\s+)?(let|var)\s+[A-Za-z_$][\w$]*/.test(line)) {
      warn("coupling.top-level-mutable-state", file.relativePath, "Top-level mutable state creates hidden coupling. Prefer explicit state ownership.", index + 1);
    }
    braceDepth += countChar(line, "{") - countChar(line, "}");
    if (braceDepth < 0) {
      braceDepth = 0;
    }
  }
}

function checkArchitecture() {
  for (const file of sourceFiles) {
    const text = readText(file.absolutePath);
    const sourceLayer = findLayer(file.relativePath);
    const imports = extractImports(text);
    const outgoing = [];

    for (const specifier of imports) {
      if (!specifier.startsWith(".")) {
        continue;
      }

      const targetPath = resolveLocalImport(file.absolutePath, specifier);
      if (!targetPath) {
        warn("import.unresolved-relative", file.relativePath, `Could not resolve relative import: ${specifier}`);
        continue;
      }

      if (!sourceByAbs.has(targetPath)) {
        continue;
      }

      const targetRel = sourceByAbs.get(targetPath).relativePath;
      outgoing.push(targetRel);
      const targetLayer = findLayer(targetRel);
      if (sourceLayer && targetLayer && !sourceLayer.mayImport.includes(targetLayer.name)) {
        fail("architecture.layer-boundary", file.relativePath, `${sourceLayer.name} must not import ${targetLayer.name}: ${targetRel}`);
      }
    }

    importGraph.set(file.relativePath, unique(outgoing));
  }

  checkCycles(importGraph);
  checkFanInOut(importGraph);
}

function checkCycles(graph) {
  const seenCycles = new Set();
  const visiting = new Set();
  const visited = new Set();
  const stack = [];

  function visit(node) {
    if (visiting.has(node)) {
      const cycleStart = stack.indexOf(node);
      const cycle = stack.slice(cycleStart).concat(node);
      const key = canonicalCycleKey(cycle);
      if (!seenCycles.has(key)) {
        seenCycles.add(key);
        fail("architecture.cycle", node, `Circular dependency detected: ${cycle.join(" -> ")}`);
      }
      return;
    }
    if (visited.has(node)) {
      return;
    }

    visiting.add(node);
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      visit(next);
    }
    stack.pop();
    visiting.delete(node);
    visited.add(node);
  }

  for (const node of graph.keys()) {
    visit(node);
  }
}

function checkFanInOut(graph) {
  const incoming = new Map();
  for (const node of graph.keys()) {
    incoming.set(node, 0);
  }

  for (const [node, targets] of graph.entries()) {
    if (targets.length > config.limits.maxFanOut) {
      fail("coupling.fan-out", node, `Fan-out is ${targets.length}, limit is ${config.limits.maxFanOut}.`);
    }
    for (const target of targets) {
      incoming.set(target, (incoming.get(target) ?? 0) + 1);
    }
  }

  for (const [node, count] of incoming.entries()) {
    if (count > config.limits.maxFanIn) {
      fail("coupling.fan-in", node, `Fan-in is ${count}, limit is ${config.limits.maxFanIn}.`);
    }
  }
}

function checkTests() {
  if (sourceFiles.length > 0 && testFiles.length === 0) {
    fail("test.missing", ".", "Source files exist but no test files matched tests.include.");
    return;
  }

  const combined = testFiles.map((file) => readText(file.absolutePath)).join("\n").toLowerCase();
  for (const term of config.tests.requiredEdgeCaseTerms ?? []) {
    if (!combined.includes(term.toLowerCase())) {
      fail("test.edge-case-missing", ".", `Required edge/failure/side-effect test evidence is missing: ${term}`);
    }
  }

  const assertionTerms = config.tests.requiredAssertionTerms ?? [];
  if (testFiles.length > 0 && !assertionTerms.some((term) => combined.includes(term.toLowerCase()))) {
    fail("test.assertion-missing", ".", "Tests must include behavior assertions, not only coverage scaffolding.");
  }

  const mockBoundary = new RegExp(config.tests.mockBoundaryPathPattern ?? "(api|client|gateway|repository|adapter|external|infra)", "i");
  for (const file of testFiles) {
    const text = readText(file.absolutePath);
    for (const line of findRegexLines(text, /\b(toMatchSnapshot|toMatchInlineSnapshot)\b/g)) {
      fail("test.snapshot-only", file.relativePath, "Snapshot assertions are not accepted as the primary behavior check.", line);
    }

    const mockRegex = /\b(?:jest|vi)\.mock\(\s*["']([^"']+)["']/g;
    let match;
    while ((match = mockRegex.exec(text)) !== null) {
      const specifier = match[1];
      if (specifier.startsWith(".") && !mockBoundary.test(specifier)) {
        fail("test.internal-mock", file.relativePath, `Mock only external boundaries. Internal mock detected: ${specifier}`, lineNumberAt(text, match.index));
      }
    }
  }
}

function readText(filePath) {
  if (!textCache.has(filePath)) {
    textCache.set(filePath, fs.readFileSync(filePath, "utf8"));
  }
  return textCache.get(filePath);
}

function findLayer(relativePath) {
  for (const layer of config.architecture?.layers ?? []) {
    if (matchesGlob(relativePath, layer.path)) {
      return layer;
    }
  }
  return null;
}

function extractImports(text) {
  const specs = [];
  const regex = /\b(?:import|export)\s+(?:type\s+)?(?:[^"'()]*?\s+from\s+)?["']([^"']+)["']|require\(\s*["']([^"']+)["']\s*\)|import\(\s*["']([^"']+)["']\s*\)/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    specs.push(match[1] ?? match[2] ?? match[3]);
  }
  return specs;
}

function resolveLocalImport(fromAbs, specifier) {
  const base = path.resolve(path.dirname(fromAbs), specifier);
  const candidates = [base];
  for (const ext of DEFAULT_EXTENSIONS) {
    candidates.push(`${base}${ext}`);
  }
  for (const ext of DEFAULT_EXTENSIONS) {
    candidates.push(path.join(base, `index${ext}`));
  }
  return candidates.find((candidate) => allFileSet.has(candidate)) ?? null;
}

function findRegexLines(text, regex) {
  const lines = [];
  const clone = new RegExp(regex.source, regex.flags.includes("g") ? regex.flags : `${regex.flags}g`);
  let match;
  while ((match = clone.exec(text)) !== null) {
    lines.push(lineNumberAt(text, match.index));
  }
  return lines;
}

function findFunctionSpans(lines) {
  const spans = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (!isFunctionStart(lines[index])) {
      continue;
    }

    let balance = 0;
    let started = false;
    for (let cursor = index; cursor < lines.length; cursor += 1) {
      const line = stripStrings(lines[cursor]);
      for (const char of line) {
        if (char === "{") {
          balance += 1;
          started = true;
        } else if (char === "}") {
          balance -= 1;
        }
      }
      if (started && balance === 0) {
        spans.push({ startLine: index + 1, endLine: cursor + 1 });
        index = cursor;
        break;
      }
    }
  }
  return spans;
}

function isFunctionStart(line) {
  const clean = stripStrings(line).trim();
  if (!clean.includes("{")) {
    return false;
  }
  if (/^(if|for|while|switch|catch|try|else|finally)\b/.test(clean)) {
    return false;
  }
  return /\bfunction\b[^{]*\{/.test(clean)
    || /=>\s*\{/.test(clean)
    || /^(public\s+|private\s+|protected\s+|static\s+|async\s+)*[A-Za-z_$][\w$]*\s*\([^;{}]*\)\s*[:A-Za-z0-9_<>,\s[\]|&?.]*\{/.test(clean);
}

function approximateComplexity(text) {
  const stripped = stripStrings(text);
  const matches = stripped.match(/\b(if|for|while|case|catch)\b|&&|\|\||\?/g);
  return 1 + (matches?.length ?? 0);
}

function maxControlDepth(text) {
  const stack = [];
  const lines = text.split(/\r?\n/);
  let max = { depth: 0, line: 1 };

  for (let index = 0; index < lines.length; index += 1) {
    const line = stripStrings(lines[index].replace(/\/\/.*$/, ""));
    for (let cursor = 0; cursor < line.length; cursor += 1) {
      const char = line[cursor];
      if (char === "}") {
        stack.pop();
      } else if (char === "{") {
        const prefix = line.slice(0, cursor);
        const isControl = /\b(if|else|for|while|switch|try|catch|finally)\b/.test(prefix);
        stack.push(isControl);
        const depth = stack.filter(Boolean).length;
        if (depth > max.depth) {
          max = { depth, line: index + 1 };
        }
      }
    }
  }

  return max;
}

function extractBalancedBlock(text, openBraceIndex) {
  if (openBraceIndex < 0 || text[openBraceIndex] !== "{") {
    return null;
  }
  let depth = 0;
  for (let index = openBraceIndex; index < text.length; index += 1) {
    if (text[index] === "{") {
      depth += 1;
    } else if (text[index] === "}") {
      depth -= 1;
      if (depth === 0) {
        return text.slice(openBraceIndex, index + 1);
      }
    }
  }
  return null;
}

function lineNumberAt(text, offset) {
  return text.slice(0, offset).split(/\r?\n/).length;
}

function matchesAny(relativePath, patterns = []) {
  return patterns.some((pattern) => matchesGlob(relativePath, pattern));
}

function matchesGlob(relativePath, pattern) {
  return globToRegExp(pattern).test(normalizePath(relativePath));
}

function globToRegExp(pattern) {
  const normalized = normalizePath(pattern);
  if (globCache.has(normalized)) {
    return globCache.get(normalized);
  }

  let source = "";
  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];
    if (normalized.startsWith("**/", index)) {
      source += "(?:[^/]+/)*";
      index += 2;
    } else if (normalized.startsWith("**", index)) {
      source += ".*";
      index += 1;
    } else if (char === "*") {
      source += "[^/]*";
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += escapeRegExp(char);
    }
  }

  const regex = new RegExp(`^${source}$`);
  globCache.set(normalized, regex);
  return regex;
}

function stripJsonComments(text) {
  let output = "";
  let inString = false;
  let escaped = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];

    if (inString) {
      output += char;
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === "\"") {
        inString = false;
      }
      continue;
    }

    if (char === "\"") {
      inString = true;
      output += char;
      continue;
    }

    if (char === "/" && next === "/") {
      while (index < text.length && text[index] !== "\n") {
        index += 1;
      }
      output += "\n";
      continue;
    }

    if (char === "/" && next === "*") {
      index += 2;
      while (index < text.length && !(text[index] === "*" && text[index + 1] === "/")) {
        output += text[index] === "\n" ? "\n" : "";
        index += 1;
      }
      index += 1;
      continue;
    }

    output += char;
  }

  return output;
}

function stripStrings(text) {
  return text.replace(/'([^'\\]|\\.)*'|"([^"\\]|\\.)*"|`([^`\\]|\\.)*`/g, "\"\"");
}

function countChar(text, char) {
  return [...text].filter((current) => current === char).length;
}

function unique(values) {
  return [...new Set(values)];
}

function canonicalCycleKey(cycle) {
  return cycle.slice(0, -1).sort().join("|");
}

function normalizePath(value) {
  return value.replace(/\\/g, "/");
}

function escapeRegExp(value) {
  return value.replace(/[.+^${}()|[\]\\]/g, "\\$&");
}


function fail(rule, file, message, line = null) {
  issues.push({ severity: "error", rule, file, line, message });
}

function warn(rule, file, message, line = null) {
  issues.push({ severity: "warn", rule, file, line, message });
}

function report() {
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = issues.filter((issue) => issue.severity === "warn");
  console.log(`[quality-harness] root=${root}`);
  console.log(`[quality-harness] source=${sourceFiles.length} tests=${testFiles.length} issues=${issues.length}`);

  for (const issue of issues.sort(compareIssue)) {
    const location = issue.line ? `${issue.file}:${issue.line}` : issue.file;
    console.log(`${issue.severity.toUpperCase()} ${issue.rule} ${location} - ${issue.message}`);
  }

  if (errors.length > 0) {
    console.log(`[quality-harness] FAIL errors=${errors.length} warnings=${warnings.length}`);
    process.exitCode = 1;
    return;
  }

  console.log(`[quality-harness] PASS warnings=${warnings.length}`);
}

function compareIssue(left, right) {
  if (left.severity !== right.severity) {
    return left.severity === "error" ? -1 : 1;
  }
  return `${left.file}:${left.line ?? 0}:${left.rule}`.localeCompare(`${right.file}:${right.line ?? 0}:${right.rule}`);
}
