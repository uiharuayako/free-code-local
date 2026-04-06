import { chmodSync, copyFileSync, existsSync, mkdirSync } from 'fs'
import { dirname } from 'path'

const pkg = await Bun.file(new URL('../package.json', import.meta.url)).json() as {
  name: string
  version: string
}

const args = process.argv.slice(2)
const compile = args.includes('--compile')
const dev = args.includes('--dev')

const supportedCompileTargets = {
  'macos-x64': {
    bunTarget: 'bun-darwin-x64',
    suffix: 'macos-x64',
  },
  'linux-x64': {
    bunTarget: 'bun-linux-x64',
    suffix: 'linux-x64',
  },
} as const

type SupportedCompileTarget = keyof typeof supportedCompileTargets

const fullExperimentalFeatures = [
  'AGENT_MEMORY_SNAPSHOT',
  'AGENT_TRIGGERS',
  'AGENT_TRIGGERS_REMOTE',
  'AWAY_SUMMARY',
  'BASH_CLASSIFIER',
  'BRIDGE_MODE',
  'BUILTIN_EXPLORE_PLAN_AGENTS',
  'CACHED_MICROCOMPACT',
  'CCR_AUTO_CONNECT',
  'CCR_MIRROR',
  'CCR_REMOTE_SETUP',
  'COMPACTION_REMINDERS',
  'CONNECTOR_TEXT',
  'EXTRACT_MEMORIES',
  'HISTORY_PICKER',
  'HOOK_PROMPTS',
  'KAIROS_BRIEF',
  'KAIROS_CHANNELS',
  'LODESTONE',
  'MCP_RICH_OUTPUT',
  'MESSAGE_ACTIONS',
  'NATIVE_CLIPBOARD_IMAGE',
  'NEW_INIT',
  'POWERSHELL_AUTO_MODE',
  'PROMPT_CACHE_BREAK_DETECTION',
  'QUICK_SEARCH',
  'SHOT_STATS',
  'TEAMMEM',
  'TOKEN_BUDGET',
  'TREE_SITTER_BASH',
  'TREE_SITTER_BASH_SHADOW',
  'ULTRAPLAN',
  'ULTRATHINK',
  'UNATTENDED_RETRY',
  'VERIFICATION_AGENT',
  'VOICE_MODE',
] as const

function runCommand(cmd: string[]): string | null {
  const proc = Bun.spawnSync({
    cmd,
    cwd: process.cwd(),
    stdout: 'pipe',
    stderr: 'pipe',
  })

  if (proc.exitCode !== 0) {
    return null
  }

  return new TextDecoder().decode(proc.stdout).trim() || null
}

function getDevVersion(baseVersion: string): string {
  const timestamp = new Date().toISOString()
  const date = timestamp.slice(0, 10).replaceAll('-', '')
  const time = timestamp.slice(11, 19).replaceAll(':', '')
  const sha = runCommand(['git', 'rev-parse', '--short=8', 'HEAD']) ?? 'unknown'
  return `${baseVersion}-dev.${date}.t${time}.sha${sha}`
}

function getVersionChangelog(): string {
  return (
    runCommand(['git', 'log', '--format=%h %s', '-20']) ??
    'Local development build'
  )
}

const defaultFeatures = ['VOICE_MODE']
const featureSet = new Set(defaultFeatures)
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]
  if (arg === '--feature-set' && args[i + 1]) {
    if (args[i + 1] === 'dev-full') {
      for (const feature of fullExperimentalFeatures) {
        featureSet.add(feature)
      }
    }
    i += 1
    continue
  }
  if (arg === '--feature-set=dev-full') {
    for (const feature of fullExperimentalFeatures) {
      featureSet.add(feature)
    }
    continue
  }
  if (arg === '--feature' && args[i + 1]) {
    featureSet.add(args[i + 1]!)
    i += 1
    continue
  }
  if (arg.startsWith('--feature=')) {
    featureSet.add(arg.slice('--feature='.length))
  }
}
const features = [...featureSet]

const buildTime = new Date().toISOString()
const version = dev ? getDevVersion(pkg.version) : pkg.version

const externals = [
  '@ant/*',
  'audio-capture-napi',
  'image-processor-napi',
  'modifiers-napi',
  'url-handler-napi',
]

