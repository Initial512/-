import { relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

export const productionReplacements = {
  'src/features/internal/InternalDiagnosticsScreen.tsx': 'src/features/internalDisabled.tsx',
  'src/features/nativeTest/NativeTestScreen.tsx': 'src/features/nativeTestDisabled.tsx',
  'src/features/photoTemp/PhotoTempPrototypeScreen.tsx': 'src/features/photoTemp/photoTempDisabled.tsx',
  'src/infrastructure/deepseek/transportGate.ts': 'src/infrastructure/deepseek/productionTransportGate.ts',
} as const;

const rules = [
  { source: 'src/features/', forbidden: ['src/app/', 'src/infrastructure/'] },
  { source: 'src/infrastructure/persistence/', forbidden: ['src/app/'] },
];

function moduleReference(node: ts.Node): ts.Expression | ts.TypeNode | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (ts.isExternalModuleReference(node)) return node.expression;
  if (ts.isImportTypeNode(node)) return ts.isLiteralTypeNode(node.argument) ? node.argument.literal : node.argument;
  if (ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
    return node.arguments[0] ?? node.expression;
  }
}

export function auditArchitecture(root: string): string[] {
  const configPath = resolve(root, 'tsconfig.json');
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root, undefined, configPath);
  const errors = [config.error, ...parsed.errors].filter(error => error !== undefined);
  if (errors.length) throw new Error(errors.map(error => ts.flattenDiagnosticMessageText(error.messageText, '\n')).join('\n'));

  const localPath = (file: string) => relative(root, file).split(sep).join('/');
  const violations: string[] = [];
  // Check native and platform-specific variants as well as the TypeScript default.
  const resolvers = ['', '.android', '.ios', '.web'].map(platform => {
    const options = platform ? {...parsed.options, moduleSuffixes: [platform, '.native', ...(parsed.options.moduleSuffixes ?? [''])]} : parsed.options;
    const cache = ts.createModuleResolutionCache(root, file => ts.sys.useCaseSensitiveFileNames ? file : file.toLowerCase(), options);
    return (specifier: string, file: string) => ts.resolveModuleName(specifier, file, options, ts.sys, cache).resolvedModule?.resolvedFileName;
  });
  for (const file of ts.sys.readDirectory(resolve(root, 'src'), ['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs']).sort()) {
    const source = localPath(file);
    const rule = rules.find(rule => source.startsWith(rule.source));
    if (!rule || Object.hasOwn(productionReplacements, source)) continue;
    const contents = ts.sys.readFile(file);
    if (contents === undefined) throw new Error(`Cannot read ${source}`);
    const ast = ts.createSourceFile(file, contents, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      const ref = moduleReference(node);
      if (ref) {
        const line = ast.getLineAndCharacterOfPosition(ref.getStart(ast)).line + 1;
        if (!ts.isStringLiteralLike(ref)) {
          violations.push(`${source}:${line} ${rule.source} → unresolved: use a literal module specifier so the architecture guard can resolve it`);
        } else {
          const targets = new Set(resolvers.map(resolveModule => resolveModule(ref.text, file)).filter(target => target !== undefined).map(localPath));
          for (const target of targets) {
            const boundary = rule.forbidden.find(prefix => target.startsWith(prefix));
            if (boundary) violations.push(`${source}:${line} ${rule.source} → ${boundary}: forbidden dependency "${ref.text}" resolves to ${target}`);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);
  }
  return violations;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const violations = auditArchitecture(fileURLToPath(new URL('..', import.meta.url)));
  if (violations.length) {
    process.stderr.write(violations.join('\n') + '\n');
    process.exitCode = 1;
  } else {
    process.stdout.write('Architecture audit passed (Features and Persistence boundaries)\n');
  }
}
