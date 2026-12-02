// Test harness only: upstream bun-preload.ts matches POSIX separators only.
// This redirects the same platform files on Windows without editing upstream.
import { plugin } from 'bun'
process.env.JOURNAL_PLATFORM = 'browser'
plugin({
  name: 'phase0-windows-journal-platform',
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]journal[\\/]platform[\\/](clock|config|database|effects|images|runtime|storage)\.ts$/ }, args => ({
      contents: `export * from ${JSON.stringify(args.path.replaceAll('\\', '/').replace(/\.ts$/, '.browser.ts'))}`,
      loader: 'ts',
    }))
  },
})
