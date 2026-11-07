import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

export const productionReplacements = {
  'src/features/internal/InternalDiagnosticsScreen.tsx': 'src/features/internalDisabled.tsx',
  'src/features/nativeTest/NativeTestScreen.tsx': 'src/features/nativeTestDisabled.tsx',
  'src/features/photoTemp/PhotoTempPrototypeScreen.tsx': 'src/features/photoTemp/photoTempDisabled.tsx',
  'src/infrastructure/deepseek/transportGate.ts': 'src/infrastructure/deepseek/productionTransportGate.ts',
} as const;

const featureLayer = 'src/features/';
type FeatureExit = 'within-features' | 'application' | 'other';

const rules = [
  { source: featureLayer, forbidden: ['src/app/', 'src/infrastructure/'] },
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
  const extensions = ['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs'];
  const aliases = Object.keys(parsed.options.paths ?? {});
  const matchesAlias = (specifier: string) => aliases.some(pattern => {
    const star = pattern.indexOf('*');
    if (star === -1) return pattern === specifier;
    const prefix = pattern.slice(0, star);
    const suffix = pattern.slice(star + 1);
    return specifier.length >= prefix.length + suffix.length && specifier.startsWith(prefix) && specifier.endsWith(suffix);
  });
  const resolvers = ['', '.android', '.ios', '.web', '.native'].map(platform => {
    const suffixes = parsed.options.moduleSuffixes ?? [''];
    const options = platform ? {...parsed.options, moduleSuffixes: [...new Set([platform, '.native', ...suffixes])]} : parsed.options;
    const cache = ts.createModuleResolutionCache(root, file => ts.sys.useCaseSensitiveFileNames ? file : file.toLowerCase(), options);
    return (specifier: string, file: string) => ts.resolveModuleName(specifier, file, options, ts.sys, cache).resolvedModule;
  });

  type Edge = { line: number; specifier: string; target: string } | { line: number; error: string };
  const graph = new Map<string, Edge[]>();
  function edges(source: string): Edge[] {
    const cached = graph.get(source);
    if (cached) return cached;
    const result: Edge[] = [];
    graph.set(source, result);
    const file = resolve(root, source);
    const contents = ts.sys.readFile(file);
    if (contents === undefined) throw new Error(`Cannot read ${source}`);
    const ast = ts.createSourceFile(file, contents, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      const ref = moduleReference(node);
      if (ref) {
        const line = ast.getLineAndCharacterOfPosition(ref.getStart(ast)).line + 1;
        if (!ts.isStringLiteralLike(ref)) {
          result.push({line, error: 'use a literal module specifier so the architecture guard can resolve it'});
        } else {
          const specifier = ref.text;
          const relativeRequest = /^\.{1,2}(?:\/|$)/.test(specifier) || isAbsolute(specifier);
          const targets = resolvers.map(resolveModule => resolveModule(specifier, file)).filter(target => target !== undefined);
          const baseUrl = parsed.options.baseUrl;
          const firstSegment = specifier.split('/')[0]!;
          const baseUrlRequest = !relativeRequest && baseUrl !== undefined &&
            ts.sys.directoryExists(resolve(baseUrl, firstSegment));
          if (!targets.length && (relativeRequest || matchesAlias(specifier) || baseUrlRequest || specifier.startsWith('#'))) {
            // Metro also accepts concrete assets that are outside the TypeScript module graph.
            const asset = relativeRequest && /\.(?:png|jpe?g|gif|webp|ttf|otf|json)$/i.test(specifier) &&
              ts.sys.fileExists(resolve(dirname(file), specifier));
            if (!asset) result.push({line, error: `unresolved internal dependency "${specifier}"`});
          }
          const localTargets = new Set(targets.filter(target => !target.isExternalLibraryImport)
            .map(target => localPath(target.resolvedFileName))
            .filter(target => !target.startsWith('../') && !target.split('/').includes('node_modules')));
          for (const target of localTargets) {
            const replacement = productionReplacements[target as keyof typeof productionReplacements] ?? target;
            if (extensions.some(ext => replacement.endsWith(ext))) result.push({line, specifier, target: replacement});
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);
    return result;
  }

  for (const file of ts.sys.readDirectory(resolve(root, 'src'), extensions).sort()) {
    const entry = localPath(file);
    const rule = rules.find(rule => entry.startsWith(rule.source));
    if (!rule || Object.hasOwn(productionReplacements, entry)) continue;
    const initialExit: FeatureExit = rule.source === featureLayer ? 'within-features' : 'other';
    // The same module can be reached through both an approved entry and a bypass.
    const visited = new Set([`${initialExit}:${entry}`]);
    const pending: {source: string; chain: string[]; exit: FeatureExit}[] = [
      {source: entry, chain: [], exit: initialExit},
    ];
    for (const {source, chain, exit} of pending) {
      for (const edge of edges(source)) {
        const location = `${source}:${edge.line}`;
        const suffix = chain.length ? `; chain: ${[...chain, location, 'target' in edge ? edge.target : '(unresolved)'].join(' → ')}` : '';
        if ('error' in edge) {
          violations.push(`${location} ${rule.source} → unresolved: ${edge.error}${suffix}`);
          continue;
        }
        const nextExit = exit === 'within-features' && !edge.target.startsWith(featureLayer)
          ? (edge.target.startsWith('src/application/') ? 'application' : 'other')
          : exit;
        const boundary = rule.forbidden.find(prefix => edge.target.startsWith(prefix) &&
          !(prefix === 'src/infrastructure/' && nextExit === 'application'));
        if (boundary) {
          violations.push(`${location} ${rule.source} → ${boundary}: forbidden dependency "${edge.specifier}" resolves to ${edge.target}${suffix}`);
          continue;
        }
        const key = `${nextExit}:${edge.target}`;
        if (!visited.has(key)) {
          visited.add(key);
          pending.push({source: edge.target, chain: [...chain, location], exit: nextExit});
        }
      }
    }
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
