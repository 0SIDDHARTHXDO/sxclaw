import { z } from 'zod'

const httpsUrl = z.string().url().refine((value) => {
  const url = new URL(value)
  return url.protocol === 'https:' && !url.username && !url.password && !url.hash
}, 'Official HTTPS URLs only')
/** No commands, shell scripts, runtime-resolved digests or installer switches. */
export const portableToolManifestEntrySchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9.-]{0,90}$/),
  tool: z.enum(['node', 'jdk', 'ktfmt', 'python', 'dotnet', 'cmake', 'gradle', 'maven', 'android-cmdline', 'flutter', 'go', 'rust', 'php', 'cpp', 'ruby', '7zr', 'netfx48', 'netfx472', 'netfx481', 'netfx461', 'netfx462', 'netfx47', 'netfx471']),
  format: z.enum(['archive', 'python-windows-installer']).default('archive'),
  label: z.string().min(1), version: z.string().min(1), platform: z.enum(['win32-x64', 'win32-arm64', 'linux-x64', 'linux-arm64', 'darwin-x64', 'darwin-arm64']),
  url: httpsUrl, sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(), sha512: z.string().regex(/^[a-f0-9]{128}$/).optional(), checksumSource: httpsUrl,
  recoveryUrl: httpsUrl.optional(),
  sizeBytes: z.number().int().positive().nullable(), maxBytes: z.number().int().positive(),
  trustedHosts: z.array(z.string().regex(/^[a-z0-9.-]+$/)).min(1).max(8),
  licenses: z.array(z.object({ id: z.string(), label: z.string(), url: httpsUrl, requiresAcceptance: z.boolean() }).strict()).min(1)
}).strict().superRefine((entry, context) => {
  if ((entry.sha256 === undefined) === (entry.sha512 === undefined)) context.addIssue({ code: 'custom', message: 'Exactly one publisher SHA-256 or SHA-512 is required' })
  if (!entry.trustedHosts.includes(new URL(entry.url).hostname)) context.addIssue({ code: 'custom', message: 'Source must be an explicitly trusted host' })
  if (entry.recoveryUrl && !entry.trustedHosts.includes(new URL(entry.recoveryUrl).host)) context.addIssue({ code: 'custom', message: 'Recovery source must be an explicitly trusted host' })
  if (entry.sizeBytes !== null && entry.sizeBytes > entry.maxBytes) context.addIssue({ code: 'custom', message: 'Size exceeds bounded download limit' })
})
export type PortableToolManifestEntry = z.infer<typeof portableToolManifestEntrySchema>
export const portableChecksum = (entry: PortableToolManifestEntry): string => entry.sha256 ?? `sha512:${entry.sha512!}`
const gib = 1024 * 1024 * 1024
const temurin = (major: 17 | 21, version: string, sha256: string, sizeBytes: number): PortableToolManifestEntry => portableToolManifestEntrySchema.parse({
  id: `temurin-${major}-win-x64`, tool: 'jdk', label: `Eclipse Temurin JDK ${major}`, version, platform: 'win32-x64',
  url: `https://github.com/adoptium/temurin${major}-binaries/releases/download/jdk-${version}%2B9/OpenJDK${major}U-jdk_x64_windows_hotspot_${version}_9.zip`,
  sha256, sizeBytes, maxBytes: gib,
  checksumSource: `https://github.com/adoptium/temurin${major}-binaries/releases/download/jdk-${version}%2B9/OpenJDK${major}U-jdk_x64_windows_hotspot_${version}_9.zip.sha256.txt`,
  trustedHosts: ['github.com', 'release-assets.githubusercontent.com'],
  licenses: [{ id: 'openjdk-gpl2-classpath', label: 'GPLv2 with Classpath Exception', url: 'https://openjdk.org/legal/gplv2+ce.html', requiresAcceptance: false }]
})
/** Windows ARM64 Temurin 21, read from the Adoptium v3 API (os=windows&architecture=aarch64)
 *  and cross-checked against the release's own .sha256.txt sidecar. The earlier
 *  inconsistent patch tuple this row once deferred on is no longer served. */
