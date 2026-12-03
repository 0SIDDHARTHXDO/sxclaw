/**
 * ErrorMap — the seeded error-pattern knowledge base (Phase 8).
 *
 * CIDE §41 is explicit that this is curation work, not plumbing: "the seeded
 * error-pattern tables (budget real time for this — it is high-value curation
 * work, not code)". So this file is a hand-written table of real failure
 * signatures from real toolchains, each carrying what the error actually
 * means and what actually fixes it.
 *
 * Two rules drive the design:
 *
 *  1. **The hint must be the real fix.** "Check your configuration" is noise.
 *     "Nothing is listening on that port — start the server or remap the port,
 *     don't kill the occupant" is guidance a step executor can act on.
 *
 *  2. **Pre-existing failures are the honest-data problem.** §46.15 is built
 *     entirely around the fact that some failures pre-date the agent's work.
 *     `typicallyPreExisting` marks the signatures that usually indicate a
 *     broken environment rather than a broken change, so the agent reports
 *     them instead of silently "fixing" them by weakening assertions.
 *
 * This table is deliberately data, not logic. Adding an error means adding a
 * row, and that is the intended way to grow the system's competence.
 */

export type ErrorCategory =
  | 'syntax'
  | 'type'
  | 'import'
  | 'dependency'
  | 'version'
  | 'config'
  | 'runtime'
  | 'network'
  | 'port'
  | 'permission'
  | 'resource'
  | 'database'
  | 'migration'
  | 'build'
  | 'test'
  | 'environment'
  | 'platform'
  | 'git'
  | 'container'
  | 'security'

export type ErrorLanguage =
  | 'ts'
  | 'js'
  | 'py'
  | 'rust'
  | 'go'
  | 'java'
  | 'dotnet'
  | 'ruby'
  | 'php'
  | 'sql'
  | 'shell'
  | 'any'

export interface ErrorRule {
  readonly id: string
  readonly category: ErrorCategory
  readonly languages: readonly ErrorLanguage[]
  /** First match wins within a rule; all are tested. */
  readonly patterns: readonly RegExp[]
  /** Short human label for a report line. */
  readonly title: string
  /** What this error actually means. */
  readonly cause: string
  /** What actually fixes it. Specific, actionable, no hedging. */
  readonly hint: string
  /** True when a mechanical transform can plausibly resolve it. */
  readonly autoFixable: boolean
  /** True when this usually indicates a broken environment, not a broken change. */
  readonly typicallyPreExisting?: boolean
}

export interface DiagnosticMatch {
  readonly ruleId: string
  readonly category: ErrorCategory
  readonly title: string
  /** File path as reported by the tool, when the pattern captures one. */
  readonly file: string | null
  readonly line: number | null
  readonly message: string
  readonly cause: string
  readonly hint: string
  readonly autoFixable: boolean
  readonly typicallyPreExisting: boolean
  /** Index of the match in the source text, so matches can be ordered. */
  readonly offset: number
}

// ---------------------------------------------------------------------------
// The table
// ---------------------------------------------------------------------------