const defines = {
  'process.env.USER_TYPE': JSON.stringify('external'),
  'process.env.CLAUDE_CODE_FORCE_FULL_LOGO': JSON.stringify('true'),
  ...(dev
    ? { 'process.env.NODE_ENV': JSON.stringify('development') }
    : {}),
  ...(dev
    ? {
        'process.env.CLAUDE_CODE_EXPERIMENTAL_BUILD': JSON.stringify('true'),
      }
    : {}),
  'process.env.CLAUDE_CODE_VERIFY_PLAN': JSON.stringify('false'),
  'process.env.CCR_FORCE_BUNDLE': JSON.stringify('true'),
  'MACRO.VERSION': JSON.stringify(version),
  'MACRO.BUILD_TIME': JSON.stringify(buildTime),
  'MACRO.PACKAGE_URL': JSON.stringify(pkg.name),
  'MACRO.NATIVE_PACKAGE_URL': 'undefined',
  'MACRO.FEEDBACK_CHANNEL': JSON.stringify('github'),
  'MACRO.ISSUES_EXPLAINER': JSON.stringify(
    'This reconstructed source snapshot does not include Anthropic internal issue routing.',
  ),
  'MACRO.VERSION_CHANGELOG': JSON.stringify(
    dev ? getVersionChangelog() : 'https://github.com/uiharuayako/free-code-local',
  ),
} as const

function getHostCompileTarget(): string {
  if (process.platform === 'darwin' && process.arch === 'arm64') {
    return 'bun-darwin-arm64'
  }
  if (process.platform === 'darwin' && process.arch === 'x64') {
    return 'bun-darwin-x64'
  }
  if (process.platform === 'linux' && process.arch === 'x64') {
    return 'bun-linux-x64'
  }
  if (process.platform === 'linux' && process.arch === 'arm64') {
    return 'bun-linux-arm64'
  }
  return 'bun'
}

function getRequestedCompileTargets(): SupportedCompileTarget[] {
  const targets = new Set<SupportedCompileTarget>()

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    let rawValue: string | undefined

    if (arg === '--targets' && args[i + 1]) {
      rawValue = args[i + 1]
      i += 1
    } else if (arg.startsWith('--targets=')) {
      rawValue = arg.slice('--targets='.length)
    }

    if (!rawValue) {
      continue
    }

    for (const value of rawValue.split(',')) {
      const normalized = value.trim() as SupportedCompileTarget
      if (!normalized) {
        continue
      }
      if (!(normalized in supportedCompileTargets)) {
        console.error(
          `Unsupported compile target "${value}". Supported targets: ${Object.keys(supportedCompileTargets).join(', ')}`,
        )
        process.exit(1)
      }
      targets.add(normalized)
    }
  }

  if (targets.size === 0) {
    targets.add('macos-x64')
    targets.add('linux-x64')
  }

  return [...targets]
}

function getOutputBaseName(): string {
  if (compile) {
    return dev ? 'cli-dev' : 'cli'
  }
  return dev ? 'cli-dev' : 'cli'
}

const outputRoot = compile ? './dist' : '.'
const outputBaseName = getOutputBaseName()
const hostTarget = getHostCompileTarget()
const requestedCompileTargets = getRequestedCompileTargets()
const outputSpecs = [
  {
    target: hostTarget,
    outfile: `${outputRoot}/${outputBaseName}`,
    aliasOnly: false,
  },
  ...requestedCompileTargets.map(targetName => {
    const targetSpec = supportedCompileTargets[targetName]
    return {
      target: targetSpec.bunTarget,
      outfile: `${outputRoot}/${outputBaseName}-${targetSpec.suffix}`,
      aliasOnly: hostTarget === targetSpec.bunTarget,
    }
  }),
]

for (const spec of outputSpecs) {
  const outDir = dirname(spec.outfile)
  if (outDir !== '.') {
    mkdirSync(outDir, { recursive: true })
  }

  if (spec.aliasOnly) {
    if (spec.outfile !== `${outputRoot}/${outputBaseName}`) {
      copyFileSync(`${outputRoot}/${outputBaseName}`, spec.outfile)
      chmodSync(spec.outfile, 0o755)
      console.log(`Copied ${spec.outfile}`)
    }
    continue
  }

  const cmd = [
    'bun',
    'build',
    './src/entrypoints/cli.tsx',
    '--compile',
    '--target',
    spec.target,
    '--format',
    'esm',
    '--outfile',
    spec.outfile,
    '--minify',
    '--bytecode',
    '--packages',
    'bundle',
    '--conditions',
    'bun',
  ]

  for (const external of externals) {
    cmd.push('--external', external)
  }

  for (const feature of features) {
    cmd.push(`--feature=${feature}`)
  }

  for (const [key, value] of Object.entries(defines)) {
    cmd.push('--define', `${key}=${value}`)
  }

  const proc = Bun.spawnSync({
    cmd,
    cwd: process.cwd(),
    stdout: 'inherit',
    stderr: 'inherit',
  })

  if (proc.exitCode !== 0) {
    process.exit(proc.exitCode ?? 1)
  }

  if (existsSync(spec.outfile)) {
    chmodSync(spec.outfile, 0o755)
  }

  console.log(`Built ${spec.outfile}`)
}