const temurinArm64 = portableToolManifestEntrySchema.parse({
  id: 'temurin-21-win-arm64', tool: 'jdk', label: 'Eclipse Temurin JDK 21', version: '21.0.12.1', platform: 'win32-arm64',
  url: 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.12.1%2B1/OpenJDK21U-jdk_aarch64_windows_hotspot_21.0.12.1_1.zip',
  sha256: 'ccf2e51f527d542a70ba5794a600d3aac04b4e967950e227834c7566cb1bec7b', sizeBytes: 192680862, maxBytes: gib,
  checksumSource: 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.12.1%2B1/OpenJDK21U-jdk_aarch64_windows_hotspot_21.0.12.1_1.zip.sha256.txt',
  trustedHosts: ['github.com', 'release-assets.githubusercontent.com', 'api.adoptium.net'],
  licenses: [{ id: 'openjdk-gpl2-classpath', label: 'GPLv2 with Classpath Exception', url: 'https://openjdk.org/legal/gplv2+ce.html', requiresAcceptance: false }]
})
/** Bundled application code is the trust anchor. Values observed from publisher metadata
 *  on 2026-11-10; no runtime catalog fetch or signatureOk forgery is required. Hosted
 *  signed catalogs remain a separate trust path in ProvisioningService. */
export const PORTABLE_TOOL_MANIFEST: readonly PortableToolManifestEntry[] = Object.freeze([
  temurin(17, '17.0.21', '98518ecf554465057ee5509462631deeee374bc368c12a411d225cd29381f84b', 191117380),
  temurin(21, '21.0.13', 'a4dbaa05fca4bd89d84584e58c459bd732efebb1722af80ab13c6516832004f9', 205421281),
  temurinArm64,
  portableToolManifestEntrySchema.parse({
    id: 'ktfmt-0.65.1-win-x64', tool: 'ktfmt', label: 'Kotlin formatter (ktfmt)', version: '0.65.1', platform: 'win32-x64',
    url: 'https://github.com/Kotlin/ktfmt/releases/download/v0.65.1/ktfmt-windows-x86_64-0.65.1.zip',
    checksumSource: 'https://github.com/Kotlin/ktfmt/releases/download/v0.65.1/ktfmt-windows-x86_64-0.65.1.zip.sha256',
    sha256: 'fd509b1ec262bf655d1b9e7619eb3ffb457dd0cd2c9296f547dbfce8b729bf7a',
    sizeBytes: 21694832, maxBytes: 32 * 1024 * 1024,
    trustedHosts: ['github.com', 'release-assets.githubusercontent.com'],
    licenses: [{ id: 'ktfmt-apache2', label: 'Apache License 2.0', url: 'https://github.com/Kotlin/ktfmt/blob/v0.65.1/LICENSE', requiresAcceptance: false }]
  }),
  ...([
    ['netfx48', '4.8', '5d62a0c9e35a74d71341a215bd007c06b74236b11aafa7e8fdd7b539d41167d1c5cb48dc05268cf08579abae196a6a6c4a70bc0254ec002686654ba8170e3544', 20997929, 'https://api.nuget.org/v3/catalog0/data/2022.08.19.22.04.09/microsoft.netframework.referenceassemblies.net48.1.0.3.json'],
    ['netfx472', '4.7.2', '3ef64aa456edb31b49062ea1272cedfe268aef5a8676ef66355a494f8dfe8b55a9db7ca6e7b615b9023e0449ceffdf4ada9c4f304818b73eb69fbc99144822d8', 20790130, 'https://api.nuget.org/v3/catalog0/data/2022.08.19.22.04.09/microsoft.netframework.referenceassemblies.net472.1.0.3.json'],
    ['netfx481', '4.8.1', 'eeadaf31820c78d1764d4d7fcfc652b65c802e57d08cf45adde08bc134fee84aee796bd766c285e8c9233d7534be096f8c23ffe625f185330fcefb9644a27513', 20342378, 'https://api.nuget.org/v3/catalog0/data/2022.08.19.22.04.09/microsoft.netframework.referenceassemblies.net481.1.0.3.json'],
    ['netfx461', '4.6.1', 'b717dcc15dab52be03c6bd2bda353adfb0ecc785bd5a8d4fc47239a1324f46c4ac187595d902d2ef90c69bbbc9d9eeec97d04c6599f5ef8feba374833bfa01c6', 20140575, 'https://api.nuget.org/v3/catalog0/data/2022.08.19.22.03.41/microsoft.netframework.referenceassemblies.net461.1.0.3.json'],
    ['netfx462', '4.6.2', '1cc9f441098f61c26c56e29eb7d580f0841b070799bdced44bcf0ddfd8ad491a9c9ffd57393fca6a8d508a2ca4c54fafc7c93bff38a6d7571598ab6e9e3bb830', 19902484, 'https://api.nuget.org/v3/catalog0/data/2022.08.19.22.03.41/microsoft.netframework.referenceassemblies.net462.1.0.3.json'],
    ['netfx47', '4.7', 'c7610db70f82c80395f443b5579a2478c90f911f0b1965bc17ac46fa7771c04ab718c94d983a34083059b48ebdd0f3ffd233074f094fc32413bd80615291a264', 20046633, 'https://api.nuget.org/v3/catalog0/data/2022.08.19.22.03.13/microsoft.netframework.referenceassemblies.net47.1.0.3.json'],
    ['netfx471', '4.7.1', '57199cd45c492d4e210346f699c10b9f83b94ba3f701fc6d9451e38351b0ea831a04f2fc80c46df574fe20e0e4cc359e27d6d7ff260de043e224ccfd661ff685', 20749662, 'https://api.nuget.org/v3/catalog0/data/2022.08.19.22.03.13/microsoft.netframework.referenceassemblies.net471.1.0.3.json']
  ] as const).map(([tool, version, sha512, sizeBytes, checksumSource]) => {
    const name = 'microsoft.netframework.referenceassemblies.net' + version.replaceAll('.', '')
    return portableToolManifestEntrySchema.parse({
      id: tool + '-ref-1.0.3', tool, version, label: '.NET Framework ' + version + ' reference assemblies',
      platform: 'win32-x64', sha512, sizeBytes, maxBytes: 64 * 1024 * 1024, checksumSource,
      url: 'https://api.nuget.org/v3-flatcontainer/' + name + '/1.0.3/' + name + '.1.0.3.nupkg',
      trustedHosts: ['api.nuget.org'], licenses: [{ id: 'netfx-reference-license', label: 'Microsoft reference assemblies licence',
        url: 'https://www.nuget.org/packages/' + name + '/1.0.3/License', requiresAcceptance: true }]
    })
  }),
  ...([
    ['linux-x64', 'x64_linux', 'd7f5d5cf865a2902b70ff549b97586a7d3f234e016f041ab447ea740c7d66d1c', 207858352],
    ['linux-arm64', 'aarch64_linux', 'e3522e707fc7dbe2a72c30746b1e7068301a0213ecd213d4491f35a14eb55578', 205995218],
    ['darwin-x64', 'x64_mac', '9aa1d1c17ae5467a022679e7e0af5c00797d94ac462ed1a46f4db07a8a34a6dd', 193957782],
    ['darwin-arm64', 'aarch64_mac', 'bf036b35b071bfb2f54f2c0af8ee8d88afa95ee6eb3dce02c0f94cfc2524d04a', 199754598]
  ] as const).map(([platform, artifact, sha256, sizeBytes]) => {
    const url = `https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13%2B9/OpenJDK21U-jdk_${artifact}_hotspot_21.0.13_9.tar.gz`
    return portableToolManifestEntrySchema.parse({ id: `temurin-21-${platform}`, tool: 'jdk', label: 'Eclipse Temurin JDK 21', version: '21.0.13', platform, url,
      sha256, sizeBytes, checksumSource: `${url}.sha256.txt`, maxBytes: gib, trustedHosts: ['github.com', 'release-assets.githubusercontent.com'],
      licenses: [{ id: 'openjdk-gpl2-classpath', label: 'GPLv2 with Classpath Exception', url: 'https://openjdk.org/legal/gplv2+ce.html', requiresAcceptance: false }] })
  }),
  portableToolManifestEntrySchema.parse({
    id: 'node-24.22.1-win-x64', tool: 'node', label: 'Node.js (includes npm)', version: '24.22.1', platform: 'win32-x64',
    url: 'https://nodejs.org/dist/v24.22.1/node-v24.22.1-win-x64.zip',
    sha256: 'd2046d28c2c3dcd211ac5145c0bf30e2047ef9dfb306693c8c6e2eccd8b95fa5',
    checksumSource: 'https://nodejs.org/dist/v24.22.1/SHASUMS256.txt',
    sizeBytes: 37748064, maxBytes: gib, trustedHosts: ['nodejs.org'],
    licenses: [{ id: 'node-license', label: 'Node.js MIT and third-party notices', url: 'https://github.com/nodejs/node/blob/v24.22.1/LICENSE', requiresAcceptance: false }]
  }),
  ...([
    ['win32-arm64', 'win-arm64.zip', 'a0c807319fede24c4a0d8f84564c82a619bd313b16b10c007c383c2609e99171'],
    ['linux-x64', 'linux-x64.tar.gz', 'eb6728e77c576a35162c122c45ccadf224d89ff00abc8dae46cc2897c6002d7c'],
    ['linux-arm64', 'linux-arm64.tar.gz', '33c37be234ba8bee041961047b19160f4d7d0f164e8e246f78bdd10feff148b3'],
    ['darwin-x64', 'darwin-x64.tar.gz', 'd132557e7ee2b85af08b0c8c34338e65c6430f2238d01f727728ef42dc83b035'],
    ['darwin-arm64', 'darwin-arm64.tar.gz', '89c682593d76cd44233fa53b1563264e7de9cbb189cad169135c5b4fadfbc0a7']
  ] as const).map(([platform, file, sha256]) => portableToolManifestEntrySchema.parse({
    id: `node-24.22.1-${platform}`, tool: 'node', label: 'Node.js (includes npm)', version: '24.22.1', platform,
    url: `https://nodejs.org/dist/v24.22.1/node-v24.22.1-${file}`, sha256,
    checksumSource: 'https://nodejs.org/dist/v24.22.1/SHASUMS256.txt', sizeBytes: null, maxBytes: gib,
    trustedHosts: ['nodejs.org'], licenses: [{ id: 'node-license', label: 'Node.js MIT and third-party notices', url: 'https://github.com/nodejs/node/blob/v24.22.1/LICENSE', requiresAcceptance: false }]
  })),
  ...([
    ['win32-x64', 'windows-amd64.zip', '178ab98950ac69ab25069307dc6ade79f3816e414cce95b4da166a115cde1e7e', 79077744],
    ['win32-arm64', 'windows-arm64.zip', '9e7a72565792b8ab370b37ac9ac109799237abacb39ff2f541c438b963c0cc64', 75172694],
    ['linux-x64', 'linux-amd64.tar.gz', '7226736c2339719cda28fbf3a54d71aa63bcefe376e98cef00034268dab24840', 70680823],
    ['linux-arm64', 'linux-arm64.tar.gz', '3392582988a273a87ab5043ee1b2c9c17a2c3c00580bf9326c47a2e0aaaeac92', 67129258],
    ['darwin-x64', 'darwin-amd64.tar.gz', '2b799377704ef12db39bd254995d5c348c9cc8d86562ca817724390e56c38f43', 71756705],
    ['darwin-arm64', 'darwin-arm64.tar.gz', '91a44a2b8a716600ad94a4f143e156116620db8828086a6e3602291be9bd0bb4', 68231011]
  ] as const).map(([platform, file, sha256, sizeBytes]) => portableToolManifestEntrySchema.parse({
    id: `go-1.27.4-${platform}`, tool: 'go', label: 'Go compiler and tools', version: '1.27.4', platform,
    url: `https://go.dev/dl/go1.27.4.${file}`, sha256, checksumSource: 'https://go.dev/dl/?mode=json', sizeBytes, maxBytes: gib,
    trustedHosts: ['go.dev', 'dl.google.com'], licenses: [{ id: 'go-license', label: 'Go BSD licence', url: 'https://go.dev/LICENSE', requiresAcceptance: false }]
  })),
  portableToolManifestEntrySchema.parse({
    id: 'python-3.15.2-win-x64', tool: 'python', label: 'Python with pip and venv', version: '3.15.2', platform: 'win32-x64', format: 'python-windows-installer',
    url: 'https://www.python.org/ftp/python/3.15.2/python-3.15.2-amd64.exe', sha256: '06e225a228191b0f4d1dcf6905fbb21bf9f6970d13a2ec63137ab9bee76f15aa',
    checksumSource: 'https://www.python.org/downloads/release/python-3152/', sizeBytes: null, maxBytes: 128 * 1024 * 1024, trustedHosts: ['www.python.org'],
    licenses: [{ id: 'python-psf', label: 'Python Software Foundation Licence', url: 'https://docs.python.org/3/license.html', requiresAcceptance: true }]
  }),
  // Microsoft publishes SHA-512, not SHA-256, for SDK ZIPs. Preserve the actual
  // publisher algorithm; never derive a supposed publisher SHA-256 ourselves.
  portableToolManifestEntrySchema.parse({
    id: 'dotnet-8.0.427-win-x64', tool: 'dotnet', label: '.NET 8 SDK', version: '8.0.427', platform: 'win32-x64',
    url: 'https://builds.dotnet.microsoft.com/dotnet/Sdk/8.0.427/dotnet-sdk-8.0.427-win-x64.zip',
    sha512: 'a4dd6eb2bf2a2f6fb10997d3e044a229b23ad96a5c86d20494687e34ee73b537d7bd14488ce14cded6917f6778da4d66360e2734020b7ef487d0f29ab144489d',
    checksumSource: 'https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/8.0/releases.json',
    sizeBytes: 285280040, maxBytes: gib, trustedHosts: ['builds.dotnet.microsoft.com'],
    licenses: [{ id: 'dotnet-license', label: '.NET MIT and third-party notices', url: 'https://github.com/dotnet/core/blob/main/LICENSE.TXT', requiresAcceptance: false }]
  }),
  ...([
    ['9.0', '9.0.321', 'bad4818927b80cf836c3b5865e5e9cbc77c2bbee68cfcf51307a2dde644546719e88a77ebf9664bbcb1848a0d606d8626982af117b157344b6c5da93369f1cf3'],
    ['10.0', '10.0.404', '330ddd2665b43cd2e428216a0d8ea1ac7bb19b5434fdc530e62010dc3b52823a620bf95489d628e1ed6f5122401793ee4887cca4a019122361a1231497f632ee']
  ] as const).map(([channel, version, sha512]) => portableToolManifestEntrySchema.parse({
    id: 'dotnet-' + version + '-win-x64', tool: 'dotnet', label: '.NET ' + channel + ' SDK', version, platform: 'win32-x64',
    url: 'https://builds.dotnet.microsoft.com/dotnet/Sdk/' + version + '/dotnet-sdk-' + version + '-win-x64.zip',
    sha512, checksumSource: 'https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/' + channel + '/releases.json',
    sizeBytes: null, maxBytes: gib, trustedHosts: ['builds.dotnet.microsoft.com'],
    licenses: [{ id: 'dotnet-license', label: '.NET MIT and third-party notices', url: 'https://github.com/dotnet/core/blob/main/LICENSE.TXT', requiresAcceptance: false }]
  })),
  ...([
    ['linux-arm64', 'linux-arm64.tar.gz', '2b851de08e94922b382d1d2754df112cd167f6e9b6f3d15d2cfe143fded1d5b05d6b196b545941d22c97db62bb426d71a4fe6e131a92e482c6ea1a7337ffedab'],
    ['linux-x64', 'linux-x64.tar.gz', '85725692f465f5024b9b42a159a29d9f73e8c57ad9e8bfe1e7028a505d18031d68931e8aa3f9de44145b08170dde897c8a78e1aa18d4219698b6891af7095d39'],
    ['darwin-x64', 'osx-x64.tar.gz', 'a6c6d0a3708b15e20285f4f662195b6fd276e3df2fc91c0a38f30681ff8a23d5e322ada8a92e9b410343449eab635d01b30a4f55aeef6f884651a559cce07707'],
    ['darwin-arm64', 'osx-arm64.tar.gz', '79786b93f249d233b15f1d6338d4798bd71c8143f267c5e84de76c9eb8a1054920e56ea5478f7bddfb74b951cc58aaca11fbd780cf134350b7cb7cdcb42a8c8c'],
    ['win32-arm64', 'win-arm64.zip', 'c660ae75b27ffb56b2c1178884ee86eeb77c38c697c80c0110986962b4472995d1eac9d08044ca5b116ad8199d0b600c1f838c7fde2835c6cfdd147b25b9ccd2']
  ] as const).map(([platform, file, sha512]) => portableToolManifestEntrySchema.parse({
    id: `dotnet-8.0.427-${platform}`, tool: 'dotnet', label: '.NET 8 SDK', version: '8.0.427', platform,
    url: `https://builds.dotnet.microsoft.com/dotnet/Sdk/8.0.427/dotnet-sdk-8.0.427-${file}`, sha512,
    checksumSource: 'https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/8.0/releases.json', sizeBytes: null, maxBytes: gib,
    trustedHosts: ['builds.dotnet.microsoft.com'], licenses: [{ id: 'dotnet-license', label: '.NET MIT and third-party notices', url: 'https://github.com/dotnet/core/blob/main/LICENSE.TXT', requiresAcceptance: false }]
  })),
  portableToolManifestEntrySchema.parse({
    id: 'cmake-4.4.5-win-x64', tool: 'cmake', label: 'CMake (not a C/C++ compiler)', version: '4.4.5', platform: 'win32-x64',
    url: 'https://github.com/Kitware/CMake/releases/download/v4.4.5/cmake-4.4.5-windows-x86_64.zip',
    sha256: '326c826486d46a23cf9d5a1c9ee3a567d427bdd02c4a34071937a2a675cff004',
    checksumSource: 'https://github.com/Kitware/CMake/releases/download/v4.4.5/cmake-4.4.5-SHA-256.txt',
    sizeBytes: 54412232, maxBytes: gib, trustedHosts: ['github.com', 'release-assets.githubusercontent.com'],
    licenses: [{ id: 'cmake-license', label: 'CMake BSD 3-Clause and third-party notices', url: 'https://cmake.org/licensing/', requiresAcceptance: false }]
  }),
  portableToolManifestEntrySchema.parse({
    id: 'maven-3.9.11', tool: 'maven', label: 'Apache Maven', version: '3.9.11', platform: 'win32-x64',
    url: 'https://repo.maven.apache.org/maven2/org/apache/maven/apache-maven/3.9.11/apache-maven-3.9.11-bin.zip',
    sha512: '03e2d65d4483a3396980629f260e25cac0d8b6f7f2791e4dc20bc83f9514db8d0f05b0479e699a5f34679250c49c8e52e961262ded468a20de0be254d8207076',
    checksumSource: 'https://repo.maven.apache.org/maven2/org/apache/maven/apache-maven/3.9.11/apache-maven-3.9.11-bin.zip.sha512',
    sizeBytes: 9278421, maxBytes: 12 * 1024 * 1024, trustedHosts: ['repo.maven.apache.org'],
    licenses: [{ id: 'maven-apache2', label: 'Apache License 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0', requiresAcceptance: false }]
  }),
  portableToolManifestEntrySchema.parse({
    id: 'gradle-8.9', tool: 'gradle', label: 'Gradle 8.9', version: '8.9', platform: 'win32-x64',
    url: 'https://downloads.gradle.org/distributions/gradle-8.9-bin.zip',
    sha256: 'd725d707bfabd4dfdc958c624003b3c80accc03f7037b5122c4b1d0ef15cecab',
    checksumSource: 'https://downloads.gradle.org/distributions/gradle-8.9-bin.zip.sha256',
    sizeBytes: null, maxBytes: gib, trustedHosts: ['downloads.gradle.org', 'github.com', 'release-assets.githubusercontent.com'],
    licenses: [{ id: 'gradle-apache2', label: 'Apache License 2.0', url: 'https://github.com/gradle/gradle/blob/v8.9.0/LICENSE', requiresAcceptance: false }]
  }),
  portableToolManifestEntrySchema.parse({
    id: 'android-cmdline-15859902-win', tool: 'android-cmdline', label: 'Android SDK command-line tools', version: '15859902', platform: 'win32-x64',
    url: 'https://dl.google.com/android/repository/commandlinetools-win-15859902_latest.zip',
    sha256: '90ae805d20434428bffcb699c290860f19bb5f66a67e6b330067e3de801fb04a',
    checksumSource: 'https://developer.android.com/studio', sizeBytes: 155655386, maxBytes: gib, trustedHosts: ['dl.google.com'],
    licenses: [{ id: 'android-sdk-terms', label: 'Android SDK License Agreement', url: 'https://developer.android.com/studio/terms', requiresAcceptance: true }]
  }),
  /** Rust stable combined toolchain (rustc + cargo + rust-std + docs), read from the
   *  official signed channel manifest. The `hash` field there is SHA-256. The combined
   *  archive's component trees are merged into one prefix at install time, like rustup. */
  ...([
    ['win32-x64', 'x86_64-pc-windows-msvc', '538241bf547d40c072b859672ba7d70717365b25a111f680aeba3bbcfb6c8ee6', 419852374],
    ['win32-x64', 'x86_64-pc-windows-gnu', '27a23bad26d412316b64a36553a3724234f68631d7a21955a724936da80f9078', 559151774],
    ['win32-arm64', 'aarch64-pc-windows-msvc', 'f3905ce702eff09b085fc537667d5c83f727c71d811fa8b1fe44ae2d32653f16', 419272131]
  ] as const).map(([platform, target, sha256, sizeBytes]) => portableToolManifestEntrySchema.parse({
    id: `rust-1.99.1-${platform}${target.endsWith('-gnu') ? '-gnu' : ''}`, tool: 'rust',
    label: target.endsWith('-gnu') ? 'Rust (GNU, bundled MinGW)' : 'Rust (rustc, cargo, std)', version: '1.99.1', platform,
    url: `https://static.rust-lang.org/dist/2026-10-15/rust-1.99.1-${target}.tar.gz`, sha256,
    checksumSource: target.endsWith('-gnu') ? `https://static.rust-lang.org/dist/2026-10-15/rust-1.99.1-${target}.tar.gz.sha256` : 'https://static.rust-lang.org/dist/channel-rust-stable.toml', sizeBytes, maxBytes: gib,
    ...(target.endsWith('-gnu') ? {
      recoveryUrl: `https://repo.huaweicloud.com/rustup/dist/2026-10-15/rust-1.99.1-${target}.tar.gz`,
      trustedHosts: ['static.rust-lang.org', 'repo.huaweicloud.com']
    } : { trustedHosts: ['static.rust-lang.org'] }),
    licenses: [
      { id: 'rust-mit', label: 'Rust dual licence (MIT)', url: 'https://github.com/rust-lang/rust/blob/master/LICENSE-MIT', requiresAcceptance: false },
      { id: 'rust-apache2', label: 'Rust dual licence (Apache 2.0)', url: 'https://github.com/rust-lang/rust/blob/master/LICENSE-APACHE', requiresAcceptance: false }
    ]
  })),
  /** Flutter stable Windows, from the official releases JSON (archive + sha256 field). */
  portableToolManifestEntrySchema.parse({
    id: 'flutter-3.47.9-win-x64', tool: 'flutter', label: 'Flutter SDK (stable)', version: '3.47.9', platform: 'win32-x64',
    url: 'https://storage.googleapis.com/flutter_infra_release/releases/stable/windows/flutter_windows_3.47.9-stable.zip',
    sha256: 'd8e2b5977e09082c6440f89dc1aa887b94c8fbcc3b39222797046295a3f68a9e',
    checksumSource: 'https://storage.googleapis.com/flutter_infra_release/releases/releases_windows.json',
    sizeBytes: 1939451626, maxBytes: 3 * gib, trustedHosts: ['storage.googleapis.com'],
    licenses: [{ id: 'flutter-bsd3', label: 'Flutter BSD 3-Clause and Dart licence', url: 'https://github.com/flutter/flutter/blob/master/LICENSE', requiresAcceptance: false }]
  }),
  /** PHP NTS x64, from the official windows.php.net sha256sum.txt. */
  portableToolManifestEntrySchema.parse({
    id: 'php-8.4.27-win-x64', tool: 'php', label: 'PHP (NTS, VS17)', version: '8.4.27', platform: 'win32-x64',
    url: 'https://downloads.php.net/~windows/releases/archives/php-8.4.27-1-nts-Win32-vs17-x64.zip',
    sha256: 'dbae154a0a89791f36c3d48e68bae797878333e7d6cb5721e74617de59b63ab7',
    checksumSource: 'https://windows.php.net/downloads/releases/sha256sum.txt',
    sizeBytes: 35296081, maxBytes: 256 * 1024 * 1024, trustedHosts: ['downloads.php.net'],
    licenses: [{ id: 'php-301', label: 'PHP Licence v3.01', url: 'https://www.php.net/license/3_01.txt', requiresAcceptance: false }]
  }),
  portableToolManifestEntrySchema.parse({
    id: '7zr-26.06-win', tool: '7zr', label: '7-Zip standalone extractor for Ruby', version: '26.06', platform: 'win32-x64',
    url: 'https://github.com/ip7z/7zip/releases/download/26.06/7zr.exe',
    sha256: 'e80db2dad715a6c5adabe292d31ed54e11f4e9b99ca349827b50573b175891bc',
    checksumSource: 'https://api.github.com/repos/ip7z/7zip/releases/tags/26.06',
    sizeBytes: 600064, maxBytes: 1024 * 1024, trustedHosts: ['github.com', 'release-assets.githubusercontent.com'],
    licenses: [{ id: '7zr-public-domain', label: '7zr reduced standalone console (public domain)', url: 'https://www.7-zip.org/download.html', requiresAcceptance: false }]
  }),
  portableToolManifestEntrySchema.parse({
    id: 'ruby-3.4.13-1-win-x64', tool: 'ruby', label: 'Ruby with Bundler (without Devkit)', version: '3.4.13', platform: 'win32-x64',
    url: 'https://github.com/oneclick/rubyinstaller2/releases/download/RubyInstaller-3.4.13-1/rubyinstaller-3.4.13-1-x64.7z',
    sha256: '228d698c2311dee6207017634faac64a07b7208cdc7a6a50972c4b19d9153a42',
    checksumSource: 'https://rubyinstaller.org/downloads/',
    sizeBytes: 16051693, maxBytes: 20 * 1024 * 1024, trustedHosts: ['github.com', 'release-assets.githubusercontent.com'],
    licenses: [{ id: 'ruby', label: 'Ruby licence', url: 'https://www.ruby-lang.org/en/about/license.txt', requiresAcceptance: false }]
  }),
  /** WinLibs portable MinGW-w64 GCC — the C/C++ compiler row. SHA-256 from the
   *  release's own .sha256 asset on the tagged GitHub release. */
  portableToolManifestEntrySchema.parse({
    id: 'cpp-winlibs-gcc-16.2.0-r3-win-x64', tool: 'cpp', label: 'C / C++ (WinLibs MinGW-w64 GCC 16.2.0)', version: '16.2.0', platform: 'win32-x64',
    url: 'https://github.com/brechtsanders/winlibs_mingw/releases/download/16.2.0posix-23.1.3-14.0.0-ucrt-r3/winlibs-x86_64-posix-seh-gcc-16.2.0-mingw-w64ucrt-14.0.0-r3.zip',
    sha256: '3c69305081e4a647144339a936244fcf7d3d9e558319e1ad7be2cd2886d4b6a1',
    checksumSource: 'https://github.com/brechtsanders/winlibs_mingw/releases/download/16.2.0posix-23.1.3-14.0.0-ucrt-r3/winlibs-x86_64-posix-seh-gcc-16.2.0-mingw-w64ucrt-14.0.0-r3.zip.sha256',
    sizeBytes: 276414382, maxBytes: gib, trustedHosts: ['github.com', 'release-assets.githubusercontent.com'],
    licenses: [{ id: 'gcc-gpl3-runtime-exception', label: 'GCC GPL v3 with GCC Runtime Library Exception', url: 'https://gcc.gnu.org/onlinedocs/libstdc++/manual/license.html', requiresAcceptance: false }]
  })
])
export const ANDROID_SETUP_TUPLE = Object.freeze({ agp: '8.7.3', gradle: '8.9', jdk: 21, api: 35, buildTools: '34.0.0',
  packages: ['platform-tools', 'platforms;android-35', 'build-tools;34.0.0'] as readonly string[],
  source: 'https://developer.android.com/build/releases/past-releases/agp-8-7-0-release-notes' })