export const ERROR_RULES: readonly ErrorRule[] = [
  // --- TypeScript / JavaScript: type system ---------------------------------
  {
    id: 'TS2304',
    category: 'type',
    languages: ['ts'],
    patterns: [/error TS2304: Cannot find name '([^']+)'/u],
    title: 'Unknown identifier',
    cause: 'A name is used but never declared, imported, or in scope.',
    hint: 'Import it, declare it, or fix the spelling. If it comes from a global type, add the package that declares it to `types`.',
    autoFixable: false
  },
  {
    id: 'TS2307',
    category: 'import',
    languages: ['ts'],
    patterns: [/error TS2307: Cannot find module '([^']+)'/u],
    title: 'Module not found',
    cause: 'The import path resolves to nothing — usually a missing package or a wrong relative path.',
    hint: 'If it is a package, install it (and its @types). If it is a relative path, check the extension and case; on case-insensitive filesystems a wrong case only fails in CI.',
    autoFixable: false
  },
  {
    id: 'TS2322',
    category: 'type',
    languages: ['ts'],
    patterns: [/error TS2322: Type '([^']+)' is not assignable to type '([^']+)'/u],
    title: 'Type not assignable',
    cause: 'A value of one type is being used where another is required.',
    hint: 'Adapt the call site to the required type rather than widening the type with `any`. If a dependency changed its type, adapting the call site is the better fix than pinning.',
    autoFixable: false
  },
  {
    id: 'TS2339',
    category: 'type',
    languages: ['ts'],
    patterns: [/error TS2339: Property '([^']+)' does not exist on type '([^']+)'/u],
    title: 'Missing property',
    cause: 'A property is accessed that the type does not declare.',
    hint: 'Either the property name is wrong, or the type is stale. Check whether a dependency changed the shape before adding the property to your own type.',
    autoFixable: false
  },
  {
    id: 'TS2345',
    category: 'type',
    languages: ['ts'],
    patterns: [/error TS2345: Argument of type '([^']+)' is not assignable to parameter of type '([^']+)'/u],
    title: 'Argument type mismatch',
    cause: 'A function is called with an argument of the wrong type.',
    hint: 'Convert or narrow the argument at the call site. Do not loosen the parameter type to accept both.',
    autoFixable: false
  },
  {
    id: 'TS2532',
    category: 'type',
    languages: ['ts'],
    patterns: [/error TS2532: Object is possibly 'undefined'/u, /error TS18048: '([^']+)' is possibly 'undefined'/u],
    title: 'Possibly undefined',
    cause: 'A value that may be undefined is used without a check, under strict null checks.',
    hint: 'Narrow it before use (an early return, a guard, or a default). If the index access is from an array lookup, handle the empty case explicitly.',
    autoFixable: false
  },
  {
    id: 'TS2531',
    category: 'type',
    languages: ['ts'],
    patterns: [/error TS2531: Object is possibly 'null'/u],
    title: 'Possibly null',
    cause: 'A nullable value is dereferenced without a null check.',
    hint: 'Add a null guard before the access, or use optional chaining and handle the undefined result.',
    autoFixable: false
  },
  {
    id: 'TS2375',
    category: 'type',
    languages: ['ts'],
    patterns: [/error TS2375: Type '([^']+)' is not assignable to type '([^']+)' with 'exactOptionalPropertyTypes: true'/u, /error TS2379/u],
    title: 'exactOptionalPropertyTypes violation',
    cause: 'A property is explicitly assigned `undefined` where an optional property only permits absence.',
    hint: 'Use a conditional spread to omit the key entirely instead of assigning undefined to it.',
    autoFixable: true
  },
  {
    id: 'TS2416',
    category: 'type',
    languages: ['ts'],
    patterns: [/error TS2416: Property '([^']+)' in type '([^']+)' is not assignable to the same property in base type/u],
    title: 'Incompatible override',
    cause: 'An overriding property or method has a signature incompatible with its base.',
    hint: 'Match the base signature exactly, or add `override` if the base expects an override.',
    autoFixable: false
  },
  {
    id: 'TS7006',
    category: 'type',
    languages: ['ts'],
    patterns: [/error TS7006: Parameter '([^']+)' implicitly has an 'any' type/u],
    title: 'Implicit any parameter',
    cause: 'A parameter has no inferable type under noImplicitAny.',
    hint: 'Annotate the parameter with its real type. If it is a callback, type the callback signature rather than the single parameter.',
    autoFixable: false
  },
  {
    id: 'TS7031',
    category: 'type',
    languages: ['ts'],
    patterns: [/error TS7031: Binding element '([^']+)' implicitly has an 'any' type/u],
    title: 'Implicit any destructure',
    cause: 'A destructured binding has no inferable type.',
    hint: 'Type the parameter being destructured, not the individual bindings.',
    autoFixable: false
  },
  {
    id: 'TS7053',
    category: 'type',
    languages: ['ts'],
    patterns: [/error TS7053: Element implicitly has an 'any' type because expression of type '([^']+)' can't be used to index type '([^']+)'/u],
    title: 'Implicit any index',
    cause: 'A dynamic key indexes an object whose type has no index signature.',
    hint: 'Use a Map, a Record with a declared key type, or narrow the key to a known union before indexing.',
    autoFixable: false
  },
  {
    id: 'TS2564',
    category: 'type',
    languages: ['ts'],
    patterns: [/error TS2564: Property '([^']+)' has no initializer and is not definitely assigned/u],
    title: 'Uninitialised property',
    cause: 'A strict class property is declared without an initializer or constructor assignment.',
    hint: 'Initialise it, assign it in the constructor, or mark it with `!` only when assignment is genuinely guaranteed elsewhere.',
    autoFixable: false
  },
  {
    id: 'TS2554',
    category: 'type',
    languages: ['ts'],
    patterns: [/error TS2554: Expected (\d+) arguments?, but got (\d+)/u],
    title: 'Wrong argument count',
    cause: 'A call passes the wrong number of arguments.',
    hint: 'Check the callee signature. If it changed, adapt the call site rather than adding defaults to the callee.',
    autoFixable: false
  },
  {
    id: 'TS1308',
    category: 'syntax',
    languages: ['ts', 'js'],
    patterns: [/error TS1308: 'await' expressions are only allowed within async functions/u],
    title: 'await outside async',
    cause: 'await is used in a function that was not declared async.',
    hint: 'Mark the enclosing function async, and propagate the promise to its callers.',
    autoFixable: true
  },
  {
    id: 'TS1005',
    category: 'syntax',
    languages: ['ts'],
    patterns: [/error TS1005: '([^']+)' expected/u],
    title: 'Syntax: token expected',
    cause: 'The parser expected a specific token — usually a missing bracket, comma, or quote.',
    hint: 'Read the reported line and the line above it; the real problem is usually one line earlier than reported.',
    autoFixable: false
  },
  {
    id: 'TS1109',
    category: 'syntax',
    languages: ['ts'],
    patterns: [/error TS1109: Expression expected/u],
    title: 'Syntax: expression expected',
    cause: 'The parser found something that cannot start an expression.',
    hint: 'Look for an unbalanced brace or a stray operator immediately before the reported position.',
    autoFixable: false
  },
  {
    id: 'TS1479',
    category: 'config',
    languages: ['ts'],
    patterns: [/error TS1479: The current file is a CommonJS module whose imports will produce 'require' calls/u, /error TS1259/u],
    title: 'ESM/CJS interop',
    cause: 'A module system boundary is crossed incorrectly — an ESM-only package imported from CJS, or vice versa.',
    hint: 'Use a dynamic `await import()` from CJS, or set `moduleResolution`/`type` consistently. Check whether the dependency ships both builds.',
    autoFixable: false
  },
  {
    id: 'TS18003',
    category: 'config',
    languages: ['ts'],
    patterns: [/error TS18003: No inputs were found in config file/u],
    title: 'tsconfig matches no files',
    cause: 'The include/exclude globs match nothing, so tsc has nothing to compile.',
    hint: 'Check that `include` paths are relative to the tsconfig and that the directory actually contains sources.',
    autoFixable: false
  },

  // --- Node / JavaScript runtime ---------------------------------------------
  {
    id: 'NODE_MODULE_NOT_FOUND',
    category: 'dependency',
    languages: ['js', 'ts'],
    patterns: [/Cannot find module '([^']+)'/u, /Error: Cannot find package '([^']+)'/u, /MODULE_NOT_FOUND/u],
    title: 'Cannot find module at runtime',
    cause: 'A require/import failed at runtime — the package is not installed, or not resolvable from that location.',
    hint: 'Run the install, then retry. If it is a workspace package, check the workspace is linked and the dependency is declared in that package.json, not only at the root.',
    autoFixable: false
  },
  {
    id: 'NODE_ERR_REQUIRE_ESM',
    category: 'config',
    languages: ['js', 'ts'],
    patterns: [/ERR_REQUIRE_ESM/u, /Must use import to load ES Module/u],
    title: 'require() of an ESM module',
    cause: 'CommonJS code is trying to require an ES-module-only package.',
    hint: 'Switch that call to dynamic `await import()`, or move the containing file to ESM.',
    autoFixable: true
  },
  {
    id: 'NODE_ERR_UNSUPPORTED_DIR_IMPORT',
    category: 'import',
    languages: ['js'],
    patterns: [/ERR_UNSUPPORTED_DIR_IMPORT/u],
    title: 'Directory import unsupported',
    cause: 'ESM resolved a directory rather than a file.',
    hint: 'Import the explicit file (e.g. `./x/index.js`) — ESM does not do directory index resolution.',
    autoFixable: true
  },
  {
    id: 'NODE_HEAP_OOM',
    category: 'resource',
    languages: ['js', 'ts'],
    patterns: [/JavaScript heap out of memory/u, /FATAL ERROR: Reached heap limit/u, /Allocation failed - JavaScript heap/u],
    title: 'V8 heap exhausted',
    cause: 'The process ran out of heap — a leak, or a build with an enormous graph.',
    hint: 'Raise the limit for the build step (`--max-old-space-size`) as a stopgap, then find the leak. A leak that only grows under long runs is the real bug.',
    autoFixable: false
  },
  {
    id: 'NODE_STACK_OVERFLOW',
    category: 'runtime',
    languages: ['js', 'ts', 'py'],
    patterns: [/Maximum call stack size exceeded/u, /RangeError: Maximum call stack/u, /RecursionError: maximum recursion depth exceeded/u],
    title: 'Unbounded recursion',
    cause: 'A recursive function has no reachable base case, or the structure is deeper than expected.',
    hint: 'Add or fix the base case. If the input is genuinely deep, convert to iteration — raising the recursion limit only moves the crash.',
    autoFixable: false
  },

  // --- Python -----------------------------------------------------------------
  {
    id: 'PY_MODULE_NOT_FOUND',
    category: 'dependency',
    languages: ['py'],
    patterns: [/ModuleNotFoundError: No module named '([^']+)'/u],
    title: 'Python module missing',
    cause: 'The package is not installed in the interpreter that is actually running.',
    hint: 'Install into the project virtualenv, not the global interpreter. Check the venv is activated and that the interpreter on PATH is the one you think it is.',
    autoFixable: false
  },
  {
    id: 'PY_IMPORT_ERROR',
    category: 'import',
    languages: ['py'],
    patterns: [/ImportError: cannot import name '([^']+)' from '([^']+)'/u],
    title: 'Name not exported by module',
    cause: 'The module imported fine but does not define that name — usually a version drift.',
    hint: 'Check the installed version exposes that name; the function may have been renamed or moved to a submodule.',
    autoFixable: false
  },
  {
    id: 'PY_SYNTAX',
    category: 'syntax',
    languages: ['py'],
    patterns: [/SyntaxError: (?:invalid syntax|unexpected EOF|expected ':' )?/u],
    title: 'Python syntax error',
    cause: 'The source is not valid Python.',
    hint: 'An unmatched bracket or a missing colon. "unexpected EOF" almost always means an unclosed bracket earlier in the file.',
    autoFixable: false
  },
  {
    id: 'PY_INDENTATION',
    category: 'syntax',
    languages: ['py'],
    patterns: [/IndentationError: (unexpected indent|expected an indented block|unindent does not match)/u, /TabError:/u],
    title: 'Inconsistent indentation',
    cause: 'Indentation is mixed or inconsistent — often tabs alongside spaces after an edit.',
    hint: 'Normalise the file to one indentation style. If an edit introduced it, the pasted block carried different whitespace.',
    autoFixable: true
  },
  {
    id: 'PY_ATTRIBUTE',
    category: 'runtime',
    languages: ['py'],
    patterns: [/AttributeError: '([^']+)' object has no attribute '([^']+)'/u],
    title: 'Missing attribute',
    cause: 'An attribute is read that the object does not have — often because the object is None.',
    hint: 'Print/assert the actual type at that point. When the type is None, the real bug is upstream where the value was lost.',
    autoFixable: false
  },
  {
    id: 'PY_KEY',
    category: 'runtime',
    languages: ['py'],
    patterns: [/KeyError: (['"]?)(.+?)\1/u],
    title: 'Missing dict key',
    cause: 'A dict lookup used a key that is not present.',
    hint: 'Use `.get()` with a default when absence is legitimate; otherwise the key construction is wrong — check it against the actual data.',
    autoFixable: false
  },
  {
    id: 'PY_INDEX',
    category: 'runtime',
    languages: ['py'],
    patterns: [/IndexError: (list index out of range|string index out of range|tuple index out of range)/u],
    title: 'Index out of range',
    cause: 'An index is past the end of the sequence — usually an empty result set.',
    hint: 'Guard the empty case before indexing. This is commonly an API returning zero rows, not an off-by-one.',
    autoFixable: false
  },
  {
    id: 'PY_FILE_NOT_FOUND',
    category: 'environment',
    languages: ['py'],
    patterns: [/FileNotFoundError: \[Errno 2\] No such file or directory: '([^']+)'/u],
    title: 'File not found',
    cause: 'A path does not exist relative to the current working directory.',
    hint: 'Check the working directory the process actually runs in, not the one you expect. Prefer absolute paths derived from the project root.',
    autoFixable: false
  },
  {
    id: 'PY_TYPE',
    category: 'runtime',
    languages: ['py'],
    patterns: [/TypeError: ([^(]*?)\(\) (takes \d+ positional arguments? but \d+ (?:was|were) given|missing \d+ required positional arguments?)/u, /TypeError: unsupported operand type\(s\) for/u],
    title: 'Python TypeError',
    cause: 'A call or operation received the wrong type or arity.',
    hint: 'Check the callee signature and the actual argument types. If the signature just changed, adapt the call site.',
    autoFixable: false
  },
  {
    id: 'PY_VERSION_MISMATCH',
    category: 'version',
    languages: ['py'],
    patterns: [/SyntaxError: (?:invalid syntax|Missing parentheses in call to 'print')/u, /requires a different Python/u, /python_requires/u],
    title: 'Python version mismatch',
    cause: 'The code or a dependency targets a different Python version than the one running.',
    hint: 'Install the version the project pins (check .python-version, pyproject python_requires) rather than editing the source to match the newer interpreter.',
    autoFixable: false
  },
  {
    id: 'PYTEST_FAIL',
    category: 'test',
    languages: ['py'],
    patterns: [/^FAILED\s+(\S+)/mu, /^E\s+AssertionError/mu],
    title: 'Failing Python test',
    cause: 'A test assertion failed.',
    hint: 'Capture a repro and confirm the test fails before your change. Run it 3× — a test that passes intermittently is flaky, and "fixing" the assertion hides a real race.',
    autoFixable: false
  },
  {
    id: 'PIP_RESOLUTION',
    category: 'dependency',
    languages: ['py'],
    patterns: [/ERROR: Cannot install .* because these package versions have conflicting dependencies/u, /ResolutionImpossible/u, /conflicting dependencies/u],
    title: 'Dependency resolution conflict',
    cause: 'Two requirements pin mutually incompatible versions of a shared dependency.',
    hint: 'Find the shared dependency and relax one pin. If one requirement is stale, upgrading it usually resolves the tree without downgrading anything else.',
    autoFixable: false
  },
  {
    id: 'POETRY_LOCK',
    category: 'dependency',
    languages: ['py'],
    patterns: [/pyproject\.toml changed significantly since poetry\.lock was generated/u, /Lock file is not consistent/u],
    title: 'Lockfile out of date',
    cause: 'The manifest changed without regenerating the lockfile.',
    hint: 'Regenerate the lockfile (`poetry lock`), then install. Do not delete the lockfile — that discards the pinned versions that make the build reproducible.',
    autoFixable: true
  },

  // --- Package managers / installs --------------------------------------------
  {
    id: 'NPM_ERESOLVE',
    category: 'dependency',
    languages: ['js', 'ts'],
    patterns: [/ERESOLVE unable to resolve dependency tree/u, /npm ERR! ERESOLVE/u],
    title: 'npm peer dependency conflict',
    cause: 'Peer dependency ranges are incompatible across the install graph.',
    hint: 'Read which packages conflict in the tree output. Prefer aligning the versions. `--legacy-peer-deps` makes the install succeed while leaving the conflict in place — treat it as a temporary unblock, not a fix.',
    autoFixable: false
  },
  {
    id: 'NPM_ENOENT_LOCK',
    category: 'build',
    languages: ['js', 'ts'],
    patterns: [/npm ERR! code ENOENT.*package\.json/u, /Could not read package\.json/u],
    title: 'No package.json here',
    cause: 'npm ran in a directory that has no package.json.',
    hint: 'Run it from the project root, or pass `--prefix`. In a monorepo, run it in the specific workspace.',
    autoFixable: false
  },
  {
    id: 'NATIVE_BUILD_FAIL',
    category: 'build',
    languages: ['js', 'ts', 'py', 'rust'],
    patterns: [/node-gyp rebuild/u, /gyp ERR!/u, /error MSB\d+/u, /fatal error C1083/u, /fatal error: Python\.h: No such file/u, /please install build tools/i],
    title: 'Native module build failed',
    cause: 'A native addon needs a compiler toolchain that is missing or mismatched with the Node/Electron ABI.',
    hint: 'Prefer a prebuilt binary for the correct ABI. If a build is unavoidable, install the matching build tools. For Electron, rebuild against the Electron ABI — a Node-ABI binary loads then crashes.',
    autoFixable: false
  },
  {
    id: 'ABI_MISMATCH',
    category: 'version',
    languages: ['js', 'ts'],
    patterns: [/NODE_MODULE_VERSION (\d+).*NODE_MODULE_VERSION (\d+)/u, /was compiled against a different Node\.js version/u, /The module .* was compiled against/u],
    title: 'Native module ABI mismatch',
    cause: 'A compiled addon was built for a different runtime version than the one loading it.',
    hint: 'Rebuild the module against the runtime that actually loads it (Electron vs Node differ). This is a build-step problem, not a code problem.',
    autoFixable: false
  },
  {
    id: 'YARN_PNPM_NOT_FOUND',
    category: 'environment',
    languages: ['any'],
    patterns: [/command not found: (pnpm|yarn|poetry|cargo)/iu, /'(pnpm|yarn)' is not recognized/iu],
    title: 'Package manager not installed',
    cause: 'The project expects a package manager that is not on PATH.',
    hint: 'Install the manager the project pins (check packageManager in package.json), or enable it via corepack. Do not substitute a different manager — lockfile formats are not interchangeable.',
    autoFixable: false
  },

  // --- Network / ports --------------------------------------------------------
  {
    id: 'EADDRINUSE',
    category: 'port',
    languages: ['any'],
    patterns: [/EADDRINUSE/u, /address already in use/iu, /bind: Address already in use/iu, /port (\d+) is already in use/iu],
    title: 'Port already in use',
    cause: 'Something is already listening on the requested port.',
    hint: 'Identify the occupant and remap this service to a free port (updating its config). Do not kill the occupant — it may be the database or a service the user needs.',
    autoFixable: false
  },
  {
    id: 'ECONNREFUSED',
    category: 'network',
    languages: ['any'],
    patterns: [/ECONNREFUSED/u, /Connection refused/iu],
    title: 'Connection refused',
    cause: 'Nothing is listening at the target host and port.',
    hint: 'The dependency is not running or is on a different port. Start it, or point the client at the right port. Check whether the service is still booting.',
    autoFixable: false
  },
  {
    id: 'ETIMEDOUT',
    category: 'network',
    languages: ['any'],
    patterns: [/ETIMEDOUT/u, /ETIMEOUT/u, /operation timed out/iu, /request timeout/iu, /Read timed out/iu],
    title: 'Connection timed out',
    cause: 'A connection attempt or request exceeded its deadline.',
    hint: 'Distinguish a slow dependency from a blocked one: a timeout with no response usually means a firewall or proxy, not a slow server. Retry once with a longer deadline before concluding.',
    autoFixable: false
  },
  {
    id: 'ENOTFOUND',
    category: 'network',
    languages: ['any'],
    patterns: [/ENOTFOUND/u, /getaddrinfo (?:ENOTFOUND|EAI_AGAIN)/u, /Name or service not known/iu, /Temporary failure in name resolution/iu],
    title: 'DNS resolution failed',
    cause: 'The hostname did not resolve.',
    hint: 'Check the hostname for a typo, then whether DNS/proxy/VPN configuration is intercepting. Inside a container, the host may be reachable only by service name.',
    autoFixable: false
  },
  {
    id: 'SSL_CERT',
    category: 'security',
    languages: ['any'],
    patterns: [/UNABLE_TO_VERIFY_LEAF_SIGNATURE/u, /self[- ]signed certificate/iu, /certificate verify failed/iu, /SELF_SIGNED_CERT_IN_CHAIN/u, /CERT_HAS_EXPIRED/u],
    title: 'TLS certificate rejected',
    cause: 'The certificate chain could not be verified — expired, self-signed, or a corporate proxy interception.',
    hint: 'Fix the trust chain (point the client at the corporate CA bundle) rather than disabling verification. Disabling TLS verification to unblock a build is the wrong trade.',
    autoFixable: false
  },
  {
    id: 'PROXY_BLOCKED',
    category: 'network',
    languages: ['any'],
    patterns: [/407 Proxy Authentication Required/u, /tunnel connection failed/iu, /proxy (?:authentication|error)/iu],
    title: 'Proxy rejected the request',
    cause: 'A proxy requires authentication or is blocking the destination.',
    hint: 'Configure the tool to use the proxy (npm/pip/git each need it separately). The proxy may be blocking the registry or the host outright.',
    autoFixable: false
  },

  // --- Permissions / sandbox --------------------------------------------------
  {
    id: 'EACCES',
    category: 'permission',
    languages: ['any'],
    patterns: [/EACCES/u, /Permission denied/iu, /EPERM/u, /Access is denied/iu],
    title: 'Permission denied',
    cause: 'The process lacks permission for the file or operation.',
    hint: 'Determine whether the target is owned by another user or protected by the OS. Prefer correcting ownership or choosing a writable location over elevating this process.',
    autoFixable: false
  },
  {
    id: 'EBUSY_LOCKED',
    category: 'permission',
    languages: ['any'],
    patterns: [/EBUSY/u, /resource busy or locked/iu, /being used by another process/iu, /text file busy/iu],
    title: 'File locked by another process',
    cause: 'Another process holds the file open.',
    hint: 'Identify the holder and close it, or skip the file and report it. Do not force-remove a locked file — that is how a user loses work.',
    autoFixable: false
  },
  {
    id: 'UAC_ELEVATION',
    category: 'permission',
    languages: ['any'],
    patterns: [/requires elevation/iu, /requested operation requires elevation/iu, /access is denied.*administrator/iu, /UAC/u],
    title: 'Elevation required',
    cause: 'The operation needs administrator rights.',
    hint: 'This process deliberately does not auto-elevate. Hand the specific step to the user, or find a non-elevated path that achieves the same outcome.',
    autoFixable: false
  },
  {
    id: 'READONLY_FS',
    category: 'permission',
    languages: ['any'],
    patterns: [/EROFS/u, /read-only file system/iu],
    title: 'Read-only filesystem',
    cause: 'The target is mounted read-only or is a read-only layer.',
    hint: 'Write somewhere writable, or remount with write access. In a container the layer may be intentionally immutable.',
    autoFixable: false
  },

  // --- Resources ---------------------------------------------------------------
  {
    id: 'ENOSPC',
    category: 'resource',
    languages: ['any'],
    patterns: [/ENOSPC/u, /no space left on device/iu, /There is not enough space on the disk/iu, /No space left on device/iu],
    title: 'Disk full',
    cause: 'The volume has no free space.',
    hint: 'Find what is consuming it (build caches and node_modules are common) and clear caches rather than deleting source. Report the actual free space before and after.',
    autoFixable: false
  },
  {
    id: 'OOM_KILLED',
    category: 'resource',
    languages: ['any'],
    patterns: [/Killed/u, /exit code 137/u, /OOMKilled/u, /out of memory/iu],
    title: 'Process killed (out of memory)',
    cause: 'The OS killed the process — usually the memory limit was hit.',
    hint: 'Exit code 137 is SIGKILL from the OOM killer. Raise the limit or reduce the working set; a build that needs 8 GB will keep needing it.',
    autoFixable: false
  },
  {
    id: 'EMFILE',
    category: 'resource',
    languages: ['any'],
    patterns: [/EMFILE/u, /ENFILE/u, /too many open files/iu],
    title: 'File handle limit reached',
    cause: 'The process hit the open-file descriptor limit.',
    hint: 'Close handles deterministically (streams, watchers, DB connections). Raise the OS limit only if the design genuinely needs it.',
    autoFixable: false
  },

  // --- Databases ----------------------------------------------------------------
  {
    id: 'PG_CONN_REFUSED',
    category: 'database',
    languages: ['sql', 'any'],
    patterns: [/could not connect to server: .*Connection refused/iu, /psql: error: connection to server/iu, /ECONNREFUSED.*5432/u],
    title: 'Postgres not reachable',
    cause: 'No Postgres is listening at the configured host and port.',
    hint: 'Start Postgres (or the container). If a different instance already holds 5432, remap the new one to another port and update the connection string rather than stopping the existing server.',
    autoFixable: false
  },
  {
    id: 'PG_AUTH',
    category: 'database',
    languages: ['sql', 'any'],
    patterns: [/password authentication failed for user/iu, /FATAL:.*role .* does not exist/iu, /no pg_hba\.conf entry for host/iu],
    title: 'Postgres authentication failed',
    cause: 'Credentials are wrong, the role is missing, or pg_hba does not permit the connection.',
    hint: 'Check the role exists and the credentials match the server the client actually reached. Do not embed credentials in source — reference the configured secret.',
    autoFixable: false
  },
  {
    id: 'PG_DB_MISSING',
    category: 'database',
    languages: ['sql', 'any'],
    patterns: [/database "([^"]+)" does not exist/u, /FATAL:\s+database .* does not exist/iu],
    title: 'Database does not exist',
    cause: 'The named database has not been created on that server.',
    hint: 'Create it, or point the connection at the right database name. In a fresh environment the create step was likely skipped.',
    autoFixable: false
  },
  {
    id: 'MIGRATION_PENDING',
    category: 'migration',
    languages: ['sql', 'any'],
    patterns: [/You have \d+ unapplied migration/iu, /pending migration/iu, /Migrations are pending/iu, /dirty database version/iu],
    title: 'Pending migrations',
    cause: 'The schema is behind the code.',
    hint: 'Apply migrations before running. A "dirty" migration state means a previous run failed midway — resolve that specific migration rather than resetting the whole database.',
    autoFixable: false
  },
  {
    id: 'UNIQUE_VIOLATION',
    category: 'database',
    languages: ['sql'],
    patterns: [/duplicate key value violates unique constraint "([^"]+)"/u, /UNIQUE constraint failed: ([\w.]+)/u, /Duplicate entry .* for key/u],
    title: 'Unique constraint violated',
    cause: 'An insert collided with an existing row.',
    hint: 'This is often a retry or double-submit rather than bad data. Use an upsert when re-running is legitimate; do not delete the existing row to make the insert succeed.',
    autoFixable: false
  },
  {
    id: 'FK_VIOLATION',
    category: 'database',
    languages: ['sql'],
    patterns: [/violates foreign key constraint/u, /FOREIGN KEY constraint failed/u, /Cannot add or update a child row/u],
    title: 'Foreign key violated',
    cause: 'A referenced row is missing, or an insert order is wrong.',
    hint: 'Insert parents before children, or relax the ordering. Deleting the referencing rows to satisfy the constraint destroys data — treat that as a last resort requiring approval.',
    autoFixable: false
  },
  {
    id: 'DB_LOCKED',
    category: 'database',
    languages: ['sql'],
    patterns: [/database is locked/iu, /SQLITE_BUSY/u, /deadlock detected/iu, /lock wait timeout exceeded/iu],
    title: 'Database locked / deadlock',
    cause: 'Concurrent writers are contending for a lock.',
    hint: 'For SQLite, enable WAL and a busy timeout — a single-writer model with retries is the fix. For server databases, identify the transaction holding the lock.',
    autoFixable: false
  },
  {
    id: 'REDIS_REFUSED',
    category: 'database',
    languages: ['any'],
    patterns: [/Redis connection to .* failed/iu, /ECONNREFUSED.*6379/u, /NOAUTH Authentication required/iu],
    title: 'Redis unreachable or unauthorised',
    cause: 'Redis is not running, or the connection lacks authentication.',
    hint: 'Start Redis, or supply the configured password. Check whether the client points at the port the server actually uses.',
    autoFixable: false
  },

  // --- Build tools ----------------------------------------------------------------
  {
    id: 'WEBPACK_MODULE_NOT_FOUND',
    category: 'build',
    languages: ['js', 'ts'],
    patterns: [/Module not found: Error: Can't resolve '([^']+)'/u],
    title: 'Bundler cannot resolve a module',
    cause: 'The bundler could not resolve an import at build time.',
    hint: 'Resolve it as a real file or an installed package. If it is a Node built-in used in browser code, configure the bundler to polyfill it or remove the dependency.',
    autoFixable: false
  },
  {
    id: 'TAILWIND_CONTENT',
    category: 'config',
    languages: ['js', 'ts'],
    patterns: [/The `content` option in your Tailwind CSS configuration is missing or empty/iu, /warn - The `content` option.*is missing/iu],
    title: 'Tailwind content paths misconfigured',
    cause: 'Tailwind scans no files, so it emits no utility classes and the page renders unstyled.',
    hint: 'Point `content` at the template files. The symptom is a page that renders unstyled while the build reports success — a visual check catches it, a compile does not.',
    autoFixable: true
  },
  {
    id: 'VITE_IMPORT_ANALYSIS',
    category: 'build',
    languages: ['js', 'ts'],
    // Written with `\b` and an explicit quote class rather than a bare
    // keyword-then-quote: electron-vite's `vite:esm-shim` plugin scans the
    // rendered chunk with `ESMStaticImportRe` to locate the last static import,
    // and a literal `import` immediately followed by a quote makes this data
    // look like one — the shim is then spliced into the middle of the string.
    patterns: [/Failed to resolve \bimport\s+["']([^"']+)["']/u, /Internal server error: Failed to resolve \bimport/u],
    title: 'Vite failed to resolve an imported module',
    cause: 'An import could not be resolved by the dev server or build.',
    hint: 'Check the path and whether the file exists at the exact case. If it is a package, confirm it is a dependency of the workspace that uses it.',
    autoFixable: false
  },
  {
    id: 'ROLLUP_CANNOT_RESOLVE',
    category: 'build',
    languages: ['js', 'ts'],
    patterns: [/Rollup failed to resolve import/u, /\[rollup-plugin\]/u],
    title: 'Rollup resolve failure',
    cause: 'A bundler plugin could not resolve an input.',
    hint: 'Externalise the module or add it to the bundle input. Native modules must be marked external in a bundler.',
    autoFixable: false
  },
  {
    id: 'ESBUILD_RESOLVE',
    category: 'build',
    languages: ['js', 'ts'],
    patterns: [/Could not resolve "([^"]+)"/u, /ERROR: Could not resolve/u],
    title: 'esbuild resolve failure',
    cause: 'esbuild could not resolve an import.',
    hint: 'Check the path is correct and the package is installed. esbuild does not apply tsconfig path aliases unless told to — configure `alias` explicitly.',
    autoFixable: false
  },
  {
    id: 'SOURCE_MAP_MISSING',
    category: 'config',
    languages: ['js', 'ts'],
    patterns: [/Sourcemap for .* points to missing source files/iu, /Cannot read source map/iu],
    title: 'Source map mismatched',
    cause: 'A source map points at files that no longer exist — usually a stale build directory.',
    hint: 'Clear the build output and rebuild. Stale maps are a cache problem, not a code problem.',
    autoFixable: true
  },
  {
    id: 'CIRCULAR_DEP',
    category: 'build',
    languages: ['js', 'ts'],
    patterns: [/Circular dependency(?: detected)?/iu, /Accessing module .* before initialization/iu],
    title: 'Circular dependency',
    cause: 'Two modules import each other, so one sees a partially initialised module.',
    hint: 'Break the cycle by moving the shared value into a third module. This often manifests as a confusing "undefined at runtime" rather than a build error.',
    autoFixable: false
  },
  {
    id: 'RUST_COMPILE',
    category: 'build',
    languages: ['rust'],
    patterns: [/error\[E\d{4}\]: ([^\n]*)/u, /error: could not compile `([^`]+)`/u],
    title: 'Rust compile error',
    cause: 'The crate failed to compile.',
    hint: 'Read the error code explanation (`rustc --explain E0xxx`). Borrow-checker errors usually need a structural change (pass by value vs borrow), not a clone sprinkled in.',
    autoFixable: false
  },
  {
    id: 'CARGO_LINKER',
    category: 'build',
    languages: ['rust'],
    patterns: [/linker `?([^`' ]+)`? not found/u, /error: linking with .* failed/u, /LINK : fatal error LNK\d+/u],
    title: 'Linker missing or failed',
    cause: 'The platform linker is absent, or a native dependency could not be linked.',
    hint: 'Install the platform build tools (MSVC Build Tools on Windows, build-essential on Linux). On Windows this is almost always the missing MSVC toolchain.',
    autoFixable: false
  },
  {
    id: 'GO_BUILD',
    category: 'build',
    languages: ['go'],
    patterns: [/\.go:\d+:\d+: ([^\n]*)/u, /cannot find package "([^"]+)"/u, /missing go\.sum entry/u],
    title: 'Go build error',
    cause: 'Compilation failed or a module is missing from the module graph.',
    hint: 'Run `go mod tidy` for missing sum entries. For compile errors, Go reports the precise line and reason — read them literally.',
    autoFixable: true
  },
  {
    id: 'JAVA_BUILD',
    category: 'build',
    languages: ['java'],
    patterns: [/BUILD FAILURE/u, /\[ERROR\] Failed to execute goal/u, /error: cannot find symbol/u, /Could not resolve dependencies for project/u],
    title: 'JVM build failure',
    cause: 'A Maven/Gradle build failed — compile error or unresolvable dependency.',
    hint: 'For dependency failures, check the repository is reachable and the version exists. For `cannot find symbol`, the import or the dependency is missing.',
    autoFixable: false
  },
  {
    id: 'DOTNET_BUILD',
    category: 'build',
    languages: ['dotnet'],
    patterns: [/error CS\d{4}: ([^\n]*)/u, /MSB\d{4}: ([^\n]*)/u, /The current \.NET SDK does not support targeting/u],
    title: '.NET build error',
    cause: 'Compilation failed or the SDK does not support the target framework.',
    hint: 'For SDK errors, install the SDK version in global.json, or adjust the target framework — the pinned SDK exists for a reason.',
    autoFixable: false
  },
  {
    id: 'TSCONFIG_EXTENDS',
    category: 'config',
    languages: ['ts'],
    patterns: [/File '([^']+)' not found\.\s*The 'extends' field/u, /Cannot read file .*tsconfig/u],
    title: 'tsconfig extends not found',
    cause: 'The extended tsconfig path does not resolve.',
    hint: 'Paths in `extends` are relative to the file containing them, not to the project root. Fix the relative depth.',
    autoFixable: true
  },

  // --- Tests ----------------------------------------------------------------------
  {
    id: 'VITEST_FAIL',
    category: 'test',
    languages: ['js', 'ts'],
    patterns: [/^\s*FAIL\s+(\S+)/mu, /× ([^\n]+) \d+ms/mu],
    title: 'Failing Vitest test',
    cause: 'A test case failed.',
    hint: 'Reproduce it in isolation, confirm it failed before the change, then fix. Run it 3× — a test that passes on retry is flaky, and weakening its assertion hides a real defect.',
    autoFixable: false
  },
  {
    id: 'JEST_FAIL',
    category: 'test',
    languages: ['js', 'ts'],
    patterns: [/^\s*● ([^\n]+)/mu, /Tests:\s+\d+ failed/u],
    title: 'Failing Jest test',
    cause: 'A test case failed.',
    hint: 'Run the single test file to get a clean trace. If it passes alone but fails in the suite, the tests share state — that is the bug, not the assertion.',
    autoFixable: false,
    typicallyPreExisting: true
  },
  {
    id: 'TEST_TIMEOUT',
    category: 'test',
    languages: ['any'],
    patterns: [/Exceeded timeout of (\d+) ?ms/u, /test timed out/iu, /Timeout - Async callback was not invoked/iu, /timed out after \d+ms/iu],
    title: 'Test timed out',
    cause: 'A test exceeded its deadline — a hung promise, an unawaited async call, or a genuinely slow operation.',
    hint: 'An unawaited promise is the most common cause: the test finished but the work did not. Check the async paths before raising the timeout.',
    autoFixable: false
  },
  {
    id: 'TEST_SNAPSHOT',
    category: 'test',
    languages: ['js', 'ts'],
    patterns: [/Snapshot name .* obsolete/iu, /snapshot .* mismatched/iu, /\d+ snapshots? failed/iu],
    title: 'Snapshot mismatch',
    cause: 'Rendered output differs from the stored snapshot.',
    hint: 'Read the diff before updating. An unexplained snapshot change is a real behaviour change; `--update` without reading the diff quietly accepts it.',
    autoFixable: false
  },
  {
    id: 'TEST_NO_TESTS',
    category: 'test',
    languages: ['any'],
    patterns: [/No test files found/iu, /no tests ran/iu, /collected 0 items/iu],
    title: 'No tests were collected',
    cause: 'The runner found no tests — wrong glob, wrong directory, or a config mismatch.',
    hint: 'Check the runner is pointed at the right directory and its include pattern matches your filenames. A green run over zero tests is the most dangerous possible result.',
    autoFixable: false
  },
  {
    id: 'PLAYWRIGHT_BROWSER_MISSING',
    category: 'environment',
    languages: ['js', 'ts'],
    patterns: [/Executable doesn't exist at .*playwright/iu, /Please run the following command to download new browsers/iu, /browserType\.launch: Executable doesn't exist/iu],
    title: 'Playwright browser not installed',
    cause: 'The browser binary for this Playwright version is absent.',
    hint: 'Run `npx playwright install`. The binary is version-pinned, so it must be reinstalled after a Playwright upgrade.',
    autoFixable: true
  },
  {
    id: 'PLAYWRIGHT_TIMEOUT',
    category: 'test',
    languages: ['js', 'ts'],
    patterns: [/locator\..*: Timeout \d+ms exceeded/iu, /waiting for selector/iu, /Target page, context or browser has been closed/iu],
    title: 'Playwright selector timeout',
    cause: 'A locator never matched, or the page closed underneath it.',
    hint: 'Confirm the selector matches the real DOM and wait on a state (visible/enabled) rather than a fixed delay. A closed-page error usually means the page navigated away.',
    autoFixable: false
  },

  // --- Git ---------------------------------------------------------------------------
  {
    id: 'GIT_NOT_A_REPO',
    category: 'git',
    languages: ['any'],
    patterns: [/not a git repository/iu, /fatal: not a git repository/iu],
    title: 'Not a git repository',
    cause: 'The command ran outside a repository.',
    hint: 'Run from the repo root, or initialise one. In a monorepo, subdirectory tools may need the root.',
    autoFixable: false
  },
  {
    id: 'GIT_DIVERGED',
    category: 'git',
    languages: ['any'],
    patterns: [/Your branch and .* have diverged/iu, /Updates were rejected because the tip of your current branch is behind/iu, /non-fast-forward/iu, /\[rejected\]/iu],
    title: 'Branch diverged',
    cause: 'Local and remote histories diverged, or the local branch is behind.',
    hint: 'Pull and rebase when the history is yours to rewrite; merge when it is shared. A forced push over shared history destroys other people\'s commits — never do it without explicit confirmation.',
    autoFixable: false
  },
  {
    id: 'GIT_CONFLICT',
    category: 'git',
    languages: ['any'],
    patterns: [/^CONFLICT \(.*\): Merge conflict in (.+)$/mu, /Automatic merge failed; fix conflicts/iu, /You have unmerged paths/iu],
    title: 'Merge conflict',
    cause: 'Both sides changed the same region.',
    hint: 'Resolve each file deliberately — read both sides. Do not `checkout --ours`/`--theirs` across the board; that silently discards one side\'s work.',
    autoFixable: false
  },
  {
    id: 'GIT_DIRTY',
    category: 'git',
    languages: ['any'],
    patterns: [/Your local changes to the following files would be overwritten/iu, /Please commit your changes or stash them/iu],
    title: 'Working tree conflicts with the operation',
    cause: 'Uncommitted changes would be overwritten.',
    hint: 'Commit or stash first. Never force the operation — that discards the user\'s uncommitted work, which is unrecoverable.',
    autoFixable: false
  },
  {
    id: 'GIT_INDEX_LOCK',
    category: 'git',
    languages: ['any'],
    patterns: [/Unable to create .*index\.lock/iu, /Another git process seems to be running/iu, /index\.lock.*File exists/iu],
    title: 'Git index locked',
    cause: 'A previous git process left its lock behind, or one is still running.',
    hint: 'Confirm no git process is running before removing index.lock. Removing it while a process is active corrupts the index.',
    autoFixable: false
  },

  // --- Containers -----------------------------------------------------------------------
  {
    id: 'DOCKER_DAEMON',
    category: 'container',
    languages: ['any'],
    patterns: [/Cannot connect to the Docker daemon/iu, /Is the docker daemon running/iu, /error during connect.*docker/iu],
    title: 'Docker daemon not reachable',
    cause: 'The Docker engine is not running or not reachable from this context.',
    hint: 'Start Docker Desktop/engine. On Windows check the right context is selected (WSL vs Hyper-V) — a mismatch looks exactly like a stopped daemon.',
    autoFixable: false
  },
  {
    id: 'DOCKER_BUILD_FAIL',
    category: 'container',
    languages: ['any'],
    patterns: [/failed to solve/iu, /ERROR \[.*\] RUN/iu, /The command '\/bin\/sh -c .*' returned a non-zero code/u],
    title: 'Docker build step failed',
    cause: 'A RUN instruction in the image build failed.',
    hint: 'Read the failing layer\'s output — it is the real compiler or installer error. Reproduce that command outside the image to iterate faster.',
    autoFixable: false
  },
  {
    id: 'DOCKER_PORT_CONFLICT',
    category: 'container',
    languages: ['any'],
    patterns: [/port is already allocated/iu, /Bind for 0\.0\.0\.0:\d+ failed/iu],
    title: 'Container port already allocated',
    cause: 'The host port is taken by another container or process.',
    hint: 'Map the container to a different host port and update whatever connects to it. Removing the existing container may destroy its data.',
    autoFixable: false
  },

  // --- Environment / platform -------------------------------------------------------------
  {
    id: 'CMD_NOT_FOUND',
    category: 'environment',
    languages: ['any'],
    patterns: [/'(?:[^']+)' is not recognized as an internal or external command/iu, /command not found: ?(\S+)/iu, /: command not found/iu, /The term '([^']+)' is not recognized/iu],
    title: 'Command not found',
    cause: 'The executable is not on PATH in this shell.',
    hint: 'Install it, or fix PATH. A tool installed moments ago is often missing from the *current* shell — spawn a fresh shell rather than reporting failure.',
    autoFixable: false
  },
  {
    id: 'ENV_VAR_MISSING',
    category: 'environment',
    languages: ['any'],
    patterns: [/Missing required environment variable: ?([A-Z0-9_]+)/u, /([A-Z0-9_]{3,}) is not defined/iu, /environment variable ([A-Z0-9_]+) (?:is )?not set/iu, /KeyError: '([A-Z0-9_]+)'/u],
    title: 'Required environment variable missing',
    cause: 'A required setting is absent from the environment.',
    hint: 'Add it to the project\'s env file (or the OS environment) — not to source. Check the variable is loaded by the process that needs it, not just the shell.',
    autoFixable: false
  },
  {
    id: 'PATH_REFRESH',
    category: 'environment',
    languages: ['any'],
    patterns: [/was installed successfully but not found on PATH/iu, /restart your (?:shell|terminal)/iu],
    title: 'PATH not refreshed',
    cause: 'A tool was installed but the current shell has a stale environment.',
    hint: 'Spawn a fresh shell process to pick up the new PATH. This is not a failure — do not report it as one.',
    autoFixable: true
  },
  {
    id: 'WINDOWS_LONG_PATH',
    category: 'platform',
    languages: ['any'],
    patterns: [/The filename or extension is too long/iu, /path too long/iu, /ENAMETOOLONG/u],
    title: 'Path too long',
    cause: 'The path exceeded the platform limit (260 chars on Windows without long-path support).',
    hint: 'Shorten the path — deep node_modules trees hit this first. Enabling long-path support is a system-wide change; prefer shortening first.',
    autoFixable: false
  },
  {
    id: 'CRLF_MISMATCH',
    category: 'platform',
    languages: ['any'],
    patterns: [/\r\n.*expected/u, /Delete `␍`/u, /CRLF.*LF/u, /bad interpreter.*\\r/iu],
    title: 'Line ending mismatch',
    cause: 'Files carry CRLF where LF is expected (or the reverse), breaking shells and linters.',
    hint: 'Normalise via .gitattributes/editorconfig rather than rewriting files one by one. A shell script with CRLF fails with a confusing "bad interpreter" error.',
    autoFixable: true
  },
  {
    id: 'ARCH_MISMATCH',
    category: 'platform',
    languages: ['any'],
    patterns: [/cannot execute binary file/iu, /Exec format error/iu, /incompatible architecture/iu, /bad CPU type/iu],
    title: 'Architecture mismatch',
    cause: 'A binary built for a different CPU architecture or OS is being executed.',
    hint: 'Install the build for this platform (arm64 vs x64 is the usual mix-up). Emulation is a workaround, not the fix.',
    autoFixable: false
  },
  {
    id: 'LOCALE_ENCODING',
    category: 'platform',
    languages: ['py', 'any'],
    patterns: [/UnicodeDecodeError/u, /UnicodeEncodeError/u, /codec can't decode/iu, /'ascii' codec can't encode/iu],
    title: 'Text encoding error',
    cause: 'Bytes were decoded with the wrong encoding — typically a non-UTF-8 default on Windows.',
    hint: 'Specify encoding explicitly (`encoding="utf-8"`) when opening files. On Windows the default is often cp1252, which is the usual culprit.',
    autoFixable: true
  },
  {
    id: 'TIMEZONE_NAIVE',
    category: 'runtime',
    languages: ['py', 'js'],
    patterns: [/can't compare offset-naive and offset-aware datetimes/iu, /timezone-naive/iu, /Invalid time zone specified/iu],
    title: 'Naive vs aware datetime',
    cause: 'An aware datetime was compared with a naive one.',
    hint: 'Keep timestamps UTC-aware at the boundaries and convert for display only. Mixing the two produces silently wrong ordering, not just this error.',
    autoFixable: false
  },

  // --- Security / supply chain ------------------------------------------------------------
  {
    id: 'NPM_AUDIT_HIGH',
    category: 'security',
    languages: ['js', 'ts'],
    patterns: [/found \d+ (?:high|critical) severity vulnerabilities?/iu, /npm audit report/iu],
    title: 'Known vulnerabilities reported',
    cause: 'The dependency tree contains packages with known advisories.',
    hint: 'Do not apply a blanket audit fix — it can rewrite the tree. Read each advisory, decide whether it is reachable, and upgrade deliberately. Report what remains.',
    autoFixable: false
  },
  {
    id: 'SECRET_IN_LOG',
    category: 'security',
    languages: ['any'],
    patterns: [/(?:api[_-]?key|token|password|secret)\s*[:=]\s*['"][^'"]{12,}/iu],
    title: 'Possible credential in output',
    cause: 'Output appears to contain a credential.',
    hint: 'Treat this as a leak: redact it, find the source, and stop emitting it. Check whether the value reached a log file or an artifact before assuming it is only on screen.',
    autoFixable: false
  },
  {
    id: 'GIT_SECRET_COMMITTED',
    category: 'security',
    languages: ['any'],
    patterns: [/secret detected/iu, /push protection/iu, /GH013/u, /contains a private key/iu],
    title: 'Secret blocked from being committed',
    cause: 'A scan detected a credential in the push.',
    hint: 'Remove it from the commit and rotate the credential — a pushed secret must be considered compromised even after rewriting history. Never bypass the protection flag.',
    autoFixable: false
  }
]

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

export interface MatchOptions {
  /** Restrict to rules that apply to this language (plus `any`). */
  readonly language?: ErrorLanguage
  /** Cap on returned matches, to bound output on a huge log. */
  readonly limit?: number
}

/**
 * Match diagnostics against the table.
 *
 * Two properties matter more than raw recall here:
 *
 *  - **One diagnostic per output line.** Tool output is one message per line,
 *    so a line is the natural unit. Without this, a single TypeScript error is
 *    reported three times (the compiler's own code plus every generic pattern
 *    that also matches the text), and a rule whose patterns overlap fires twice
 *    on the same line.
 *  - **The most specific match on a line wins.** For `ECONNREFUSED ... :5432`
 *    the Postgres rule is the useful answer, not the generic connection rule.
 *    Specificity is approximated by matched length, which separates the two
 *    without hand-ordering a hundred table entries.
 *
 * Results are returned in source order, because the first error in a compiler
 * log is usually the real one and the rest are cascades from it.
 */
export function matchDiagnostics(text: string, options: MatchOptions = {}): readonly DiagnosticMatch[] {
  if (text.trim().length === 0) return []
  const limit = options.limit ?? 200
  // One slot per source line, keyed by the line's start offset.
  const claimed = new Map<number, { match: DiagnosticMatch; specificity: number }>()

  for (const rule of ERROR_RULES) {
    if (options.language !== undefined && !rule.languages.includes('any') && !rule.languages.includes(options.language)) {
      continue
    }
    for (const pattern of rule.patterns) {
      // A global regex carries lastIndex between calls; clone per use so a
      // shared table entry can never be corrupted by a previous match.
      const scanner = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`)
      for (const match of text.matchAll(scanner)) {
        const offset = match.index ?? 0
        const line = enclosingLine(text, offset)
        const specificity = match[0].length
        const incumbent = claimed.get(line.start)
        // Longest match wins; an earlier row in the table breaks a tie, so the
        // table's own ordering is meaningful rather than incidental.
        if (incumbent !== undefined && (incumbent.specificity > specificity || incumbent.specificity === specificity)) {
          continue
        }
        const location = locateLocation(line.text, match)
        claimed.set(line.start, {
          match: {
            ruleId: rule.id,
            category: rule.category,
            title: rule.title,
            file: location.file,
            line: location.line,
            // The matched signature, not the whole line: a line can carry a
            // credential, and diagnostics get copied into reports and logs.
            message: firstMeaningfulLine(match[0]),
            cause: rule.cause,
            hint: rule.hint,
            autoFixable: rule.autoFixable,
            typicallyPreExisting: rule.typicallyPreExisting === true,
            offset
          },
          specificity
        })
      }
    }
  }

  return [...claimed.values()]
    .map((entry) => entry.match)
    .sort((left, right) => left.offset - right.offset)
    .slice(0, limit)
}

/** The full source line containing `offset`, with its start position. */
function enclosingLine(text: string, offset: number): { start: number; text: string } {
  const start = text.lastIndexOf('\n', Math.max(0, offset - 1)) + 1
  const end = text.indexOf('\n', offset)
  return { start, text: text.slice(start, end === -1 ? text.length : end) }
}

/**
 * Pull a file and line number out of the *enclosing line* rather than the
 * matched fragment.
 *
 * This is the difference between working and not: TypeScript writes the
 * location before the error — `src/app.ts(14,7): error TS2322: ...` — so a
 * pattern anchored on `error TS` never sees it. Reading the whole line covers
 * the four location shapes that actually occur:
 *
 *   src/app.ts(14,7): error TS2322: ...     TypeScript
 *   src/app.ts:14:7 - error TS2532: ...     TypeScript (tsc --pretty false)
 *   File "main.py", line 4, in <module>     Python traceback
 *   at fn (/app/src/x.js:12:9)              Node stack frame
 */
function locateLocation(line: string, match: RegExpMatchArray): { file: string | null; line: number | null } {
  // The extension must start with a letter: `\w{1,5}` also matches digits, and
  // that turns `127.0.0.1:5432` into the file `127.0.0.1`.
  const paren = /([^\s()]+\.[A-Za-z]\w{0,4})\((\d+)(?:,(\d+))?\)/u.exec(line)
  if (paren !== null) {
    return { file: paren[1] ?? null, line: toLine(paren[2]) }
  }

  const python = /File "([^"]+)", line (\d+)/u.exec(line)
  if (python !== null) {
    return { file: python[1] ?? null, line: toLine(python[2]) }
  }

  const colon = /([A-Za-z]:[\\/][^\s:]+|[^\s:]+\.[A-Za-z]\w{0,4}):(\d+)(?::(\d+))?/u.exec(line)
  if (colon !== null) {
    return { file: colon[1] ?? null, line: toLine(colon[2]) }
  }

  const captured = match.slice(1).find((group): group is string => typeof group === 'string' && looksLikePath(group))
  if (captured !== undefined) return { file: captured, line: null }
  return { file: null, line: null }
}

function toLine(value: string | undefined): number | null {
  if (value === undefined) return null
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) ? parsed : null
}

function looksLikePath(value: string): boolean {
  return /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs|py|rs|go|java|cs|rb|php|sql|json|toml|yaml|yml|css|html|vue|svelte)\b/iu.test(value)
}

function firstMeaningfulLine(text: string): string {
  for (const line of text.split(/\r?\n/u)) {
    const trimmed = line.trim()
    if (trimmed.length > 0) return trimmed.slice(0, 300)
  }
  return text.trim().slice(0, 300)
}

export interface DiagnosticGroup {
  readonly ruleId: string
  readonly title: string
  readonly category: ErrorCategory
  readonly count: number
  readonly hint: string
  readonly files: readonly string[]
  readonly autoFixable: boolean
  readonly typicallyPreExisting: boolean
}

/** Collapse matches into one entry per rule, keeping the affected files. */
export function groupDiagnostics(matches: readonly DiagnosticMatch[]): readonly DiagnosticGroup[] {
  const byRule = new Map<string, { match: DiagnosticMatch; count: number; files: Set<string> }>()
  for (const match of matches) {
    const existing = byRule.get(match.ruleId)
    if (existing === undefined) {
      const files = new Set<string>()
      if (match.file !== null) files.add(match.file)
      byRule.set(match.ruleId, { match, count: 1, files })
      continue
    }
    existing.count += 1
    if (match.file !== null) existing.files.add(match.file)
  }
  return [...byRule.values()]
    .map((entry) => ({
      ruleId: entry.match.ruleId,
      title: entry.match.title,
      category: entry.match.category,
      count: entry.count,
      hint: entry.match.hint,
      files: [...entry.files].slice(0, 8),
      autoFixable: entry.match.autoFixable,
      typicallyPreExisting: entry.match.typicallyPreExisting
    }))
    .sort((left, right) => right.count - left.count)
}

/**
 * Choose the failure to attack first. The first match in the text wins unless
 * a later one is the clear cascade root.
 *
 * Rationale: compiler output is a list of consequences. Fixing the first error
 * frequently removes several later ones, so attacking the largest group first
 * wastes work. This returns the earliest, which is the honest default.
 */
export function primaryFailure(matches: readonly DiagnosticMatch[]): DiagnosticMatch | null {
  if (matches.length === 0) return null
  return matches.reduce((earliest, candidate) => (candidate.offset < earliest.offset ? candidate : earliest))
}

export interface DiagnosticSummary {
  readonly total: number
  readonly distinct: number
  readonly rootCause: DiagnosticMatch | null
  readonly groups: readonly DiagnosticGroup[]
  readonly preExistingLikely: boolean
  readonly autoFixableCount: number
  readonly text: string
}

/** Build the report the agent shows the user. */
export function summarizeDiagnostics(matches: readonly DiagnosticMatch[]): DiagnosticSummary {
  const groups = groupDiagnostics(matches)
  const rootCause = primaryFailure(matches)
  const preExistingLikely = matches.length > 0 && matches.every((match) => match.typicallyPreExisting)
  const autoFixableCount = matches.filter((match) => match.autoFixable).length

  const lines: string[] = []
  if (matches.length === 0) {
    lines.push('No known error signature was recognised in this output.')
    lines.push('That does not mean the output is clean — it means this table has no entry for it yet.')
  } else {
    lines.push(`${matches.length} recognised error${matches.length === 1 ? '' : 's'} across ${groups.length} distinct signature${groups.length === 1 ? '' : 's'}.`)
    if (rootCause !== null) {
      lines.push('')
      lines.push(`Start here — ${rootCause.title}:`)
      lines.push(`  ${rootCause.message}`)
      lines.push(`  What it means: ${rootCause.cause}`)
      lines.push(`  What to do: ${rootCause.hint}`)
    }
    if (groups.length > 1) {
      lines.push('')
      lines.push('Everything recognised:')
      for (const group of groups) {
        lines.push(`  ${group.title} ×${group.count}${group.files.length > 0 ? ` — ${group.files.join(', ')}` : ''}`)
      }
    }
    if (preExistingLikely) {
      lines.push('')
      lines.push('These signatures usually indicate a pre-existing environment problem rather than a change made in this session. Diagnose them before attributing them to current work.')
    }
    if (autoFixableCount > 0) {
      lines.push('')
      lines.push(`${autoFixableCount} of these have a mechanical fix.`)
    }
  }

  return {
    total: matches.length,
    distinct: groups.length,
    rootCause,
    groups,
    preExistingLikely,
    autoFixableCount,
    text: lines.join('\n')
  }
}

/**
 * Diff a baseline against a current run.
 *
 * This is the machinery behind §46.15: "4 of the 11 failures pre-date anything
 * we do". A test that failed before the change and still fails is not a
 * regression, and reporting it as one is dishonest. A test that passed before
 * and fails now is a real regression and must be reverted.
 */
export interface BaselineDiff {
  readonly newFailures: readonly string[]
  readonly fixed: readonly string[]
  readonly stillFailing: readonly string[]
  readonly preExisting: readonly string[]
  readonly verdict: 'regression' | 'improvement' | 'unchanged' | 'mixed'
  readonly text: string
}

export function diffAgainstBaseline(
  baselineFailures: readonly string[],
  currentFailures: readonly string[]
): BaselineDiff {
  const before = new Set(baselineFailures)
  const after = new Set(currentFailures)
  const newFailures = [...after].filter((name) => !before.has(name))
  const fixed = [...before].filter((name) => !after.has(name))
  const stillFailing = [...after].filter((name) => before.has(name))
  const preExisting = stillFailing

  let verdict: BaselineDiff['verdict']
  if (newFailures.length > 0 && fixed.length > 0) verdict = 'mixed'
  else if (newFailures.length > 0) verdict = 'regression'
  else if (fixed.length > 0) verdict = 'improvement'
  else verdict = 'unchanged'

  const lines: string[] = []
  lines.push(`${before.size} failing before, ${after.size} failing now.`)
  if (preExisting.length > 0) {
    lines.push(`${preExisting.length} were already failing before this work and are not caused by it:`)
    for (const name of preExisting) lines.push(`  pre-existing  ${name}`)
  }
  if (newFailures.length > 0) {
    lines.push(`${newFailures.length} new failure${newFailures.length === 1 ? '' : 's'} — this is a regression:`)
    for (const name of newFailures) lines.push(`  REGRESSION    ${name}`)
  }
  if (fixed.length > 0) {
    lines.push(`${fixed.length} now pass:`)
    for (const name of fixed) lines.push(`  fixed         ${name}`)
  }
  if (verdict === 'unchanged' && before.size > 0) {
    lines.push('Nothing changed. The failures remain, and they were not caused by this session.')
  }
  if (before.size === 0 && after.size === 0) {
    lines.push('Nothing was failing before or after.')
  }

  return { newFailures, fixed, stillFailing, preExisting, verdict, text: lines.join('\n') }
}

/**
 * Decide whether a failing test is trustworthy before acting on it.
 *
 * §41: "flaky tests misattributed (run failing tests 3× before believing them)".
 * A test that passes on rerun is flaky, and "fixing" its assertion hides the
 * race rather than resolving it.
 */
export function assessFlakiness(runs: readonly boolean[]): {
  readonly flaky: boolean
  readonly consistent: boolean
  readonly verdict: 'consistently-failing' | 'consistently-passing' | 'flaky' | 'insufficient-runs'
  readonly text: string
} {
  if (runs.length < 2) {
    return {
      flaky: false,
      consistent: false,
      verdict: 'insufficient-runs',
      text: 'Ran once. Run it at least three times before trusting the result — a single failure may be a flake.'
    }
  }
  const failures = runs.filter((passed) => !passed).length
  const passes = runs.length - failures
  if (failures === 0) {
    return { flaky: false, consistent: true, verdict: 'consistently-passing', text: `Passed all ${runs.length} runs.` }
  }
  if (passes === 0) {
    return {
      flaky: false,
      consistent: true,
      verdict: 'consistently-failing',
      text: `Failed all ${runs.length} runs — a real, reproducible failure. Safe to fix.`
    }
  }
  return {
    flaky: true,
    consistent: false,
    verdict: 'flaky',
    text: `Passed ${passes} of ${runs.length} runs. This is flaky, not broken: find the shared state or the race. Do not weaken the assertion — that hides the defect.`
  }
}

/** Human-readable description of a category, for grouping in a report. */
export function describeCategory(category: ErrorCategory): string {
  switch (category) {
    case 'syntax':
      return 'Syntax'
    case 'type':
      return 'Types'
    case 'import':
      return 'Imports and resolution'
    case 'dependency':
      return 'Dependencies'
    case 'version':
      return 'Version and ABI'
    case 'config':
      return 'Configuration'
    case 'runtime':
      return 'Runtime behaviour'
    case 'network':
      return 'Network'
    case 'port':
      return 'Ports'
    case 'permission':
      return 'Permissions'
    case 'resource':
      return 'Resources'
    case 'database':
      return 'Database'
    case 'migration':
      return 'Migrations'
    case 'build':
      return 'Build'
    case 'test':
      return 'Tests'
    case 'environment':
      return 'Environment'
    case 'platform':
      return 'Platform'
    case 'git':
      return 'Version control'
    case 'container':
      return 'Containers'
    case 'security':
      return 'Security'
  }
}

/** How many signatures the table currently recognises, per category. */
export function errorMapCoverage(): readonly { readonly category: ErrorCategory; readonly rules: number }[] {
  const counts = new Map<ErrorCategory, number>()
  for (const rule of ERROR_RULES) {
    counts.set(rule.category, (counts.get(rule.category) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([category, rules]) => ({ category, rules }))
    .sort((left, right) => right.rules - left.rules)
}
