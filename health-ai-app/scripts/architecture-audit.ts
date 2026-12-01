import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

export const productionReplacements = {
  'src/application/accounts/mock.ts': 'src/application/accounts/productionMock.ts',
  'src/features/internal/InternalDiagnosticsScreen.tsx': 'src/features/internalDisabled.tsx',
  'src/features/nativeTest/NativeTestScreen.tsx': 'src/features/nativeTestDisabled.tsx',
  'src/features/photoTemp/PhotoTempPrototypeScreen.tsx': 'src/features/photoTemp/photoTempDisabled.tsx',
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

/** 导出的值与类型名；`export default` 记为 default。 */
function exportedNames(file: string): Set<string> {
  const source = ts.createSourceFile(file, ts.sys.readFile(file) ?? '', ts.ScriptTarget.Latest, true);
  const names = new Set<string>();
  for (const statement of source.statements) {
    const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) ?? [] : [];
    const exported = modifiers.some(m => m.kind === ts.SyntaxKind.ExportKeyword);
    const isDefault = modifiers.some(m => m.kind === ts.SyntaxKind.DefaultKeyword);
    if (ts.isExportAssignment(statement)) names.add('default');
    else if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) names.add(element.name.text);
    } else if (exported && isDefault) names.add('default');
    else if (exported && ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) if (ts.isIdentifier(declaration.name)) names.add(declaration.name.text);
    } else if (exported && (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement)
      || ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement)) && statement.name) names.add(statement.name.text);
  }
  return names;
}

/** 生产包里仍保留的 src 模块从 target 导入的名字；`import * as` 记为 '*'。 */
function namesImportedFrom(root: string, target: string): Set<string> {
  const wanted = new Set<string>();
  const replaced = new Set(Object.keys(productionReplacements).map(file => resolve(root, file)));
  for (const file of ts.sys.readDirectory(resolve(root, 'src'), ['.ts', '.tsx'])) {
    if (replaced.has(resolve(file))) continue;
    const ast = ts.createSourceFile(file, ts.sys.readFile(file) ?? '', ts.ScriptTarget.Latest, true);
    for (const statement of ast.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.importClause?.isTypeOnly) continue;
      const specifier = statement.moduleSpecifier.text;
      if (!specifier.startsWith('.') || resolve(dirname(file), specifier) !== target) continue;
      const clause = statement.importClause;
      if (!clause) continue;
      if (clause.name) wanted.add('default');
      const bindings = clause.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) wanted.add('*');
      else if (bindings) for (const element of bindings.elements) if (!element.isTypeOnly) wanted.add((element.propertyName ?? element.name).text);
    }
  }
  return wanted;
}

/**
 * Metro 按文件名把开发 / 测试模块换成生产桩（metro.config.js）。静态 import 分析会把桩判为孤儿，
 * 所以单独核对：每对源与替换文件都存在，metro.config.js 确实引用了替换文件，
 * 且生产包里仍保留的模块从源文件导入的每个名字，替换文件都有导出。
 * 缺了 productionTransportGate.ts 这类桩，生产包就会回落到真实实现或拿到 undefined。
 */
export function auditProductionReplacements(root: string): string[] {
  const problems: string[] = [];
  const metro = ts.sys.readFile(resolve(root, 'metro.config.js')) ?? '';
  for (const [source, replacement] of Object.entries(productionReplacements)) {
    const sourceFile = resolve(root, source);
    const replacementFile = resolve(root, replacement);
    if (!ts.sys.fileExists(sourceFile)) { problems.push(`${source}: production replacement source is missing`); continue; }
    if (!ts.sys.fileExists(replacementFile)) { problems.push(`${replacement}: production replacement for ${source} is missing`); continue; }
    if (!metro.includes(`'${replacement}'`)) problems.push(`metro.config.js: does not route ${source} to ${replacement}`);
    const provided = exportedNames(replacementFile);
    const wanted = namesImportedFrom(root, sourceFile);
    const missing = wanted.has('*') ? [...exportedNames(sourceFile)].filter(name => !provided.has(name))
      : [...wanted].filter(name => !provided.has(name));
    if (missing.length) problems.push(`${replacement}: missing exports imported from ${source}: ${missing.join(', ')}`);
  }
  return problems;
}

function unwrapExpr(expr: ts.Expression): ts.Expression {
  let current = expr;
  for (;;) {
    if (ts.isParenthesizedExpression(current)) current = current.expression;
    else if (
      ts.isNonNullExpression(current)
      || ts.isAsExpression(current)
      || ts.isTypeAssertionExpression(current)
      || ts.isSatisfiesExpression(current)
    ) current = current.expression;
    else return current;
  }
}

function expressionChain(expr: ts.Expression): string[] | null {
  const unwrapped = unwrapExpr(expr);
  if (ts.isIdentifier(unwrapped)) return [unwrapped.text];
  if (unwrapped.kind === ts.SyntaxKind.ThisKeyword) return ['this'];
  if (ts.isPropertyAccessExpression(unwrapped)) {
    const left = expressionChain(unwrapped.expression);
    return left ? [...left, unwrapped.name.text] : null;
  }
  return null;
}

function transactionReceiverChains(expr: ts.Expression): string[][] {
  const unwrapped = unwrapExpr(expr);
  if (ts.isConditionalExpression(unwrapped)) {
    return [...transactionReceiverChains(unwrapped.whenTrue), ...transactionReceiverChains(unwrapped.whenFalse)];
  }
  if (ts.isPropertyAccessExpression(unwrapped)) {
    return transactionReceiverChains(unwrapped.expression).map(chain => [...chain, unwrapped.name.text]);
  }
  const chain = expressionChain(unwrapped);
  return chain ? [chain] : [];
}

function bindingNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  const names: string[] = [];
  for (const element of name.elements) {
    if (ts.isBindingElement(element)) names.push(...bindingNames(element.name));
  }
  return names;
}

/**
 * 静态拦截事务回调内部（含具名回调，以及 await / Promise.all / 异步 helper 之后）直接引用外层 db 或其派生源句柄，
 * 或调用捕获了同一外层 db / 源句柄的同文件闭包函数/类方法（含传递闭包），防止单连接串行队列发生嵌套事务死锁。
 * 调用图严格按词法作用域绑定解析，不会合并不同作用域中的同名 helper。
 */
