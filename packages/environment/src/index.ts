/**
 * @openassist/environment — the Part E environment host.
 *
 * Owns the platform probe (E5.1), toolchain discovery (E5.2) and the Probe Engine
 * (E5.3). Everything here is pure Node: no Electron, no renderer, no database. The
 * desktop main process composes these into the Environment Service and persists the
 * results; the renderer only ever sees the typed shapes from
 * `@openassist/shared-contracts/environment`.
 */

export {
  detectAdminCapable,
  detectCaSource,
  detectProxy,
  detectShells,
  findOnPath,
  fingerprintProfile,
  probePlatform,
  type PlatformProbeOptions
} from './platform-probe'

export {
  discoverToolchains,
  fingerprintExecutable,
  toolchainId,
  type DiscoveryOptions
} from './discovery'

export {
  PROBE_COMMAND_TIMEOUT_MS,
  PROBE_TOTAL_TIMEOUT_MS,
  classifyFailure,
  hashOutput,
  parseDotnetSdk,
  parseGitVersion,
  parseGoVersion,
  parseJdkVersion,
  parsePhpVersion,
  parsePythonVersion,
  parseRubyVersion,
  parseRustVersion,
  parseSemverishVersion,
  probeEnvironment,
  probeToolchain,
  runProbeCommand,
  type ProbeCommandOutcome,
  type ProbeStepResult,
  type ProbeToolchainOptions,
  type ProbeToolchainResult
} from './probe-engine'

export {
  COMPOSED_HOME_VARIABLES,
  COMPOSED_PROXY_VARIABLES,
  compareVersionToConstraint,
  composeEnvironment,
  planAsShellExports,
  type ComposeEnvironmentInput,
  type ComposedEnvironment,
  type ComposerRequirement,
  type ComposerToolchain,
  type ConstraintVerdict,
  type EnvToolchainSource,
  type ResolvedTool,
  type UnresolvedTool
} from './composer'

export {
  chooseVersionFile,
  isExactVersion,
  renderVersionFile,
  versionFileCandidates,
  type VersionFileRender
} from './version-pin'

export {
  environmentPlanId,
  executableCommandName,
  normalizeExecutablePath,
  parsePathLookup,
  pathsMatch
} from './plan-verification'

export {
  DEFAULT_MAX_DOWNLOAD_BYTES,
  ProvisioningError,
  assertTrustedHost,
  downloadArtifact,
  fileSize,
  type DownloadArtifactOptions,
  type DownloadArtifactResult,
  type DownloadProgress
} from './artifact-download'

export { fetchSidecarSha256, sha256File, verifyArtifact, type VerifyArtifactResult } from './artifact-verify'

export { extractTarGz, type ExtractArchiveResult } from './artifact-extract'

export { extractZip, type ExtractZipResult } from './artifact-extract-zip'
export {
  detectProjects,
  type BuildSystem,
  type ProjectCapabilities,
  type ProjectDescriptor,
  type ProjectDetectionResult,
  type ProjectKind
} from './project-detection'

export {
  discoverTestSuites,
  type TaskForTests,
  type TestSuite
} from './test-discovery'

export {
  buildProjectGraph,
  staticMsbuildReferences,
  type ProjectGraph,
  type ProjectGraphEdge,
  type ProjectGraphEdgeKind,
  type ProjectGraphNode
} from './project-graph'

export {
  CATALOG_MAX_BYTES,
  canonicalJson,
  fetchSignedCatalog,
  generateCatalogKeyPair,
  signCatalog,
  verifySignedCatalogEnvelope,
  verifySignedCatalogText,
  type CatalogFetchOptions,
  type CatalogKeyPair,
  type VerifiedCatalog
} from './catalog'

export {
  extractArchiveByMagic,
  provisionArtifact,
  type ArtifactIntegrityFailure,
  type ProvisionArtifactInput,
  type ProvisionedArtifact
} from './provision-engine'
