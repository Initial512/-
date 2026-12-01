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

function expressionChain(expr: ts.Expression): string[] | null {
  if (ts.isParenthesizedExpression(expr)) return expressionChain(expr.expression);
  if (ts.isNonNullExpression(expr) || ts.isAsExpression(expr) || ts.isTypeAssertionExpression(expr)) return expressionChain(expr.expression);
  if (ts.isIdentifier(expr)) return [expr.text];
  if (expr.kind === ts.SyntaxKind.ThisKeyword) return ['this'];
  if (ts.isPropertyAccessExpression(expr)) {
    const left = expressionChain(expr.expression);
    return left ? [...left, expr.name.text] : null;
  }
  return null;
}

function transactionReceiverChains(expr: ts.Expression): string[][] {
  if (ts.isParenthesizedExpression(expr) || ts.isNonNullExpression(expr) || ts.isAsExpression(expr) || ts.isTypeAssertionExpression(expr)) {
    return transactionReceiverChains(expr.expression);
  }
  if (ts.isConditionalExpression(expr)) {
    return [...transactionReceiverChains(expr.whenTrue), ...transactionReceiverChains(expr.whenFalse)];
  }
  if (ts.isPropertyAccessExpression(expr)) {
    return transactionReceiverChains(expr.expression).map(chain => [...chain, expr.name.text]);
  }
  const chain = expressionChain(expr);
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
 * 静态拦截事务回调内部（含 await / Promise.all / 异步 helper 之后）直接引用外层 db，
 * 或调用捕获了同一外层 db 的同文件闭包函数/类方法（含传递闭包），防止单连接串行队列发生嵌套事务死锁。
 * 调用图严格按词法作用域绑定解析，不会合并不同作用域中的同名 helper。
 */
export function auditTransactionNestingSource(sourceLabel: string, contents: string): string[] {
  const ast = ts.createSourceFile(sourceLabel, contents, ts.ScriptTarget.Latest, true);
  const violations: string[] = [];
  const DB_METHODS = new Set(['execAsync', 'runAsync', 'getFirstAsync', 'getAllAsync', 'transaction', 'readTransaction']);

  interface ClassInfo {
    id: number;
    methods: Map<string, FunctionInfo>;
  }
  interface DbReceiverRef {
    scope: Scope;
    chain: readonly string[];
    position: number;
  }
  interface FunctionInfo {
    id: number;
    name: string;
    node: ts.FunctionLikeDeclarationBase;
    bodyScope: Scope;
    directDbReceivers: Set<string>;
    directDbReceiverRefs: DbReceiverRef[];
    callees: Set<FunctionInfo>;
  }
  interface Binding {
    id: number;
    name: string;
    scope: Scope;
    fns: Set<FunctionInfo>;
    derivedDbKey: string | null;
    derivedDbKeyHistory: { position: number; key: string | null; conditional: boolean }[];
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
  const nodeScopes = new Map<ts.Node, Scope>();

  const createScope = (parent: Scope | null, thisKey?: string, classInfo?: ClassInfo | null): Scope => ({
    parent,
    bindings: new Map(),
    thisKey: thisKey ?? parent?.thisKey ?? 'root',
    classInfo: classInfo !== undefined ? classInfo : (parent?.classInfo ?? null),
  });

  const declareBinding = (scope: Scope, name: string): Binding => {
    const existing = scope.bindings.get(name);
    if (existing) return existing;
    const binding: Binding = { id: nextId++, name, scope, fns: new Set(), derivedDbKey: null, derivedDbKeyHistory: [] };
    scope.bindings.set(name, binding);
    return binding;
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

  const setDerivedDbKey = (binding: Binding, key: string | null, position: number, conditional = false): void => {
    binding.derivedDbKey = key;
    binding.derivedDbKeyHistory.push({ position, key, conditional });
  };
  const isConditionalAssignment = (node: ts.Node): boolean => {
    for (let current = node.parent; current && !ts.isFunctionLike(current); current = current.parent) {
      if (ts.isIfStatement(current) || ts.isConditionalExpression(current)) return true;
    }
    return false;
  };
  const receiverKey = (scope: Scope, chain: readonly string[], position?: number): string => {
    const root = chain[0]!;
    if (root === 'this') {
      return chain.length === 1 ? scope.thisKey : `${scope.thisKey}.${chain.slice(1).join('.')}`;
    }
    const binding = resolveBinding(scope, root);
    let derivedKey = binding?.derivedDbKey ?? null;
    if (binding && position !== undefined) {
      derivedKey = null;
      for (const entry of binding.derivedDbKeyHistory) {
        if (entry.position > position) break;
        derivedKey = entry.key;
      }
    }
    const rootKey = derivedKey ?? (binding ? `b${binding.id}` : `u:${root}`);
    return chain.length === 1 ? rootKey : `${rootKey}.${chain.slice(1).join('.')}`;
  };
  const possibleReceiverKeys = (scope: Scope, chain: readonly string[], position: number): string[] => {
    const root = chain[0]!;
    const binding = root === 'this' ? null : resolveBinding(scope, root);
    if (!binding) return [receiverKey(scope, chain, position)];
    let possibleKeys: (string | null)[] = [null];
    for (const entry of binding.derivedDbKeyHistory) {
      if (entry.position > position) break;
      if (entry.conditional) {
        if (!possibleKeys.includes(entry.key)) possibleKeys.push(entry.key);
      } else {
        possibleKeys = [entry.key];
      }
    }
    return possibleKeys.map(derivedKey => {
      const rootKey = derivedKey ?? `b${binding.id}`;
      return chain.length === 1 ? rootKey : `${rootKey}.${chain.slice(1).join('.')}`;
    });
  };
  const recordDbAlias = (
    binding: Binding,
    initializer: ts.Expression,
    scope: Scope,
    position: number,
    conditional: boolean,
  ): boolean => {
    const expressions = ts.isConditionalExpression(initializer)
      ? [initializer.whenTrue, initializer.whenFalse]
      : [initializer];
    const chains = expressions.map(expressionChain);
    if (chains.some(chain => chain === null)) return false;
    const keys = [...new Set(chains.flatMap(chain => possibleReceiverKeys(scope, chain!, position)))];
    keys.forEach((key, index) => setDerivedDbKey(binding, key, position, conditional || index > 0));
    return keys.length > 0;
  };
  const executionReceiverMatches = (
    scope: Scope,
    chain: readonly string[],
    boundary: Scope,
    transactionPosition: number,
    accessPosition: number,
    targetKey: string,
  ): boolean => {
    const root = chain[0]!;
    const binding = root === 'this' ? null : resolveBinding(scope, root);
    const position = binding && isLocalTo(binding, boundary) ? accessPosition : transactionPosition;
    return possibleReceiverKeys(scope, chain, position).includes(targetKey);
  };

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
      directDbReceivers: new Set(),
      directDbReceiverRefs: [],
      callees: new Set(),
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
          if (ts.isIdentifier(decl.name) && decl.initializer && ts.isFunctionLike(decl.initializer)) {
            const info = registerFunctionInfo(decl.name.text, decl.initializer, scope);
            declareBinding(scope, decl.name.text).fns.add(info);
          }
        }
      } else if (ts.isClassDeclaration(stmt) && stmt.name) {
        declareBinding(scope, stmt.name.text);
      }
    }
  };

  // 1. 构建完整词法作用域树并注册所有具名函数、变量绑定与类方法。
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
        if (ts.isMethodDeclaration(member) && member.body && ts.isIdentifier(member.name)) {
          const info = registerFunctionInfo(member.name.text, member, classScope, classInfo);
          classInfo.methods.set(member.name.text, info);
        } else if (
          ts.isPropertyDeclaration(member)
          && ts.isIdentifier(member.name)
          && member.initializer
          && ts.isFunctionLike(member.initializer)
        ) {
          const info = registerFunctionInfo(member.name.text, member.initializer, classScope, classInfo);
          classInfo.methods.set(member.name.text, info);
        }
      }
      for (const member of node.members) buildScopes(member, classScope);
      return;
    }

    if (ts.isFunctionLike(node)) {
      if ('body' in node && node.body) {
        const fnScope = nodeScopes.get(node) ?? createFunctionScope(node, scope, null);
        buildScopes(node.body, fnScope);
      }
      return;
    }

    if (ts.isVariableDeclaration(node) && node.initializer) {
      const initializerChain = expressionChain(node.initializer);
      if (initializerChain && ts.isObjectBindingPattern(node.name)) {
        const bindDestructured = (name: ts.BindingName, chain: readonly string[]): void => {
          if (ts.isIdentifier(name)) {
            const binding = resolveBinding(scope, name.text);
            if (binding) setDerivedDbKey(binding, receiverKey(scope, chain), node.end);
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
      const initializer = node.initializer;
      const binding = resolveBinding(scope, node.name.text);
      if (binding && !recordDbAlias(binding, initializer, scope, node.end, false)) {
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
              && ts.isCallExpression(property.initializer)
              && ts.isIdentifier(property.initializer.expression)
              && property.initializer.expression.text === 'createDatabaseScope'
            ) {
              const source = property.initializer.arguments[0];
              const chain = source && ts.isExpression(source) ? expressionChain(source) : null;
              if (chain && receiverKey(scope, chain) === `${spreadKey}.db`) derivedKey = spreadKey;
            }
          }
        }
        if (derivedKey) setDerivedDbKey(binding, derivedKey, node.end);
      }
    }

    if (
      ts.isBinaryExpression(node)
      && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isIdentifier(node.left)
    ) {
      const binding = resolveBinding(scope, node.left.text);
      if (binding) recordDbAlias(binding, node.right, scope, node.end, isConditionalAssignment(node));
    }

    if (
      ts.isBinaryExpression(node)
      && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isIdentifier(node.left)
      && ts.isFunctionLike(node.right)
    ) {
      const target = resolveBinding(scope, node.left.text);
      if (target) {
        const info = registerFunctionInfo(node.left.text, node.right, scope);
        target.fns.add(info);
      }
    }

    ts.forEachChild(node, child => buildScopes(child, scope));
  };

  for (const stmt of ast.statements) buildScopes(stmt, rootScope);

  // 2. 分析每个具名函数/类方法体内的外层 db 访问和按词法绑定解析的调用边。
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
            const chain = expressionChain(node.expression.expression);
            if (chain) {
              const root = chain[0]!;
              if (root === 'this') {
                fnInfo.directDbReceivers.add(receiverKey(nextScope, chain));
              } else {
                const binding = resolveBinding(nextScope, root);
                if (!binding || !isLocalTo(binding, fnInfo.bodyScope)) {
                  fnInfo.directDbReceiverRefs.push({ scope: nextScope, chain, position: node.getStart(ast) });
                }
              }
            }
          }
          if (node.expression.expression.kind === ts.SyntaxKind.ThisKeyword && nextScope.classInfo) {
            const methodInfo = nextScope.classInfo.methods.get(propName);
            if (methodInfo) fnInfo.callees.add(methodInfo);
          }
        } else if (ts.isIdentifier(node.expression)) {
          const binding = resolveBinding(nextScope, node.expression.text);
          if (binding) {
            for (const callee of binding.fns) fnInfo.callees.add(callee);
          }
        }
        // 把捕获外层 db 的闭包作为回调参数传入调用时（如 withLock(badClosure)），沿调用边传递。
        for (const arg of node.arguments) {
          if (ts.isIdentifier(arg)) {
            const binding = resolveBinding(nextScope, arg.text);
            if (binding) {
              for (const callee of binding.fns) fnInfo.callees.add(callee);
            }
          }
        }
      }
      ts.forEachChild(node, child => scanFn(child, nextScope));
    };
    scanFn(fnInfo.node.body, fnInfo.bodyScope);
  }

  // 3. 按事务调用时可能生效的别名绑定检查直接访问与传递调用。
  const functionAccesses = (
    fnInfo: FunctionInfo,
    targetKey: string,
    transactionPosition: number,
    seen = new Set<FunctionInfo>(),
  ): boolean => {
    if (seen.has(fnInfo)) return false;
    seen.add(fnInfo);
    if (fnInfo.directDbReceivers.has(targetKey)) return true;
    if (fnInfo.directDbReceiverRefs.some(ref => executionReceiverMatches(
      ref.scope, ref.chain, fnInfo.bodyScope, transactionPosition, ref.position, targetKey,
    ))) return true;
    return [...fnInfo.callees].some(callee => functionAccesses(callee, targetKey, transactionPosition, seen));
  };

  // 4. 检查每个 transaction / readTransaction 回调。
  const checkCallback = (
    receiver: readonly string[],
    targetKey: string,
    callback: ts.FunctionLikeDeclarationBase,
    transactionPosition: number,
  ) => {
    const receiverText = receiver.join('.');
    const callbackScope = nodeScopes.get(callback) ?? rootScope;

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
          if (binding && [...binding.fns].some(fn => functionAccesses(fn, targetKey, transactionPosition))) {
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
          if (methodInfo && functionAccesses(methodInfo, targetKey, transactionPosition)) {
            const line = ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1;
            violations.push(`${sourceLabel}:${line} method "this.${methodName}()" accesses outer "${receiverText}" inside transaction callback; pass tx instead`);
            return;
          }
        }
        for (const arg of node.arguments) {
          if (ts.isIdentifier(arg)) {
            const binding = resolveBinding(nextScope, arg.text);
            if (binding && [...binding.fns].some(fn => functionAccesses(fn, targetKey, transactionPosition))) {
              const line = ast.getLineAndCharacterOfPosition(arg.getStart(ast)).line + 1;
              violations.push(`${sourceLabel}:${line} closure "${arg.text}" accesses outer "${receiverText}" inside transaction callback; pass tx instead`);
              return;
            }
          }
        }
      }
      if (ts.isExpression(node)) {
        const chain = expressionChain(node);
        if (chain && executionReceiverMatches(
          nextScope, chain, callbackScope, transactionPosition, node.getStart(ast), targetKey,
        )) {
          const parent = node.parent;
          const isPropertyName = ts.isPropertyAccessExpression(parent) && parent.name === node;
          const isPropertyKey = ts.isPropertyAssignment(parent) && parent.name === node;
          if (!isPropertyName && !isPropertyKey) {
            const line = ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1;
            violations.push(`${sourceLabel}:${line} nested outer "${receiverText}" access inside transaction callback; use the tx executor instead`);
            return;
          }
        }
      }
      ts.forEachChild(node, child => visitBody(child, nextScope));
    };

    if (callback.body) visitBody(callback.body, callbackScope);
  };

  const walk = (node: ts.Node, scope: Scope): void => {
    if (ts.isTypeNode(node)) return;
    const nextScope = nodeScopes.get(node) ?? scope;
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      if (method === 'transaction' || method === 'readTransaction') {
        const receivers = transactionReceiverChains(node.expression.expression);
        const callback = node.arguments[0];
        if (receivers.length > 0 && callback) {
          const transactionPosition = node.getStart(ast);
          for (const receiver of receivers) {
            const targetKeys = possibleReceiverKeys(nextScope, receiver, transactionPosition);
            for (const targetKey of targetKeys) {
              if (ts.isFunctionLike(callback)) checkCallback(receiver, targetKey, callback, transactionPosition);
              else if (ts.isIdentifier(callback)) {
                const binding = resolveBinding(nextScope, callback.text);
                if (binding) {
                  for (const fn of binding.fns) checkCallback(receiver, targetKey, fn.node, transactionPosition);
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
  return violations;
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