export function auditTransactionNestingSource(sourceLabel: string, contents: string): string[] {
  const ast = ts.createSourceFile(sourceLabel, contents, ts.ScriptTarget.Latest, true);
  const violations: string[] = [];
  const DB_METHODS = new Set(['execAsync', 'runAsync', 'getFirstAsync', 'getAllAsync', 'transaction', 'readTransaction']);
  const SCOPE_DERIVERS = new Set(['createDatabaseScope']);
  const WRAPPER_ALIASES = new Set(['asDatabaseScopeSource', 'guardDatabaseWithLease', 'instrumentCloudSyncWrites', 'registerDatabaseScope']);

  interface ClassInfo {
    id: number;
    methods: Map<string, FunctionInfo>;
  }
  interface DbReceiverRef {
    scope: Scope;
    chain: readonly string[];
    node: ts.Node;
    position: number;
  }
  interface FunctionInfo {
    id: number;
    name: string;
    node: ts.FunctionLikeDeclarationBase;
    bodyScope: Scope;
    dbReceiverRefs: DbReceiverRef[];
    calls: FunctionCall[];
  }
  interface FunctionCall {
    callee: FunctionInfo;
    site?: CallSite;
  }
  interface CallSite {
    args: readonly ts.Expression[];
    scope: Scope;
  }
  interface Binding {
    id: number;
    name: string;
    scope: Scope;
    fns: Set<FunctionInfo>;
    derivedDbKeyHistory: { position: number; key: string | null; conditional: boolean; node: ts.Node }[];
  }
  interface Scope {
    parent: Scope | null;
    bindings: Map<string, Binding>;
    thisKey: string;
    classInfo: ClassInfo | null;
  }

  let nextId = 1;
  const allFunctions: FunctionInfo[] = [];
  const fnInfoByNode = new Map<ts.Node, FunctionInfo>();
  const bindingById = new Map<number, Binding>();
  const fnAliasEdges = new Map<Binding, Set<Binding>>();
  const nodeScopes = new Map<ts.Node, Scope>();
  type RelationKind = 'derived' | 'alias' | 'prefixAlias';
  interface RelationOptions { defaultParameter?: string; assignment?: boolean }
  interface ReceiverRelation extends RelationOptions { from: string; to: string; kind: RelationKind }
  const receiverRelations: ReceiverRelation[] = [];
  const receiverKeys = new Set<string>();
  const reassignedReceivers = new Map<string, ts.Node[]>();
  const transactionCompletionPositions = new Map<number, { position: number; statement: ts.Statement }>();

  const addReceiverRelation = (kind: RelationKind, from: string, to: string, options?: RelationOptions): void => {
    if (from === to) return;
    receiverKeys.add(from);
    receiverKeys.add(to);
    receiverRelations.push({ from, to, kind, ...options });
  };

  const createScope = (parent: Scope | null, thisKey?: string, classInfo?: ClassInfo | null): Scope => ({
    parent,
    bindings: new Map(),
    thisKey: thisKey ?? parent?.thisKey ?? 'root',
    classInfo: classInfo !== undefined ? classInfo : (parent?.classInfo ?? null),
  });

  const declareBinding = (scope: Scope, name: string): Binding => {
    const existing = scope.bindings.get(name);
    if (existing) return existing;
    const binding: Binding = { id: nextId++, name, scope, fns: new Set(), derivedDbKeyHistory: [] };
    scope.bindings.set(name, binding);
    bindingById.set(binding.id, binding);
    return binding;
  };

  const addFnAlias = (dst: Binding, src: Binding): void => {
    if (dst === src) return;
    let set = fnAliasEdges.get(dst);
    if (!set) {
      set = new Set();
      fnAliasEdges.set(dst, set);
    }
    set.add(src);
  };

  const resolveThisMethod = (expr: ts.Expression, scope: Scope): FunctionInfo | null => {
    if (!scope.classInfo) return null;
    const unwrapped = unwrapExpr(expr);
    if (ts.isPropertyAccessExpression(unwrapped) && unwrapped.expression.kind === ts.SyntaxKind.ThisKeyword) {
      return scope.classInfo.methods.get(unwrapped.name.text) ?? null;
    }
    if (
      ts.isCallExpression(unwrapped)
      && ts.isPropertyAccessExpression(unwrapped.expression)
      && unwrapped.expression.name.text === 'bind'
      && ts.isPropertyAccessExpression(unwrapped.expression.expression)
      && unwrapped.expression.expression.expression.kind === ts.SyntaxKind.ThisKeyword
    ) {
      return scope.classInfo.methods.get(unwrapped.expression.expression.name.text) ?? null;
    }
    return null;
  };

  const recordFnBindingFromExpr = (scope: Scope, dst: Binding, expr: ts.Expression): void => {
    const init = unwrapExpr(expr);
    if (ts.isFunctionLike(init)) {
      dst.fns.add(registerFunctionInfo(dst.name, init, scope));
      return;
    }
    if (ts.isIdentifier(init)) {
      const src = resolveBinding(scope, init.text);
      if (src) addFnAlias(dst, src);
      return;
    }
    const methodInfo = resolveThisMethod(init, scope);
    if (methodInfo) dst.fns.add(methodInfo);
  };

  const resolveBinding = (scope: Scope, name: string): Binding | null => {
    for (let current: Scope | null = scope; current !== null; current = current.parent) {
      const found = current.bindings.get(name);
      if (found) return found;
    }
    return null;
  };

  const isLocalTo = (binding: Binding, boundary: Scope): boolean => {
    for (let current: Scope | null = binding.scope; current !== null; current = current.parent) {
      if (current === boundary) return true;
    }
    return false;
  };

  const setDerivedDbKey = (binding: Binding, key: string | null, node: ts.Node, conditional = false): void => {
    binding.derivedDbKeyHistory.push({ position: node.end, key, conditional, node });
  };
  const isConditionalAssignment = (node: ts.Node): boolean => {
    for (let current = node.parent; current && !ts.isFunctionLike(current); current = current.parent) {
      if (ts.isIfStatement(current) || ts.isConditionalExpression(current)) return true;
    }
    return false;
  };
  const receiverKey = (scope: Scope, chain: readonly string[]): string => {
    const root = chain[0]!;
    if (root === 'this') {
      return chain.length === 1 ? scope.thisKey : `${scope.thisKey}.${chain.slice(1).join('.')}`;
    }
    const binding = resolveBinding(scope, root);
    const rootKey = binding ? `b${binding.id}` : `u:${root}`;
    return chain.length === 1 ? rootKey : `${rootKey}.${chain.slice(1).join('.')}`;
  };

  const extractSourceFromExpr = (expr: ts.Expression): { chain: string[]; scoped: boolean } | null => {
    const unwrapped = unwrapExpr(expr);
    if (ts.isCallExpression(unwrapped)) {
      if (ts.isIdentifier(unwrapped.expression)) {
        const fnName = unwrapped.expression.text;
        const firstArg = unwrapped.arguments[0];
        if (firstArg && (SCOPE_DERIVERS.has(fnName) || WRAPPER_ALIASES.has(fnName))) {
          const inner = extractSourceFromExpr(firstArg);
          if (inner) return { chain: inner.chain, scoped: inner.scoped || SCOPE_DERIVERS.has(fnName) };
          const argChain = expressionChain(firstArg);
          if (argChain) return { chain: argChain, scoped: SCOPE_DERIVERS.has(fnName) };
        }
      } else if (
        ts.isPropertyAccessExpression(unwrapped.expression)
        && unwrapped.expression.name.text === 'openScope'
      ) {
        const inner = extractSourceFromExpr(unwrapped.expression.expression);
        if (inner) return { chain: inner.chain, scoped: true };
        const ownerChain = expressionChain(unwrapped.expression.expression);
        if (ownerChain) return { chain: ownerChain, scoped: true };
      }
      return null;
    }
    const chain = expressionChain(unwrapped);
    return chain ? { chain, scoped: false } : null;
  };

  const bindingPropertyName = (element: ts.BindingElement): string | undefined => {
    const name = element.propertyName ?? element.name;
    if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
  };
  const objectPropertyValue = (object: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined => {
    const property = object.properties.findLast(prop => ts.isSpreadAssignment(prop) || (prop.name
      && (ts.isComputedPropertyName(prop.name)
        || ((ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) && prop.name.text === name))));
    if (property && ts.isPropertyAssignment(property)) return property.initializer;
    if (property && ts.isShorthandPropertyAssignment(property)) return property.name;
  };

  const recordReceiverRelation = (scope: Scope, targetKey: string, expr: ts.Expression, options?: RelationOptions): void => {
    const unwrapped = unwrapExpr(expr);
    if (ts.isObjectLiteralExpression(unwrapped)) {
      const overriddenProps = new Set<string>();
      for (const prop of unwrapped.properties) {
        if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name)) {
          overriddenProps.add(prop.name.text);
          const source = extractSourceFromExpr(prop.initializer);
          if (source) {
            const sourceKey = receiverKey(scope, source.chain);
            const propKey = `${targetKey}.${prop.name.text}`;
            addReceiverRelation(source.scoped ? 'derived' : 'alias', propKey, sourceKey, options);
          }
        } else if (ts.isShorthandPropertyAssignment(prop)) {
          overriddenProps.add(prop.name.text);
          const propKey = `${targetKey}.${prop.name.text}`;
          addReceiverRelation('alias', propKey, receiverKey(scope, [prop.name.text]), options);
        }
      }
      for (const prop of unwrapped.properties) {
        if (ts.isSpreadAssignment(prop)) {
          const spreadChain = expressionChain(prop.expression);
          if (spreadChain && !overriddenProps.has('db')) {
            addReceiverRelation('alias', `${targetKey}.db`, `${receiverKey(scope, spreadChain)}.db`, options);
          }
        }
      }
      return;
    }
    const source = extractSourceFromExpr(unwrapped);
    if (!source) return;
    const sourceKey = receiverKey(scope, source.chain);
    addReceiverRelation(source.scoped ? 'derived' : 'prefixAlias', targetKey, sourceKey, options);
  };

  const recordReceiverWrite = (target: ts.Expression, write: ts.Node, scope: Scope): void => {
    const left = unwrapExpr(target);
    const chain = expressionChain(left);
    if (chain) {
      const key = receiverKey(scope, chain);
      const writes = reassignedReceivers.get(key);
      if (writes) writes.push(write);
      else reassignedReceivers.set(key, [write]);
    } else if (ts.isArrayLiteralExpression(left)) {
      for (const element of left.elements) recordReceiverWrite(element, write, scope);
    } else if (ts.isObjectLiteralExpression(left)) {
      for (const property of left.properties) {
        if (ts.isPropertyAssignment(property)) recordReceiverWrite(property.initializer, write, scope);
        else if (ts.isShorthandPropertyAssignment(property)) recordReceiverWrite(property.name, write, scope);
        else if (ts.isSpreadAssignment(property)) recordReceiverWrite(property.expression, write, scope);
      }
    } else if (ts.isSpreadElement(left)) {
      recordReceiverWrite(left.expression, write, scope);
    } else if (ts.isBinaryExpression(left) && left.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      recordReceiverWrite(left.left, write, scope);
    }
  };

  const possibleReceiverKeys = (scope: Scope, chain: readonly string[], position: number): string[] => {
    const root = chain[0]!;
    const binding = root === 'this' ? null : resolveBinding(scope, root);
    if (!binding) return [receiverKey(scope, chain)];
    let possibleKeys: (string | null)[] = [null];
    for (const entry of binding.derivedDbKeyHistory) {
      if (entry.position > position) break;
      if (entry.conditional) {
        if (!possibleKeys.includes(entry.key)) possibleKeys.push(entry.key);
      } else {
        possibleKeys = [entry.key];
      }
    }
    return [...new Set(possibleKeys.map(derivedKey => {
      const rootKey = derivedKey ?? `b${binding.id}`;
      return chain.length === 1 ? rootKey : `${rootKey}.${chain.slice(1).join('.')}`;
    }))];
  };
  const recordDbAlias = (
    binding: Binding,
    initializer: ts.Expression,
    scope: Scope,
    node: ts.Node,
    conditional: boolean,
  ): boolean => {
    const unwrapped = unwrapExpr(initializer);
    const expressions = ts.isConditionalExpression(unwrapped)
      ? [unwrapped.whenTrue, unwrapped.whenFalse]
      : [unwrapped];
    const sources = expressions.map(extractSourceFromExpr);
    if (sources.some(source => source === null)) return false;
    const keys = [...new Set(sources.flatMap(source => possibleReceiverKeys(scope, source!.chain, node.end)))];
    keys.forEach((key, index) => setDerivedDbKey(binding, key, node, conditional || index > 0));
    return keys.length > 0;
  };
  const executionReceiverKeys = (
    scope: Scope,
    chain: readonly string[],
    boundary: Scope,
    transactionPosition: number,
    accessPosition: number,
  ): string[] => {
    const root = chain[0]!;
    const binding = root === 'this' ? null : resolveBinding(scope, root);
    if (binding && isLocalTo(binding, boundary)) return possibleReceiverKeys(scope, chain, accessPosition);
    const keys = possibleReceiverKeys(scope, chain, transactionPosition);
    if (!binding) return keys;
    // A queued callback may run before or after later writes to a captured alias.
    // Keep call-site sources and add later sources unless a sequential await proves completion first.
    const completion = transactionCompletionPositions.get(transactionPosition);
    for (const entry of binding.derivedDbKeyHistory) {
      if (entry.position <= transactionPosition) continue;
      const writeStatement = completion && functionBodyStatement(entry.node);
      if (completion && writeStatement?.parent === completion.statement.parent
        && entry.position > completion.position) continue;
      const rootKey = entry.key ?? `b${binding.id}`;
      const key = chain.length === 1 ? rootKey : `${rootKey}.${chain.slice(1).join('.')}`;
      if (!keys.includes(key)) keys.push(key);
    }
    return keys;
  };
  const executionReceiverMatches = (
    scope: Scope,
    chain: readonly string[],
    boundary: Scope,
    transactionPosition: number,
    accessPosition: number,
    targetKey: string,
  ): boolean => executionReceiverKeys(
    scope, chain, boundary, transactionPosition, accessPosition,
  ).includes(targetKey);

  const createFunctionScope = (
    fnNode: ts.SignatureDeclarationBase,
    parentScope: Scope,
    classMemberOf: ClassInfo | null = null,
  ): Scope => {
    const isArrow = ts.isArrowFunction(fnNode);
    const thisKey = isArrow
      ? parentScope.thisKey
      : (classMemberOf ? `c${classMemberOf.id}` : `f${nextId++}`);
    const classInfo = isArrow ? parentScope.classInfo : classMemberOf;
    const fnScope = createScope(parentScope, thisKey, classInfo);
    nodeScopes.set(fnNode, fnScope);
    for (const param of fnNode.parameters) {
      for (const name of bindingNames(param.name)) declareBinding(fnScope, name);
    }
    return fnScope;
  };

  const registerFunctionInfo = (
    name: string,
    fnNode: ts.FunctionLikeDeclarationBase,
    parentScope: Scope,
    classMemberOf: ClassInfo | null = null,
  ): FunctionInfo => {
    const existing = fnInfoByNode.get(fnNode);
    if (existing) return existing;
    const bodyScope = createFunctionScope(fnNode, parentScope, classMemberOf);
    const info: FunctionInfo = {
      id: nextId++,
      name,
      node: fnNode,
      bodyScope,
      dbReceiverRefs: [],
      calls: [],
    };
    if (ts.isFunctionExpression(fnNode) && fnNode.name) {
      declareBinding(bodyScope, fnNode.name.text).fns.add(info);
    }
    fnInfoByNode.set(fnNode, info);
    allFunctions.push(info);
    return info;
  };

  const predeclareStatements = (statements: readonly ts.Statement[], scope: Scope): void => {
    for (const stmt of statements) {
      if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body) {
        const info = registerFunctionInfo(stmt.name.text, stmt, scope);
        declareBinding(scope, stmt.name.text).fns.add(info);
      } else if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          for (const name of bindingNames(decl.name)) declareBinding(scope, name);
          if (ts.isIdentifier(decl.name) && decl.initializer) {
            const init = unwrapExpr(decl.initializer);
            if (ts.isFunctionLike(init)) {
              const info = registerFunctionInfo(decl.name.text, init, scope);
              declareBinding(scope, decl.name.text).fns.add(info);
            }
          }
        }
      } else if (ts.isClassDeclaration(stmt) && stmt.name) {
        declareBinding(scope, stmt.name.text);
      }
    }
  };

  // 1. 构建完整词法作用域树并注册所有具名函数、变量绑定、类方法与句柄派生关系。
  const rootScope = createScope(null, 'root', null);
  nodeScopes.set(ast, rootScope);
  predeclareStatements(ast.statements, rootScope);

  const buildScopes = (node: ts.Node, scope: Scope): void => {
    if (ts.isTypeNode(node)) return;

    if (ts.isBlock(node) || ts.isModuleBlock(node)) {
      const blockScope = createScope(scope);
      nodeScopes.set(node, blockScope);
      predeclareStatements(node.statements, blockScope);
      for (const stmt of node.statements) buildScopes(stmt, blockScope);
      return;
    }

    if (ts.isCaseBlock(node)) {
      const caseScope = createScope(scope);
      nodeScopes.set(node, caseScope);
      for (const clause of node.clauses) predeclareStatements(clause.statements, caseScope);
      for (const clause of node.clauses) {
        if (ts.isCaseClause(clause)) buildScopes(clause.expression, caseScope);
        for (const stmt of clause.statements) buildScopes(stmt, caseScope);
      }
      return;
    }

    if (ts.isCatchClause(node)) {
      const catchScope = createScope(scope);
      nodeScopes.set(node, catchScope);
      if (node.variableDeclaration) {
        for (const name of bindingNames(node.variableDeclaration.name)) declareBinding(catchScope, name);
      }
      buildScopes(node.block, catchScope);
      return;
    }

    if (ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node)) {
      const loopScope = createScope(scope);
      nodeScopes.set(node, loopScope);
      if (node.initializer && ts.isVariableDeclarationList(node.initializer)) {
        for (const decl of node.initializer.declarations) {
          for (const name of bindingNames(decl.name)) declareBinding(loopScope, name);
        }
      }
      ts.forEachChild(node, child => buildScopes(child, loopScope));
      return;
    }

    if (ts.isClassLike(node)) {
      const classInfo: ClassInfo = { id: nextId++, methods: new Map() };
      const classScope = createScope(scope, `c${classInfo.id}`, classInfo);
      nodeScopes.set(node, classScope);
      if (node.name && ts.isClassExpression(node)) declareBinding(classScope, node.name.text);
      for (const member of node.members) {
        if (ts.isConstructorDeclaration(member) && member.body) {
          createFunctionScope(member, classScope, classInfo);
        } else if (ts.isMethodDeclaration(member) && member.body && ts.isIdentifier(member.name)) {
          const info = registerFunctionInfo(member.name.text, member, classScope, classInfo);
          classInfo.methods.set(member.name.text, info);
        } else if (ts.isPropertyDeclaration(member) && ts.isIdentifier(member.name) && member.initializer) {
          const init = unwrapExpr(member.initializer);
          if (ts.isFunctionLike(init)) {
            const info = registerFunctionInfo(member.name.text, init, classScope, classInfo);
            classInfo.methods.set(member.name.text, info);
          }
        }
      }
      for (const member of node.members) buildScopes(member, classScope);
      return;
    }

    if (ts.isFunctionLike(node)) {
      const fnScope = nodeScopes.get(node) ?? createFunctionScope(node, scope, null);
      for (const parameter of node.parameters) buildScopes(parameter, fnScope);
      if ('body' in node && node.body) buildScopes(node.body, fnScope);
      return;
    }

    if ((ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) && node.initializer) {
      if (ts.isIdentifier(node.name)) {
        const key = receiverKey(scope, [node.name.text]);
        recordReceiverRelation(scope, key, node.initializer, ts.isParameter(node) ? { defaultParameter: key } : undefined);
        const dst = resolveBinding(scope, node.name.text);
        if (dst) recordFnBindingFromExpr(scope, dst, node.initializer);
      } else if (ts.isObjectBindingPattern(node.name)) {
        const initializer = unwrapExpr(node.initializer);
        const initSource = extractSourceFromExpr(initializer);
        for (const el of node.name.elements) {
          if (!ts.isIdentifier(el.name) || el.dotDotDotToken) continue;
          const propName = bindingPropertyName(el);
          if (propName === undefined) continue;
          const localKey = receiverKey(scope, [el.name.text]);
          const options = ts.isParameter(node) ? { defaultParameter: localKey } : undefined;
          if (initSource) {
            const propKey = receiverKey(scope, [...initSource.chain, propName]);
            addReceiverRelation(initSource.scoped ? 'derived' : 'prefixAlias', localKey, propKey, options);
          } else if (ts.isObjectLiteralExpression(initializer)) {
            const value = objectPropertyValue(initializer, propName);
            if (value) recordReceiverRelation(scope, localKey, value, options);
          }
        }
      }
    }

    if (ts.isVariableDeclaration(node) && node.initializer) {
      const initializerChain = expressionChain(node.initializer);
      if (initializerChain && ts.isObjectBindingPattern(node.name)) {
        const bindDestructured = (name: ts.BindingName, chain: readonly string[]): void => {
          if (ts.isIdentifier(name)) {
            const binding = resolveBinding(scope, name.text);
            if (binding) setDerivedDbKey(binding, receiverKey(scope, chain), node);
            return;
          }
          if (!ts.isObjectBindingPattern(name)) return;
          for (const element of name.elements) {
            if (element.dotDotDotToken) continue;
            const property = element.propertyName ?? (ts.isIdentifier(element.name) ? element.name : null);
            if (property && (ts.isIdentifier(property) || ts.isStringLiteral(property))) {
              bindDestructured(element.name, [...chain, property.text]);
            }
          }
        };
        bindDestructured(node.name, initializerChain);
      }
    }

    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const initializer = unwrapExpr(node.initializer);
      const binding = resolveBinding(scope, node.name.text);
      if (binding && !recordDbAlias(binding, initializer, scope, node, false)) {
        let derivedKey: string | null = null;
        if (
          ts.isCallExpression(initializer)
          && ts.isIdentifier(initializer.expression)
          && initializer.expression.text === 'createDatabaseScope'
        ) {
          const source = initializer.arguments[0];
          const chain = source && ts.isExpression(source) ? expressionChain(source) : null;
          if (chain) derivedKey = receiverKey(scope, chain);
        } else if (ts.isObjectLiteralExpression(initializer)) {
          let spreadKey: string | null = null;
          for (const property of initializer.properties) {
            if (ts.isSpreadAssignment(property)) {
              const chain = expressionChain(property.expression);
              spreadKey = chain ? receiverKey(scope, chain) : null;
            } else if (
              spreadKey
              && ts.isPropertyAssignment(property)
              && ts.isIdentifier(property.name)
              && property.name.text === 'db'
            ) {
              const source = extractSourceFromExpr(property.initializer);
              if (source?.scoped && receiverKey(scope, source.chain) === `${spreadKey}.db`) derivedKey = spreadKey;
            }
          }
        }
        if (derivedKey) setDerivedDbKey(binding, derivedKey, node);
      }
    }

    if (ts.isPropertyDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      recordReceiverRelation(scope, receiverKey(scope, ['this', node.name.text]), node.initializer);
    }

    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
      && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      const left = unwrapExpr(node.left);
      const leftChain = expressionChain(left);
      const key = leftChain && receiverKey(scope, leftChain);
      recordReceiverWrite(left, node, scope);
      if (node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        if (ts.isIdentifier(left)) {
          const target = resolveBinding(scope, left.text);
          if (target) {
            recordFnBindingFromExpr(scope, target, node.right);
            recordDbAlias(target, node.right, scope, node, isConditionalAssignment(node));
          }
        }
        if (key) recordReceiverRelation(scope, key, node.right, { assignment: true });
      }
    }

    if (
      ts.isCallExpression(node)
      && ts.isIdentifier(node.expression)
      && node.expression.text === 'withDatabaseScope'
      && node.arguments.length >= 2
    ) {
      const source = extractSourceFromExpr(node.arguments[0]!);
      const cb = unwrapExpr(node.arguments[1]!);
      if (source && ts.isFunctionLike(cb) && cb.parameters[0] && ts.isIdentifier(cb.parameters[0].name)) {
        const fnScope = nodeScopes.get(cb) ?? createFunctionScope(cb, scope, null);
        addReceiverRelation('derived', receiverKey(fnScope, [cb.parameters[0].name.text]), receiverKey(scope, source.chain));
      }
    }

    if (ts.isPropertyAccessExpression(node)) {
      const chain = expressionChain(node);
      if (chain) receiverKeys.add(receiverKey(scope, chain));
    }
    ts.forEachChild(node, child => buildScopes(child, scope));
  };

  for (const stmt of ast.statements) buildScopes(stmt, rootScope);

  // 只合并已有路径：等价的父路径访问同名属性时，两个属性路径也等价。
  // 每轮减少等价类的数量，递归赋值（如 folder = folder.parent）也只会处理有限个路径。
  const properties: { key: string; parent: string; name: string }[] = [];
  for (const key of receiverKeys) {
    const dot = key.lastIndexOf('.');
    if (dot === -1) continue;
    const parent = key.slice(0, dot);
    receiverKeys.add(parent);
    properties.push({ key, parent, name: key.slice(dot + 1) });
  }
  const defaultParameters = new Set(receiverRelations.flatMap(({ defaultParameter }) => (
    defaultParameter === undefined ? [] : [defaultParameter]
  )));
  const originLookups = new Map<string, (key: string) => ReadonlySet<string>>();
  const functionBodyStatement = (node: ts.Node): ts.Node | undefined => {
    for (let current = node; current.parent; current = current.parent) {
      if (ts.isFunctionLike(current) || ts.isIterationStatement(current, false)) return undefined;
      if (ts.isBlock(current.parent) && ts.isFunctionLike(current.parent.parent)) return current;
    }
  };
  const transactionCompletionStatement = (node: ts.CallExpression, scope: Scope): ts.Statement | undefined => {
    if (ts.isAwaitExpression(node.parent)) {
      const statement = functionBodyStatement(node.parent);
      return statement && ts.isExpressionStatement(statement) ? statement : undefined;
    }
    if (!ts.isVariableDeclaration(node.parent) || !ts.isIdentifier(node.parent.name)) return undefined;
    const declaration = functionBodyStatement(node.parent);
    if (!declaration || !ts.isVariableStatement(declaration) || !ts.isBlock(declaration.parent)) return undefined;
    const binding = resolveBinding(scope, node.parent.name.text);
    if (!binding) return undefined;
    const statements = declaration.parent.statements;
    for (let index = statements.indexOf(declaration) + 1; index < statements.length; index++) {
      const statement = statements[index]!;
      if (!ts.isExpressionStatement(statement) || !ts.isAwaitExpression(statement.expression)) continue;
      const awaited = unwrapExpr(statement.expression.expression);
      if (!ts.isIdentifier(awaited) || resolveBinding(scope, awaited.text) !== binding) continue;
      const reassigned = reassignedReceivers.get(`b${binding.id}`)?.some(write => {
        const writeStatement = functionBodyStatement(write);
        return !writeStatement || writeStatement.parent !== declaration.parent || writeStatement.pos < statement.pos;
      });
      if (!reassigned) return statement;
    }
  };
  const possibleWritesAt = (point: ts.Node): Set<string> => {
    const statement = functionBodyStatement(point);
    const scope = statement && nodeScopes.get(statement.parent.parent);
    const possible = new Set<string>();
    for (const [key, writes] of reassignedReceivers) {
      const binding = key.startsWith('b') ? bindingById.get(Number(key.slice(1))) : undefined;
      // 只排除同一函数内、当前语句之后对局部绑定的写入。循环及跨函数写入仍视为可能发生。
      if (scope && statement && binding && isLocalTo(binding, scope) && writes.every(write => {
        const writeStatement = functionBodyStatement(write);
        return writeStatement?.parent === statement.parent && writeStatement.pos > statement.pos;
      })) continue;
      possible.add(key);
    }
    return possible;
  };
  const isReassigned = (key: string, possibleWrites: ReadonlySet<string>): boolean => {
    for (let end = key.length; end > 0; end = key.lastIndexOf('.', end - 1)) {
      if (possibleWrites.has(key.slice(0, end))) return true;
    }
    return false;
  };
  const receiverOriginsFor = (
    suppliedExecutors: ReadonlySet<string>, possibleWrites?: ReadonlySet<string>, overrides: readonly ReceiverRelation[] = [],
  ) => {
    const bypassed = JSON.stringify([
      [...suppliedExecutors].filter(key => defaultParameters.has(key)).sort(),
      possibleWrites && [...possibleWrites].sort(),
      overrides,
    ]);
    const cached = originLookups.get(bypassed);
    if (cached) return cached;

    const derivedParents = new Map<string, Set<string>>();
    const aliasLinks = new Map<string, Set<string>>();
    const prefixAliasParents = new Map<string, string>();
    const prefixAliasMembers = new Map<string, Set<string>>();
    const addEdge = (map: Map<string, Set<string>>, from: string, to: string): void => {
      const members = map.get(from);
      if (members) members.add(to);
      else map.set(from, new Set([to]));
    };
    const findPrefixAlias = (key: string): string => {
      let parent = prefixAliasParents.get(key);
      while (parent !== undefined) {
        key = parent;
        parent = prefixAliasParents.get(key);
      }
      return key;
    };
    const mergePrefixAliases = (a: string, b: string): boolean => {
      const rootA = findPrefixAlias(a);
      const rootB = findPrefixAlias(b);
      if (rootA === rootB) return false;
      prefixAliasParents.set(rootA, rootB);
      return true;
    };

    const overridden = new Set(overrides.map(relation => relation.from));
    const relations = overrides.length ? [...receiverRelations, ...overrides] : receiverRelations;
    for (const { from, to, kind, defaultParameter, assignment } of relations) {
      if (defaultParameter !== undefined && (suppliedExecutors.has(defaultParameter) || overridden.has(defaultParameter))) continue;
      if (possibleWrites && (assignment || isReassigned(from, possibleWrites))) continue;
      if (kind === 'derived') addEdge(derivedParents, from, to);
      else if (kind === 'prefixAlias') mergePrefixAliases(from, to);
      else {
        addEdge(aliasLinks, from, to);
        addEdge(aliasLinks, to, from);
      }
    }
    let propertyAliasesChanged = true;
    while (propertyAliasesChanged) {
      propertyAliasesChanged = false;
      const propertyByPrefix = new Map<string, string>();
      for (const { key, parent, name } of properties) {
        const property = `${findPrefixAlias(parent)}.${name}`;
        const match = propertyByPrefix.get(property);
        if (match === undefined) propertyByPrefix.set(property, key);
        else if (mergePrefixAliases(key, match)) propertyAliasesChanged = true;
      }
    }
    for (const key of receiverKeys) {
      const root = findPrefixAlias(key);
      if (root !== key) addEdge(prefixAliasMembers, root, key);
    }

    const lookup = (rootKey: string): ReadonlySet<string> => {
      const result = new Set<string>([rootKey]);
      const queue = [rootKey];
      for (const current of queue) {
        const enqueue = (next: string) => {
          if (!result.has(next)) {
            result.add(next);
            queue.push(next);
          }
        };
        for (const parent of derivedParents.get(current) ?? []) enqueue(parent);
        for (const alias of aliasLinks.get(current) ?? []) enqueue(alias);
        const aliasRoot = findPrefixAlias(current);
        if (aliasRoot !== current) enqueue(aliasRoot);
        else {
          for (const alias of prefixAliasMembers.get(current) ?? []) enqueue(alias);
        }
      }
      return result;
    };
    originLookups.set(bypassed, lookup);
    return lookup;
  };

  // 1.5 按词法绑定传播函数别名（如 const run = work / let run; run = work）。
  let fnAliasChanged = true;
  while (fnAliasChanged) {
    fnAliasChanged = false;
    for (const [dst, srcs] of fnAliasEdges.entries()) {
      for (const src of srcs) {
        for (const fn of src.fns) {
          if (!dst.fns.has(fn)) {
            dst.fns.add(fn);
            fnAliasChanged = true;
          }
        }
      }
    }
  }

  const argumentAt = (site: CallSite | undefined, index: number): ts.Expression | undefined | null => {
    if (!site || site.args.slice(0, index + 1).some(ts.isSpreadElement)) return null;
    const arg = site.args[index];
    if (!arg) return undefined;
    const expression = unwrapExpr(arg);
    if (ts.isVoidExpression(expression) || (ts.isIdentifier(expression) && expression.text === 'undefined'
      && !resolveBinding(site.scope, 'undefined'))) return undefined;
    return expression;
  };

  interface FunctionUses {
    sites: CallSite[];
    indirect: boolean;
  }
  interface ReceiverParameter {
    index: number;
    key: string;
    property: string;
  }
  interface TransactionCase {
    overrides: ReceiverRelation[];
    invocation?: { uses: FunctionUses; site?: CallSite };
  }
  const callbackParameters = new Map<Binding, { index: number; uses: FunctionUses }>();
  const receiverParameters = new Map<Scope, { uses: FunctionUses; parameters: ReceiverParameter[] }>();
  const usesByFunction = new Map<FunctionInfo, FunctionUses>();
  const isExported = (node: ts.Declaration): boolean => !!(ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export);
  const outerExpression = (expression: ts.Expression): ts.Expression => {
    let outer = expression;
    while (ts.isExpression(outer.parent) && unwrapExpr(outer.parent) === expression) outer = outer.parent;
    return outer;
  };
  for (const fn of allFunctions) {
    const { node, bodyScope } = fn;
    const expression = ts.isArrowFunction(node) || ts.isFunctionExpression(node) ? outerExpression(node) : node;
    const uses: FunctionUses = {
      sites: [],
      indirect: isExported(node) || (ts.isVariableDeclaration(expression.parent) && isExported(expression.parent)),
    };
    const parameters: ReceiverParameter[] = [];
    for (const [index, parameter] of node.parameters.entries()) {
      if (!parameter.initializer) continue;
      if (ts.isIdentifier(parameter.name)) {
        const binding = resolveBinding(bodyScope, parameter.name.text);
        if (!binding?.fns.size) continue;
        usesByFunction.set(fn, uses);
        callbackParameters.set(binding, { index, uses });
      } else if (ts.isObjectBindingPattern(parameter.name)) {
        for (const element of parameter.name.elements) {
          if (!ts.isIdentifier(element.name) || element.dotDotDotToken || element.initializer) continue;
          const key = receiverKey(bodyScope, [element.name.text]);
          const property = bindingPropertyName(element);
          if (property !== undefined && defaultParameters.has(key)) parameters.push({ index, key, property });
        }
      }
    }
    if (parameters.length) {
      usesByFunction.set(fn, uses);
      receiverParameters.set(bodyScope, { uses, parameters });
    }
  }
  // 只有能够覆盖的调用点才可以排除默认回调。函数作为值逸出时，仍需考虑默认回调。
  const indexCallableUses = (node: ts.Node, scope: Scope): void => {
    if (ts.isTypeNode(node)) return;
    const nextScope = nodeScopes.get(node) ?? scope;
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      const declaredName = 'name' in parent && parent.name === node
        && !ts.isShorthandPropertyAssignment(parent) && !ts.isExportSpecifier(parent);
      if (!declaredName) {
        const binding = resolveBinding(nextScope, node.text);
        for (const fn of binding?.fns ?? []) {
          const uses = usesByFunction.get(fn);
          if (!uses) continue;
          const reference = outerExpression(node);
          const use = reference.parent;
          if (ts.isCallExpression(use) && use.expression === reference) {
            uses.sites.push({ args: use.arguments, scope: nextScope });
          } else if (!(ts.isVariableDeclaration(use) && use.initializer === reference
            && ts.isIdentifier(use.name) && resolveBinding(nextScope, use.name.text) && !isExported(use))) {
            uses.indirect = true;
          }
        }
      }
    }
    ts.forEachChild(node, child => indexCallableUses(child, nextScope));
  };
  if (usesByFunction.size) indexCallableUses(ast, rootScope);

  const transactionCases = (scope: Scope): TransactionCase[] => {
    for (let current: Scope | null = scope; current; current = current.parent) {
      const entry = receiverParameters.get(current);
      if (!entry?.uses.sites.length) continue;
      const { uses, parameters } = entry;
      const cases: TransactionCase[] = uses.indirect ? [{ overrides: [], invocation: { uses } }] : [];
      // 按调用分别替换显式传入的属性，避免把不同调用的数据库来源合并。
      for (const site of uses.sites) {
        const overrides: ReceiverRelation[] = [];
        for (const { index, key, property } of parameters) {
          const argument = argumentAt(site, index);
          if (!argument || !ts.isObjectLiteralExpression(argument) || reassignedReceivers.has(key)) continue;
          const value = objectPropertyValue(argument, property);
          const source = value && extractSourceFromExpr(value);
          if (!source) continue;
          overrides.push({
            from: key, to: receiverKey(site.scope, source.chain), kind: source.scoped ? 'derived' : 'prefixAlias',
          });
        }
        cases.push({ overrides, invocation: { uses, site } });
      }
      return cases;
    }
    return [{ overrides: [] }];
  };

  const suppliedCallbacks = (expression: ts.Expression, scope: Scope): ts.FunctionLikeDeclarationBase[] => {
    if (ts.isFunctionLike(expression)) return [expression];
    if (!ts.isIdentifier(expression)) return [];
    const binding = resolveBinding(scope, expression.text);
    if (!binding?.fns.size) return [];
    const aliases = new Set([binding]);
    for (const alias of aliases) {
      if (reassignedReceivers.has(`b${alias.id}`) || callbackParameters.has(alias)) return [];
      for (const source of fnAliasEdges.get(alias) ?? []) aliases.add(source);
    }
    return [...binding.fns].map(fn => fn.node);
  };
  const callbackParameterFor = (binding: Binding) => {
    const aliases = new Set([binding]);
    for (const current of aliases) {
      const parameter = callbackParameters.get(current);
      if (parameter) return { binding: current, ...parameter };
      if (reassignedReceivers.has(`b${current.id}`)) break;
      const sources = fnAliasEdges.get(current);
      if (sources?.size === 1) for (const source of sources) aliases.add(source);
    }
  };
  const transactionCallbacks = (binding: Binding, invocation?: TransactionCase['invocation']): Set<ts.FunctionLikeDeclarationBase> => {
    const fallback = [...binding.fns].map(fn => fn.node);
    const parameter = callbackParameterFor(binding);
    if (!parameter) return new Set(fallback);
    const selected = invocation?.uses === parameter.uses ? invocation : undefined;
    const sites = selected ? (selected.site ? [selected.site] : []) : parameter.uses.sites;
    if (!sites.length) return new Set(fallback);
    const choices = new Set<ts.FunctionLikeDeclarationBase>();
    let mayUseDefault = (!selected && parameter.uses.indirect) || reassignedReceivers.has(`b${parameter.binding.id}`);
    for (const site of sites) {
      const argument = argumentAt(site, parameter.index);
      const supplied = argument ? suppliedCallbacks(argument, site.scope) : [];
      if (!supplied.length) mayUseDefault = true;
      for (const callback of supplied) choices.add(callback);
    }
    if (mayUseDefault) for (const callback of fallback) choices.add(callback);
    return choices;
  };

  const isOuterKey = (key: string, scope: Scope): boolean => {
    if (!key.startsWith('b')) return true;
    const dot = key.indexOf('.');
    const id = Number(dot === -1 ? key.slice(1) : key.slice(1, dot));
    const binding = bindingById.get(id);
    return !binding || !isLocalTo(binding, scope);
  };

  // 2. 收集函数内的 SQL 句柄和调用边，等到具体调用点再解析参数默认值。
  for (const fnInfo of allFunctions) {
    if (!fnInfo.node.body) continue;
    const scanFn = (node: ts.Node, scope: Scope): void => {
      if (ts.isTypeNode(node)) return;
      if (node !== fnInfo.node && ts.isFunctionLike(node)) {
        // 具名内部声明作为独立 FunctionInfo 分析，不把未调用的兄弟声明混入当前函数。
        if (fnInfoByNode.has(node)) return;
        const innerScope = nodeScopes.get(node) ?? scope;
        if ('body' in node && node.body) scanFn(node.body, innerScope);
        return;
      }
      const nextScope = node !== fnInfo.node ? (nodeScopes.get(node) ?? scope) : scope;
      if (ts.isCallExpression(node)) {
        if (ts.isPropertyAccessExpression(node.expression)) {
          const propName = node.expression.name.text;
          if (DB_METHODS.has(propName)) {
            const extracted = extractSourceFromExpr(node.expression.expression);
            if (extracted) {
              fnInfo.dbReceiverRefs.push({
                scope: nextScope, chain: extracted.chain, node, position: node.getStart(ast),
              });
            }
          }
          if (node.expression.expression.kind === ts.SyntaxKind.ThisKeyword && nextScope.classInfo) {
            const methodInfo = nextScope.classInfo.methods.get(propName);
            if (methodInfo) fnInfo.calls.push({ callee: methodInfo, site: { args: node.arguments, scope: nextScope } });
          }
        } else if (ts.isIdentifier(node.expression)) {
          const binding = resolveBinding(nextScope, node.expression.text);
          if (binding) {
            for (const callee of binding.fns) fnInfo.calls.push({ callee, site: { args: node.arguments, scope: nextScope } });
          }
        }
        // 把捕获外层 db 的闭包作为回调参数传入调用时（如 withLock(badClosure)），沿调用边传递。
        for (const arg of node.arguments) {
          if (ts.isIdentifier(arg)) {
            const binding = resolveBinding(nextScope, arg.text);
            if (binding) {
              for (const callee of binding.fns) fnInfo.calls.push({ callee });
            }
          }
        }
      }
      ts.forEachChild(node, child => scanFn(child, nextScope));
    };
    scanFn(fnInfo.node.body, fnInfo.bodyScope);
  }

  // 3. 检查每个 transaction / readTransaction 回调（含具名回调、派生源句柄与位置化别名）。
  const checkCallback = (
    receiver: readonly string[],
    transactionKey: string,
    callback: ts.FunctionLikeDeclarationBase,
    overrides: readonly ReceiverRelation[],
    transactionPosition: number,
  ) => {
    const receiverText = receiver.join('.');
    const callbackScope = nodeScopes.get(callback) ?? rootScope;
    const callbackExecutors = new Set<string>();
    const txParameter = callback.parameters[0]?.name;
    if (txParameter && ts.isIdentifier(txParameter)) callbackExecutors.add(receiverKey(callbackScope, [txParameter.text]));
    const originsFor = (supplied: ReadonlySet<string>, possibleWrites?: ReadonlySet<string>) => (
      receiverOriginsFor(supplied, possibleWrites, overrides)
    );
    const hitsForbidden = (receivers: ReadonlySet<string>, forbidden: ReadonlySet<string>): boolean => {
      for (const key of receivers) {
        if (forbidden.has(key)) return true;
      }
      return false;
    };
    const executionHitsForbidden = (
      scope: Scope,
      chain: readonly string[],
      boundary: Scope,
      accessNode: ts.Node,
      suppliedExecutors: ReadonlySet<string>,
      outerOnly: boolean,
    ): boolean => {
      const accessPosition = accessNode.getStart(ast);
      const root = chain[0]!;
      const binding = root === 'this' ? null : resolveBinding(scope, root);
      const possibleWrites = binding?.derivedDbKeyHistory.length ? possibleWritesAt(accessNode) : undefined;
      const lookup = originsFor(suppliedExecutors, possibleWrites);
      const forbidden = lookup(transactionKey);
      if (executionReceiverMatches(
        scope, chain, boundary, transactionPosition, accessPosition, transactionKey,
      ) && (!outerOnly || isOuterKey(transactionKey, boundary))) return true;
      for (const key of executionReceiverKeys(scope, chain, boundary, transactionPosition, accessPosition)) {
        for (const origin of lookup(key)) {
          if (forbidden.has(origin) && (!outerOnly || isOuterKey(origin, boundary))) return true;
        }
      }
      return false;
    };
    const isKnownExecutor = (
      value: ts.Expression, scope: Scope, executors: ReadonlySet<string>, forbidden: ReadonlySet<string>,
    ): boolean => {
      const chain = expressionChain(value);
      if (!chain) return false;
      const key = receiverKey(scope, chain);
      const possibleWrites = possibleWritesAt(value);
      if (isReassigned(key, possibleWrites)) return false;
      const origins = originsFor(defaultParameters, possibleWrites)(key);
      return !hitsForbidden(origins, forbidden)
        && [...origins].some(origin => executors.has(origin) && !isReassigned(origin, possibleWrites));
    };
    const closureHitsForbidden = (call: FunctionCall): boolean => {
      const queue = [{ call, executors: callbackExecutors, supplied: callbackExecutors }];
      const visited = new Set<string>();
      for (const { call: { callee, site }, executors, supplied } of queue) {
        const known = new Set(executors);
        const suppliedExecutors = new Set(supplied);
        const parameters = callee.node.parameters.map(({ name, initializer }) => ({
          key: ts.isIdentifier(name) ? receiverKey(callee.bodyScope, [name.text]) : null, initializer,
        }));
        for (const { key } of parameters) {
          if (!key) continue;
          known.delete(key);
          suppliedExecutors.delete(key);
        }
        const callerForbidden = originsFor(supplied)(transactionKey);
        // 默认值按参数顺序求值，后面的参数可以继承前面参数的事务执行器。
        for (const [index, { key, initializer }] of parameters.entries()) {
          if (!key) continue;
          const argument = argumentAt(site, index);
          if (argument && site && isKnownExecutor(argument, site.scope, executors, callerForbidden)) {
            known.add(key);
            suppliedExecutors.add(key);
          } else if (argument === undefined && initializer
            && isKnownExecutor(initializer, callee.bodyScope, known, originsFor(suppliedExecutors)(transactionKey))) {
            known.add(key);
          }
        }
        const context = `${callee.id}:${[...known].sort().join(',')}:${[...suppliedExecutors].sort().join(',')}`;
        if (visited.has(context)) continue;
        visited.add(context);

        for (const ref of callee.dbReceiverRefs) {
          if (executionHitsForbidden(
            ref.scope, ref.chain, callee.bodyScope, ref.node, suppliedExecutors, true,
          )) return true;
        }
        for (const next of callee.calls) queue.push({ call: next, executors: known, supplied: suppliedExecutors });
      }
      return false;
    };

    const visitBody = (node: ts.Node, scope: Scope): void => {
      if (ts.isTypeNode(node)) return;
      if (node !== callback && ts.isFunctionLike(node) && fnInfoByNode.has(node)) {
        // 具名局部声明只在其被调用或作为回调传入时检查，避免与局部合法同名声明冲突或重复告警。
        return;
      }
      const nextScope = node !== callback ? (nodeScopes.get(node) ?? scope) : scope;
      if (ts.isCallExpression(node)) {
        if (ts.isIdentifier(node.expression)) {
          const binding = resolveBinding(nextScope, node.expression.text);
          if (binding && [...binding.fns].some(callee => closureHitsForbidden({
            callee, site: { args: node.arguments, scope: nextScope },
          }))) {
            const line = ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1;
            violations.push(`${sourceLabel}:${line} closure "${node.expression.text}()" accesses outer "${receiverText}" inside transaction callback; pass tx instead`);
            return;
          }
        } else if (
          ts.isPropertyAccessExpression(node.expression)
          && node.expression.expression.kind === ts.SyntaxKind.ThisKeyword
          && nextScope.classInfo
        ) {
          const methodName = node.expression.name.text;
          const methodInfo = nextScope.classInfo.methods.get(methodName);
          if (methodInfo && closureHitsForbidden({
            callee: methodInfo, site: { args: node.arguments, scope: nextScope },
          })) {
            const line = ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1;
            violations.push(`${sourceLabel}:${line} method "this.${methodName}()" accesses outer "${receiverText}" inside transaction callback; pass tx instead`);
            return;
          }
        }
        for (const arg of node.arguments) {
          if (ts.isIdentifier(arg)) {
            const binding = resolveBinding(nextScope, arg.text);
            if (binding && [...binding.fns].some(callee => closureHitsForbidden({ callee }))) {
              const line = ast.getLineAndCharacterOfPosition(arg.getStart(ast)).line + 1;
              violations.push(`${sourceLabel}:${line} closure "${arg.text}" accesses outer "${receiverText}" inside transaction callback; pass tx instead`);
              return;
            }
          }
        }
      }
      if (ts.isExpression(node)) {
        const chain = expressionChain(node);
        if (chain) {
          const parent = node.parent;
          const isPropertyName = ts.isPropertyAccessExpression(parent) && parent.name === node;
          const isPropertyKey = ts.isPropertyAssignment(parent) && parent.name === node;
          const isDeclarationName = ts.isVariableDeclaration(parent) && parent.name === node;
          if (!isPropertyName && !isPropertyKey && !isDeclarationName && executionHitsForbidden(
            nextScope, chain, callbackScope, node, callbackExecutors, false,
          )) {
            const line = ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1;
            const accessedText = chain.join('.');
            const relation = accessedText === receiverText
              ? `outer "${receiverText}"`
              : `source "${accessedText}" of "${receiverText}"`;
            violations.push(`${sourceLabel}:${line} nested ${relation} access inside transaction callback; use the tx executor instead`);
            return;
          }
        }
      }
      ts.forEachChild(node, child => visitBody(child, nextScope));
    };

    if (callback.body) visitBody(callback.body, callbackScope);
  };

  const transactionReceiverSources = (expr: ts.Expression): { chain: string[]; scoped: boolean }[] => {
    const unwrapped = unwrapExpr(expr);
    if (ts.isConditionalExpression(unwrapped)) {
      return [
        ...transactionReceiverSources(unwrapped.whenTrue),
        ...transactionReceiverSources(unwrapped.whenFalse),
      ];
    }
    const extracted = extractSourceFromExpr(unwrapped);
    if (extracted) return [extracted];
    return transactionReceiverChains(unwrapped).map(chain => ({ chain, scoped: false }));
  };

  const walk = (node: ts.Node, scope: Scope): void => {
    if (ts.isTypeNode(node)) return;
    const nextScope = nodeScopes.get(node) ?? scope;
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      if (method === 'transaction' || method === 'readTransaction') {
        const receivers = transactionReceiverSources(node.expression.expression);
        const rawCallback = node.arguments[0];
        if (receivers.length > 0 && rawCallback) {
          const callback = unwrapExpr(rawCallback);
          const transactionPosition = node.getStart(ast);
          const completionStatement = transactionCompletionStatement(node, nextScope);
          if (completionStatement) transactionCompletionPositions.set(transactionPosition, {
            position: completionStatement.end, statement: completionStatement,
          });
          for (const { chain: receiver } of receivers) {
            const targetKeys = possibleReceiverKeys(nextScope, receiver, transactionPosition);
            for (const transactionKey of targetKeys) {
              for (const { overrides, invocation } of transactionCases(nextScope)) {
                if (ts.isFunctionLike(callback)) {
                  checkCallback(receiver, transactionKey, callback, overrides, transactionPosition);
                } else if (ts.isIdentifier(callback)) {
                  const binding = resolveBinding(nextScope, callback.text);
                  if (binding) {
                    for (const target of transactionCallbacks(binding, invocation)) {
                      checkCallback(receiver, transactionKey, target, overrides, transactionPosition);
                    }
                  }
                } else {
                  const methodInfo = resolveThisMethod(callback, nextScope);
                  if (methodInfo) {
                    checkCallback(receiver, transactionKey, methodInfo.node, overrides, transactionPosition);
                  }
                }
              }
            }
          }
        }
      }
    }
    ts.forEachChild(node, child => walk(child, nextScope));
  };
  walk(ast, rootScope);
  return [...new Set(violations)];
}

export function auditTransactionNesting(root: string): string[] {
  const violations: string[] = [];
  for (const file of ts.sys.readDirectory(resolve(root, 'src'), ['.ts', '.tsx']).sort()) {
    const label = relative(root, file).split(sep).join('/');
    const contents = ts.sys.readFile(file);
    if (contents !== undefined) violations.push(...auditTransactionNestingSource(label, contents));
  }
  return violations;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const violations = [
    ...auditArchitecture(root),
    ...auditProductionReplacements(root),
    ...auditTransactionNesting(root),
  ];
  if (violations.length) {
    process.stderr.write(violations.join('\n') + '\n');
    process.exitCode = 1;
  } else {
    process.stdout.write('Architecture audit passed (Features and Persistence boundaries, production replacements, transaction nesting)\n');
  }
}
